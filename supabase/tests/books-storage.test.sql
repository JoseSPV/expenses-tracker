-- Checks the storage rules against a plain Postgres. See supabase/README.md.
-- Two accounts, Ana and Bea, each with their own book.
\set ON_ERROR_STOP 1

insert into auth.users values
  ('00000000-0000-0000-0000-00000000000a', 'ana@example.com'),
  ('00000000-0000-0000-0000-00000000000b', 'bea@example.com');

create function pg_temp.act_as(p_user text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_user, false),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'email', p_user || '@x', 'user_metadata', json_build_object('full_name', 'Test'))::text, false);
$$;

create function pg_temp.expect_error(p_sql text, p_message text) returns void language plpgsql as $$
begin
  execute p_sql;
  raise exception 'expected % from: %', p_message, p_sql;
exception when others then
  if sqlerrm <> p_message then raise; end if;
end;
$$;

set role authenticated;

-- Opening twice returns the same book.
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
create temp table ids (who text primary key, book uuid);
insert into ids values ('ana', public.open_book('Mi libro'));
do $$ begin
  assert (select book from ids where who = 'ana') = public.open_book('Otro'), 'open_book is stable';
  assert (select count(*) from public.books) = 1, 'one book for Ana';
end $$;

select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
insert into ids values ('bea', public.open_book('Mi libro'));

-- Ana writes a category, a movement and a budget.
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
select public.apply_book_changes((select book from ids where who = 'ana'), '[
  {"table":"categories","op":"insert","row":{"id":"food","name":"Comida","color":"#f00","type":"expense"}},
  {"table":"transactions","op":"insert","row":{"id":"t1","amount":12.5,"category_id":"food","date":"2026-11-02","note":""}},
  {"table":"budgets","op":"insert","row":{"category_id":"food","limit_amount":300}}
]');

-- Repeating an insert does not duplicate it.
select public.apply_book_changes((select book from ids where who = 'ana'),
  '[{"table":"transactions","op":"insert","row":{"id":"t1","amount":99,"category_id":"food","date":"2026-11-02","note":""}}]');
do $$ begin
  assert (select count(*) from public.transactions) = 1, 'insert is idempotent';
  assert (select amount from public.transactions where id = 't1') = 12.5, 'retry keeps the first insert';
  assert (select updated_by from public.transactions where id = 't1') = '00000000-0000-0000-0000-00000000000a', 'author is stamped';
end $$;

-- Update at the right version goes to version 2; a second update with version 1 is a conflict.
select public.apply_book_changes((select book from ids where who = 'ana'),
  '[{"table":"transactions","op":"update","key":"t1","expectedVersion":1,"row":{"id":"t1","amount":20,"category_id":"food","date":"2026-11-03","note":"x"}},
    {"table":"budgets","op":"update","key":"food","expectedVersion":1,"row":{"category_id":"food","limit_amount":350}}]');
do $$ begin
  assert (select version from public.transactions where id = 't1') = 2, 'version goes up';
  assert (select amount from public.transactions where id = 't1') = 20, 'update applied';
  assert (select limit_amount from public.budgets where category_id = 'food') = 350, 'one-column update applied';
end $$;
select pg_temp.expect_error(format($q$select public.apply_book_changes(%L, '[{"table":"transactions","op":"update","key":"t1","expectedVersion":1,"row":{"id":"t1","amount":99,"category_id":"food","date":"2026-11-03","note":""}}]')$q$, (select book from ids where who = 'ana')), 'conflict');
do $$ begin assert (select amount from public.transactions where id = 't1') = 20, 'conflict keeps the first save'; end $$;

-- A failing change rolls back the whole batch.
select pg_temp.expect_error(format($q$select public.apply_book_changes(%L, '[
  {"table":"goals","op":"insert","row":{"id":"g1","name":"Viaje","target":1000,"saved":0,"deadline":"2027-01-01","color":"#0f0"}},
  {"table":"transactions","op":"update","key":"t1","expectedVersion":1,"row":{"id":"t1","amount":1,"category_id":"food","date":"2026-11-03","note":""}}]')$q$, (select book from ids where who = 'ana')), 'conflict');
do $$ begin assert (select count(*) from public.goals) = 0, 'batch is all or nothing'; end $$;

-- Invalid data and unknown tables are refused.
select pg_temp.expect_error(format($q$select public.apply_book_changes(%L, '[{"table":"transactions","op":"insert","row":{"id":"t2","amount":-1,"category_id":"food","date":"2026-11-03","note":""}}]')$q$, (select book from ids where who = 'ana')), 'invalid');
select pg_temp.expect_error(format($q$select public.apply_book_changes(%L, '[{"table":"profiles","op":"insert","row":{"id":"x"}}]')$q$, (select book from ids where who = 'ana')), 'invalid');
select pg_temp.expect_error(format($q$select public.apply_book_changes(%L, '[{"table":"goals","op":"update","key":"nope","expectedVersion":1,"row":{"id":"nope","name":"x","target":1,"saved":0,"deadline":"2027-01-01","color":"#000"}}]')$q$, (select book from ids where who = 'ana')), 'not_found');

-- Copying into a book that already has data is refused.
select pg_temp.expect_error(format($q$select public.apply_book_changes(%L, '[]', true)$q$, (select book from ids where who = 'ana')), 'not_empty');

-- Delete: old version is a conflict, right version deletes, a repeat succeeds.
select pg_temp.expect_error(format($q$select public.apply_book_changes(%L, '[{"table":"transactions","op":"delete","key":"t1","expectedVersion":1}]')$q$, (select book from ids where who = 'ana')), 'conflict');
select public.apply_book_changes((select book from ids where who = 'ana'), '[{"table":"transactions","op":"delete","key":"t1","expectedVersion":2}]');
select public.apply_book_changes((select book from ids where who = 'ana'), '[{"table":"transactions","op":"delete","key":"t1","expectedVersion":2}]');
do $$ begin assert (select count(*) from public.transactions) = 0, 'deleted'; end $$;

-- Bea sees nothing of Ana's book and cannot write to it.
select pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
do $$ begin
  assert (select count(*) from public.categories) = 0, 'RLS hides other books';
  assert (select count(*) from public.budgets) = 0, 'RLS hides other budgets';
  assert (select count(*) from public.books) = 1, 'Bea only sees her book';
end $$;
select pg_temp.expect_error(format($q$select public.apply_book_changes(%L, '[]')$q$, (select book from ids where who = 'ana')), 'forbidden');
update public.categories set name = 'hack';
delete from public.categories;
select pg_temp.expect_error(format($q$insert into public.categories (book_id, id, name, color, type) values (%L, 'x', 'x', '#000', 'expense')$q$,
  (select book from ids where who = 'ana')), 'new row violates row-level security policy for table "categories"');
reset role;
do $$ begin
  assert (select name from public.categories where id = 'food') = 'Comida', 'Bea could not change Ana''s rows';
  assert (select count(*) from public.categories) = 1, 'Bea could not add to Ana''s book';
end $$;
set role authenticated;

-- Members cannot create books or memberships directly.
select pg_temp.expect_error($q$insert into public.books (name, created_by) values ('x', '00000000-0000-0000-0000-00000000000b')$q$, 'permission denied for table books');

-- No session, no book.
select pg_temp.act_as('');
select pg_temp.expect_error($q$select public.open_book('x')$q$, 'forbidden');

-- The two-book limit.
reset role;
insert into public.books (id, name, created_by) values
  ('00000000-0000-0000-0000-0000000000b2', 'Dos', '00000000-0000-0000-0000-00000000000b'),
  ('00000000-0000-0000-0000-0000000000b3', 'Tres', '00000000-0000-0000-0000-00000000000b');
insert into public.book_members (book_id, user_id) values ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($q$insert into public.book_members (book_id, user_id) values ('00000000-0000-0000-0000-0000000000b3', '00000000-0000-0000-0000-00000000000b')$q$, 'full');

\echo 'books-storage: all checks passed'
