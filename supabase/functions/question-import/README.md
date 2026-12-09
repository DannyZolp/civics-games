# Question Bank import

The Question Bank calls this function for each CSV record or pasted question. It verifies the Supabase user, reads categories with that user's permissions, and sends the source and category choices to the OpenAI Responses API. The reviewer can edit the resulting draft before saving it.

For local development, copy `supabase/functions/.env.example` to `supabase/functions/.env` and set your OpenAI project key and model. Run this command from the repository root while local Supabase is running.

```sh
supabase functions serve --env-file supabase/functions/.env
```

For a linked hosted project, configure the same two Edge Function secrets and deploy the function.

```sh
supabase secrets set --env-file supabase/functions/.env
supabase functions deploy question-import
```

Judge script imports call `parse-judge-script` to extract ordered normal and backup questions, then call `question-import` to prepare each question for review. Reviewers can choose a matching bank question or edit a new one. Saving creates the plan, its ordered question links, and any new bank records together.

The Judge Scripts library calls `script-import` for PDF and DOCX uploads. It uses the same key and model by default. Set `OPENAI_SCRIPT_IMPORT_MODEL` to override the model. For hosted document imports, also run `supabase functions deploy script-import`. [OpenAI file input requirements](https://developers.openai.com/api/docs/guides/file-inputs)
