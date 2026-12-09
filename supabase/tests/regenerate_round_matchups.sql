begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (26);
set local role authenticated;
create temporary table ids as
select
	gen_random_uuid () eid,
	gen_random_uuid () script,
	gen_random_uuid () question,
	gen_random_uuid () request,
	gen_random_uuid () other_match;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
select
	question,
	'Rebuild fixture',
	jsonb_build_array(jsonb_build_object('id', question, 'text', 'Answer')),
	question::text
from
	ids;
select
	save_planner_item (jsonb_build_object('kind', 'plan', 'id', script, 'name', 'Practice', 'questionIds', array[question]), null)
from
	ids;
select
	create_hosted_event (eid, 'Regenerate fixture', current_date, '', 3, array (
			select
				eid || ' ' || i
			from generate_series(1, 4) i))
from
	ids;
select
	set_round_plan (eid, i, script, null)
from
	ids,
	generate_series(1, 3) i;
insert into event_rooms (event_id, name)
select
	eid,
	'Hall'
from
	ids;
update
	event_teams et
set
	checked_in = true
from
	teams t,
	ids
where
	et.event_id = eid
	and t.id = et.team_id
	and t.name <> eid || ' 4';
create temporary view current_event as
select
	event
from
	hosted_events
	join ids on id = eid;
select
	schedule_match (eid, jsonb_build_object('id', other_match, 'round', 2, 'teams', array[eid || ' 1', eid || ' 2'], 'room', 'Hall', 'start', '13:00', 'end', '13:30', 'questionIds', event #> '{roundPlans,2,questionIds}'), null)
from
	ids,
	current_event;
select
	generate_round_matchups (eid, 1, '09:00', 15)
from
	ids;
create temporary table original as
select
	match
from
	hosted_matches
	join ids on eid = event_id
where
	round_number = 1;
create temporary table other as
select
	match
from
	hosted_matches
	join ids on id = other_match;
create temporary table old_version as
select
	event #>> '{roundRegeneration,1,version}' v
from
	current_event;
select
	ok (event #>> '{roundRegeneration,1,blocked}' is null,
		'Unplayed generated rounds can be replaced')
from
	current_event;
select
	ok (not ((event -> 'roundRegeneration') ? '2'),
		'A manually scheduled round is not offered for regeneration')
from
	current_event;
select
	throws_ok (format('select regenerate_round_matchups(%L,2,%L,15,%L,%L)', eid, '12:00', 'wrong', request), 'P0001', null, 'Direct requests cannot overwrite manually scheduled rounds')
from
	ids;
select
	schedule_match (eid, match || '{"start":"09:05","end":"09:20"}', match)
from
	original,
	ids;
select
	throws_ok (format('select regenerate_round_matchups(%L,1,%L,15,%L,%L)', eid, '10:00', v, request), 'P0001', null, 'A stale regeneration cannot overwrite a newer matchup edit')
from
	ids,
	old_version;
create temporary table expected as
select
	event #>> '{roundRegeneration,1,version}' v
from
	current_event;
select
	throws_ok (format('select regenerate_round_matchups(%L,1,%L,15,%L,%L)', eid, '13:00', v, request), 'P0001', null, 'A clash in a different round aborts the entire replacement')
from
	ids,
	expected;
select
	is (event #>> '{roundRegeneration,1,version}',
		v,
		'A failed regeneration retains the original bracket version, edited times and bye')
from
	current_event,
	expected;
update
	event_teams
set
	checked_in = true
where
	event_id = (
		select
			eid
		from
			ids);
select
	regenerate_round_matchups (eid, 1, '10:00', 20, v, request)
from
	ids,
	expected;
create temporary table regenerated as
select
	match
from
	hosted_matches
	join ids on event_id = eid
where
	round_number = 1;
select
	is ((
			select
				count(*)
			from
				regenerated),
			2::bigint,
			'A newly checked-in fourth team replaces the previous bye with a matchup');
select
	ok (not exists (
			select
			from
				current_event
			where (event -> 'roundByes') ? '1'),
		'Obsolete byes are cleared');
select
	is ((
			select
				array_agg(match ->> 'start' order by match ->> 'start')
			from
				regenerated),
			array['10:00', '10:20'],
			'The replacement uses the requested start and duration');
select
	ok (not exists (
			select
			from
				regenerated g,
				original o
			where
				g.match -> 'id' = o.match -> 'id'), 'The replaced bracket has fresh matchup IDs');
select
	set_eq ('select match from hosted_matches join ids on id=other_match', 'select match from other', 'Other rounds keep their original matchup and schedule');
select
	regenerate_round_matchups (eid, 1, '10:00', 20, v, request)
from
	ids,
	expected;
select
	set_eq ('select match from hosted_matches join ids on event_id=eid where round_number=1', 'select match from regenerated', 'Retrying the same request does not reshuffle twice');
select
	throws_ok (format('select regenerate_round_matchups(%L,1,%L,15,%L,%L)', eid, '10:00', v, gen_random_uuid ()), 'P0001', null, 'Two different regeneration requests cannot replace the same original bracket')
from
	ids,
	expected;
select
	start_match (eid, (match ->> 'id')::uuid)
from
	ids,
	regenerated
order by
	match ->> 'start'
limit 1;
select
	is (event #>> '{roundRegeneration,1,blocked}',
		'This round already has a live or finished matchup.',
		'A live matchup protects the bracket')
from
	current_event;
select
	throws_ok (format('select regenerate_round_matchups(%L,1,%L,15,%L,%L)', eid, '10:00', event #>> '{roundRegeneration,1,version}', gen_random_uuid ()), 'P0001', null, 'The database rejects regeneration even with the latest version once play has started')
from
	ids,
	current_event;
select
	judge_question ((match ->> 'id')::uuid, 1, 0)
from
	regenerated
order by
	match ->> 'start'
limit 1;
select
	is (event #>> '{roundRegeneration,1,blocked}',
		'This round already has a live or finished matchup.',
		'Finished results remain protected')
from
	current_event;
-- A bye-only bracket can be rebuilt when more teams check in.
update
	event_teams et
set
	checked_in = (t.name = eid || ' 1')
from
	ids,
	teams t
where
	et.event_id = eid
	and t.id = et.team_id;
select
	generate_round_matchups (eid, 3, '14:00', 15)
from
	ids;
select
	ok ((event -> 'roundByes') ? '3',
		'A generated bye-only bracket is also recognized')
from
	current_event;
update
	event_teams
set
	checked_in = true
where
	event_id = (
		select
			eid
		from
			ids);
select
	regenerate_round_matchups (eid, 3, '14:00', 15, event #>> '{roundRegeneration,3,version}', gen_random_uuid ())
from
	ids,
	current_event;
select
	is ((
			select
				count(*)
			from
				matchups
				join ids on event_id = eid
			where
				round_number = 3), 2::bigint, 'A previously bye-only bracket can be rebuilt when the roster grows');
-- A correction in a feeder can require an actual played tiebreaker even
-- though the generated destination roster was frozen before the correction.
create temporary table routed as
select
	gen_random_uuid () id,
	gen_random_uuid () as replay_id;
select
	create_hosted_event (id, 'Corrected feeder', current_date, '', 2, array[id || ' A', id || ' B'])
from
	routed;
insert into event_rooms (event_id, name)
select
	id,
	'Gym'
from
	routed;
update
	event_teams
set
	checked_in = true
where
	event_id = (
		select
			id
		from
			routed);
select
	set_round_plan (id, i, script, null)
from
	ids,
	routed,
	generate_series(1, 2) i;
select
	set_round_rules (id, 1, '{"type":"random","advancePercent":0,"continueTo":null}', '{"type":"random","advancePercent":50,"continueTo":2}')
from
	routed;
select
	generate_round_matchups (id, 1, '08:00', 10)
from
	routed;
create temporary table feeder as
select
	m.id mid,
	r.id eid
from
	matchups m
	join routed r on m.event_id = r.id
where
	round_number = 1;
select
	start_match (eid, mid)
from
	feeder;
select
	judge_question (mid, 1, 0)
from
	feeder;
select
	generate_round_matchups (id, 2, '09:00', 15)
from
	routed;
create temporary view routed_event as
select
	event
from
	hosted_events h
	join routed r on h.id = r.id;
create temporary table frozen as
select
	event #>> '{roundByes,2}' team,
	event #>> '{roundRegeneration,2,version}' v
from
	routed_event;
update
	matchup_decisions
set
	awarded_side = null
where
	matchup_id = (
		select
			mid
		from
			feeder);
select
	is (event -> 'roundTies',
		'{}'::jsonb,
		'A corrected result does not disturb a frozen bracket until a regeneration is requested')
from
	routed_event;
select
	regenerate_round_matchups (id, 2, '09:00', 15, v, replay_id)
from
	routed,
	frozen;
select
	is (event #>> '{roundByes,2}',
		team,
		'The original bracket stays available while the new qualification tie is played')
from
	routed_event,
	frozen;
select
	is (jsonb_array_length(event #> '{roundTies,1}'),
		1,
		'Requesting regeneration exposes the newly required tiebreaker')
from
	routed_event;
select
	ok (event #>> '{roundRegeneration,2,blocked}' is not null,
		'Regeneration waits for the tiebreaker')
from
	routed_event;
create temporary table tie as
select
	jsonb_build_object('id', gen_random_uuid (), 'round', 1, 'destination', 2, 'start', '08:15', 'end', '08:25', 'room', 'Gym', 'teams', event #> '{roundTies,1,0,teams}', 'questionIds', event #> '{roundPlans,1,questionIds}') draft
from
	routed_event;
select
	schedule_round_tiebreak (id, draft)
from
	routed,
	tie;
select
	start_match (id, (draft ->> 'id')::uuid)
from
	routed,
	tie;
select
	judge_question ((draft ->> 'id')::uuid, 1, case when draft #>> '{teams,0}' = team then
		1
	else
		0
	end)
from
	tie,
	frozen;
select
	ok (event #>> '{roundRegeneration,2,blocked}' is null,
		'The played tiebreaker unlocks replacement')
from
	routed_event;
select
	regenerate_round_matchups (id, 2, '09:00', 15, event #>> '{roundRegeneration,2,version}', gen_random_uuid ())
from
	routed,
	routed_event;
select
	isnt (event #>> '{roundByes,2}', team, 'Regeneration uses the new qualifier')
from
	routed_event,
	frozen;
select
	is ((
			select
				count(*)
			from
				matchup_decisions d
				join matchups m on d.matchup_id = m.id
				join routed r on r.id = m.event_id),
			2::bigint,
			'Feeder and tiebreaker results both survive replacement of their destination');
select
	is ((
			select
				jsonb_array_length(event -> 'tiebreakMatchIds')
			from
				routed_event),
			1,
			'The played tiebreaker remains visible in the event');
select
	*
from
	finish ();
rollback;
