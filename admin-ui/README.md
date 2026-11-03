# Admin UI

```sh
cp admin-ui/.env.example admin-ui/.env.local
# Set the provider values, then run from the repository root:
pnpm --filter admin-ui dev
```

Register a **public SPA client** with the identity provider, with authorization
code flow and PKCE S256 enabled and no client secret. Set `VITE_OIDC_AUTHORITY`
to its exact HTTPS issuer (HTTP is only for local development) and `VITE_OIDC_CLIENT_ID`
to the SPA client ID. Every `VITE_` variable is public and bundled into the app.
Restart Vite after changing the environment; production values are set at build time.

Register these URLs for the default development origin:

- Sign-in / silent-renew redirect: `http://localhost:5173/auth/callback`
- Post-logout redirect: `http://localhost:5173/auth/logout`
- Allowed web origin (CORS): `http://localhost:5173`

Use the equivalent HTTPS origin in production. The host must serve `index.html`
for client-side routes, including both auth callback paths, and proxy `/api/*`
to the API without the `/api` prefix (as the Vite development proxy does).
The provider's discovery, token, and optional revocation endpoints must support
browser requests from the UI origin.

The provider must issue JWT **access tokens** accepted by the API's
`OIDC_ISSUER` and `OIDC_AUDIENCE`. Depending on the provider, select the API using
`VITE_OIDC_AUDIENCE` (the `audience` authorization parameter),
API-specific scopes in `VITE_OIDC_SCOPE`, or a
provider-side audience mapper. The API audience is distinct from the SPA client ID.
Keep `openid` in the scopes. Add `offline_access` only if the provider supports
issuing refresh tokens to this public client; enable refresh-token rotation there.

Authentication uses [oidc-client-ts](https://authts.github.io/oidc-client-ts/)
and [react-oidc-context](https://github.com/authts/react-oidc-context).
The configuration uses the library defaults for authorization code + PKCE,
automatic renewal, session-based user storage, and the silent callback URL.
The library handles discovery, PKCE, request state, nonce checks, token exchange,
and renewal. Tokens and pending login state live in per-tab `sessionStorage`.
Sign-in restores the original local route and removes callback parameters.
Automatic renewal uses a refresh token when supplied, otherwise a silent iframe
(subject to provider framing and browser cookie restrictions). If renewal fails,
the UI requires sign-in when the access token expires. Sign-out uses the provider's
end-session endpoint. The local session is cleared even if that endpoint is
unavailable; the sign-in screen explains that the provider session may still be active.

Use `apiFetch` from `src/auth/api.ts` for API calls:

```ts
const response = await apiFetch("/questions", { signal: controller.signal });
if (!response.ok) throw new Error("Unable to load questions.");
const questions = await response.json();
```

It attaches the access token, rejects expired sessions and off-API paths, and
clears the current session on 401 without replaying the request.
The UI gate does not grant admin permissions: authorization remains the API's job.

The question bank uses `/questions` and `/categories` for browsing and mutations.
Nonempty searches use `/questions/search` with `q`, `limit`, and `offset`; results
remain in relevance order and pagination uses the index's estimated total hits.
Difficulty sorting is available when browsing with an empty search, which uses
`X-Next-Cursor` pagination. The UI does not filter or sort questions locally.
Changing the search or page size resets pagination. Successful mutations
reload the first page with the current search, so a saved question may not appear
if it does not match that search.

Create and edit share the answer-logic form; duplicates get new answer-part IDs
and start private. Categories created in the form are saved immediately, even if
the question is later canceled. Import accepts Markdown for one question or a CSV
with column headers in the first row and one question per subsequent row. Column
names are passed to AI, so no fixed schema is required. For example:

```csv
Question,Answer,Category
What is the supreme law of the land?,The Constitution,Government
```

Uploading a CSV replaces the Markdown input with an import progress bar and a
Start button. Start submits the first three rows to `/ai/question-import`, each
with its headers. While the current question is reviewed, the queue prepares up
to three upcoming questions. Reviews stay in CSV order, regardless of request
completion order. Each draft uses the normal editable form and displays AI
annotations as Mantine field errors beside the corresponding inputs. Annotations
remain visible alongside validation errors and do not independently block saving.
Questions can be skipped during preparation, after a preparation failure, or
during review. Skipping cancels that row's pending AI request and advances the
queue without saving. Progress counts processed rows and reports imported and
skipped totals separately. Preparation failures can be retried without repeating
successful requests, and save failures preserve edits. Closing the modal cancels
pending AI requests and discards unsaved drafts; questions already saved remain
imported. The bank refreshes on close.
