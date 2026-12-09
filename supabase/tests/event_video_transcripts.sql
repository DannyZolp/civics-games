begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (12);
insert into auth.users (id)
	values ('b4ea45e9-cedd-4aa9-bd9f-028e476a76ca');
set local request.jwt.claim.sub = 'b4ea45e9-cedd-4aa9-bd9f-028e476a76ca';
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () event,
	gen_random_uuid () season,
	gen_random_uuid () video;
insert into competitions (id, name)
select
	season,
	season::text
from
	fixture;
select
	create_season_event (event, season, 'Recorded event', current_date)
from
	fixture;
select
	is (append_event_video (event, video),
		1,
		'Appends the first part')
from
	fixture;
select
	is (append_event_video (event, video),
		1,
		'A retried append reuses its part')
from
	fixture;
select
	is (append_event_video (event, gen_random_uuid ()),
		2,
		'Further parts retain their order')
from
	fixture;
select
	save_event_video_transcript (video, E'WEBVTT\n\n00:00:00.000 --> 00:00:02.100\nOne\n\n00:00:02.100 --> 00:00:04.000\nTwo\n', '[{"start_ms":0,"end_ms":2100,"text":"One"},{"start_ms":2100,"end_ms":4000,"text":"Two"}]')
from
	fixture;
select
	is ((
			select
				array_agg(text_content order by cue_number)
			from
				event_video_transcript_lines
			where
				event_video_id = video
				and start_ms < 2101
				and end_ms > 2099),
			array['One', 'Two'],
			'Overlap includes cues spanning either side of the window')
from
	fixture;
select
	is ((
			select
				count(*)
			from
				event_video_transcript_lines
			where
				event_video_id = video
				and start_ms < 4000
				and end_ms > 2100),
			1::bigint,
			'A cue ending at the window start is excluded')
from
	fixture;
select
	throws_ok (format('select save_event_video_transcript(%L, E''WEBVTT\n'', %L)', video, '[{"start_ms":1,"end_ms":0,"text":"Oops"}]'), '23514', null, 'Rejects reversed cues')
from
	fixture;
select
	is ((
			select
				count(*)
			from
				event_video_transcript_lines
			where
				event_video_id = video), 2::bigint, 'A failed replacement retains the previous cues')
from
	fixture;
set local request.jwt.claim.sub = 'ee48d919-0c21-423e-bae6-41453b16b6a5';
select
	throws_ok (format('select save_event_video_transcript(%L, E''WEBVTT\n'', %L)', video, '[]'), '42501', null, 'Only the uploader can replace a transcript')
from
	fixture;
select
	ok ((
			select
				vtt like '%Two%'
			from
				event_video_transcripts
			where
				event_video_id = video), 'Signed-in viewers can retrieve the complete WebVTT')
from
	fixture;
select
	throws_ok ('delete from event_video_transcript_lines', '42501', null, 'Direct cue edits are denied');
set local request.jwt.claim.sub = 'b4ea45e9-cedd-4aa9-bd9f-028e476a76ca';
select
	save_event_video_transcript (video, E'WEBVTT\n\n', '[]')
from
	fixture;
select
	is ((
			select
				count(*)
			from
				event_video_transcript_lines
			where
				event_video_id = video), 0::bigint, 'A silent transcript replaces all previous cues')
from
	fixture;
set local role anon;
select
	throws_ok ('select * from event_video_transcripts', '42501', null, 'Anonymous transcript reads are denied');
select
	*
from
	finish ();
rollback;
