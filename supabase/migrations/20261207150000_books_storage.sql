-- Signed-in storage: one book per account for now, stored as rows.
-- Design: docs/specs/accounts-and-books-design.md and docs/adr/0016-signed-in-book-in-supabase.md.
--
-- Access is enforced here, not in the app: every book row is readable and writable only by a
-- member of that book (RLS). Saves go through public.apply_book_changes, which checks each row's
-- version and applies a whole batch or nothing.

-- ---------------------------------------------------------------------------------------------
-- Accounts, books and members
-- ---------------------------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null default '',
  display_name text not null default '',
  -- The book opened when the route does not name one. Not a foreign key: it may point to a book
  -- the person has since left, and open_book falls back to another one.
  last_book_id uuid,
  created_at timestamptz not null default now()
);

create table public.books (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 1 and 80),
  -- Deleting the account deletes the books it created.
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.book_members (
  book_id uuid not null references public.books (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  is_creator boolean not null default false,
  joined_at timestamptz not null default now(),
  primary key (book_id, user_id)
);

create index book_members_user_idx on public.book_members (user_id);

-- ---------------------------------------------------------------------------------------------
-- Book contents. One table per section. Ids are text: the trial uses fixed ids for demo items
-- and UUIDs for everything created in the app, and both must survive the copy unchanged.
-- There are no foreign keys between these tables, as in the browser document: the app keeps
-- references consistent, and a batch may delete a category after moving its movements.
-- ---------------------------------------------------------------------------------------------

create table public.categories (
  book_id uuid not null references public.books (id) on delete cascade,
  id text not null,
  name text not null check (length(btrim(name)) > 0),
  color text not null,
  type text not null check (type in ('expense', 'income')),
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (book_id, id)
);

create table public.transactions (
  book_id uuid not null references public.books (id) on delete cascade,
  id text not null,
  amount numeric not null check (amount > 0),
  category_id text not null,
  date date not null,
  note text not null default '',
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (book_id, id)
);

-- Pages of a month, newest first, then by id (spec section 3).
create index transactions_book_date_idx on public.transactions (book_id, date desc, id);

create table public.budgets (
  book_id uuid not null references public.books (id) on delete cascade,
  category_id text not null,
  limit_amount numeric not null check (limit_amount > 0),
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (book_id, category_id)
);

create table public.goals (
  book_id uuid not null references public.books (id) on delete cascade,
  id text not null,
  name text not null check (length(btrim(name)) > 0),
  target numeric not null check (target > 0),
  saved numeric not null check (saved >= 0),
  deadline date not null,
  color text not null,
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (book_id, id)
);

create table public.recurring_items (
  book_id uuid not null references public.books (id) on delete cascade,
  id text not null,
  name text not null check (length(btrim(name)) > 0),
  amount numeric not null check (amount > 0),
  category_id text not null,
  frequency text not null check (frequency in ('weekly', 'monthly', 'yearly')),
  next_date date not null,
  -- Day a monthly or yearly item is due on, so the 31st survives a short month. Null: the day of next_date.
  due_day integer check (due_day between 1 and 31),
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (book_id, id)
);

-- "Cuentas" of the net worth section. Named apart from the person's account.
create table public.net_worth_accounts (
  book_id uuid not null references public.books (id) on delete cascade,
  id text not null,
  name text not null check (length(btrim(name)) > 0),
  kind text not null check (kind in ('asset', 'liability')),
  balance numeric not null check (balance >= 0),
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (book_id, id)
);

create table public.net_worth_snapshots (
  book_id uuid not null references public.books (id) on delete cascade,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  assets numeric not null,
  liabilities numeric not null,
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (book_id, month)
);

create table public.instruments (
  book_id uuid not null references public.books (id) on delete cascade,
  id text not null,
  ticker text not null check (length(btrim(ticker)) > 0),
  name text not null check (length(btrim(name)) > 0),
  -- Optional short name for charts.
  alias text,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  color text not null,
  -- { value, eurRate, date } as entered by hand. Null: the position has no market value.
  price jsonb,
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (book_id, id)
);

create table public.investment_operations (
  book_id uuid not null references public.books (id) on delete cascade,
  id text not null,
  instrument_id text not null,
  type text not null check (type in ('buy', 'sell', 'dividend')),
  date date not null,
  eur_rate numeric not null check (eur_rate > 0),
  fee jsonb not null,
  note text not null default '',
  -- Trades.
  quantity numeric,
  unit_price numeric,
  -- Dividends.
  gross numeric,
  withholding_origin numeric,
  -- EUR figures fixed when saved; the shape depends on the type.
  eur jsonb not null,
  version integer not null default 1 check (version > 0),
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now(),
  primary key (book_id, id),
  check (
    (type in ('buy', 'sell') and quantity > 0 and unit_price > 0)
    or (type = 'dividend' and gross > 0 and withholding_origin >= 0 and withholding_origin <= gross)
  )
);

-- ---------------------------------------------------------------------------------------------
-- Versions: the database, not the client, sets the version and who wrote the row.
-- ---------------------------------------------------------------------------------------------

create function public.stamp_book_row() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
  else
    new.version := old.version + 1;
  end if;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;

do $$
declare
  t text;
begin
  foreach t in array array['categories', 'transactions', 'budgets', 'goals', 'recurring_items',
    'net_worth_accounts', 'net_worth_snapshots', 'instruments', 'investment_operations']
  loop
    execute format('create trigger stamp_row before insert or update on public.%I
      for each row execute function public.stamp_book_row()', t);
  end loop;
end;
$$;

-- An account holds at most two books: one created and one joined, or two of either.
create function public.enforce_book_limit() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0));
  if (select count(*) from public.book_members m where m.user_id = new.user_id) >= 2 then
    raise exception 'full' using errcode = 'PT409', hint = 'An account holds at most two books.';
  end if;
  return new;
end;
$$;

create trigger enforce_book_limit before insert on public.book_members
  for each row execute function public.enforce_book_limit();

-- ---------------------------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------------------------

-- Security definer so policies on book_members do not recurse into themselves.
create function public.is_book_member(p_book_id uuid) returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.book_members m where m.book_id = p_book_id and m.user_id = auth.uid()
  );
$$;

alter table public.profiles enable row level security;
alter table public.books enable row level security;
alter table public.book_members enable row level security;

create policy "Own profile" on public.profiles for select to authenticated using (id = auth.uid());
create policy "Members read the book" on public.books for select to authenticated using (public.is_book_member(id));
create policy "Members see each other" on public.book_members for select to authenticated using (public.is_book_member(book_id));

do $$
declare
  t text;
begin
  foreach t in array array['categories', 'transactions', 'budgets', 'goals', 'recurring_items',
    'net_worth_accounts', 'net_worth_snapshots', 'instruments', 'investment_operations']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "Members read" on public.%I for select to authenticated
      using (public.is_book_member(book_id))', t);
    execute format('create policy "Members add" on public.%I for insert to authenticated
      with check (public.is_book_member(book_id))', t);
    execute format('create policy "Members change" on public.%I for update to authenticated
      using (public.is_book_member(book_id)) with check (public.is_book_member(book_id))', t);
    execute format('create policy "Members remove" on public.%I for delete to authenticated
      using (public.is_book_member(book_id))', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
  end loop;
end;
$$;

-- Accounts, books and members change only through the functions below.
revoke all on public.profiles, public.books, public.book_members from anon;
revoke insert, update, delete on public.profiles, public.books, public.book_members from authenticated;
grant select on public.profiles, public.books, public.book_members to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Opening a book
-- ---------------------------------------------------------------------------------------------

-- Returns the book to open: the last one visited, else the oldest membership, else a new book
-- named p_default_name that this account creates. Also keeps the profile's name and email.
create function public.open_book(p_default_name text) returns uuid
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
  -- Two tabs signing in at once must not create two books.
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));

  insert into public.profiles (id, email, display_name)
  values (
    uid,
    coalesce(claims ->> 'email', ''),
    coalesce(claims -> 'user_metadata' ->> 'full_name', claims -> 'user_metadata' ->> 'name', '')
  )
  on conflict (id) do update set email = excluded.email, display_name = excluded.display_name;

  select m.book_id into chosen
  from public.profiles p
  join public.book_members m on m.book_id = p.last_book_id and m.user_id = uid
  where p.id = uid;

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
-- Saving
-- ---------------------------------------------------------------------------------------------

-- Applies a batch of row changes to one book, in order, in one transaction.
--
-- p_changes is an array of
--   { "table": "transactions", "op": "insert", "row": { "id": "…", … } }
--   { "table": "transactions", "op": "update", "key": "…", "expectedVersion": 3, "row": { … } }
--   { "table": "transactions", "op": "delete", "key": "…", "expectedVersion": 3 }
--
-- * insert: the client chose the id. Repeating it does not create a duplicate.
-- * update: only when the stored version is still expectedVersion. The version then goes up by one.
-- * delete: only at expectedVersion. A row that is already gone counts as deleted.
--
-- Errors, by message: conflict (PT409, detail names the row), not_found (PT404), forbidden (PT403),
-- not_empty (PT412, with p_require_empty), invalid (PT422). Any error rolls the whole batch back.
--
-- Security invoker: the row level security above is what lets the caller write this book.
create function public.apply_book_changes(p_book_id uuid, p_changes jsonb, p_require_empty boolean default false)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  change jsonb;
  t text;
  op text;
  key_column text;
  key_value text;
  expected integer;
  columns text;
  source_columns text;
  affected integer;
  has_rows boolean;
  applied integer := 0;
  tables constant text[] := array['categories', 'transactions', 'budgets', 'goals', 'recurring_items',
    'net_worth_accounts', 'net_worth_snapshots', 'instruments', 'investment_operations'];
begin
  if not public.is_book_member(p_book_id) then
    raise exception 'forbidden' using errcode = 'PT403';
  end if;
  if jsonb_typeof(p_changes) <> 'array' or jsonb_array_length(p_changes) > 20000 then
    raise exception 'invalid' using errcode = 'PT422', detail = 'p_changes must be an array of at most 20000 changes';
  end if;

  if p_require_empty then
    foreach t in array tables loop
      execute format('select exists (select 1 from public.%I where book_id = $1)', t) into has_rows using p_book_id;
      if has_rows then
        raise exception 'not_empty' using errcode = 'PT412';
      end if;
    end loop;
  end if;

  for change in select value from jsonb_array_elements(p_changes) loop
    t := change ->> 'table';
    op := change ->> 'op';
    if t is null or not (t = any (tables)) or op is null or op not in ('insert', 'update', 'delete') then
      raise exception 'invalid' using errcode = 'PT422', detail = 'unknown table or operation';
    end if;
    key_column := case t when 'budgets' then 'category_id' when 'net_worth_snapshots' then 'month' else 'id' end;

    if op = 'insert' then
      if jsonb_typeof(change -> 'row') <> 'object' or (change -> 'row' ->> key_column) is null then
        raise exception 'invalid' using errcode = 'PT422', detail = 'insert needs a row with its key';
      end if;
      execute format(
        'insert into public.%I select * from jsonb_populate_record(null::public.%I, $1) on conflict do nothing',
        t, t
      ) using (change -> 'row') || jsonb_build_object('book_id', p_book_id);
      applied := applied + 1;
      continue;
    end if;

    key_value := change ->> 'key';
    expected := (change ->> 'expectedVersion')::integer;
    if key_value is null or expected is null then
      raise exception 'invalid' using errcode = 'PT422', detail = 'update and delete need key and expectedVersion';
    end if;

    if op = 'delete' then
      execute format('delete from public.%I where book_id = $1 and %I = $2 and version = $3', t, key_column)
        using p_book_id, key_value, expected;
    else
      if jsonb_typeof(change -> 'row') <> 'object' then
        raise exception 'invalid' using errcode = 'PT422', detail = 'update needs a row';
      end if;
      select
        string_agg(quote_ident(a.attname), ', ' order by a.attnum),
        string_agg('r.' || quote_ident(a.attname), ', ' order by a.attnum)
      into columns, source_columns
      from pg_catalog.pg_attribute a
      where a.attrelid = format('public.%I', t)::regclass
        and a.attnum > 0
        and not a.attisdropped
        and a.attname not in ('book_id', key_column, 'version', 'updated_by', 'updated_at');
      execute format(
        'update public.%I t set (%s) = (select %s from jsonb_populate_record(null::public.%I, $3) r)
         where t.book_id = $1 and t.%I = $2 and t.version = $4',
        t, columns, source_columns, t, key_column
      ) using p_book_id, key_value, change -> 'row', expected;
    end if;

    get diagnostics affected = row_count;
    if affected = 0 then
      execute format('select count(*) from public.%I where book_id = $1 and %I = $2', t, key_column)
        into affected using p_book_id, key_value;
      if affected > 0 then
        raise exception 'conflict' using errcode = 'PT409',
          detail = jsonb_build_object('table', t, 'key', key_value)::text;
      elsif op = 'update' then
        raise exception 'not_found' using errcode = 'PT404',
          detail = jsonb_build_object('table', t, 'key', key_value)::text;
      end if;
    end if;
    applied := applied + 1;
  end loop;

  return jsonb_build_object('applied', applied);
exception
  when check_violation or not_null_violation or invalid_text_representation or datetime_field_overflow
    or invalid_datetime_format or numeric_value_out_of_range then
    raise exception 'invalid' using errcode = 'PT422', detail = sqlerrm;
end;
$$;

revoke execute on function public.stamp_book_row() from public, anon, authenticated;
revoke execute on function public.enforce_book_limit() from public, anon, authenticated;
revoke execute on function public.is_book_member(uuid) from public, anon;
revoke execute on function public.open_book(text) from public, anon;
revoke execute on function public.apply_book_changes(uuid, jsonb, boolean) from public, anon;
grant execute on function public.is_book_member(uuid) to authenticated;
grant execute on function public.open_book(text) to authenticated;
grant execute on function public.apply_book_changes(uuid, jsonb, boolean) to authenticated;
