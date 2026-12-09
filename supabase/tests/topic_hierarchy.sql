begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (8);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () a,
	gen_random_uuid () b,
	gen_random_uuid () c,
	gen_random_uuid () q;
insert into categories (id, name)
select
	a,
	'Parent ' || a
from
	fixture;
insert into categories (id, name, parent_id)
select
	b,
	'Child ' || b,
	a
from
	fixture;
insert into categories (id, name, parent_id)
select
	c,
	'Grandchild ' || c,
	b
from
	fixture;
insert into questions (id, text, answer_parts, answer_evaluation_expression, category_id)
select
	q,
	'Question with topic',
	jsonb_build_array(jsonb_build_object('id', q, 'text', 'Answer')),
	q::text,
	b
from
	fixture;
select
	is ((
			select
				parent_id
			from
				categories
			where
				id = a), null::uuid, 'Existing-style creates produce top-level topics')
from
	fixture;
select
	is ((
			select
				parent_id
			from
				categories
			where
				id = c), b, 'Subtopics can be nested')
from
	fixture;
select
	throws_ok (format('update categories set parent_id=%L where id=%L', a, a), '23514', 'A topic cannot be its own ancestor.', 'Cannot move a topic under itself')
from
	fixture;
select
	throws_ok (format('update categories set parent_id=%L where id=%L', c, a), '23514', 'A topic cannot be its own ancestor.', 'Cannot move a topic under a descendant')
from
	fixture;
update
	categories
set
	parent_id = null,
	name = 'Renamed ' || b
from
	fixture
where
	id = b;
select
	is ((
			select
				parent_id
			from
				categories
			where
				id = b), null::uuid, 'A subtopic can move to the top level')
from
	fixture;
select
	is ((
			select
				category_id
			from
				questions
			where
				id = q), b, 'Moving and renaming preserve question assignments')
from
	fixture;
delete from categories using fixture
where id = b;
select
	is ((
			select
				count(*)
			from
				categories
			where
				id = c
				and parent_id is null),
			1::bigint,
			'Deletion promotes children')
from
	fixture;
select
	is ((
			select
				count(*)
			from
				questions
			where
				id = q
				and category_id is null),
			1::bigint,
			'Deleting a topic retains its questions')
from
	fixture;
select
	*
from
	finish ();
rollback;
