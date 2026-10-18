import "@mantine/core/styles.css";

import { Container, MantineProvider, Stack, Text, Title } from "@mantine/core";
import { Link, Route, Switch } from "wouter";

export default function App() {
  return (
    <MantineProvider>
      <Container component="main" py="xl">
        <Switch>
          <Route path="/">
            <Title order={1}>Civics Games Admin</Title>
          </Route>
          <Route>
            <Stack>
              <Title order={1}>Page not found</Title>
              <Text>The page you requested does not exist.</Text>
              <Link href="/">Return home</Link>
            </Stack>
          </Route>
        </Switch>
      </Container>
    </MantineProvider>
  );
}
