-- Add an unscored historical matchup to the schedule and its published snapshot together.
create function public.create_competition_match (target uuid, season uuid, target_round integer, expected_count integer, match_id uuid, label text, participants text[])
	returns void
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	snapshot jsonb;
	saved jsonb;
	matches jsonb;
	roster jsonb;
	round_count integer;
	names text[];
	ids uuid[];
	normalized_label text := nullif (btrim(label), '');
begin
	perform
		1
	from
		public.events
	where
		id = target
	for update;
	select
		event_snapshot
	into
		strict snapshot
	from
		public.competition_results
	where
		event_id = target
		and competition_id = season
	for update;
	if match_id is null or cardinality(participants) is distinct from 2 or nullif (btrim(participants[1]), '') is null or nullif(btrim(participants[2]), '') is null or lower(btrim(participants[1])) = lower(btrim(participants[2])) then
		raise exception 'Choose two different participants.';
	end if;
	matches := coalesce(snapshot -> 'matches', '[]'::jsonb);
	select
		m
	into
		saved
	from
		jsonb_array_elements(matches) m
where
	m ->> 'id' = match_id::text;
	if found then
		if (saved ->> 'round')::integer = target_round and saved ->> 'name' is not distinct from normalized_label and lower(saved #>> '{teams,0}') = lower(btrim(participants[1])) and lower(saved #>> '{teams,1}') = lower(btrim(participants[2])) then
			return;
		end if;
		raise exception 'This matchup has changed. Reopen the round.';
	end if;
	select
		greatest (coalesce((snapshot ->> 'roundCount')::integer, 1), max(coalesce((m ->> 'round')::integer, 1)))
	into
		round_count
	from
		jsonb_array_elements(matches) m;
	if expected_count is distinct from round_count or target_round is null or target_round not between 1 and round_count then
		raise exception 'The rounds have changed. Reopen the round.';
	end if;
	insert into public.event_rounds (event_id, round_number, name)
		values (target, target_round, snapshot #>> array['roundNames', target_round::text])
	on conflict
		do nothing;
	insert into public.teams (name)
	select
		btrim(team)
	from
		unnest(participants) n (team)
order by
	lower(btrim(team))
on conflict
	do nothing;
	select
		array_agg(t.id order by n),
		array_agg(t.name order by n)
	into
		ids,
		names
	from
		unnest(participants)
	with ordinality as side (team, n)
	join public.teams t on lower(btrim(t.name)) = lower(btrim(side.team));
	insert into public.event_teams (event_id, team_id)
	select
		target,
		team_id
	from
		unnest(ids) side (team_id)
on conflict
	do nothing;
	insert into public.matchups (id, event_id, round_number, name, first_team_id, second_team_id, status)
		values (match_id, target, target_round, normalized_label, ids[1], ids[2], 'Finished');
	select
		match
	into
		strict saved
	from
		public.hosted_matches
	where
		event_id = target
		and id = match_id;
	roster := coalesce(snapshot -> 'teams', '[]'::jsonb);
	roster := roster || coalesce((
		select
			jsonb_agg(team order by n)
		from unnest(names)
		with ordinality as side (team, n)
		where
			not (roster ? team)), '[]'::jsonb);
	update
		public.competition_results
	set
		event_snapshot = snapshot || jsonb_build_object('matches', matches || jsonb_build_array(saved), 'teams', roster)
	where
		event_id = target
		and competition_id = season;
end;
$$;

revoke all on function public.create_competition_match (uuid, uuid, integer, integer, uuid, text, text[]) from public, anon;

grant execute on function public.create_competition_match (uuid, uuid, integer, integer, uuid, text, text[]) to authenticated;
