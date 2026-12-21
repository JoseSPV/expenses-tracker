"use server";

import { BOOK_TABLES, keyColumn, type BookRows, type Change, type LoadResult, type MovementsResult, type Row, type SaveResult } from "./cloud-book";
import { problemOf, signedInClient, UUID } from "./server-session";

/**
 * Server side of a signed-in book. The session cookie stays on the server (ADR-0014), so the
 * browser asks here and these functions call Supabase as the person. Row level security in the
 * database decides what they may read and write; nothing here uses a service key.
 */

/** PostgREST returns at most this many rows per request by default. */
const PAGE = 1000;
const MAX_CHANGES = 20_000;

/**
 * Opens one of the person's books (creating the first one the first time) and reads all its rows.
 * `bookId` asks for a given book; the server opens another one if the person is no longer in it.
 */
export async function loadSignedInBook(defaultName: string, bookId?: string): Promise<LoadResult> {
  try {
    const supabase = await signedInClient();
    if (!supabase) return { ok: false, reason: "needsSession" };
    const name = typeof defaultName === "string" ? defaultName.slice(0, 80) : "";
    const wanted = typeof bookId === "string" && UUID.test(bookId) ? bookId : null;
    const opened = await supabase.rpc("open_book", { p_default_name: name, p_book_id: wanted });
    if (opened.error || typeof opened.data !== "string") return { ok: false, reason: problemOf(opened.error) };
    const openedId = opened.data;

    const rows = {} as BookRows;
    for (const table of BOOK_TABLES) {
      rows[table] = [];
      for (let from = 0; ; from += PAGE) {
        const page = await supabase
          .from(table)
          .select("*")
          .eq("book_id", openedId)
          .order(keyColumn(table))
          .range(from, from + PAGE - 1);
        if (page.error) return { ok: false, reason: problemOf(page.error) };
        for (const { book_id: _book, updated_by: _by, updated_at: _at, ...row } of page.data as Record<string, unknown>[]) rows[table].push(row);
        if (page.data.length < PAGE) break;
      }
    }
    return { ok: true, bookId: openedId, rows };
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

/**
 * Reads the categories and movements of another of the person's books, to copy from it,
 * without opening it. Row level security returns nothing of a book they are not in.
 */
export async function readBookMovements(bookId: string): Promise<MovementsResult> {
  if (typeof bookId !== "string" || !UUID.test(bookId)) return { ok: false, reason: "invalid" };
  try {
    const supabase = await signedInClient();
    if (!supabase) return { ok: false, reason: "needsSession" };
    const member = await supabase.rpc("is_book_member", { p_book_id: bookId });
    if (member.error) return { ok: false, reason: problemOf(member.error) };
    if (member.data !== true) return { ok: false, reason: "forbidden" };
    const read = async (table: "categories" | "transactions"): Promise<Row[] | null> => {
      const rows: Row[] = [];
      for (let from = 0; ; from += PAGE) {
        const page = await supabase.from(table).select("*").eq("book_id", bookId).order("id").range(from, from + PAGE - 1);
        if (page.error) return null;
        for (const { book_id: _book, updated_by: _by, updated_at: _at, ...row } of page.data as Record<string, unknown>[]) rows.push(row);
        if (page.data.length < PAGE) return rows;
      }
    };
    const [categories, transactions] = await Promise.all([read("categories"), read("transactions")]);
    if (!categories || !transactions) return { ok: false, reason: "unavailable" };
    return { ok: true, categories, transactions };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
