begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (18);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () school,
	gen_random_uuid () other_school,
	gen_random_uuid () event,
	gen_random_uuid () season,
	gen_random_uuid () legacy,
	gen_random_uuid () opponent,
	null::uuid first_team,
	null::uuid second_team;
insert into schools (id, name)
select
	school,
	'School ' || school
from
	fixture;
insert into schools (id, name)
select
	other_school,
	'School ' || other_school
from
	fixture;
insert into events (id, name, date)
select
	event,
	'Live event',
	current_date
from
	fixture;
insert into competitions (id, name)
select
	season,
	'Season ' || season
from
	fixture;
insert into teams (id, name)
select
	legacy,
	'School ' || school || ' Team #1'
from
	fixture;
insert into teams (id, name)
select
	opponent,
	'Opponent ' || opponent
from
	fixture;
select
	is ((
			select
				school_id
			from
				teams
			where
				id = legacy), null::uuid, 'Existing names do not infer a school')
from
	fixture;
update
	fixture
set
	first_team = add_school_team (school, target_event => event);
select
	is ((
			select
				name
			from
				teams
			where
				id = first_team), 'School ' || school || ' Team #2', 'A new team skips a taken name')
from
	fixture;
select
	is ((
			select
				count(*)
			from
				event_teams
			where
				event_id = event
				and team_id = first_team),
			1::bigint,
			'The team is on the event hosting roster')
from
	fixture;
select
	is ((
			select
				placements -> 0 ->> 'eventId'
			from
				school_teams
			where
				id = first_team), event::text, 'School lists the live event')
from
	fixture;
update
	fixture
set
	second_team = add_school_team (school, target_season => season);
select
	is ((
			select
				name
			from
				teams
			where
				id = second_team), 'School ' || school || ' Team #3', 'School numbering advances')
from
	fixture;
select
	is ((
			select
				placements -> 0 ->> 'seasonId'
			from
				school_teams
			where
				id = second_team), season::text, 'A team may join a season directly')
from
	fixture;
select
	is (add_school_team (school, legacy, event),
		legacy,
		'Explicit linking preserves the roster team ID')
from
	fixture;
update
	event_teams
set
	checked_in = true
from
	fixture
where
	team_id = legacy
	and event_id = event;
select
	is (add_school_team (school, legacy, event),
		legacy,
		'Re-adding a placement is idempotent')
from
	fixture;
select
	is ((
			select
				checked_in
			from
				event_teams
			where
				team_id = legacy
				and event_id = event),
			true,
			'Existing check-in is retained')
from
	fixture;
select
	throws_ok (format('select add_school_team(%L,%L)', other_school, legacy), 'P0001', 'This team was removed or already belongs to another school.', 'Explicit linking cannot steal another school’s team')
from
	fixture;
select
	throws_ok (format('select add_school_team(%L,null,%L,%L)', school, event, season), 'P0001', 'Choose either an event or a season.', 'Cannot submit contradictory placements')
from
	fixture;
insert into competition_results (event_id, competition_id, event_snapshot)
select
	event,
	season,
	jsonb_build_object('name', 'Saved event', 'teams', jsonb_build_array(t.name), 'matches', jsonb_build_array(jsonb_build_object('teams', jsonb_build_array(o.name, t.name))))
from
	fixture
	join teams t on t.id = legacy
	join teams o on o.id = opponent;
delete from event_teams using fixture
where event_id = event;
select
	is ((
			select
				count(*)
			from
				published_event_teams
			where
				event_id = event), 2::bigint, 'Published rosters and match participants are captured once')
from
	fixture;
select
	is ((
			select
				placements -> 0 ->> 'seasonId'
			from
				school_teams
			where
				id = legacy), season::text, 'Roster changes after publishing preserve historical participation')
from
	fixture;
select
	is ((
			select
				placements -> 0 ->> 'eventName'
			from
				school_teams
			where
				id = legacy), 'Saved event', 'Archived event uses its published name')
from
	fixture;
select
	is ((
			select
				placements
			from
				school_teams
			where
				id = first_team), '[]'::jsonb, 'A team outside the published participants retains no archived placement')
from
	fixture;
select
	throws_ok (format('select add_school_team(%L,null,%L)', school, event), 'P0001', 'This event has published results. Choose its past season instead.', 'Cannot add a new participant to a published result')
from
	fixture;
update
	teams
set
	school_id = null
from
	fixture
where
	id = legacy;
select
	is ((
			select
				count(*)
			from
				published_event_teams
			where
				team_id = legacy), 1::bigint, 'Unlinking a school preserves published team IDs')
from
	fixture;
select
	is ((
			select
				count(*)
			from
				school_teams
			where
				id = legacy), 0::bigint, 'An unlinked team leaves the school directory')
from
	fixture;
select
	*
from
	finish ();
rollback;
