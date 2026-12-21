---
tags: [expenses-tracker, persistence, ux]
title: "ADR-0018: Copying movements between books at a share, and switching without leaks"
status: accepted
date: 2026-12-21
---

# ADR-0018: Copying movements between books at a share, and switching without leaks

## Status

accepted. Builds on [ADR-0017](./0017-switching-and-sharing-books.md).

## Context

A shared household book holds the full amount of each movement. To see everything one person pays, they need those movements in their own book at the share they pay (for example 50 %), next to their own. Copying again later must not duplicate anything, and a copy must say where it came from.

Switching books must also never move or save data from one book into another.

## Decision

- **Origin on the movement.** `transactions.origin` (migration `20261221100000_transaction_origin.sql`) holds `{ bookId, bookName, transactionId, share }` on a copy and is null otherwise. A unique index on `(book_id, origin.bookId, origin.transactionId)` lets a book hold at most one copy of a given movement; the copy's own edits keep its origin.
- **Copying.** In Movimientos, with two books, «Copiar de otro libro» reads the other book's categories and movements without opening it (`readBookMovements`, row level security), previews what will be copied, and applies it to the open book through the normal save. `lib/books/copy-movements.ts` holds the rules: expenses in the dates chosen (income only on request), amount × share rounded to cents, category matched by name and type or created, movements already copied skipped, and movements that came from the open book not copied back.
- **Switching.** The book on screen is closed as soon as another is asked for: it takes no more changes, and the new one takes none until it has loaded. Saves already queued go to the book they were made in (the id is captured when the change is made, and a read that lands on another book while saves are pending no longer changes it). The new book is read once those saves are answered. The section on screen is keyed by the open book, so an open form or a filter never carries over.

## Consequences

### Positive

- Repeating a copy is safe, and the database enforces it too.
- The copy is an ordinary movement: budgets, totals and charts count it with no special case.

### Negative

- A copy does not follow later edits to the original. Copying again skips it; to refresh it, delete the copy and copy again.
- Until the migration runs, copies are saved without their origin, so they are not tagged and a second copy would duplicate them.

## Alternatives considered

### Tag in the note

Writing the book name into the note needs no migration, but de-duplication would depend on text the person can edit.

### A live, computed view of the share

Showing the shared book's share without copying keeps one source of truth but needs every screen to merge two books. Copying fits the current one-book-at-a-time model.
