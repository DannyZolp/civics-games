alter table public.event_rounds
	add column generated_match_ids uuid[],
	add column last_regeneration uuid,
	add column awaiting_regeneration boolean not null default false;

-- Older generators had no per-match provenance. Recognize only complete brackets
-- in which every original entrant appears once, including the optional bye.
update
	public.event_rounds r
set
	generated_match_ids = array (
		select
			id
		from
			public.matchups m
		where (m.event_id, m.round_number) = (r.event_id, r.round_number)
		and m.tiebreak_destination is null
	order by
		id)
where
	generated_seeds is not null
	and array (
		select
			seed
		from
			unnest(r.generated_seeds) seed
		order by
			seed) = array (
		select
			id
		from (
			select
				side.id
			from
				public.matchups m
			cross join lateral (
				values (m.first_team_id),
					(m.second_team_id)) side (id)
			where (m.event_id, m.round_number) = (r.event_id, r.round_number)
			and m.tiebreak_destination is null
		union all
		select
			r.bye_team_id
		where
			r.bye_team_id is not null) entrants
	order by
		id);

create function private.capture_generated_matches ()
	returns trigger
	language plpgsql
	security invoker
	set search_path = ''
	as $$
begin
	new.generated_match_ids := array (
		select
			id
		from
			public.matchups m
		where (m.event_id, m.round_number) = (new.event_id, new.round_number)
		and m.tiebreak_destination is null
	order by
		id);
	return new;
end;
$$;

create trigger capture_generated_matches
	before update of generated_seeds on public.event_rounds for each row
	when (old.generated_seeds is null and new.generated_seeds is not null)
	execute function private.capture_generated_matches ();

-- A regeneration request can reveal a new tie after a feeder score correction.
-- Keep the existing bracket in place while the host plays the required games.
create or replace function private.required_round_ties (target uuid, destination integer)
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
	and p.first_team is not null
	and ((r.generated_seeds is null
			and r.scheduled_seeds is null)
		or (r.awaiting_regeneration
			and not exists (
				select
				from
					public.matchups m
				where (m.event_id, m.round_number) = (r.event_id, r.round_number)
				and m.status <> 'Scheduled')));
$$;

create function private.round_regeneration (r public.event_rounds)
	returns jsonb
	language sql
	stable strict
	security invoker
	set search_path = ''
	as $$
	select
		jsonb_build_object('version', md5(jsonb_build_array(r.last_regeneration, r.generated_seeds, r.plan_question_ids, r.backup_question_ids, public.round_rules (r), (
						select
							jsonb_agg(h.match order by h.id)
						from public.hosted_matches h
						where
							h.event_id = r.event_id
							and h.round_number = r.round_number))::text), 'blocked', case when exists (
					select
					from public.matchups m
					where (m.event_id, m.round_number) = (r.event_id, r.round_number)
					and m.status <> 'Scheduled') then
					'This round already has a live or finished matchup.'
				when exists (
					select
					from public.matchups m
				where
					m.event_id = r.event_id
					and m.tiebreak_destination is not null
					and (m.round_number = r.round_number
						or m.tiebreak_destination = r.continue_to)) then
					'A tiebreaker has already been scheduled for this round or its advancing teams.'
				when exists (
					select
					from public.event_rounds d
				where (d.event_id, d.round_number) = (r.event_id, r.continue_to)
					and (d.generated_seeds is not null
						or d.scheduled_seeds is not null
						or exists (
							select
							from public.matchups m
						where (m.event_id, m.round_number) = (d.event_id, d.round_number)))) then
					'The destination round already has a scheduled bracket.'
				when r.generated_match_ids is distinct from array (
					select
						m.id
					from public.matchups m
				where (m.event_id, m.round_number) = (r.event_id, r.round_number)
			order by m.id) then
					'This round includes matchups outside the original generated bracket.'
				when exists (
					select
					from public.matchups m
				where
					m.id = any (r.generated_match_ids)
					and (m.source_video_id is not null
						or exists (
							select
							from public.matchup_recordings
						where
							matchup_id = m.id)
						or exists (
							select
							from public.match_analyses
						where
							matchup_id = m.id)
						or exists (
							select
							from public.answer_attempts
						where
							matchup_id = m.id)
						or exists (
							select
							from public.matchup_decisions
						where
							matchup_id = m.id)
						or exists (
							select
							from public.matchup_questions
						where
							matchup_id = m.id
							and recording_start_seconds is not null))) then
					'This round contains recorded matchup data.'
				when exists (
					select
					from public.competition_results
				where
					event_id = r.event_id) then
					'The event results have already been published.'
				when r.awaiting_regeneration
					and exists (
						select
						from private.required_round_ties (r.event_id, r.round_number)) then
					'Play the required feeder tiebreakers, then regenerate the matchups.'
				end);
$$;

create function public.regenerate_round_matchups (target uuid, target_round integer, first_start time, duration_minutes integer, expected_version text, request_id uuid)
	returns void
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	r public.event_rounds;
	state jsonb;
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
		strict r
	from
		public.event_rounds
	where (event_id, round_number) = (target, target_round)
	for update;
	if request_id is null then
		raise exception 'A regeneration request ID is required.';
	end if;
	if r.last_regeneration = request_id then
		return;
	end if;
	if r.generated_seeds is null then
		raise exception 'This round has no generated bracket to replace.';
	end if;
	perform
		1
	from
		public.matchups
	where (event_id, round_number) = (target, target_round)
	for update;
	state := private.round_regeneration (r);
	if state ->> 'blocked' is not null then
		raise exception '%', state ->> 'blocked';
	end if;
	if expected_version is distinct from state ->> 'version' then
		raise exception 'The round changed. Reopen the regeneration dialog to review the current schedule.';
	end if;
	if exists (
		select
		from
			private.destination_places (target, target_round) p
		where
			p.first_team is not null) then
	update
		public.event_rounds
	set
		awaiting_regeneration = true,
		last_regeneration = request_id
	where
		event_id = target
		and round_number = target_round;
	return;
end if;
	delete from public.matchups
	where event_id = target
		and round_number = target_round
		and id = any (r.generated_match_ids);
	update
		public.event_rounds
	set
		generated_seeds = null,
		scheduled_seeds = null,
		bye_team_id = null,
		generated_match_ids = null
	where
		event_id = target
		and round_number = target_round;
	-- Reevaluate feeder ties and check-ins. Any unavailable entrant, unusable
	-- script, or scheduling conflict rolls back the entire replacement.
	perform
		public.generate_round_matchups (target, target_round, first_start, duration_minutes);
	update
		public.event_rounds
	set
		awaiting_regeneration = false,
		last_regeneration = request_id
	where
		event_id = target
		and round_number = target_round;
end;
$$;

alter view public.hosted_events rename to hosted_event_tiebreaks;

create view public.hosted_events with ( security_invoker = true
) as
select
	base.id,
	base.date,
	base.event || jsonb_build_object(
		'roundRegeneration', coalesce((
				select
					jsonb_object_agg(
						r.round_number, private.round_regeneration (
							r
)
) from public.event_rounds r
				where
					r.event_id = base.id
					and r.generated_seeds is not null
), '{}'::jsonb
)
) as event
from
	public.hosted_event_tiebreaks base;

revoke all on public.hosted_events from public, anon, authenticated;

grant select on public.hosted_events to authenticated;

revoke all on function private.capture_generated_matches (), private.round_regeneration (public.event_rounds), public.regenerate_round_matchups (uuid, integer, time, integer, text, uuid) from public, anon;

grant execute on function private.round_regeneration (public.event_rounds), public.regenerate_round_matchups (uuid, integer, time, integer, text, uuid) to authenticated;
