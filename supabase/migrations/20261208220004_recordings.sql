create function public.append_event_video (target_event uuid, video_id uuid)
	returns integer
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	part integer;
begin
	perform
		pg_advisory_xact_lock(hashtextextended(target_event::text, 0));
	select
		part_number
	into
		part
	from
		public.event_videos
	where
		id = video_id
		and event_id = target_event
		and created_by = auth.uid ();
	if found then
		return part;
	end if;
	insert into public.event_videos (id, event_id, part_number)
	select
		video_id,
		target_event,
		coalesce(max(part_number), 0) + 1
	from
		public.event_videos
	where
		event_id = target_event
	returning
		part_number
	into
		part;
	return part;
end;
$$;

revoke all on function public.append_event_video (uuid, uuid) from public, anon;

grant execute on function public.append_event_video (uuid, uuid) to authenticated;

-- Serialize replacements, including empty (silent) transcripts. Both representations
-- become visible together, and a malformed cue rolls the entire replacement back.
create function public.save_event_video_transcript (video_id uuid, vtt_document text, cues jsonb)
	returns void
	language plpgsql
	security definer
	set search_path = ''
	as $$
begin
	perform
		1
	from
		public.event_videos
	where
		id = video_id
		and created_by = auth.uid ()
	for update;
	if not found then
		raise exception 'Recording is unavailable to this uploader'
			using errcode = '42501';
	end if;
	if jsonb_typeof(cues) is distinct from 'array' then
		raise exception 'Expected an array of cues';
	end if;
	insert into public.event_video_transcripts (event_video_id, vtt)
		values (video_id, vtt_document)
	on conflict (event_video_id)
		do update set
			vtt = excluded.vtt,
			revision = gen_random_uuid ();
	delete from public.event_video_transcript_lines
	where event_video_id = video_id;
	insert into public.event_video_transcript_lines (event_video_id, cue_number, start_ms, end_ms, text_content)
	select
		video_id,
		ordinality,
		(cue ->> 'start_ms')::integer,
		(cue ->> 'end_ms')::integer,
		cue ->> 'text'
	from
		jsonb_array_elements(cues)
	with ordinality as lines (cue, ordinality);
end;
$$;

revoke all on function public.save_event_video_transcript (uuid, text, jsonb) from public, anon;

grant execute on function public.save_event_video_transcript (uuid, text, jsonb) to authenticated;

-- A scalar JSON result reads every cue in one snapshot, including transcripts
-- with more cues than the Data API's response row limit.
create function public.event_video_round_source (video_id uuid)
	returns jsonb
	language sql
	stable
	security invoker
	set search_path = ''
	as $$
	select
		jsonb_build_object('revision', t.revision, 'cues', coalesce((
				select
					jsonb_agg(jsonb_build_object('cue', l.cue_number, 'start_ms', l.start_ms, 'end_ms', l.end_ms, 'text', l.text_content)
				order by l.cue_number)
				from public.event_video_transcript_lines l
				where
					l.event_video_id = t.event_video_id), '[]'::jsonb))
	from
		public.event_video_transcripts t
	where
		t.event_video_id = video_id;
$$;

revoke all on function public.event_video_round_source (uuid) from public, anon;

grant execute on function public.event_video_round_source (uuid) to authenticated;

create function private.validate_recording_rounds (video_id uuid, source_revision uuid, rounds jsonb)
	returns void
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	current_revision uuid;
	entry jsonb;
	matchup jsonb;
	match_start integer;
	match_end integer;
	previous_match_start integer;
	start_ms_value integer;
	end_ms_value integer;
	previous_end integer := 0;
begin
	select
		t.revision
	into
		current_revision
	from
		public.event_video_transcripts t
	where
		t.event_video_id = video_id
	for update;
	if current_revision is null or current_revision is distinct from source_revision then
		raise exception 'The transcript changed. Parse it again before approving.';
	end if;
	if jsonb_typeof(rounds) is distinct from 'array' or jsonb_array_length(rounds) = 0 then
		raise exception 'There are no rounds to approve.';
	end if;
	for entry in
	select
		value
	from
		jsonb_array_elements(rounds)
		loop
			if jsonb_typeof(entry -> 'name') is distinct from 'string' or btrim(entry ->> 'name') = '' or jsonb_typeof(entry -> 'start_ms') is distinct from 'number' or jsonb_typeof(entry -> 'end_ms') is distinct from 'number' or (entry - 'name' - 'start_ms' - 'end_ms' - 'matchups') <> '{}'::jsonb then
				raise exception 'Each round needs a name, start and end.';
			end if;
			start_ms_value := (entry ->> 'start_ms')::integer;
			end_ms_value := (entry ->> 'end_ms')::integer;
			if start_ms_value < previous_end or end_ms_value <= start_ms_value or not exists (
				select
					1
				from
					public.event_video_transcript_lines
				where
					event_video_id = video_id and start_ms = start_ms_value) or not exists (
			select
				1
			from
				public.event_video_transcript_lines
			where
				event_video_id = video_id and end_ms = end_ms_value) then
				raise exception 'Round bounds must follow the transcript in order.';
			end if;
			if entry ? 'matchups' and jsonb_typeof(entry -> 'matchups') <> 'array' then
				raise exception 'Expected an array of matchups.';
			end if;
			previous_match_start := start_ms_value;
			for matchup in
			select
				value
			from
				jsonb_array_elements(entry -> 'matchups')
				loop
					if jsonb_typeof(matchup -> 'team1') is distinct from 'string' or btrim(matchup ->> 'team1') = '' or jsonb_typeof(matchup -> 'team2') is distinct from 'string' or btrim(matchup ->> 'team2') = '' or jsonb_typeof(matchup -> 'start_ms') is distinct from 'number' or jsonb_typeof(matchup -> 'end_ms') is distinct from 'number' or (matchup - 'team1' - 'team2' - 'start_ms' - 'end_ms') <> '{}'::jsonb then
						raise exception 'Each matchup needs two team names or Unsure, a start, and an end.';
					end if;
					match_start := (matchup ->> 'start_ms')::integer;
					match_end := (matchup ->> 'end_ms')::integer;
					if match_start < previous_match_start or match_end > end_ms_value or match_end <= match_start or not exists (
						select
							1
						from
							public.event_video_transcript_lines
						where
							event_video_id = video_id and start_ms = match_start) or not exists (
					select
						1
					from
						public.event_video_transcript_lines
					where
						event_video_id = video_id and end_ms = match_end) then
						raise exception 'Matchup bounds must follow the transcript within their round.';
					end if;
					previous_match_start := match_start;
				end loop;
			previous_end := end_ms_value;
		end loop;
end;
$$;

revoke all on function private.validate_recording_rounds (uuid, uuid, jsonb) from public, anon, authenticated;

create sequence private.unidentified_team_number;

create function private.recording_team (team_name text)
	returns uuid
	language plpgsql
	set search_path = ''
	as $$
declare
	team uuid;
begin
	if lower(btrim(team_name)) = 'unsure' then
		loop
			insert into public.teams (name)
				values ('Unsure #' || nextval('private.unidentified_team_number'))
			on conflict
				do nothing
			returning
				id
			into
				team;
			exit
			when team is not null;
		end loop;
	else
		insert into public.teams (name)
			values (btrim(team_name))
		on conflict
			do nothing;
		select
			id
		into
			strict team
		from
			public.teams
		where
			lower(btrim(name)) = lower(btrim(team_name));
	end if;
	return team;
end;
$$;

revoke all on function private.recording_team (text) from public, anon, authenticated;

create function public.create_event_video_rounds (video_id uuid, source_revision uuid, rounds jsonb)
	returns void
	language plpgsql
	security definer
	set search_path = ''
	as $$
declare
	target uuid;
	snapshot jsonb;
	created jsonb;
	source_round jsonb;
	source_match jsonb;
	label text;
	number integer;
	round_count integer;
	round_names jsonb;
	first_team uuid;
	second_team uuid;
	mid uuid;
	seen_matches uuid[] := '{}';
	match_links jsonb;
	new_rounds jsonb := '[]';
	published_matches jsonb;
	participant_names text[] := '{}';
begin
	select
		event_id
	into
		strict target
	from
		public.event_videos
	where
		id = video_id;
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
	for update;
	select
		created_rounds
	into
		created
	from
		public.event_videos
	where
		id = video_id
	for update;
	if created is not null then
		if created -> 'proposal' = rounds then
			return;
		end if;
		raise exception 'Rounds have already been created from this recording. Refresh the event.';
	end if;
	perform
		private.validate_recording_rounds (video_id, source_revision, rounds);
	round_names := coalesce(snapshot -> 'roundNames', '{}');
	published_matches := coalesce(snapshot -> 'matches', '[]');
	select
		greatest (coalesce(max(round_number), 0), coalesce((snapshot ->> 'roundCount')::integer, 0))
	into
		round_count
	from
		public.event_rounds
	where
		event_id = target;
	for source_round in
	select
		value
	from
		jsonb_array_elements(rounds)
		loop
			label := btrim(source_round ->> 'name');
			number := substring(lower(label)
				from '^round[[:space:]]+#?([0-9]+)$')::integer;
			if number is null then
				select
					r.round_number
				into
					number
				from
					public.event_rounds r
				where
					r.event_id = target
					and lower(btrim(r.name)) = lower(label)
				order by
					r.round_number
				limit 1;
				number := coalesce(number, round_count + 1);
			end if;
			if number not between 1 and 100 then
				raise exception 'Event round numbers must be between 1 and 100.';
			end if;
			insert into public.event_rounds (event_id, round_number, name)
				values (target, number, label)
			on conflict (event_id, round_number)
				do update set
					name = coalesce(public.event_rounds.name, excluded.name)
				returning
					name
				into
					label;
			round_count := greatest (round_count, number);
			round_names := round_names || jsonb_build_object(number::text, label);
			match_links := '[]';
			for source_match in
			select
				value
			from
				jsonb_array_elements(source_round -> 'matchups')
				loop
					first_team := private.recording_team (source_match ->> 'team1');
					second_team := private.recording_team (source_match ->> 'team2');
					if first_team = second_team then
						raise exception 'A matchup needs two distinct teams.';
					end if;
					insert into public.event_teams (event_id, team_id)
					values
						(target, first_team),
						(target, second_team)
					on conflict
						do nothing;
					-- A second camera or recording part can cover an existing pairing. Allow
					-- a rematch when the first pairing was already used within this recording.
					select
						m.id
					into
						mid
					from
						public.matchups m
					where
						m.event_id = target
						and m.round_number = number
						and ((m.first_team_id = first_team
								and m.second_team_id = second_team)
							or (m.first_team_id = second_team
								and m.second_team_id = first_team))
						and not (m.id = any (seen_matches))
					order by
						m.start_time,
						m.id
					limit 1;
					if mid is null then
						insert into public.matchups (event_id, round_number, first_team_id, second_team_id, status, source_video_id)
							values (target, number, first_team, second_team, 'Finished', video_id)
						returning
							id
						into
							mid;
					end if;
					seen_matches := array_append(seen_matches, mid);
					match_links := match_links || jsonb_build_object('matchup_id', mid, 'start_ms', source_match -> 'start_ms', 'end_ms', source_match -> 'end_ms');
					if not published_matches @> jsonb_build_array(jsonb_build_object('id', mid)) then
						select
							published_matches || h.match
						into
							strict published_matches
						from
							public.hosted_matches h
						where
							h.id = mid;
					end if;
					participant_names := participant_names || array (
						select
							name
						from
							public.teams
						where
							id in (first_team, second_team));
				end loop;
			new_rounds := new_rounds || jsonb_build_object('round_number', number, 'start_ms', source_round -> 'start_ms', 'end_ms', source_round -> 'end_ms', 'matchups', match_links);
		end loop;
	update
		public.competition_results
	set
		event_snapshot = snapshot || jsonb_build_object('roundCount', round_count, 'roundNames', round_names, 'matches', published_matches, 'teams', array ( select distinct
					name
				from unnest(participant_names || array (
						select
							jsonb_array_elements_text(snapshot -> 'teams'))) as roster (name)
		order by name))
	where
		event_id = target;
	update
		public.event_videos
	set
		created_rounds = jsonb_build_object('proposal', rounds, 'records', new_rounds)
	where
		id = video_id;
end;
$$;

revoke all on function public.create_event_video_rounds (uuid, uuid, jsonb) from public, anon;

grant execute on function public.create_event_video_rounds (uuid, uuid, jsonb) to authenticated;

-- A match can appear in several recording parts, each with its own timeline.
create function public.matchup_transcription (target_event uuid, target_match uuid)
	returns jsonb
	language sql
	stable
	security invoker
	set search_path = ''
	as $$
	with segments as (
		select
			video.id,
			video.part_number,
			video.cloudflare_stream_id is not null as playable,
			greatest ((round_info ->> 'start_ms')::integer, (match_info ->> 'start_ms')::integer) as start_ms,
			least ((round_info ->> 'end_ms')::integer, (match_info ->> 'end_ms')::integer) as end_ms
		from
			public.event_videos video
		cross join lateral jsonb_array_elements(video.created_rounds -> 'records') round_info
		cross join lateral jsonb_array_elements(round_info -> 'matchups') match_info
	where
		video.event_id = target_event
		and match_info ->> 'matchup_id' = target_match::text
)
select
	coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'part', s.part_number, 'playable', s.playable, 'startMs', s.start_ms, 'endMs', s.end_ms, 'lines', (
					select
						coalesce(jsonb_agg(jsonb_build_object('number', l.cue_number, 'startMs', l.start_ms, 'text', l.text_content)
						order by l.cue_number), '[]')
					from public.event_video_transcript_lines l
					where
						l.event_video_id = s.id
						and l.start_ms < s.end_ms
						and l.end_ms > s.start_ms))
			order by s.part_number, s.start_ms), '[]')
from
	segments s;
$$;

revoke all on function public.matchup_transcription (uuid, uuid) from public, anon;

grant execute on function public.matchup_transcription (uuid, uuid) to authenticated;

create function private.delete_event_recording (actor uuid, target_event uuid, video_id uuid)
	returns text[]
	language plpgsql
	set search_path = ''
	as $$
declare
	current_uid text;
	stream_ids text[];
begin
	-- Seasons are managed jointly by authenticated workspace users. Require the
	-- season deletion privilege and an active Auth account verified by the Edge function.
	perform
		1
	from
		auth.users u
	where
		u.id = actor
		and u.role = 'authenticated'
		and not u.is_anonymous
		and u.deleted_at is null
		and (u.banned_until is null
			or u.banned_until <= now())
		and has_table_privilege(u.role, 'public.competitions', 'DELETE')
		for share;
	if not found then
		raise exception 'A season manager is required to delete a recording.'
			using errcode = '42501';
	end if;
	select
		v.cloudflare_stream_id
	into
		current_uid
	from
		public.competition_results r
		join public.event_videos v on v.event_id = r.event_id
	where
		r.event_id = target_event
		and v.id = video_id for share of r
	for update
		of v;
	if not found then
		return '{}';
	end if;
	-- The Edge function holds this transaction open through provider cleanup.
	-- A failed provider request rolls back these deletes, keeping every ID for a retry.
	with reservations as (
		delete from private.event_video_uploads
		where event_video_id = video_id
		returning
			cloudflare_stream_id
)
	select
		array (
			select
				cloudflare_stream_id
			from
				reservations
			union
			select
				current_uid
			where
				current_uid is not null)
	into
		stream_ids;
	delete from public.event_videos
	where id = video_id
		and event_id = target_event;
	return stream_ids;
end;
$$;

revoke all on function private.delete_event_recording (uuid, uuid, uuid) from public, anon, authenticated;

-- The Edge Function keeps this row lock through the provider check and UID swap.
create function private.lock_video_replacement (actor uuid, target_event uuid, video_id uuid, request_id uuid, previous_uid text)
	returns text
	language plpgsql
	set search_path = ''
	as $$
declare
	active_uid text;
	reservation private.event_video_uploads%rowtype;
begin
	-- Use the workspace's existing recording-management permissions.
	perform
		1
	from
		auth.users u
	where
		u.id = actor
		and u.role = 'authenticated'
		and not u.is_anonymous
		and u.deleted_at is null
		and (u.banned_until is null
			or u.banned_until <= now())
		and has_table_privilege(u.role, 'public.competitions', 'DELETE')
		for share;
	if not found then
		raise exception 'A recording manager is required.'
			using errcode = '42501';
	end if;
	select
		v.cloudflare_stream_id
	into
		active_uid
	from
		public.event_videos v
	where
		v.event_id = target_event
		and v.id = video_id
	for update;
	if not found then
		raise exception 'Recording not found.'
			using errcode = 'P0002';
	end if;
	select
		*
	into
		reservation
	from
		private.event_video_uploads
	where
		replacement_id = request_id;
	if found then
		if reservation.event_video_id <> video_id or reservation.replacement_by is distinct from actor or reservation.replaces_stream_id is distinct from previous_uid then
			raise exception 'Invalid replacement reservation.'
				using errcode = '42501';
		end if;
		if active_uid = reservation.cloudflare_stream_id then
			return 'linked';
		end if;
	end if;
	if active_uid is distinct from previous_uid then
		raise exception 'The linked recording changed.'
			using errcode = '40001';
	end if;
	return 'pending';
end;
$$;

revoke all on function private.lock_video_replacement (uuid, uuid, uuid, uuid, text) from public, anon, authenticated;

-- A match can have an external recording in its published review, its live record,
-- or both. One URL on both copies is one link for the organizer to remove.
create function public.list_match_recording_links (target_event uuid)
	returns jsonb
	language sql
	stable
	security invoker
	set search_path = ''
	as $$
	with recordings as (
		select
			m ->> 'id' match_id,
			m #>> '{review,recording,src}' src,
			m #>> '{review,recording,kind}' kind,
			m -> 'teams' teams,
			coalesce(m -> 'round', '1'::jsonb) round_number,
			1 priority
		from
			public.competition_results r
		cross join lateral jsonb_array_elements(r.event_snapshot -> 'matches') m
	where
		r.event_id = target_event
		and nullif (m #>> '{review,recording,src}', '') is not null
	union all
	select
		m.id::text,
		rec.src,
		rec.kind,
		jsonb_build_array(a.name, b.name),
		to_jsonb (m.round_number),
		2
	from
		public.matchups m
		join public.matchup_recordings rec on rec.matchup_id = m.id
		join public.teams a on a.id = m.first_team_id
		join public.teams b on b.id = m.second_team_id
	where
		m.event_id = target_event
),
links as (
	select distinct on (match_id,
		src)
		*
	from
		recordings
	order by
		match_id,
		src,
		priority
)
select
	coalesce(jsonb_agg(jsonb_build_object('matchId', match_id, 'src', src, 'kind', kind, 'teams', teams, 'round', round_number)
		order by round_number, match_id, src), '[]'::jsonb)
from
	links;
$$;

create function public.remove_match_recording_link (target_event uuid, target_match text, expected_src text)
	returns void
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	snapshot jsonb;
	updated_matches jsonb;
begin
	if nullif (expected_src, '') is null or nullif(target_match, '') is null then
		raise exception 'Choose a match recording link to remove.';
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
	-- Match the confirmed URL too, so a retry cannot detach a replacement recording.
	delete from public.matchup_recordings rec using public.matchups m
	where rec.matchup_id = m.id
		and m.event_id = target_event
		and m.id::text = target_match
		and rec.src = expected_src;
	if exists (
		select
		from
			jsonb_array_elements(snapshot -> 'matches') m
		where
			m ->> 'id' = target_match
			and m #>> '{review,recording,src}' = expected_src) then
	select
		jsonb_agg(
			case when m ->> 'id' = target_match
				and m #>> '{review,recording,src}' = expected_src then
				jsonb_set(m, '{review,recording}', 'null'::jsonb)
			else
				m
			end order by idx)
	into
		updated_matches
	from
		jsonb_array_elements(snapshot -> 'matches')
	with ordinality matches (m, idx);
	update
		public.competition_results
	set
		event_snapshot = jsonb_set(snapshot, '{matches}', updated_matches)
	where
		event_id = target_event;
end if;
end;
$$;

create function public.guard_season_media ()
	returns trigger
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	linked_events jsonb;
begin
	-- Also serialize with changes to published snapshots and newly inserted live recordings.
	perform
		1
	from
		public.events e
		join public.competition_results r on r.event_id = e.id
	where
		r.competition_id = old.id
	order by
		e.id
	for update
		of e;
	perform
		1
	from
		public.competition_results
	where
		competition_id = old.id
	order by
		event_id
	for update;
	perform
		1
	from
		public.matchups m
		join public.competition_results r on r.event_id = m.event_id
	where
		r.competition_id = old.id
	order by
		m.id
	for update
		of m;
	select
		jsonb_agg(jsonb_build_object('id', r.event_id, 'name', coalesce(r.event_snapshot ->> 'name', e.name))
		order by e.name, r.event_id)
	into
		linked_events
	from
		public.competition_results r
		join public.events e on e.id = r.event_id
	where
		r.competition_id = old.id
		and (exists (
				select
				from
					public.event_videos v
				where
					v.event_id = r.event_id)
				or jsonb_array_length(public.list_match_recording_links (r.event_id)) > 0);
	if linked_events is not null then
		raise exception
			using errcode = '23503', message = 'Season contains linked media.', detail = linked_events::text;
	end if;
	return old;
end;
$$;

create trigger guard_media_before_season_delete
	before delete on public.competitions for each row
	execute function public.guard_season_media ();

revoke all on function public.list_match_recording_links (uuid), public.remove_match_recording_link (uuid, text, text), public.guard_season_media () from public, anon;

grant execute on function public.list_match_recording_links (uuid), public.remove_match_recording_link (uuid, text, text), public.guard_season_media () to authenticated;
