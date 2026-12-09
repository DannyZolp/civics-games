begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (10);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () script,
	gen_random_uuid () other_script,
	gen_random_uuid () q1,
	gen_random_uuid () q2,
	gen_random_uuid () q3,
	gen_random_uuid () eid,
	gen_random_uuid () mid;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
select
	q,
	'Question ' || q,
	jsonb_build_array(jsonb_build_object('id', q, 'text', 'Answer')),
	q::text
from
	fixture,
	lateral unnest(array[q1, q2, q3]) q;
select
	save_planner_item (jsonb_build_object('kind', 'plan', 'id', script, 'name', 'Backups', 'questionIds', array[q1, q2, q3]), null)
from
	fixture;
select
	save_planner_item (jsonb_build_object('kind', 'plan', 'id', other_script, 'name', 'Other script', 'questionIds', array[q2]), null)
from
	fixture;
create temporary view current_script as
select
	to_jsonb (p) item
from
	planner_items p,
	fixture f
where
	p.id = f.script;
select
	set_script_question_backup (script, q2, true)
from
	fixture;
select
	set_script_question_backup (script, q3, true)
from
	fixture;
select
	is (item -> 'questionIds',
		to_jsonb (array[q1, q2, q3]),
		'Tagging keeps the ordered list intact')
from
	current_script,
	fixture;
select
	is ("backupQuestionIds",
		'{}'::uuid[],
		'The same bank question can be expected in another script')
from
	planner_items,
	fixture
where
	id = other_script;
select
	save_planner_item (item || jsonb_build_object('questionIds', array[q2, q1]), item)
from
	current_script,
	fixture;
select
	is (item -> 'questionIds',
		to_jsonb (array[q2, q1]),
		'A backup can precede an expected question')
from
	current_script,
	fixture;
select
	is (item -> 'backupQuestionIds',
		to_jsonb (array[q2]),
		'Reordering and removing retain only selected tags')
from
	current_script,
	fixture;
select
	throws_ok (format('select set_script_question_backup(%L,%L,true)', script, q3), 'P0001', 'This question is no longer in the script.', 'A removed question cannot be retagged')
from
	fixture;
select
	save_planner_item (item || jsonb_build_object('questionIds', array[q2, q1, q3]), item)
from
	current_script,
	fixture;
select
	is (item -> 'backupQuestionIds',
		to_jsonb (array[q2]),
		'A re-added question defaults to expected')
from
	current_script,
	fixture;
select
	create_hosted_event (eid, 'Backup test', current_date, '', 2, array[eid || ' A', eid || ' B'])
from
	fixture;
select
	set_round_plan (eid, 1, script, null)
from
	fixture;
insert into event_rooms (event_id, name)
select
	eid,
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
			eid
		from
			fixture);
create temporary view round_script as
select
	event #> '{roundPlans,1}' as script_data
from
	hosted_events,
	fixture
where
	id = eid;
select
	save_planner_item (item || jsonb_build_object('backupQuestionIds', '[]'::jsonb), item)
from
	current_script;
select
	is (script_data -> 'backupQuestionIds',
		jsonb_build_array(script_data #>> '{questionIds,0}'),
		'An assigned round keeps its ordered script snapshot when the source is edited')
from
	round_script;
select
	schedule_match (eid, jsonb_build_object('id', mid, 'round', 1, 'teams', array[eid || ' A', eid || ' B'], 'room', 'Test room', 'start', '09:00', 'end', '10:00', 'questionIds', script_data -> 'questionIds'), null)
from
	fixture,
	round_script;
create temporary view current_match as
select
	match
from
	hosted_matches,
	fixture
where
	id = mid;
select
	is (match -> 'backupQuestionIds',
		jsonb_build_array(match #>> '{questionIds,0}'),
		'Judge receives the backup tag in play order')
from
	current_match;
select
	set_round_plan (eid, 1, script, script)
from
	fixture;
select
	schedule_match (eid, match || jsonb_build_object('questionIds', jsonb_build_array(match #>> '{questionIds,1}', match #>> '{questionIds,0}')), match)
from
	fixture,
	current_match;
select
	is (match -> 'backupQuestionIds',
		jsonb_build_array(match #>> '{questionIds,1}'),
		'Editing an existing match preserves the tag on its question')
from
	current_match;
select
	set_round_plan (eid, 2, other_script, null)
from
	fixture;
select
	schedule_match (eid, match || jsonb_build_object('round', 2, 'questionIds', jsonb_build_array(match #>> '{questionIds,1}')), match)
from
	fixture,
	current_match;
select
	ok (not (match ? 'backupQuestionIds'),
		'Moving the match to another round takes that round’s tags')
from
	current_match;
select
	*
from
	finish ();
rollback;
