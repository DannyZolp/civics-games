# API authentication

The client signs in with its identity provider using authorization code + PKCE,
then sends the resulting JWT **access token** on API requests:

```http
Authorization: Bearer <access-token>
```

Configure `OIDC_ISSUER`, `OIDC_AUDIENCE`, and `OIDC_JWKS_URI` using
[.env.example](.env.example). Copy the exact issuer and `jwks_uri` from your
provider's OpenID Connect discovery document. Set the audience to the resource
identifier for this API, distinct from the browser client's ID-token audience.
The provider must issue JWT access tokens for that audience; opaque tokens need
introspection and are not supported here. No client secret is needed.

The server reads its environment at startup and fails if a required setting is
missing. To use an `api/.env` file locally, run from the repository root:

```sh
cp api/.env.example api/.env
# Fill in your provider's values, OPENAI_API_KEY, and OPENAI_QUESTION_IMPORT_MODEL before starting.
docker compose up -d postgres
pnpm --filter api start:dev --env-file .env
```

Nest's `@nestjs/authentication` global guard protects every controller route by
default. Its JWKS verifier caches public keys and refreshes them for key rotation,
accepts RS256/ES256 signatures, checks issuer and audience, requires expiration
and a nonempty subject, and validates expiration, not-before, and issued-at claims
with 30 seconds of clock tolerance. Missing or invalid credentials return 401 with
a `WWW-Authenticate` bearer challenge. JWKS URLs must use HTTPS, except localhost
HTTP for development. Set `OIDC_TOKEN_TYPE` (for example, `at+jwt`) to also require
your provider's access-token `typ` header.

Controllers can read the verified claims through the built-in decorators:

```ts
import { CurrentUser, Public } from "@nestjs/authentication";
import { Controller, Get } from "@nestjs/common";
import type { OidcUser } from "./auth/oidc-user.js";

@Controller()
export class ExampleController {
  @Get("me")
  me(@CurrentUser() user: OidcUser) {
    return { issuer: user.iss, subject: user.sub };
  }

  @Public()
  @Get("health")
  health() {
    return { status: "ok" };
  }
}
```

Use the `(iss, sub)` pair as the external identity. These are verified token
claims; mapping identities to database users and enforcing application
permissions remain separate application concerns. Login redirects, callbacks,
token exchange, and refresh stay with the client and identity provider.

# Database

Set `DATABASE_URL` in the API environment. The example URL connects to the
PostgreSQL service in the repository's `compose.yaml`. The API checks the
connection before listening and closes the connection pool during shutdown.

`DatabaseModule` provides a shared `DatabaseService` throughout the application.
Inject it into a service and use its typed `db` client with schemas from the
`database` workspace package:

```ts
import { Injectable } from "@nestjs/common";
import { player } from "database";
import { DatabaseService } from "./database/database.service.js";

@Injectable()
export class PlayersService {
  constructor(private readonly database: DatabaseService) {}

  findAll() {
    return this.database.db.select().from(player);
  }
}
```

The API's build, start, development, and typecheck scripts compile the database
workspace first so its JavaScript and type declarations are available. Restart
development mode after changing a schema to rebuild the database package.
This integration does not create tables or run migrations automatically.

Run migrations using `DATABASE_URL` from the environment or `api/.env`:

```sh
pnpm --filter api migrate
```

After changing the database schema, generate and review the SQL before applying it:

```sh
pnpm --filter api migrate:generate --name describe_change
pnpm --filter api migrate
```

Migration files live in `api/migrations`. The initial migration creates the schema
in an empty database; an existing schema needs to be baselined before using it.

# OpenAI

Set `OPENAI_API_KEY` in the API environment. The server requires a nonempty key
at startup; the key is only verified by OpenAI when making an API request.
Also set `OPENAI_QUESTION_IMPORT_MODEL` to a model supporting Structured Outputs
through the Responses API. This setting is required at startup and has no
fallback. Model availability is checked by OpenAI when an import is requested.

`AiModule` provides one shared instance of the official `openai` SDK. Inject it
into controllers or services registered in `AiModule`:

```ts
import { Injectable } from "@nestjs/common";
import OpenAI from "openai";

@Injectable()
export class AiService {
  constructor(private readonly openai: OpenAI) {}

  generate(model: string, input: string) {
    return this.openai.responses.create({ model, input });
  }
}
```

Other modules can import `AiModule` to inject the same client. Choose models and
request options in each endpoint or service. SDK usage is covered in the
[official OpenAI documentation](https://developers.openai.com/api/docs/libraries).
