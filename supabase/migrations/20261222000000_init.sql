-- CELPIP Mock Website — database schema
-- Run once in Supabase: SQL Editor → paste → Run (or `supabase db push`).

-- ============ Tables ============
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  credits integer not null default 0 check (credits >= 0),
  sub_status text,                       -- active | trialing | past_due | canceled | null
  sub_period_end timestamptz,            -- subscription gives AI access until this time
  sub_cancel_at_period_end boolean not null default false,
  stripe_customer_id text unique,
  stripe_subscription_id text,
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.tests (
  id text primary key,
  title text not null,
  position integer not null default 0,
  published boolean not null default true,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists public.attempts (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  test_id text not null references public.tests(id) on delete cascade,
  module text not null check (module in ('listening','reading','writing','speaking')),
  score integer,
  total integer,
  level text,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index if not exists attempts_user_idx on public.attempts(user_id, created_at desc);

create table if not exists public.ai_usage (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('writing','speaking')),
  test_id text,
  source text not null check (source in ('credit','subscription')),
  status text not null default 'reserved' check (status in ('reserved','done','refunded')),
  result jsonb,
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists ai_usage_user_idx on public.ai_usage(user_id, created_at desc);

create table if not exists public.payments (
  id bigserial primary key,
  user_id uuid references public.profiles(id) on delete set null,
  stripe_ref text not null unique,       -- checkout session id or invoice id (idempotency key)
  kind text not null check (kind in ('credits','subscription')),
  amount_cents integer,
  currency text,
  credits integer,
  created_at timestamptz not null default now()
);

create table if not exists public.credit_grants (
  id bigserial primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  granted_by uuid references public.profiles(id) on delete set null,
  amount integer not null,
  note text,
  created_at timestamptz not null default now()
);

-- ============ Settings ============
create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null
);
insert into public.app_settings(key, value) values
  ('ai_monthly_cap', '200'::jsonb),        -- fair-use cap for unlimited subscribers (per 30 days)
  ('credits_per_pack', '10'::jsonb)
on conflict (key) do nothing;

-- ============ Helpers ============
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles(id, email) values (new.id, new.email) on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============ Row Level Security ============
alter table public.profiles enable row level security;
alter table public.tests enable row level security;
alter table public.attempts enable row level security;
alter table public.ai_usage enable row level security;
alter table public.payments enable row level security;
alter table public.credit_grants enable row level security;
alter table public.app_settings enable row level security;

drop policy if exists profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
-- no insert/update/delete policies: credits & subscription change only through the functions below

drop policy if exists tests_read on public.tests;
create policy tests_read on public.tests for select to authenticated
  using (published or public.is_admin());
drop policy if exists tests_admin_write on public.tests;
create policy tests_admin_write on public.tests for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists attempts_read on public.attempts;
create policy attempts_read on public.attempts for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists attempts_insert on public.attempts;
create policy attempts_insert on public.attempts for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists attempts_delete on public.attempts;
create policy attempts_delete on public.attempts for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists ai_usage_read on public.ai_usage;
create policy ai_usage_read on public.ai_usage for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists payments_read on public.payments;
create policy payments_read on public.payments for select to authenticated
  using (user_id = auth.uid() or public.is_admin());

drop policy if exists grants_read on public.credit_grants;
create policy grants_read on public.credit_grants for select to authenticated
  using (public.is_admin() or user_id = auth.uid());

drop policy if exists settings_read on public.app_settings;
create policy settings_read on public.app_settings for select to authenticated using (true);
drop policy if exists settings_admin on public.app_settings;
create policy settings_admin on public.app_settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Explicit privileges (works whether or not the project auto-grants API access to new tables)
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role, authenticated;
grant select, insert, update, delete on public.tests, public.app_settings to authenticated;
grant select, insert, delete on public.attempts to authenticated;
grant select on public.profiles, public.ai_usage, public.payments, public.credit_grants to authenticated;

-- Table privileges (Supabase grants broad defaults; tighten writes we never want from the browser)
revoke insert, update, delete on public.profiles, public.ai_usage, public.payments, public.credit_grants from anon, authenticated;
revoke all on all tables in schema public from anon;

-- ============ AI credit logic (server only) ============
create or replace function public.ai_cap() returns integer
language sql stable security definer set search_path = public as $$
  select coalesce((select (value)::text::int from public.app_settings where key = 'ai_monthly_cap'), 200)
$$;

-- Reserve one AI scoring. Subscription first (if active and under the fair-use cap), else 1 credit.
-- Raises NO_CREDITS when the user has neither.
create or replace function public.reserve_ai_credit(p_user uuid, p_kind text, p_test text default null)
returns table(usage_id bigint, source text)
language plpgsql security definer set search_path = public as $$
declare p public.profiles; used int; src text;
begin
  select * into p from public.profiles where id = p_user for update;
  if not found then raise exception 'NO_PROFILE'; end if;
  if p.sub_period_end is not null and p.sub_period_end > now() then
    select count(*) into used from public.ai_usage
      where user_id = p_user and ai_usage.source = 'subscription' and status <> 'refunded'
        and created_at > now() - interval '30 days';
    if used < public.ai_cap() then src := 'subscription'; end if;
  end if;
  if src is null then
    if p.credits > 0 then
      update public.profiles set credits = credits - 1 where id = p_user;
      src := 'credit';
    else
      raise exception 'NO_CREDITS';
    end if;
  end if;
  insert into public.ai_usage(user_id, kind, test_id, source) values (p_user, p_kind, p_test, src)
    returning ai_usage.id into usage_id;
  source := src;
  return next;
end $$;

-- Give the credit back when scoring failed (only once).
create or replace function public.refund_ai_credit(p_usage bigint, p_error text default null)
returns void language plpgsql security definer set search_path = public as $$
declare u public.ai_usage;
begin
  select * into u from public.ai_usage where id = p_usage for update;
  if not found or u.status <> 'reserved' then return; end if;
  update public.ai_usage set status = 'refunded', error = left(p_error, 500), finished_at = now() where id = p_usage;
  if u.source = 'credit' then
    update public.profiles set credits = credits + 1 where id = u.user_id;
  end if;
end $$;

create or replace function public.finish_ai_usage(p_usage bigint, p_result jsonb)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.ai_usage set status = 'done', result = p_result, finished_at = now()
    where id = p_usage and status = 'reserved';
end $$;

-- ============ Payments (called by the Stripe webhook, server only) ============
create or replace function public.apply_credit_purchase(p_user uuid, p_ref text, p_credits int, p_amount int, p_currency text)
returns boolean language plpgsql security definer set search_path = public as $$
declare inserted bigint;
begin
  insert into public.payments(user_id, stripe_ref, kind, amount_cents, currency, credits)
    values (p_user, p_ref, 'credits', p_amount, p_currency, p_credits)
    on conflict (stripe_ref) do nothing returning id into inserted;
  if inserted is null then return false; end if;   -- already processed
  update public.profiles set credits = credits + p_credits where id = p_user;
  return true;
end $$;

create or replace function public.apply_subscription(
  p_user uuid, p_customer text, p_sub_id text, p_status text, p_period_end timestamptz,
  p_cancel_at_end boolean default false, p_ref text default null, p_amount int default null, p_currency text default null)
returns void language plpgsql security definer set search_path = public as $$
declare uid uuid := p_user;
begin
  if uid is null then select id into uid from public.profiles where stripe_customer_id = p_customer; end if;
  if uid is null then raise exception 'UNKNOWN_CUSTOMER %', p_customer; end if;
  update public.profiles set
    stripe_customer_id = coalesce(p_customer, stripe_customer_id),
    stripe_subscription_id = coalesce(p_sub_id, stripe_subscription_id),
    sub_status = p_status,
    -- never shorten paid time: a cancellation keeps access until the paid period ends
    sub_period_end = case when p_period_end is null then sub_period_end
                          else greatest(coalesce(sub_period_end, p_period_end), p_period_end) end,
    sub_cancel_at_period_end = coalesce(p_cancel_at_end, false)
  where id = uid;
  if p_ref is not null then
    insert into public.payments(user_id, stripe_ref, kind, amount_cents, currency)
      values (uid, p_ref, 'subscription', p_amount, p_currency) on conflict (stripe_ref) do nothing;
  end if;
end $$;

create or replace function public.set_stripe_customer(p_user uuid, p_customer text)
returns void language sql security definer set search_path = public as $$
  update public.profiles set stripe_customer_id = p_customer where id = p_user;
$$;

-- ============ For the signed-in user ============
create or replace function public.my_ai_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'credits', p.credits,
    'sub_active', coalesce(p.sub_period_end > now(), false),
    'sub_status', p.sub_status,
    'sub_period_end', p.sub_period_end,
    'sub_cancel_at_end', p.sub_cancel_at_period_end,
    'used_30d', (select count(*) from public.ai_usage u where u.user_id = p.id and u.source = 'subscription'
                   and u.status <> 'refunded' and u.created_at > now() - interval '30 days'),
    'cap', public.ai_cap(),
    'is_admin', p.is_admin)
  from public.profiles p where p.id = auth.uid()
$$;

-- ============ Admin ============
create or replace function public.admin_grant_credits(p_user uuid, p_amount int, p_note text default null)
returns integer language plpgsql security definer set search_path = public as $$
declare newc int;
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;
  if p_amount = 0 or abs(p_amount) > 10000 then raise exception 'BAD_AMOUNT'; end if;
  update public.profiles set credits = greatest(0, credits + p_amount) where id = p_user returning credits into newc;
  if newc is null then raise exception 'NO_USER'; end if;
  insert into public.credit_grants(user_id, granted_by, amount, note) values (p_user, auth.uid(), p_amount, p_note);
  return newc;
end $$;

create or replace function public.admin_users(p_search text default null, p_limit int default 200)
returns table(id uuid, email text, credits int, sub_active boolean, sub_period_end timestamptz, is_admin boolean,
              created_at timestamptz, attempts bigint, ai_used bigint, paid_cents bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;
  return query
    select p.id, p.email, p.credits, coalesce(p.sub_period_end > now(), false), p.sub_period_end, p.is_admin, p.created_at,
      (select count(*) from public.attempts a where a.user_id = p.id),
      (select count(*) from public.ai_usage u where u.user_id = p.id and u.status = 'done'),
      (select coalesce(sum(amount_cents), 0)::bigint from public.payments y where y.user_id = p.id)
    from public.profiles p
    where p_search is null or p.email ilike '%' || p_search || '%'
    order by p.created_at desc limit p_limit;
end $$;

create or replace function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;
  return jsonb_build_object(
    'users', (select count(*) from public.profiles),
    'users_7d', (select count(*) from public.profiles where created_at > now() - interval '7 days'),
    'subscribers', (select count(*) from public.profiles where sub_period_end > now()),
    'revenue_cents', (select coalesce(sum(amount_cents), 0) from public.payments),
    'revenue_30d_cents', (select coalesce(sum(amount_cents), 0) from public.payments where created_at > now() - interval '30 days'),
    'attempts', (select count(*) from public.attempts),
    'ai_done', (select count(*) from public.ai_usage where status = 'done'),
    'ai_done_30d', (select count(*) from public.ai_usage where status = 'done' and created_at > now() - interval '30 days'),
    'ai_refunded', (select count(*) from public.ai_usage where status = 'refunded'),
    'ai_writing', (select count(*) from public.ai_usage where status = 'done' and kind = 'writing'),
    'ai_speaking', (select count(*) from public.ai_usage where status = 'done' and kind = 'speaking'));
end $$;

-- ============ Function permissions ============
revoke execute on function public.reserve_ai_credit(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.refund_ai_credit(bigint, text) from public, anon, authenticated;
revoke execute on function public.finish_ai_usage(bigint, jsonb) from public, anon, authenticated;
revoke execute on function public.apply_credit_purchase(uuid, text, int, int, text) from public, anon, authenticated;
revoke execute on function public.apply_subscription(uuid, text, text, text, timestamptz, boolean, text, int, text) from public, anon, authenticated;
revoke execute on function public.set_stripe_customer(uuid, text) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.reserve_ai_credit(uuid, text, text), public.refund_ai_credit(bigint, text),
  public.finish_ai_usage(bigint, jsonb), public.apply_credit_purchase(uuid, text, int, int, text),
  public.apply_subscription(uuid, text, text, text, timestamptz, boolean, text, int, text),
  public.set_stripe_customer(uuid, text) to service_role;
revoke execute on function public.my_ai_status(), public.admin_grant_credits(uuid, int, text),
  public.admin_users(text, int), public.admin_stats(), public.is_admin(), public.ai_cap() from public, anon;
grant execute on function public.my_ai_status(), public.admin_grant_credits(uuid, int, text),
  public.admin_users(text, int), public.admin_stats(), public.is_admin(), public.ai_cap() to authenticated;
