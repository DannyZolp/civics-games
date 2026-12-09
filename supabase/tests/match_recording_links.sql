begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (11);
set local role authenticated;
create temporary table f as
select
	gen_random_uuid () season,
	gen_random_uuid () event,
	gen_random_uuid () other_event,
	gen_random_uuid ()
	match,
	gen_random_uuid () team_a,
	gen_random_uuid () team_b,
	gen_random_uuid () room;
insert into competitions (id, name)
select
	season,
	season::text
from
	f;
select
	create_season_event (event, season, 'Recorded event', current_date)
from
	f;
select
	create_season_event (other_event, season, 'Other event', current_date)
from
	f;
insert into teams (id, name)
select
	t,
	t::text
from
	f
	cross join lateral (
		values (team_a),
			(team_b)) ids (t);
insert into event_rounds (event_id, round_number)
select
	event,
	1
from
	f;
insert into event_rooms (event_id, id, name)
select
	event,
	room,
	'Studio'
from
	f;
insert into matchups (id, event_id, round_number, first_team_id, second_team_id, room_id, start_time, end_time, status)
select
	match,
	event,
	1,
	team_a,
	team_b,
	room,
	'10:00',
	'10:30',
	'Finished'
from
	f;
insert into matchup_recordings (matchup_id, kind, src)
select
	match,
	'audio',
	'live.mp3'
from
	f;
select
	throws_ok (format('delete from competitions where id=%L', season), '23503', 'Season contains linked media.', 'A live recording protects the season even when absent from the published snapshot')
from
	f;
select
	is (list_match_recording_links (event) #>> '{0,src}',
		'live.mp3',
		'A live-only recording appears in Media')
from
	f;
update
	competition_results r
set
	event_snapshot = h.event
from
	hosted_events h
	join f on f.event = h.id
where
	r.event_id = h.id;
select
	is (jsonb_array_length(list_match_recording_links (event)),
		1,
		'One URL on both versions appears once')
from
	f;
update
	matchup_recordings
set
	src = 'replacement.mp3'
where
	matchup_id = (
		select
			match
		from
			f);
select
	is (jsonb_array_length(list_match_recording_links (event)),
		2,
		'Different live and published URLs can be removed individually')
from
	f;
select
	remove_match_recording_link (other_event, match::text, 'live.mp3')
from
	f;
select
	is (jsonb_array_length(list_match_recording_links (event)),
		2,
		'Removal is scoped to the requested event')
from
	f;
select
	remove_match_recording_link (event, match::text, 'live.mp3')
from
	f;
select
	remove_match_recording_link (event, match::text, 'live.mp3')
from
	f;
select
	ok (list_match_recording_links (event) #>> '{0,src}' = 'replacement.mp3'
		and jsonb_array_length(list_match_recording_links (event)) = 1,
		'A retry preserves a concurrent replacement')
from
	f;
update
	competition_results r
set
	event_snapshot = h.event
from
	hosted_events h
	join f on f.event = h.id
where
	r.event_id = h.id;
delete from matchup_recordings
where matchup_id = (
		select
			match
		from
			f);
select
	throws_ok (format('delete from competitions where id=%L', season), '23503', 'Season contains linked media.', 'Published-only recordings also block season deletion')
from
	f;
insert into matchup_recordings (matchup_id, kind, src)
select
	match,
	'audio',
	'replacement.mp3'
from
	f;
create temporary table previous_snapshot as
select
	event_snapshot
from
	competition_results
where
	event_id = (
		select
			event
		from
			f);
select
	remove_match_recording_link (event, match::text, 'replacement.mp3')
from
	f;
select
	is (list_match_recording_links (event),
		'[]'::jsonb,
		'Removing the confirmed URL detaches both matching copies')
from
	f;
select
	is ((
			select
				event_snapshot
			from
				competition_results
			where
				event_id = event), (
				select
					jsonb_set(event_snapshot, '{matches,0,review,recording}', 'null'::jsonb)
				from
					previous_snapshot),
				'The rest of the published review stays intact')
	from
		f;
select
	lives_ok (format('delete from competitions where id=%L', season), 'An organizer can delete the season after its final link is removed')
from
	f;
set local role anon;
select
	throws_ok ('select remove_match_recording_link(gen_random_uuid(),''match'',''x'')', '42501', null, 'Anonymous callers cannot remove recordings');
select
	*
from
	finish ();
rollback;
