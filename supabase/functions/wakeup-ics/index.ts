// WakeUp v4 Phase 8b: a user's timetable as a calendar feed, for "Show in Google Calendar".
//   GET /functions/v1/wakeup-ics?t=<token>  → text/calendar
// No sign-in (calendar apps can't send one): the secret token is the key. wakeup_ics_hit() finds whose it is and
// rate-limits it; only that user's planner rows are read. A wrong or stopped token gets 404.
// shared.js is src/ui/planner-core.js + src/shared/ics-core.js, copied by scripts/build-ics-function.js
// (test/ics-core.test.js checks it is up to date).
import './shared.js';
import { createClient } from 'npm:@supabase/supabase-js@2';

// deno-lint-ignore no-explicit-any
const Ics = (globalThis as any).IcsCore;
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const LISTS: Record<string, string> = { class: 'classes', change: 'changes', task: 'tasks' };
const plain = (status: number, body: string) => new Response(body, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

// "today" in the user's time zone, so the feed's range doesn't jump a day early
const todayIn = (tz: string | null) => {
  try { return new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); } catch { return new Date().toISOString().slice(0, 10); }
};

Deno.serve(async (req) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return plain(405, 'GET only');
  const token = new URL(req.url).searchParams.get('t') || '';
  if (!/^[a-f0-9]{48,64}$/.test(token)) return plain(404, 'This calendar link doesn’t exist.');
  const { data: hit, error } = await db.rpc('wakeup_ics_hit', { p_token: token });
  if (error) return plain(503, 'Try again later.');
  const who = Array.isArray(hit) ? hit[0] : null;
  if (!who) return plain(404, 'This calendar link doesn’t exist (it may have been reset in WakeUp).');
  if (who.limited) return plain(429, 'Too many requests for this link. Try again in an hour.');

  const { data: rows, error: e2 } = await db.from('wakeup_planner_items').select('kind, data').eq('user_id', who.user_id).eq('deleted', false).order('kind').order('id').limit(5000);
  if (e2) return plain(503, 'Try again later.');
  const p: Record<string, unknown> = { semester: { name: '', start: null, end: null, breaks: [] }, classes: [], changes: [], tasks: [] };
  for (const r of rows || []) {
    if (r.kind === 'semester') p.semester = { breaks: [], ...(r.data || {}) };
    else if (LISTS[r.kind] && r.data && typeof r.data === 'object') (p[LISTS[r.kind]] as unknown[]).push(r.data);
  }
  p.classes = (p.classes as { sessions?: unknown }[]).filter((c) => Array.isArray(c.sessions));
  p.changes = (p.changes as unknown[]).filter((x) => x && typeof x === 'object');
  let body: string;
  try { body = Ics.build(p, { tz: who.tz || '', tasks: !!who.tasks, today: todayIn(who.tz) }); } catch { return plain(500, 'Couldn’t build the calendar.'); }
  return new Response(req.method === 'HEAD' ? null : body, {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="wakeup.ics"', 'Cache-Control': 'private, max-age=900' },
  });
});
