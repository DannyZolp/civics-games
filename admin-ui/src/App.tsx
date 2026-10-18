import "@mantine/core/styles.css";

import { MantineProvider, Stack, Text, Title } from "@mantine/core";
import { Link, Route, Switch } from "wouter";
import { AdminLayout } from "./components/AdminLayout/AdminLayout";

export default function App() {
  return (
    <MantineProvider>
      <AdminLayout>
        <Switch>
          <Route path="/">
            <Title order={1}>Dashboard</Title>
          </Route>
          <Route>
            <Stack>
              <Title order={1}>Page not found</Title>
              <Text>The page you requested does not exist.</Text>
              <Link href="/">Return home</Link>
            </Stack>
          </Route>
        </Switch>
      </AdminLayout>
    </MantineProvider>
  );
}
