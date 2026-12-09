begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (22);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () script,
	gen_random_uuid () folder,
	gen_random_uuid () existing,
	gen_random_uuid () added,
	gen_random_uuid () topic;
insert into planner_folders (id, name)
select
	folder,
	folder::text
from
	fixture;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
select
	existing,
	existing::text,
	'[{"id":"a","text":"Original answer"}]',
	'a'
from
	fixture;
create temporary view reviewed as
select
	*,
	jsonb_build_array(jsonb_build_object('id', existing, 'text', existing::text, 'isBackup', false), jsonb_build_object('id', added, 'text', added::text, 'isBackup', true, 'newQuestion', jsonb_build_object('text', added::text, 'answer_parts', '[{"id":"b","text":"New answer"}]'::jsonb, 'answer_evaluation_expression', 'b', 'public', false, 'category_id', topic, 'internal_notes', 'Reviewed', 'internal_difficulty', 'hard', 'internal_developing_story_risk', 'medium'))) entries,
	jsonb_build_array(jsonb_build_object('id', topic, 'name', topic::text)) topics
from
	fixture;
select
	throws_ok ('select commit_imported_script(script,''Round'',folder,entries || jsonb_build_array(
  jsonb_build_object(''id'',gen_random_uuid(),''text'',''Gone'',''isBackup'',false)),topics) from reviewed', 'P0001', 'A linked bank question changed. Review its match again.', 'Late bank conflict aborts the whole import');
select
	ok (not exists (
			select
			from
				plans
			where
				id = script)
			and not exists (
				select
				from
					categories
				where
					id = topic)
				and not exists (
					select
					from
						questions
					where
						id = added), 'A failed import leaves no script, question, or category')
		from
			fixture;
select
	throws_ok ('select commit_imported_script(script,''Round'',folder,entries || jsonb_build_array(entries->0),topics) from reviewed', 'P0001', 'Choose one occurrence of each bank question before saving the script.', 'Duplicate membership requires review');
select
	lives_ok ('select commit_imported_script(script,''Round'',folder,entries,topics) from reviewed', 'Create a reviewed regular script');
select
	is ((
			select
				kind
			from
				planner_items
			where
				id = script), 'plan', 'Script appears as an ordinary plan')
from
	fixture;
select
	is ((
			select
				array_agg(question_id order by position)
			from
				plan_questions
			where
				plan_id = script), array[existing, added], 'The plan preserves reviewed order and uses existing bank IDs')
from
	fixture;
select
	is ((
			select
				"backupQuestionIds"
			from
				planner_items
			where
				id = script), array[added], 'Backup role is preserved')
from
	fixture;
select
	is ((
			select
				category_id
			from
				questions
			where
				id = added), topic, 'New topic and question are saved together')
from
	fixture;
select
	lives_ok ('select commit_imported_script(script,''Round'',folder,entries,topics) from reviewed', 'Lost-response retry succeeds');
select
	throws_ok ('select commit_imported_script(script,''Other'',folder,entries,topics) from reviewed', 'P0001', 'This script already exists. Reopen it to review its contents.', 'A different request cannot overwrite the committed script');
select
	lives_ok ('select save_planner_item(to_jsonb(i)||''{"name":"Renamed"}''::jsonb,to_jsonb(i))
  from planner_items i, fixture f where i.id=f.script','Imported scripts can be renamed');
create temporary view duplicate_choice as
select
	*,
	jsonb_build_object('id', gen_random_uuid (), 'text', existing::text, 'isBackup', false, 'newQuestion', (entries -> 1 -> 'newQuestion') || jsonb_build_object('text', existing::text)) as duplicate
from
	reviewed;
select
	throws_ok ('select commit_imported_script(gen_random_uuid(),''Duplicate'',null,jsonb_build_array(duplicate)) from duplicate_choice', '23505', 'An exact question match appeared. Review the matching bank question.', 'A new unseen exact match requires review');
select
	lives_ok ('select commit_imported_script(gen_random_uuid(),''Duplicate'',null,jsonb_build_array(
  duplicate || jsonb_build_object(''reviewedMatchIds'',jsonb_build_array(existing)))) from duplicate_choice', 'A reviewer can explicitly create another question with the same wording');
select
	is ((
			select
				count(*)
			from
				questions
			where
				text = existing::text), 2::bigint, 'Both bank questions are preserved')
from
	fixture;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
	values (gen_random_uuid (), 'Which constitutional amendment abolished slavery?', '[{"id":"a","text":"Thirteenth"}]', 'a');
select
	is (match_script_questions (array['Which constitutional amendment abolished slavery in America?']) #>> '{0,0,text}',
		'Which constitutional amendment abolished slavery?',
		'Small wording changes suggest an existing question');
select
	is (match_script_questions (array['Zzyzx xyzzzz qzxqzx']) #> '{0}',
		'[]'::jsonb,
		'Unrelated text yields no suggestion');
delete from plans
where id = (
		select
			script
		from
			fixture);
select
	is ((
			select
				count(*)
			from
				plan_questions
			where
				plan_id = script), 0::bigint, 'Deleting a script removes its memberships')
from
	fixture;
select
	is ((
			select
				count(*)
			from
				questions
			where
				id in (existing, added)),
			2::bigint,
			'Deleting a script preserves bank questions')
from
	fixture;
create temporary table matching_fixture as
select
	gen_random_uuid () q,
	gen_random_uuid () dupe;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
select
	q,
	'Fixture question?',
	'[{"id":"a","text":"Old answer"}]',
	'a'
from
	matching_fixture;
select
	is (match_script_questions (array[E' fixture\n  QUESTION? ', 'fixture question']) #>> '{0,0,id}',
		q::text,
		'Case and whitespace variations can reuse the original question')
from
	matching_fixture;
select
	is (match_script_questions (array['Fixture question']) #>> '{0,0,id}',
		q::text,
		'Punctuation changes suggest the bank question')
from
	matching_fixture;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
select
	dupe,
	'Fixture Question?',
	'[{"id":"a","text":"Different answer"}]',
	'a'
from
	matching_fixture;
select
	is (jsonb_array_length(match_script_questions (array['Fixture question?']) -> 0),
		2,
		'Duplicate prompts return both bank candidates');
set local role anon;
select
	throws_ok ('select public.commit_imported_script(gen_random_uuid(),''Anon'',null,''[]'')', '42501', null, 'Anonymous import is denied');
select
	*
from
	finish ();
rollback;
