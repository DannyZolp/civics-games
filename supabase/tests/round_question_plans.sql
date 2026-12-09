begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (7);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () event_id,
	gen_random_uuid () plan_a,
	gen_random_uuid () plan_b,
	gen_random_uuid () first_q,
	gen_random_uuid () second_q;
insert into plans (id, name)
select
	plan_a,
	'Round plan A'
from
	fixture
union all
select
	plan_b,
	'Round plan B'
from
	fixture;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
select
	q,
	'Round question ' || q,
	jsonb_build_array(jsonb_build_object('id', q, 'text', 'Answer')),
	q::text
from
	fixture,
	lateral unnest(array[first_q, second_q]) q;
insert into plan_questions (plan_id, question_id, position)
select
	plan_a,
	second_q,
	1
from
	fixture
union all
select
	plan_a,
	first_q,
	2
from
	fixture
union all
select
	plan_b,
	first_q,
	1
from
	fixture;
select
	create_hosted_event (event_id, 'Round plans test', current_date, '', 2, '{}')
from
	fixture;
select
	is (event -> 'roundPlans',
		'{}'::jsonb,
		'New rounds have no assigned plan')
from
	hosted_events
	join fixture on id = event_id;
select
	set_round_plan (event_id, 1, plan_a, null)
from
	fixture;
select
	set_round_plan (event_id, 2, plan_b, null)
from
	fixture;
select
	is (event #>> '{roundPlans,1,planId}',
		plan_a::text,
		'Round one retains its own plan')
from
	hosted_events
	join fixture on id = event_id;
select
	is (event #>> '{roundPlans,2,planId}',
		plan_b::text,
		'Round two stores a different plan')
from
	hosted_events
	join fixture on id = event_id;
select
	is (event #> '{roundPlans,1,questionIds}',
		jsonb_build_array(second_snapshot.id, first_snapshot.id),
		'Questions use snapshot IDs in plan order')
from
	fixture f
	join hosted_events e on e.id = f.event_id
	join event_questions first_snapshot on first_snapshot.event_id = f.event_id
		and first_snapshot.source_question_id = f.first_q
	join event_questions second_snapshot on second_snapshot.event_id = f.event_id
		and second_snapshot.source_question_id = f.second_q;
select
	is (jsonb_array_length(event -> 'questions'),
		2,
		'Shared questions are imported once')
from
	hosted_events
	join fixture on id = event_id;
select
	throws_ok (format('select set_round_plan(%L, 1, %L, null)', event_id, plan_b), 'P0001', 'The round plan changed. Review the latest selection.', 'Concurrent edits detect a stale plan')
from
	fixture;
select
	set_round_plan (event_id, 1, null, plan_a)
from
	fixture;
select
	is (event -> 'roundPlans',
		jsonb_build_object('2', jsonb_build_object('planId', plan_b, 'questionIds', jsonb_build_array(eq.id))),
		'Clearing round one preserves round two and its questions')
from
	fixture f
	join hosted_events e on e.id = f.event_id
	join event_questions eq on eq.event_id = f.event_id
		and eq.source_question_id = f.first_q;
select
	*
from
	finish ();
rollback;
