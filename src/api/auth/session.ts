import type { AuthChangeEvent, Session } from "@supabase/supabase-js";
import { database, supabase } from "../client";

export const authConfigured = Boolean(supabase);
export function signInWithPassword(email: string, password: string) {
  return database().auth.signInWithPassword({ email, password });
}
export function watchSession(
  callback: (event: AuthChangeEvent, session: Session | null) => void,
) {
  const {
    data: { subscription },
  } = database().auth.onAuthStateChange(callback);
  return () => subscription.unsubscribe();
}
export function signOutLocally() {
  return database().auth.signOut({ scope: "local" });
}
