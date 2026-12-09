begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (5);
set local role authenticated;
create temporary table topics as
select
	gen_random_uuid () folder,
	gen_random_uuid () first_topic,
	gen_random_uuid () sibling,
	gen_random_uuid () unfiled;
insert into topic_folders (id, name)
select
	folder,
	'Folder ' || folder
from
	topics;
insert into categories (id, name, folder_id)
select
	id,
	'Topic ' || id,
	parent
from
	topics
	cross join lateral (
		values (first_topic, folder),
			(sibling, folder),
			(unfiled, null::uuid)) t (id, parent);
insert into questions (text, category_id, answer_parts, answer_evaluation_expression)
select
	prompt,
	topic,
	'[{"id":"a","text":"Answer"}]',
	'a'
from
	topics
	cross join lateral (
		values ('Topicfixture powers', first_topic),
			('Topicfixture powers powers', first_topic),
			('Topicfixture history', first_topic),
			('Topicfixture powers', sibling),
			('Topicfixture powers', unfiled),
			('Topicfixture powers', null::uuid)) q (prompt, topic);
select
	is ((
			select
				count(*)
			from
				questions_in_topic (first_topic, '')),
			3::bigint,
			'A topic includes only its directly assigned questions')
from
	topics;
select
	is ((
			select
				count(*)
			from
				questions_in_topic (sibling, '')),
			1::bigint,
			'Topics sharing a folder have independent results')
from
	topics;
select
	is ((
			select
				count(*)
			from
				questions_in_topic (unfiled, '')),
			1::bigint,
			'Unfiled topics can be filtered')
from
	topics;
select
	is ((
			select
				count(*)
			from
				questions_in_topic (folder, '')),
			0::bigint,
			'A folder ID cannot serve as a topic filter')
from
	topics;
select
	is (array (
			select
				q.id
			from
				questions_in_topic (first_topic, 'topicfixture powers')
				with ordinality q
			order by
				q.ordinality), array (
				select
					q.id
				from
					search_questions ('topicfixture powers')
					with ordinality q
				where
					q.category_id = first_topic
				order by
					q.ordinality),
				'Filtering a topic retains relevance order and excludes unrelated search hits')
	from
		topics;
select
	*
from
	finish ();
rollback;
