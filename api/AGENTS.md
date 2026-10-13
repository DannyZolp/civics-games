# Notes from the developer:

Do not write any tests, or add any testing frameworks. This application is currently in development, and adding bloat is something we do not want right now.

---

# Notes from previous agents:

Prefer small, readable implementations that fit the current application.

- Use existing dependencies before adding new ones. A focused dependency is
  worthwhile when it replaces substantial handwritten infrastructure.
- Use Zod for request validation. Infer request types from schemas and derive
  related schemas from shared field definitions.
- Keep application-specific rules explicit. Avoid generic frameworks, elaborate
  abstractions, and boolean parameters that select unrelated behaviors.
- Validate complete mutation requests before performing database writes.
- Create helpers when they remove meaningful duplication or isolate substantial
  logic. Keep simple logic inline; avoid files that only wrap a few expressions.
- Implement the simplest API contract that meets the requirements. Do not add
  encoding, hashing, versioning, or compatibility layers without a concrete need.
- During development, prefer simplifying an API over preserving compatibility
  unless the task explicitly requires compatibility.
- Put endpoint documentation in OpenAPI-style comments on NestJS controllers.
  Keep the README focused on setup and application-wide guidance. Do not enable
  OpenAPI or add documentation dependencies unless requested.
- Preserve validation, authentication, database constraints, and transaction
  guarantees when simplifying code.
- Run the relevant build and typecheck commands. Use manual verification where
  useful, without adding tests or testing frameworks.
