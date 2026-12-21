-- A movement copied from another book remembers where it came from (ADR-0018):
--   origin = { "bookId": "…", "bookName": "…", "transactionId": "…", "share": 50 }
-- Null for a movement typed into this book. Copying again skips movements that already have a
-- copy here; the unique index makes the database refuse a second copy of the same movement.
--
-- apply_book_changes writes every column of the row it is sent, so it needs no change.
-- Its inserts are `on conflict do nothing`: a second copy sent by two tabs at once is dropped.

alter table public.transactions add column origin jsonb;

alter table public.transactions add constraint transactions_origin_shape check (
  origin is null
  or (
    jsonb_typeof(origin) = 'object'
    and jsonb_typeof(origin -> 'bookId') = 'string'
    and jsonb_typeof(origin -> 'transactionId') = 'string'
    and jsonb_typeof(origin -> 'share') = 'number'
    and (origin ->> 'share')::numeric > 0
    and (origin ->> 'share')::numeric <= 100
  )
);

create unique index transactions_origin_once_idx
  on public.transactions (book_id, (origin ->> 'bookId'), (origin ->> 'transactionId'))
  where origin is not null;
