alter table public.event_rounds
	add column pairing_type text not null default 'random' check (pairing_type in ('random', 'playoff')),
	add column advance_percent numeric not null default 0 check (advance_percent between 0 and 100),
	add column continue_to integer check (continue_to > round_number),
	add column generated_seeds uuid[],
	add column bye_team_id uuid references public.teams,
	add foreign key (event_id, continue_to) references public.event_rounds (event_id, round_number) on update cascade on delete set null (continue_to);

create function public.round_rules (r public.event_rounds)
	returns jsonb
	language sql
	immutable strict
	security invoker
	set search_path = ''
	as $$
	select
		jsonb_build_object('type', r.pairing_type, 'advancePercent', case when r.continue_to is null then
				0
			else
				r.advance_percent
			end, 'continueTo', r.continue_to);
$$;

create function public.set_round_rules (target uuid, target_round integer, previous jsonb, rules jsonb)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	r event_rounds;
	kind text := rules ->> 'type';
	pct numeric := (rules ->> 'advancePercent')::numeric;
	destination integer := (rules ->> 'continueTo')::integer;
begin
	perform
		1
	from
		events
	where
		id = target
	for update;
	select
		*
	into
		strict r
	from
		event_rounds
	where
		event_id = target
		and round_number = target_round
	for update;
	if round_rules (r) = rules then
		return;
	end if;
	if round_rules (r) is distinct from previous then
		raise exception 'The round configuration changed. Refresh and try again.';
	end if;
	if kind is null or kind not in ('random', 'playoff') or pct is null or pct < 0 or pct > 100 or round(pct, 2) <> pct or ((pct = 0) <> (destination is null)) then
		raise exception 'Choose a round type, and a later round for a percentage greater than zero.';
	end if;
	if destination is not null and (destination <= target_round or not exists (
		select
		from
			event_rounds
		where
			event_id = target and round_number = destination)) then
		raise exception 'Choose a later round in this event.';
	end if;
	if kind <> r.pairing_type and r.generated_seeds is not null then
		raise exception 'This round already has generated pairings.';
	end if;
	if exists (
		select
		from
			event_rounds dest
		where
			dest.event_id = target
			and dest.round_number in (r.continue_to, destination)
			and (dest.generated_seeds is not null
				or exists (
					select
					from
						matchups m
					where
						m.event_id = target
						and m.round_number = dest.round_number))) then
		raise exception 'The destination round already has matchups.';
end if;
	update
		event_rounds
	set
		pairing_type = kind,
		advance_percent = pct,
		continue_to = destination
	where
		event_id = target
		and round_number = target_round;
end;
$$;

-- Each joined match contributes one result per side, including teams with no awards.
create function public.round_qualifiers (target uuid, source_round integer)
	returns table (
		team_id uuid,
		place bigint,
		points bigint)
	language sql
	stable
	security invoker
	set search_path = public,
	pg_temp
	as $$
	with source as (
		select
			*
		from
			event_rounds
		where
			event_id = target
			and round_number = source_round
),
sides as (
	select
		m.id,
		side.team_id,
		count(d.id) as points,
		coalesce(array_position(r.generated_seeds, side.team_id), 2147483647) as seed,
		t.name
	from
		matchups m
		join source r using (event_id, round_number)
		cross join lateral (
			values (m.first_team_id, 0),
				(m.second_team_id, 1)) side (team_id, side_no)
			join teams t on t.id = side.team_id
			left join matchup_decisions d on d.matchup_id = m.id
				and d.awarded_side = side.side_no
		group by
			m.id,
			side.team_id,
			r.generated_seeds,
			t.name
),
results as (
	select
		team_id,
		points,
		row_number() over (partition by id order by points desc,
			seed,
			name,
			team_id) = 1 as won,
		false as bye
	from
		sides
	union all
	select
		bye_team_id,
		0,
		false,
		true
	from
		source
	where
		bye_team_id is not null
),
totals as (
	select
		team_id,
		sum(points)::bigint as points,
		count(*) filter (where won) as wins,
	bool_or(bye) as bye
from
	results
group by
	team_id
),
ranked as (
	select
		t.team_id,
		t.points,
		row_number() over (order by t.bye desc,
			case when r.pairing_type = 'playoff' then
				t.wins
			end desc,
			t.points desc,
			array_position(r.generated_seeds, t.team_id),
			names.name,
			t.team_id) as place,
		ceil(count(*) over () * r.advance_percent / 100) as cutoff
	from
		totals t
		join teams names on names.id = t.team_id
		cross join source r
)
select
	ranked.team_id,
	ranked.place,
	ranked.points
from
	ranked
where
	ranked.place <= cutoff
	and not exists (
		select
		from
			matchups m
		where
			m.event_id = target
			and m.round_number = source_round
			and m.status <> 'Finished');
$$;

create function public.round_entrants (target uuid, target_round integer)
	returns table (
		team_id uuid,
		seed bigint)
	language plpgsql
	stable
	security invoker
	set search_path = public,
	pg_temp
	as $$
declare
	frozen uuid[];
begin
	select
		generated_seeds
	into
		strict frozen
	from
		event_rounds
	where
		event_id = target
		and round_number = target_round;
	if frozen is not null then
		return query
		select
			x.id,
			x.position
		from
			unnest(frozen)
	with ordinality x (id, position);
	elsif not exists (
			select
			from
				event_rounds
			where
				event_id = target
				and continue_to = target_round) then
		return query
		select
			t.id,
			row_number() over (order by t.name, t.id)
		from
			event_teams et
			join teams t on t.id = et.team_id
		where
			et.event_id = target
			and et.checked_in;
	elsif not exists (
			select
			from
				event_rounds r
			where
				r.event_id = target
				and r.continue_to = target_round
				and (exists (
						select
						from
							matchups m
						where (m.event_id, m.round_number) = (r.event_id, r.round_number)
						and m.status <> 'Finished')
					or (r.bye_team_id is null
						and not exists (
							select
							from
								matchups m
							where (m.event_id, m.round_number) = (r.event_id, r.round_number))))) then
		return query with candidates as (
			select distinct on (q.team_id)
				q.team_id,
				q.place,
				q.points
			from
				event_rounds r
			cross join lateral round_qualifiers (target, r.round_number) q
		where
			r.event_id = target
			and r.continue_to = target_round
		order by
			q.team_id,
			q.place,
			q.points desc
)
	select
		c.team_id,
		row_number() over (order by c.place, c.points desc, t.name, t.id)
from
	candidates c
	join teams t on t.id = c.team_id
	join event_teams et on et.event_id = target
			and et.team_id = c.team_id
			and et.checked_in;
	end if;
end;
$$;

-- Protect generated pairings and apply feeder eligibility to manually scheduled matches too.
create function public.check_round_match_teams ()
	returns trigger
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	frozen uuid[];
begin
	if new.status <> 'Scheduled' then
		return new;
	end if;
	if tg_op = 'UPDATE' then
		if (new.event_id,
			new.round_number,
			new.first_team_id,
			new.second_team_id) = (old.event_id,
		old.round_number,
		old.first_team_id,
		old.second_team_id) then
			return new;
		end if;
		-- Allow the competition editor's FK cascade when it renumbers rounds.
		if not exists (
			select
			from
				event_rounds
			where
				event_id = old.event_id
				and round_number = old.round_number) then
		return new;
	end if;
	if exists (
		select
		from
			event_rounds
		where
			event_id = old.event_id
			and round_number = old.round_number
			and generated_seeds is not null) then
	raise exception 'Generated matchups retain their round and participants.';
end if;
end if;
	select
		generated_seeds
	into
		frozen
	from
		event_rounds
	where
		event_id = new.event_id
		and round_number = new.round_number;
	if frozen is not null then
		raise exception 'This round already has generated pairings.';
	end if;
	if exists (
		select
		from
			event_rounds
		where
			event_id = new.event_id
			and continue_to = new.round_number)
	and (
		select
			count(*)
		from
			round_entrants (new.event_id, new.round_number) e
		where
			e.team_id in (new.first_team_id, new.second_team_id)) <> 2 then
	raise exception 'Both teams must qualify from the completed feeder rounds.';
end if;
	return new;
end;
$$;

create trigger check_round_match_teams
	before insert or update of event_id,
	round_number,
	first_team_id,
	second_team_id on public.matchups for each row
	execute function public.check_round_match_teams ();

create function public.generate_round_matchups (target uuid, target_round integer, first_start time, duration_minutes integer)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	r event_rounds;
	seeds uuid[];
	pairing_order uuid[];
	bye uuid;
	total integer;
	pair_no integer;
	first_id uuid;
	second_id uuid;
	room_names text[];
	start_at timestamp;
	end_at timestamp;
	event_date date;
begin
	select
		date
	into
		strict event_date
	from
		events
	where
		id = target
	for update;
	select
		*
	into
		strict r
	from
		event_rounds
	where
		event_id = target
		and round_number = target_round
	for update;
	if r.generated_seeds is not null then
		return;
	end if;
	if exists (
		select
		from
			matchups
		where
			event_id = target
			and round_number = target_round) then
	raise exception 'This round already has manually scheduled matchups.';
end if;
	if first_start is null or duration_minutes is null or duration_minutes not between 1 and 1439 then
		raise exception 'Choose a start time and a positive match duration shorter than one day.';
	end if;
	select
		array_agg(team_id order by seed)
	into
		seeds
	from
		round_entrants (target, target_round);
	if seeds is null then
		raise exception 'Check in eligible teams and finish any feeder rounds before generating matchups.';
	end if;
	if r.pairing_type = 'random' then
		select
			array_agg(id order by random())
		into
			pairing_order
		from
			unnest(seeds) id;
	else
		pairing_order := seeds;
	end if;
	total := cardinality(seeds);
	if total % 2 = 1 then
		bye := pairing_order[1];
		pairing_order := pairing_order[2:total];
	end if;
	if total > 1 then
		select
			array_agg(name order by name)
		into
			room_names
		from
			event_rooms
		where
			event_id = target;
		if room_names is null or cardinality(r.plan_question_ids) = 0 then
			raise exception 'Select a round judge script with questions and add a room before generating matchups.';
		end if;
	end if;
	for pair_no in 1..total / 2 loop
		-- High seed faces low seed in a playoff; the same positions are shuffled in a random round.
		first_id := pairing_order[pair_no];
		second_id := pairing_order[cardinality(pairing_order) - pair_no + 1];
		start_at := event_date + first_start + make_interval(mins => duration_minutes * ((pair_no - 1) / cardinality(room_names)));
		end_at := start_at + make_interval(mins => duration_minutes);
		if end_at::date <> event_date then
			raise exception 'The generated schedule extends past the event day.';
		end if;
		perform
			schedule_match (target, jsonb_build_object('id', gen_random_uuid (), 'round', target_round, 'teams', jsonb_build_array((
					select
						name
					from teams
					where
						id = first_id), (
					select
						name
					from teams
					where
						id = second_id)), 'room', room_names[1 + (pair_no - 1) % cardinality(room_names)], 'start', start_at::time, 'end', end_at::time, 'questionIds', r.plan_question_ids), null);
	end loop;
	update
		event_rounds
	set
		generated_seeds = seeds,
		bye_team_id = bye
	where
		event_id = target
		and round_number = target_round;
end;
$$;

alter view public.hosted_events rename to hosted_event_details;

create view public.hosted_events with ( security_invoker = true
) as
select
	base.id,
	base.date,
	base.event || jsonb_build_object(
		'roundRules', coalesce(
			rounds.rules, '{}'
), 'roundGenerated', coalesce(
			rounds.generated, '{}'
), 'roundByes', coalesce(
			rounds.byes, '{}'
), 'roundEligibleTeams', coalesce(
			rounds.eligible, '{}'
)
) as event
from
	public.hosted_event_details base
	cross join lateral (
		select
			jsonb_object_agg(
				r.round_number, public.round_rules (
					r
)
) as rules,
			jsonb_object_agg(
				r.round_number, true
) filter ( where r.generated_seeds is not null
) as generated,
		jsonb_object_agg(
			r.round_number, t.name
) filter ( where t.id is not null
) as byes,
	jsonb_object_agg(
		r.round_number, array (
			select
				names.name
			from public.round_entrants (
				base.id, r.round_number
) entrant
			join public.teams names on names.id = entrant.team_id order by entrant.seed
)
) filter ( where exists (
	select
		from public.event_rounds feeder where feeder.event_id = base.id
		and feeder.continue_to = r.round_number
)
) as eligible
from
	public.event_rounds r
	left join public.teams t on t.id = r.bye_team_id
where
	r.event_id = base.id) rounds;

revoke all on public.hosted_events from public, anon, authenticated;

grant select on public.hosted_events to authenticated;

revoke all on function public.round_rules (public.event_rounds), public.set_round_rules (uuid, integer, jsonb, jsonb), public.round_qualifiers (uuid, integer), public.round_entrants (uuid, integer), public.generate_round_matchups (uuid, integer, time, integer), public.check_round_match_teams () from public, anon;

grant execute on function public.round_rules (public.event_rounds), public.set_round_rules (uuid, integer, jsonb, jsonb), public.round_qualifiers (uuid, integer), public.round_entrants (uuid, integer), public.generate_round_matchups (uuid, integer, time, integer) to authenticated;
