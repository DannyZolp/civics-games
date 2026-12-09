begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (34);
create temp table fixture as
select
	gen_random_uuid () season,
	gen_random_uuid () event,
	gen_random_uuid () video,
	gen_random_uuid () script,
	gen_random_uuid () question,
	gen_random_uuid () actor;
insert into auth.users (id, role)
select
	actor,
	'authenticated'
from
	fixture;
select
	set_config('request.jwt.claim.sub', actor::text, true)
from
	fixture;
insert into competitions (id, name)
select
	season,
	season::text
from
	fixture;
select
	create_season_event (event, season, 'Analysis fixture', current_date)
from
	fixture;
select
	append_event_video (event, video)
from
	fixture;
select
	save_event_video_transcript (video, E'WEBVTT\n', '[
  {"start_ms":0,"end_ms":1000,"text":"Opening"},
  {"start_ms":1000,"end_ms":2000,"text":"Spoken prompt"},
  {"start_ms":2000,"end_ms":3000,"text":"Accepted response"},
  {"start_ms":3000,"end_ms":4000,"text":"Next match"}
]')
from
	fixture;
select
	create_event_video_rounds (video, revision, jsonb_build_array(jsonb_build_object('name', 'Round 1', 'start_ms', 0, 'end_ms', 4000, 'matchups', jsonb_build_array(jsonb_build_object('team1', 'North ' || event, 'team2', 'South ' || event, 'start_ms', 1000, 'end_ms', 3000)))))
from
	fixture
	join event_video_transcripts on event_video_id = video;
insert into plans (id, name)
select
	script,
	'Script'
from
	fixture;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
select
	question,
	'Written prompt',
	'[{"id":"a","text":"Answer"}]',
	'a'
from
	fixture;
insert into plan_questions (plan_id, question_id, position, is_backup)
select
	script,
	question,
	1,
	true
from
	fixture;
select
	set_round_plan (event, 1, script, null)
from
	fixture;
create temp table sample as
select
	m.id,
	match_analysis_source (m.id) src
from
	fixture
	join matchups m on m.event_id = event;
select
	is (src #>> '{input,script,0,text}',
		'Written prompt',
		'Uses the assigned round script')
from
	sample;
select
	is (src #>> '{input,script,0,answerParts,0,text}',
		'Answer',
		'Includes scripted answers')
from
	sample;
select
	is (src #>> '{input,clips,0,lines,0,text}',
		'Spoken prompt',
		'Starts at match bounds')
from
	sample;
select
	is (jsonb_array_length(src #> '{input,clips,0,lines}'),
		2,
		'Excludes play outside the match')
from
	sample;
select
	is (match_analysis_review (id) -> 'analysis',
		'null'::jsonb,
		'A new match has no analysis')
from
	sample;
select
	ok (save_match_analysis (id, src ->> 'sourceHash', null, '[]'),
		'Saves a completed review')
from
	sample;
select
	is (match_analysis_review (id) #> '{analysis,questions}',
		'[]'::jsonb,
		'Saved empty review is readable')
from
	sample;
select
	ok (not save_match_analysis (id, src ->> 'sourceHash', null, '[{}]'),
		'Concurrent response cannot replace a newer review')
from
	sample;
update
	sample
set
	src = match_analysis_source (id);
select
	set_round_plan (event, 1, null, script)
from
	fixture;
select
	ok (not save_match_analysis (id, src ->> 'sourceHash', (src ->> 'previousRevision')::uuid, '[{}]'),
		'Changing the script invalidates an in-flight response')
from
	sample;
select
	is (match_analysis_review (id) #> '{analysis,outdated}',
		'true'::jsonb,
		'Older analysis is labeled after a source edit')
from
	sample;
select
	ok (not has_function_privilege('anon', 'public.match_analysis_source(uuid)', 'execute'),
		'Anonymous source access denied');
select
	ok (not has_table_privilege('authenticated', 'public.match_analyses', 'UPDATE'),
		'Clients cannot replace a saved review directly');
select
	ok (not has_function_privilege('authenticated', 'public.save_match_analysis(uuid,text,uuid,jsonb)', 'execute'),
		'Clients cannot forge AI results');
select
	ok (has_function_privilege('service_role', 'public.save_match_analysis(uuid,text,uuid,jsonb)', 'execute'),
		'Edge writer can persist results');
select
	set_round_plan (event, 1, script, null)
from
	fixture;
update
	sample
set
	src = match_analysis_source (id);
select
	throws_ok (format('select confirm_match_analysis(%L,%L,%L,array[]::text[])', id, src ->> 'previousRevision', match_analysis_review (id) ->> 'resultVersion'), 'P0001', 'Choose a team or no point for every question before confirming.', 'An empty review cannot replace the official results')
from
	sample;
select
	save_match_analysis (id, src ->> 'sourceHash', (src ->> 'previousRevision')::uuid, jsonb_build_array(jsonb_build_object('script', src #> '{input,script,0}', 'prompt', 'Question one', 'award', 'team1', 'attempts', jsonb_build_array(jsonb_build_object('team', 'team2', 'ruling', 'rejected', 'answer', 'No'), jsonb_build_object('team', 'team1', 'ruling', 'accepted', 'answer', 'Yes'))), '{"script":null,"prompt":"Extra question","award":"unclear","attempts":[]}'::jsonb))
from
	sample;
create temp table approval as
select
	id,
	match_analysis_review (id) ->> 'resultVersion' version,
	(match_analysis_review (id) #>> '{analysis,revision}')::uuid revision
from
	sample;
grant select on approval to authenticated;
set local role authenticated;
select
	throws_ok (format('select confirm_match_analysis(%L,%L,%L,array[''team1'',''unclear''])', id, revision, version), 'P0001', 'Choose a team or no point for every question before confirming.', 'Unclear awards require a human decision')
from
	approval;
select
	throws_ok (format('select confirm_match_analysis(%L,%L,%L,array[''team1'',''none''])', id, gen_random_uuid (), version), 'P0001', 'The analysis changed. Reopen the review before confirming.', 'Rejects a replaced draft')
from
	approval;
select
	throws_ok (format('select confirm_match_analysis(%L,%L,%L,array[''team1'',''none''])', id, revision, 'old score'), 'P0001', 'The match or its inputs changed. Refresh the match and review the latest results.', 'Rejects stale official results')
from
	approval;
select
	confirm_match_analysis (id, revision, version, array['team1', 'none'])
from
	approval;
select
	is ((
			select
				array_agg(awarded_side order by question_number)
			from
				matchup_decisions
			where
				matchup_id = a.id), array[0, null]::smallint[], 'Writes both a point and an explicit no-award')
from
	approval a;
select
	is ((
			select
				count(*)
			from
				answer_attempts
			where
				matchup_id = a.id), 2::bigint, 'Promotes known attempts')
from
	approval a;
select
	is (match_analysis_review (id) #>> '{official,questions,1,award}',
		'none',
		'Persists the human resolution')
from
	approval;
select
	is (match_analysis_review (id) #>> '{official,confirmedBy}',
		auth.uid ()::text,
		'Records the confirming organizer')
from
	approval;
select
	is ((
			select
				count(*)
			from
				matchup_questions
			where
				matchup_id = a.id), 2::bigint, 'Includes off-script questions')
from
	approval a;
select
	lives_ok (format('select confirm_match_analysis(%L,%L,%L,array[''team1'',''none''])', id, revision, version), 'Retrying the same confirmation is idempotent')
from
	approval;
reset role;
select
	is ((
			select
				event_snapshot #> '{matches,0,awards}'
			from
				competition_results
			where
				event_id = event), jsonb_build_array('North ' || event, null), 'Past-season scoreboard receives the official awards')
from
	fixture;
select
	is ((
			select
				jsonb_array_length(event_snapshot -> 'decisionHistory')
			from
				competition_results
			where
				event_id = event), 2, 'Published standings history contains each decision once')
from
	fixture;
select
	is ((
			select
				jsonb_array_length(event_snapshot -> 'questions')
			from
				competition_results
			where
				event_id = event), 2, 'Published questions include the script and off-script entries')
from
	fixture;
update
	sample
set
	src = match_analysis_source (id);
select
	save_match_analysis (id, src ->> 'sourceHash', (src ->> 'previousRevision')::uuid, '[]')
from
	sample;
select
	is (match_analysis_review (id) #>> '{official,revision}',
		revision::text,
		'Reanalysis keeps the last confirmed review')
from
	approval;
select
	is ((
			select
				count(*)
			from
				matchup_decisions
			where
				matchup_id = a.id), 2::bigint, 'Reanalysis preserves official decisions')
from
	approval a;
select
	ok (not has_function_privilege('anon', 'public.confirm_match_analysis(uuid,uuid,text,text[])', 'execute'),
		'Anonymous users cannot confirm results');
-- Confirm a second draft after another match has acquired snapshot-only history.
update
	competition_results
set
	event_snapshot = jsonb_set(jsonb_set(event_snapshot, '{matches}', (event_snapshot -> 'matches') || '[{"id":"archived","awards":["Other"],"extra":42}]'), '{decisionHistory}', (event_snapshot -> 'decisionHistory') || '[{"matchId":"archived","questionNumber":1,"recordedAt":"2010-01-01T00:00:00Z"}]')
from
	fixture
where
	event_id = event;
update
	sample
set
	src = match_analysis_source (id);
select
	save_match_analysis (id, src ->> 'sourceHash', (src ->> 'previousRevision')::uuid, match_analysis_review (id) #> '{official,questions}')
from
	sample;
select
	confirm_match_analysis (id, (match_analysis_review (id) #>> '{analysis,revision}')::uuid, match_analysis_review (id) ->> 'resultVersion', array['team2', 'team2'])
from
	sample;
select
	is ((
			select
				event_snapshot #> '{matches,0,awards}'
			from
				competition_results
			where
				event_id = event), jsonb_build_array('South ' || event, 'South ' || event), 'Reconfirmation publishes the revised awards')
from
	fixture;
select
	is ((
			select
				count(*)
			from
				event_questions
			where
				event_id = event), 2::bigint, 'Reconfirmation reuses the off-script event question')
from
	fixture;
select
	is ((
			select
				event_snapshot #> '{matches,1}'
			from
				competition_results
			where
				event_id = event), '{"id":"archived","awards":["Other"],"extra":42}'::jsonb, 'Unrelated saved matches survive publication')
from
	fixture;
select
	is ((
			select
				jsonb_array_length(event_snapshot -> 'decisionHistory')
			from
				competition_results
			where
				event_id = event), 3, 'Historical decisions from other matches survive without duplicate confirmed decisions')
from
	fixture;
select
	*
from
	finish ();
rollback;
