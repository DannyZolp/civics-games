begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (5);
set local role authenticated;
create temporary table topics as
select
	gen_random_uuid () root,
	gen_random_uuid () leaf,
	gen_random_uuid () twig,
	gen_random_uuid () other;
insert into categories (id, name)
select
	root,
	'Root ' || root
from
	topics
union all
select
	other,
	'Other ' || other
from
	topics;
insert into categories (id, name, parent_id)
select
	leaf,
	'Leaf ' || leaf,
	root
from
	topics;
insert into categories (id, name, parent_id)
select
	twig,
	'Twig ' || twig,
	leaf
from
	topics;
insert into questions (text, category_id, answer_parts, answer_evaluation_expression)
select
	prompt,
	topic,
	'[{"id":"a","text":"Answer"}]',
	'a'
from
	topics
	cross join lateral (
		values ('Topicfixture powers', root),
			('Topicfixture powers powers', leaf),
			('Topicfixture history', twig),
			('Topicfixture powers', other),
			('Topicfixture powers', null::uuid)) q (prompt, topic);
select
	is ((
			select
				count(*)
			from
				questions_in_topic (root, '')),
			3::bigint,
			'The parent includes direct and nested questions')
from
	topics;
select
	is ((
			select
				count(*)
			from
				questions_in_topic (leaf, '')),
			2::bigint,
			'A child includes its own branch only')
from
	topics;
select
	is ((
			select
				count(*)
			from
				questions_in_topic (twig, '')),
			1::bigint,
			'A leaf returns its assigned question')
from
	topics;
select
	is ((
			select
				count(*)
			from
				questions_in_topic (gen_random_uuid (), '')),
			0::bigint,
			'An unknown topic returns zero matches');
select
	is (array (
			select
				q.id
			from
				questions_in_topic (root, 'topicfixture powers')
				with ordinality q
			order by
				q.ordinality), array (
				select
					q.id
				from
					search_questions ('topicfixture powers')
					with ordinality q
				where
					q.category_id in (root, leaf, twig)
				order by
					q.ordinality),
				'A topic filter retains the search relevance order')
	from
		topics;
select
	*
from
	finish ();
rollback;
