-- WakeUp v3.0.0 Phase 0 security hardening migration.
-- 1. Fix wakeup_preset_submissions created_at rate-limit bypass (column grants + server clock + advisory lock).
-- 2. Add per-user row cap on wakeup_planner_items (protects shared RM0 NhakoEcoDB).
-- 3. Tighten wakeup_feedback shot path ownership + advisory lock on rate-limit trigger.
-- 4. Reset hits/window_start when rotating an ICS token via wakeup_ics_link('reset').

-- 1. wakeup_preset_submissions: restrict INSERT columns and force server created_at
revoke insert on public.wakeup_preset_submissions from authenticated;
grant insert (name, data, note) on public.wakeup_preset_submissions to authenticated;

create or replace function public.wakeup_submission_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.created_at := now();
  perform pg_advisory_xact_lock(hashtext('wakeup_preset_sub:' || coalesce(new.user_id::text, '')));
  if (select count(*) from public.wakeup_preset_submissions s
      where s.user_id = new.user_id and s.created_at > now() - interval '1 day') >= 5 then
    raise exception 'up to 5 suggestions a day' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- 2. wakeup_planner_items: per-user row cap (5,000 rows max)
create or replace function public.wakeup_planner_row_cap()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.wakeup_planner_items p where p.user_id = new.user_id) >= 5000 then
    raise exception 'planner item limit reached' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.wakeup_planner_row_cap() from public, anon, authenticated;
drop trigger if exists wakeup_planner_row_cap on public.wakeup_planner_items;
create trigger wakeup_planner_row_cap
  before insert on public.wakeup_planner_items
  for each row execute function public.wakeup_planner_row_cap();

-- 3. wakeup_feedback: verify shot belongs to owner and lock rate-limit check
drop policy if exists "feedback: add own" on public.wakeup_feedback;
create policy "feedback: add own" on public.wakeup_feedback
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (shot is null or shot like ((select auth.uid())::text || '/%'))
  );

create or replace function public.wakeup_feedback_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.created_at := now();
  if new.user_id is not null then
    perform pg_advisory_xact_lock(hashtext('wakeup_fb_u:' || new.user_id::text));
    if (select count(*) from public.wakeup_feedback f
        where f.user_id = new.user_id and f.created_at > now() - interval '1 day') >= 5 then
      raise exception 'up to 5 reports a day' using errcode = 'P0001';
    end if;
  else
    perform pg_advisory_xact_lock(hashtext('wakeup_fb_a:' || coalesce(new.ip_hash, '')));
    if (select count(*) from public.wakeup_feedback f
        where f.user_id is null and f.ip_hash = new.ip_hash and f.created_at > now() - interval '1 day') >= 3 then
      raise exception 'up to 3 reports a day' using errcode = 'P0001';
    end if;
    if (select count(*) from public.wakeup_feedback f
        where f.user_id is null and f.created_at > now() - interval '1 day') >= 100 then
      raise exception 'too many reports today' using errcode = 'P0001';
    end if;
  end if;
  return new;
end;
$$;

-- 4. wakeup_ics_link: keep exact returns text signature, reset hits and window_start on token rotation
create or replace function public.wakeup_ics_link(action text, tz text default null, tasks boolean default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  fresh text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  out text;
begin
  if me is null then raise exception 'Sign in first.' using errcode = '42501'; end if;
  if action = 'stop' then
    delete from public.wakeup_ics_tokens where user_id = me;
    return null;
  elsif action = 'get' then
    select t.token into out from public.wakeup_ics_tokens t where t.user_id = me;
    return out;
  elsif action in ('create', 'reset') then
    insert into public.wakeup_ics_tokens as t (user_id, token, tz, tasks, hits, window_start)
      values (me, fresh, wakeup_ics_link.tz, coalesce(wakeup_ics_link.tasks, false), 0, now())
      on conflict (user_id) do update set
        token = case when action = 'reset' then excluded.token else t.token end,
        tz = coalesce(excluded.tz, t.tz),
        tasks = coalesce(wakeup_ics_link.tasks, t.tasks),
        created_at = case when action = 'reset' then now() else t.created_at end,
        hits = case when action = 'reset' then 0 else t.hits end,
        window_start = case when action = 'reset' then now() else t.window_start end
      returning t.token into out;
    return out;
  end if;
  raise exception 'Unknown action %', action using errcode = '22023';
end $$;
