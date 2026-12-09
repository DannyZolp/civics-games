create view public.hosted_matches with ( security_invoker = true
) as
select
	m.event_id,
	m.id,
	m.round_number,
	m.start_time,
	jsonb_build_object(
		'id', m.id, 'round', m.round_number, 'teams', array[a.name, b.name], 'room', coalesce(
			r.name, ''), 'start', coalesce(to_char(m.start_time,'HH24:MI'),''
), 'end', coalesce(
			to_char(
				m.end_time, 'HH24:MI'
), ''
), 'status', m.status, 'questionIds', q.ids, 'questionId', coalesce(
			q.ids[1], ''
), 'awards', coalesce((
				select
					jsonb_agg(
						case d.awarded_side
						when 0 then
							a.name
						when 1 then
							b.name
						end order by d.question_number
) from public.matchup_decisions d
				where
					d.matchup_id = m.id
), '[]'
)) || case when m.name is null then
		'{}'::jsonb
	else
		jsonb_build_object('name', m.name)
	end || case when q.backup_ids is not null then
		jsonb_build_object('backupQuestionIds', q.backup_ids)
	else
		'{}'::jsonb
	end || case when rec.matchup_id is not null
		or q.has_attempts then
		jsonb_build_object('review', jsonb_build_object('recording', case when rec.matchup_id is not null then
					jsonb_build_object('kind', rec.kind, 'src', rec.src, 'captions', rec.captions_src)
				end, 'questions', q.review))
	else
		'{}'::jsonb
	end as match
from
	public.matchups m
	join public.teams a on a.id = m.first_team_id
	join public.teams b on b.id = m.second_team_id
	left join public.event_rooms r on r.event_id = m.event_id
		and r.id = m.room_id
	left join public.matchup_recordings rec on rec.matchup_id = m.id
	cross join lateral (
		select
			coalesce(array_agg(eq.id::text order by mq.question_number), '{}') as ids,
			array_agg(eq.id order by mq.question_number) filter (where mq.is_backup) as backup_ids,
			bool_or(att.answers is not null) as has_attempts,
			jsonb_agg(jsonb_build_object('start', mq.recording_start_seconds, 'text', eq.question_snapshot ->> 'text', 'attempts', coalesce(att.answers, '[]'))
			order by mq.question_number) as review
		from
			public.matchup_questions mq
			join public.event_questions eq on (eq.event_id,
				eq.id) = (mq.event_id,
				mq.event_question_id)
			left join lateral (
				select
					jsonb_agg(jsonb_build_object('team', team_side, 'speaker', speaker, 'text', text, 'correct', correct)
					order by attempt_number) as answers
				from
					public.answer_attempts
				where
					matchup_id = m.id
					and question_number = mq.question_number) att on true
			where
				mq.matchup_id = m.id) q;

create view public.hosted_events with ( security_invoker = true
) as
select
	e.id,
	e.date,
	jsonb_build_object(
		'id', e.id, 'name', e.name, 'date', e.date, 'venue', coalesce(
			e.venue, ''
), 'roundCount', coalesce((
				select
					max(
						round_number
) from public.event_rounds
				where
					event_id = e.id
), 1
), 'roundPlans', coalesce((
					select
						jsonb_object_agg(
							round_number, jsonb_build_object(
								'planId', plan_id, 'questionIds', plan_question_ids
) || case when cardinality(
							backup_question_ids
) > 0 then
							jsonb_build_object(
								'backupQuestionIds', backup_question_ids
)
						else
							'{}'::jsonb
						end
) from public.event_rounds
					where
						event_id = e.id
						and plan_id is not null
), '{}'
), 'teams', roster.names, 'checkedInTeams', roster.arrived, 'rooms', array (
					select
						name
					from public.event_rooms
				where
					event_id = e.id order by name
), 'questions', coalesce((
						select
							jsonb_agg(
								question_snapshot || jsonb_build_object(
									'id', id, 'sourceId', source_question_id
) order by position
)
					from public.event_questions
				where
					event_id = e.id
), '[]'
), 'matches', coalesce((
					select
						jsonb_agg(
							match order by round_number, start_time, id
)
				from public.hosted_matches
			where
				event_id = e.id
), '[]'
), 'decisionHistory', coalesce((
				select
					jsonb_agg(
						jsonb_build_object(
							'matchId', m.id, 'questionNumber', d.question_number, 'recordedAt', d.recorded_at
) order by d.recorded_at, d.id
)
			from public.matchups m
			join public.matchup_decisions d on d.matchup_id = m.id
		where
			m.event_id = e.id
), '[]'
)
) as event
from
	public.events e
	cross join lateral (
		select
			coalesce(
				array_agg(
					t.name order by t.name
), '{}'
) as names,
			coalesce(
				array_agg(
					t.name order by t.name
) filter ( where et.checked_in
), '{}'
) as arrived
		from
			public.event_teams et
			join public.teams t on t.id = et.team_id
		where
			et.event_id = e.id) roster;

revoke all on public.hosted_matches, public.hosted_events from public, anon, authenticated;

grant select on public.hosted_matches, public.hosted_events to authenticated;

create function public.import_event_questions (target uuid, question_ids uuid[])
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	last_position integer;
begin
	perform
		1
	from
		events
	where
		id = target
	for update;
	select
		coalesce(max(position), 0)
	into
		last_position
	from
		event_questions
	where
		event_id = target;
	insert into event_questions (event_id, source_question_id, position, question_snapshot)
	select
		target,
		q.id,
		last_position + pos,
		jsonb_build_object('id', q.id, 'text', q.text, 'answer_parts', q.answer_parts, 'answerEvaluationExpression', q.answer_evaluation_expression, 'public', q.public, 'categoryId', q.category_id, 'internalNotes', q.internal_notes, 'internalDifficulty', q.internal_difficulty, 'internalDevelopingStoryRisk', q.internal_developing_story_risk, 'authorId', q.author_id, 'createdAt', q.created_at, 'updatedAt', q.updated_at)
	from
		unnest(question_ids)
	with ordinality ids (id, pos)
		join questions q using (id)
	on conflict (event_id,
		source_question_id)
		do nothing;
end;
$$;

create function public.set_event_roster (target uuid, names text[], previous text[])
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	current_names text[];
begin
	perform
		1
	from
		events
	where
		id = target
	for update;
	select
		array (
			select
				t.name
			from
				event_teams et
				join teams t on t.id = et.team_id
			where
				et.event_id = target
			order by
				t.name)
		into
			current_names;
	if current_names is distinct from array (
		select
			unnest(previous)
		order by
			1) then
		raise exception 'The roster changed. Review the latest teams.';
	end if;
	insert into teams (name)
	select distinct
		btrim(n)
	from
		unnest(names) n
order by
	1
on conflict
	do nothing;
	delete from event_teams et
	where et.event_id = target
		and not exists (
			select
			from
				teams t,
				unnest(names) n
			where
				t.id = et.team_id
				and lower(btrim(t.name)) = lower(btrim(n)));
	insert into event_teams (event_id, team_id)
	select distinct
		target,
		t.id
	from
		teams t
		join unnest(names) n on lower(btrim(t.name)) = lower(btrim(n))
on conflict
	do nothing;
end;
$$;

create function public.create_hosted_event (target uuid, title text, event_date date, location text, rounds integer, roster text[])
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
begin
	if rounds not between 1 and 100 or rounds is null then
		raise exception 'Choose between 1 and 100 rounds.';
	end if;
	insert into events (id, name, date, venue)
		values (target, title, event_date, location);
	insert into event_rounds (event_id, round_number)
	select
		target,
		generate_series(1, rounds);
	perform
		set_event_roster (target, roster, '{}');
end;
$$;

create function public.set_round_plan (target uuid, target_round integer, selected_plan uuid, previous_plan uuid)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	saved_plan uuid;
	source_ids uuid[];
	backup_source_ids uuid[];
begin
	perform
		1
	from
		events
	where
		id = target
	for update;
	select
		plan_id
	into
		strict saved_plan
	from
		event_rounds
	where
		event_id = target
		and round_number = target_round
	for update;
	if saved_plan is distinct from previous_plan then
		raise exception 'The round plan changed. Review the latest selection.';
	end if;
	select
		coalesce(array_agg(question_id order by position), '{}'),
		coalesce(array_agg(question_id order by position) filter (where is_backup), '{}')
	into
		source_ids,
		backup_source_ids
	from
		plan_questions
	where
		plan_id = selected_plan;
	perform
		import_event_questions (target, source_ids);
	update
		event_rounds
	set
		plan_id = selected_plan,
		plan_question_ids = array (
			select
				eq.id
			from
				unnest(source_ids)
				with ordinality src (id, pos)
					join event_questions eq on eq.event_id = target
						and eq.source_question_id = src.id
					order by
						src.pos),
					backup_question_ids = array (
						select
							eq.id
						from
							unnest(backup_source_ids)
							with ordinality src (id, pos)
							join event_questions eq on eq.event_id = target
								and eq.source_question_id = src.id
							order by
								src.pos)
					where
						event_id = target
						and round_number = target_round;
end;
$$;

create function public.schedule_match (target uuid, draft jsonb, previous jsonb)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	mid uuid := (draft ->> 'id')::uuid;
	sides uuid[];
	room uuid;
	starts time := (draft ->> 'start')::time;
	ends time := (draft ->> 'end')::time;
	stored jsonb;
	same_round boolean;
	round_backups uuid[];
begin
	perform
		1
	from
		events
	where
		id = target
	for update;
	select
		match
	into
		stored
	from
		hosted_matches
	where
		id = mid
		and event_id = target;
	if stored is distinct from previous or stored ->> 'status' <> 'Scheduled' then
		raise exception 'This matchup changed. Reopen the schedule.';
	end if;
	select
		array_agg(t.id order by pos)
	into
		sides
	from
		jsonb_array_elements_text(draft -> 'teams')
					with ordinality n (name, pos)
					join teams t on t.name = n.name
					join event_teams et on et.team_id = t.id
						and et.event_id = target
						and et.checked_in;
	if cardinality(sides) is distinct from 2 then
		raise exception 'Choose two checked-in teams.';
	end if;
	select
		id
	into
		strict room
	from
		event_rooms
	where
		event_id = target
		and name = draft ->> 'room';
	if exists (
		select
		from
			matchups
		where
			event_id = target
			and id <> mid
			and start_time < ends
			and end_time > starts
			and (room_id = room
				or first_team_id = any (sides)
				or second_team_id = any (sides))) then
	raise exception 'A room or team is already booked.';
end if;
	if coalesce(jsonb_array_length(draft -> 'questionIds'), 0) = 0 then
		raise exception 'Choose event questions.';
	end if;
	if stored is null then
		insert into matchups (id, event_id, round_number, room_id, first_team_id, second_team_id, start_time, end_time)
			values (mid, target, (draft ->> 'round')::int, room, sides[1], sides[2], starts, ends);
	else
		update
			matchups
		set
			round_number = (draft ->> 'round')::int,
			room_id = room,
			first_team_id = sides[1],
			second_team_id = sides[2],
			start_time = starts,
			end_time = ends
		where
			id = mid;
	end if;
	same_round := draft -> 'round' is not distinct from stored -> 'round';
	if not same_round or draft -> 'questionIds' is distinct from stored -> 'questionIds' then
		select
			backup_question_ids
		into
			strict round_backups
		from
			event_rounds
		where
			event_id = target
			and round_number = (draft ->> 'round')::integer;
		delete from matchup_questions
		where matchup_id = mid;
		insert into matchup_questions (event_id, matchup_id, event_question_id, question_number, is_backup)
		select
			target,
			mid,
			id::uuid,
			pos,
			case when same_round
				and (stored -> 'questionIds') ? id then
				coalesce((stored -> 'backupQuestionIds') ? id, false)
			else
				id::uuid = any (round_backups)
			end
		from
			jsonb_array_elements_text(draft -> 'questionIds')
					with ordinality ids (id, pos);
	end if;
end;
$$;

create function public.start_match (target uuid, mid uuid)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	m matchups;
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
		strict m
	from
		matchups
	where
		event_id = target
		and id = mid
		and status = 'Scheduled';
	if exists (
		select
		from
			matchups
		where
			event_id = target
			and status = 'Live'
			and (room_id = m.room_id
				or first_team_id in (m.first_team_id, m.second_team_id)
				or second_team_id in (m.first_team_id, m.second_team_id))) then
	raise exception 'A live matchup is using this room or team.';
end if;
	update
		matchups
	set
		status = 'Live'
	where
		id = mid;
end;
$$;

create function public.judge_question (mid uuid, number integer, side integer)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
begin
	perform
		1
	from
		matchups
	where
		id = mid
		and status = 'Live'
	for update;
	if not found or number <> (
		select
			count(*) + 1
		from
			matchup_decisions
		where
			matchup_id = mid) then
		raise exception 'This question has already been decided or the matchup is no longer live.';
	end if;
	insert into matchup_decisions (matchup_id, question_number, awarded_side)
		values (mid, number, side);
	if number = (
		select
			count(*)
		from
			matchup_questions
		where
			matchup_id = mid) then
		update
			matchups
		set
			status = 'Finished'
		where
			id = mid;
	end if;
end;
$$;

create function public.publish_event (target uuid, competition uuid)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
begin
	perform
		1
	from
		events
	where
		id = target
	for update;
	if not exists (
		select
		from
			matchups
		where
			event_id = target)
		or exists (
			select
			from
				matchups
			where
				event_id = target
				and status <> 'Finished') then
		raise exception 'Finish all matchups before saving results.';
end if;
insert into competition_results (event_id, competition_id, event_snapshot)
select
	id,
	competition,
	event
from
	hosted_events
where
	id = target
on conflict (event_id)
	do update set
		event_snapshot = excluded.event_snapshot,
		saved_at = now()
	where
		competition_results.competition_id = excluded.competition_id;
	if not found then
		raise exception 'The event was already saved to another competition.';
	end if;
end;
$$;

revoke all on function public.import_event_questions (uuid, uuid[]), public.set_event_roster (uuid, text[], text[]), public.create_hosted_event (uuid, text, date, text, integer, text[]), public.set_round_plan (uuid, integer, uuid, uuid), public.schedule_match (uuid, jsonb, jsonb), public.start_match (uuid, uuid), public.judge_question (uuid, integer, integer), public.publish_event (uuid, uuid) from public, anon;

grant execute on function public.import_event_questions (uuid, uuid[]), public.set_event_roster (uuid, text[], text[]), public.create_hosted_event (uuid, text, date, text, integer, text[]), public.set_round_plan (uuid, integer, uuid, uuid), public.schedule_match (uuid, jsonb, jsonb), public.start_match (uuid, uuid), public.judge_question (uuid, integer, integer), public.publish_event (uuid, uuid) to authenticated;
