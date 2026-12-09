begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (4);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () event,
	gen_random_uuid () season,
	'{"name":"Regional","date":"2025-04-03","venue":""}'::jsonb previous;
insert into competitions (id, name)
select
	season,
	season::text
from
	fixture;
select
	create_season_event (event, season, 'Regional', date '2025-04-03')
from
	fixture;
update
	competition_results
set
	event_snapshot = event_snapshot || '{"extraHistory":true}'
where
	event_id = (
		select
			event
		from
			fixture);
select
	update_season_event (event, previous, ' Finals ', date '2025-05-03', ' Madison ')
from
	fixture;
select
	is ((
			select
				jsonb_build_array(name, date, venue)
			from
				events
			where
				id = event), '["Finals","2025-05-03","Madison"]'::jsonb, 'Edits the underlying event')
from
	fixture;
select
	ok ((
			select
				event_snapshot @> '{"name":"Finals","venue":"Madison","date":"2025-05-03","extraHistory":true}'
			from
				competition_results
			where
				event_id = event), 'Updates the published details while preserving the rest of the snapshot')
from
	fixture;
select
	lives_ok (format('select update_season_event(%L,%L,''Finals'',''2025-05-03'',''Madison'')', event, previous), 'Can retry a successful update')
from
	fixture;
select
	throws_ok (format('select update_season_event(%L,%L,''Changed'',''2025-05-03'',''Madison'')', event, previous), 'P0001', 'The event details changed. Reopen the editor to see the latest values.', 'Rejects conflicting stale edits')
from
	fixture;
select
	*
from
	finish ();
rollback;
