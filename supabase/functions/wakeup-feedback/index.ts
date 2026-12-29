// WakeUp feedback Edge Function (hardened in v3.0.0 Phase 0):
// Feedback from someone who isn't signed in (signed-in users insert into wakeup_feedback themselves).
// POST JSON { kind, message, details?, email?, shot? (base64 WebP/PNG/JPEG, <= 2 MB) }.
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

function clientIp(req: Request): string {
  const cf = req.headers.get('cf-connecting-ip')?.trim();
  if (cf) return cf;
  const real = req.headers.get('x-real-ip')?.trim();
  if (real) return real;
  const xff = (req.headers.get('x-forwarded-for') || '').split(',').map((s) => s.trim()).filter(Boolean);
  return xff[xff.length - 1] || 'unknown';
}

function validMagic(ext: string, b: Uint8Array): boolean {
  if (b.length < 12) return false;
  if (ext === 'png') return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (ext === 'jpg') return b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  if (ext === 'webp') return b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  return false;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return reply(405, { error: 'POST only' });
  if (Number(req.headers.get('content-length') || 0) > 3_000_000) return reply(413, { error: 'That’s too big. Try a smaller screenshot.' });
  const rawText = await req.text();
  if (rawText.length > 3_000_000) return reply(413, { error: 'That’s too big. Try a smaller screenshot.' });
  // deno-lint-ignore no-explicit-any
  let b: any; try { b = JSON.parse(rawText); } catch { return reply(400, { error: 'Bad request' }); }
  const message = String(b?.message ?? '').trim().slice(0, 4000);
  if (!KINDS.includes(b?.kind) || !message) return reply(400, { error: 'Say what happened first.' });
  const email = typeof b.email === 'string' && /^[^@\s]+@[^@\s]+$/.test(b.email.trim()) ? b.email.trim().slice(0, 254) : null;
  const details = b.details && typeof b.details === 'object' && JSON.stringify(b.details).length < 30000 ? b.details : null;

  let shotBytes: Uint8Array | null = null;
  let shotExt = '';
  if (typeof b.shot === 'string' && b.shot) {
    const m = /^data:image\/(webp|png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(b.shot);
    if (!m) return reply(400, { error: 'The screenshot isn’t an image.' });
    shotExt = m[1] === 'jpeg' ? 'jpg' : m[1];
    try { shotBytes = Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0)); } catch { return reply(400, { error: 'The screenshot isn’t a valid image.' }); }
    if (shotBytes.length > 2_097_152) return reply(413, { error: 'The screenshot is over 2 MB.' });
    if (!validMagic(shotExt, shotBytes)) return reply(400, { error: 'The screenshot isn’t a valid image.' });
  }

  const salt = Deno.env.get('FEEDBACK_IP_SALT') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  const ip_hash = await sha256(`${clientIp(req)}|${salt}`);
  const id = crypto.randomUUID();

  // Insert first so the DB rate-limit trigger runs BEFORE any Storage upload bandwidth is used
  const { error } = await db.from('wakeup_feedback').insert({ id, user_id: null, kind: b.kind, message, details, email, shot: null, source: 'anon', ip_hash });
  if (error) {
    const limited = error.code === 'P0001' || /up to 3|too many/i.test(error.message);
    return reply(limited ? 429 : 503, { error: limited ? 'You can send up to 3 reports a day without signing in.' : 'It didn’t go through. Try again later.' });
  }

  if (shotBytes && shotExt) {
    const shotPath = `anon/${id}.${shotExt}`;
    const up = await db.storage.from('feedback').upload(shotPath, shotBytes, { contentType: TYPES[shotExt] });
    if (!up.error) await db.from('wakeup_feedback').update({ shot: shotPath }).eq('id', id);
  }
  return reply(200, { ok: true, id });
});
