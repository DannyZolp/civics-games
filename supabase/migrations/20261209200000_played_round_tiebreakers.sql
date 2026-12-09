-- Tiebreakers use the usual scheduling and judging workflow, but their scores
-- settle only the contested positions and do not add to a team's round points.
alter table public.matchups
	add column tiebreak_destination integer,
	add column tiebreak_stage text,
	add check ((tiebreak_destination is null) = (tiebreak_stage is null)),
	add foreign key (event_id, tiebreak_destination) references public.event_rounds (event_id, round_number) on update cascade deferrable initially deferred;

create index matchups_tiebreak_idx on public.matchups (event_id, tiebreak_destination, first_team_id, second_team_id)
where
	tiebreak_destination is not null;

alter table public.event_rounds
	add column scheduled_seeds uuid[];

-- Preserve the original field for previously scheduled destination rounds,
-- including brackets whose original points ties used the earlier seeding rule.
update
	public.event_rounds r
set
	scheduled_seeds = array (
		select
			q.team_id
		from
			public.round_entrants (r.event_id, r.round_number) q
		order by
			q.seed)
	where
		r.generated_seeds is null
		and exists (
			select
			from
				public.event_rounds f
			where
				f.event_id = r.event_id
				and f.continue_to = r.round_number)
			and exists (
				select
				from
					public.matchups m
				where
					m.event_id = r.event_id
					and m.round_number = r.round_number);

create type private.tournament_place as (
	team uuid,
	position bigint,
	points bigint,
	host_round integer,
	first_team uuid,
	second_team uuid,
	match_id uuid,
	stage text
);

-- For each tied group, play each pair once and rank by those wins. A drawn
-- match is replayed; tied win totals affecting a spot trigger another series.
create function private.resolve_tied_group (target uuid, destination integer, host integer, scope text, entrants uuid[], needed integer, seeded boolean, phase integer default 1)
	returns setof private.tournament_place
	language plpgsql
	stable
	security invoker
	set search_path = ''
	as $$
declare
	n integer := cardinality(entrants);
	wins integer[] := array_fill(0, array[n]);
	i integer;
	j integer;
	pos integer := 0;
	stage_id text := jsonb_build_array(scope, entrants, phase)::text;
	game record;
	g record;
	result private.tournament_place;
begin
	if needed <= 0 then
		return;
	end if;
	if n = 1 or (not seeded and n <= needed) then
		return query
		select
			id,
			ordinal,
			null::bigint,
			null::integer,
			null::uuid,
			null::uuid,
			null::uuid,
			null::text
		from
			unnest(entrants)
	with ordinality e (id, ordinal);
		return;
	end if;
	for i in 1..n - 1 loop
		for j in i + 1..n loop
			-- Prefer a decisive result; otherwise use a scheduled/live rematch.
			select
				m.id,
				m.status,
				case when m.first_team_id = entrants[i] then
					tally.margin
				else
					- tally.margin
				end as margin
			into
				game
			from
				public.matchups m
				cross join lateral (
					select
						count(*) filter (where d.awarded_side = 0) - count(*) filter (where d.awarded_side = 1) as margin
					from
						public.matchup_decisions d
					where
						d.matchup_id = m.id) tally
			where
				m.event_id = target
				and m.round_number = host
				and m.tiebreak_destination = destination
				and m.tiebreak_stage = stage_id
				and m.first_team_id in (entrants[i], entrants[j])
				and m.second_team_id in (entrants[i], entrants[j])
				and (m.status <> 'Finished'
					or tally.margin <> 0)
			order by
				(m.status = 'Finished') desc,
				m.id
			limit 1;
			if not found or game.status <> 'Finished' then
				return next (null,
					null,
					null,
					host,
					entrants[i],
					entrants[j],
					game.id,
					stage_id)::private.tournament_place;
				return;
			elsif game.margin > 0 then
				wins[i] := wins[i] + 1;
			else
				wins[j] := wins[j] + 1;
			end if;
		end loop;
	end loop;
	for g in
	select
		array_agg(id order by id) as ids
	from
		unnest(entrants, wins) v (id,
		w)
group by
	w
order by
	w desc loop
		exit
		when pos >= needed;
		for result in
		select
			*
		from
			private.resolve_tied_group (target, destination, host, scope, g.ids, needed - pos, seeded, phase + 1)
			loop
				result.position := result.position + pos;
				return next result;
			end loop;
		pos := pos + cardinality(g.ids);
	end loop;
end;
$$;

create function private.round_points (target uuid, source_round integer)
	returns table (
		team uuid,
		points bigint)
	language sql
	stable
	security invoker
	set search_path = ''
	as $$
	with appearances as (
		select
			m.id,
			s.team,
			s.side
		from
			public.matchups m
		cross join lateral (
			values (m.first_team_id, 0),
				(m.second_team_id, 1)) s (team, side)
		where
			m.event_id = target
				and m.round_number = source_round
				and m.tiebreak_destination is null
			union all
			select
				null,
				r.bye_team_id,
				null
			from
				public.event_rounds r
			where
				r.event_id = target
				and r.round_number = source_round
				and r.bye_team_id is not null
)
		select
			a.team,
			count(d.id)
		from
			appearances a
			left join public.matchup_decisions d on d.matchup_id = a.id
				and d.awarded_side = a.side
		group by
			a.team;
$$;

create function private.feeder_places (target uuid, source_round integer)
	returns setof private.tournament_place
	language plpgsql
	stable
	security invoker
	set search_path = ''
	as $$
declare
	route record;
	g record;
	result private.tournament_place;
begin
	select
		f.advance_percent as pct,
		d.round_number as dest,
		d.pairing_type = 'playoff' as seeded
	into
		route
	from
		public.event_rounds f
		join public.event_rounds d on (d.event_id,
			d.round_number) = (f.event_id,
			f.continue_to)
	where
		f.event_id = target
		and f.round_number = source_round;
	if not found or exists (
		select
		from
			public.matchups m
		where
			m.event_id = target and m.round_number = source_round and m.tiebreak_destination is null and m.status <> 'Finished') then
		return;
	end if;
	for g in
	select
		p.points,
		array_agg(p.team order by p.team) ids,
		(sum(count(*)) over (order by p.points desc) - count(*))::int as preceding_teams,
		ceil(sum(count(*)) over () * route.pct / 100)::int as cutoff
	from
		private.round_points (target, source_round) p
	group by
		p.points
	order by
		p.points desc loop
			exit
			when g.preceding_teams >= g.cutoff;
			for result in
			select
				*
			from
				private.resolve_tied_group (target, route.dest, source_round, 'qualification', g.ids, g.cutoff - g.preceding_teams, route.seeded)
				loop
					result.points := g.points;
					result.position := result.position + g.preceding_teams;
					return next result;
				end loop;
		end loop;
end;
$$;

create or replace function public.round_qualifiers (target uuid, source_round integer)
	returns table (
		team_id uuid,
		place bigint,
		points bigint)
	language sql
	stable
	security invoker
	set search_path = ''
	as $$
	with places as materialized (
		select
			*
		from
			private.feeder_places (
				target, source_round
))
select
	team,
	position,
	points
from
	places
where
	not exists (
		select
		from
			places
		where
			first_team is not null)
order by
	position;
$$;

create function private.destination_places (target uuid, destination integer)
	returns setof private.tournament_place
	language plpgsql
	stable
	security invoker
	set search_path = ''
	as $$
declare
	host integer;
	seeded boolean;
	pos bigint := 0;
	g record;
	result private.tournament_place;
begin
	select
		min(round_number)
	into
		host
	from
		public.event_rounds
	where
		event_id = target
		and continue_to = destination;
	select
		pairing_type = 'playoff'
	into
		seeded
	from
		public.event_rounds
	where
		event_id = target
		and round_number = destination;
	return query
	select
		p.*
	from
		public.event_rounds f
		cross join lateral private.feeder_places (target, f.round_number) p
where
	f.event_id = target
		and f.continue_to = destination
		and p.first_team is not null;
	if found then
		return;
	end if;
	if exists (
		select
		from
			public.event_rounds f
		where
			f.event_id = target
			and f.continue_to = destination
			and (exists (
					select
					from
						public.matchups m
					where (m.event_id, m.round_number) = (target, f.round_number)
					and m.tiebreak_destination is null
					and m.status <> 'Finished')
				or (f.bye_team_id is null
					and not exists (
						select
						from
							public.matchups m
						where (m.event_id, m.round_number) = (target, f.round_number)
						and m.tiebreak_destination is null)))) then
	return;
end if;
	for g in with candidates as (
		select distinct on (q.team)
			q.team,
			q.position,
			q.points,
			f.round_number
		from
			public.event_rounds f
		cross join lateral private.feeder_places (target, f.round_number) q
		join public.event_teams et on et.event_id = target
			and et.team_id = q.team
			and et.checked_in
	where
		f.event_id = target
		and f.continue_to = destination
	order by
		q.team,
		q.points desc,
		q.position,
		f.round_number
)
select
	array_agg(team order by team) as ids,
	array_agg(team order by position, team) as placed,
	count(distinct round_number) = 1 as single_source,
	points
from
	candidates
group by
	points
order by
	points desc loop
		-- Preserve the order already decided in a single feeder. When equal
		-- points come from different feeders, play for the shared seed positions.
		if g.single_source then
			return query
			select
				id,
				pos + n,
				g.points,
				null::integer,
				null::uuid,
				null::uuid,
				null::uuid,
				null::text
			from
				unnest(g.placed)
	with ordinality e (id, n);
			pos := pos + cardinality(g.ids);
			continue;
		end if;
		for result in
		select
			*
		from
			private.resolve_tied_group (target, destination, host, 'seeding', g.ids, cardinality(g.ids), seeded)
			loop
				result.position := result.position + pos;
				result.points := g.points;
				return next result;
			end loop;
		pos := pos + cardinality(g.ids);
	end loop;
end;
$$;

create or replace function public.round_entrants (target uuid, target_round integer)
	returns table (
		team_id uuid,
		seed bigint)
	language plpgsql
	stable
	security invoker
	set search_path = ''
	as $$
declare
	frozen uuid[];
begin
	select
		coalesce(generated_seeds, scheduled_seeds)
	into
		strict frozen
	from
		public.event_rounds
	where
		event_id = target
		and round_number = target_round;
	if frozen is not null then
		return query
		select
			id,
			n
		from
			unnest(frozen)
	with ordinality e (id, n);
	elsif not exists (
			select
			from
				public.event_rounds
			where
				event_id = target
				and continue_to = target_round) then
		return query
		select
			t.id,
			row_number() over (order by t.name, t.id)
		from
			public.event_teams et
			join public.teams t on t.id = et.team_id
		where
			et.event_id = target
			and et.checked_in;
	else
		return query with places as materialized (
			select
				*
			from
				private.destination_places (
					target, target_round
))
	select
		team,
		position
	from
		places
	where
		not exists (
			select
			from
				places
			where
				first_team is not null)
	order by
		position;
	end if;
end;
$$;

create function private.required_round_ties (target uuid, destination integer)
	returns setof private.tournament_place
	language sql
	stable
	security invoker
	set search_path = ''
	as $$
	select
		p.*
	from
		public.event_rounds r
	cross join lateral private.destination_places (r.event_id, r.round_number) p
where
	r.event_id = target
	and r.round_number = destination
	and r.generated_seeds is null
	and r.scheduled_seeds is null
	and p.first_team is not null;
$$;

create function public.schedule_round_tiebreak (target uuid, draft jsonb)
	returns void
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	mid uuid := (draft ->> 'id')::uuid;
	host integer := (draft ->> 'round')::integer;
	dest integer := (draft ->> 'destination')::integer;
	required private.tournament_place;
	saved public.matchups;
begin
	perform
		1
	from
		public.events
	where
		id = target
	for update;
	select
		*
	into
		saved
	from
		public.matchups
	where
		id = mid;
	if found then
		if (saved.event_id,
			saved.round_number,
			saved.tiebreak_destination) is not distinct from (target,
		host,
		dest) and draft -> 'teams' = jsonb_build_array((
	select
		name
	from public.teams
	where
		id = saved.first_team_id), (
select
	name
from public.teams
	where
		id = saved.second_team_id)) then
			return;
		end if;
		raise exception 'This matchup ID is already in use.';
	end if;
	select
		p.*
	into
		required
	from
		private.required_round_ties (target, dest) p
	join public.teams a on a.id = p.first_team
	join public.teams b on b.id = p.second_team
where
	p.host_round = host
		and draft -> 'teams' = jsonb_build_array(a.name, b.name);
	if not found then
		raise exception 'This pair no longer needs a tiebreaker. Refresh the round.';
	end if;
	if required.match_id is not null then
		raise exception 'This tiebreaker is already scheduled.';
	end if;
	perform
		private.schedule_match (target, draft, null);
	update
		public.matchups
	set
		tiebreak_destination = dest,
		tiebreak_stage = required.stage
	where
		id = mid;
end;
$$;

alter function public.schedule_match (uuid, jsonb, jsonb) rename to schedule_qualified_match;

alter function public.schedule_qualified_match (uuid, jsonb, jsonb) set schema private;

create function public.schedule_match (target uuid, draft jsonb, previous jsonb)
	returns void
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	dest integer := (draft ->> 'round')::integer;
	tie_dest integer;
	seeds uuid[];
begin
	perform
		1
	from
		public.events
	where
		id = target
	for update;
	select
		tiebreak_destination
	into
		tie_dest
	from
		public.matchups
	where
		event_id = target
		and id = (draft ->> 'id')::uuid;
	if tie_dest is not null then
		if (draft -> 'teams',
			draft -> 'round') is distinct from (previous -> 'teams',
		previous -> 'round') then
			raise exception 'Tiebreakers retain their round and participants.';
		end if;
		perform
			private.schedule_match (target, draft, previous);
		return;
	end if;
	if exists (
		select
		from
			public.event_rounds f
		where
			f.event_id = target
			and f.continue_to = dest)
		and exists (
			select
			from
				public.event_rounds r
			where
				r.event_id = target
				and r.round_number = dest
				and r.generated_seeds is null
				and r.scheduled_seeds is null) then
		select
			array_agg(e.team_id order by e.seed)
		into
			seeds
		from
			public.round_entrants (target, dest) e;
	if seeds is null then
		raise exception 'Finish the feeder rounds and required tiebreakers before scheduling this round.';
	end if;
end if;
	perform
		private.schedule_qualified_match (target, draft, previous);
	if seeds is not null then
		update
			public.event_rounds
		set
			scheduled_seeds = seeds
		where
			event_id = target
			and round_number = dest;
	end if;
end;
$$;

-- Keep manually frozen entrants in sync with event roster renames and combines.
alter function private.replace_round_team (uuid, uuid, text) rename to replace_generated_team;

create function private.replace_round_team (target uuid, previous_id uuid, replacement_name text)
	returns void
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	replacement uuid;
begin
	perform
		private.replace_generated_team (target, previous_id, replacement_name);
	select
		id
	into
		replacement
	from
		public.teams
	where
		name = replacement_name;
	if replacement is null or replacement = previous_id then
		return;
	end if;
	update
		public.event_rounds r
	set
		scheduled_seeds = array (
			select
				case when id = previous_id then
					replacement
				else
					id
				end
			from
				unnest(r.scheduled_seeds)
				with ordinality e (id, n)
			group by
				1
			order by
				min(n))
				where
					r.event_id = target
					and previous_id = any (r.scheduled_seeds);
	update
		public.matchups m
	set
		tiebreak_stage = jsonb_set(m.tiebreak_stage::jsonb, '{1}', (
				select
					jsonb_agg(distinct id order by id)
				from (
					select
						case when id::uuid = previous_id then
							replacement
						else
							id::uuid
						end id
					from jsonb_array_elements_text(m.tiebreak_stage::jsonb -> 1) ids (id)) swapped))::text
	where
		m.event_id = target
		and (m.tiebreak_stage::jsonb -> 1) ? previous_id::text;
end;
$$;

alter view public.hosted_events rename to hosted_event_pairings;

create view public.hosted_events with ( security_invoker = true
) as
select
	base.id,
	base.date,
	base.event || jsonb_build_object(
		'tiebreakMatchIds', array (
			select
				m.id
			from public.matchups m
			where
				m.event_id = base.id
				and m.tiebreak_destination is not null order by m.id
), 'roundTies', coalesce((
					select
						jsonb_object_agg(
							host_round, details
)
				from (
					select
						p.host_round, jsonb_agg(
							jsonb_build_object(
								'teams', jsonb_build_array(
									a.name, b.name
), 'destination', r.round_number, 'matchId', p.match_id
) order by r.round_number, p.stage
) details
					from public.event_rounds r
				cross join lateral private.required_round_ties (
					r.event_id, r.round_number
) p
				join public.teams a on a.id = p.first_team
				join public.teams b on b.id = p.second_team
			where
				r.event_id = base.id group by p.host_round
) per_round
), '{}'::jsonb
)
) as event
from
	public.hosted_event_pairings base;

revoke all on public.hosted_events from public, anon, authenticated;

grant select on public.hosted_events to authenticated;

revoke all on function private.resolve_tied_group (uuid, integer, integer, text, uuid[], integer, boolean, integer), private.round_points (uuid, integer), private.feeder_places (uuid, integer), private.destination_places (uuid, integer), private.required_round_ties (uuid, integer), private.replace_round_team (uuid, uuid, text), public.schedule_round_tiebreak (uuid, jsonb), public.schedule_match (uuid, jsonb, jsonb) from public, anon;

grant execute on function private.resolve_tied_group (uuid, integer, integer, text, uuid[], integer, boolean, integer), private.round_points (uuid, integer), private.feeder_places (uuid, integer), private.destination_places (uuid, integer), private.required_round_ties (uuid, integer), private.replace_round_team (uuid, uuid, text), public.schedule_round_tiebreak (uuid, jsonb), public.schedule_match (uuid, jsonb, jsonb) to authenticated;
