"use server";

import { BOOK_TABLES, type Change, type SaveResult } from "./cloud-book";
import { problemOf, signedInClient, UUID } from "./server-session";

/**
 * Saving a signed-in book. Reading it goes through `app/api/book` (see `book-reads.ts`).
 * Server side of a signed-in book. The session cookie stays on the server (ADR-0014), so the
 * browser asks here and these functions call Supabase as the person. Row level security in the
 * database decides what they may read and write; nothing here uses a service key.
 */

const MAX_CHANGES = 20_000;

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
  if (typeof bookId !== "string" || !UUID.test(bookId) || !isChangeList(changes)) return { ok: false, reason: "invalid" };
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
