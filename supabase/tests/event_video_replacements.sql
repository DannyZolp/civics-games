begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (8);
create temp table f as
select
	gen_random_uuid () actor,
	gen_random_uuid () uploader,
	gen_random_uuid () event,
	gen_random_uuid () season,
	gen_random_uuid () video,
	gen_random_uuid () operation;
insert into auth.users (id, role)
select
	actor,
	'authenticated'
from
	f
union all
select
	uploader,
	'authenticated'
from
	f;
insert into competitions (id, name)
select
	season,
	season::text
from
	f;
select
	create_season_event (event, season, 'Replacement fixture', current_date)
from
	f;
insert into event_videos (id, event_id, part_number, created_by, cloudflare_stream_id)
select
	video,
	event,
	1,
	uploader,
	'original'
from
	f;
select
	is (private.lock_video_replacement (actor, event, video, operation, 'original'),
		'pending',
		'Managers can replace the selected recording')
from
	f;
select
	throws_ok (format('select private.lock_video_replacement(%L,%L,%L,%L,%L)', gen_random_uuid (), event, video, operation, 'original'), '42501', null, 'Unverified actors cannot replace recordings')
from
	f;
select
	throws_ok (format('select private.lock_video_replacement(%L,%L,%L,%L,%L)', actor, gen_random_uuid (), video, operation, 'original'), 'P0002', null, 'A different event cannot select this part')
from
	f;
insert into private.event_video_uploads (event_video_id, cloudflare_stream_id, upload_url, expires_at, replacement_id, replacement_by, replaces_stream_id)
select
	video,
	'replacement',
	'https://upload.test/new',
	now(),
	operation,
	actor,
	'original'
from
	f;
select
	is ((
			select
				cloudflare_stream_id
			from
				event_videos
			where
				id = video), 'original', 'Reserving another upload preserves the active UID')
from
	f;
select
	throws_ok (format('select private.lock_video_replacement(%L,%L,%L,%L,%L)', uploader, event, video, operation, 'original'), '42501', null, 'Another manager cannot reuse a private upload reservation')
from
	f;
update
	event_videos
set
	cloudflare_stream_id = 'replacement'
from
	f
where
	id = video;
select
	is (private.lock_video_replacement (actor, event, video, operation, 'original'),
		'linked',
		'A lost commit response can be retried')
from
	f;
select
	throws_ok (format('select private.lock_video_replacement(%L,%L,%L,%L,%L)', actor, event, video, gen_random_uuid (), 'original'), '40001', null, 'A second stale replacement cannot overwrite the winner')
from
	f;
select
	ok (not has_function_privilege('authenticated', 'private.lock_video_replacement(uuid,uuid,uuid,uuid,text)', 'execute'),
		'The Edge Function mediates replacement access');
select
	*
from
	finish ();
rollback;
