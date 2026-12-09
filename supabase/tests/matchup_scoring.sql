-- An explicit no-award advances the match and must survive publication.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (6);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () as event_id,
	gen_random_uuid () as match_id,
	gen_random_uuid () as question_id,
	gen_random_uuid () as competition_id;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
select
	question_id,
	'Scoring test',
	jsonb_build_array(jsonb_build_object('id', question_id, 'text', 'Answer')),
	question_id::text
from
	fixture;
select
	create_hosted_event (event_id, 'Scoring test', current_date, '', 1, array[event_id || ' A', event_id || ' B'])
from
	fixture;
select
	import_event_questions (event_id, array[question_id])
from
	fixture;
insert into event_rooms (event_id, name)
select
	event_id,
	'Test room'
from
	fixture;
update
	event_teams
set
	checked_in = true
where
	event_id = (
		select
			event_id
		from
			fixture);
select
	schedule_match (f.event_id, jsonb_build_object('id', f.match_id, 'round', 1, 'teams', array[f.event_id || ' A', f.event_id || ' B'], 'room', 'Test room', 'start', '09:00', 'end', '10:00', 'questionIds', array[q.id]), null)
from
	fixture f
	join event_questions q on q.event_id = f.event_id;
select
	start_match (event_id, match_id)
from
	fixture;
insert into competitions (id, name)
select
	competition_id,
	competition_id::text
from
	fixture;
select
	throws_ok (format('select publish_event(%L, %L)', event_id, competition_id), 'P0001', 'Finish all matchups before saving results.', 'Publishing requires a finished match')
from
	fixture;
select
	judge_question (match_id, 1, null)
from
	fixture;
select
	is (event #> '{matches,0,awards}',
		'[null]'::jsonb,
		'A no-award counts as a decision')
from
	hosted_events
where
	id = (
		select
			event_id
		from
			fixture);
select
	is (event #>> '{matches,0,status}',
		'Finished',
		'The last decision also finishes the match')
from
	hosted_events
where
	id = (
		select
			event_id
		from
			fixture);
select
	throws_ok (format('select judge_question(%L, 1, 0)', match_id), 'P0001', 'This question has already been decided or the matchup is no longer live.', 'A stale judge cannot change the result')
from
	fixture;
select
	publish_event (event_id, competition_id)
from
	fixture;
update
	events
set
	name = 'Edited after publication'
where
	id = (
		select
			event_id
		from
			fixture);
select
	is (event_snapshot ->> 'name',
		'Scoring test',
		'Published results keep their snapshot')
from
	competition_results
where
	event_id = (
		select
			event_id
		from
			fixture);
select
	is (jsonb_array_length(event_snapshot -> 'decisionHistory'),
		1,
		'The archive includes the decision history')
from
	competition_results
where
	event_id = (
		select
			event_id
		from
			fixture);
select
	*
from
	finish ();
rollback;
