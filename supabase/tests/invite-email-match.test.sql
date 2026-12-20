-- Checks that an invitation reaches a Gmail account however its address was typed.
-- Run after the three migrations on a fresh database. See supabase/README.md.
\set ON_ERROR_STOP 1

insert into auth.users values
  ('00000000-0000-0000-0000-0000000000a1', 'ana@example.com'),
  ('00000000-0000-0000-0000-0000000000d1', 'danielaruiz@gmail.com'),
  ('00000000-0000-0000-0000-0000000000e1', 'otra@gmail.com');

create function pg_temp.act_as(p_user text, p_email text) returns void language sql as $$
  select set_config('request.jwt.claim.sub', p_user, false),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'email', p_email)::text, false);
$$;

do $$ begin
  assert public.email_key(' Daniela.Ruiz+casa@GoogleMail.com ') = 'danielaruiz@gmail.com', 'gmail spellings';
  assert public.email_key('dani.ruiz+x@empresa.es') = 'dani.ruiz+x@empresa.es', 'other domains keep dots';
  assert public.email_key('') = '', 'empty stays empty';
end $$;

set role authenticated;
create temp table ids (who text primary key, id uuid);

-- Ana types the address with a dot; Google signs Daniela in without it.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1', 'ana@example.com');
insert into ids values ('book', public.open_book('Casa'));
insert into ids values ('invite', public.invite_to_book((select id from ids where who = 'book'), 'Daniela.Ruiz@gmail.com'));
-- Another spelling of the same account replaces the invitation instead of adding a second one.
insert into ids values ('invite2', public.invite_to_book((select id from ids where who = 'book'), 'daniela.ruiz+casa@googlemail.com'));
do $$ begin
  assert jsonb_array_length(public.book_people((select id from ids where who = 'book')) -> 'invites') = 1, 'one invitation per account';
end $$;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000e1', 'otra@gmail.com');
do $$ begin assert jsonb_array_length(public.my_invites()) = 0, 'another Gmail account sees nothing'; end $$;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000d1', 'danielaruiz@gmail.com');
select public.open_book('Mi libro');
do $$ begin
  assert jsonb_array_length(public.my_invites()) = 1, 'Daniela sees the invitation';
  assert public.respond_to_invite((select id from ids where who = 'invite2'), true) = (select id from ids where who = 'book'), 'Daniela accepts';
  assert jsonb_array_length(public.my_books()) = 2, 'Daniela has the shared book';
end $$;

-- Ana cannot invite Daniela again under another spelling.
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1', 'ana@example.com');
do $$ begin
  perform public.invite_to_book((select id from ids where who = 'book'), 'daniela.ruiz@gmail.com');
  raise exception 'expected member';
exception when others then
  if sqlerrm <> 'member' then raise; end if;
end $$;

reset role;
select 'invite-email-match: all checks passed';
