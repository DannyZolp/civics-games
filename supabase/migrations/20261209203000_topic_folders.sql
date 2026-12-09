-- Discard the old topic-to-topic relationships while preserving every topic and its questions.
drop trigger categories_check_parent on public.categories;

drop function public.check_topic_parent ();

alter table public.categories
	drop column parent_id;

create table public.topic_folders (
	id uuid primary key default gen_random_uuid (),
	name text not null check (btrim(name) <> '')
);

create unique index topic_folders_name_key on public.topic_folders (lower(btrim(name)));

alter table public.topic_folders enable row level security;

revoke all on public.topic_folders from public, anon, authenticated;

grant select, insert, update, delete on public.topic_folders to authenticated;

create policy authenticated_access on public.topic_folders
	for all to authenticated
	using (true)
	with check (true);

alter table public.categories
	add column folder_id uuid references public.topic_folders on delete set null;

create index categories_folder_idx on public.categories (folder_id);

create or replace function public.questions_in_topic (root_topic uuid, search_term text)
	returns setof public.questions
	language sql
	stable strict
	security invoker
	set search_path = ''
	as $$
	select
		q.*
	from
		public.questions q
	left join public.search_questions (nullif (search_term, ''))
	with ordinality ranked on ranked.id = q.id
where
	q.category_id = root_topic
	and (search_term = ''
		or ranked.id is not null)
order by
	ranked.ordinality,
	q.id;
$$;
