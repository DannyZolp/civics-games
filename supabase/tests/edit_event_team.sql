begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (11);
set local role authenticated;
create temporary table f as
select
	gen_random_uuid () event,
	gen_random_uuid () other_event,
	gen_random_uuid () season,
	gen_random_uuid () a,
	gen_random_uuid () b,
	gen_random_uuid () c,
	gen_random_uuid () room,
	gen_random_uuid ()
	match;
insert into competitions (id, name)
select
	season,
	season::text
from
	f;
select
	create_season_event (event, season, 'Finals', current_date)
from
	f;
insert into events (id, name, date)
select
	other_event,
	'Other',
	current_date
from
	f;
insert into teams (id, name)
select
	t,
	t::text
from
	f
	cross join lateral (
		values (a),
			(b),
			(c)) n (t);
insert into event_teams (event_id, team_id, checked_in)
select
	event,
	t,
	t = a
from
	f
	cross join lateral (
		values (a),
			(b),
			(c)) n (t);
insert into event_teams (event_id, team_id)
select
	other_event,
	a
from
	f;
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
	'Room'
from
	f;
insert into matchups (id, event_id, round_number, first_team_id, second_team_id, room_id, start_time, end_time, status)
select
	match,
	event,
	1,
	a,
	c,
	room,
	'12:00',
	'13:00',
	'Finished'
from
	f;
update
	competition_results r
set
	event_snapshot = jsonb_set(h.event, '{matches,0,awards}', jsonb_build_array(a, null, a, c)) || '{"extraHistory":true}'
from
	hosted_events h
	join f on f.event = h.id
where
	r.event_id = h.id;
select
	is (edit_event_team (event, b::text, 'Renamed ' || b, false),
		'Renamed ' || b,
		'Rename a participant')
from
	f;
select
	is ((
			select
				name
			from
				teams
			where
				id = b), 'Renamed ' || b, 'A team exclusive to this event retains its ID')
from
	f;
select
	throws_ok (format('select edit_event_team(%L,%L,%L,true)', event, a, c), 'P0001', 'These teams played each other. Combining them would give a match the same team on both sides.', 'Reject merging opponents')
from
	f;
select
	is (edit_event_team (event, a::text, 'Renamed ' || b, true),
		'Renamed ' || b,
		'Combine two teams')
from
	f;
select
	ok ((
			select
				first_team_id = b
				and second_team_id = c
			from
				matchups
			where
				id = match), 'Match retains ID and side order')
from
	f;
select
	ok ((
			select
				checked_in
			from
				event_teams
			where
				event_id = event
				and team_id = b),
			'Merged roster keeps check-in')
from
	f;
select
	ok (exists (
			select
			from
				event_teams
			where
				event_id = other_event
				and team_id = a),
			'Other events retain the original team')
from
	f;
select
	ok ((
			select
				event_snapshot #> '{matches,0,awards}' = jsonb_build_array('Renamed ' || b, null, 'Renamed ' || b, c)
				and event_snapshot #> '{matches,0,teams}' = jsonb_build_array('Renamed ' || b, c)
				and event_snapshot ->> 'extraHistory' = 'true'
			from
				competition_results
			where
				event_id = event), 'Snapshot preserves awards, unanswered questions, match sides and metadata')
from
	f;
select
	is ((
			select
				count(*)
			from
				published_event_teams
			where
				event_id = event), 2::bigint, 'Published team associations follow the merge')
from
	f;
select
	ok ((
			select
				jsonb_array_length(event_snapshot -> 'teams') = 2
				and event_snapshot -> 'checkedInTeams' = jsonb_build_array('Renamed ' || b)
			from
				competition_results
			where
				event_id = event), 'Published roster consolidates membership and check-in')
from
	f;
set local role anon;
select
	throws_ok ('select edit_event_team(gen_random_uuid(),''old'',''new'',false)', '42501', null, 'Anonymous callers cannot edit team records');
select
	*
from
	finish ();
rollback;
