create type public.question_level as enum (
	'low',
	'medium',
	'hard'
);

create table public.categories (
	id uuid primary key default gen_random_uuid (),
	parent_id uuid references public.categories on delete set null,
	name text not null check (btrim(name) <> '')
);

create unique index categories_name_key on public.categories (lower(btrim(name)));

create table public.questions (
	id uuid primary key default gen_random_uuid (),
	text text not null check (btrim(text) <> ''),
	-- Ordered {id, text} pairs. Expressions reference the IDs within this question.
	answer_parts jsonb not null check (jsonb_typeof(answer_parts) = 'array' and jsonb_array_length(answer_parts) > 0),
	answer_evaluation_expression text not null check (btrim(answer_evaluation_expression) <> ''),
	public boolean not null default false,
	category_id uuid references public.categories on delete set null,
	internal_notes text,
	internal_difficulty public.question_level not null default 'low',
	internal_developing_story_risk public.question_level not null default 'low',
	author_id uuid default auth.uid () references auth.users on delete set null,
	created_at timestamptz not null default now(),
	updated_at timestamptz not null default now(),
	search_vector tsvector generated always as (setweight(to_tsvector('pg_catalog.english', text), 'A') || setweight(to_tsvector('pg_catalog.english', jsonb_path_query_array(answer_parts, '$[*].text')), 'B')) stored
);

create index questions_category_idx on public.questions (category_id);

create index questions_author_idx on public.questions (author_id);

create index questions_search_idx on public.questions using gin (search_vector);

-- Search the current topic name directly so renames apply to all its questions.
create index categories_search_idx on public.categories using gin (to_tsvector('pg_catalog.english', name));

create index categories_parent_idx on public.categories (parent_id);

create function public.touch_question_updated_at ()
	returns trigger
	language plpgsql
	set search_path = ''
	as $$
begin
	new.updated_at := statement_timestamp();
	return new;
end;
$$;

create trigger questions_updated_at
	before update on public.questions for each row
	execute function public.touch_question_updated_at ();

create table public.planner_folders (
	id uuid primary key default gen_random_uuid (),
	parent_id uuid references public.planner_folders,
	name text not null check (btrim(name) <> ''),
	check (id <> parent_id)
);

create unique index planner_folders_sibling_name_key on public.planner_folders (parent_id, lower(btrim(name))) nulls not distinct;

create table public.plans (
	id uuid primary key default gen_random_uuid (),
	created_at timestamptz not null default statement_timestamp(),
	import_digest text,
	folder_id uuid references public.planner_folders,
	name text not null check (btrim(name) <> '')
);

create index plans_folder_idx on public.plans (folder_id);

create table public.plan_questions (
	plan_id uuid not null references public.plans on delete cascade,
	question_id uuid not null references public.questions on delete cascade,
	position integer not null check (position >= 1),
	is_backup boolean not null default false,
	primary key (plan_id, question_id),
	unique (plan_id, position) deferrable initially immediate
);

create index plan_questions_question_idx on public.plan_questions (question_id);

create table public.events (
	id uuid primary key default gen_random_uuid (),
	name text not null check (btrim(name) <> ''),
	date date not null,
	venue text
);

-- Create one row per configured round, including rounds with no matchups yet.
create table public.event_rounds (
	event_id uuid not null references public.events on delete cascade,
	round_number integer not null check (round_number between 1 and 100),
	name text,
	plan_id uuid references public.plans on delete set null,
	plan_question_ids uuid[] not null default '{}',
	backup_question_ids uuid[] not null default '{}',
	primary key (event_id, round_number)
);

create index event_rounds_plan_idx on public.event_rounds (plan_id)
where
	plan_id is not null;

create table public.schools (
	id uuid primary key default gen_random_uuid (),
	name text not null check (btrim(name) <> ''),
	next_team_number bigint not null default 1 check (next_team_number > 0)
);

create unique index schools_name_key on public.schools (lower(btrim(name)));

create table public.teams (
	school_id uuid references public.schools,
	id uuid primary key default gen_random_uuid (),
	name text not null check (btrim(name) <> '')
);

create unique index teams_name_key on public.teams (lower(btrim(name)));

create index teams_school_idx on public.teams (school_id)
where
	school_id is not null;

create table public.event_teams (
	event_id uuid not null references public.events on delete cascade,
	team_id uuid not null references public.teams,
	checked_in boolean not null default false,
	primary key (event_id, team_id)
);

create index event_teams_team_idx on public.event_teams (team_id);

create table public.event_rooms (
	event_id uuid not null references public.events on delete cascade,
	id uuid not null default gen_random_uuid (),
	name text not null check (btrim(name) <> ''),
	primary key (event_id, id)
);

create unique index event_rooms_name_key on public.event_rooms (event_id, lower(btrim(name)));

create table public.event_questions (
	event_id uuid not null references public.events on delete cascade,
	id uuid not null default gen_random_uuid (),
	source_question_id uuid references public.questions on delete set null,
	position integer not null check (position >= 1),
	-- Full Question as imported, including answer parts, expression, and metadata.
	question_snapshot jsonb not null check (jsonb_typeof(question_snapshot) = 'object' and question_snapshot ? 'text' and jsonb_typeof(question_snapshot -> 'text') = 'string'),
	primary key (event_id, id),
	unique (event_id, source_question_id),
	unique (event_id, position) deferrable initially immediate
);

create index event_questions_source_idx on public.event_questions (source_question_id);

create table public.competitions (
	id uuid primary key default gen_random_uuid (),
	name text not null check (btrim(name) <> '')
);

create unique index competitions_name_key on public.competitions (lower(btrim(name)));

-- Save/update results explicitly. Live edits do not alter the published event.
create table public.competition_results (
	event_id uuid primary key references public.events,
	competition_id uuid not null references public.competitions on delete cascade,
	event_snapshot jsonb not null check (jsonb_typeof(event_snapshot) = 'object'),
	saved_at timestamptz not null default now()
);

create index competition_results_competition_idx on public.competition_results (competition_id);

create table public.event_videos (
	id uuid primary key default gen_random_uuid (),
	event_id uuid not null references public.competition_results (event_id) on delete restrict,
	part_number integer not null default 1 check (part_number > 0),
	created_by uuid default auth.uid () references auth.users on delete set null,
	created_at timestamptz not null default now(),
	cloudflare_stream_id text unique,
	created_rounds jsonb,
	unique (event_id, id),
	unique (event_id, part_number)
);

create type public.matchup_status as enum (
	'Scheduled',
	'Live',
	'Finished'
);

create table public.matchups (
	id uuid primary key default gen_random_uuid (),
	event_id uuid not null,
	round_number integer not null,
	name text check (btrim(name) <> ''),
	source_video_id uuid,
	room_id uuid,
	-- Keep historical participants even if a host later changes the event roster.
	first_team_id uuid not null references public.teams,
	second_team_id uuid not null references public.teams,
	start_time time,
	end_time time,
	status public.matchup_status not null default 'Scheduled',
	check (first_team_id <> second_team_id),
	check (start_time < end_time),
	foreign key (event_id, round_number) references public.event_rounds on update cascade on delete cascade,
	foreign key (event_id, room_id) references public.event_rooms deferrable initially deferred,
	foreign key (event_id, source_video_id) references public.event_videos (event_id, id) on delete set null (source_video_id),
	constraint matchups_schedule_check check ((room_id is not null and start_time is not null and end_time is not null) or (status = 'Finished' and room_id is null and start_time is null and end_time is null)),
	unique (event_id, id)
);

create index matchups_schedule_idx on public.matchups (event_id, round_number, start_time, room_id);

create index matchups_room_idx on public.matchups (event_id, room_id);

create index matchups_first_team_idx on public.matchups (first_team_id);

create index matchups_second_team_idx on public.matchups (second_team_id);

create table public.matchup_questions (
	event_id uuid not null,
	matchup_id uuid not null,
	event_question_id uuid not null,
	question_number integer not null check (question_number >= 1),
	is_backup boolean not null default false,
	recording_start_seconds numeric check (recording_start_seconds >= 0),
	primary key (matchup_id, question_number),
	unique (matchup_id, event_question_id),
	foreign key (event_id, matchup_id) references public.matchups (event_id, id) on delete cascade,
	foreign key (event_id, event_question_id) references public.event_questions (event_id, id) deferrable initially deferred
);

create index matchup_questions_event_question_idx on public.matchup_questions (event_id, event_question_id);

-- No row means pending. A row with a null side is a judge's explicit no-award.
-- Order by recorded_at, id to replay standings across simultaneous matchups.
create table public.matchup_decisions (
	id bigint generated always as identity primary key,
	matchup_id uuid not null,
	question_number integer not null,
	awarded_side smallint check (awarded_side in (0, 1)),
	recorded_at timestamptz not null default clock_timestamp(),
	unique (matchup_id, question_number),
	foreign key (matchup_id, question_number) references public.matchup_questions on delete cascade
);

create table public.matchup_recordings (
	matchup_id uuid primary key references public.matchups on delete cascade,
	kind text not null check (kind in ('audio', 'video')),
	src text not null check (btrim(src) <> ''),
	captions_src text
);

create table public.answer_attempts (
	matchup_id uuid not null,
	question_number integer not null,
	attempt_number integer not null check (attempt_number >= 1),
	-- Side 0 is first_team_id, side 1 is second_team_id, as in matchup_decisions.
	team_side smallint not null check (team_side in (0, 1)),
	speaker text not null,
	text text not null,
	correct boolean not null,
	primary key (matchup_id, question_number, attempt_number),
	foreign key (matchup_id, question_number) references public.matchup_questions on delete cascade
);

create table public.season_teams (
	competition_id uuid not null references public.competitions on delete cascade,
	team_id uuid not null references public.teams on delete cascade,
	primary key (competition_id, team_id)
);

create index season_teams_team_idx on public.season_teams (team_id);

-- Published snapshots identify participants by their globally unique team names.
-- Capture their IDs at publication so later live roster changes cannot rewrite history.
create table public.published_event_teams (
	event_id uuid not null references public.competition_results on delete cascade,
	team_id uuid not null references public.teams,
	primary key (event_id, team_id)
);

create index published_event_teams_team_idx on public.published_event_teams (team_id);

-- Scope grants to these tables so Supabase-managed objects keep their own policies.
do $$
declare
	app_table text;
begin
	foreach app_table in array array['categories', 'questions', 'planner_folders', 'plans', 'plan_questions', 'events', 'event_rounds', 'teams', 'event_teams', 'event_rooms', 'event_questions', 'matchups', 'matchup_questions', 'matchup_decisions', 'matchup_recordings', 'answer_attempts', 'competitions', 'competition_results', 'schools', 'season_teams', 'published_event_teams'] loop
		execute format('alter table public.%I enable row level security', app_table);
		execute format('revoke all on public.%I from public, anon, authenticated', app_table);
		execute format('grant select, insert, update, delete on public.%I to authenticated', app_table);
		execute format('create policy authenticated_access on public.%I for all to authenticated
      using (true) with check (true)', app_table);
	end loop;
end;
$$;

revoke all on sequence public.matchup_decisions_id_seq
	from public, anon, authenticated;

create table public.planner_preferences (
	user_id uuid primary key default auth.uid () references auth.users on delete cascade,
	expanded uuid[] not null default '{}'
);

alter table public.planner_preferences enable row level security;

create policy own_preferences on public.planner_preferences to authenticated
	using (user_id = auth.uid ())
	with check (user_id = auth.uid ());

revoke all on public.planner_preferences from public, anon, authenticated;

grant select, insert, update on public.planner_preferences to authenticated;

alter table public.event_videos enable row level security;

revoke all on public.event_videos from public, anon, authenticated;

grant select, insert (id, event_id, part_number) on public.event_videos to authenticated;

create policy read_event_videos on public.event_videos
	for select to authenticated
	using (true);

create policy create_event_videos on public.event_videos
	for insert to authenticated
	with check (created_by = (
		select
			auth.uid ()));

-- Keep one-time upload URLs outside the Data API. Retain the UID of each
-- reservation, including an expired reservation that never received a file.
create schema if not exists private;

create table private.event_video_uploads (
	cloudflare_stream_id text primary key,
	event_video_id uuid not null references public.event_videos,
	upload_url text not null,
	expires_at timestamptz not null,
	replacement_id uuid unique,
	replacement_by uuid,
	replaces_stream_id text,
	file_size_bytes bigint check (file_size_bytes > 0)
);

revoke all on private.event_video_uploads from public, anon, authenticated;

create index event_video_uploads_video_idx on private.event_video_uploads (event_video_id);

create table public.event_video_transcripts (
	event_video_id uuid primary key references public.event_videos on delete cascade,
	revision uuid not null default gen_random_uuid (),
	vtt text not null check (vtt like E'WEBVTT\n%')
);

create table public.event_video_transcript_lines (
	event_video_id uuid not null references public.event_video_transcripts on delete cascade,
	cue_number integer not null check (cue_number > 0),
	start_ms integer not null check (start_ms >= 0),
	end_ms integer not null check (end_ms > start_ms),
	text_content text not null check (btrim(text_content) <> ''),
	primary key (event_video_id, cue_number)
);

create index event_video_transcript_lines_time_idx on public.event_video_transcript_lines (event_video_id, start_ms, end_ms);

alter table public.event_video_transcripts enable row level security;

alter table public.event_video_transcript_lines enable row level security;

revoke all on public.event_video_transcripts, public.event_video_transcript_lines from public, anon, authenticated;

grant select on public.event_video_transcripts, public.event_video_transcript_lines to authenticated;

create policy read_transcripts on public.event_video_transcripts
	for select to authenticated
	using (true);

create policy read_lines on public.event_video_transcript_lines
	for select to authenticated
	using (true);

create table public.match_analyses (
	matchup_id uuid primary key references public.matchups on delete cascade,
	revision uuid not null default gen_random_uuid (),
	confirmed_result jsonb,
	source_hash text not null,
	analyzed_at timestamptz not null default now(),
	teams jsonb not null,
	questions jsonb not null check (jsonb_typeof(questions) = 'array')
);

alter table public.match_analyses enable row level security;

revoke all on public.match_analyses from public, anon, authenticated;

grant select on public.match_analyses to authenticated;

create policy read_match_analyses on public.match_analyses
	for select to authenticated
	using (true);

alter publication supabase_realtime
	add table public.events, public.event_rounds, public.teams, public.event_teams, public.event_rooms, public.event_questions, public.matchups, public.matchup_questions, public.matchup_decisions, public.matchup_recordings, public.answer_attempts, public.competition_results;
