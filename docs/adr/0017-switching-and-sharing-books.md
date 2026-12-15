---
tags: [expenses-tracker, auth, persistence, ux]
title: "ADR-0017: Switching between two books and sharing them by invitation"
status: accepted
date: 2026-12-15
---

# ADR-0017: Switching between two books and sharing them by invitation

## Status

accepted. Builds on [ADR-0016](./0016-signed-in-book-in-supabase.md), which opened one book per account "until books can be switched".

## Context

[The accounts spec](../specs/accounts-and-books-design.md) gives an account up to two books and lets the creator share a book, for example with a partner. The schema already had `books`, `book_members` and the two-book trigger, but the app opened one book and the controls were placeholders.

## Decision

- **Database functions.** `supabase/migrations/20261215100000_book_switching_and_invites.sql` adds `book_invites` and one function per action: `my_books`, `my_invites`, `create_book`, `rename_book`, `delete_book`, `leave_book`, `book_people`, `invite_to_book`, `cancel_invite`, `respond_to_invite`, `remove_member`. Each runs as the signed-in person and checks the spec's rules: only the creator invites, renames, deletes or removes; the creator never leaves; an invitation is accepted only by the email it names, within 7 days; at most two books per account; at most 8 people per book counting pending invitations. `book_invites` is not readable directly.
- **Opening a book.** `open_book` takes an optional book id. The browser asks for the book it has open, so two tabs keep their own book; if the person is no longer in it, the server opens the last visited or the oldest one. The book stays out of the URL for now (the spec's `/books/{id}/…` routes come with the per-view pages).
- **Switching.** The store waits for saves on their way, then opens a fresh `CloudBook` for the other book. The screens show their skeleton until it loads. The pre-Supabase browser document is only ever uploaded into the first book.
- **Invitations.** Nothing is emailed. The creator types the partner's Google email; the partner sees the invitation at the top of every section the next time they sign in. Their email must also be in `ALLOWED_GOOGLE_EMAILS`.
- **Where it shows.** The sidebar names the open book and switches between two with a native select; on small screens the same control sits above the section when there are two books. Perfil holds «Tus libros» (open, create, rename, delete, leave) and «Personas en …» (members, pending invitations, invite).

## Consequences

### Positive

- The spec's two books and sharing work end to end, with the database as the barrier.
- A removed or departed member falls back to their other book on the next read.

### Negative

- No email is sent: the person who invites has to tell the other person.
- A new account gets «Mi libro» on its first visit before it can accept an invitation, so a partner joining a shared book uses both slots until they delete their own empty book.
- Deleting the account is still a placeholder.

## Alternatives considered

### Book id in the URL

What the spec asks for. Deferred: every route and link would change, and the views still read the whole book.

### Sending invitation emails

Needs an email provider and a sender domain. Rejected for about ten known accounts who can be told in person.
