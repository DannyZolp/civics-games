create function public.check_topic_parent ()
	returns trigger
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	ancestor uuid := new.parent_id;
begin
	while ancestor is not null loop
		if ancestor = new.id then
			raise exception
				using errcode = '23514', message = 'A topic cannot be its own ancestor.';
		end if;
		-- Lock each parent while walking the branch so concurrent moves cannot form a cycle.
		select
			c.parent_id
		into
			ancestor
		from
			public.categories c
		where
			c.id = ancestor for share;
	end loop;
	return new;
end;
$$;

create trigger categories_check_parent
	before insert or update of parent_id on public.categories for each row
	when (new.parent_id is not null)
	execute function public.check_topic_parent ();

create function public.search_questions (search_term text)
	returns setof public.questions
	language sql
	stable strict
	security invoker
	set search_path = ''
	as $$
	with query as (
		select
			plainto_tsquery('pg_catalog.english', search_term) as terms
),
matches as (
	select
		q.id,
		ts_rank(q.search_vector, query.terms) as score
	from
		public.questions q
		cross join query
	where
		q.search_vector @@ query.terms
	union all
	select
		q.id,
		ts_rank(to_tsvector('pg_catalog.english', c.name), query.terms) as score
	from
		public.categories c
		join public.questions q on q.category_id = c.id
		cross join query
	where
		to_tsvector('pg_catalog.english', c.name) @@ query.terms
)
select
	q.*
from
	public.questions q
	join (
		select
			id,
			max(score) as score
		from
			matches
		group by
			id) ranked on ranked.id = q.id
order by
	ranked.score desc,
	q.id;
$$;

revoke all on function public.search_questions (text) from public, anon;

grant execute on function public.search_questions (text) to authenticated;

create function public.questions_in_topic (root_topic uuid, search_term text)
	returns setof public.questions
	language sql
	stable strict
	security invoker
	set search_path = ''
	as $$
	with recursive branch (
		id
) as (
		select
			id
		from
			public.categories
		where
			id = root_topic
		union all
		select
			c.id
		from
			public.categories c
			join branch on c.parent_id = branch.id
),
ranked as (
	select
		hit.id,
		hit.ordinality
	from
		public.search_questions (nullif (search_term, ''))
		with ordinality hit
)
	select
		q.*
	from
		public.questions q
		left join ranked on ranked.id = q.id
	where
		q.category_id in (
			select
				id
			from
				branch)
		and (search_term = ''
			or ranked.id is not null)
	order by
		ranked.ordinality,
		q.id;
$$;

revoke all on function public.questions_in_topic (uuid, text) from public, anon;

grant execute on function public.questions_in_topic (uuid, text) to authenticated;

create function public.question_usage (target_question uuid)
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
)
	select
		jsonb_build_object('scripts', coalesce((
				select
					jsonb_agg(jsonb_build_object('id', id, 'name', name, 'createdAt', created_at, 'isBackup', is_backup)
					order by name, id)
				from latest_scripts), '[]'::jsonb),
		-- A published result copies these same decisions. Both awards and explicit no-awards count.
		'timesAsked', (
			select
				count(*)
			from public.event_questions eq
			join public.matchup_questions mq on (mq.event_id, mq.event_question_id) = (eq.event_id, eq.id)
			join public.matchup_decisions d on (d.matchup_id, d.question_number) = (mq.matchup_id, mq.question_number)
		where
			eq.source_question_id = target_question));
$$;

revoke all on function public.question_usage (uuid) from public, anon;

grant execute on function public.question_usage (uuid) to authenticated;

create view public.planner_items with ( security_invoker = true
) as
select
	id,
	name,
	parent_id as "parentId",
	'folder'::text as kind,
	null::uuid[] as "questionIds",
	null::uuid[] as "backupQuestionIds"
from
	public.planner_folders
union all
select
	p.id,
	p.name,
	p.folder_id,
	'plan',
	array (
		select
			question_id
		from
			public.plan_questions
		where
			plan_id = p.id
		order by
			position
),
		array (
			select
				question_id
			from
				public.plan_questions
			where
				plan_id = p.id
				and is_backup
			order by
				position)
	from
		public.plans p;

revoke all on public.planner_items from public, anon, authenticated;

grant select on public.planner_items to authenticated;

create function public.save_planner_item (item jsonb, previous jsonb)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
declare
	item_id uuid := (item ->> 'id')::uuid;
	parent uuid := (item ->> 'parentId')::uuid;
	stored jsonb;
	backup_ids jsonb;
begin
	-- Serialize hierarchy edits so two simultaneous moves cannot form a cycle.
	perform
		pg_advisory_xact_lock(67394128);
	select
		to_jsonb (p)
	into
		stored
	from
		planner_items p
	where
		id = item_id;
	if stored is distinct from previous then
		raise exception 'This item changed. Retry with the latest version.';
	end if;
	if item ->> 'kind' = 'folder' then
		if exists ( with recursive ancestors as (
				select
					id,
					parent_id
				from
					planner_folders
				where
					id = parent
				union
				select
					f.id,
					f.parent_id
				from
					planner_folders f
					join ancestors a on f.id = a.parent_id
)
				select
				from
					ancestors
				where
					id = item_id) then
			raise exception 'A folder cannot contain itself.';
	end if;
	insert into planner_folders (id, parent_id, name)
		values (item_id, parent, item ->> 'name')
	on conflict (id)
		do update set
			parent_id = excluded.parent_id,
			name = excluded.name;
elsif item ->> 'kind' = 'plan' then
	insert into plans (id, folder_id, name)
		values (item_id, parent, item ->> 'name')
	on conflict (id)
		do update set
			folder_id = excluded.folder_id,
			name = excluded.name;
	backup_ids := coalesce(item -> 'backupQuestionIds', stored -> 'backupQuestionIds', '[]');
	if previous -> 'questionIds' is distinct from item -> 'questionIds' then
		delete from plan_questions
		where plan_id = item_id;
		insert into plan_questions (plan_id, question_id, position, is_backup)
		select
			item_id,
			id::uuid,
			pos,
			backup_ids ? id
		from
			jsonb_array_elements_text(item -> 'questionIds')
		with ordinality q (id, pos);
	elsif stored -> 'backupQuestionIds' is distinct from backup_ids then
		update
			plan_questions
		set
			is_backup = backup_ids ? question_id::text
		where
			plan_id = item_id
			and is_backup is distinct from (backup_ids ? question_id::text);
	end if;
else
	raise exception 'Unknown planner item.';
end if;
end;
$$;

revoke all on function public.save_planner_item (jsonb, jsonb) from public, anon;

grant execute on function public.save_planner_item (jsonb, jsonb) to authenticated;

create function public.set_script_question_backup (script_id uuid, target_question uuid, checked boolean)
	returns void
	language plpgsql
	security invoker
	set search_path = public, pg_temp
	as $$
begin
	-- Reorders in save_planner_item replace membership rows. Serialize the tag write with them.
	perform
		pg_advisory_xact_lock(67394128);
	update
		plan_questions
	set
		is_backup = checked
	where
		plan_id = script_id
		and question_id = target_question;
	if not found then
		raise exception 'This question is no longer in the script.';
	end if;
end;
$$;

revoke all on function public.set_script_question_backup (uuid, uuid, boolean) from public, anon;

grant execute on function public.set_script_question_backup (uuid, uuid, boolean) to authenticated;

create function public.script_prompt_key (prompt text)
	returns text
	language sql
	immutable strict parallel safe
	set search_path = ''
	as $$
	select
		lower(btrim(regexp_replace(prompt, '[[:space:]]+', ' ', 'g')));
$$;

create index questions_prompt_hash_idx on public.questions (md5(public.script_prompt_key (text)));

-- Shortlist similar prompts using the indexed trigram operator. Keep all exact
-- matches (including records with different answers) and the closest five others.
create extension if not exists pg_trgm with schema extensions;

create index questions_prompt_trgm_idx on public.questions using gin (public.script_prompt_key (text) extensions.gin_trgm_ops);

create function public.match_script_questions (prompts text[])
	returns jsonb
	language sql
	stable strict
	security invoker
	set search_path = ''
	set pg_trgm.similarity_threshold = '0.45'
	as $$
	with prompts_in_order as (
		select
			public.script_prompt_key (prompt) as key,
			position
		from
			unnest(prompts)
			with ordinality as p (prompt, position))
		select
			coalesce(jsonb_agg(matches.candidates order by p.position), '[]'::jsonb)
		from
			prompts_in_order p
		cross join lateral (
			select
				coalesce(jsonb_agg(jsonb_build_object('id', id, 'text', text, 'answer_parts', answer_parts)
					order by exact desc, score desc, id), '[]'::jsonb) as candidates
			from (
				select
					id,
					text,
					answer_parts,
					true as exact,
					1::real as score
				from
					public.questions q
				where
					md5(public.script_prompt_key (q.text)) = md5(p.key)
					and public.script_prompt_key (q.text) = p.key
				union all (
					select
						id,
						text,
						answer_parts,
						false,
						extensions.similarity (public.script_prompt_key (q.text), p.key) as score
					from
						public.questions q
					where
						public.script_prompt_key (q.text)
						operator (extensions. %) p.key
						and public.script_prompt_key (q.text) <> p.key
					order by
						score desc,
						id
					limit 5)) ranked) matches;
$$;

create function public.commit_imported_script (script_id uuid, script_name text, parent_id uuid, entries jsonb, new_categories jsonb default '[]')
	returns void
	language plpgsql
	security invoker
	set search_path = ''
	as $$
declare
	request_digest text;
	stored_digest text;
	entry jsonb;
	question_input jsonb;
	question_id uuid;
	prompt text;
	topic jsonb;
	topic_id uuid;
	topic_ids jsonb := '{}';
	ordinal integer := 0;
begin
	if script_id is null or nullif (btrim(script_name), '') is null or jsonb_typeof(entries) is distinct from 'array' or jsonb_typeof(new_categories) is distinct from 'array' then
		raise exception 'A script name and reviewed questions are required.';
	end if;
	if jsonb_array_length(entries) = 0 then
		raise exception 'Select at least one question to create a script.';
	end if;
	if exists (
		select
		from
			jsonb_array_elements(entries) e
		group by
			(e ->> 'id')::uuid
		having
			count(*) > 1) then
	raise exception 'Choose one occurrence of each bank question before saving the script.';
end if;
	request_digest := encode(sha256 (convert_to(jsonb_build_array(script_name, parent_id, entries, new_categories)::text, 'UTF8')), 'hex');
	-- Serialize against script edits, folder moves, and other imports.
	perform
		pg_advisory_xact_lock(67394128);
	select
		import_digest
	into
		stored_digest
	from
		public.plans
	where
		id = script_id
	for update;
	if found then
		if stored_digest = request_digest then
			return;
		end if;
		raise exception 'This script already exists. Reopen it to review its contents.';
	end if;
	if exists (
		select
		from
			public.planner_folders
		where
			id = script_id) then
	raise exception 'This ID belongs to a folder.';
end if;
	for topic in
	select
		value
	from
		jsonb_array_elements(new_categories)
		loop
			insert into public.categories (id, name)
				values ((topic ->> 'id')::uuid, btrim(topic ->> 'name'))
			on conflict (lower(btrim(name)))
				do nothing;
			select
				id
			into
				strict topic_id
			from
				public.categories
			where
				lower(btrim(name)) = lower(btrim(topic ->> 'name'))
				for share;
			topic_ids := topic_ids || jsonb_build_object(topic ->> 'id', topic_id);
		end loop;
insert into public.plans (id, name, folder_id, import_digest)
	values (script_id, btrim(script_name), parent_id, request_digest);
	for entry in
	select
		value
	from
		jsonb_array_elements(entries)
		loop
			ordinal := ordinal + 1;
			question_id := (entry ->> 'id')::uuid;
			prompt := public.script_prompt_key (entry ->> 'text');
			if nullif (prompt, '') is null then
				raise exception 'Question text is required.';
			end if;
			if entry ? 'newQuestion' then
				question_input := entry -> 'newQuestion';
				if public.script_prompt_key (question_input ->> 'text') is distinct from prompt then
					raise exception 'The reviewed question text changed.';
				end if;
				if exists (
					select
					from
						public.questions q
					where
						md5(public.script_prompt_key (q.text)) = md5(prompt)
						and public.script_prompt_key (q.text) = prompt
						and not (coalesce(entry -> 'reviewedMatchIds', '[]'::jsonb) ? q.id::text)) then
				raise exception 'An exact question match appeared. Review the matching bank question.'
					using errcode = '23505';
			end if;
			topic_id := coalesce(topic_ids ->> (question_input ->> 'category_id'), question_input ->> 'category_id')::uuid;
			insert into public.questions (id, text, answer_parts, answer_evaluation_expression, public, category_id, internal_notes, internal_difficulty, internal_developing_story_risk)
				values (question_id, question_input ->> 'text', question_input -> 'answer_parts', question_input ->> 'answer_evaluation_expression', (question_input ->> 'public')::boolean, topic_id, question_input ->> 'internal_notes', (question_input ->> 'internal_difficulty')::public.question_level, (question_input ->> 'internal_developing_story_risk')::public.question_level);
		else
			perform
				1
			from
				public.questions q
			where
				q.id = question_id
				and public.script_prompt_key (q.text) = prompt for share;
			if not found then
				raise exception 'A linked bank question changed. Review its match again.';
			end if;
		end if;
insert into public.plan_questions (plan_id, question_id, position, is_backup)
	values (script_id, question_id, ordinal, (entry ->> 'isBackup')::boolean);
end loop;
end;
$$;

revoke all on function public.match_script_questions (text[]), public.commit_imported_script (uuid, text, uuid, jsonb, jsonb) from public, anon;

grant execute on function public.match_script_questions (text[]), public.commit_imported_script (uuid, text, uuid, jsonb, jsonb) to authenticated;
