begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select
	plan (41);
set local role authenticated;
create temporary table fixture as
select
	gen_random_uuid () eid,
	gen_random_uuid () script,
	gen_random_uuid () qid,
	'{"type":"random","advancePercent":0,"continueTo":null}'::jsonb defaults,
	'{"type":"random","advancePercent":75,"continueTo":2}'::jsonb first_rules,
	'{"type":"playoff","advancePercent":50,"continueTo":3}'::jsonb second_rules;
insert into questions (id, text, answer_parts, answer_evaluation_expression)
select
	qid,
	'Round pairing fixture',
	jsonb_build_array(jsonb_build_object('id', qid, 'text', 'Answer')),
	qid::text
from
	fixture;
select
	save_planner_item (jsonb_build_object('kind', 'plan', 'id', script, 'name', 'Test round', 'questionIds', array[qid]), null)
from
	fixture;
select
	create_hosted_event (eid, 'Round pairing fixture', current_date, '', 3, array (
			select
				eid || ' ' || i
			from generate_series(1, 6) i))
from
	fixture;
select
	set_round_plan (eid, n, script, null)
from
	fixture
	cross join generate_series(1, 3) n;
insert into event_rooms (event_id, name)
select
	eid,
	room
from
	fixture
	cross join (
		values ('Room A'),
			('Room B')) rooms (room);
update
	event_teams et
set
	checked_in = true
from
	fixture f,
	teams t
where
	et.event_id = f.eid
	and t.id = et.team_id
	and t.name <> f.eid || ' 6';
create temporary view current_event as
select
	event
from
	hosted_events
	join fixture on id = eid;
select
	is (event #> '{roundRules,1}',
		defaults,
		'Rounds without configuration expose default random rules')
from
	current_event,
	fixture;
select
	throws_ok (format('select set_round_rules(%L,1,%L,%L)', eid, defaults, first_rules || '{"advancePercent":101}'), 'P0001', null, 'Advancement cannot exceed the field')
from
	fixture;
select
	throws_ok (format('select set_round_rules(%L,1,%L,%L)', eid, defaults, first_rules || '{"continueTo":1}'), 'P0001', null, 'A round cannot feed itself')
from
	fixture;
select
	set_round_rules (eid, 1, defaults, first_rules)
from
	fixture;
select
	set_round_rules (eid, 2, defaults, second_rules)
from
	fixture;
select
	set_round_rules (eid, 1, defaults, first_rules)
from
	fixture;
select
	throws_ok (format('select set_round_rules(%L,1,%L,%L)', eid, defaults, first_rules || '{"advancePercent":60}'), 'P0001', null, 'An old version cannot replace newer settings')
from
	fixture;
select
	is (event #> '{roundRules,2}',
		second_rules,
		'Configured playoff rules are available to the host')
from
	current_event,
	fixture;
select
	is (event #> '{roundEligibleTeams,2}',
		'[]'::jsonb,
		'An unplayed feeder supplies no eligible teams')
from
	current_event;
select
	throws_ok (format('select generate_round_matchups(%L, 2, %L, 15)', eid, '10:00'), 'P0001', null, 'Generation waits until every feeder match is finished')
from
	fixture;
select
	throws_ok (format('select generate_round_matchups(%L, 1, %L, 15)', eid, '23:55'), 'P0001', null, 'An invalid schedule cannot spill into the next date')
from
	fixture;
select
	generate_round_matchups (eid, 1, '09:00', 15)
from
	fixture;
create temporary table saved_matchups as
select
	match
from
	hosted_matches
	join fixture on event_id = eid
where
	round_number = 1;
select
	generate_round_matchups (eid, 1, '09:00', 15)
from
	fixture;
select
	set_eq ('select match from hosted_matches join fixture on event_id=eid where round_number=1', 'select match from saved_matchups', 'A retry keeps the original match IDs, teams and rooms');
select
	is ((
			select
				count(*)
			from
				saved_matchups),
			2::bigint,
			'Five checked-in teams produce two matches and one bye');
select
	set_eq ($$select jsonb_array_elements_text(match->'teams') from saved_matchups union all select event #>> '{roundByes,1}' from current_event$$, $$select eid || ' ' || i from fixture cross join generate_series(1,5) i$$, 'Only checked-in teams receive a matchup or bye');
select
	is ((
			select
				count(distinct match ->> 'room')
			from
				saved_matchups
			where
				match ->> 'start' = '09:00'
				and match ->> 'end' = '09:15'),
			2::bigint,
			'Concurrent pairings use separate available rooms');
select
	ok ((
			select
				bool_and(match -> 'questionIds' = event #> '{roundPlans,1,questionIds}')
			from
				saved_matchups,
				current_event),
			'Generated matches use the selected round script');
select
	start_match (eid, (match ->> 'id')::uuid)
from
	fixture,
	saved_matchups;
select
	judge_question ((match ->> 'id')::uuid, 1, 0)
from
	saved_matchups;
-- All following tiebreaks pass through the same scheduling and judging RPCs
-- used by the host. One scripted question is sufficient for a decisive replay.
create temporary view required_ties as
select
	(x ->> 'destination')::int dest,
	x -> 'teams' teams,
	(x ->> 'matchId')::uuid mid,
	jsonb_build_object('id', gen_random_uuid (), 'round', 1, 'destination', 2, 'room', 'Room A', 'teams', x -> 'teams', 'start', '09:20', 'end', '09:25', 'questionIds', event #> '{roundPlans,1,questionIds}') draft
from
	current_event
	cross join jsonb_array_elements(event #> '{roundTies,1}') x;
select
	is (jsonb_array_length(event #> '{roundEligibleTeams,2}'),
		0,
		'Playoff seeding and qualification wait for played tiebreakers')
from
	current_event;
select
	is ((
			select
				count(*)
			from
				required_ties),
			2::bigint,
			'A points tie above the cutoff and one crossing it both require play');
select
	throws_ok (format('select generate_round_matchups(%L,2,%L,15)', eid, '10:00'), 'P0001', null, 'A destination cannot generate during unresolved ties')
from
	fixture;
select
	throws_ok (format('select schedule_match(%L,%L,null)', eid, draft || '{"round":2}'), 'P0001', null, 'Pending tiebreakers block manual destination scheduling')
from
	fixture,
	required_ties
limit 1;
select
	set_round_rules (eid, 1, first_rules, first_rules || '{"advancePercent":40}')
from
	fixture;
select
	is ((
			select
				count(*)
			from
				required_ties),
			1::bigint,
			'A tie entirely below the cutoff needs no match');
create temporary table first_tie as
select
	draft
from
	required_ties;
select
	schedule_round_tiebreak (eid, draft)
from
	fixture,
	first_tie;
select
	lives_ok (format('select schedule_round_tiebreak(%L,%L)', eid, draft), 'Submitting the same tiebreaker twice is safe')
from
	fixture,
	first_tie;
select
	throws_ok (format('select schedule_round_tiebreak(%L,%L)', eid, draft || jsonb_build_object('id', gen_random_uuid ())), 'P0001', null, 'Only one ongoing matchup can settle a particular tie')
from
	fixture,
	first_tie;
select
	is ((
			select
				mid
			from
				required_ties),
			(
				select
					(draft ->> 'id')::uuid
				from
					first_tie),
				'The organizer can open the scheduled tiebreaker');
select
	start_match (eid, (draft ->> 'id')::uuid)
from
	fixture,
	first_tie;
select
	judge_question ((draft ->> 'id')::uuid, 1, null)
from
	first_tie;
select
	ok ((
			select
				mid is null
				and teams = (
					select
						draft -> 'teams'
					from
						first_tie)
				from
					required_ties),
				'A drawn tiebreaker requires a replay between the same teams');
create temporary table replay as
select
	draft || '{"start":"09:25","end":"09:30"}' draft
from
	required_ties;
select
	schedule_round_tiebreak (eid, draft)
from
	fixture,
	replay;
select
	start_match (eid, (draft ->> 'id')::uuid)
from
	fixture,
	replay;
select
	judge_question ((draft ->> 'id')::uuid, 1, 1)
from
	replay;
select
	is (event #>> '{roundEligibleTeams,2,0}',
		draft #>> '{teams,1}',
		'The played winner receives the higher playoff seed')
from
	current_event,
	replay;
select
	is ((
			select
				sum(points)::integer
			from
				fixture
			cross join lateral round_qualifiers (eid, 1)),
		2,
		'Tiebreaker points never increase the original round scores');
select
	ok (not ((event #> '{roundEligibleTeams,2}') ? (event #>> '{roundByes,1}')),
		'A bye with zero points does not displace a scoring team')
from
	current_event;
select
	set_round_rules (eid, 1, first_rules || '{"advancePercent":40}', first_rules)
from
	fixture;
-- Three zero-point teams tie for two slots. First play a three-way cycle,
-- then a second series to resolve the deadlock. The first team wins each
-- game in the replay, yielding two wins, one win and zero wins.
do $$
declare
	d jsonb;
	i integer;
	hour_start time;
	ev uuid := (
		select
			eid
		from
			fixture);
begin
	for i in 1..6 loop
		hour_start := '09:30'::time + (i - 1) * interval '3 minutes';
		select
			draft || jsonb_build_object('start', hour_start, 'end', hour_start + interval '3 minutes')
		into
			strict d
		from
			required_ties;
		perform
			schedule_round_tiebreak (ev, d);
		perform
			start_match (ev, (d ->> 'id')::uuid);
		perform
			judge_question ((d ->> 'id')::uuid, 1, case when i = 2 then
				1
			else
				0
			end);
	end loop;
end;
$$;
select
	is (jsonb_array_length(event #> '{roundEligibleTeams,2}'),
		4,
		'A replayed three-way tie resolves the remaining two qualifying spots')
from
	current_event;
select
	is (jsonb_array_length(event -> 'tiebreakMatchIds'),
		8,
		'Both completed series and the drawn replay stay visible as tiebreaker matchups')
from
	current_event;
select
	is ((
			select
				sum(points)::integer
			from
				fixture
			cross join lateral round_qualifiers (eid, 1)),
		2,
		'All multi-way tiebreak scores are excluded from total points');
select
	ok ((
			select
				bool_and((event #> '{roundEligibleTeams,2}') ? (match #>> '{teams,0}'))
			from
				saved_matchups,
				current_event),
			'Both scoring teams advance from the random round');
select
	throws_ok (format('select schedule_match(%L,%L,null)', eid, jsonb_build_object('id', gen_random_uuid (), 'round', 2, 'room', 'Room A', 'start', '10:00', 'end', '10:15', 'questionIds', event #> '{roundPlans,2,questionIds}', 'teams', jsonb_build_array((
				select
					t.name
				from teams t
				join event_teams et on et.team_id = t.id
				where
					et.event_id = eid
					and et.checked_in
					and not ((event #> '{roundEligibleTeams,2}') ? t.name)
		limit 1), event #>> '{roundEligibleTeams,2,0}'))), 'P0001', null, 'Manual scheduling also enforces feeder eligibility')
from
	fixture,
	current_event;
select
	generate_round_matchups (eid, 2, '10:00', 15)
from
	fixture;
select
	set_eq ($$select match->'teams' from hosted_matches join fixture on eid=event_id where round_number=2$$, $$select jsonb_build_array(event #>> '{roundEligibleTeams,2,0}',event #>> '{roundEligibleTeams,2,3}') from current_event union all select jsonb_build_array(event #>> '{roundEligibleTeams,2,1}',event #>> '{roundEligibleTeams,2,2}') from current_event$$, 'Playoff pairs the highest seed with the lowest, then the two remaining seeds');
select
	throws_ok (format('select set_round_rules(%L,1,%L,%L)', eid, first_rules, first_rules || '{"advancePercent":20}'), 'P0001', null, 'A generated destination keeps its qualifying field')
from
	fixture;
-- Both playoff games use five questions. One finishes 3–2 and the other 0–1.
create temporary table playoff_games as
select
	m.id,
	m.first_team_id,
	m.second_team_id,
	m.event_id,
	row_number() over (order by m.id) as game
from
	matchups m
	join fixture on eid = m.event_id
where
	m.round_number = 2;
insert into event_questions (event_id, position, question_snapshot)
select
	eid,
	n,
	jsonb_build_object('text', 'Playoff question ' || n)
from
	fixture
	cross join generate_series(2, 5) n;
insert into matchup_questions (event_id, matchup_id, event_question_id, question_number)
select
	g.event_id,
	g.id,
	q.id,
	q.position
from
	playoff_games g
	join event_questions q using (event_id)
where
	q.position between 2 and 5;
select
	start_match (event_id, id)
from
	playoff_games;
do $$
declare
	n integer;
begin
	for n in 1..5 loop
		perform
			judge_question (id, n, case when game = 1 then
					(n + 1) % 2
				when n = 1 then
					1
				else
					null
				end)
		from
			playoff_games;
	end loop;
end;
$$;
select
	set_eq ('select team_id from fixture cross join lateral round_entrants(eid,3)', 'select first_team_id from playoff_games where game=1 union all select second_team_id from playoff_games where game=1', 'The two-point playoff loser advances over the one-point winner of the other game');
select
	is ((
			select
				array_agg(points order by place)
			from
				round_qualifiers (eid, 2)),
			array[3, 2]::bigint[],
			'Playoff qualifiers are ranked by awarded question points')
from
	fixture;
select
	ok (not exists (
			select
				1
			from
				matchups
				join fixture on eid = event_id
			where
				round_number = 3), 'Qualification leaves the next round available for manual or generated scheduling');
-- Winners of two different feeder rounds tie on base points for playoff seeds.
create temporary table other as
select
	gen_random_uuid () as id;
select
	create_hosted_event (id, 'Parallel feeders', current_date, '', 3, array[id || ' A', id || ' B', id || ' C', id || ' D'])
from
	other;
select
	set_round_plan (id, i, script, null)
from
	other,
	fixture,
	generate_series(1, 3) i;
insert into event_rooms (event_id, name)
select
	id,
	'Room'
from
	other;
update
	event_teams
set
	checked_in = true
where
	event_id = (
		select
			id
		from
			other);
select
	set_round_rules (id, i, defaults, '{"type":"random","advancePercent":50,"continueTo":3}')
from
	other,
	fixture,
	generate_series(1, 2) i;
create temporary view other_event as
select
	event
from
	hosted_events
where
	id = (
		select
			id
		from
			other);
create temporary table games as
select
	jsonb_build_object('id', gen_random_uuid (), 'round', i, 'room', 'Room', 'start', case i
	when 1 then
		'11:00'
	else
		'11:15'
	end, 'end', case i
	when 1 then
		'11:15'
	else
		'11:30'
	end, 'questionIds', event #> '{roundPlans,1,questionIds}', 'teams', case i
	when 1 then
		array[id || ' A', id || ' B']
	else
		array[id || ' C', id || ' D']
	end) draft
from
	other,
	other_event,
	generate_series(1, 2) i;
select
	schedule_match (id, draft, null)
from
	other,
	games;
select
	start_match (id, (draft ->> 'id')::uuid)
from
	other,
	games
where
	draft ->> 'round' = '1';
select
	judge_question ((draft ->> 'id')::uuid, 1, 0)
from
	games
where
	draft ->> 'round' = '1';
select
	start_match (id, (draft ->> 'id')::uuid)
from
	other,
	games
where
	draft ->> 'round' = '2';
select
	judge_question ((draft ->> 'id')::uuid, 1, 0)
from
	games
where
	draft ->> 'round' = '2';
select
	is (event -> 'roundTies',
		'{}'::jsonb,
		'Random pairing has no seed tie when every tied team qualifies')
from
	other_event;
select
	set_round_rules (id, 3, defaults, defaults || '{"type":"playoff"}')
from
	other,
	fixture;
select
	is (event #> '{roundEligibleTeams,3}',
		'[]'::jsonb,
		'Equal-scoring teams from different feeders must play for their playoff seeds')
from
	other_event;
create temporary table cross_tie as
select
	jsonb_build_object('id', gen_random_uuid (), 'round', 1, 'destination', 3, 'room', 'Room', 'start', '11:30', 'end', '11:45', 'teams', event #> '{roundTies,1,0,teams}', 'questionIds', event #> '{roundPlans,3,questionIds}') draft
from
	other_event;
select
	throws_ok (format('select schedule_round_tiebreak(%L,%L)', id, draft || jsonb_build_object('teams', array[id || ' B', id || ' D'])), 'P0001', null, 'A host cannot substitute unqualified opponents into a tiebreaker')
from
	other,
	cross_tie;
select
	schedule_round_tiebreak (id, draft)
from
	other,
	cross_tie;
select
	start_match (id, (draft ->> 'id')::uuid)
from
	other,
	cross_tie;
select
	judge_question ((draft ->> 'id')::uuid, 1, 1)
from
	cross_tie;
select
	is (event #>> '{roundEligibleTeams,3,0}',
		draft #>> '{teams,1}',
		'A played cross-feeder matchup selects the higher seed')
from
	other_event,
	cross_tie;
create temporary table manual_field as
select
	event #> '{roundEligibleTeams,3}' teams
from
	other_event;
select
	schedule_match (id, draft || jsonb_build_object('id', gen_random_uuid (), 'round', 3, 'teams', teams, 'start', '11:45', 'end', '12:00'), null)
from
	other,
	cross_tie,
	manual_field;
update
	matchup_decisions
set
	awarded_side = 1
where
	matchup_id = (
		select
			(draft ->> 'id')::uuid
		from
			games
		where
			draft ->> 'round' = '1');
select
	is (event #> '{roundEligibleTeams,3}',
		teams,
		'A manually scheduled destination keeps its entrants after a scoring correction')
from
	other_event,
	manual_field;
select
	is (event -> 'roundTies',
		'{}'::jsonb,
		'Frozen matchups do not request new tiebreakers')
from
	other_event;
select
	*
from
	finish ();
rollback;
