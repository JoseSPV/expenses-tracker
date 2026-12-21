# Supabase

The signed-in book lives here: [ADR-0016](../docs/adr/0016-signed-in-book-in-supabase.md).

## Apply the migrations

Each file in `migrations/` runs once, in name order. Either:

- **Dashboard.** Project → SQL Editor → New query. Paste the file and run it.
- **CLI.** `supabase link --project-ref <ref>` once, then `supabase db push`.

Run a migration before deploying the code that uses it. Signing in without it shows «No se han podido cargar tus datos».

## Check the rules locally

The rules are tested on a plain Postgres 15+ with a stub of Supabase's `auth` schema:

```bash
createdb books_test
psql -v ON_ERROR_STOP=1 -d books_test \
  -f supabase/tests/auth-stub.sql \
  -f supabase/migrations/20261207150000_books_storage.sql \
  -f supabase/migrations/20261215100000_book_switching_and_invites.sql \
  -f supabase/migrations/20261220100000_invite_email_match.sql \
  -f supabase/migrations/20261221100000_transaction_origin.sql \
  -f supabase/tests/books-storage.test.sql
```

It ends with `books-storage: all checks passed`. It covers versions and conflicts, all-or-nothing batches, idempotent inserts and deletes, copying only into an empty book, the two-book limit, and that one account reads zero rows of another account's book.

Run `books-sharing.test.sql` the same way, on a fresh database, for switching and sharing ([ADR-0017](../docs/adr/0017-switching-and-sharing-books.md)): creating up to two books, inviting, accepting only with the invited email, declining, expiry, leaving, removing and deleting a book. It ends with `books-sharing: all checks passed`.

Run `invite-email-match.test.sql` the same way for invitations to Gmail addresses typed with or without dots, a `+tag` or `googlemail.com`: the invited account sees and accepts them, another account does not, and a second spelling replaces the first invitation. It ends with `invite-email-match: all checks passed`.

Run `transaction-origin.test.sql` the same way for movements copied from another book ([ADR-0018](../docs/adr/0018-copying-movements-between-books.md)): reading the other book without opening it, one copy per original movement, the origin kept on edit, and a share outside 0–100 refused. It ends with `transaction-origin: all checks passed`.
