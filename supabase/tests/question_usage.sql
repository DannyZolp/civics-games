begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (17);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () q,
	gen_random_uuid () eid,
	gen_random_uuid () mid1,
	gen_random_uuid () mid2,
	gen_random_uuid () season,
	gen_random_uuid () old_a,
	gen_random_uuid () old_b,
	gen_random_uuid () recent,
	gen_random_uuid () newest;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
select
	q,
	'Usage test',
	'[{"id":"a","text":"Answer"}]',
	'a'
from
	fixture;
select
	is (question_usage (q),
		'{"scripts":[],"timesAsked":0,"lastAskedAt":null}'::jsonb,
		'Unused question has zero asks and no linked script')
from
	fixture;
insert into plans (id, name, created_at)
select
	old_a,
	'A',
	'2024-01-01'::timestamptz
from
	fixture
union all
select
	old_b,
	'B',
	'2024-01-01'::timestamptz
from
	fixture;
insert into plan_questions (plan_id, question_id, position, is_backup)
select
	old_a,
	q,
	1,
	true
from
	fixture
union all
select
	old_b,
	q,
	1,
	false
from
	fixture;
select
	is (jsonb_array_length(question_usage (q) -> 'scripts'),
		2,
		'Scripts with the same creation time are both returned')
from
	fixture;
select
	is (question_usage (q) #> '{scripts,0}',
		jsonb_build_object('id', old_a, 'name', 'A', 'createdAt', '2024-01-01'::timestamptz, 'isBackup', true),
		'Tied scripts retain their creation time and backup role')
from
	fixture;
insert into plans (id, name, created_at)
select
	recent,
	'Recent',
	'2025-01-01T00:00:00Z'
from
	fixture;
insert into plans (id, name)
select
	newest,
	'Newest'
from
	fixture;
insert into plan_questions (plan_id, question_id, position, is_backup)
select
	recent,
	q,
	1,
	true
from
	fixture
union all
select
	newest,
	q,
	1,
	false
from
	fixture;
select
	is (jsonb_array_length(question_usage (q) -> 'scripts'),
		1,
		'A known newest script supersedes older memberships')
from
	fixture;
select
	is (question_usage (q) #> '{scripts,0,id}',
		to_jsonb (newest),
		'Latest script is ordered by creation date')
from
	fixture;
select
	is (question_usage (q) #> '{scripts,0,isBackup}',
		'false'::jsonb,
		'Latest script uses the question as normal')
from
	fixture;
update
	plan_questions
set
	is_backup = true
where
	plan_id = (
		select
			newest
		from
			fixture);
select
	is (question_usage (q) #> '{scripts,0,isBackup}',
		'true'::jsonb,
		'Latest script reflects its backup tag')
from
	fixture;
select
	create_hosted_event (eid, 'Usage test', '2023-04-17'::date, '', 1, array[eid || ' A', eid || ' B'])
from
	fixture;
select
	import_event_questions (eid, array[q])
from
	fixture;
insert into event_rooms (event_id, name)
select
	eid,
	'Usage room'
from
	fixture;
update
	event_teams
set
	checked_in = true
where
	event_id = (
		select
			eid
		from
			fixture);
select
	schedule_match (eid, jsonb_build_object('id', mid, 'round', 1, 'teams', array[eid || ' A', eid || ' B'], 'room', 'Usage room', 'start', starts, 'end', ends, 'questionIds', array[eq.id]), null)
from
	fixture
	join event_questions eq on eq.event_id = eid
	cross join lateral (
		values (mid1, '09:00', '10:00'),
			(mid2, '10:00', '11:00')) matches (mid, starts, ends);
select
	is (question_usage (q) ->> 'timesAsked',
		'0',
		'Scheduling a question does not count as asking it')
from
	fixture;
select
	start_match (eid, mid1)
from
	fixture;
insert into answer_attempts (matchup_id, question_number, attempt_number, team_side, speaker, text, correct)
select
	mid1,
	1,
	n,
	n - 1,
	'Student',
	'Answer',
	false
from
	fixture
	cross join generate_series(1, 2) n;
select
	is (question_usage (q) ->> 'timesAsked',
		'1',
		'Multiple answers prove a single match used the question even without a decision')
from
	fixture;
delete from answer_attempts
where matchup_id = (
		select
			mid1
		from
			fixture);
select
	judge_question (mid1, 1, null)
from
	fixture;
select
	is (question_usage (q) ->> 'timesAsked',
		'1',
		'An explicit no-award counts as asked')
from
	fixture;
select
	start_match (eid, mid2)
from
	fixture;
select
	judge_question (mid2, 1, 0)
from
	fixture;
select
	is (question_usage (q) ->> 'timesAsked',
		'2',
		'A decision in another matchup adds an ask')
from
	fixture;
insert into competitions (id, name)
select
	season,
	season::text
from
	fixture;
select
	publish_event (eid, season)
from
	fixture;
select
	is (question_usage (q) ->> 'timesAsked',
		'2',
		'Publication preserves the count across live and archived events')
from
	fixture;
delete from matchups
where event_id = (
		select
			eid
		from
			fixture);
select
	is (question_usage (q) ->> 'timesAsked',
		'2',
		'Both published matches still count when the live rows are gone')
from
	fixture;
-- Older saved matches can carry a single questionId or an ordered list of local IDs.
update
	competition_results r
set
	event_snapshot = jsonb_set(event_snapshot, '{matches}', jsonb_build_array(jsonb_build_object('id', mid1, 'questionId', eq.id, 'awards', jsonb_build_array(null)), jsonb_build_object('id', mid2, 'questionIds', jsonb_build_array('another', eq.id), 'awards', jsonb_build_array(null))))
from
	fixture
	join event_questions eq on eq.event_id = eid
		and eq.source_question_id = q
where
	r.event_id = eid;
select
	is (question_usage (q) ->> 'timesAsked',
		'1',
		'A single-question legacy result counts, and an unplayed question after the last award does not')
from
	fixture;
update
	competition_results r
set
	event_snapshot = jsonb_set(event_snapshot, '{matches,1,review}', '{"questions":[{},{"attempts":[{"text":"Answer"}]}]}')
from
	fixture
where
	r.event_id = eid;
select
	is (question_usage (q) ->> 'timesAsked',
		'2',
		'A published answer attempt identifies the played question by position')
from
	fixture;
update
	competition_results r
set
	event_snapshot = jsonb_set(event_snapshot, '{matches,1,review}', '{"questions":[{},{"start":0}]}')
from
	fixture
where
	r.event_id = eid;
select
	is (question_usage (q) ->> 'timesAsked',
		'2',
		'A recording cue at the start of the match is evidence the question was asked')
from
	fixture;
select
	is (question_usage (q) ->> 'lastAskedAt',
		'2023-04-17',
		'Last asked dates historical matches by the day of competition')
from
	fixture;
select
	*
from
	finish ();
rollback;
