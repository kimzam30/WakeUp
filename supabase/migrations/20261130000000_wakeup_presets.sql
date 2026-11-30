-- WakeUp v4 Phase 7: university presets.
-- wakeup_presets: the universities WakeUp can set itself up for. Everyone (signed in or not) can read the approved
-- ones and nothing else; only the project owner changes them (dashboard or SQL), by setting status to 'approved'.
-- wakeup_preset_submissions: "Suggest my university" from the apps. A signed-in user may add and read only their
-- own; the owner reads them all in the dashboard and copies a good one into wakeup_presets.
-- The apps check every preset again (src/shared/presets.js): https only, every address inside the preset's own sites.
create table public.wakeup_presets (
  id text primary key check (id ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  name text not null check (char_length(name) between 2 and 80),
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) < 16384),
  status text not null default 'pending' check (status in ('pending', 'approved', 'hidden')),
  note text check (char_length(note) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on table public.wakeup_presets is 'WakeUp app: university presets. Public read of approved rows only; owner-managed.';
create trigger wakeup_presets_touch before update on public.wakeup_presets
  for each row execute function public.wakeup_touch();

create table public.wakeup_preset_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 3 and 80),
  data jsonb not null default '{}'::jsonb check (pg_column_size(data) < 16384),
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
comment on table public.wakeup_preset_submissions is 'WakeUp app: users'' suggested university presets, reviewed by the owner.';
create index wakeup_preset_submissions_user on public.wakeup_preset_submissions (user_id, created_at);

alter table public.wakeup_presets enable row level security;
alter table public.wakeup_preset_submissions enable row level security;

create policy "approved presets: read" on public.wakeup_presets for select to anon, authenticated using (status = 'approved');
create policy "own submissions: add" on public.wakeup_preset_submissions for insert to authenticated with check (user_id = (select auth.uid()));
create policy "own submissions: read" on public.wakeup_preset_submissions for select to authenticated using (user_id = (select auth.uid()));

-- a few suggestions a day per user is plenty; stops a script from filling the table
create function public.wakeup_submission_limit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.wakeup_preset_submissions s where s.user_id = new.user_id and s.created_at > now() - interval '1 day') >= 5 then
    raise exception 'You can suggest up to 5 universities a day.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger wakeup_submission_limit before insert on public.wakeup_preset_submissions
  for each row execute function public.wakeup_submission_limit();

revoke all on public.wakeup_presets, public.wakeup_preset_submissions from anon, authenticated;
grant select on public.wakeup_presets to anon, authenticated;
grant select, insert on public.wakeup_preset_submissions to authenticated;

-- MMU is built into the apps too; this row is the example for new ones.
insert into public.wakeup_presets (id, name, status, data) values
  ('mmu', 'Multimedia University', 'approved', '{"short":"MMU","country":"MY","hosts":["mmu.edu.my"],"term":"Trimester","microsoft":true,
    "lms":{"name":"Ebwise","url":"https://ebwise.mmu.edu.my/my/courses.php","color":"#e8590c",
           "signIn":{"page":"/login/index.php","click":"a[href*=\"/auth/oidc/\"]","docs":"/pluginfile.php"}},"apps":[]}');
-- Drafts: their sign-in pages haven't been checked by hand yet, so they stay 'pending' (not visible in the apps).
insert into public.wakeup_presets (id, name, status, note, data) values
  ('uitm', 'Universiti Teknologi MARA', 'pending', 'Check the UFuture address and how students sign in before approving.',
   '{"short":"UiTM","country":"MY","hosts":["uitm.edu.my"],"term":"Semester","microsoft":true,
     "lms":{"name":"UFuture","url":"https://ufuture.uitm.edu.my/","color":"#5b2c83"},"apps":[]}'),
  ('usm', 'Universiti Sains Malaysia', 'pending', 'Check the eLearn@USM address and its sign-in button before approving.',
   '{"short":"USM","country":"MY","hosts":["usm.my"],"term":"Semester","microsoft":true,
     "lms":{"name":"eLearn@USM","url":"https://elearning.usm.my/","color":"#6a1b9a"},"apps":[]}'),
  ('ukm', 'Universiti Kebangsaan Malaysia', 'pending', 'Check the UKMFolio address and its sign-in button before approving.',
   '{"short":"UKM","country":"MY","hosts":["ukm.my"],"term":"Semester","microsoft":true,
     "lms":{"name":"UKMFolio","url":"https://ukmfolio.ukm.my/","color":"#c62828"},"apps":[]}');
