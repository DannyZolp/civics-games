begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (33);
insert into auth.users (id, role)
	values ('05bf5f75-0936-4ac6-abf2-00a5e972ce01', 'authenticated');
set local request.jwt.claim.sub = '05bf5f75-0936-4ac6-abf2-00a5e972ce01';
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () event,
	gen_random_uuid () season,
	gen_random_uuid () video,
	gen_random_uuid () second_video,
	gen_random_uuid () north;
insert into competitions (id, name)
select
	season,
	season::text
from
	fixture;
select
	create_season_event (event, season, 'Recorded competition', current_date)
from
	fixture;
insert into teams (id, name)
select
	north,
	'Test North ' || event
from
	fixture;
update
	competition_results r
set
	event_snapshot = r.event_snapshot || '{"customHistory":42}'
from
	fixture f
where
	r.event_id = f.event;
select
	append_event_video (event, video)
from
	fixture;
select
	append_event_video (event, second_video)
from
	fixture;
select
	save_event_video_transcript (v.id, E'WEBVTT\n', (
			select
				jsonb_agg(jsonb_build_object('start_ms', n * 1000, 'end_ms', (n + 1) * 1000, 'text', 'Cue ' || n)
			order by n)
			from generate_series(0, 29) n))
from
	fixture f
	join event_videos v on v.event_id = f.event;
create temporary table proposal as
select
	f.*,
	t.revision,
	jsonb_build_array(jsonb_build_object('name', 'Round 2', 'start_ms', 0, 'end_ms', 10000, 'matchups', jsonb_build_array(jsonb_build_object('team1', ' test north ' || f.event || ' ', 'team2', 'Test South ' || f.event, 'start_ms', 1000, 'end_ms', 9000))), '{"name":"Championship","start_ms":10000,"end_ms":20000,"matchups":[{"team1":"Unsure","team2":"Unsure","start_ms":11000,"end_ms":19000}]}'::jsonb, '{"name":"Closing round","start_ms":20000,"end_ms":30000,"matchups":[]}'::jsonb) rounds
from
	fixture f
	join event_video_transcripts t on t.event_video_id = f.video;
select
	throws_ok (format('select create_event_video_rounds(%L,%L,%L)', video, gen_random_uuid (), rounds), 'P0001', 'The transcript changed. Parse it again before approving.', 'Stale proposals cannot create records')
from
	proposal;
select
	throws_ok (format('select create_event_video_rounds(%L,%L,%L)', video, revision, jsonb_set(rounds, '{1,matchups,0}', jsonb_build_object('team1', 'Same', 'team2', 'same', 'start_ms', 11000, 'end_ms', 19000))), 'P0001', 'A matchup needs two distinct teams.', 'A bad later matchup rejects the entire transaction')
from
	proposal;
select
	is ((
			select
				count(*)
			from
				event_rounds
			where
				event_id = event), 0::bigint, 'Failed creation rolls back earlier rounds')
from
	proposal;
select
	create_event_video_rounds (video, revision, rounds)
from
	proposal;
select
	is ((
			select
				array_agg(round_number order by round_number)
			from
				event_rounds
			where
				event_id = event), array[2, 3, 4], 'Numbered, named and empty rounds get event rows')
from
	proposal;
select
	is ((
			select
				count(*)
			from
				matchups
			where
				event_id = event
				and status = 'Finished'
				and source_video_id = video),
			2::bigint,
			'Finished matchups link to the recording')
from
	proposal;
select
	is ((
			select
				first_team_id
			from
				matchups
			where
				event_id = event
				and round_number = 2),
			north,
			'Team lookup reuses canonical IDs')
from
	proposal;
select
	is ((
			select
				count(*)
			from
				event_teams
			where
				event_id = event), 4::bigint, 'All participants join the event roster')
from
	proposal;
select
	is ((
			select
				count(*)
			from
				event_teams e
				join teams t on e.team_id = t.id
			where
				e.event_id = event
				and name like 'Unsure #%'),
			2::bigint,
			'Unknown opponents have distinct identities')
from
	proposal;
select
	is ((
			select
				count(*)
			from
				published_event_teams
			where
				event_id = event), 4::bigint, 'Published event includes all four teams')
from
	proposal;
select
	is ((
			select
				event_snapshot ->> 'customHistory'
			from
				competition_results
			where
				event_id = event), '42', 'Existing historical data survives')
from
	proposal;
select
	is ((
			select
				jsonb_array_length(event_snapshot -> 'matches')
			from
				competition_results
			where
				event_id = event), 2, 'Snapshot contains both matches')
from
	proposal;
select
	is ((
			select
				created_rounds #>> '{records,1,matchups,0,end_ms}'
			from
				event_videos
			where
				id = video), '19000', 'Matchup offsets survive creation')
from
	proposal;
select
	is ((
			select
				created_rounds #>> '{records,0,matchups,0,matchup_id}'
			from
				event_videos
			where
				id = video), (
				select
					id::text
				from
					matchups
				where
					event_id = event
					and round_number = 2),
				'Recording links to canonical matchup')
	from
		proposal;
select
	create_event_video_rounds (video, revision, rounds)
from
	proposal;
select
	is ((
			select
				count(*)
			from
				event_teams
			where
				event_id = event), 4::bigint, 'Retry reuses unknown participants')
from
	proposal;
select
	create_event_video_rounds (second_video, t.revision, jsonb_build_array(rounds -> 0))
from
	proposal
	join event_video_transcripts t on t.event_video_id = second_video;
select
	is ((
			select
				count(*)
			from
				matchups
			where
				event_id = event), 2::bigint, 'Another recording can cover the same pairing')
from
	proposal;
select
	is ((
			select
				jsonb_array_length(event_snapshot -> 'matches')
			from
				competition_results
			where
				event_id = event), 2, 'No duplicate published match')
from
	proposal;
create temporary table match_transcript as
select
	matchup_transcription (event, m.id) clips
from
	proposal
	join matchups m on m.event_id = event
		and m.round_number = 2;
select
	is (jsonb_array_length(clips),
		2,
		'Both recording parts are returned for the same match')
from
	match_transcript;
select
	is (clips #>> '{0,lines,0,text}',
		'Cue 1',
		'Transcript starts at the match boundary')
from
	match_transcript;
select
	is (clips #>> '{0,lines,-1,text}',
		'Cue 8',
		'Transcript stops before the adjacent cue')
from
	match_transcript;
select
	is (matchup_transcription (gen_random_uuid (), m.id),
		'[]'::jsonb,
		'Another event cannot supply this match recording')
from
	proposal
	join matchups m on m.event_id = event
		and m.round_number = 2;
set local role anon;
select
	throws_ok ('select create_event_video_rounds(gen_random_uuid(),gen_random_uuid(),''[]'')', '42501', null, 'Anonymous creation is denied');
reset role;
select
	ok (not has_function_privilege('authenticated', 'private.delete_event_recording(uuid,uuid,uuid)', 'execute'),
		'API clients cannot bypass provider cleanup');
update
	event_videos v
set
	cloudflare_stream_id = 'current'
from
	proposal
where
	v.id = video;
insert into private.event_video_uploads (event_video_id, cloudflare_stream_id, upload_url, expires_at)
select
	video,
	uid,
	'https://example.invalid/upload',
	now()
from
	proposal
	cross join unnest(array['expired', 'current']) uid;
select
	is (private.delete_event_recording (auth.uid (), gen_random_uuid (), video),
		'{}'::text[],
		'An event cannot delete a different event’s recording')
from
	proposal;
select
	throws_ok (format('select private.delete_event_recording(gen_random_uuid(),%L,%L)', event, video), '42501', null, 'An unknown account cannot delete a recording')
from
	proposal;
revoke delete on public.competitions from authenticated;
select
	throws_ok (format('select private.delete_event_recording(auth.uid(),%L,%L)', event, video), '42501', null, 'Read access alone does not permit recording deletion')
from
	proposal;
grant delete on public.competitions to authenticated;
insert into auth.users (id, role)
	values ('c45a444d-058b-4436-8456-093340d57f97', 'authenticated');
set local request.jwt.claim.sub = 'c45a444d-058b-4436-8456-093340d57f97';
savepoint provider_cleanup;
do $$
begin
	perform
		private.delete_event_recording (auth.uid (), event, video)
	from
		proposal;
end
$$;
rollback to provider_cleanup;
select
	is ((
			select
				count(*)
			from
				private.event_video_uploads
			where
				event_video_id = video), 2::bigint, 'A provider failure restores upload IDs for retry')
from
	proposal;
select
	set_eq (format('select unnest(private.delete_event_recording(auth.uid(),%L,%L))', event, video), array['current', 'expired'], 'Deletion returns current and historical provider IDs')
from
	proposal;
select
	is (private.delete_event_recording (auth.uid (), event, video),
		'{}'::text[],
		'A repeated deletion returns no provider IDs')
from
	proposal;
select
	is ((
			select
				count(*)
			from
				event_video_transcript_lines
			where
				event_video_id = video), 0::bigint, 'Deleting media removes its transcript lines')
from
	proposal;
select
	is ((
			select
				count(*)
			from
				matchups
			where
				event_id = event
				and source_video_id is null
				and status = 'Finished'),
			2::bigint,
			'Imported matches survive deletion of their source video')
from
	proposal;
select
	is (jsonb_array_length(matchup_transcription (event, m.id)),
		1,
		'The other recording remains linked to the matchup')
from
	proposal
	join matchups m on m.event_id = event
		and m.round_number = 2;
select
	throws_ok (format('delete from competitions where id=%L', season), '23503', null, 'A remaining recording still prevents season deletion')
from
	proposal;
do $$
begin
	perform
		private.delete_event_recording (auth.uid (), event, second_video)
	from
		proposal;
end
$$;
select
	lives_ok (format('delete from competitions where id=%L', season), 'The season can be deleted after its last part is removed')
from
	proposal;
select
	*
from
	finish ();
rollback;
