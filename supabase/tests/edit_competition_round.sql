begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (12);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () event,
	gen_random_uuid () season,
	gen_random_uuid () mid,
	gen_random_uuid () north,
	gen_random_uuid () south,
	gen_random_uuid () room;
insert into competitions (id, name)
select
	season,
	season::text
from
	fixture;
select
	create_season_event (event, season, 'Rounds test', current_date)
from
	fixture;
select
	edit_competition_round (event, season, 'create', 0, 1, 'Opening')
from
	fixture;
select
	edit_competition_round (event, season, 'create', 1, 2, null)
from
	fixture;
select
	throws_ok (format('select edit_competition_round(%L,%L,''create'',1,2)', event, season), 'P0001', 'The rounds have changed. Review the updated event and try again.', 'Stale creation cannot add a duplicate round')
from
	fixture;
select
	is ((
			select
				count(*)
			from
				event_rounds
			where
				event_id = event), 2::bigint, 'Creates real rounds')
from
	fixture;
insert into teams (id, name)
select
	north,
	north::text
from
	fixture
union all
select
	south,
	south::text
from
	fixture;
insert into event_rooms (event_id, id, name)
select
	event,
	room,
	'Room'
from
	fixture;
insert into matchups (id, event_id, round_number, room_id, start_time, end_time, first_team_id, second_team_id)
select
	mid,
	event,
	1,
	room,
	'10:00',
	'11:00',
	north,
	south
from
	fixture;
update
	competition_results
set
	event_snapshot = event_snapshot || jsonb_build_object('matches', jsonb_build_array(jsonb_build_object('id', mid, 'round', 1, 'awards', jsonb_build_array('North'))), 'roundPlans', '{"2":{"questionIds":["saved"]}}'::jsonb, 'other', 'saved')
from
	fixture
where
	event_id = event;
select
	throws_ok (format('select edit_competition_round(%L,%L,''delete'',2,1)', event, season), 'P0001', 'Move the matches out of this round before deleting it.', 'Deletion preserves existing matches')
from
	fixture;
select
	edit_competition_round (event, season, 'rename', 2, 2, 'Final')
from
	fixture;
select
	edit_competition_round (event, season, 'move', 2, 2, null, mid::text, 1)
from
	fixture;
select
	edit_competition_round (event, season, 'move', 2, 2, null, mid::text, 1)
from
	fixture;
select
	is ((
			select
				round_number
			from
				matchups
			where
				id = mid), 2, 'Moves the canonical matchup')
from
	fixture;
select
	is ((
			select
				event_snapshot #>> '{matches,0,round}'
			from
				competition_results
			where
				event_id = event), '2', 'Moves the saved matchup')
from
	fixture;
select
	edit_competition_round (event, season, 'delete', 2, 1)
from
	fixture;
select
	is ((
			select
				round_number
			from
				matchups
			where
				id = mid), 1, 'Compaction retains the matchup identity')
from
	fixture;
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
			'Compacts canonical rounds')
from
	fixture;
select
	is ((
			select
				event_snapshot #>> '{roundNames,1}'
			from
				competition_results
			where
				event_id = event), 'Final', 'Round label follows compaction')
from
	fixture;
select
	is ((
			select
				event_snapshot #>> '{roundPlans,1,questionIds,0}'
			from
				competition_results
			where
				event_id = event), 'saved', 'Round plan follows compaction')
from
	fixture;
select
	is ((
			select
				event_snapshot #>> '{matches,0,awards,0}'
			from
				competition_results
			where
				event_id = event), 'North', 'Preserves saved match decisions')
from
	fixture;
select
	is ((
			select
				event_snapshot ->> 'other'
			from
				competition_results
			where
				event_id = event), 'saved', 'Preserves unrelated fields')
from
	fixture;
set local role anon;
select
	throws_ok ('select public.edit_competition_round(gen_random_uuid(),gen_random_uuid(),''create'',0,1)', '42501', null, 'Anonymous writes denied');
select
	*
from
	finish ();
rollback;
