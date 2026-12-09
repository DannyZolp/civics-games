alter table public.matchup_decisions
	add column overruled boolean not null default false,
	add column ruling_source jsonb;

-- Legacy entries sometimes have a review/award position, but no event-question ID.
-- Give each such occurrence a stable key the first time the match is corrected.
create function private.historical_question_ids (saved jsonb)
	returns text[]
	language sql
	stable strict
	set search_path = ''
	as $$
	with input as (
		select
			coalesce(saved -> 'questionIds', case when nullif (saved ->> 'questionId', '') is not null then
					jsonb_build_array(saved -> 'questionId')
				else
					'[]'::jsonb
				end) as ids
),
positions as (
	select
		n,
		nullif (ids ->> (n - 1), '') as id
	from
		input,
		generate_series(1, greatest (jsonb_array_length(ids), jsonb_array_length(saved #> '{review,questions}'), jsonb_array_length(saved -> 'awards'))) n
)
select
	coalesce(array_agg(
			case when id is null
				or occurrence > 1 then
				md5((saved ->> 'id') || '/archive/' || n)::uuid::text
			else
				id
			end order by n), '{}')
from (
	select
		*,
		row_number() over (partition by id order by n) as occurrence
	from
		positions) items;
$$;

-- Use the same occurrence identity as confirm_match_analysis for repeated and
-- off-script prompts. The same wording at two positions is two occurrences.
create function private.analysis_question_id (match_key text, questions jsonb, occurrence integer)
	returns text
	language sql
	immutable strict
	set search_path = ''
	as $$
	select
		case when question #>> '{script,id}' is not null
			and not exists (
				select
				from
					jsonb_array_elements(questions)
					with ordinality earlier (q, n)
					where
						n <= occurrence
						and q #>> '{script,id}' = question #>> '{script,id}') then
			question #>> '{script,id}'
		else
			md5(match_key || '/' || (occurrence + 1) || '/' || coalesce(question #>> '{script,id}', '') || '/' || coalesce(question ->> 'prompt', ''))::uuid::text
		end
	from (
		select
			questions -> occurrence as question) input
where
	question is not null;
$$;

revoke all on function private.historical_question_ids (jsonb), private.analysis_question_id (text, jsonb, integer) from public, anon, authenticated;

create or replace view public.hosted_matches with ( security_invoker = true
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
	end || coalesce((
		select
			jsonb_strip_nulls (jsonb_build_object('awardQuestionIds', case when max(d.question_number) > count(*) then
						jsonb_agg(mq.event_question_id order by d.question_number)
					end, 'overruledQuestionIds', jsonb_agg(mq.event_question_id order by d.question_number) filter (where d.overruled), 'rulingSources', jsonb_object_agg(mq.event_question_id::text, d.ruling_source) filter (where d.ruling_source is not null)))
		from public.matchup_decisions d
		join public.matchup_questions mq using (matchup_id, question_number)
		where
			d.matchup_id = m.id), '{}') as match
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

create function public.save_historical_ruling (target_event uuid, target_match text, previous_match jsonb, target_question text, previous_position integer, transcript_source jsonb, point_to text, mark_overruled boolean)
	returns void
	language plpgsql
	security definer
	set search_path = ''
	as $$
declare
	snapshot jsonb;
	saved jsonb;
	match_index integer;
	live public.matchups;
	analysis public.match_analyses;
	review_questions jsonb;
	transcript_q jsonb;
	confirmed_index integer;
	script_id text;
	ids text[];
	original_ids text[];
	award_ids text[];
	awards jsonb;
	award_index integer;
	markers text[];
	sources jsonb;
	occurrence_id text;
	position integer;
	linked_round jsonb;
	event_q jsonb;
	normal_question uuid;
	number integer;
	match_text text;
	point jsonb;
	side smallint;
	decision_time timestamptz;
	required_team jsonb;
	history jsonb;
begin
	if point_to is null or point_to not in ('team1', 'team2', 'none') or mark_overruled is null or previous_match ->> 'id' is distinct from target_match then
		raise exception 'Choose the match and a team or no point.';
	end if;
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
		strict snapshot
	from
		public.competition_results
	where
		event_id = target_event
	for update;
	select
		m,
		(n - 1)::integer
	into
		saved,
		match_index
	from
		jsonb_array_elements(snapshot -> 'matches')
	with ordinality items (m, n)
	where
		m ->> 'id' = target_match;
	if saved is null then
		raise exception 'This match is no longer in the published event.';
	end if;
	if saved -> 'teams' is distinct from previous_match -> 'teams' then
		raise exception 'The match participants changed. Reopen the ruling.';
	end if;
	select
		*
	into
		live
	from
		public.matchups
	where
		event_id = target_event
		and id::text = target_match
	for update;
	if live.id is not null then
		if live.status <> 'Finished' then
			raise exception 'Finish the live match before correcting its historical rulings.';
		end if;
		select
			h.match -> 'teams'
		into
			required_team
		from
			public.hosted_matches h
		where
			h.id = live.id;
		if saved -> 'teams' is distinct from required_team then
			raise exception 'The published and scheduled teams differ. Update the match first.';
		end if;
		select
			*
		into
			analysis
		from
			public.match_analyses
		where
			matchup_id = live.id
		for update;
	end if;
	ids := private.historical_question_ids (saved);
	original_ids := private.historical_question_ids (previous_match);
	linked_round := snapshot #> array['roundPlans', coalesce(saved ->> 'round', '1')];
	if transcript_source is not null then
		if jsonb_typeof(transcript_source -> 'index') is distinct from 'number' or (transcript_source ->> 'index')::integer < 0 then
			raise exception 'Choose an exchange from the current review.';
		end if;
		if transcript_source ->> 'revision' = analysis.confirmed_result ->> 'revision' then
			review_questions := analysis.confirmed_result -> 'questions';
		elsif transcript_source ->> 'revision' = analysis.revision::text then
			review_questions := analysis.questions;
		end if;
		transcript_q := review_questions -> ((transcript_source ->> 'index')::integer);
		if transcript_q is null or (target_question is not null and target_question is distinct from transcript_q #>> '{script,id}') then
			raise exception 'The transcript review changed. Reopen the ruling.';
		end if;
		transcript_source := jsonb_build_object('revision', transcript_source ->> 'revision', 'index', (transcript_source ->> 'index')::integer);
		script_id := transcript_q #>> '{script,id}';
		occurrence_id := private.analysis_question_id (target_match, review_questions, (transcript_source ->> 'index')::integer);
	elsif previous_position is not null then
		if previous_position < 0 or original_ids[previous_position + 1] is null or (target_question is not null and target_question is distinct from previous_match #>> array['questionIds', previous_position::text] and target_question is distinct from original_ids[previous_position + 1]) then
			raise exception 'The question occurrence changed. Reopen the ruling.';
		end if;
		occurrence_id := original_ids[previous_position + 1];
	elsif target_question is not null
			and (target_question = any (ids)
				or coalesce(linked_round -> 'questionIds', '[]') ? target_question) then
			occurrence_id := target_question;
	else
		raise exception 'Choose a question in this match or its round judge script.';
	end if;
	position := array_position(ids, occurrence_id);
	if previous_position is not null and position is null then
		raise exception 'This occurrence is no longer in the match.';
	end if;
	awards := coalesce(saved -> 'awards', '[]');
	award_ids := case when saved ? 'awardQuestionIds' then
		array (
			select
				jsonb_array_elements_text(saved -> 'awardQuestionIds'))
	else
		ids[1:jsonb_array_length(awards)]
	end;
	award_index := array_position(award_ids, occurrence_id);
	markers := array (
		select
			jsonb_array_elements_text(coalesce(saved -> 'overruledQuestionIds', '[]')));
	sources := coalesce(saved -> 'rulingSources', '{}');
	side := case point_to
	when 'team1' then
		0
	when 'team2' then
		1
	end;
	point := coalesce(saved #> array['teams', side::text], 'null'::jsonb);
	if previous_match is distinct from saved then
		if award_index is not null and awards -> (award_index - 1) = point and (occurrence_id = any (markers)) = mark_overruled then
			return;
		end if;
		raise exception 'The match changed. Reopen the ruling to use its latest result.';
	end if;
	if position is null then
		ids := array_append(ids, occurrence_id);
		position := cardinality(ids);
	end if;
	select
		q
	into
		event_q
	from
		jsonb_array_elements(snapshot -> 'questions') q
where
	q ->> 'id' = occurrence_id;
	match_text := coalesce(saved #>> array['review', 'questions', (position - 1)::text, 'text'], event_q ->> 'text', transcript_q ->> 'prompt', transcript_q #>> '{script,text}', 'Question unavailable');
	if award_index is null then
		award_ids := array_append(award_ids, occurrence_id);
		awards := awards || jsonb_build_array(point);
	else
		awards := jsonb_set(awards, array[(award_index - 1)::text], point);
	end if;
	markers := array_remove(markers, occurrence_id);
	if mark_overruled then
		markers := array_append(markers, occurrence_id);
	end if;
	if transcript_source is not null then
		sources := sources || jsonb_build_object(occurrence_id, transcript_source);
	end if;
	decision_time := clock_timestamp();
	if live.id is not null then
		select
			eq.id
		into
			normal_question
		from
			public.event_questions eq
		where
			eq.event_id = target_event
			and eq.id::text = occurrence_id;
		if normal_question is null then
			normal_question := case when occurrence_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
				occurrence_id::uuid
			else
				md5(target_event::text || '/archive/' || occurrence_id)::uuid
			end;
			insert into public.event_questions (event_id, id, position, question_snapshot)
			select
				target_event,
				normal_question,
				coalesce(max(eq.position), 0) + 1,
				coalesce(event_q, jsonb_build_object('text', match_text))
			from
				public.event_questions eq
			where
				eq.event_id = target_event
			on conflict (event_id,
				id)
				do nothing;
		end if;
		select
			mq.question_number
		into
			number
		from
			public.matchup_questions mq
		where
			mq.matchup_id = live.id
			and mq.event_question_id = normal_question;
		if number is null then
			select
				coalesce(max(mq.question_number), 0) + 1
			into
				number
			from
				public.matchup_questions mq
			where
				mq.matchup_id = live.id;
			insert into public.matchup_questions (event_id, matchup_id, event_question_id, question_number, is_backup)
				values (target_event, live.id, normal_question, number, coalesce((linked_round -> 'backupQuestionIds') ? coalesce(script_id, occurrence_id), false));
		end if;
		insert into public.matchup_decisions (matchup_id, question_number, awarded_side, overruled, ruling_source)
			values (live.id, number, side, mark_overruled, sources -> occurrence_id)
		on conflict (matchup_id, question_number)
			do update set
				awarded_side = excluded.awarded_side,
				overruled = excluded.overruled,
				ruling_source = excluded.ruling_source
			returning
				recorded_at
			into
				decision_time;
		select
			(n - 1)::integer
		into
			confirmed_index
		from
			jsonb_array_elements(analysis.confirmed_result -> 'questions')
	with ordinality item (q, n)
	where
		private.analysis_question_id (target_match, analysis.confirmed_result -> 'questions', (n - 1)::int) = occurrence_id;
		if confirmed_index is not null then
			update
				public.match_analyses
			set
				confirmed_result = jsonb_set(confirmed_result, array['questions', confirmed_index::text, 'award'], to_jsonb (point_to))
			where
				matchup_id = live.id;
		end if;
	end if;
	saved := saved || jsonb_build_object('questionIds', ids, 'questionId', ids[1], 'awards', awards, 'awardQuestionIds', award_ids, 'overruledQuestionIds', markers, 'rulingSources', sources);
	if event_q is null and transcript_q is not null then
		snapshot := jsonb_set(snapshot, '{questions}', coalesce(snapshot -> 'questions', '[]') || jsonb_build_array(jsonb_build_object('id', occurrence_id, 'text', match_text)));
	end if;
	snapshot := jsonb_set(snapshot, array['matches', match_index::text], saved);
	history := coalesce(snapshot -> 'decisionHistory', '[]');
	if award_index is null and not exists (
		select
		from
			jsonb_array_elements(history) d
		where
			d ->> 'matchId' = target_match and (d ->> 'questionNumber')::integer = position) then
		history := history || jsonb_build_array(jsonb_build_object('matchId', target_match, 'questionNumber', position, 'recordedAt', decision_time));
	end if;
	update
		public.competition_results
	set
		event_snapshot = jsonb_set(snapshot, '{decisionHistory}', history),
		saved_at = now()
	where
		event_id = target_event;
end;
$$;

revoke all on function public.save_historical_ruling (uuid, text, jsonb, text, integer, jsonb, text, boolean) from public, anon;

grant execute on function public.save_historical_ruling (uuid, text, jsonb, text, integer, jsonb, text, boolean) to authenticated;

create or replace function public.question_usage (target_question uuid)
	returns jsonb
	language sql
	stable strict
	security invoker
	set search_path = ''
	as $$
	with latest_scripts as (
		select
			p.id,
			p.name,
			p.created_at,
			pq.is_backup
		from
			public.plan_questions pq
			join public.plans p on p.id = pq.plan_id
		where
			pq.question_id = target_question
		order by
			p.created_at desc fetch first 1 row with ties
),
		asked_matches as (
			select
				mq.event_id,
				mq.matchup_id::text as match_id
			from
				public.event_questions eq
				join public.matchup_questions mq on (mq.event_id,
					mq.event_question_id) = (eq.event_id,
					eq.id)
			where
				eq.source_question_id = target_question
				and (mq.recording_start_seconds is not null
					or exists (
						select
						from
							public.matchup_decisions d
						where (d.matchup_id,
							d.question_number) = (mq.matchup_id,
							mq.question_number))
					or exists (
						select
						from
							public.answer_attempts a
						where (a.matchup_id,
							a.question_number) = (mq.matchup_id,
							mq.question_number)))
			union
			-- Published history may be the only surviving record of a played match.
			select
				r.event_id,
				m ->> 'id'
			from
				public.competition_results r
			cross join lateral jsonb_array_elements(r.event_snapshot -> 'questions') q
			cross join lateral jsonb_array_elements(r.event_snapshot -> 'matches') m
			cross join lateral jsonb_array_elements_text(coalesce(m -> 'questionIds', jsonb_build_array(m -> 'questionId')))
			with ordinality item (id, position)
			where
				coalesce(q ->> 'sourceId', q ->> 'id') = target_question::text
				and item.id = q ->> 'id'
				and (coalesce((m -> 'awardQuestionIds') ? item.id, item.position <= jsonb_array_length(m -> 'awards'))
					or m #>> array['review',
					'questions',
					(item.position - 1)::text,
				'start'] is not null
				or jsonb_array_length(m #> array['review', 'questions', (item.position - 1)::text, 'attempts']) > 0))
	select
		jsonb_build_object('scripts', coalesce((
				select
					jsonb_agg(jsonb_build_object('id', id, 'name', name, 'createdAt', created_at, 'isBackup', is_backup)
					order by name, id)
			from latest_scripts), '[]'::jsonb), 'timesAsked', count(*), 'lastAskedAt', max(e.date))
from
	asked_matches am
	join public.events e on e.id = am.event_id;
$$;

-- A newly confirmed transcript replaces the official question list. Discard the
-- previous occurrence mapping and labels together with the superseded decisions.
alter function public.confirm_match_analysis (uuid, uuid, text, text[]) set schema private;

revoke all on function private.confirm_match_analysis (uuid, uuid, text, text[]) from public, anon, authenticated;

create function public.confirm_match_analysis (target_match uuid, expected_revision uuid, previous_results text, awards text[])
	returns void
	language plpgsql
	security definer
	set search_path = ''
	as $$
declare
	target_event uuid;
	old_revision text;
	snapshot jsonb;
	i integer;
begin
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
	for update;
	select
		confirmed_result ->> 'revision'
	into
		old_revision
	from
		public.match_analyses
	where
		matchup_id = target_match;
	perform
		private.confirm_match_analysis (target_match, expected_revision, previous_results, awards);
	if old_revision is distinct from expected_revision::text then
		select
			(n - 1)::int
		into
			i
		from
			jsonb_array_elements(snapshot -> 'matches')
	with ordinality item (m, n)
	where
		m ->> 'id' = target_match::text
			and m ?| array['awardQuestionIds', 'overruledQuestionIds', 'rulingSources'];
		if found then
			update
				public.competition_results
			set
				event_snapshot = jsonb_set(event_snapshot, array['matches', i::text], (event_snapshot #> array['matches', i::text]) - array['awardQuestionIds', 'overruledQuestionIds', 'rulingSources'])
			where
				event_id = target_event;
		end if;
	end if;
end;
$$;

revoke all on function public.confirm_match_analysis (uuid, uuid, text, text[]) from public, anon;

grant execute on function public.confirm_match_analysis (uuid, uuid, text, text[]) to authenticated;
