import type { BooksOverview } from "./book-reads";
import type { LoadResult } from "./cloud-book";

/** Browser side of `app/api/book` and `app/api/books`. A failed request reads as "unavailable". */

async function getJson<T>(path: string, fallback: T): Promise<T> {
  try {
    const response = await fetch(path, { cache: "no-store", credentials: "same-origin" });
    return response.ok ? ((await response.json()) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function fetchSignedInBook(defaultName: string, bookId?: string): Promise<LoadResult> {
  const query = new URLSearchParams({ name: defaultName });
  if (bookId) query.set("id", bookId);
  return getJson(`/api/book?${query}`, { ok: false, reason: "unavailable" });
}

export function fetchBooksOverview(): Promise<BooksOverview> {
  const unavailable = { ok: false, reason: "unavailable" } as const;
  return getJson("/api/books", { books: unavailable, invites: unavailable });
}
