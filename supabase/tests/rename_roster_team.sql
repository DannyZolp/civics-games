begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (8);
set local role authenticated;
create temporary table f as
select
	gen_random_uuid () event,
	gen_random_uuid () other_event,
	gen_random_uuid () a,
	gen_random_uuid () b,
	gen_random_uuid () room,
	gen_random_uuid ()
	match;
insert into events (id, name, date)
select
	id,
	'Regional',
	current_date
from
	f
	cross join lateral (
		values (event),
			(other_event)) e (id);
insert into teams (id, name)
select
	id,
	id::text
from
	f
	cross join lateral (
		values (a),
			(b)) t (id);
insert into event_teams (event_id, team_id, checked_in)
select
	id,
	team,
	true
from
	f
	cross join lateral (
		values (event, a),
			(event, b),
			(other_event, a)) e (id, team);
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
insert into matchups (id, event_id, round_number, first_team_id, second_team_id, room_id, start_time, end_time)
select
	match,
	event,
	1,
	a,
	b,
	room,
	'12:00',
	'13:00'
from
	f;
select
	throws_ok (format('select rename_roster_team(%L,%L,%L)', event, a, b), 'P0001', 'A team with that name already exists.', 'Disallow duplicate names')
from
	f;
select
	rename_roster_team (event, a::text, 'North ' || a)
from
	f;
select
	ok ((
			select
				event -> 'checkedInTeams' ? ('North ' || f.a)
			from
				hosted_events
			where
				id = f.event), 'Shared team keeps check-in after rename')
from
	f;
select
	is ((
			select
				match #>> '{teams,0}'
			from
				hosted_matches
			where
				id = f.match), 'North ' || a, 'Matchups use the new name')
from
	f;
select
	ok ((
			select
				event -> 'teams' ? f.a::text
			from
				hosted_events
			where
				id = f.other_event), 'Other event keeps its team')
from
	f;
select
	rename_roster_team (event, b::text, 'South ' || b)
from
	f;
select
	is ((
			select
				name
			from
				teams
			where
				id = f.b), 'South ' || b, 'Exclusive team keeps its identity')
from
	f;
select
	throws_ok (format('select rename_roster_team(%L,%L,%L)', event, a, 'stale'), 'P0001', 'The team changed. Reopen its actions to try again.', 'Stale edit is rejected')
from
	f;
select
	set_event_roster (event, array['North ' || a], array['North ' || a, 'South ' || b])
from
	f;
select
	is ((
			select
				match #>> '{teams,1}'
			from
				hosted_matches
			where
				id = f.match), 'South ' || b, 'Deleting an assignment preserves scheduled matchups')
from
	f;
set local role anon;
select
	throws_ok ('select rename_roster_team(gen_random_uuid(),''old'',''new'')', '42501', null, 'Anonymous callers cannot edit teams');
select
	*
from
	finish ();
rollback;
