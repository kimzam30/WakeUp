// Settings cards for v4 Phase 8: Timetable → "In other calendars" (8b), "Deadlines" and "From a screenshot" (8d);
// Help & feedback with your reports (8e); "Fixed for you" in Updates. Same words as the desktop app.
import { useEffect, useState } from 'react';
import { Alert, Linking, View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import { Button, Card, Divider, Field, Sheet, Switch, Txt, useLayout } from './kit';
import { S, useTheme } from './theme';
import { Cloud, IcsCore, LmsCore } from '../lib/shared';
import { calendarLink, type Report } from '../lib/sync';
import { getState, kv, setSettings, useStore } from '../lib/store';
import { connectFeed, disconnectFeed, fixedForYou, lmsPreset, loadReports, refreshDeadlines, takeSummary, useLms, useReports } from '../lib/extras';
import { toast } from './Toast';

function SetRow({ title, desc, children, stack }: { title: string; desc?: string; children?: React.ReactNode; stack?: boolean }) {
  return (
    <View style={{ padding: S(4), gap: S(3), flexDirection: stack ? 'column' : 'row', alignItems: stack ? 'stretch' : 'center' }}>
      <View style={{ flex: stack ? undefined : 1, gap: 2 }}><Txt kind="headline" style={{ fontWeight: '500' }}>{title}</Txt>{desc ? <Txt kind="small" muted>{desc}</Txt> : null}</View>
      {children}
    </View>
  );
}
const tz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } };
const ago = (ts: number) => { if (!ts) return 'never'; const m = Math.round((Date.now() - ts) / 60e3); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(ts).toLocaleDateString(); };

// ---- 8b ----------------------------------------------------------------------------------------------------------
export function CalendarCard() {
  const { c } = useTheme();
  const { wide } = useLayout();
  const signedIn = useStore((x) => x.sync.signedIn);
  const [link, setLink] = useState<string | null>(kv.get<string | null>('calendar.link', null));
  const [tasks, setTasks] = useState(kv.get('calendar.tasks', false));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const url = (t: string | null) => (t ? `${Cloud.url}/functions/v1/wakeup-ics?t=${t}` : null);
  const keep = (l: string | null) => { setLink(l); kv.set('calendar.link', l); };
  useEffect(() => { if (signedIn) calendarLink('get').then((t) => keep(url(t))).catch(() => {}); }, [signedIn]);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); } };
  const google = async () => { if (!link) return; await Clipboard.setStringAsync(link); toast({ icon: 'check', text: 'Link copied. Paste it into “URL of calendar”, then Add calendar.' }); Linking.openURL('https://calendar.google.com/calendar/r/settings/addbyurl'); };
  const download = () => run(async () => {
    const file = `${FileSystem.cacheDirectory}WakeUp-timetable.ics`;
    await FileSystem.writeAsStringAsync(file, IcsCore.build(getState().planner, { tz: tz(), tasks }));
    const uri = await FileSystem.getContentUriAsync(file);
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', { data: uri, type: 'text/calendar', flags: 1 }).catch(() => { throw new Error('No calendar app on this phone can open it.'); });
  });
  return (
    <Card>
      {!signedIn ? <SetRow title="Show in Google Calendar" desc="Sign in with Google first (Account and sync). The link shows your timetable from the cloud, so it stays up to date." />
        : link ? (<>
          <SetRow title="Your calendar link" desc="Google Calendar, Apple Calendar and Outlook can subscribe to it. Google refreshes it every few hours, so new changes can take a while to appear. Anyone with the link can see your timetable." stack={!wide}>
            <View style={{ flexDirection: 'row', gap: S(2), flexWrap: 'wrap' }}>
              <Button small kind="primary" label="Open Google Calendar" onPress={google} />
              <Button small label="Copy link" onPress={() => { Clipboard.setStringAsync(link); toast({ icon: 'check', text: 'Link copied' }); }} />
            </View>
          </SetRow>
          <Divider />
          <SetRow title="Include tasks with a due date" desc="Exams and events are always in it."><Switch label="Include tasks" value={tasks} onChange={(v) => run(async () => { setTasks(v); kv.set('calendar.tasks', v); await calendarLink('create', { tz: tz(), tasks: v }); })} /></SetRow>
          <Divider />
          <SetRow title="Stop sharing" desc="The link stops working everywhere. You can make a new one any time.">
            <Button small kind="danger" label="Stop" disabled={busy} onPress={() => Alert.alert('Stop sharing your timetable?', 'The link stops working in every calendar that uses it.', [{ text: 'Cancel', style: 'cancel' }, { text: 'Stop sharing', style: 'destructive', onPress: () => run(async () => { await calendarLink('stop'); keep(null); }) }])} />
          </SetRow>
        </>) : (
          <SetRow title="Show in Google Calendar" desc="Get a private link your calendar app subscribes to: every class, cancellation, replacement, quiz and exam, kept up to date." stack={!wide}>
            <Button small kind="primary" label={busy ? 'Working…' : 'Get my link'} disabled={busy} onPress={() => run(async () => keep(url(await calendarLink('create', { tz: tz(), tasks }))))} />
          </SetRow>
        )}
      <Divider />
      <SetRow title="Open as a calendar file" desc="A one-time copy (.ics) for your calendar app. It doesn’t update by itself."><Button small label="Open" disabled={busy} onPress={download} /></SetRow>
      {err ? <Txt kind="small" style={{ color: c.bad, paddingHorizontal: S(4), paddingBottom: S(3) }}>{err}</Txt> : null}
    </Card>
  );
}

// ---- 8d ----------------------------------------------------------------------------------------------------------
export function DeadlinesCard() {
  const { c } = useTheme();
  const { wide } = useLayout();
  const s = useLms();
  useStore((x) => x.settings.university);
  const p = lmsPreset();
  const site = s.site || p.lms?.name || 'your learning site';
  const moodle = LmsCore.isMoodle(p);
  const [paste, setPaste] = useState(false);
  const [url, setUrl] = useState('');
  const [err, setErr] = useState('');
  const check = async () => { await refreshDeadlines({ quiet: false }); const m = takeSummary(); if (m) toast({ icon: 'check', text: m }); };
  const submit = async () => { setErr(''); try { await connectFeed(url, p.lms?.name); setPaste(false); setUrl(''); const m = takeSummary(); toast({ icon: 'check', text: m || `${site} connected` }); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } };
  return (
    <>
      <Card>
        {s.connected ? (
          <SetRow title={`Connected to ${site}`} desc={`Checked ${ago(s.last)} (${s.label}). WakeUp checks again when you open it, at most every 6 hours. Tasks you change or delete stay the way you left them.${s.error ? `\n${s.error}` : ''}`} stack={!wide}>
            <View style={{ flexDirection: 'row', gap: S(2) }}>
              <Button small label={s.busy ? 'Checking…' : 'Check now'} disabled={s.busy} onPress={check} />
              <Button small label="Disconnect" onPress={() => { disconnectFeed(); }} />
            </View>
          </SetRow>
        ) : (
          <SetRow title={p.lms ? `Connect ${site} deadlines` : 'Deadlines from a calendar link'} desc={moodle ? `WakeUp asks ${site} for your calendar link, using your sign-in there, and adds assignments and quizzes to Tasks, linked to their class.` : 'Paste your learning site’s calendar link and WakeUp adds the deadlines to Tasks.'} stack={!wide}>
            <View style={{ flexDirection: 'row', gap: S(2), flexWrap: 'wrap' }}>
              {moodle ? <Button small kind="primary" label={`Connect ${site}`} onPress={() => router.push('/connect-lms')} /> : null}
              <Button small label={moodle ? 'Paste a link' : 'Paste a calendar link'} onPress={() => setPaste(true)} />
            </View>
          </SetRow>
        )}
      </Card>
      <Sheet open={paste} onClose={() => setPaste(false)} title="Paste a calendar link" footer={<><Button kind="plain" label="Cancel" onPress={() => setPaste(false)} /><Button kind="primary" label="Connect" disabled={!url.trim() || s.busy} onPress={submit} /></>}>
        <Field label="Calendar link" value={url} onChangeText={setUrl} placeholder="https://… or webcal://…" keyboardType="url" autoCapitalize="none" autoCorrect={false} />
        <Txt kind="small" muted>{moodle ? `In ${site}: Calendar → Import or export calendars → Export calendar → All courses, Recent and upcoming → Get calendar URL.` : 'Look for “Export calendar”, “Subscribe” or “iCal” on your learning site.'} The link is kept in your phone’s secure storage.</Txt>
        {err ? <Txt kind="small" style={{ color: c.bad }}>{err}</Txt> : null}
      </Sheet>
    </>
  );
}
export function ScanCard() {
  return (
    <Card>
      <SetRow title="Read your timetable from a picture" desc="Pick a screenshot of your timetable. Your phone reads it and shows what it found before adding anything.">
        <Button small label="Pick" onPress={() => router.push('/scan')} />
      </SetRow>
    </Card>
  );
}

// ---- 8e ----------------------------------------------------------------------------------------------------------
const KIND: Record<Report['kind'], string> = { bug: 'Something’s broken', idea: 'An idea', question: 'A question' };
const STATUS: Record<Report['status'], [string, 'good' | 'info' | undefined]> = { new: ['Sent', undefined], seen: ['Kim has seen it', 'info'], fixed: ['Fixed', 'good'], wontfix: ['Not planned', undefined] };
export function HelpCard() {
  const { c } = useTheme();
  const signedIn = useStore((x) => x.sync.signedIn);
  const shake = useStore((x) => !!x.settings.shakeReport);
  const list = useReports();
  const [err, setErr] = useState('');
  useEffect(() => { if (signedIn) loadReports(true).catch((e) => setErr(e.message)); }, [signedIn]);
  return (
    <>
      <Card>
        <SetRow title="Tell Kim" desc="Something’s broken, an idea, or a question. Add a screenshot if it helps."><Button small kind="primary" label="Send feedback" onPress={() => router.push('/feedback')} /></SetRow>
        <Divider />
        <SetRow title="Shake to report a problem" desc="Shake your phone anywhere in WakeUp to open this form."><Switch label="Shake to report a problem" value={shake} onChange={(v) => setSettings({ shakeReport: v })} /></SetRow>
      </Card>
      {signedIn && list?.length ? (
        <Card>
          {list.map((r, i) => (
            <View key={r.id}>{i ? <Divider inset={16} /> : null}
              <View style={{ padding: S(4), gap: 2 }}>
                <Txt kind="small" style={{ color: STATUS[r.status][1] === 'good' ? c.good : STATUS[r.status][1] === 'info' ? c.accentText : c.muted, fontWeight: '600' }}>
                  {r.status === 'fixed' && r.fixed_in ? `Fixed in ${r.fixed_in}` : STATUS[r.status][0]} · {KIND[r.kind]} · {new Date(r.created_at).toLocaleDateString()}
                </Txt>
                <Txt numberOfLines={3}>{r.message}</Txt>
                {r.reply ? <Txt kind="small" muted>{`Kim: ${r.reply}`}</Txt> : null}
              </View>
            </View>
          ))}
        </Card>
      ) : null}
      {err ? <Txt kind="small" style={{ color: c.bad }}>{err}</Txt> : null}
    </>
  );
}
export function FixedForYou() {
  const signedIn = useStore((x) => x.sync.signedIn);
  const list = useReports();
  useEffect(() => { if (signedIn) loadReports().catch(() => {}); }, [signedIn]);
  const fixed = fixedForYou(list);
  if (!fixed.length) return null;
  return (
    <Card>
      {fixed.slice(0, 3).map((r, i) => (
        <View key={r.id}>{i ? <Divider inset={16} /> : null}
          <SetRow title={`Fixed in ${r.fixed_in}: the ${r.kind === 'bug' ? 'bug' : 'thing'} you reported`} desc={r.message.slice(0, 140)} />
        </View>
      ))}
    </Card>
  );
}
