import { userManager } from "@/auth/oidc";

/** Call the same-origin API with an access token. Paths start with /, e.g. /questions. */
export async function apiFetch(
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const url = new URL(`/api${path}`, window.location.origin);

  if (
    !path.startsWith("/") ||
    url.origin !== window.location.origin ||
    !url.pathname.startsWith("/api/")
  ) {
    throw new Error("API requests must stay under /api/ on this origin.");
  }

  const user = await userManager?.getUser();

  if (!user || user.expired || !user.access_token) {
    throw new Error("Your session has expired. Please sign in again.");
  }

  const headers = new Headers(init.headers);

  headers.set("Authorization", `Bearer ${user.access_token}`);

  const response = await fetch(url, {
    ...init,
    headers,
    credentials: "omit",
    // Do not forward credentials or replay mutations through redirects.
    redirect: "error",
  });

  if (response.status === 401) {
    const current = await userManager?.getUser();

    if (current?.access_token === user.access_token) {
      await userManager?.removeUser();
    }
  }
  return response;
}
