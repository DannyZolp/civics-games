create function public.create_competition_team (target uuid, season uuid, team_name text)
	returns void
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	snapshot jsonb;
	roster jsonb;
	selected public.teams%rowtype;
	requested text := nullif (btrim(team_name), '');
begin
	if requested is null then
		raise exception 'Enter a team name.';
	end if;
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
	roster := coalesce(snapshot -> 'teams', '[]'::jsonb);
	insert into public.teams (name)
		values (requested)
	on conflict
		do nothing;
	select
		*
	into
		strict selected
	from
		public.teams
	where
		lower(btrim(name)) = lower(requested);
	insert into public.event_teams (event_id, team_id)
		values (target, selected.id)
	on conflict
		do nothing;
	if not exists (
		select
		from
			jsonb_array_elements_text(roster) n (name)
		where
			lower(btrim(name)) = lower(requested)) then
	update
		public.competition_results
	set
		event_snapshot = jsonb_set(snapshot, '{teams}', roster || jsonb_build_array(selected.name))
	where
		event_id = target
		and competition_id = season;
end if;
end;
$$;

revoke all on function public.create_competition_team (uuid, uuid, text) from public, anon;

grant execute on function public.create_competition_team (uuid, uuid, text) to authenticated;
