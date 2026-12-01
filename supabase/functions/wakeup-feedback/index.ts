// WakeUp v4 Phase 8e: feedback from someone who isn't signed in (signed-in users insert into wakeup_feedback
// themselves). POST JSON { kind, message, details?, email?, shot? (base64 WebP/PNG/JPEG, ≤ 2 MB) }.
// The network is kept only as a salted hash, for the limit of 3 a day (the table's trigger enforces it).
import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const KINDS = ['bug', 'idea', 'question'];
const TYPES: Record<string, string> = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg' };

async function sha256(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'POST only' });
  if (Number(req.headers.get('content-length') || 0) > 3_000_000) return reply(413, { error: 'That’s too big. Try a smaller screenshot.' });
  // deno-lint-ignore no-explicit-any
  let b: any; try { b = await req.json(); } catch { return reply(400, { error: 'Bad request' }); }
  const message = String(b?.message ?? '').trim().slice(0, 4000);
  if (!KINDS.includes(b?.kind) || !message) return reply(400, { error: 'Say what happened first.' });
  const email = typeof b.email === 'string' && /^[^@\s]+@[^@\s]+$/.test(b.email.trim()) ? b.email.trim().slice(0, 254) : null;
  const details = b.details && typeof b.details === 'object' && JSON.stringify(b.details).length < 30000 ? b.details : null;
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
  const ip_hash = await sha256(`${ip}|${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`);

  const id = crypto.randomUUID();
  let shot: string | null = null;
  if (typeof b.shot === 'string' && b.shot) {
    const m = /^data:image\/(webp|png|jpeg);base64,(.+)$/.exec(b.shot);
    if (!m) return reply(400, { error: 'The screenshot isn’t an image.' });
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
    const bytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
    if (bytes.length > 2_097_152) return reply(413, { error: 'The screenshot is over 2 MB.' });
    shot = `anon/${id}.${ext}`;
    const { error } = await db.storage.from('feedback').upload(shot, bytes, { contentType: TYPES[ext] });
    if (error) shot = null; // the report still matters without the picture
  }
  const { error } = await db.from('wakeup_feedback').insert({ id, user_id: null, kind: b.kind, message, details, email, shot, source: 'anon', ip_hash });
  if (error) {
    if (shot) await db.storage.from('feedback').remove([shot]);
    return reply(/up to 3/.test(error.message) ? 429 : 503, { error: /up to 3/.test(error.message) ? 'You can send up to 3 reports a day without signing in.' : 'It didn’t go through. Try again later.' });
  }
  return reply(200, { ok: true, id });
});
