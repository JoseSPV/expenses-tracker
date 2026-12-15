import { isAllowedEmail } from "@/lib/session/allowlist";
import { createServerSupabase } from "@/lib/supabase/server";
import { supabaseEnv } from "@/lib/supabase/env";
import type { CloudProblem } from "./cloud-book";

/** Shared by the Server Functions that call Supabase as the signed-in person. Server code only. */

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function signedInClient() {
  if (!supabaseEnv()) return null;
  const supabase = await createServerSupabase();
  const { data, error } = await supabase.auth.getClaims();
  const email = data?.claims && typeof data.claims.email === "string" ? data.claims.email : "";
  if (error || !email || !isAllowedEmail(email, process.env.ALLOWED_GOOGLE_EMAILS)) return null;
  return supabase;
}

const PROBLEMS: Record<string, CloudProblem> = {
  conflict: "conflict",
  not_found: "notFound",
  forbidden: "forbidden",
  invalid: "invalid",
  not_empty: "notEmpty",
  full: "full",
};

/** Database errors become the spec's codes. Anything else counts as the service not answering. */
export function problemOf(error: { message?: string; code?: string } | null): CloudProblem {
  if (!error) return "unavailable";
  if (error.message && error.message in PROBLEMS) return PROBLEMS[error.message];
  if (error.code === "42501" || error.code === "PGRST301") return "forbidden";
  return "unavailable";
}

