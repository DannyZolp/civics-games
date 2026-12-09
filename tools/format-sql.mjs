import { execFileSync } from "node:child_process";
import { globSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const mode = process.argv[2];
if (mode !== "--write" && mode !== "--check") {
  throw new Error("Usage: node tools/format-sql.mjs --write|--check");
}

// Use the Perl CLI shipped in the pinned package without its postinstall download.
const formatter = createRequire(import.meta.url).resolve(
  "pg-formatter/src/pg-formatter/pg_format",
);
const options = [
  "--no-rcfile",
  "--no-extra-line",
  "--tabs",
  "--keyword-case",
  "0",
  "--type-case",
  "0",
  "--function-case",
  "0",
  "--redundant-parenthesis",
];

for (const file of globSync([
  "supabase/migrations/**/*.sql",
  "supabase/tests/**/*.sql",
]).sort()) {
  const original = readFileSync(file, "utf8");
  const formatted = execFileSync("perl", [formatter, ...options, "-"], {
    input: original,
    encoding: "utf8",
  });
  if (original === formatted) continue;
  console.log(file);
  if (mode === "--check") process.exitCode = 1;
  else writeFileSync(file, formatted);
}
