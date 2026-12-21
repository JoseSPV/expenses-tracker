-- Checks the origin of copied movements. Run after the four migrations on a fresh database.
-- See supabase/README.md.
\set ON_ERROR_STOP 1

insert into auth.users values ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com');

create function pg_temp.act_as(p_user text, p_email text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_user, false),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'email', p_email)::text, false);
$$;

set role authenticated;
create temp table ids (who text primary key, id uuid);
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1', 'ana@example.com');
insert into ids values ('shared', public.open_book('Casa'));
insert into ids values ('own', public.create_book('Personal'));

select public.apply_book_changes((select id from ids where who = 'shared'), $j$[
  {"table": "categories", "op": "insert", "row": {"id": "c1", "name": "Súper", "color": "#f00", "type": "expense"}},
  {"table": "transactions", "op": "insert", "row": {"id": "s1", "amount": 80, "category_id": "c1", "date": "2026-12-03", "note": ""}}
]$j$::jsonb);

-- Ana reads the shared book without opening it, and copies its movement at 50 %.
do $$ begin
  assert public.is_book_member((select id from ids where who = 'shared')), 'member of the shared book';
  assert (select count(*) from public.transactions where book_id = (select id from ids where who = 'shared')) = 1, 'reads the other book';
end $$;

select public.apply_book_changes((select id from ids where who = 'own'), format($j$[
  {"table": "categories", "op": "insert", "row": {"id": "p1", "name": "Súper", "color": "#f00", "type": "expense"}},
  {"table": "transactions", "op": "insert", "row": {"id": "p-s1", "amount": 40, "category_id": "p1", "date": "2026-12-03", "note": "",
    "origin": {"bookId": "%s", "bookName": "Casa", "transactionId": "s1", "share": 50}}}
]$j$, (select id from ids where who = 'shared'))::jsonb);

-- A second copy of the same movement, under another id, is dropped.
select public.apply_book_changes((select id from ids where who = 'own'), format($j$[
  {"table": "transactions", "op": "insert", "row": {"id": "p-s1-again", "amount": 40, "category_id": "p1", "date": "2026-12-03", "note": "",
    "origin": {"bookId": "%s", "bookName": "Casa", "transactionId": "s1", "share": 50}}}
]$j$, (select id from ids where who = 'shared'))::jsonb);

do $$ begin
  assert (select count(*) from public.transactions where book_id = (select id from ids where who = 'own')) = 1, 'one copy only';
  assert (select origin ->> 'transactionId' from public.transactions where id = 'p-s1') = 's1', 'origin kept';
end $$;

-- Editing the copy keeps its origin; a share out of range is refused.
select public.apply_book_changes((select id from ids where who = 'own'), format($j$[
  {"table": "transactions", "op": "update", "key": "p-s1", "expectedVersion": 1, "row": {"id": "p-s1", "amount": 45, "category_id": "p1", "date": "2026-12-03", "note": "x",
    "origin": {"bookId": "%s", "bookName": "Casa", "transactionId": "s1", "share": 50}}}
]$j$, (select id from ids where who = 'shared'))::jsonb);
do $$ begin
  assert (select origin ->> 'bookName' from public.transactions where id = 'p-s1') = 'Casa', 'origin survives an edit';
end $$;
do $$ begin
  perform public.apply_book_changes((select id from ids where who = 'own'), $j$[
    {"table": "transactions", "op": "insert", "row": {"id": "bad", "amount": 1, "category_id": "p1", "date": "2026-12-03", "note": "",
      "origin": {"bookId": "x", "bookName": "", "transactionId": "y", "share": 150}}}
  ]$j$::jsonb);
  raise exception 'expected invalid';
exception when others then
  if sqlerrm <> 'invalid' then raise; end if;
end $$;

reset role;
select 'transaction-origin: all checks passed';
