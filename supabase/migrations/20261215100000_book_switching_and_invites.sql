-- Two books per account, shared by invitation.
-- Design: docs/specs/accounts-and-books-design.md (sections 3 and 6) and docs/adr/0017-switching-and-sharing-books.md.
--
-- Every function below runs as the signed-in person and checks the rules itself: only the creator
-- invites, renames, deletes the book or removes someone; the creator never leaves; an invitation is
-- accepted only by the email it names, while it is pending and not expired; an account holds at most
-- two books (the trigger from the first migration still enforces it).

-- ---------------------------------------------------------------------------------------------
-- Invitations
-- ---------------------------------------------------------------------------------------------

create table public.book_invites (
  id uuid primary key default gen_random_uuid(),
  book_id uuid not null references public.books (id) on delete cascade,
  -- Lower case. Deleted on accept, decline, cancel or expiry, so the address is not kept.
  email text not null check (email = lower(btrim(email)) and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  invited_by uuid references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  unique (book_id, email)
);

create index book_invites_email_idx on public.book_invites (email);

-- Read only through the functions below: an invite is visible to the book's creator and to the
-- invited address, which plain RLS on this table cannot express without reading auth.users.
alter table public.book_invites enable row level security;
revoke all on public.book_invites from anon, authenticated;

-- The email of the signed-in person, lower case. Empty without one.
create function public.session_email() returns text
language sql
stable
set search_path = ''
as $$
  select lower(btrim(coalesce(auth.jwt() ->> 'email', '')));
$$;

create function public.require_session() returns uuid
language plpgsql
stable
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  return auth.uid();
end;
$$;

create function public.require_creator(p_book_id uuid) returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.book_members m
    where m.book_id = p_book_id and m.user_id = auth.uid() and m.is_creator
  ) then
    if exists (select 1 from public.book_members m where m.book_id = p_book_id and m.user_id = auth.uid()) then
      raise exception 'forbidden' using errcode = 'PT403';
    end if;
    raise exception 'not_found' using errcode = 'PT404';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Opening a given book
-- ---------------------------------------------------------------------------------------------

-- Same as before, plus p_book_id: open that book when the account is still a member of it.
-- Otherwise the last book visited, the oldest membership, or a new book, as before.
drop function public.open_book(text);

create function public.open_book(p_default_name text, p_book_id uuid default null) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  claims jsonb := coalesce(auth.jwt(), '{}'::jsonb);
  chosen uuid;
begin
  if uid is null then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));

  insert into public.profiles (id, email, display_name)
  values (
    uid,
    lower(coalesce(claims ->> 'email', '')),
    coalesce(claims -> 'user_metadata' ->> 'full_name', claims -> 'user_metadata' ->> 'name', '')
  )
  on conflict (id) do update set email = excluded.email, display_name = excluded.display_name;

  if p_book_id is not null then
    select m.book_id into chosen from public.book_members m where m.book_id = p_book_id and m.user_id = uid;
  end if;

  if chosen is null then
    select m.book_id into chosen
    from public.profiles p
    join public.book_members m on m.book_id = p.last_book_id and m.user_id = uid
    where p.id = uid;
  end if;

  if chosen is null then
    select m.book_id into chosen
    from public.book_members m
    where m.user_id = uid
    order by m.joined_at, m.book_id
    limit 1;
  end if;

  if chosen is null then
    insert into public.books (name, created_by)
    values (coalesce(nullif(btrim(p_default_name), ''), 'Mi libro'), uid)
    returning id into chosen;
    insert into public.book_members (book_id, user_id, is_creator) values (chosen, uid, true);
  end if;

  update public.profiles set last_book_id = chosen where id = uid;
  return chosen;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- The person's books and invitations
-- ---------------------------------------------------------------------------------------------

-- [{ id, name, isCreator, members }] in the order they were joined.
create function public.my_books() returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', b.id,
    'name', b.name,
    'isCreator', m.is_creator,
    'members', (select count(*) from public.book_members o where o.book_id = b.id)
  ) order by m.joined_at, b.id), '[]'::jsonb)
  from public.book_members m
  join public.books b on b.id = m.book_id
  where m.user_id = auth.uid();
$$;

-- Pending invitations for the signed-in email: [{ id, bookName, invitedBy, expiresAt }].
create function public.my_invites() returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  result jsonb;
begin
  perform public.require_session();
  delete from public.book_invites where expires_at <= now();
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id,
    'bookName', b.name,
    'invitedBy', coalesce(nullif(p.display_name, ''), p.email, ''),
    'expiresAt', i.expires_at
  ) order by i.created_at), '[]'::jsonb)
  into result
  from public.book_invites i
  join public.books b on b.id = i.book_id
  left join public.profiles p on p.id = i.invited_by
  where i.email = public.session_email()
    and not exists (select 1 from public.book_members m where m.book_id = i.book_id and m.user_id = auth.uid());
  return result;
end;
$$;

-- Creates a book for this account and returns its id. `full` past two books.
create function public.create_book(p_name text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.require_session();
  created uuid;
begin
  if length(btrim(coalesce(p_name, ''))) not between 1 and 80 then
    raise exception 'invalid' using errcode = 'PT422';
  end if;
  insert into public.books (name, created_by) values (btrim(p_name), uid) returning id into created;
  insert into public.book_members (book_id, user_id, is_creator) values (created, uid, true);
  update public.profiles set last_book_id = created where id = uid;
  return created;
end;
$$;

create function public.rename_book(p_book_id uuid, p_name text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_session();
  perform public.require_creator(p_book_id);
  if length(btrim(coalesce(p_name, ''))) not between 1 and 80 then
    raise exception 'invalid' using errcode = 'PT422';
  end if;
  update public.books set name = btrim(p_name) where id = p_book_id;
end;
$$;

-- Deletes the book, its rows, its members and its invitations. Creator only.
create function public.delete_book(p_book_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_session();
  perform public.require_creator(p_book_id);
  delete from public.books where id = p_book_id;
end;
$$;

-- A member who did not create the book stops seeing it. What they wrote stays.
create function public.leave_book(p_book_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.require_session();
  creator boolean;
begin
  select m.is_creator into creator from public.book_members m where m.book_id = p_book_id and m.user_id = uid;
  if creator is null then
    raise exception 'not_found' using errcode = 'PT404';
  end if;
  if creator then
    raise exception 'forbidden' using errcode = 'PT403', hint = 'The creator removes members or deletes the book.';
  end if;
  delete from public.book_members where book_id = p_book_id and user_id = uid;
end;
$$;

-- ---------------------------------------------------------------------------------------------
-- Members of one book
-- ---------------------------------------------------------------------------------------------

-- { members: [{ userId, name, email, isCreator, isMe }], invites: [{ id, email, expiresAt }] }.
-- Invitations only for the creator. Any member sees who else is in the book.
create function public.book_people(p_book_id uuid) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.require_session();
  creator boolean;
begin
  select m.is_creator into creator from public.book_members m where m.book_id = p_book_id and m.user_id = uid;
  if creator is null then
    raise exception 'not_found' using errcode = 'PT404';
  end if;
  delete from public.book_invites where book_id = p_book_id and expires_at <= now();
  return jsonb_build_object(
    'members', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'userId', m.user_id,
        'name', coalesce(nullif(p.display_name, ''), p.email, ''),
        'email', coalesce(p.email, ''),
        'isCreator', m.is_creator,
        'isMe', m.user_id = uid
      ) order by m.is_creator desc, m.joined_at), '[]'::jsonb)
      from public.book_members m
      left join public.profiles p on p.id = m.user_id
      where m.book_id = p_book_id
    ),
    'invites', case when creator then (
      select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'email', i.email, 'expiresAt', i.expires_at) order by i.created_at), '[]'::jsonb)
      from public.book_invites i
      where i.book_id = p_book_id
    ) else '[]'::jsonb end
  );
end;
$$;

-- Invites an email to the book for 7 days. Inviting the same email again renews it.
-- `invalid`: not an email. `member`: already in the book. `full`: the book has 8 people counting invitations.
create function public.invite_to_book(p_book_id uuid, p_email text) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.require_session();
  address text := lower(btrim(coalesce(p_email, '')));
  invite uuid;
begin
  perform public.require_creator(p_book_id);
  if address !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(address) > 254 then
    raise exception 'invalid' using errcode = 'PT422';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_book_id::text, 1));
  if exists (
    select 1 from public.book_members m join public.profiles p on p.id = m.user_id
    where m.book_id = p_book_id and lower(p.email) = address
  ) then
    raise exception 'member' using errcode = 'PT409';
  end if;
  delete from public.book_invites where book_id = p_book_id and expires_at <= now();
  if (select count(*) from public.book_members where book_id = p_book_id)
     + (select count(*) from public.book_invites where book_id = p_book_id and email <> address) >= 8 then
    raise exception 'full' using errcode = 'PT409';
  end if;
  insert into public.book_invites (book_id, email, invited_by)
  values (p_book_id, address, uid)
  on conflict (book_id, email) do update
    set invited_by = excluded.invited_by, created_at = now(), expires_at = now() + interval '7 days'
  returning id into invite;
  return invite;
end;
$$;

create function public.cancel_invite(p_invite_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  book uuid;
begin
  perform public.require_session();
  select i.book_id into book from public.book_invites i where i.id = p_invite_id;
  if book is null then
    return; -- Already gone: cancelling again is not an error.
  end if;
  perform public.require_creator(book);
  delete from public.book_invites where id = p_invite_id;
end;
$$;

-- Accepting joins the book and opens it next time; declining deletes the invitation.
-- Returns the book id when accepted. `full` when the account already has two books.
create function public.respond_to_invite(p_invite_id uuid, p_accept boolean) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := public.require_session();
  book uuid;
begin
  select i.book_id into book
  from public.book_invites i
  where i.id = p_invite_id and i.email = public.session_email() and i.expires_at > now();
  if book is null then
    raise exception 'not_found' using errcode = 'PT404';
  end if;
  if not p_accept then
    delete from public.book_invites where id = p_invite_id;
    return null;
  end if;
  if not exists (select 1 from public.book_members where book_id = book and user_id = uid) then
    insert into public.book_members (book_id, user_id, is_creator) values (book, uid, false);
  end if;
  delete from public.book_invites where id = p_invite_id;
  update public.profiles set last_book_id = book where id = uid;
  return book;
end;
$$;

-- The creator removes someone else from the book. What they wrote stays.
create function public.remove_member(p_book_id uuid, p_user_id uuid) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.require_session();
  perform public.require_creator(p_book_id);
  if p_user_id = auth.uid() then
    raise exception 'forbidden' using errcode = 'PT403', hint = 'The creator deletes the book instead.';
  end if;
  delete from public.book_members where book_id = p_book_id and user_id = p_user_id;
end;
$$;

-- Members see each other's name and email in book_people(); a profile is otherwise private.

-- ---------------------------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------------------------

revoke execute on function public.session_email() from public, anon;
revoke execute on function public.require_session() from public, anon, authenticated;
revoke execute on function public.require_creator(uuid) from public, anon, authenticated;
revoke execute on function public.open_book(text, uuid) from public, anon;
revoke execute on function public.my_books() from public, anon;
revoke execute on function public.my_invites() from public, anon;
revoke execute on function public.create_book(text) from public, anon;
revoke execute on function public.rename_book(uuid, text) from public, anon;
revoke execute on function public.delete_book(uuid) from public, anon;
revoke execute on function public.leave_book(uuid) from public, anon;
revoke execute on function public.book_people(uuid) from public, anon;
revoke execute on function public.invite_to_book(uuid, text) from public, anon;
revoke execute on function public.cancel_invite(uuid) from public, anon;
revoke execute on function public.respond_to_invite(uuid, boolean) from public, anon;
revoke execute on function public.remove_member(uuid, uuid) from public, anon;

grant execute on function public.session_email() to authenticated;
grant execute on function public.open_book(text, uuid) to authenticated;
grant execute on function public.my_books() to authenticated;
grant execute on function public.my_invites() to authenticated;
grant execute on function public.create_book(text) to authenticated;
grant execute on function public.rename_book(uuid, text) to authenticated;
grant execute on function public.delete_book(uuid) to authenticated;
grant execute on function public.leave_book(uuid) to authenticated;
grant execute on function public.book_people(uuid) to authenticated;
grant execute on function public.invite_to_book(uuid, text) to authenticated;
grant execute on function public.cancel_invite(uuid) to authenticated;
grant execute on function public.respond_to_invite(uuid, boolean) to authenticated;
grant execute on function public.remove_member(uuid, uuid) to authenticated;
