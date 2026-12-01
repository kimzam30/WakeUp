-- WakeUp v4 Phase 8b: the timetable in Google Calendar (or Apple Calendar, Outlook) as a subscribed link.
-- Each user has at most one secret link token. Nobody reads the table directly: the apps go through
-- wakeup_ics_link() (only ever the caller's own row), and the `wakeup-ics` Edge Function goes through
-- wakeup_ics_hit() with the service role, which also rate-limits each link.
create table public.wakeup_ics_tokens (
  user_id uuid primary key references auth.users (id) on delete cascade,
  token text not null unique check (token ~ '^[a-f0-9]{48,64}$'),
  tz text check (tz is null or tz ~ '^[A-Za-z0-9_+/-]{1,64}$'),
  tasks boolean not null default false,
  created_at timestamptz not null default now(),
  window_start timestamptz,
  hits integer not null default 0,
  last_used timestamptz
);
comment on table public.wakeup_ics_tokens is 'WakeUp app: secret calendar-subscription link per user (8b). Read only through functions.';
alter table public.wakeup_ics_tokens enable row level security;
revoke all on public.wakeup_ics_tokens from anon, authenticated;

-- The apps: action 'get' (the link, if there is one), 'create' (make one if needed, and save the time zone and
-- whether tasks are included), 'reset' (a new token: the old link stops working), 'stop' (no link at all).
create function public.wakeup_ics_link(action text, tz text default null, tasks boolean default null) returns text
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
    insert into public.wakeup_ics_tokens as t (user_id, token, tz, tasks)
      values (me, fresh, wakeup_ics_link.tz, coalesce(wakeup_ics_link.tasks, false))
      on conflict (user_id) do update set
        token = case when action = 'reset' then excluded.token else t.token end,
        tz = coalesce(excluded.tz, t.tz),
        tasks = coalesce(wakeup_ics_link.tasks, t.tasks),
        created_at = case when action = 'reset' then now() else t.created_at end
      returning t.token into out;
    return out;
  end if;
  raise exception 'Unknown action %', action using errcode = '22023';
end $$;
revoke all on function public.wakeup_ics_link(text, text, boolean) from public, anon;
grant execute on function public.wakeup_ics_link(text, text, boolean) to authenticated;

-- The Edge Function: who a token belongs to, counting the fetch. Calendar apps refresh every few hours; more than
-- 60 fetches an hour for one link is a script, so it gets nothing until the hour is over.
create function public.wakeup_ics_hit(p_token text)
returns table (user_id uuid, tz text, tasks boolean, limited boolean)
language plpgsql security definer set search_path = '' as $$
begin
  return query
  update public.wakeup_ics_tokens t set
    hits = case when t.window_start is null or t.window_start < now() - interval '1 hour' then 1 else t.hits + 1 end,
    window_start = case when t.window_start is null or t.window_start < now() - interval '1 hour' then now() else t.window_start end,
    last_used = now()
  where t.token = p_token
  returning t.user_id, t.tz, t.tasks, (t.hits > 60);
end $$;
revoke all on function public.wakeup_ics_hit(text) from public, anon, authenticated;
grant execute on function public.wakeup_ics_hit(text) to service_role;
