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
  -f supabase/tests/books-storage.test.sql
```

It ends with `books-storage: all checks passed`. It covers versions and conflicts, all-or-nothing batches, idempotent inserts and deletes, copying only into an empty book, the two-book limit, and that one account reads zero rows of another account's book.
