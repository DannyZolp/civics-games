import "@mantine/core/styles.css";
import "@mantine/tiptap/styles.css";

import { MantineProvider, Stack, Text, Title } from "@mantine/core";
import { ModalsProvider } from "@mantine/modals";
import { Link, Route, Switch } from "wouter";
import { AdminLayout } from "./components/AdminLayout/AdminLayout";
import { QuestionBank } from "./pages/questions";
import { AdminAuth } from "./auth/AdminAuth";

export default function App() {
  return (
    <MantineProvider>
      <AdminAuth>
        <ModalsProvider>
          <AdminLayout>
            <Switch>
              <Route path="/">
                <Title order={1}>Dashboard</Title>
              </Route>
              <Route path="/questions" component={QuestionBank} />
              <Route>
                <Stack>
                  <Title order={1}>Page not found</Title>
                  <Text>The page you requested does not exist.</Text>
                  <Link href="/">Return home</Link>
                </Stack>
              </Route>
            </Switch>
          </AdminLayout>
        </ModalsProvider>
      </AdminAuth>
    </MantineProvider>
  );
}
