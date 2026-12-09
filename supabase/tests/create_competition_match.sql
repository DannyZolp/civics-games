begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (11);
select
	ok (not has_function_privilege('anon', 'public.create_competition_match(uuid,uuid,integer,integer,uuid,text,text[])', 'execute'),
		'Anonymous callers cannot create archived matchups');
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () event,
	gen_random_uuid () season,
	gen_random_uuid () mid,
	gen_random_uuid ()::text a,
	gen_random_uuid ()::text b;
insert into competitions (id, name)
select
	season,
	season::text
from
	fixture;
select
	create_season_event (event, season, 'Historical final', current_date)
from
	fixture;
select
	edit_competition_round (event, season, 'create', 0, 1, 'Semifinals')
from
	fixture;
-- A historical snapshot can predate the corresponding canonical round.
delete from event_rounds
where event_id = (
		select
			event
		from
			fixture);
select
	create_competition_match (event, season, 1, 1, mid, '  Opening game  ', array[a, b])
from
	fixture;
select
	is ((
			select
				match ->> 'name'
			from
				hosted_matches
			where
				id = mid), 'Opening game', 'Saves a named match in the historical round')
from
	fixture;
select
	is ((
			select
				event_snapshot #> '{matches,0}'
			from
				competition_results
			where
				event_id = event), (
				select
					match
				from
					hosted_matches
				where
					id = mid), 'Published schedule uses the canonical match')
	from
		fixture;
select
	is ((
			select
				event_snapshot -> 'teams'
			from
				competition_results
			where
				event_id = event), to_jsonb (array[a, b]), 'The first pair joins an empty event roster')
from
	fixture;
select
	is ((
			select
				count(*)::int
			from
				event_teams
			where
				event_id = event), 2, 'Both participants enter the event roster')
from
	fixture;
select
	create_competition_match (event, season, 1, 1, mid, 'Opening game', array[a, b])
from
	fixture;
select
	is ((
			select
				jsonb_array_length(event_snapshot -> 'matches')
			from
				competition_results
			where
				event_id = event), 1, 'Retry does not duplicate the matchup')
from
	fixture;
select
	throws_ok (format('select create_competition_match(%L,%L,1,1,%L,null,array[%L,%L])', event, season, gen_random_uuid (), a, upper(a)), 'Choose two different participants.', 'Validates distinct teams')
from
	fixture;
select
	throws_ok (format('select create_competition_match(%L,%L,2,1,%L,null,array[%L,%L])', event, season, gen_random_uuid (), a, b), 'The rounds have changed. Reopen the round.', 'Checks that the round still exists')
from
	fixture;
select
	throws_ok (format('select create_competition_match(%L,%L,1,1,%L,null,array[%L,%L])', event, gen_random_uuid (), gen_random_uuid (), a, b), 'P0002', 'query returned no rows', 'A matchup cannot be created for an unrelated season')
from
	fixture;
-- A newly entered matchup must leave existing recordings and their scores intact.
update
	competition_results
set
	event_snapshot = jsonb_set(jsonb_set(event_snapshot, '{matches,0,awards}', jsonb_build_array(a)), '{matches,0,review}', '{"recording":{"kind":"video","src":"archive.mp4"},"questions":[]}'::jsonb)
from
	fixture
where
	event_id = event;
create temporary table archived as
select
	event_snapshot #> '{matches,0}' as original
from
	competition_results,
	fixture
where
	event_id = event;
select
	create_competition_match (event, season, 1, 1, gen_random_uuid (), null, array[b, a])
from
	fixture;
select
	is ((
			select
				event_snapshot #> '{matches,0}'
			from
				competition_results
			where
				event_id = event), original, 'Existing historical recording and score survive adding another match')
from
	fixture,
	archived;
select
	is ((
			select
				event_snapshot #> '{matches,1,teams}'
			from
				competition_results
			where
				event_id = event), to_jsonb (array[b, a]), 'Appends the additional matchup in the selected order')
from
	fixture;
select
	*
from
	finish ();
rollback;
