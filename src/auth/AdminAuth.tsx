import { Fragment, useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  Alert,
  Button,
  Container,
  Loader,
  Paper,
  PasswordInput,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import type { Session } from "@supabase/supabase-js";
import { Redirect, useLocation } from "wouter";
import { useHistoryState } from "wouter/use-browser-location";
import {
  authConfigured,
  signInWithPassword,
  signOutLocally,
  watchSession,
} from "@/api/auth/session";

function SignInScreen({ checkingSession }: { checkingSession: boolean }) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!authConfigured || submitting) return;

    const fields = new FormData(event.currentTarget);
    setError("");
    setSubmitting(true);
    try {
      const result = await signInWithPassword(
        String(fields.get("email")).trim(),
        String(fields.get("password")),
      );
      if (result.error) setError(result.error.message);
    } catch {
      setError("Could not reach the sign-in service. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Container size="xs" py="xl">
      <Paper withBorder radius="md" p="xl">
        <Stack>
          <Title order={1} size="h2">
            Wisconsin Civics Games
          </Title>
          <Text c="dimmed">Administration</Text>
          {!authConfigured ? (
            <Alert color="red" title="Sign-in is not configured">
              Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY for this app.
            </Alert>
          ) : checkingSession ? (
            <Stack role="status">
              <Loader aria-hidden="true" />
              <Text>Checking your session…</Text>
            </Stack>
          ) : (
            <form method="post" onSubmit={signIn}>
              <Stack>
                {error && (
                  <Alert role="alert" color="red" title="Sign-in failed">
                    {error}
                  </Alert>
                )}
                <TextInput
                  label="Email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  required
                />
                <PasswordInput
                  label="Password"
                  name="password"
                  autoComplete="current-password"
                  required
                />
                <Button type="submit" loading={submitting}>
                  Sign in
                </Button>
              </Stack>
            </form>
          )}
        </Stack>
      </Paper>
    </Container>
  );
}

export function AdminAuth({ children }: { children: ReactNode }) {
  const [path, navigate] = useLocation();
  const historyState = useHistoryState<{ returnTo?: string } | null>();
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    if (!authConfigured) return;
    return watchSession((event, currentSession) => {
      setSession(currentSession);
      if (event === "SIGNED_OUT") navigate("/sign-in", { replace: true });
    });
  }, [navigate]);

  if (authConfigured && session === undefined) return <SignInScreen checkingSession />;
  const atSignIn = path === "/sign-in" || path === "/sign-in/";
  if (!session) {
    if (atSignIn) return <SignInScreen checkingSession={false} />;
    const { pathname, search, hash } = window.location;
    return (
      <Redirect to="/sign-in" replace state={{ returnTo: pathname + search + hash }} />
    );
  }
  if (atSignIn) {
    const returnTo = historyState?.returnTo;
    const localPath = typeof returnTo === "string" && /^\/(?![/\\])/.test(returnTo);
    return <Redirect to={localPath ? returnTo : "/"} replace />;
  }
  return <Fragment key={session.user.id}>{children}</Fragment>;
}

export function AccountActions() {
  const [busy, setBusy] = useState(false);

  async function signOut() {
    if (!authConfigured || busy) return;
    setBusy(true);
    try {
      const { error } = await signOutLocally();
      if (error) throw error;
    } catch {
      notifications.show({
        color: "red",
        title: "Sign-out failed",
        message: "Please try signing out again.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button onClick={signOut} loading={busy} variant="subtle" size="compact-sm">
      Sign out
    </Button>
  );
}
