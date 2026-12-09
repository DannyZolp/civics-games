-- Advancement uses total question points throughout the event, including playoff rounds.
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
	with source as (
		select
			event_id,
			round_number,
			generated_seeds,
			bye_team_id,
			advance_percent
		from
			public.event_rounds
		where
			event_id = target
			and round_number = source_round
),
sides as (
	select
		m.id as match_id,
		side.team_id,
		side.side_no
	from
		public.matchups m
		join source r using (event_id, round_number)
		cross join lateral (
			values (m.first_team_id, 0),
				(m.second_team_id, 1)) side (team_id, side_no)
	union all
	select
		null,
		bye_team_id,
		null
	from
		source
	where
		bye_team_id is not null
),
totals as (
	select
		s.team_id,
		count(d.id) as points
	from
		sides s
		left join public.matchup_decisions d on d.matchup_id = s.match_id
			and d.awarded_side = s.side_no
	group by
		s.team_id
),
ranked as (
	select
		t.team_id,
		t.points,
		row_number() over (order by t.points desc,
			array_position(r.generated_seeds, t.team_id),
			n.name,
			t.team_id) as place,
		ceil(count(*) over () * r.advance_percent / 100) as cutoff
	from
		totals t
		join public.teams n on n.id = t.team_id
		cross join source r
)
select
	ranked.team_id,
	ranked.place,
	ranked.points
from
	ranked
where
	ranked.place <= ranked.cutoff
	and not exists (
		select
		from
			public.matchups m
		where
			m.event_id = target
			and m.round_number = source_round
			and m.status <> 'Finished');
$$;
