import "@mantine/core/styles.css";
import "@mantine/tiptap/styles.css";
import "@mantine/notifications/styles.css";

import { MantineProvider, Stack, Text, Title } from "@mantine/core";
import { Notifications } from "@mantine/notifications";
import { Redirect, Route, Switch } from "wouter";
import { AppBreadcrumbs } from "@/components/AppBreadcrumbs";
import { AdminLayout } from "@/components/AdminLayout/AdminLayout";
import { Dashboard } from "@/pages/Dashboard";
import { Schools, SchoolDetails } from "@/pages/schools/Schools";
import { Competitions } from "@/pages/competitions/Competitions";
import { Events, EventPage, LiveMatchPage } from "@/pages/events/Events";
import { Planner } from "@/pages/planner/Planner";
import { MatchupDetails } from "@/pages/competitions/MatchupDetails";
import { CompetitionEvent } from "@/pages/competitions/CompetitionEvent";
import { CompetitionDetails } from "@/pages/competitions/CompetitionDetails";
import { ManageTopics } from "@/pages/questions/ManageTopics";
import { QuestionBank } from "@/pages/questions/questions";
import { CreateQuestionPage, ExistingQuestionPage } from "@/pages/questions/QuestionPage";
import { ImportQuestionPage } from "@/pages/questions/ImportQuestion/ImportQuestionPage";
import { AdminAuth } from "@/auth/AdminAuth";

export default function App() {
  return (
    <MantineProvider>
      <AdminAuth>
        <AdminLayout>
          <Switch>
            <Route path="/" component={Dashboard} />
            <Route path="/schools" component={Schools} />
            <Route path="/schools/:id">
              {({ id }) => <SchoolDetails key={id} id={id} />}
            </Route>
            <Route path="/questions" component={QuestionBank} />
            <Route path="/questions/topics" component={ManageTopics} />
            <Route path="/questions/new">
              <CreateQuestionPage />
            </Route>
            <Route path="/questions/import/:step?">
              {({ step }) => <ImportQuestionPage step={step} />}
            </Route>
            <Route path="/questions/:id/:action?">
              {({ id, action }) => <ExistingQuestionPage id={id} action={action} />}
            </Route>
            <Route path="/competitions" component={Competitions} />
            <Route path="/events/:id/matchups/:matchId">
              {({ id, matchId }) => <LiveMatchPage eventId={id} matchId={matchId} />}
            </Route>
            <Route path="/events/:id/rounds/:round">
              {({ id, round }) => <EventPage eventId={id} roundNumber={round} />}
            </Route>
            <Route path="/events/:id?">
              {({ id }) => (id ? <EventPage eventId={id} /> : <Events />)}
            </Route>
            <Route path="/host/:id?">
              {({ id }) => <Redirect to={id ? `/events/${id}` : "/events"} replace />}
            </Route>
            <Route path="/judge-scripts/:id?">
              {({ id }) => <Planner itemId={id} />}
            </Route>
            <Route path="/planner/:id?">
              {({ id }) => (
                <Redirect
                  to={id ? `/judge-scripts/${encodeURIComponent(id)}` : "/judge-scripts"}
                  replace
                />
              )}
            </Route>
            <Route path="/competitions/:season/:slug/rounds/:round/matches/:match">
              {(params) => (
                <MatchupDetails
                  key={`${params.season}/${params.slug}/${params.round}/${params.match}`}
                  {...params}
                />
              )}
            </Route>
            <Route path="/competitions/:season/:slug">
              {({ season, slug }) => (
                <CompetitionEvent key={`${season}/${slug}`} season={season} slug={slug} />
              )}
            </Route>
            <Route path="/competitions/:season">
              {({ season }) => <CompetitionDetails season={season} />}
            </Route>
            <Route>
              <Stack>
                <AppBreadcrumbs current="Page not found" />
                <Title order={1}>Page not found</Title>
                <Text>The page you requested does not exist.</Text>
              </Stack>
            </Route>
          </Switch>
        </AdminLayout>

        <Notifications />
      </AdminAuth>
    </MantineProvider>
  );
}
