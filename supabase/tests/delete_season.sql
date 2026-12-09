begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (5);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () season,
	gen_random_uuid () first_event,
	gen_random_uuid () second_event;
insert into competitions (id, name)
select
	season,
	season::text
from
	fixture;
select
	create_season_event (first_event, season, 'First event', current_date)
from
	fixture;
select
	create_season_event (second_event, season, 'Second event', current_date)
from
	fixture;
reset role;
insert into event_videos (event_id, part_number)
select
	id,
	part
from
	fixture
	cross join lateral (
		values (first_event, 1),
			(first_event, 2),
			(second_event, 1)) v (id, part);
set local role authenticated;
select
	throws_ok (format('delete from competitions where id=%L', season), '23503', null, 'A season containing event recordings cannot be deleted')
from
	fixture;
reset role;
delete from event_videos
where event_id = (
		select
			first_event
		from
			fixture)
	and part_number = 1;
set local role authenticated;
select
	throws_ok (format('delete from competitions where id=%L', season), '23503', null, 'Removing only the first recording leaves the season protected')
from
	fixture;
reset role;
delete from event_videos
where event_id = (
		select
			first_event
		from
			fixture);
set local role authenticated;
select
	throws_ok (format('delete from competitions where id=%L', season), '23503', null, 'A recording in a different event still blocks deletion')
from
	fixture;
select
	is ((
			select
				count(*)
			from
				competition_results
			where
				competition_id = season), 2::bigint, 'Failed deletions retain both published event results')
from
	fixture;
reset role;
delete from event_videos
where event_id = (
		select
			second_event
		from
			fixture);
set local role authenticated;
delete from competitions
where id = (
		select
			season
		from
			fixture);
select
	ok (not exists (
			select
			from
				competitions
			where
				id = season)
			and not exists (
				select
				from
					competition_results
				where
					competition_id = season), 'Deleting the season after its last recording is removed also removes its published results')
	from
		fixture;
select
	*
from
	finish ();
rollback;
