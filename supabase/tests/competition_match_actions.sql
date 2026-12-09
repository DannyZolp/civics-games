begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (16);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () event,
	gen_random_uuid () season,
	gen_random_uuid () mid,
	gen_random_uuid () first_id,
	gen_random_uuid () second_id,
	gen_random_uuid () third_id,
	gen_random_uuid () script,
	gen_random_uuid () question,
	gen_random_uuid () room;
insert into competitions (id, name)
select
	season,
	season::text
from
	fixture;
select
	create_season_event (event, season, 'Match actions test', current_date)
from
	fixture;
select
	edit_competition_round (event, season, 'create', 0, 1, 'Opening')
from
	fixture;
insert into teams (id, name)
select
	team,
	team::text
from
	fixture,
	unnest(array[first_id, second_id, third_id]) team;
insert into event_rooms (event_id, id, name)
select
	event,
	room,
	'Main'
from
	fixture;
insert into matchups (event_id, id, round_number, room_id, start_time, end_time, first_team_id, second_team_id)
select
	event,
	mid,
	1,
	room,
	'10:00',
	'11:00',
	first_id,
	second_id
from
	fixture;
insert into plans (id, name)
select
	script,
	'Test script'
from
	fixture;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
select
	question,
	'A question',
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
create temporary table original as
select
	match || jsonb_build_object('awards', jsonb_build_array(first_id, null, second_id)) saved,
	jsonb_build_object('name', 'Final match', 'teams', jsonb_build_array(second_id, third_id), 'planId', script) changes
from
	hosted_matches,
	fixture
where
	id = mid;
update
	competition_results
set
	event_snapshot = event_snapshot || jsonb_build_object('teams', jsonb_build_array(first_id, second_id, third_id), 'matches', jsonb_build_array(saved), 'decisionHistory', jsonb_build_array(jsonb_build_object('matchId', mid, 'questionNumber', 1)))
from
	fixture,
	original
where
	event_id = event;
select
	save_competition_match (event, season, saved, null, changes)
from
	fixture,
	original;
select
	is ((
			select
				match ->> 'name'
			from
				hosted_matches
			where
				id = mid), 'Final match', 'Canonical match name is exposed')
from
	fixture;
select
	is ((
			select
				match -> 'teams'
			from
				hosted_matches
			where
				id = mid), changes -> 'teams', 'Canonical participants change')
from
	fixture,
	original;
select
	is ((
			select
				event_snapshot #> '{matches,0,awards}'
			from
				competition_results
			where
				event_id = event), jsonb_build_array(second_id, null, third_id), 'Past awards follow the two sides, including no award')
from
	fixture;
select
	is ((
			select
				plan_id
			from
				event_rounds
			where
				event_id = event
				and round_number = 1),
			script,
			'Applies the script to the round')
from
	fixture;
select
	is ((
			select
				event_snapshot #>> '{roundPlans,1,planId}'
			from
				competition_results
			where
				event_id = event), script::text, 'Published round references the selected script')
from
	fixture;
select
	ok ((
			select
				event_snapshot #>> '{roundPlans,1,backupQuestionIds,0}' = event_snapshot #>> '{questions,0,id}'
			from
				competition_results
			where
				event_id = event), 'Carries through script question references and backup status')
from
	fixture;
select
	lives_ok (format('select save_competition_match(%L,%L,%L,null,%L)', event, season, saved, changes), 'Edit can be retried')
from
	fixture,
	original;
select
	throws_ok (format('select save_competition_match(%L,%L,%L,null,%L)', event, season, saved, changes || '{"name":"Stale"}'), 'P0001', 'This match or its round script changed. Reopen the editor.', 'Rejects a stale edit')
from
	fixture,
	original;
select
	throws_ok (format('select save_competition_match(%L,%L,%L,null,null)', event, season, saved), 'P0001', 'This match changed. Reopen it before deleting.', 'Rejects a stale deletion')
from
	fixture,
	original;
select
	save_competition_match (event, season, event_snapshot #> '{matches,0}', script::text, changes || '{"planId":null}')
from
	competition_results,
	fixture,
	original
where
	event_id = event;
select
	is ((
			select
				event_snapshot #>> '{roundPlans,1,planId}'
			from
				competition_results
			where
				event_id = event), null, 'Clears the round script')
from
	fixture;
create temporary table confirmed as
select
	event_snapshot #> '{matches,0}' saved
from
	competition_results,
	fixture
where
	event_id = event;
select
	save_competition_match (event, season, saved, null, null)
from
	fixture,
	confirmed;
select
	is ((
			select
				count(*)
			from
				matchups
			where
				id = mid), 0::bigint, 'Removes the canonical match')
from
	fixture;
select
	is ((
			select
				event_snapshot -> 'decisionHistory'
			from
				competition_results
			where
				event_id = event), '[]'::jsonb, 'Removes the match history')
from
	fixture;
select
	is ((
			select
				event_snapshot -> 'matches'
			from
				competition_results
			where
				event_id = event), '[]'::jsonb, 'Removes the published match')
from
	fixture;
select
	lives_ok (format('select save_competition_match(%L,%L,%L,null,null)', event, season, saved), 'Delete can be retried')
from
	fixture,
	confirmed;
update
	competition_results
set
	event_snapshot = jsonb_set(event_snapshot, '{matches}', jsonb_build_array(saved))
from
	fixture,
	original
where
	event_id = event;
select
	lives_ok (format('select save_competition_match(%L,%L,%L,null,%L)', event, season, saved, changes), 'Supports a snapshot-only match')
from
	fixture,
	original;
set local role anon;
select
	throws_ok ('select public.save_competition_match(gen_random_uuid(),gen_random_uuid(),null,null,null)', '42501', null, 'Anonymous edits denied');
select
	*
from
	finish ();
rollback;
