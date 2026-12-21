import { BOOK_TABLES, keyColumn, type BookRows, type BookTable, type LoadResult, type Row } from "./cloud-book";
import { problemOf, signedInClient, UUID } from "./server-session";
import { parseBooks, parseInvites, type BookSummary, type BooksResult, type InviteForMe } from "./shared-books";

/**
 * Reads of a signed-in book, served by the Route Handlers under `app/api/`. Next.js sends Server
 * Actions one at a time per browser tab, so a read made through one waits behind every other read
 * and save. A plain GET does not: the book, the list of books and the saves travel side by side.
 * Server code only. Row level security decides what the person may read, as in the Server Functions.
 */

/** PostgREST returns at most this many rows per request by default. */
const PAGE = 1000;

type Client = NonNullable<Awaited<ReturnType<typeof signedInClient>>>;
type Problem = { error: { message?: string; code?: string } };

/** All rows of one table, in pages. The first page is asked for with every other table at once. */
async function readTable(supabase: Client, bookId: string, table: BookTable): Promise<Row[] | Problem> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    const page = await supabase
      .from(table)
      .select("*")
      .eq("book_id", bookId)
      .order(keyColumn(table))
      .range(from, from + PAGE - 1);
    if (page.error) return { error: page.error };
    for (const { book_id: _book, updated_by: _by, updated_at: _at, ...row } of page.data as Record<string, unknown>[]) rows.push(row);
    if (page.data.length < PAGE) return rows;
  }
}

/**
 * Opens one of the person's books (creating the first one the first time) and reads all its rows.
 * `bookId` asks for a given book; the server opens another one if the person is no longer in it.
 */
export async function readSignedInBook(defaultName: string, bookId?: string): Promise<LoadResult> {
  try {
    const supabase = await signedInClient();
    if (!supabase) return { ok: false, reason: "needsSession" };
    const name = defaultName.slice(0, 80);
    const wanted = bookId && UUID.test(bookId) ? bookId : null;
    const opened = await supabase.rpc("open_book", { p_default_name: name, p_book_id: wanted });
    if (opened.error || typeof opened.data !== "string") return { ok: false, reason: problemOf(opened.error) };
    const openedId = opened.data;

    const tables = await Promise.all(BOOK_TABLES.map((table) => readTable(supabase, openedId, table)));
    const rows = {} as BookRows;
    for (const [index, table] of BOOK_TABLES.entries()) {
      const result = tables[index];
      if (!Array.isArray(result)) return { ok: false, reason: problemOf(result.error) };
      rows[table] = result;
    }
    return { ok: true, bookId: openedId, rows };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}

export interface BooksOverview {
  books: BooksResult<BookSummary[]>;
  invites: BooksResult<InviteForMe[]>;
}

/** The person's books and the invitations addressed to them, asked for together. */
export async function readBooksOverview(): Promise<BooksOverview> {
  const unavailable = { ok: false, reason: "unavailable" } as const;
  try {
    const supabase = await signedInClient();
    if (!supabase) return { books: { ok: false, reason: "needsSession" }, invites: { ok: false, reason: "needsSession" } };
    const [books, invites] = await Promise.all([supabase.rpc("my_books"), supabase.rpc("my_invites")]);
    return {
      books: books.error ? { ok: false, reason: problemOf(books.error) } : { ok: true, value: parseBooks(books.data) },
      invites: invites.error ? { ok: false, reason: problemOf(invites.error) } : { ok: true, value: parseInvites(invites.data) },
    };
  } catch {
    return { books: unavailable, invites: unavailable };
  }
}
