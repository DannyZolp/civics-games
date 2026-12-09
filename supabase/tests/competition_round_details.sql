begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (12);
set local role authenticated;
create temporary table f as
select
	gen_random_uuid () event,
	gen_random_uuid () season,
	gen_random_uuid () script,
	gen_random_uuid () replacement,
	gen_random_uuid () question;
insert into competitions (id, name)
select
	season,
	season::text
from
	f;
select
	create_season_event (event, season, 'Round details', current_date)
from
	f;
-- This saved round predates normalized event_rounds and contains no matches.
update
	competition_results
set
	event_snapshot = event_snapshot || '{"roundCount":1,"questions":[{"id":"old","text":"Old question"}]}'
from
	f
where
	event_id = event;
insert into plans (id, name)
select
	script,
	'Original'
from
	f
union all
select
	replacement,
	'Replacement'
from
	f;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
select
	question,
	'Round question',
	'[{"id":"a","text":"Yes"}]',
	'a'
from
	f;
insert into plan_questions (plan_id, question_id, position, is_backup)
select
	script,
	question,
	1,
	true
from
	f;
select
	save_competition_round_details (event, season, 1, 1, null, null, 'Final', script::text)
from
	f;
select
	is ((
			select
				name
			from
				event_rounds
			where
				event_id = event
				and round_number = 1),
			'Final',
			'Creates the normalized row for an empty saved round')
from
	f;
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
			'Assigns the script to the normalized round')
from
	f;
select
	is ((
			select
				event_snapshot #>> '{roundPlans,1,planId}'
			from
				competition_results
			where
				event_id = event), script::text, 'Updates the saved round script')
from
	f;
select
	ok ((
			select
				event_snapshot #>> '{roundPlans,1,backupQuestionIds,0}' = event_snapshot #>> '{questions,1,id}'
			from
				competition_results
			where
				event_id = event), 'Appends questions with their backup flags')
from
	f;
select
	is ((
			select
				event_snapshot #>> '{questions,0,id}'
			from
				competition_results
			where
				event_id = event), 'old', 'Keeps earlier question snapshots')
from
	f;
select
	lives_ok (format('select save_competition_round_details(%L,%L,1,1,null,null,''Final'',%L)', event, season, script), 'Can retry a saved edit')
from
	f;
select
	throws_ok (format('select save_competition_round_details(%L,%L,1,1,''Final'',null,''Wrong label'',%L)', event, season, replacement), 'P0001', 'The round script changed. Reopen the round editor.', 'Rejects concurrent script edits')
from
	f;
select
	is ((
			select
				name
			from
				event_rounds
			where
				event_id = event
				and round_number = 1),
			'Final',
			'Rolls back the label when the script conflicts')
from
	f;
select
	throws_ok (format('select save_competition_round_details(%L,%L,1,1,''old label'',%L,''New'',null)', event, season, script), 'P0001', 'The round name changed. Reopen the round editor.', 'Rejects a stale rename')
from
	f;
select
	save_competition_round_details (event, season, 1, 1, 'Final', script::text, 'Final', null)
from
	f;
select
	is ((
			select
				event_snapshot #>> '{roundPlans,1,planId}'
			from
				competition_results
			where
				event_id = event), null, 'Clears the saved script')
from
	f;
select
	is ((
			select
				plan_id
			from
				event_rounds
			where
				event_id = event
				and round_number = 1),
			null,
			'Clears the normalized script')
from
	f;
set local role anon;
select
	throws_ok ('select save_competition_round_details(gen_random_uuid(),gen_random_uuid(),1,1,null,null,null,null)', '42501', null, 'Anonymous writes denied');
select
	*
from
	finish ();
rollback;
