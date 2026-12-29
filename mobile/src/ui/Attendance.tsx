// Attendance on the phone (v4 Phase 8a; the maths is src/ui/attendance-core.js, shared with the desktop): the card on
// the class page, the Were-you-there buttons (meeting sheet, Today), the badge on past classes and Today's warning.
// Kim approved the draft in docs/design/v4-attendance.html.
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { haptic } from '../lib/haptics';
import { setPlanner, useStore } from '../lib/store';
import { Attendance, Planner, type AttStats } from '../lib/shared';
import { dismissAsk } from '../lib/reminders';
import { classLabel, fmtDate, fmtTime } from '../lib/format';
import { useNow, useToday } from '../lib/hooks';
import type { AttStatus, ClassItem, Occurrence } from '../lib/types';
import { Button, Head, Line, Sheet, Switch, Txt } from './kit';
import { Icon } from './Icon';
import { R, S, T, useTheme } from './theme';

type Target = { ref: string; date: string; classId: string };
const ICON: Record<AttStatus, string> = { present: 'check', late: 'clock', absent: 'close', excused: 'info' };
const word = (s: AttStatus | null) => Attendance.WORD[s ?? 'none'];

export function markMeeting(o: Target, status: AttStatus | null) {
  haptic('tap');
  setPlanner((p) => ({ changes: Attendance.setMark(p, o, status).changes }));
  dismissAsk(o.ref, o.date);
}
function useTone() {
  const { c } = useTheme();
  return (s: AttStatus | null) => s === 'present' ? { fg: c.good, bg: c.goodBg } : s === 'late' ? { fg: c.warn, bg: c.warnBg } : s === 'absent' ? { fg: c.bad, bg: c.badBg } : s === 'excused' ? { fg: c.info, bg: c.infoBg } : { fg: c.muted, bg: c.sunken };
}

// Yes / Late / Missed (+ Excused and "Not marked" when `full`)
export function AttChooser({ o, full }: { o: Target; full?: boolean }) {
  const { c } = useTheme(); const tone = useTone();
  const enabled = useStore((s) => s.settings.attendanceEnabled === true);
  const cur = useStore((s) => Attendance.markFor(s.planner, o.ref, o.date)?.status ?? null);
  if (!enabled) return null;
  const list: AttStatus[] = full ? ['present', 'late', 'absent', 'excused'] : ['present', 'late', 'absent'];
  const label = (s: AttStatus) => (s === 'present' ? (full ? 'There' : 'Yes') : word(s));
  return (
    <View style={{ gap: S(2) }}>
      <View style={{ flexDirection: 'row', gap: S(2), flexWrap: 'wrap' }}>
        {list.map((s) => {
          const on = cur === s; const t = tone(s);
          return (
            <Pressable key={s} accessibilityRole="button" accessibilityLabel={label(s)} accessibilityState={{ selected: on }} onPress={() => markMeeting(o, s)}
              style={({ pressed }) => ({ flexGrow: 1, flexBasis: full ? '40%' : 0, minHeight: 44, borderRadius: R.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: S(1),
                backgroundColor: on ? t.fg : t.bg, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
              <Icon name={ICON[s]} size={16} color={on ? c.bg : t.fg} />
              <Txt kind="small" style={{ color: on ? c.bg : t.fg, fontWeight: '600' }}>{label(s)}</Txt>
            </Pressable>
          );
        })}
      </View>
      {full && cur ? <Button kind="plain" small label="Not marked" onPress={() => markMeeting(o, null)} /> : null}
    </View>
  );
}

// the mark on a past class in the timetable list
export function AttBadge({ o }: { o: Occurrence }) {
  const { c } = useTheme(); const tone = useTone();
  const now = useNow();
  const enabled = useStore((s) => s.settings.attendanceEnabled === true);
  const m = useStore((s) => Attendance.markFor(s.planner, o.ref, o.date)?.status ?? null);
  if (!enabled || !o.live || !Attendance.isOver(o, now) || (!m && !Attendance.settingsOf(o.cls).ask)) return null;
  const t = tone(m);
  return (
    <View accessibilityLabel={word(m)} style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: m ? t.fg : 'transparent', borderWidth: m ? 0 : 1.5, borderColor: c.faint }}>
      {m ? <Icon name={ICON[m]} size={14} color={c.bg} stroke={2.6} /> : null}
    </View>
  );
}

function Dots({ s, now }: { s: AttStats; now: number }) {
  const { c } = useTheme(); const tone = useTone();
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
      {s.list.map((m) => {
        const over = Attendance.isOver(m.o, now);
        if (!m.live) return <View key={m.key} style={{ width: 14, height: 14, justifyContent: 'center', alignItems: 'center' }}><View style={{ width: 10, height: 2, borderRadius: 1, backgroundColor: c.faint }} /></View>;
        if (!over) return <View key={m.key} style={{ width: 14, height: 14, borderRadius: 7, borderWidth: 1.5, borderColor: c.lineStrong }} />;
        return <View key={m.key} style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: m.mark ? tone(m.mark).fg : c.sunken, borderWidth: m.mark ? 0 : 1.5, borderColor: c.faint }} />;
      })}
    </View>
  );
}

// The class page's Attendance card
export function AttendanceCard({ cls }: { cls: ClassItem }) {
  const { c } = useTheme(); const tone = useTone();
  const enabled = useStore((s) => s.settings.attendanceEnabled === true);
  const planner = useStore((s) => s.planner);
  const today = useToday();
  const now = useNow();
  const s = Attendance.stats(planner, cls.id, today, now);
  const [all, setAll] = useState(false);
  const [edit, setEdit] = useState<Target | null>(null);
  const [setOpen, setSetOpen] = useState(false);
  if (!enabled) return null;
  const past = [...s.past].reverse();
  const shown = all ? past : past.slice(0, 4);
  const headColor = s.tone === 'bad' ? c.bad : s.tone === 'warn' ? c.warn : c.text;
  const save = (k: 'rule' | 'late' | 'ask', v: number | boolean) => {
    const next = Attendance.cleanSettings({ ...Attendance.settingsOf(cls), [k]: v });
    setPlanner((p) => ({ classes: p.classes.map((x) => { if (x.id !== cls.id) return x; const { attendance: _a, ...rest } = x; return next ? { ...rest, attendance: next } : rest; }) }));
  };
  return (
    <View style={{ gap: S(2) }}>
      <Head title="Attendance" link={`Rule ${s.rule}%`} onLink={() => setSetOpen(true)} />
      <View style={{ gap: S(3), padding: S(4), borderRadius: R.card, backgroundColor: c.raised, borderWidth: 1, borderColor: c.line }}>
        <View style={{ gap: S(1) }}>
          <Txt kind="title" style={{ color: headColor }}>{Attendance.headline(s)}</Txt>
          <Txt kind="small" muted>{Attendance.detail(s)}</Txt>
        </View>
        {s.list.length ? <Dots s={s} now={now} /> : <Txt kind="small" muted>No meetings yet this semester.</Txt>}
      </View>
      {shown.map((m, i) => (
        <Line key={m.key} first={!i} onPress={() => setEdit({ ref: m.ref, date: m.date, classId: cls.id })}>
          <View style={{ flex: 1 }}>
            <Txt>{fmtDate(m.date)}</Txt>
            <Txt kind="small" muted>{`${fmtTime(m.start)}–${fmtTime(m.end)}`}</Txt>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: S(3), minHeight: 28, borderRadius: 14, backgroundColor: tone(m.mark).bg }}>
            {m.mark ? <Icon name={ICON[m.mark]} size={14} color={tone(m.mark).fg} /> : null}
            <Txt kind="small" style={{ color: tone(m.mark).fg, fontWeight: '600' }}>{word(m.mark)}</Txt>
          </View>
        </Line>
      ))}
      {past.length > 4 ? <Button kind="plain" small label={all ? 'Show fewer' : `See all ${past.length}`} onPress={() => setAll(!all)} /> : null}

      <Sheet open={!!edit} onClose={() => setEdit(null)} title={edit ? fmtDate(edit.date) : ''}>
        {edit ? <AttChooser o={edit} full /> : null}
        <Button label="Done" full onPress={() => setEdit(null)} />
      </Sheet>
      <Sheet open={setOpen} onClose={() => setSetOpen(false)} title="Attendance">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S(3) }}>
          <View style={{ flex: 1 }}><Txt>Attendance rule</Txt><Txt kind="small" muted>Each course sets its own; 80% is common.</Txt></View>
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: c.sunken, borderRadius: R.pill }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Lower the rule" hitSlop={6} onPress={() => save('rule', s.rule - 5)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Txt style={[T.headline]}>−</Txt></Pressable>
            <Txt style={[T.headline, { minWidth: 48, textAlign: 'center', fontVariant: ['tabular-nums'] }]}>{`${s.rule}%`}</Txt>
            <Pressable accessibilityRole="button" accessibilityLabel="Raise the rule" hitSlop={6} onPress={() => save('rule', s.rule + 5)} style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}><Txt style={[T.headline]}>+</Txt></Pressable>
          </View>
        </View>
        <Txt kind="small" muted>{s.total == null ? 'Set your semester dates (Settings → Timetable) to see how many you can miss.' : `With ${s.rule}% of ${s.total} classes you can miss ${s.allowed} in total. Cancelled and excused classes don’t count.`}</Txt>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S(3) }}>
          <View style={{ flex: 1 }}><Txt>Late counts as there</Txt><Txt kind="small" muted>Turn off if your lecturer counts late as missed.</Txt></View>
          <Switch label="Late counts as there" value={s.late} onChange={(v) => save('late', v)} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S(3) }}>
          <View style={{ flex: 1 }}><Txt>Ask when the class ends</Txt><Txt kind="small" muted>One notification: Yes, Late or Missed.</Txt></View>
          <Switch label="Ask when the class ends" value={s.ask} onChange={(v) => save('ask', v)} />
        </View>
      </Sheet>
    </View>
  );
}

// Today: warnings, then "X just ended, were you there?"
export function AttToday() {
  const { c } = useTheme();
  const enabled = useStore((s) => s.settings.attendanceEnabled === true);
  const planner = useStore((s) => s.planner);
  const mode = useStore((s) => s.settings.classLabel);
  const today = useToday();
  const now = useNow();
  if (!enabled) return null;
  const warn = Attendance.warnings(planner, today, now);
  const ask = Attendance.toAsk(planner, today, now);
  if (!warn.length && !ask.length) return null;
  return (
    <View style={{ gap: S(3) }}>
      {warn.map(({ cls, s }) => (
        <View key={cls.id} accessibilityRole="alert" style={{ flexDirection: 'row', gap: S(3), padding: S(4), borderRadius: R.card, backgroundColor: s.tone === 'bad' ? c.badBg : c.warnBg }}>
          <Icon name="info" size={20} color={s.tone === 'bad' ? c.bad : c.warn} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt style={{ color: s.tone === 'bad' ? c.bad : c.warn, fontWeight: '600' }}>{s.left! < 0 ? `You’re below ${s.rule}% in ${classLabel(cls, mode)}` : `Careful: you can miss 0 more ${classLabel(cls, mode)} classes`}</Txt>
            <Txt kind="small" style={{ color: s.tone === 'bad' ? c.bad : c.warn }}>{`${s.missed} missed of ${s.total}, rule ${s.rule}%.`}</Txt>
          </View>
        </View>
      ))}
      {ask.map((o) => (
        <View key={o.key} style={{ gap: S(3), padding: S(4), borderRadius: R.card, backgroundColor: c.raised, borderWidth: 1, borderColor: c.line, borderLeftWidth: 5, borderLeftColor: o.cls.color }}>
          <View style={{ gap: 2 }}>
            <Txt style={{ fontWeight: '600' }}>{`${classLabel(o.cls, mode)} just ended`}</Txt>
            <Txt kind="small" muted>{`Were you there? · ${fmtTime(o.start)}–${fmtTime(o.end)}`}</Txt>
          </View>
          <AttChooser o={{ ref: o.ref, date: o.date, classId: o.classId }} />
        </View>
      ))}
    </View>
  );
}

// in a class meeting's sheet, once it has started
export function AttOcc({ o }: { o: Occurrence }) {
  const attOn = useStore((s) => s.settings.attendanceEnabled === true);
  const now = useNow();
  if (!attOn || !o.live || now < Planner.at(o.date, o.start)) return null;
  return (
    <View style={{ gap: S(2) }}>
      <Txt kind="headline">Were you there?</Txt>
      <AttChooser o={{ ref: o.ref, date: o.date, classId: o.classId }} full />
    </View>
  );
}
