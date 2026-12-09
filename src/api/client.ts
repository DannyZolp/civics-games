import { createClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL?.trim();
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();

export const supabase =
  url && key && URL.canParse(url) && /^https?:\/\//i.test(url)
    ? createClient(url, key)
    : null;

export function database() {
  if (!supabase) throw new Error("Configure Supabase to access the workspace.");
  return supabase;
}

export async function result<T>(
  request: PromiseLike<{ data: T; error: { message: string } | null }>,
) {
  const { data, error } = await request;
  if (error) throw new Error(error.message);
  return data;
}
