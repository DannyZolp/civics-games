import { AuthenticationModule } from "@nestjs/authentication";
import { Module } from "@nestjs/common";
import { OidcBearerProvider } from "./oidc-bearer.provider.js";

@Module({
  imports: [AuthenticationModule.forRoot()],
  providers: [OidcBearerProvider],
})
export class AuthModule {}
