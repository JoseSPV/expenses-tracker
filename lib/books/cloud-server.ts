"use server";

import { isAllowedEmail } from "@/lib/session/allowlist";
import { createServerSupabase } from "@/lib/supabase/server";
import { supabaseEnv } from "@/lib/supabase/env";
import { BOOK_TABLES, keyColumn, type BookRows, type Change, type CloudProblem, type LoadResult, type SaveResult } from "./cloud-book";

/**
 * Server side of a signed-in book. The session cookie stays on the server (ADR-0014), so the
 * browser asks here and these functions call Supabase as the person. Row level security in the
 * database decides what they may read and write; nothing here uses a service key.
 */

/** PostgREST returns at most this many rows per request by default. */
const PAGE = 1000;
const MAX_CHANGES = 20_000;

async function signedInClient() {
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
function problemOf(error: { message?: string; code?: string } | null): CloudProblem {
  if (!error) return "unavailable";
  if (error.message && error.message in PROBLEMS) return PROBLEMS[error.message];
  if (error.code === "42501" || error.code === "PGRST301") return "forbidden";
  return "unavailable";
}

/** Opens the person's book (creating it the first time) and reads all its rows. */
export async function loadSignedInBook(defaultName: string): Promise<LoadResult> {
  try {
    const supabase = await signedInClient();
    if (!supabase) return { ok: false, reason: "needsSession" };
    const name = typeof defaultName === "string" ? defaultName.slice(0, 80) : "";
    const opened = await supabase.rpc("open_book", { p_default_name: name });
    if (opened.error || typeof opened.data !== "string") return { ok: false, reason: problemOf(opened.error) };
    const bookId = opened.data;

    const rows = {} as BookRows;
    for (const table of BOOK_TABLES) {
      rows[table] = [];
      for (let from = 0; ; from += PAGE) {
        const page = await supabase
          .from(table)
          .select("*")
          .eq("book_id", bookId)
          .order(keyColumn(table))
          .range(from, from + PAGE - 1);
        if (page.error) return { ok: false, reason: problemOf(page.error) };
        for (const { book_id: _book, updated_by: _by, updated_at: _at, ...row } of page.data as Record<string, unknown>[]) rows[table].push(row);
        if (page.data.length < PAGE) break;
      }
    }
    return { ok: true, bookId, rows };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

function isChangeList(value: unknown): value is Change[] {
  return (
    Array.isArray(value) &&
    value.length <= MAX_CHANGES &&
    value.every(
      (change) =>
        change !== null &&
        typeof change === "object" &&
        (BOOK_TABLES as readonly string[]).includes((change as Change).table) &&
        ["insert", "update", "delete"].includes((change as Change).op),
    )
  );
}

/** Applies row changes to one book, all or nothing. The database checks membership and versions. */
export async function saveSignedInChanges(bookId: string, changes: Change[], requireEmpty: boolean): Promise<SaveResult> {
  if (typeof bookId !== "string" || !/^[0-9a-f-]{36}$/i.test(bookId) || !isChangeList(changes)) return { ok: false, reason: "invalid" };
  try {
    const supabase = await signedInClient();
    if (!supabase) return { ok: false, reason: "needsSession" };
    const { error } = await supabase.rpc("apply_book_changes", {
      p_book_id: bookId,
      p_changes: changes,
      p_require_empty: requireEmpty === true,
    });
    return error ? { ok: false, reason: problemOf(error) } : { ok: true };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
