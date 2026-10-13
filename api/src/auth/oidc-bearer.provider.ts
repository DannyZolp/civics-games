import {
  AuthenticationRegistry,
  JwtBearerProvider,
  type JwtClaims,
} from "@nestjs/authentication";
import { Injectable } from "@nestjs/common";
import type { OidcUser } from "./oidc-user.js";

@Injectable()
export class OidcBearerProvider extends JwtBearerProvider<OidcUser> {
  constructor(registry: AuthenticationRegistry) {
    super({
      issuer: requiredEnv("OIDC_ISSUER"),
      audience: requiredEnv("OIDC_AUDIENCE"),
      jwks: requiredEnv("OIDC_JWKS_URI"),
      algorithms: ["RS256", "ES256"],
      required: ["exp", "sub"],
      clockTolerance: "30s",
    });
    registry.registerProvider(this);
  }

  override validate(claims: JwtClaims): OidcUser | null {
    // These claims have already passed signature, issuer and audience checks.
    if (
      typeof claims.iss !== "string" ||
      typeof claims.sub !== "string" ||
      claims.sub.trim().length === 0
    ) {
      return null;
    }

    return { ...claims, iss: claims.iss, sub: claims.sub };
  }
}

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is required for OIDC token verification`);
  }
  return value;
}
