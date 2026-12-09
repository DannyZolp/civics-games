begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (7);
insert into auth.users (id)
	values ('972ae48a-3478-4f54-a421-1e77cbe02a17');
set local request.jwt.claim.sub = '972ae48a-3478-4f54-a421-1e77cbe02a17';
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
	create_season_event (event, season, 'Rounds', current_date)
from
	fixture;
select
	append_event_video (event, video)
from
	fixture;
select
	save_event_video_transcript (video, E'WEBVTT\n', (
			select
				jsonb_agg(jsonb_build_object('start_ms', n * 1000, 'end_ms', n * 1000 + 1000, 'text', 'Cue ' || n)
			order by n)
			from generate_series(0, 1499) n))
from
	fixture;
create temporary table review as
select
	video,
	(event_video_round_source (video) ->> 'revision')::uuid revision,
	'[{"name":"Round 1","start_ms":1000,"end_ms":1200000}]'::jsonb rounds
from
	fixture;
select
	is (jsonb_array_length(event_video_round_source (video) -> 'cues'),
		1500,
		'One request includes every cue')
from
	review;
select
	throws_ok (format('select create_event_video_rounds(%L,%L,%L)', video, revision, rounds || rounds), 'P0001', 'Round bounds must follow the transcript in order.', 'Overlapping rounds are rejected')
from
	review;
update
	review
set
	rounds = jsonb_set(rounds, '{0,matchups}', '[{"team1":"North","team2":"Unsure","start_ms":1000,"end_ms":15000},{"team1":"Unsure","team2":"Unsure","start_ms":16000,"end_ms":25000}]');
select
	throws_ok (format('select create_event_video_rounds(%L,%L,%L)', video, revision, jsonb_set(rounds, '{0,matchups,0,start_ms}', '0')), 'P0001', 'Matchup bounds must follow the transcript within their round.', 'Matchups cannot start before the round')
from
	review;
select
	throws_ok (format('select create_event_video_rounds(%L,%L,%L)', video, revision, jsonb_set(rounds, '{0,matchups,1,team2}', '""')), 'P0001', 'Each matchup needs two team names or Unsure, a start, and an end.', 'Blank team names are rejected')
from
	review;
select
	save_event_video_transcript (video, E'WEBVTT\n', '[]')
from
	review;
select
	throws_ok (format('select create_event_video_rounds(%L,%L,%L)', video, revision, rounds), 'P0001', 'The transcript changed. Parse it again before approving.', 'Replacing the transcript invalidates a pending proposal')
from
	review;
set local role anon;
select
	throws_ok ('select event_video_round_source(gen_random_uuid())', '42501', null, 'Anonymous reads are denied');
select
	throws_ok ('select create_event_video_rounds(gen_random_uuid(),gen_random_uuid(),''[]'')', '42501', null, 'Anonymous round creation is denied');
select
	*
from
	finish ();
rollback;
