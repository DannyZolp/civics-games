begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (13);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () a,
	gen_random_uuid () b,
	gen_random_uuid () folder,
	gen_random_uuid () q;
insert into categories (id, name)
select
	a,
	'Topic ' || a
from
	fixture
union all
select
	b,
	'Topic ' || b
from
	fixture;
insert into questions (id, text, answer_parts, answer_evaluation_expression, category_id)
select
	q,
	'Question with topic',
	'[{"id":"a","text":"Answer"}]',
	'a',
	b
from
	fixture;
select
	hasnt_column ('public', 'categories', 'parent_id', 'Topics cannot be parents of topics');
select
	hasnt_column ('public', 'topic_folders', 'parent_id', 'Topic folders cannot be nested');
select
	ok (not has_table_privilege('anon', 'public.topic_folders', 'SELECT'),
		'Anonymous sessions cannot read folders');
select
	is ((
			select
				folder_id
			from
				categories
			where
				id = b), null::uuid, 'Inline and import creates default to the top level')
from
	fixture;
insert into topic_folders (id, name)
select
	folder,
	'Topic ' || a
from
	fixture;
select
	ok (exists (
			select
			from
				topic_folders f
				join categories c on c.name = f.name
			where
				f.id = folder
				and c.id = a),
			'Folders and topics have separate identities')
from
	fixture;
select
	throws_ok (format('insert into topic_folders(name) values (%L)', ' TOPIC ' || a || ' '), '23505', null, 'Folder names are unique across case and whitespace')
from
	fixture;
select
	throws_ok ($test$ insert into topic_folders (name)
			values ('   ') $test$, '23514', null, 'Folder names must contain text');
select
	throws_ok (format('update categories set folder_id=%L where id=%L', a, b), '23503', null, 'A topic ID cannot be used as a folder')
from
	fixture;
update
	categories
set
	folder_id = folder,
	name = 'Moved ' || b
from
	fixture
where
	id = b;
select
	is ((
			select
				folder_id
			from
				categories
			where
				id = b), folder, 'A topic can be moved into a folder')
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
update
	topic_folders
set
	name = 'Renamed ' || folder
from
	fixture
where
	id = folder;
select
	is ((
			select
				f.name
			from
				categories c
				join topic_folders f on f.id = c.folder_id
			where
				c.id = b), 'Renamed ' || folder, 'Folder renames retain membership')
from
	fixture;
delete from topic_folders using fixture
where id = folder;
select
	ok (exists (
			select
			from
				categories
			where
				id = b
				and folder_id is null),
			'Deleting a folder restores its topics to the top level')
from
	fixture;
delete from categories using fixture
where id = b;
select
	ok (exists (
			select
			from
				questions
			where
				id = q
				and category_id is null),
			'Deleting a topic keeps its questions')
from
	fixture;
select
	*
from
	finish ();
rollback;
