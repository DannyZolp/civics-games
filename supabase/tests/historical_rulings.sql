begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (19);
set local role authenticated;
create temp table f as
select
	gen_random_uuid () event,
	gen_random_uuid () season,
	gen_random_uuid () mid,
	gen_random_uuid () plan,
	gen_random_uuid () a,
	gen_random_uuid () b,
	gen_random_uuid () c,
	gen_random_uuid () rev;
insert into competitions (id, name)
select
	season,
	season::text
from
	f;
select
	create_season_event (event, season, 'Ruling fixture', current_date)
from
	f;
select
	edit_competition_round (event, season, 'create', 0, 1, 'Final')
from
	f;
select
	create_competition_match (event, season, 1, 1, mid, null, array[event || ' North', event || ' South'])
from
	f;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
select
	id,
	id::text,
	'[{"id":"a","text":"Answer"}]',
	'a'
from
	f,
	lateral (
		values (a),
			(b),
			(c)) items (id);
insert into plans (id, name)
select
	plan,
	plan::text
from
	f;
insert into plan_questions (plan_id, question_id, position)
select
	plan,
	id,
	n
from
	f,
	lateral (
		values (a, 1),
			(b, 2),
			(c, 3)) items (id, n);
select
	set_round_plan (event, 1, plan, null)
from
	f;
create temp table ids as
select
	r.plan_question_ids[1] x,
	r.plan_question_ids[2] y,
	r.plan_question_ids[3] z
from
	f
	join event_rounds r on r.event_id = event
		and r.round_number = 1;
insert into matchup_questions (event_id, matchup_id, event_question_id, question_number)
select
	event,
	mid,
	id,
	n
from
	f,
	ids,
	lateral (
		values (x, 1),
			(y, 2)) items (id, n);
select
	publish_event (event, season)
from
	f;
create temp view saved as
select
	r.event_snapshot #> '{matches,0}' m,
	r.event_snapshot s
from
	f
	join competition_results r on r.event_id = event;
create temp table original as
select
	m
from
	saved;
select
	ok (not has_function_privilege('anon', 'public.save_historical_ruling(uuid,text,jsonb,text,integer,jsonb,text,boolean)', 'EXECUTE'),
		'Only authorized callers may correct a ruling');
select
	save_historical_ruling (event, mid::text, m, z::text, null, null, 'team2', false)
from
	f,
	ids,
	saved;
select
	is (m -> 'awards',
		jsonb_build_array(event || ' South'),
		'An unused script question awards exactly one point')
from
	f,
	saved;
select
	is (m -> 'awardQuestionIds',
		to_jsonb (array[z]),
		'Skipping unplayed questions does not create no-awards for them')
from
	ids,
	saved;
select
	is (h.match -> 'awardQuestionIds',
		to_jsonb (array[z]),
		'The republishable hosted match identifies sparse decisions')
from
	f,
	ids
	join hosted_matches h on true
where
	h.id = mid;
select
	is ((question_usage (a) ->> 'timesAsked')::int,
		0,
		'The first unused scheduled question is still unasked')
from
	f;
select
	is ((question_usage (c) ->> 'timesAsked')::int,
		1,
		'The newly ruled script question is counted as asked')
from
	f;
select
	lives_ok (format('select save_historical_ruling(%L,%L,%L,%L,null,null,%L,false)', event, mid, m, z, 'team2'), 'Retrying the same save does not add another decision')
from
	f,
	ids,
	original;
select
	throws_ok (format('select save_historical_ruling(%L,%L,%L,%L,null,null,%L,true)', event, mid, m, z, 'team1'), 'P0001', null, 'A stale edit cannot overwrite the new ruling')
from
	f,
	ids,
	original;
select
	save_historical_ruling (event, mid::text, m, z::text, 2, null, 'team1', true)
from
	f,
	ids,
	saved;
select
	is (m -> 'overruledQuestionIds',
		to_jsonb (array[z]),
		'Overruled names only the corrected occurrence')
from
	ids,
	saved;
select
	is ((
			select
				awarded_side
			from
				matchup_decisions
			where
				matchup_id = mid
				and question_number = 3),
			0::smallint,
			'Canonical match decision credits the corrected side')
from
	f;
select
	is (jsonb_array_length(s -> 'decisionHistory'),
		1,
		'Corrections preserve the original standings timeline entry')
from
	saved;
select
	save_historical_ruling (event, mid::text, m, z::text, 2, null, 'none', false)
from
	f,
	ids,
	saved;
select
	is (m -> 'awards',
		'[null]'::jsonb,
		'An explicit no-point clerical fix removes the prior point')
from
	saved;
select
	is (m -> 'overruledQuestionIds',
		'[]'::jsonb,
		'A clerical fix can omit the public Overruled marker')
from
	saved;
reset role;
select
	save_match_analysis (mid, match_analysis_source (mid) ->> 'sourceHash', null, jsonb_build_array(jsonb_build_object('script', jsonb_build_object('id', x, 'text', 'A'), 'prompt', 'First', 'award', 'team2', 'attempts', '[]'::jsonb), jsonb_build_object('script', jsonb_build_object('id', x, 'text', 'A'), 'prompt', 'Repeat', 'award', 'team2', 'attempts', '[]'::jsonb)))
from
	f,
	ids;
set local role authenticated;
select
	save_historical_ruling (event, mid::text, m, x::text, null, jsonb_build_object('revision', ma.revision, 'index', 1), 'team1', true)
from
	f,
	ids,
	saved,
	match_analyses ma
where
	ma.matchup_id = mid;
select
	ok (m #>> '{questionIds,3}' <> x::text
		and m #>> array['rulingSources', m #>> '{questionIds,3}', 'index'] = '1',
		'The repeated transcript occurrence gets its own persistent ID and review reference')
from
	ids,
	saved;
select
	throws_ok (format('select save_historical_ruling(%L,%L,%L,null,null,%L,%L,false)', event, mid, m, jsonb_build_object('revision', gen_random_uuid (), 'index', 0), 'team2'), 'P0001', null, 'A stale transcript cannot be bound by position alone')
from
	f,
	saved;
select
	confirm_match_analysis (mid, ma.revision, match_analysis_review (mid) ->> 'resultVersion', array['team2', 'team2'])
from
	f,
	match_analyses ma
where
	ma.matchup_id = mid;
select
	ok (not (m ?| array['overruledQuestionIds', 'awardQuestionIds', 'rulingSources']),
		'Explicit replacement by a confirmed transcript clears superseded sparse metadata')
from
	saved;
select
	save_historical_ruling (event, mid::text, m, m #>> '{questionIds,1}', 1, null, 'team1', true)
from
	f,
	saved;
select
	is (match_analysis_review (mid) #>> '{official,questions,1,award}',
		'team1',
		'The confirmed review and corrected official score agree')
from
	f;
select
	is (match_analysis_review (mid) #>> '{analysis,questions,1,award}',
		'team2',
		'The original analysis evidence is preserved')
from
	f;
update
	competition_results r
set
	event_snapshot = jsonb_set(event_snapshot, '{matches}', (event_snapshot -> 'matches') || jsonb_build_array(jsonb_build_object('id', 'legacy-id', 'round', 1, 'teams', jsonb_build_array('Old A', 'Old B'), 'awards', jsonb_build_array('Old A'), 'review', '{"questions":[{"text":"First","attempts":[]},{"text":"Second","attempts":[]}]}'::jsonb)))
from
	f
where
	r.event_id = event;
select
	save_historical_ruling (event, 'legacy-id', s #> '{matches,1}', null, 1, null, 'team2', false)
from
	f,
	saved;
select
	ok (s #>> '{matches,1,awards,1}' = 'Old B'
		and s #>> '{matches,1,questionIds,1}' = s #>> '{matches,1,awardQuestionIds,1}'
		and s #>> '{matches,0,awards,1}' = event || ' North',
		'An archived occurrence with no IDs can be corrected independently of other matches')
from
	f,
	saved;
select
	*
from
	finish ();
rollback;
