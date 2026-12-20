-- An invitation reaches its Google account however its Gmail address was typed.
-- Google signs a Gmail account in with the address as it was created, dots included. An invite
-- written as "ana.maria@gmail.com" never matched "anamaria@gmail.com", so the invited person saw
-- nothing. Addresses are now compared by email_key(), the same rule as lib/session/allowlist.ts:
-- lower case and trimmed; for gmail.com and googlemail.com, no dots or "+tag" in the name and
-- googlemail.com read as gmail.com. The typed address is still what is stored and shown.

create function public.email_key(p_email text) returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when split_part(e, '@', 2) in ('gmail.com', 'googlemail.com')
         and nullif(replace(split_part(split_part(e, '@', 1), '+', 1), '.', ''), '') is not null
      then replace(split_part(split_part(e, '@', 1), '+', 1), '.', '') || '@gmail.com'
    else e
  end
  from (select lower(btrim(coalesce(p_email, ''))) as e) normalized;
$$;

create index book_invites_email_key_idx on public.book_invites (public.email_key(email));

create or replace function public.my_invites() returns jsonb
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
  where public.email_key(i.email) = public.email_key(public.session_email())
    and public.session_email() <> ''
    and not exists (select 1 from public.book_members m where m.book_id = i.book_id and m.user_id = auth.uid());
  return result;
end;
$$;

create or replace function public.respond_to_invite(p_invite_id uuid, p_accept boolean) returns uuid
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
  where i.id = p_invite_id
    and public.session_email() <> ''
    and public.email_key(i.email) = public.email_key(public.session_email())
    and i.expires_at > now();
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

-- Same as before, except that "already a member" and "renew the same invitation" compare email_key().
create or replace function public.invite_to_book(p_book_id uuid, p_email text) returns uuid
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
    where m.book_id = p_book_id and public.email_key(p.email) = public.email_key(address)
  ) then
    raise exception 'member' using errcode = 'PT409';
  end if;
  delete from public.book_invites where book_id = p_book_id and expires_at <= now();
  -- Another spelling of the same Gmail account is replaced by this one.
  delete from public.book_invites
  where book_id = p_book_id and email <> address and public.email_key(email) = public.email_key(address);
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

revoke execute on function public.email_key(text) from public, anon;
grant execute on function public.email_key(text) to authenticated;
