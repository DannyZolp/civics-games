begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (8);
select
	ok (not has_function_privilege('anon', 'public.create_competition_team(uuid,uuid,text)', 'execute'),
		'Only authenticated organizers can create event participants');
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () event,
	gen_random_uuid () season,
	gen_random_uuid ()::text || ' North' team_name;
insert into competitions (id, name)
select
	season,
	season::text
from
	fixture;
select
	create_season_event (event, season, 'Teams table test', current_date)
from
	fixture;
insert into teams (name)
select
	team_name
from
	fixture;
select
	create_competition_team (event, season, upper(team_name))
from
	fixture;
select
	is ((
			select
				event_snapshot -> 'teams'
			from
				competition_results
			where
				event_id = event), jsonb_build_array(team_name), 'Reuses the canonical team and its display name')
from
	fixture;
select
	is ((
			select
				count(*)::int
			from
				event_teams
			where
				event_id = event), 1, 'Adds the team to the live event roster')
from
	fixture;
select
	is ((
			select
				count(*)::int
			from
				published_event_teams
			where
				event_id = event), 1, 'Adds the team to the published event roster')
from
	fixture;
select
	create_competition_team (event, season, team_name)
from
	fixture;
select
	is ((
			select
				jsonb_array_length(event_snapshot -> 'teams')
			from
				competition_results
			where
				event_id = event), 1, 'A retried creation is idempotent')
from
	fixture;
select
	create_competition_team (event, season, team_name || ' B')
from
	fixture;
select
	is ((
			select
				event_snapshot -> 'teams'
			from
				competition_results
			where
				event_id = event), jsonb_build_array(team_name, team_name || ' B'), 'A new team can be created without replacing other participants')
from
	fixture;
select
	throws_ok (format('select create_competition_team(%L,%L,%L)', event, gen_random_uuid (), team_name), 'P0002', 'query returned no rows', 'Checks season membership')
from
	fixture;
select
	throws_ok (format('select create_competition_team(%L,%L,%L)', event, season, ' '), 'Enter a team name.', 'Rejects blank team names')
from
	fixture;
select
	*
from
	finish ();
rollback;
