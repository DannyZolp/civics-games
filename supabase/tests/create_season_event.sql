begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (9);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () event,
	gen_random_uuid () season,
	gen_random_uuid () missing;
insert into competitions (id, name)
select
	season,
	season::text
from
	fixture;
select
	is (create_season_event (event, season, ' Regionals ', date '2025-04-03'),
		event,
		'Creates the event')
from
	fixture;
select
	is ((
			select
				event_snapshot ->> 'name'
			from
				competition_results
			where
				competition_id = season
				and event_id = event),
			'Regionals',
			'Event is visible in the selected season')
from
	fixture;
select
	is ((
			select
				event_snapshot ->> 'date'
			from
				competition_results
			where
				event_id = event), '2025-04-03', 'Snapshot records the supplied date')
from
	fixture;
select
	is ((
			select
				count(*)
			from
				event_videos
			where
				event_id = event), 0::bigint, 'Creates no media placeholders')
from
	fixture;
select
	is (create_season_event (event, season, 'Regionals', date '2025-04-03'),
		event,
		'Retry returns the same event')
from
	fixture;
select
	throws_ok (format('select create_season_event(%L,%L,%L,current_date)', event, season, 'Another event'), 'P0001', 'This event ID is already in use.', 'Conflicting retry is rejected')
from
	fixture;
select
	throws_ok (format('select create_season_event(%L,%L,%L,current_date)', missing, missing, 'Regional'), '23503', null, 'Missing season fails the operation')
from
	fixture;
select
	is ((
			select
				count(*)
			from
				events
			where
				id = missing), 0::bigint, 'A failed save leaves no orphan event')
from
	fixture;
set local role anon;
select
	throws_ok ('select create_season_event(gen_random_uuid(),gen_random_uuid(),''Regional'',current_date)', '42501', null, 'Anonymous callers cannot create events');
select
	*
from
	finish ();
rollback;
