-- Checks switching and sharing books against a plain Postgres. See supabase/README.md.
-- Ana creates books and invites Bea; Carla is a third account that must see nothing.
\set ON_ERROR_STOP 1

insert into auth.users values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000b1', 'bea@example.com'),
  ('00000000-0000-0000-0000-0000000000c1', 'carla@example.com');

create function pg_temp.act_as(p_user text, p_email text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_user, false),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'email', p_email, 'user_metadata', json_build_object('full_name', initcap(split_part(p_email, '@', 1))))::text, false);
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
create temp table ids (who text primary key, id uuid);

-- Ana signs in: one book. She creates a second one, which opens next time.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1', 'Ana@Example.com');
insert into ids values ('ana1', public.open_book('Mi libro'));
insert into ids values ('ana2', public.create_book('  Casa  '));
do $$ begin
  assert jsonb_array_length(public.my_books()) = 2, 'Ana has two books';
  assert (select name from public.books where id = (select id from ids where who = 'ana2')) = 'Casa', 'name is trimmed';
  assert public.open_book('x') = (select id from ids where who = 'ana2'), 'a new book opens next time';
  assert public.open_book('x', (select id from ids where who = 'ana1')) = (select id from ids where who = 'ana1'), 'open a given book';
  assert public.open_book('x') = (select id from ids where who = 'ana1'), 'opening a book remembers it';
end $$;
select pg_temp.expect_error($q$select public.create_book('Tres')$q$, 'full');
select pg_temp.expect_error($q$select public.create_book('   ')$q$, 'invalid');
select public.rename_book((select id from ids where who = 'ana2'), 'Casa compartida');

-- Ana invites Bea to the shared book. Bad addresses and repeats.
select pg_temp.expect_error(format($q$select public.invite_to_book(%L, 'no-es-email')$q$, (select id from ids where who = 'ana2')), 'invalid');
insert into ids values ('invite', public.invite_to_book((select id from ids where who = 'ana2'), ' BEA@example.com '));
do $$ begin
  assert public.invite_to_book((select id from ids where who = 'ana2'), 'bea@example.com') = (select id from ids where who = 'invite'), 'inviting again renews the same invitation';
  assert jsonb_array_length(public.book_people((select id from ids where who = 'ana2')) -> 'invites') = 1, 'Ana sees one pending invitation';
end $$;
select pg_temp.expect_error(format($q$select public.invite_to_book(%L, 'ana@example.com')$q$, (select id from ids where who = 'ana2')), 'member');

-- Carla sees no invitation and cannot accept Bea's, nor touch Ana's book.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1', 'carla@example.com');
do $$ begin
  assert jsonb_array_length(public.my_invites()) = 0, 'Carla has no invitations';
end $$;
select pg_temp.expect_error(format($q$select public.respond_to_invite(%L, true)$q$, (select id from ids where who = 'invite')), 'not_found');
select pg_temp.expect_error(format($q$select public.invite_to_book(%L, 'carla@example.com')$q$, (select id from ids where who = 'ana2')), 'not_found');
select pg_temp.expect_error(format($q$select public.book_people(%L)$q$, (select id from ids where who = 'ana2')), 'not_found');
select pg_temp.expect_error(format($q$select public.delete_book(%L)$q$, (select id from ids where who = 'ana2')), 'not_found');
select pg_temp.expect_error(format($q$select public.cancel_invite(%L)$q$, (select id from ids where who = 'invite')), 'not_found');
reset role;
do $$ begin assert (select count(*) from public.book_invites) = 1, 'Carla could not cancel the invitation'; end $$;
set role authenticated;

-- Bea signs in: her own book first, then she sees and accepts the invitation.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1', 'bea@example.com');
insert into ids values ('bea1', public.open_book('Mi libro'));
do $$ begin
  assert jsonb_array_length(public.my_invites()) = 1, 'Bea sees the invitation';
  assert public.my_invites() -> 0 ->> 'bookName' = 'Casa compartida', 'with the book name';
  assert public.my_invites() -> 0 ->> 'invitedBy' = 'Ana', 'and who invited her';
  assert public.respond_to_invite((select id from ids where who = 'invite'), true) = (select id from ids where who = 'ana2'), 'accepting returns the book';
  assert public.open_book('x') = (select id from ids where who = 'ana2'), 'the accepted book opens';
  assert jsonb_array_length(public.my_invites()) = 0, 'the invitation is gone';
  assert jsonb_array_length(public.book_people((select id from ids where who = 'ana2')) -> 'members') = 2, 'two members';
  assert jsonb_array_length(public.book_people((select id from ids where who = 'ana2')) -> 'invites') = 0, 'a member who is not the creator sees no invitations';
end $$;

-- Bea writes in the shared book; Ana reads it.
select public.apply_book_changes((select id from ids where who = 'ana2'),
  '[{"table":"categories","op":"insert","row":{"id":"food","name":"Comida","color":"#f00","type":"expense"}}]');
-- Bea is not the creator: no invites, renames, deletes or removals.
select pg_temp.expect_error(format($q$select public.invite_to_book(%L, 'carla@example.com')$q$, (select id from ids where who = 'ana2')), 'forbidden');
select pg_temp.expect_error(format($q$select public.rename_book(%L, 'Mía')$q$, (select id from ids where who = 'ana2')), 'forbidden');
select pg_temp.expect_error(format($q$select public.delete_book(%L)$q$, (select id from ids where who = 'ana2')), 'forbidden');
select pg_temp.expect_error(format($q$select public.remove_member(%L, '00000000-0000-0000-0000-0000000000a1')$q$, (select id from ids where who = 'ana2')), 'forbidden');

select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1', 'ana@example.com');
do $$ begin
  assert (select count(*) from public.categories where book_id = (select id from ids where who = 'ana2')) = 1, 'Ana reads what Bea wrote';
end $$;
-- The creator does not leave and is not removed.
select pg_temp.expect_error(format($q$select public.leave_book(%L)$q$, (select id from ids where who = 'ana2')), 'forbidden');
select pg_temp.expect_error(format($q$select public.remove_member(%L, '00000000-0000-0000-0000-0000000000a1')$q$, (select id from ids where who = 'ana2')), 'forbidden');

-- A third account with two books cannot accept: full.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1', 'carla@example.com');
insert into ids values ('carla1', public.open_book('Mi libro'));
select public.create_book('Otro');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1', 'ana@example.com');
insert into ids values ('invite2', public.invite_to_book((select id from ids where who = 'ana2'), 'carla@example.com'));
select pg_temp.act_as('00000000-0000-0000-0000-0000000000c1', 'carla@example.com');
select pg_temp.expect_error(format($q$select public.respond_to_invite(%L, true)$q$, (select id from ids where who = 'invite2')), 'full');
-- Declining deletes it.
select public.respond_to_invite((select id from ids where who = 'invite2'), false);
do $$ begin assert jsonb_array_length(public.my_invites()) = 0, 'declined'; end $$;

-- An expired invitation cannot be accepted and is cleaned up.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1', 'ana@example.com');
insert into ids values ('invite3', public.invite_to_book((select id from ids where who = 'ana2'), 'dani@example.com'));
reset role;
update public.book_invites set expires_at = now() - interval '1 minute' where id = (select id from ids where who = 'invite3');
set role authenticated;
do $$ begin
  assert jsonb_array_length(public.book_people((select id from ids where who = 'ana2')) -> 'invites') = 0, 'expired invitations are dropped';
end $$;

-- Cancelling: Ana invites and cancels; cancelling twice is fine.
insert into ids values ('invite4', public.invite_to_book((select id from ids where who = 'ana2'), 'eva@example.com'));
select public.cancel_invite((select id from ids where who = 'invite4'));
select public.cancel_invite((select id from ids where who = 'invite4'));

-- Ana removes Bea; Bea no longer reads the book and opens her own again.
select public.remove_member((select id from ids where who = 'ana2'), '00000000-0000-0000-0000-0000000000b1');
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1', 'bea@example.com');
do $$ begin
  assert (select count(*) from public.categories where book_id = (select id from ids where who = 'ana2')) = 0, 'removed member reads nothing';
  assert public.open_book('x') = (select id from ids where who = 'bea1'), 'falls back to her own book';
  assert jsonb_array_length(public.my_books()) = 1, 'Bea has one book';
end $$;

-- Bea joins again, then leaves by herself.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1', 'ana@example.com');
insert into ids values ('invite5', public.invite_to_book((select id from ids where who = 'ana2'), 'bea@example.com'));
select pg_temp.act_as('00000000-0000-0000-0000-0000000000b1', 'bea@example.com');
select public.respond_to_invite((select id from ids where who = 'invite5'), true);
select public.leave_book((select id from ids where who = 'ana2'));
do $$ begin assert jsonb_array_length(public.my_books()) = 1, 'Bea left'; end $$;

-- Ana deletes the shared book: rows and invitations go with it.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1', 'ana@example.com');
insert into ids values ('invite6', public.invite_to_book((select id from ids where who = 'ana2'), 'fer@example.com'));
select public.delete_book((select id from ids where who = 'ana2'));
reset role;
do $$ begin
  assert not exists (select 1 from public.books where id = (select id from ids where who = 'ana2')), 'book deleted';
  assert not exists (select 1 from public.categories where book_id = (select id from ids where who = 'ana2')), 'rows deleted';
  assert not exists (select 1 from public.book_invites where book_id = (select id from ids where who = 'ana2')), 'invitations deleted';
end $$;

-- The table is not readable directly.
set role authenticated;
select pg_temp.expect_error($q$select * from public.book_invites$q$, 'permission denied for table book_invites');

\echo 'books-sharing: all checks passed'
