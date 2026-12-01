-- WakeUp v4 Phase 8e: feedback, bug reports and ideas from the apps.
-- A signed-in user adds their own reports and reads only their own ("Your reports", with the status Kim sets).
-- They can't set the status, Kim's reply or the version it was fixed in: those columns aren't granted to them.
-- Signed-out reports come in through the `wakeup-feedback` Edge Function (service role), with stricter limits.
-- Kim reads everything in the dashboard: the wakeup_feedback_inbox view (only the owner can read it).
create table public.wakeup_feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid default auth.uid() references auth.users (id) on delete set null,
  kind text not null check (kind in ('bug', 'idea', 'question')),
  message text not null check (char_length(message) between 1 and 4000),
  details jsonb check (details is null or pg_column_size(details) < 32768),
  email text check (email is null or (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+$')),
  shot text check (shot is null or shot ~ '^[a-z0-9-]{1,40}/[a-z0-9-]{1,40}\.(webp|png|jpg)$'),
  source text not null default 'app' check (source in ('app', 'anon')),
  ip_hash text check (ip_hash is null or char_length(ip_hash) = 64),
  status text not null default 'new' check (status in ('new', 'seen', 'fixed', 'wontfix')),
  fixed_in text check (fixed_in is null or fixed_in ~ '^\d+\.\d+\.\d+$'),
  reply text check (reply is null or char_length(reply) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.wakeup_feedback is 'WakeUp app: bug reports, ideas and questions. Users add and read their own; owner triages.';
create index wakeup_feedback_user on public.wakeup_feedback (user_id, created_at);
create index wakeup_feedback_anon on public.wakeup_feedback (ip_hash, created_at) where ip_hash is not null;
create trigger wakeup_feedback_touch before update on public.wakeup_feedback
  for each row execute function public.wakeup_touch();

alter table public.wakeup_feedback enable row level security;
create policy "own feedback: add" on public.wakeup_feedback for insert to authenticated
  with check (user_id = (select auth.uid()) and source = 'app');
create policy "own feedback: read" on public.wakeup_feedback for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.wakeup_feedback from anon, authenticated;
grant select (id, kind, message, status, fixed_in, reply, created_at, updated_at) on public.wakeup_feedback to authenticated;
grant insert (kind, message, details, email, shot) on public.wakeup_feedback to authenticated;

-- 5 a day per signed-in user; signed out: 3 a day per network and 100 a day in all
create function public.wakeup_feedback_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.user_id is not null then
    if (select count(*) from public.wakeup_feedback f where f.user_id = new.user_id and f.created_at > now() - interval '1 day') >= 5 then
      raise exception 'You can send up to 5 reports a day.' using errcode = 'P0001';
    end if;
  else
    if new.ip_hash is null then raise exception 'Signed-out reports need the Edge Function.' using errcode = '42501'; end if;
    if (select count(*) from public.wakeup_feedback f where f.ip_hash = new.ip_hash and f.created_at > now() - interval '1 day') >= 3
       or (select count(*) from public.wakeup_feedback f where f.user_id is null and f.created_at > now() - interval '1 day') >= 100 then
      raise exception 'You can send up to 3 reports a day without signing in.' using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;
create trigger wakeup_feedback_limit before insert on public.wakeup_feedback
  for each row execute function public.wakeup_feedback_limit();

-- Kim's inbox: newest first, with the sender's sign-in email. Only the owner (dashboard / SQL) can read it.
create view public.wakeup_feedback_inbox with (security_invoker = true) as
  select f.id, f.created_at, f.status, f.kind, f.message, f.email, coalesce(u.email, '(signed out)') as account,
         f.details ->> 'version' as version, f.details ->> 'platform' as platform, f.shot, f.fixed_in, f.reply
  from public.wakeup_feedback f left join auth.users u on u.id = f.user_id
  order by f.created_at desc;
revoke all on public.wakeup_feedback_inbox from anon, authenticated;

-- Screenshots: a private bucket, 2 MB each, images only. A signed-in user uploads into their own folder
-- (<user id>/<report id>.webp) and can't read anything back; signed-out ones go through the Edge Function.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('feedback', 'feedback', false, 2097152, array['image/webp', 'image/png', 'image/jpeg'])
  on conflict (id) do nothing;
create policy "feedback shots: add own" on storage.objects for insert to authenticated
  with check (bucket_id = 'feedback' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- the limit counts rows the user can't read column by column, so it runs as the owner
alter function public.wakeup_feedback_limit() security definer;
revoke all on function public.wakeup_feedback_limit() from public, anon, authenticated;
