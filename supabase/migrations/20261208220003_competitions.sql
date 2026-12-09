create function public.published_team_ids (snapshot jsonb)
	returns setof uuid
	language sql
	stable
	security invoker
	set search_path = public, pg_temp
	as $$
	select distinct
		t.id
	from
		teams t
		join (
			select
				jsonb_array_elements_text(snapshot -> 'teams') as name
		union
		select
			jsonb_array_elements_text(m -> 'teams')
		from
			jsonb_array_elements(snapshot -> 'matches') m) participant on lower(btrim(t.name)) = lower(btrim(participant.name));
$$;

create function public.sync_published_teams ()
	returns trigger
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
begin
	delete from published_event_teams
	where event_id = new.event_id;
	insert into published_event_teams (event_id, team_id)
	select
		new.event_id,
		published_team_ids (new.event_snapshot);
	return new;
end;
$$;

create trigger sync_published_teams
	after insert or update of event_snapshot on public.competition_results for each row
	execute function public.sync_published_teams ();

create function public.add_school_team (target_school uuid, existing_team uuid default null, target_event uuid default null, target_season uuid default null)
	returns uuid
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	school schools%rowtype;
	selected_team uuid;
begin
	if target_event is not null and target_season is not null then
		raise exception 'Choose either an event or a season.';
	end if;
	if target_event is not null then
		perform
			1
		from
			events
		where
			id = target_event
		for update;
		if not found then
			raise exception 'This event no longer exists.';
		end if;
		if exists (
			select
			from
				competition_results
			where
				event_id = target_event) then
		raise exception 'This event has published results. Choose its past season instead.';
	end if;
end if;
	select
		*
	into
		strict school
	from
		schools
	where
		id = target_school
	for update;
	if existing_team is null then
		loop
			insert into teams (school_id, name)
				values (school.id, btrim(school.name) || ' Team #' || school.next_team_number)
			on conflict
				do nothing
			returning
				id
			into
				selected_team;
			school.next_team_number := school.next_team_number + 1;
			exit
			when selected_team is not null;
		end loop;
		update
			schools
		set
			next_team_number = school.next_team_number
		where
			id = school.id;
	else
		update
			teams
		set
			school_id = school.id
		where
			id = existing_team
			and (school_id is null
				or school_id = school.id)
		returning
			id
		into
			selected_team;
		if not found then
			raise exception 'This team was removed or already belongs to another school.';
		end if;
	end if;
	if target_event is not null then
		insert into event_teams (event_id, team_id)
			values (target_event, selected_team)
		on conflict
			do nothing;
	elsif target_season is not null then
		insert into season_teams (competition_id, team_id)
			values (target_season, selected_team)
		on conflict
			do nothing;
	end if;
	return selected_team;
end;
$$;

create view public.school_teams with ( security_invoker = true
) as
with live_entries as (
	select
		team_id,
		event_id
	from
		public.event_teams
	union
	select
		first_team_id,
		event_id
	from
		public.matchups
	union
	select
		second_team_id,
		event_id
	from
		public.matchups
),
placements as (
	select
		l.team_id,
		null::uuid as season_id,
		null::text as season_name,
		e.id as event_id,
		e.name as event_name
	from
		live_entries l
		join public.events e on e.id = l.event_id
	where
		not exists (
			select
			from
				public.competition_results r
			where
				r.event_id = e.id)
		union all
		select
			p.team_id,
			c.id,
			c.name,
			e.id,
			coalesce(r.event_snapshot ->> 'name', e.name)
		from
			public.published_event_teams p
			join public.competition_results r on r.event_id = p.event_id
			join public.competitions c on c.id = r.competition_id
			join public.events e on e.id = p.event_id
	union all
	select
		s.team_id,
		c.id,
		c.name,
		null::uuid,
		null::text
	from
		public.season_teams s
		join public.competitions c on c.id = s.competition_id
)
select
	t.id,
	t.school_id,
	t.name,
	coalesce(jsonb_agg(jsonb_build_object('seasonId', p.season_id, 'seasonName', p.season_name, 'eventId', p.event_id, 'eventName', p.event_name)
		order by p.season_name, p.event_name, p.event_id) filter (where p.team_id is not null), '[]'::jsonb) as placements
from
	public.teams t
	left join placements p on t.id = p.team_id
where
	t.school_id is not null
group by
	t.id;

revoke all on function public.published_team_ids (jsonb), public.sync_published_teams (), public.add_school_team (uuid, uuid, uuid, uuid) from public, anon;

grant execute on function public.published_team_ids (jsonb), public.sync_published_teams (), public.add_school_team (uuid, uuid, uuid, uuid) to authenticated;

revoke all on public.school_teams from public, anon, authenticated;

grant select on public.school_teams to authenticated;

-- Create the event and its past-season snapshot in one transaction.
create function public.create_season_event (target uuid, season uuid, title text, event_date date)
	returns uuid
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
begin
	insert into events (id, name, date)
		values (target, btrim(title), event_date)
	on conflict (id)
		do nothing;
	if found then
		insert into competition_results (event_id, competition_id, event_snapshot)
		select
			target,
			season,
			event || '{"roundCount":0}'::jsonb
		from
			hosted_events
		where
			id = target;
	elsif not exists (
			select
				1
			from
				competition_results
			where
				event_id = target
				and competition_id = season
				and event_snapshot ->> 'name' = btrim(title)
				and (event_snapshot ->> 'date')::date = event_date) then
		raise exception 'This event ID is already in use.';
	end if;
	return target;
end;
$$;

revoke all on function public.create_season_event (uuid, uuid, text, date) from public, anon;

grant execute on function public.create_season_event (uuid, uuid, text, date) to authenticated;

create function public.update_season_event (target uuid, previous jsonb, title text, event_date date, location text)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	snapshot jsonb;
	current_details jsonb;
	updated_details jsonb := jsonb_build_object('name', btrim(title), 'date', event_date, 'venue', coalesce(btrim(location), ''));
begin
	perform
		1
	from
		events
	where
		id = target
	for update;
	select
		event_snapshot
	into
		strict snapshot
	from
		competition_results
	where
		event_id = target
	for update;
	current_details := jsonb_build_object('name', snapshot ->> 'name', 'date', snapshot ->> 'date', 'venue', coalesce(snapshot ->> 'venue', ''));
	if current_details = updated_details then
		return;
	end if;
	if current_details is distinct from previous then
		raise exception 'The event details changed. Reopen the editor to see the latest values.';
	end if;
	update
		events
	set
		name = btrim(title),
		date = event_date,
		venue = nullif (btrim(location), '')
	where
		id = target;
	update
		competition_results
	set
		event_snapshot = snapshot || updated_details
	where
		event_id = target;
end;
$$;

revoke all on function public.update_season_event (uuid, jsonb, text, date, text) from public, anon;

grant execute on function public.update_season_event (uuid, jsonb, text, date, text) to authenticated;

create function public.edit_competition_round (target uuid, season uuid, operation text, expected_count integer, round_no integer, label text default null, match_id text default null, source_round integer default null)
	returns void
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	snapshot jsonb;
	matches jsonb;
	names jsonb;
	plans jsonb;
	count_rounds integer;
	number integer;
	position integer;
	saved_round integer;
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
	matches := coalesce(snapshot -> 'matches', '[]');
	names := coalesce(snapshot -> 'roundNames', '{}');
	plans := coalesce(snapshot -> 'roundPlans', '{}');
	select
		greatest (coalesce((snapshot ->> 'roundCount')::integer, 1), max(coalesce((m ->> 'round')::integer, 1)))
	into
		count_rounds
	from
		jsonb_array_elements(matches) m;
	if expected_count is distinct from count_rounds then
		raise exception 'The rounds have changed. Review the updated event and try again.';
	end if;
	if round_no is null or round_no not between 1 and 100 or (operation = 'create' and round_no <> count_rounds + 1) or (operation <> 'create' and round_no > count_rounds) then
		raise exception 'Invalid round number.';
	end if;
	case operation
	when 'create',
	'rename' then
		if operation = 'create' and exists (
			select
				1
			from
				public.event_rounds
			where
				event_id = target and round_number = round_no) then
			raise exception 'This round already exists in the event schedule.';
			end if;
	label := nullif (btrim(label), '');
	insert into public.event_rounds (event_id, round_number, name)
		values (target, round_no, label)
	on conflict (event_id, round_number)
		do update set
			name = excluded.name;
	names := names - round_no::text;
	if label is not null then
		names := names || jsonb_build_object(round_no::text, label);
	end if;
	count_rounds := greatest (count_rounds, round_no);
	when 'move' then
		select
			(n - 1)::integer,
			coalesce((m ->> 'round')::integer, 1)
		into
			position,
			saved_round
		from
			jsonb_array_elements(matches)
	with ordinality as item (m, n)
where
	m ->> 'id' = match_id;
	if not found then
		raise exception 'This match is no longer in the event.';
	end if;
	if saved_round = round_no then
		return;
	end if;
	if saved_round is distinct from source_round then
		raise exception 'This match has already moved. Refresh the event.';
	end if;
	-- Older published snapshots can contain rounds or matches without corresponding schedule rows.
	insert into public.event_rounds (event_id, round_number, name)
		values (target, round_no, names ->> round_no::text)
	on conflict
		do nothing;
	update
		public.matchups
	set
		round_number = round_no
	where
		event_id = target
		and id::text = match_id;
	matches := jsonb_set(matches, array[position::text, 'round'], to_jsonb (round_no));
	when 'delete' then
		if exists (
			select
				1
			from
				jsonb_array_elements(matches) m
			where
				coalesce((m ->> 'round')::integer, 1) = round_no)
		or exists (
			select
				1
			from
				public.matchups
			where
				event_id = target
				and round_number = round_no) then
		raise exception 'Move the matches out of this round before deleting it.';
end if;
	delete from public.event_rounds
	where event_id = target
		and round_number = round_no;
	for number in
	select
		round_number
	from
		public.event_rounds
	where
		event_id = target
		and round_number > round_no
	order by
		round_number loop
			update
				public.event_rounds
			set
				round_number = number - 1
			where
				event_id = target
				and round_number = number;
		end loop;
	select
		coalesce(jsonb_agg(
				case when (m ->> 'round')::integer > round_no then
					m || jsonb_build_object('round', (m ->> 'round')::integer - 1)
				else
					m
				end order by n), '[]')
	into
		matches
	from
		jsonb_array_elements(matches)
	with ordinality as item (m, n);
	select
		coalesce(jsonb_object_agg(
				case when key::integer > round_no then
					(key::integer -1)::text
				else
					key
				end, value), '{}')
	into
		names
	from
		jsonb_each(names)
	where
		key::integer <> round_no;
	select
		coalesce(jsonb_object_agg(
				case when key::integer > round_no then
					(key::integer -1)::text
				else
					key
				end, value), '{}')
	into
		plans
	from
		jsonb_each(plans)
	where
		key::integer <> round_no;
	count_rounds := count_rounds - 1;
else
	raise exception 'Unknown round operation.';
	end case;
	update
		public.competition_results
	set
		event_snapshot = snapshot || jsonb_build_object('roundCount', count_rounds, 'roundNames', names, 'roundPlans', plans, 'matches', matches)
	where
		event_id = target;
end;
$$;

revoke all on function public.edit_competition_round (uuid, uuid, text, integer, integer, text, text, integer) from public, anon;

grant execute on function public.edit_competition_round (uuid, uuid, text, integer, integer, text, text, integer) to authenticated;

-- Only rosters collapse duplicates. Award histories retain repeated wins and unanswered questions.
create function public.replace_event_team_names (names jsonb, original text, replacement text, roster boolean)
	returns jsonb
	language sql
	immutable
	set search_path = ''
	as $$
	with mapped as (
		select
			case when value = original then
				replacement
			else
				value
			end as name,
			position
		from
			jsonb_array_elements_text(names)
			with ordinality a (value, position))
		select
			coalesce(jsonb_agg(name order by position), '[]')
		from (
			select
				name,
				min(position) as position
			from
				mapped
			group by
				name,
				case when roster then
					0
				else
					position
				end) entries;
$$;

revoke all on function public.replace_event_team_names (jsonb, text, text, boolean) from public, anon;

grant execute on function public.replace_event_team_names (jsonb, text, text, boolean) to authenticated;

create function public.edit_event_team (target uuid, original text, replacement text, combine boolean)
	returns text
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	snapshot jsonb;
	participants text[];
	source_team teams%rowtype;
	target_team teams%rowtype;
	updated_matches jsonb;
	displayed text := btrim(replacement);
begin
	perform
		1
	from
		events
	where
		id = target
	for update;
	select
		event_snapshot
	into
		strict snapshot
	from
		competition_results
	where
		event_id = target
	for update;
	select
		array (
			select
				jsonb_array_elements_text(snapshot -> 'teams')
			union
			select
				jsonb_array_elements_text(m -> 'teams')
			from
				jsonb_array_elements(snapshot -> 'matches') m)
	into
		participants;
	if displayed is null or displayed = '' then
		raise exception 'Enter a team name.';
	end if;
	if original is null or not original = any (participants) then
		raise exception 'The team changed. Refresh the event.';
	end if;
	if combine then
		if displayed = original or not displayed = any (participants) then
			raise exception 'Choose another team from this event.';
		end if;
	elsif exists (
			select
			from
				unnest(participants) p
			where
				p <> original
				and lower(btrim(p)) = lower(displayed)) then
		raise exception 'Use Combine teams to combine two participants.';
	end if;
	select
		*
	into
		source_team
	from
		teams
	where
		lower(btrim(name)) = lower(btrim(original))
	for update;
	select
		*
	into
		target_team
	from
		teams
	where
		lower(btrim(name)) = lower(displayed)
	for update;
	if target_team.id is null or (target_team.id = source_team.id and target_team.name <> displayed) then
		-- Retain the identity of a team used only here. Shared teams keep their other placements.
		if source_team.id is not null and not exists (
			select
			from
				event_teams
			where
				team_id = source_team.id and event_id <> target) and not exists (
		select
		from
			matchups
		where
			event_id <> target and source_team.id in (first_team_id, second_team_id)) and not exists (
	select
	from
		published_event_teams
	where
		team_id = source_team.id and event_id <> target) and not exists (
select
from
	season_teams
where
	team_id = source_team.id) then
			update
				teams
			set
				name = displayed
			where
				id = source_team.id
			returning
				*
			into
				target_team;
		elsif target_team.id is null then
			insert into teams (name, school_id)
				values (displayed, source_team.school_id)
			on conflict
				do nothing;
			select
				*
			into
				strict target_team
			from
				teams
			where
				lower(btrim(name)) = lower(displayed);
		end if;
	end if;
	if exists (
		select
		from
			jsonb_array_elements(snapshot -> 'matches') m
		where (m -> 'teams') ? original
		and (m -> 'teams') ? displayed
		and original <> displayed)
	or (source_team.id <> target_team.id
		and exists (
			select
			from
				matchups
			where
				event_id = target
				and source_team.id in (first_team_id, second_team_id)
				and target_team.id in (first_team_id, second_team_id))) then
	raise exception 'These teams played each other. Combining them would give a match the same team on both sides.';
end if;
	if source_team.id is distinct from target_team.id then
		insert into event_teams (event_id, team_id, checked_in)
		select
			target,
			target_team.id,
			checked_in
		from
			event_teams
		where
			event_id = target
			and team_id = source_team.id
		on conflict (event_id,
			team_id)
			do update set
				checked_in = event_teams.checked_in
				or excluded.checked_in;
		update
			matchups
		set
			first_team_id = target_team.id
		where
			event_id = target
			and first_team_id = source_team.id;
		update
			matchups
		set
			second_team_id = target_team.id
		where
			event_id = target
			and second_team_id = source_team.id;
		delete from event_teams
		where event_id = target
			and team_id = source_team.id;
	end if;
	select
		coalesce(jsonb_agg(match || jsonb_build_object('teams', public.replace_event_team_names (match -> 'teams', original, displayed, false)) || case when match ? 'awards' then
					jsonb_build_object('awards', public.replace_event_team_names (match -> 'awards', original, displayed, false))
				else
					'{}'::jsonb
				end order by position), '[]')
	into
		updated_matches
	from
		jsonb_array_elements(snapshot -> 'matches')
	with ordinality m (match, position);
	update
		competition_results
	set
		event_snapshot = snapshot || jsonb_build_object('teams', public.replace_event_team_names (snapshot -> 'teams', original, displayed, true), 'matches', updated_matches) || case when snapshot ? 'checkedInTeams' then
			jsonb_build_object('checkedInTeams', public.replace_event_team_names (snapshot -> 'checkedInTeams', original, displayed, true))
		else
			'{}'::jsonb
		end
	where
		event_id = target;
	return displayed;
end;
$$;

revoke all on function public.edit_event_team (uuid, text, text, boolean) from public, anon;

grant execute on function public.edit_event_team (uuid, text, text, boolean) to authenticated;

-- Published events can contain matches that predate the normalized schedule.
-- Lock the event first, as the round and roster editors do.
create function public.save_competition_match (target uuid, season uuid, previous_match jsonb, previous_plan text, changes jsonb)
	returns void
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	snapshot jsonb;
	match_key text := previous_match ->> 'id';
	saved jsonb;
	position integer;
	round_no integer;
	sides jsonb;
	label text;
	selected_plan text;
	saved_plan text;
	schedule_plan uuid;
	plans jsonb;
	plan_snapshot jsonb;
	schedule_match public.matchups%rowtype;
	team_ids uuid[];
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
	if nullif (match_key, '') is null then
		raise exception 'Choose a match.';
	end if;
	select
		m,
		(n - 1)::integer
	into
		saved,
		position
	from
		jsonb_array_elements(snapshot -> 'matches')
	with ordinality items (m, n)
	where
		m ->> 'id' = match_key;
	if not found then
		if changes is null then
			return;
		end if;
		raise exception 'This match is no longer in the event.';
	end if;
	round_no := coalesce((saved ->> 'round')::integer, 1);
	plans := coalesce(snapshot -> 'roundPlans', '{}');
	saved_plan := plans #>> array[round_no::text, 'planId'];
	select
		*
	into
		schedule_match
	from
		public.matchups
	where
		event_id = target
		and id::text = match_key
	for update;
	if changes is null then
		if saved is distinct from previous_match then
			raise exception 'This match changed. Reopen it before deleting.';
		end if;
		delete from public.matchups
		where id = schedule_match.id;
		snapshot := jsonb_set(snapshot, '{matches}', (snapshot -> 'matches') - position);
		if snapshot ? 'decisionHistory' then
			snapshot := jsonb_set(snapshot, '{decisionHistory}', coalesce((
					select
						jsonb_agg(d order by n)
					from jsonb_array_elements(snapshot -> 'decisionHistory')
					with ordinality history (d, n)
					where
						d ->> 'matchId' is distinct from match_key), '[]'));
		end if;
	else
		sides := changes -> 'teams';
		label := nullif (btrim(changes ->> 'name'), '');
		selected_plan := changes ->> 'planId';
		if jsonb_typeof(sides) is distinct from 'array' or jsonb_array_length(sides) <> 2 or sides ->> 0 is null or sides ->> 1 is null or sides ->> 0 = sides ->> 1 then
			raise exception 'Choose two different participants.';
		end if;
		if exists (
			select
			from
				jsonb_array_elements_text(sides) side
			where
				not (coalesce(snapshot -> 'teams', '[]') ? side
					or exists (
						select
						from
							jsonb_array_elements(snapshot -> 'matches') m
						where (m -> 'teams') ? side))) then
		raise exception 'Choose participants from this event.';
	end if;
	if saved is distinct from previous_match or (selected_plan is distinct from previous_plan and saved_plan is distinct from previous_plan) then
		if saved -> 'teams' = sides and saved ->> 'name' is not distinct from label and saved_plan is not distinct from selected_plan and coalesce((previous_match ->> 'round')::integer, 1) = round_no then
			return;
		end if;
		raise exception 'This match or its round script changed. Reopen the editor.';
	end if;
	if sides <> saved -> 'teams' then
		if schedule_match.id is not null then
			select
				array_agg(t.id order by n)
			into
				team_ids
			from
				jsonb_array_elements_text(sides)
	with ordinality s (team, n)
	join public.teams t on t.name = s.team;
			if cardinality(team_ids) is distinct from 2 then
				raise exception 'A selected team is no longer available.';
			end if;
			update
				public.matchups
			set
				first_team_id = team_ids[1],
				second_team_id = team_ids[2]
			where
				id = schedule_match.id;
		end if;
		if saved ? 'awards' then
			saved := jsonb_set(saved, '{awards}', coalesce((
					select
						jsonb_agg(
							case award
							when saved #> '{teams,0}' then
								sides -> 0
							when saved #> '{teams,1}' then
								sides -> 1
							else
								award
							end order by n)
					from jsonb_array_elements(saved -> 'awards')
					with ordinality a (award, n)), '[]'));
		end if;
		saved := jsonb_set(saved, '{teams}', sides);
	end if;
	update
		public.matchups
	set
		name = label
	where
		id = schedule_match.id
		and name is distinct from label;
	saved := saved - 'name';
	if label is not null then
		saved := saved || jsonb_build_object('name', label);
	end if;
	snapshot := jsonb_set(snapshot, array['matches', position::text], saved);
	if selected_plan is distinct from previous_plan then
		insert into public.event_rounds (event_id, round_number, name)
			values (target, round_no, snapshot #>> array['roundNames', round_no::text])
		on conflict
			do nothing;
		select
			plan_id
		into
			schedule_plan
		from
			public.event_rounds
		where
			event_id = target
			and round_number = round_no
		for update;
		if schedule_plan is not null and schedule_plan::text is distinct from previous_plan and schedule_plan::text is distinct from selected_plan then
			raise exception 'The round script changed. Reopen the editor.';
		end if;
		perform
			public.set_round_plan (target, round_no, selected_plan::uuid, schedule_plan);
		plans := plans - round_no::text;
		if selected_plan is not null then
			select
				jsonb_build_object('planId', plan_id, 'questionIds', plan_question_ids, 'backupQuestionIds', backup_question_ids)
			into
				plan_snapshot
			from
				public.event_rounds
			where
				event_id = target
				and round_number = round_no;
			plans := plans || jsonb_build_object(round_no::text, plan_snapshot);
			-- Include newly selected script questions while preserving past question text and decisions.
			snapshot := jsonb_set(snapshot, '{questions}', coalesce(snapshot -> 'questions', '[]') || coalesce((
					select
						jsonb_agg(q.question_snapshot || jsonb_build_object('id', q.id, 'sourceId', q.source_question_id)
					order by q.position)
					from public.event_questions q
					where
						q.event_id = target
						and (plan_snapshot -> 'questionIds') ? q.id::text
						and not exists (
							select
							from jsonb_array_elements(snapshot -> 'questions') prior
							where
								prior ->> 'id' = q.id::text)), '[]'));
		end if;
		snapshot := jsonb_set(snapshot, '{roundPlans}', plans);
	end if;
end if;
	update
		public.competition_results
	set
		event_snapshot = snapshot
	where
		event_id = target;
end;
$$;

revoke all on function public.save_competition_match (uuid, uuid, jsonb, text, jsonb) from public, anon;

grant execute on function public.save_competition_match (uuid, uuid, jsonb, text, jsonb) to authenticated;

create function public.rename_roster_team (target uuid, original text, replacement text)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	source teams%rowtype;
	new_id uuid;
	new_name text := btrim(replacement);
begin
	perform
		1
	from
		events
	where
		id = target
	for update;
	select
		t.*
	into
		source
	from
		teams t
		join event_teams et on et.team_id = t.id
	where
		et.event_id = target
		and t.name = original
	for update
		of t,
		et;
	if not found then
		raise exception 'The team changed. Reopen its actions to try again.';
	end if;
	if new_name is null or new_name = '' then
		raise exception 'Enter a team name.';
	end if;
	if new_name = original then
		return;
	end if;
	if exists (
		select
		from
			teams
		where
			lower(btrim(name)) = lower(new_name)
			and id <> source.id) then
	raise exception 'A team with that name already exists.';
end if;
	if exists (
		select
		from
			event_teams
		where
			team_id = source.id
			and event_id <> target)
	or exists (
		select
		from
			matchups
		where
			event_id <> target
			and source.id in (first_team_id, second_team_id))
	or exists (
		select
		from
			season_teams
		where
			team_id = source.id)
	or exists (
		select
		from
			published_event_teams
		where
			team_id = source.id) then
	-- Other placements and published results must keep their original team identity.
	if lower(btrim(original)) = lower(new_name) then
		raise exception 'This team name is shared with another placement. Choose a distinct name for this event.';
	end if;
insert into teams (name, school_id)
	values (new_name, source.school_id)
returning
	id
into
	new_id;
	update
		event_teams
	set
		team_id = new_id
	where
		event_id = target
		and team_id = source.id;
	update
		matchups
	set
		first_team_id = new_id
	where
		event_id = target
		and first_team_id = source.id;
	update
		matchups
	set
		second_team_id = new_id
	where
		event_id = target
		and second_team_id = source.id;
else
	update
		teams
	set
		name = new_name
	where
		id = source.id;
end if;
end;
$$;

revoke all on function public.rename_roster_team (uuid, text, text) from public, anon;

grant execute on function public.rename_roster_team (uuid, text, text) to authenticated;

create function public.save_competition_round_details (target uuid, season uuid, round_no integer, expected_count integer, previous_label text, previous_plan text, label text, selected_plan text)
	returns void
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	snapshot jsonb;
	round_count integer;
	saved_label text;
	saved_plan text;
	schedule public.event_rounds%rowtype;
	plan_snapshot jsonb;
	new_name text := nullif (btrim(label), '');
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
	select
		greatest (coalesce((snapshot ->> 'roundCount')::integer, 1), max(coalesce((m ->> 'round')::integer, 1)))
	into
		round_count
	from
		jsonb_array_elements(snapshot -> 'matches') m;
	if expected_count is distinct from round_count or round_no is null or round_no not between 1 and round_count then
		raise exception 'The rounds have changed. Reopen the round editor.';
	end if;
	saved_label := snapshot #>> array['roundNames', round_no::text];
	saved_plan := snapshot #>> array['roundPlans', round_no::text, 'planId'];
	select
		*
	into
		schedule
	from
		public.event_rounds
	where
		event_id = target
		and round_number = round_no
	for update;
	if previous_label is distinct from new_name then
		if (saved_label is distinct from previous_label and saved_label is distinct from new_name) or (schedule.name is not null and schedule.name is distinct from previous_label and schedule.name is distinct from new_name) then
			raise exception 'The round name changed. Reopen the round editor.';
		end if;
		-- Reuse the round editor for snapshot-only rounds and default label handling.
		perform
			public.edit_competition_round (target, season, 'rename', expected_count, round_no, new_name);
		select
			event_snapshot
		into
			snapshot
		from
			public.competition_results
		where
			event_id = target;
	end if;
	if previous_plan is not distinct from selected_plan then
		return;
	end if;
	if (saved_plan is distinct from previous_plan and saved_plan is distinct from selected_plan) or (schedule.plan_id is not null and schedule.plan_id::text is distinct from previous_plan and schedule.plan_id::text is distinct from selected_plan) then
		raise exception 'The round script changed. Reopen the round editor.';
	end if;
	if saved_plan is not distinct from selected_plan and schedule.plan_id::text is not distinct from selected_plan then
		return;
	end if;
	insert into public.event_rounds (event_id, round_number, name)
		values (target, round_no, snapshot #>> array['roundNames', round_no::text])
	on conflict
		do nothing;
	perform
		public.set_round_plan (target, round_no, selected_plan::uuid, schedule.plan_id);
	snapshot := jsonb_set(snapshot, '{roundPlans}', coalesce(snapshot -> 'roundPlans', '{}') - round_no::text);
	if selected_plan is not null then
		select
			jsonb_build_object('planId', plan_id, 'questionIds', plan_question_ids, 'backupQuestionIds', backup_question_ids)
		into
			plan_snapshot
		from
			public.event_rounds
		where
			event_id = target
			and round_number = round_no;
		snapshot := jsonb_set(snapshot, array['roundPlans', round_no::text], plan_snapshot);
		-- Append the new script's question snapshots while retaining the questions already played.
		snapshot := jsonb_set(snapshot, '{questions}', coalesce(snapshot -> 'questions', '[]') || coalesce((
				select
					jsonb_agg(q.question_snapshot || jsonb_build_object('id', q.id, 'sourceId', q.source_question_id)
				order by q.position)
				from public.event_questions q
				where
					q.event_id = target
					and (plan_snapshot -> 'questionIds') ? q.id::text
					and not exists (
						select
						from jsonb_array_elements(snapshot -> 'questions') prior
						where
							prior ->> 'id' = q.id::text)), '[]'));
	end if;
	update
		public.competition_results
	set
		event_snapshot = snapshot
	where
		event_id = target;
end;
$$;

revoke all on function public.save_competition_round_details (uuid, uuid, integer, integer, text, text, text, text) from public, anon;

grant execute on function public.save_competition_round_details (uuid, uuid, integer, integer, text, text, text, text) to authenticated;
