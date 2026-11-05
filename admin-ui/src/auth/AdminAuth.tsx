import type { AdminAuthProps } from "@/types/auth";
import { useEffect } from "react";
import {
  Alert,
  Button,
  Container,
  Loader,
  Paper,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { AuthProvider, useAuth } from "react-oidc-context";
import {
  configurationError,
  onSigninCallback,
  onSignoutCallback,
  returnPath,
  signinPath,
  signoutPath,
  userManager,
} from "@/auth/oidc";

function AuthScreen({ children }: AdminAuthProps) {
  return (
    <Container size="xs" py="xl">
      <Paper withBorder radius="md" p="xl">
        <Stack>
          <Title order={1} size="h2">
            Wisconsin Civics Games
          </Title>
          <Text c="dimmed">Administration</Text>
          {children}
        </Stack>
      </Paper>
    </Container>
  );
}

function RequireSignIn({ children }: AdminAuthProps) {
  const auth = useAuth();
  const { events, removeUser, error } = auth;

  useEffect(() => {
    // react-oidc-context does not itself clear the user on token expiration.
    return events.addAccessTokenExpired(() => {
      void removeUser();
    });
  }, [events, removeUser]);

  useEffect(() => {
    if (error && [signinPath, signoutPath].includes(window.location.pathname)) {
      window.history.replaceState({}, document.title, "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    }
  }, [error]);

  if (auth.isLoading) {
    return (
      <AuthScreen>
        <Loader aria-label="Signing in" />
        <Text>Checking your session…</Text>
      </AuthScreen>
    );
  }

  if (auth.isAuthenticated && auth.user && !auth.user.expired) {
    return <>{children}</>;
  }

  return (
    <AuthScreen>
      {auth.error && (
        <Alert
          color="red"
          title={
            auth.error.source === "signoutRedirect"
              ? "Provider sign-out failed"
              : "Sign-in failed"
          }
        >
          {auth.error.source === "signoutRedirect"
            ? "You are signed out of this app, but your identity provider session may still be active."
            : "Unable to complete authentication. Please try signing in again."}
        </Alert>
      )}
      <Text>Sign in with your organization account to continue.</Text>
      <Button
        onClick={() => {
          const returnTo = returnPath(
            `${window.location.pathname}${window.location.search}${window.location.hash}`,
          );
          // Remove callback credentials even when the provider rejected sign-in.
          window.history.replaceState({}, document.title, returnTo);
          void auth.signinRedirect({
            state: { returnTo },
            nonce: crypto.randomUUID(),
          });
        }}
      >
        Sign in
      </Button>
    </AuthScreen>
  );
}

export function AdminAuth({ children }: AdminAuthProps) {
  if (!userManager) {
    return (
      <AuthScreen>
        <Alert color="red" title="Sign-in is not configured">
          {configurationError}
        </Alert>
      </AuthScreen>
    );
  }

  return (
    <AuthProvider
      userManager={userManager}
      skipSigninCallback={window.location.pathname !== signinPath}
      onSigninCallback={onSigninCallback}
      matchSignoutCallback={() => window.location.pathname === signoutPath}
      onSignoutCallback={onSignoutCallback}
    >
      <RequireSignIn>{children}</RequireSignIn>
    </AuthProvider>
  );
}

export function AccountActions() {
  const auth = useAuth();
  return (
    <Button
      variant="subtle"
      size="compact-sm"
      onClick={() => void auth.signoutRedirect({ state: {} })}
    >
      Sign out
    </Button>
  );
}
