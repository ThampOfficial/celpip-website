-- Database tests: run after resetdb.sh. Any failed assertion raises and stops psql.
\set ON_ERROR_STOP 1
insert into auth.users(id, email) values
  ('11111111-1111-1111-1111-111111111111', 'u1@test.com'),
  ('22222222-2222-2222-2222-222222222222', 'u2@test.com'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'admin@test.com');
update public.profiles set is_admin = true where email = 'admin@test.com';

create or replace function pg_temp.as_user(uid text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, false);
  execute 'set role authenticated';
end $$;
create or replace function pg_temp.check(ok boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(ok, false) then raise exception 'FAIL: %', msg; else raise notice 'ok: %', msg; end if; end $$;

-- 1. profiles created by trigger
select pg_temp.check((select count(*) = 3 from public.profiles), 'profiles auto-created');

-- 2-3. profile isolation, no self-update
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select count(*) = 1 from public.profiles), 'u1 sees only own profile');
do $$ begin
  begin update public.profiles set credits = 999; raise exception 'FAIL: u1 updated credits';
  exception when insufficient_privilege then raise notice 'ok: u1 cannot update credits'; end;
end $$;
-- 4. user cannot reserve or buy credits directly
do $$ begin
  begin perform public.reserve_ai_credit('11111111-1111-1111-1111-111111111111', 'writing'); raise exception 'FAIL: u1 called reserve';
  exception when insufficient_privilege then raise notice 'ok: u1 cannot call reserve_ai_credit'; end;
  begin perform public.apply_credit_purchase('11111111-1111-1111-1111-111111111111', 'x', 100, 0, 'cad'); raise exception 'FAIL: u1 bought free credits';
  exception when insufficient_privilege then raise notice 'ok: u1 cannot call apply_credit_purchase'; end;
  begin insert into public.ai_usage(user_id, kind, source) values ('11111111-1111-1111-1111-111111111111','writing','credit'); raise exception 'FAIL: u1 inserted ai_usage';
  exception when insufficient_privilege then raise notice 'ok: u1 cannot insert ai_usage'; end;
  begin perform public.admin_grant_credits('11111111-1111-1111-1111-111111111111', 50); raise exception 'FAIL: u1 granted credits';
  exception when raise_exception then raise notice 'ok: non-admin cannot grant credits (%)', sqlerrm; end;
end $$;
select pg_temp.check((select (public.my_ai_status()->>'credits')::int = 0), 'my_ai_status works for user');
reset role;

-- 5-7. credits as the server (service_role)
set role service_role;
do $$ begin
  begin perform public.reserve_ai_credit('11111111-1111-1111-1111-111111111111', 'writing'); raise exception 'FAIL: reserved with 0 credits';
  exception when raise_exception then
    if sqlerrm <> 'NO_CREDITS' then raise; end if; raise notice 'ok: NO_CREDITS when empty'; end;
end $$;
select pg_temp.check(public.apply_credit_purchase('11111111-1111-1111-1111-111111111111', 'cs_1', 10, 499, 'cad'), 'purchase applied');
select pg_temp.check(not public.apply_credit_purchase('11111111-1111-1111-1111-111111111111', 'cs_1', 10, 499, 'cad'), 'duplicate webhook ignored');
select pg_temp.check((select credits = 10 from public.profiles where email = 'u1@test.com'), 'u1 has 10 credits');
create temp table r as select * from public.reserve_ai_credit('11111111-1111-1111-1111-111111111111', 'writing', 't01');
select pg_temp.check((select source = 'credit' from r), 'reserve uses a credit');
select pg_temp.check((select credits = 9 from public.profiles where email = 'u1@test.com'), 'credit deducted');
select public.refund_ai_credit((select usage_id from r), 'model error');
select public.refund_ai_credit((select usage_id from r), 'again');
select pg_temp.check((select credits = 10 from public.profiles where email = 'u1@test.com'), 'failed scoring refunded exactly once');

-- 8. subscription + fair-use cap
select public.apply_subscription('22222222-2222-2222-2222-222222222222', 'cus_2', 'sub_2', 'active', now() + interval '30 days', false, 'in_1', 999, 'cad');
update public.app_settings set value = '2' where key = 'ai_monthly_cap';
select pg_temp.check((select source = 'subscription' from public.reserve_ai_credit('22222222-2222-2222-2222-222222222222', 'speaking')), 'subscriber uses subscription');
select pg_temp.check((select source = 'subscription' from public.reserve_ai_credit('22222222-2222-2222-2222-222222222222', 'speaking')), 'subscriber 2nd use');
do $$ begin
  begin perform public.reserve_ai_credit('22222222-2222-2222-2222-222222222222', 'speaking'); raise exception 'FAIL: over cap without credits';
  exception when raise_exception then if sqlerrm <> 'NO_CREDITS' then raise; end if; raise notice 'ok: fair-use cap enforced'; end;
end $$;
select public.apply_credit_purchase('22222222-2222-2222-2222-222222222222', 'cs_2', 10, 499, 'cad');
select pg_temp.check((select source = 'credit' from public.reserve_ai_credit('22222222-2222-2222-2222-222222222222', 'speaking')), 'over cap falls back to credits');
update public.app_settings set value = '200' where key = 'ai_monthly_cap';
-- cancellation keeps access until period end; a webhook with an earlier date never shortens it
select public.apply_subscription(null, 'cus_2', 'sub_2', 'canceled', now() + interval '1 day', true);
select pg_temp.check((select sub_period_end > now() + interval '29 days' from public.profiles where email = 'u2@test.com'), 'cancel keeps paid period');
select pg_temp.check((select source = 'subscription' from public.reserve_ai_credit('22222222-2222-2222-2222-222222222222', 'writing')), 'cancelled sub still works until period end');
-- expired period: no subscription access
update public.profiles set sub_period_end = now() - interval '1 minute' where email = 'u2@test.com';
select pg_temp.check((select source = 'credit' from public.reserve_ai_credit('22222222-2222-2222-2222-222222222222', 'writing')), 'expired sub uses credits');
select pg_temp.check((select count(*) = 1 from public.payments where stripe_ref = 'in_1'), 'subscription payment recorded');
reset role;

-- 10. admin powers
select pg_temp.as_user('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
select pg_temp.check(public.admin_grant_credits('11111111-1111-1111-1111-111111111111', 5, 'welcome') = 15, 'admin grants credits');
select pg_temp.check((select count(*) = 3 from public.admin_users()), 'admin lists users');
select pg_temp.check((select (public.admin_stats()->>'users')::int = 3), 'admin stats');
insert into public.tests(id, title, data, published) values ('t99', 'Hidden test', '{}'::jsonb, false);
update public.tests set title = 'Edited title' where id = 't01';
select pg_temp.check((select count(*) = (select count(*) from public.tests where published) + 1 from public.tests), 'admin sees hidden tests');
reset role;

-- 11-12. tests & attempts for normal users
select pg_temp.as_user('11111111-1111-1111-1111-111111111111');
select pg_temp.check((select bool_and(published) and count(*) >= 1 and not bool_or(id = 't99') from public.tests), 'user does not see hidden test');
select pg_temp.check((select title = 'Edited title' from public.tests where id = 't01'), 'user sees admin edit');
update public.tests set title = 'hacked' where id = 't01';
select pg_temp.check((select title = 'Edited title' from public.tests where id = 't01'), 'user cannot edit tests');
insert into public.attempts(test_id, module, score, total) values ('t01', 'reading', 30, 38);
do $$ begin
  begin insert into public.attempts(user_id, test_id, module) values ('22222222-2222-2222-2222-222222222222', 't01', 'reading');
    raise exception 'FAIL: inserted attempt for another user';
  exception when insufficient_privilege then raise notice 'ok: cannot write attempts for others'; end;
end $$;
select pg_temp.check((select count(*) = 1 from public.attempts), 'user sees own attempts');
select pg_temp.check((select count(*) = 1 from public.credit_grants), 'user sees own credit grants');
reset role;
select pg_temp.as_user('22222222-2222-2222-2222-222222222222');
select pg_temp.check((select count(*) = 0 from public.attempts), 'other user cannot see u1 attempts');
reset role;

-- 13. anonymous visitors see nothing
set role anon;
do $$ begin
  begin perform count(*) from public.tests; raise exception 'FAIL: anon read tests';
  exception when insufficient_privilege then raise notice 'ok: anon cannot read tests'; end;
end $$;
reset role;
select 'ALL DB TESTS PASSED';
