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
				and (item.position <= jsonb_array_length(m -> 'awards')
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
