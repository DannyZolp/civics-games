import type { JwtClaims } from "@nestjs/authentication";

export interface OidcUser extends JwtClaims {
  iss: string;
  sub: string;
}

declare module "@nestjs/authentication" {
  interface AuthenticationTypes {
    user: OidcUser;
    session: JwtClaims;
  }
}
