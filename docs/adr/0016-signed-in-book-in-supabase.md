---
tags: [expenses-tracker, persistence, auth, architecture]
title: "ADR-0016: The signed-in book is stored in Supabase"
status: accepted
date: 2026-12-07
---

# ADR-0016: The signed-in book is stored in Supabase

## Status

accepted. Builds on [ADR-0014](./0014-google-sign-in.md). The trial stays as in [ADR-0001](./0001-client-only-local-storage.md).

## Context

Since ADR-0014 a signed-in person's data lived in this browser, under a key per email. The same person wants the same data on the phone and the computer. [The accounts spec](../specs/accounts-and-books-design.md) sets the target: rows in Supabase, row level security per book, a version on every row, and copying the trial as one operation.

Every screen today reads one `AppData` and every action rewrites it. Rewriting the eight sections to ask for pages and server totals is a separate, larger change.

## Decision

The signed-in book is stored as rows in Supabase. The screens keep working on one `AppData` in memory for now.

- **Schema.** `supabase/migrations/`. `books`, `book_members` (at most two per account, enforced by a trigger), `profiles`, and one table per section: `categories`, `transactions`, `budgets`, `goals`, `recurring_items`, `net_worth_accounts`, `net_worth_snapshots`, `instruments`, `investment_operations`. Each row has `version`, `updated_by` and `updated_at`, set by a trigger, never by the client. Ids are text, so the trial's fixed demo ids and UUIDs both survive the copy.
- **Access.** Row level security: a book row is visible and writable only to a member of that book. Accounts, books and members change only through database functions. There is no service key in the app.
- **Opening.** `open_book` returns the last book visited, or the first membership, or creates «Mi libro» the first time. One book per account until books can be switched ([ADR-0017](./0017-switching-and-sharing-books.md) adds switching and sharing).
- **Saving.** After each action the store compares the book before and after, row by row, and sends only the rows that changed to `apply_book_changes`, each update and delete with the version it was read at. The batch is applied in one transaction: a stale version (`conflict`), a missing row, an invalid value or a missing membership rolls back all of it. Repeating an insert or a delete is harmless.
- **No optimistic screen.** The screen keeps the confirmed book. A change appears once the server accepts it; meanwhile a «Guardando…» notice shows. Saves made quickly one after another are sent in order. If one fails, the ones queued behind it are dropped, the person is told why, and the book is read again.
- **Transport.** The session cookie stays on the server (ADR-0014). Saves go through a Server Function in `lib/books/cloud-server.ts`; reads go through the Route Handlers `GET /api/book` and `GET /api/books` (`lib/books/book-reads.ts`), because Next.js sends Server Actions one at a time per tab and a read would wait behind every other call (amended 2026-12-21). The nine tables are read in parallel. Both call Supabase as the signed-in person; the database applies the rules. `features/` still does not import Supabase.
- **Reading.** The whole book is read when the visit starts and again when the tab comes back after 30 s. If a read fails with data on screen, the data stays and the person is told.
- **Browser data from before.** The first visit after this change uploads the per-email browser document into the book if the book is empty, and keeps the local copy under an `:uploaded-<time>` key. If the book already has data, nothing is merged.
- **Trial copy.** Unchanged rules (ADR-0014), now one `apply_book_changes` call that requires an empty book.

## Consequences

### Positive

- The same book on every device, with the database as the only barrier between accounts.
- Concurrent edits of the same row are caught by version, not by the last writer.
- Every existing action keeps working: the row comparison turns any change into the right writes.

### Negative

- The spec's per-view pages and server totals are not done yet: the client still reads the whole book (fine at the spec's 5 000 movements, not beyond).
- A dialog closes when its form is valid, before the server answers. On a conflict the person sees a notice and the saved data, not the dialog with the server's row as the spec asks.
- Signed-in use needs a network. There is no offline book.
- Any member can write a book row directly through the API without the version check; the trigger still bumps the version and records who wrote it.

## Alternatives considered

### One JSON document per book

Simplest port of `AppData`. Rejected: any two saves to different rows would conflict, and the spec's pages and totals need rows.

### Calling Supabase from the browser

Fewer hops. Rejected: the session must stay in an HttpOnly cookie (ADR-0014).

### Make every action async and wait in the dialog

What the spec wants. Deferred: it touches every form. It comes with the per-view functions.
