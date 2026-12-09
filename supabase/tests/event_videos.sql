begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (10);
insert into auth.users (id)
	values ('cdac161d-15e0-408e-8d9d-48c821d28eb1');
set local request.jwt.claim.sub = 'cdac161d-15e0-408e-8d9d-48c821d28eb1';
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () event,
	gen_random_uuid () live,
	gen_random_uuid () season;
insert into events (id, name, date)
select
	event,
	'Recorded event',
	current_date
from
	fixture;
insert into events (id, name, date)
select
	live,
	'Live event',
	current_date
from
	fixture;
insert into competitions (id, name)
select
	season,
	season::text
from
	fixture;
insert into competition_results (event_id, competition_id, event_snapshot)
select
	event,
	season,
	'{}'
from
	fixture;
insert into event_videos (event_id)
select
	event
from
	fixture;
insert into event_videos (event_id, part_number)
select
	event,
	2
from
	fixture;
select
	is ((
			select
				array_agg(part_number order by part_number)
			from
				event_videos
			where
				event_id = event), array[1, 2], 'A published event can have ordered recording parts')
from
	fixture;
select
	is ((
			select
				created_by
			from
				event_videos
			where
				event_id = event
				and part_number = 1),
			auth.uid (),
			'Records the authenticated creator')
from
	fixture;
select
	throws_ok (format('insert into event_videos(event_id) values (%L)', live), '23503', null, 'Only published events accept recordings')
from
	fixture;
select
	throws_ok (format('insert into event_videos(event_id) values (%L)', event), '23505', null, 'Part numbers are unique within an event')
from
	fixture;
select
	throws_ok (format('insert into event_videos(event_id, cloudflare_stream_id) values (%L, %L)', event, 'fake'), '42501', null, 'Clients cannot supply a Stream ID')
from
	fixture;
select
	throws_ok ('update event_videos set cloudflare_stream_id=null', '42501', null, 'Clients cannot overwrite a Stream ID');
select
	throws_ok ('select * from private.event_video_uploads', '42501', null, 'Upload links are private');
select
	throws_ok (format('delete from competition_results where event_id=%L', event), '23503', null, 'Removing a published event cannot silently discard recording IDs')
from
	fixture;
set local role anon;
select
	throws_ok ('select * from event_videos', '42501', null, 'Anonymous access is denied');
select
	throws_ok ('insert into event_videos(event_id) values (gen_random_uuid())', '42501', null, 'Anonymous creation is denied');
select
	*
from
	finish ();
rollback;
