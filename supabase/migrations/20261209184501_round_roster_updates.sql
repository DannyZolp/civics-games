-- Validate the scheduling action itself. Roster renames and historical corrections
-- also update matchup participants, and must retain their existing behavior.
drop trigger check_round_match_teams on public.matchups;

drop function public.check_round_match_teams ();

alter function public.schedule_match (uuid, jsonb, jsonb) set schema private;

alter function public.rename_roster_team (uuid, text, text) set schema private;

alter function public.edit_event_team (uuid, text, text, boolean) set schema private;

grant usage on schema private to authenticated;

create function public.schedule_match (target uuid, draft jsonb, previous jsonb)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	dest integer := (draft ->> 'round')::int;
begin
	perform
		1
	from
		events
	where
		id = target
	for update;
	if (draft -> 'round',
		draft -> 'teams') is distinct from (previous -> 'round',
	previous -> 'teams') then
		if exists (
			select
			from
				event_rounds r
			where
				r.event_id = target
				and r.round_number in (dest, (previous ->> 'round')::int)
				and r.generated_seeds is not null) then
		raise exception 'Generated matchups retain their round and participants.';
	end if;
	if exists (
		select
		from
			event_rounds r
		where
			r.event_id = target
			and r.continue_to = dest)
		and (
			select
				count(*)
			from
				round_entrants (target, dest) e
				join teams t on t.id = e.team_id
			where (draft -> 'teams') ? t.name) <> 2 then
	raise exception 'Both teams must qualify from the completed feeder rounds.';
end if;
end if;
	perform
		private.schedule_match (target, draft, previous);
end;
$$;

create function private.replace_round_team (target uuid, previous_id uuid, replacement_name text)
	returns void
	language sql
	security invoker
	set search_path = ''
	as $$
	update
		public.event_rounds r
	set
		generated_seeds = array (
			select
				id
			from (
				select
					case when entry.id = previous_id then
						t.id
					else
						entry.id
					end as id,
					min(position) as position
				from
					unnest(r.generated_seeds)
					with ordinality entry (id, position)
					group by
						1) unique_seeds
					order by
						position), bye_team_id = case when r.bye_team_id = previous_id then
							t.id
						else
							r.bye_team_id
						end
					from
						public.teams t
					where
						r.event_id = target
						and t.name = replacement_name
						and t.id <> previous_id
						and previous_id = any (r.generated_seeds);
$$;

create function public.rename_roster_team (target uuid, original text, replacement text)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	previous_id uuid;
begin
	perform
		1
	from
		events
	where
		id = target
	for update;
	select
		id
	into
		previous_id
	from
		teams
	where
		name = original;
	perform
		private.rename_roster_team (target, original, replacement);
	perform
		private.replace_round_team (target, previous_id, btrim(replacement));
end;
$$;

create function public.edit_event_team (target uuid, original text, replacement text, combine boolean)
	returns text
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	previous_id uuid;
	displayed text;
begin
	perform
		1
	from
		events
	where
		id = target
	for update;
	select
		id
	into
		previous_id
	from
		teams
	where
		lower(btrim(name)) = lower(btrim(original));
	displayed := private.edit_event_team (target, original, replacement, combine);
	perform
		private.replace_round_team (target, previous_id, displayed);
	return displayed;
end;
$$;

revoke all on function private.replace_round_team (uuid, uuid, text), public.schedule_match (uuid, jsonb, jsonb), public.rename_roster_team (uuid, text, text), public.edit_event_team (uuid, text, text, boolean) from public, anon;

grant execute on function private.replace_round_team (uuid, uuid, text), public.schedule_match (uuid, jsonb, jsonb), public.rename_roster_team (uuid, text, text), public.edit_event_team (uuid, text, text, boolean) to authenticated;
