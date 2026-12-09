alter table public.competitions
	add column directory_position integer;

alter table public.events
	add column season_id uuid references public.competitions on delete set null,
	add column directory_position integer;

create index events_season_idx on public.events (season_id);

update
	public.events e
set
	season_id = r.competition_id
from
	public.competition_results r
where
	r.event_id = e.id;

-- Past Seasons can also create an event. Give it an initial folder without
-- coupling later organizational moves to the published snapshot.
create function private.file_published_event ()
	returns trigger
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
begin
	update
		events
	set
		season_id = new.competition_id,
		directory_position = null
	where
		id = new.event_id
		and season_id is null;
	return new;
end;
$$;

create trigger file_published_event
	after insert on public.competition_results for each row
	execute function private.file_published_event ();

create view public.event_directory with ( security_invoker = true
) as
select
	h.id,
	h.event,
	e.season_id,
	e.directory_position,
	r.event_id is not null as published
from
	public.hosted_events h
	join public.events e on e.id = h.id
	left join public.competition_results r on r.event_id = h.id;

revoke all on public.event_directory from public, anon, authenticated;

grant select on public.event_directory to authenticated;

alter publication supabase_realtime
	add table public.competitions;

-- Place the item before a sibling, or at the end when before_id is null.
create function public.move_event_directory_item (item_kind text, target uuid, previous_season uuid, destination uuid, before_id uuid)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	siblings uuid[];
	slot integer;
begin
	-- Serialize reorders so two moves cannot assign conflicting positions.
	perform
		pg_advisory_xact_lock(hashtext('public.move_event_directory_item'));
	if item_kind = 'season' then
		if destination is not null or previous_season is not null then
			raise exception 'Seasons must stay at the top level.';
		end if;
		perform
			1
		from
			competitions
		where
			id = target
		for update;
		if not found then
			raise exception 'This season no longer exists.';
		end if;
		select
			array_agg(id order by directory_position, name, id)
		into
			siblings
		from
			competitions
		where
			id <> target;
	elsif item_kind = 'event' then
		update
			events
		set
			season_id = destination
		where
			id = target
			and season_id is not distinct from previous_season;
		if not found then
			raise exception 'This event moved. Try again from its current folder.';
		end if;
		select
			array_agg(id order by directory_position, date desc, id)
		into
			siblings
		from
			events
		where
			season_id is not distinct from destination
			and id <> target;
	else
		raise exception 'Unknown directory item.';
	end if;
	siblings := coalesce(siblings, '{}'::uuid[]);
	if before_id is null then
		slot := cardinality(siblings) + 1;
	else
		slot := array_position(siblings, before_id);
		if slot is null then
			raise exception 'The destination changed. Choose a new position.';
		end if;
	end if;
	siblings := siblings[1:slot - 1] || array[target] || siblings[slot:cardinality(siblings)];
	if item_kind = 'season' then
		update
			competitions c
		set
			directory_position = s.position
		from
			unnest(siblings)
	with ordinality s (id, position)
where
	c.id = s.id
	and c.directory_position is distinct from s.position;
	else
		update
			events e
		set
			directory_position = s.position
		from
			unnest(siblings)
	with ordinality s (id, position)
where
	e.id = s.id
	and e.directory_position is distinct from s.position;
	end if;
end;
$$;

revoke all on function public.move_event_directory_item (text, uuid, uuid, uuid, uuid) from public, anon;

grant execute on function public.move_event_directory_item (text, uuid, uuid, uuid, uuid) to authenticated;
