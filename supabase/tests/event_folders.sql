begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (9);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () as season_a,
	gen_random_uuid () as season_b,
	gen_random_uuid () as standalone,
	gen_random_uuid () as filed;
insert into competitions (id, name)
select
	season_a,
	season_a::text
from
	fixture
union all
select
	season_b,
	season_b::text
from
	fixture;
select
	create_hosted_event (standalone, 'Standalone', current_date, '', 1, '{}'::text[])
from
	fixture;
select
	create_season_event (filed, season_a, 'Season event', current_date)
from
	fixture;
select
	ok ((
			select
				season_id is null
			from
				event_directory
			where
				id = standalone), 'Hosted events start unassigned')
from
	fixture;
select
	is ((
			select
				season_id
			from
				event_directory
			where
				id = filed), season_a, 'Past-season events start in their season')
from
	fixture;
select
	move_event_directory_item ('event', standalone, null, season_a, filed)
from
	fixture;
select
	is ((
			select
				array_agg(id order by directory_position)
			from
				events
			where
				season_id = season_a), array[standalone, filed], 'Insert before a sibling in a season')
from
	fixture;
select
	throws_ok (format('select move_event_directory_item(%L,%L,null,%L,null)', 'event', standalone, season_b), 'P0001', null, 'Reject a stale source folder')
from
	fixture;
select
	throws_ok (format('select move_event_directory_item(%L,%L,%L,%L,%L)', 'event', standalone, season_a, season_b, filed), 'P0001', null, 'Reject a destination sibling in a different folder')
from
	fixture;
select
	move_event_directory_item ('event', standalone, season_a, season_b, null)
from
	fixture;
select
	move_event_directory_item ('event', filed, season_a, null, null)
from
	fixture;
select
	is ((
			select
				competition_id
			from
				competition_results
			where
				event_id = filed), season_a, 'Moving a published event leaves its archive intact')
from
	fixture;
select
	move_event_directory_item ('season', season_b, null, null, season_a)
from
	fixture;
select
	ok ((
			select
				directory_position
			from
				competitions
			where
				id = season_b) < (
				select
					directory_position
				from
					competitions
				where
					id = season_a), 'Reorder season folders')
	from
		fixture;
select
	throws_ok (format('select move_event_directory_item(%L,%L,null,%L,null)', 'season', season_a, season_b), 'P0001', null, 'Reject nested seasons')
from
	fixture;
delete from competitions
where id in (
		select
			season_b
		from
			fixture);
select
	ok ((
			select
				season_id is null
			from
				events
			where
				id = standalone), 'Deleting a folder returns its event to the top level')
from
	fixture;
select
	*
from
	finish ();
rollback;
