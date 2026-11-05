import type { SigninState } from "@/types/auth";
import { UserManager, WebStorageStateStore, type User } from "oidc-client-ts";

export const signinPath = "/auth/callback";
export const signoutPath = "/auth/logout";

// Share one manager across React StrictMode mounts and API requests.
export let userManager: UserManager | undefined;
export let configurationError: string | undefined;

try {
  const authority = import.meta.env.VITE_OIDC_AUTHORITY?.trim();
  const clientId = import.meta.env.VITE_OIDC_CLIENT_ID?.trim();
  if (!authority || !clientId) {
    throw new Error(
      "Set VITE_OIDC_AUTHORITY and VITE_OIDC_CLIENT_ID in admin-ui/.env.local.",
    );
  }

  const audience = import.meta.env.VITE_OIDC_AUDIENCE?.trim();
  userManager = new UserManager({
    authority,
    client_id: clientId,
    redirect_uri: `${window.location.origin}${signinPath}`,
    post_logout_redirect_uri: `${window.location.origin}${signoutPath}`,
    scope: import.meta.env.VITE_OIDC_SCOPE?.trim() || "openid profile email",
    extraQueryParams: audience ? { audience } : undefined,
    // User storage is sessionStorage by default; pending state defaults to localStorage.
    stateStore: new WebStorageStateStore({ store: window.sessionStorage }),
  });
} catch (error) {
  configurationError =
    error instanceof Error ? error.message : "Unable to configure sign-in.";
}

export function returnPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/")) return "/";
  try {
    const url = new URL(value, window.location.origin);
    if (
      url.origin !== window.location.origin ||
      url.pathname.startsWith("/auth/")
    )
      return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}

export function onSigninCallback(user: User | undefined) {
  // Silent callbacks notify the parent window; only redirect a completed login.
  if (!user) return;
  const state = user.state as SigninState | undefined;
  window.history.replaceState({}, document.title, returnPath(state?.returnTo));
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export function onSignoutCallback() {
  window.history.replaceState({}, document.title, "/");
  window.dispatchEvent(new PopStateEvent("popstate"));
}
