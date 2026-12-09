-- Use the event's ordered, frozen script questions, including backups. The match
-- transcription RPC intersects the match and round bounds separately for each part.
create function public.match_analysis_source (target_match uuid)
	returns jsonb
	language sql
	stable
	security invoker
	set search_path = ''
	as $$
	with source as (
		select
			jsonb_build_object('round', m.round_number, 'teams', jsonb_build_array(a.name, b.name), 'planId', r.plan_id, 'script', (
					select
						coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'text', q.question_snapshot ->> 'text', 'answerParts', q.question_snapshot -> 'answer_parts', 'answerLogic', q.question_snapshot -> 'answerEvaluationExpression', 'notes', q.question_snapshot -> 'internalNotes', 'backup', q.id = any (r.backup_question_ids))
							order by item.position), '[]'::jsonb)
					from unnest(r.plan_question_ids)
					with ordinality item (id, position)
					join public.event_questions q on q.event_id = m.event_id
						and q.id = item.id), 'clips', public.matchup_transcription (m.event_id, m.id)) as input
		from
			public.matchups m
		join public.event_rounds r using (event_id,
			round_number)
		join public.teams a on a.id = m.first_team_id
		join public.teams b on b.id = m.second_team_id
	where
		m.id = target_match
)
select
	jsonb_build_object('input', input, 'sourceHash', encode(sha256 (convert_to(input::text, 'UTF8')), 'hex'), 'previousRevision', (
			select
				revision
			from public.match_analyses
			where
				matchup_id = target_match))
from
	source;
$$;

create function public.match_analysis_review (target_match uuid)
	returns jsonb
	language sql
	stable
	security invoker
	set search_path = ''
	as $$
	with source as materialized (
		select
			public.match_analysis_source (
				target_match
) as data
)
select
	jsonb_build_object('hasScript', data #>> '{input,planId}' is not null
		and jsonb_array_length(data #> '{input,script}') > 0, 'hasTranscript', exists (
			select
			from jsonb_array_elements(data #> '{input,clips}') clip
		where
			jsonb_array_length(clip -> 'lines') > 0), 'resultVersion', (
			select
				md5(jsonb_build_array(h.match, saved.match)::text)
			from public.hosted_matches h
		left join public.competition_results r using (event_id)
		left join lateral (
			select
				m as match
			from jsonb_array_elements(r.event_snapshot -> 'matches') m
	where
		m ->> 'id' = target_match::text) saved on true
where
	h.id = target_match), 'official', a.confirmed_result, 'analysis', case when a.revision is not null then
	jsonb_build_object('revision', a.revision, 'analyzedAt', a.analyzed_at, 'teams', a.teams, 'questions', a.questions, 'outdated', a.source_hash is distinct from data ->> 'sourceHash')
end)
from
	source
	left join public.match_analyses a on a.matchup_id = target_match;
$$;

create function public.save_match_analysis (target_match uuid, expected_hash text, previous_revision uuid, questions jsonb)
	returns boolean
	language plpgsql
	security definer
	set search_path = ''
	as $$
declare
	source jsonb;
begin
	perform
		1
	from
		public.matchups
	where
		id = target_match
	for update;
	source := public.match_analysis_source (target_match);
	if source is null or source ->> 'sourceHash' is distinct from expected_hash or (source ->> 'previousRevision')::uuid is distinct from previous_revision then
		return false;
	end if;
	insert into public.match_analyses (matchup_id, source_hash, teams, questions)
		values (target_match, expected_hash, source #> '{input,teams}', questions)
	on conflict (matchup_id)
		do update set
			source_hash = excluded.source_hash,
			questions = excluded.questions,
			teams = excluded.teams,
			analyzed_at = now(),
			revision = gen_random_uuid ();
	return true;
end;
$$;

revoke all on function public.match_analysis_source (uuid), public.match_analysis_review (uuid), public.save_match_analysis (uuid, text, uuid, jsonb) from public, anon, authenticated;

grant execute on function public.match_analysis_source (uuid), public.match_analysis_review (uuid) to authenticated;

grant execute on function public.save_match_analysis (uuid, text, uuid, jsonb) to service_role;

create function public.confirm_match_analysis (target_match uuid, expected_revision uuid, previous_results text, awards text[])
	returns void
	language plpgsql
	security definer
	set search_path = ''
	as $$
declare
	target_event uuid;
	snapshot jsonb;
	saved_match jsonb;
	match_index integer;
	review jsonb;
	draft jsonb;
	confirmed_questions jsonb := '[]';
	question jsonb;
	question_id uuid;
	used_ids uuid[] := '{}';
	number integer := 0;
	last_position integer;
	previous_match jsonb;
	previous_question jsonb;
	previous_times jsonb;
	official_match jsonb;
	history jsonb;
begin
	-- Follow the event editors' lock order and the analysis writer's match lock.
	select
		event_id
	into
		strict target_event
	from
		public.matchups
	where
		id = target_match;
	perform
		1
	from
		public.events
	where
		id = target_event
	for update;
	select
		event_snapshot
	into
		snapshot
	from
		public.competition_results
	where
		event_id = target_event
	for update;
	perform
		1
	from
		public.matchups
	where
		id = target_match
		and event_id = target_event
	for update;
	review := public.match_analysis_review (target_match);
	draft := review -> 'analysis';
	if expected_revision is null or draft ->> 'revision' is distinct from expected_revision::text then
		raise exception 'The analysis changed. Reopen the review before confirming.';
	end if;
	if review #>> '{official,revision}' = expected_revision::text then
		if awards is not distinct from array (
			select
				q ->> 'award'
			from
				jsonb_array_elements(review #> '{official,questions}') q) then
			return;
		end if;
		raise exception 'This review was already confirmed. Refresh the match.';
	end if;
	if (draft ->> 'outdated')::boolean or review ->> 'resultVersion' is distinct from previous_results then
		raise exception 'The match or its inputs changed. Refresh the match and review the latest results.';
	end if;
	if jsonb_array_length(draft -> 'questions') = 0 or cardinality(awards) is distinct from jsonb_array_length(draft -> 'questions') or array_ndims(awards) <> 1 or array_lower(awards, 1) <> 1 or exists (
		select
		from
			unnest(awards) a
		where
			a is null or a not in ('team1', 'team2', 'none')) then
		raise exception 'Choose a team or no point for every question before confirming.';
	end if;
	select
		m,
		(n - 1)::integer
	into
		saved_match,
		match_index
	from
		jsonb_array_elements(snapshot -> 'matches')
	with ordinality saved (m, n)
	where
		m ->> 'id' = target_match::text;
	if saved_match is not null and saved_match -> 'teams' is distinct from draft -> 'teams' then
		raise exception 'The published participants differ from the reviewed teams. Update the match before confirming.';
	end if;
	select
		match
	into
		strict previous_match
	from
		public.hosted_matches
	where
		id = target_match;
	select
		jsonb_object_agg(question_number::text, recorded_at)
	into
		previous_times
	from
		public.matchup_decisions
	where
		matchup_id = target_match;
	select
		coalesce(max(position), 0)
	into
		last_position
	from
		public.event_questions
	where
		event_id = target_event;
	-- Rebuild this match in transcript order. The FKs clear its previous attempts and decisions.
	delete from public.matchup_questions
	where matchup_id = target_match;
	for question in
	select
		value
	from
		jsonb_array_elements(draft -> 'questions')
		loop
			number := number + 1;
			question_id := (question #>> '{script,id}')::uuid;
			if question_id is null or question_id = any (used_ids) then
				-- Off-script and repeated questions need their own event-local entry.
				-- Stable IDs let a later confirmation reuse the same occurrence.
				question_id := md5(target_match::text || '/' || number || '/' || coalesce(question #>> '{script,id}', '') || '/' || coalesce(question ->> 'prompt', ''))::uuid;
				last_position := last_position + 1;
				insert into public.event_questions (event_id, id, position, question_snapshot)
					values (target_event, question_id, last_position, jsonb_build_object('text', coalesce(question ->> 'prompt', question #>> '{script,text}', 'Question wording unclear'), 'answer_parts', '[]'::jsonb, 'answerEvaluationExpression', ''))
				on conflict (event_id, id)
					do nothing;
			end if;
			used_ids := array_append(used_ids, question_id);
			select
				previous_match #> array['review', 'questions', (n - 1)::text]
			into
				previous_question
			from
				jsonb_array_elements_text(previous_match -> 'questionIds')
	with ordinality items (id, n)
	where
		id = question_id::text;
			insert into public.matchup_questions (event_id, matchup_id, event_question_id, question_number, is_backup, recording_start_seconds)
			values
				(target_event, target_match, question_id, number, coalesce((question #>> '{script,backup}')::boolean, false),
					(previous_question ->> 'start')::numeric);
			insert into public.matchup_decisions (matchup_id, question_number, awarded_side, recorded_at)
				values (target_match, number, case awards[number]
					when 'team1' then
						0
					when 'team2' then
						1
					end, coalesce((previous_times ->> number::text)::timestamptz, clock_timestamp()));
			-- The relational attempts format represents only known sides and rulings.
			-- Keep all evidence, including uncertain attempts, in the confirmed review.
			insert into public.answer_attempts (matchup_id, question_number, attempt_number, team_side, speaker, text, correct)
			select
				target_match,
				number,
				n,
				case a ->> 'team'
				when 'team1' then
					0
				else
					1
				end,
				coalesce((
					select
						old ->> 'speaker'
					from jsonb_array_elements(previous_question -> 'attempts') old
				where (old ->> 'team')::int = case a ->> 'team'
				when 'team1' then
					0
				else
					1
				end
				and old ->> 'text' = a ->> 'answer' limit 1), 'Unidentified speaker'),
				coalesce(a ->> 'answer', 'Answer unclear'),
				a ->> 'ruling' = 'accepted'
			from
				jsonb_array_elements(question -> 'attempts')
	with ordinality att (a, n)
	where
		a ->> 'team' in ('team1', 'team2')
		and a ->> 'ruling' in ('accepted', 'rejected');
			confirmed_questions := confirmed_questions || jsonb_set(question, '{award}', to_jsonb (awards[number]));
		end loop;
	update
		public.matchups
	set
		status = 'Finished'
	where
		id = target_match;
	update
		public.match_analyses
	set
		confirmed_result = jsonb_build_object('revision', expected_revision, 'confirmedBy', auth.uid (), 'confirmedAt', clock_timestamp(), 'teams', draft -> 'teams', 'questions', confirmed_questions)
	where
		matchup_id = target_match;
	-- Patch the published match and its history without republishing other live edits.
	if saved_match is not null then
		select
			match
		into
			strict official_match
		from
			public.hosted_matches
		where
			id = target_match;
		saved_match := (saved_match - 'backupQuestionIds') || jsonb_build_object('status', 'Finished', 'awards', official_match -> 'awards', 'questionId', official_match -> 'questionId', 'questionIds', official_match -> 'questionIds');
		if official_match ? 'backupQuestionIds' then
			saved_match := saved_match || jsonb_build_object('backupQuestionIds', official_match -> 'backupQuestionIds');
		end if;
		if saved_match ? 'review' or official_match ? 'review' then
			saved_match := saved_match || jsonb_build_object('review', jsonb_build_object('recording', coalesce(nullif (saved_match #> '{review,recording}', 'null'), official_match #> '{review,recording}'), 'questions', coalesce(official_match #> '{review,questions}', (
							select
								jsonb_agg(jsonb_build_object('start', null, 'text', coalesce(q ->> 'prompt', q #>> '{script,text}', 'Question wording unclear'), 'attempts', '[]'::jsonb)
							order by n)
							from jsonb_array_elements(confirmed_questions)
							with ordinality t (q, n)))));
		end if;
		snapshot := jsonb_set(snapshot, array['matches', match_index::text], saved_match);
		snapshot := jsonb_set(snapshot, '{questions}', coalesce(snapshot -> 'questions', '[]') || coalesce((
				select
					jsonb_agg(eq.question_snapshot || jsonb_build_object('id', eq.id, 'sourceId', eq.source_question_id)
				order by eq.position)
				from public.event_questions eq
				where
					eq.event_id = target_event
					and eq.id = any (used_ids)
					and not exists (
						select
						from jsonb_array_elements(snapshot -> 'questions') old
						where
							old ->> 'id' = eq.id::text)), '[]'));
		select
			coalesce(jsonb_agg(entry order by (entry ->> 'recordedAt')::timestamptz, ordinal), '[]')
		into
			history
		from (
			select
				entry,
				n as ordinal
			from
				jsonb_array_elements(snapshot -> 'decisionHistory')
				with ordinality h (entry, n)
			where
				entry ->> 'matchId' is distinct from target_match::text
			union all
			select
				jsonb_build_object('matchId', target_match, 'questionNumber', question_number, 'recordedAt', recorded_at),
				id
			from
				public.matchup_decisions
			where
				matchup_id = target_match) all_decisions;
		update
			public.competition_results
		set
			event_snapshot = jsonb_set(snapshot, '{decisionHistory}', history),
			saved_at = now()
		where
			event_id = target_event;
	end if;
end;
$$;

revoke all on function public.confirm_match_analysis (uuid, uuid, text, text[]) from public, anon;

grant execute on function public.confirm_match_analysis (uuid, uuid, text, text[]) to authenticated;
