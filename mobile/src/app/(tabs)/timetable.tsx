// Timetable: a list of the coming two weeks (default on phones) or a week grid (default on tablets). Swipe the
// grid sideways to change the week when the days fit on screen.
// Tap a class for its details and one-off changes (cancel this date, online today): a sheet on phones, a panel
// beside the week on a landscape tablet. Edit or add classes in a modal. The Flip cover screen shows the list only.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Button, Card, Chip, Divider, Empty, Field, Head, IconButton, Line, Page, Pick, Row, Segmented, Sheet, Txt, useLayout } from '../../ui/kit';
import { ClassIcon } from '../../ui/ClassBits';
import { AttBadge, AttOcc } from '../../ui/Attendance';
import { DateField, TimeField } from '../../ui/DateField';
import { Icon } from '../../ui/Icon';
import { R, S, STATUS, useTheme } from '../../ui/theme';
import { Planner, Schema } from '../../lib/shared';
import { setPlanner, setTabSwipeBlocked, useStore } from '../../lib/store';
import { DAYS, KIND, MONTHS, classLabel, classSub, fmtDate, fmtTime } from '../../lib/format';
import { ClassTasks } from '../../ui/ClassTasks';
import { useNow, useToday } from '../../lib/hooks';
import type { Change, Kind, Occurrence, Semester, Task } from '../../lib/types';
import { ClassNotes } from '../../ui/ClassNotes';
import { undoToast } from '../../ui/Toast';
import { openJoin } from '../../lib/open';
import { AddSheet } from '../../ui/AddSheet';
import { MonthGrid } from '../../ui/MonthGrid';

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = (d: string) => `${d.slice(0, 7)}-01`;
const addMonths = (m: string, n: number) => { const p = Planner.parse(m); return Planner.ymd(new Date(p.getFullYear(), p.getMonth() + n, 1)); };
const monthName = (m: string) => { const p = Planner.parse(m); return `${MONTH_NAMES[p.getMonth()]} ${p.getFullYear()}`; };


export default function Timetable() {
  const { c } = useTheme();
  const { size, wide, twoCol } = useLayout();
  const planner = useStore((s) => s.planner);
  const weekStart = useStore((s) => s.settings.weekStart);
  const mode = useStore((s) => s.settings.classLabel);
  const cover = size === 'cover';
  // the view follows the window (phone → list, tablet → week) until you pick one yourself
  const [pick, setPick] = useState<'list' | 'week' | 'month' | null>(null);
  const view = cover ? 'list' : pick ?? (wide ? 'week' : 'list');
  const today = useToday();
  // the week shown: this week again whenever the day or the week start changes, else wherever you moved it
  const thisWeek = Planner.startOfWeek(today, weekStart);
  const [nav, setNav] = useState({ base: thisWeek, first: thisWeek });
  if (nav.base !== thisWeek) setNav({ base: thisWeek, first: thisWeek }); // React's "adjust state when a prop changes"
  const first = nav.base === thisWeek ? nav.first : thisWeek;
  const setFirst = (f: string | ((prev: string) => string)) => setNav((n) => ({ ...n, first: typeof f === 'function' ? f(n.first) : f }));
  const thisMonth = monthOf(today);
  const [mnav, setMnav] = useState({ base: thisMonth, month: thisMonth });
  if (mnav.base !== thisMonth) setMnav({ base: thisMonth, month: thisMonth });
  const month = mnav.base === thisMonth ? mnav.month : thisMonth;
  const setMonth = (m: string) => setMnav((n) => ({ ...n, month: m }));
  // Add: the day new things go on is today, or the first day you're looking at
  const [add, setAdd] = useState<{ editId: string | null } | null>(null);
  const addDay = view === 'month' ? (month === thisMonth ? today : month) : view === 'week' && first !== thisWeek ? first : today;
  const editItem = (t: Task) => setAdd({ editId: t.id });
  const [picked, setSel] = useState<Occurrence | null>(null);
  // the picked class meeting, read again from the timetable so edits (kind, notes) show at once
  const sel = useMemo(() => (picked ? Planner.occurrencesOn(picked.date, planner).find((x) => x.key === picked.key) ?? picked : null), [picked, planner]);
  const [semOpen, setSemOpen] = useState(false);
  // search opens the Timetable with ?date= (that day's week) and maybe ?edit= (an exam or event's sheet)
  const { date: goDate, edit: goEdit } = useLocalSearchParams<{ date?: string; edit?: string }>();
  const goKey = goDate || goEdit ? `${goDate ?? ''}|${goEdit ?? ''}` : '';
  const [seenGo, setSeenGo] = useState('');
  if (goKey !== seenGo) { // React's "adjust state when a prop changes"
    setSeenGo(goKey);
    if (goDate && /^\d{4}-\d{2}-\d{2}$/.test(goDate)) {
      setFirst(Planner.startOfWeek(goDate, weekStart)); setMonth(monthOf(goDate));
      if (view === 'list' && !cover && (goDate < today || goDate > Planner.addDays(today, 13))) setPick('week'); // the list only shows the next two weeks
    }
    if (goEdit && planner.tasks.some((t) => t.id === goEdit)) setAdd({ editId: goEdit });
  }
  useEffect(() => { if (goKey) router.setParams({ date: undefined, edit: undefined }); }, [goKey]); // asked once: the next search can ask again
  const panel = twoCol && view === 'week'; // details beside the grid instead of a sheet

  const days = useMemo(() => Array.from({ length: view === 'week' ? 7 : 14 }, (_, i) => Planner.addDays(view === 'week' ? first : today, i)), [view, first, today]);
  const byDay = useMemo(() => days.map((d) => ({ d, list: Planner.occurrencesOn(d, planner), items: Planner.dayItems(d, planner) })), [days, planner]);
  const end = Planner.addDays(first, 6);
  const range = `${Planner.parse(first).getDate()} ${MONTHS[Planner.parse(first).getMonth()]} – ${Planner.parse(end).getDate()} ${MONTHS[Planner.parse(end).getMonth()]}`;
  const wk = Planner.weekOf(view === 'week' ? first : today, planner.semester, weekStart);

  const header = cover ? (
    <View style={{ gap: S(1) }}>
      <Txt kind="title">Timetable</Txt>
      <Txt kind="small" muted>{[wk?.week ? `Week ${wk.week}` : '', 'Open your phone to make changes'].filter(Boolean).join(' · ')}</Txt>
    </View>
  ) : (
    <View style={{ gap: S(3) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S(2) }}>
        <View style={{ flex: 1 }}>
          <Txt kind="display">Timetable</Txt>
          <Txt kind="small" muted>{view === 'month' ? [monthName(month), planner.semester.name].filter(Boolean).join(' · ') : [wk?.week ? `Week ${wk.week}` : '', view === 'week' ? range : 'Next two weeks', planner.semester.name].filter(Boolean).join(' · ')}</Txt>
        </View>
        <Button kind="primary" icon="plus" label="Add" small onPress={() => setAdd({ editId: null })} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S(2), flexWrap: 'wrap' }}>
        <Segmented label="View" value={view} onChange={setPick} options={[['list', 'List'], ['week', 'Week'], ['month', 'Month']]} />
        {view === 'week' ? <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <IconButton icon="chevL" label="Previous week" onPress={() => setFirst(Planner.addDays(first, -7))} />
          <Button kind="plain" small label="Today" onPress={() => setFirst(thisWeek)} />
          <IconButton icon="chevR" label="Next week" onPress={() => setFirst(Planner.addDays(first, 7))} />
        </View> : view === 'month' ? <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <IconButton icon="chevL" label="Previous month" onPress={() => setMonth(addMonths(month, -1))} />
          <Button kind="plain" small label="Today" onPress={() => setMonth(thisMonth)} />
          <IconButton icon="chevR" label="Next month" onPress={() => setMonth(addMonths(month, 1))} />
        </View> : null}
        <View style={{ flex: 1 }} />
        <Button kind="plain" small icon="edit" label="Semester" onPress={() => setSemOpen(true)} />
      </View>
      <Away view={view} first={first} thisWeek={thisWeek} range={range} month={month} thisMonth={thisMonth} onBack={() => (view === 'month' ? setMonth(thisMonth) : setFirst(thisWeek))} />
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      {!planner.classes.length ? (
        <Page>{header}<Empty icon="cal" title="Add your classes once" body="Each class repeats every week for the semester, skipping breaks. You can cancel, move or put a single date online, or add a replacement." action={cover ? undefined : <Button kind="primary" icon="plus" label="Add class" onPress={() => router.push('/class')} />} /></Page>
      ) : view === 'month' ? (
        <Page max={1100}>
          {header}
          <MonthGrid month={month} onOpenWeek={(d) => { setFirst(Planner.startOfWeek(d, weekStart)); setPick('week'); }} onPickOcc={setSel} onEditItem={editItem} />
          <MonthItems month={month} onEdit={editItem} />
        </Page>
      ) : view === 'list' ? (
        <Page max={cover ? 420 : 760} gap={S(7)}>
          {header}
          {byDay.filter((x) => x.list.length || x.items.length || x.d === today).slice(0, cover ? 2 : undefined).map(({ d, list, items }) => (
            <View key={d} style={{ gap: S(1) }}>
              <Head title={d === today ? 'Today' : d === Planner.addDays(today, 1) ? 'Tomorrow' : fmtDate(d)} />
              {items.map((t, i) => <ItemLine key={t.id} t={t} first={!i} onPress={cover ? undefined : () => editItem(t)} />)}
              {list.length ? list.map((o, i) => (
                <Line key={o.key} first={!i} onPress={() => setSel(o)}>
                  <Txt kind="small" muted numberOfLines={1} adjustsFontSizeToFit style={{ width: 60, fontVariant: ['tabular-nums'] }}>{fmtTime(o.start)}</Txt>
                  <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: o.cls.color, opacity: o.live ? 1 : 0.4 }} />
                  <View style={{ flex: 1, opacity: o.live ? 1 : 0.55 }}>
                    <Txt kind="headline" numberOfLines={1} style={{ textDecorationLine: o.live ? 'none' : 'line-through' }}>{classLabel(o.cls, mode)}{classSub(o.cls, mode) ? <Txt muted>{`  ${classSub(o.cls, mode)}`}</Txt> : null}</Txt>
                    <Txt kind="small" muted numberOfLines={2}>{[`until ${fmtTime(o.end)}`, KIND[o.kind], o.section, o.mode === 'online' ? 'Online' : o.venue].filter(Boolean).join(' · ')}</Txt>
                    {o.notes?.length ? <Txt kind="small" numberOfLines={2} style={{ color: c.warn, fontWeight: '600' }}>{Planner.notesLine(o.notes)}</Txt> : null}
                  </View>
                  {STATUS[o.status] ? <Chip small label={STATUS[o.status][0]} tone={STATUS[o.status][1]} /> : null}
                  <AttBadge o={o} />
                </Line>
              )) : items.length ? null : <Line first><Txt muted>No classes today.</Txt></Line>}
            </View>
          ))}
        </Page>
      ) : panel ? (
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <View style={{ flex: 1 }}><WeekGrid header={header} byDay={byDay} onPick={setSel} picked={sel?.key} onItem={editItem} /></View>
          {sel ? <SidePanel o={sel} onClose={() => setSel(null)} /> : null}
        </View>
      ) : (
        <WeekGrid header={header} byDay={byDay} onPick={setSel} onItem={editItem} />
      )}
      {panel ? null : <OccurrenceSheet o={sel} onClose={() => setSel(null)} />}
      <SemesterSheet open={semOpen} onClose={() => setSemOpen(false)} semester={planner.semester} />
      <AddSheet open={!!add} date={addDay} editId={add?.editId} onClose={() => setAdd(null)} />
    </View>
  );
}

// "You're looking at 8–14 Dec (next week)": it's easy to miss that you've moved away from this week
function Away({ view, first, thisWeek, range, month, thisMonth, onBack }: { view: string; first: string; thisWeek: string; range: string; month: string; thisMonth: string; onBack: () => void }) {
  const { c } = useTheme();
  if (view === 'list') return null;
  const m = Planner.parse(month); const t = Planner.parse(thisMonth);
  const off = view === 'month' ? (m.getFullYear() - t.getFullYear()) * 12 + m.getMonth() - t.getMonth() : Math.round(Planner.daysBetween(thisWeek, first) / 7);
  if (!off) return null;
  const unit = view === 'month' ? 'month' : 'week'; const n = Math.abs(off);
  const rel = off === 1 ? `next ${unit}` : off === -1 ? `last ${unit}` : off > 0 ? `in ${n} ${unit}s` : `${n} ${unit}s ago`;
  return (
    <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: S(2), paddingVertical: S(1), paddingLeft: S(3), paddingRight: S(1), borderRadius: R.card, borderCurve: 'continuous', backgroundColor: c.infoBg }}>
      <Icon name="cal" size={16} color={c.info} />
      <Txt kind="small" style={{ flex: 1, color: c.info }}>{`You’re looking at ${view === 'month' ? monthName(month) : range} (${rel})`}</Txt>
      <Button kind="plain" small label={`Back to this ${unit}`} onPress={onBack} />
    </View>
  );
}

// an exam or an event in the list
function ItemLine({ t, first, onPress }: { t: Task; first?: boolean; onPress?: () => void }) {
  const { c } = useTheme();
  const tone = t.exam ? c.bad : c.info;
  return (
    <Line first={first} onPress={onPress}>
      <Txt kind="small" muted numberOfLines={1} adjustsFontSizeToFit style={{ width: 60, fontVariant: ['tabular-nums'] }}>{t.at ? fmtTime(t.at) : 'All day'}</Txt>
      <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: tone }} />
      <View style={{ flex: 1 }}>
        <Txt kind="headline" numberOfLines={1}>{t.text}</Txt>
        <Txt kind="small" muted numberOfLines={1}>{[t.exam ? 'Exam' : 'Event', t.end ? `until ${fmtTime(t.end)}` : '', t.venue].filter(Boolean).join(' · ')}</Txt>
      </View>
      <Chip small label={t.exam ? 'Exam' : 'Event'} tone={t.exam ? 'bad' : 'info'} />
    </Line>
  );
}

// under the month: its exams and events, so they're one tap from editing
function MonthItems({ month, onEdit }: { month: string; onEdit: (t: Task) => void }) {
  const planner = useStore((s) => s.planner);
  const next = Planner.ymd(new Date(Planner.parse(month).getFullYear(), Planner.parse(month).getMonth() + 1, 1));
  const list = (planner.tasks as Task[]).filter((t) => (t.exam || t.event) && t.due && t.due >= month && t.due < next).sort((a, b) => (a.due! + (a.at ?? '')).localeCompare(b.due! + (b.at ?? '')));
  if (!list.length) return null;
  return (
    <View style={{ gap: S(1) }}>
      <Head title="Exams and events this month" count={list.length} />
      {list.map((t, i) => (
        <Line key={t.id} first={!i} onPress={() => onEdit(t)}>
          <Txt kind="small" muted style={{ width: 76 }}>{fmtDate(t.due!)}</Txt>
          <Txt kind="headline" numberOfLines={1} style={{ flex: 1 }}>{t.text}</Txt>
          <Chip small label={t.exam ? 'Exam' : 'Event'} tone={t.exam ? 'bad' : 'info'} />
        </Line>
      ))}
    </View>
  );
}

// Classes that overlap share their column: each gets a lane, and every class in a cluster gets the same lane count.
function lanes(list: Occurrence[]) {
  const sorted = [...list].sort((a, b) => Planner.mins(a.start) - Planner.mins(b.start));
  const out: { o: Occurrence; lane: number; of: number }[] = [];
  let cluster: typeof out = []; let ends: number[] = []; let clusterEnd = -1;
  const close = () => { const n = Math.max(1, ends.length); for (const x of cluster) x.of = n; out.push(...cluster); cluster = []; ends = []; };
  for (const o of sorted) {
    const s0 = Planner.mins(o.start); const e0 = Planner.mins(o.end);
    if (s0 >= clusterEnd) close();
    let lane = ends.findIndex((e) => e <= s0); if (lane < 0) { lane = ends.length; ends.push(e0); } else ends[lane] = e0;
    cluster.push({ o, lane, of: 1 }); clusterEnd = Math.max(clusterEnd, e0);
  }
  close();
  return out;
}

// Week grid: hours down the side, one column per day. Prev/next week uses < > arrows so horizontal swipe switches app tabs.
// On phones (e.g. Z Flip 5 360dp), blocks wrap to show Subject Name + Code, with an optional Fit/Wide column toggle.
function WeekGrid({ header, byDay, onPick, picked, onItem }: { header: ReactNode; byDay: { d: string; list: Occurrence[]; items: Task[] }[]; onItem: (t: Task) => void; onPick: (o: Occurrence) => void; picked?: string }) {
  const { c } = useTheme();
  const { size } = useLayout();
  const mode = useStore((s) => s.settings.classLabel);
  const today = useToday();
  const nowMs = useNow();
  const [cardW, setCardW] = useState(0);
  const [wideCols, setWideCols] = useState(false);
  // weekdays always; Saturday and Sunday together, when either has something on
  const weekend = (d: string) => { const g = Planner.parse(d).getDay(); return g === 0 || g === 6; };
  const busyWeekend = byDay.some((x) => weekend(x.d) && x.list.length);
  const shown = byDay.filter((x) => !weekend(x.d) || busyWeekend);
  const phone = size === 'compact';
  const all = shown.flatMap((x) => x.list);
  const from = Math.min(8, ...all.map((o) => Math.floor(Planner.mins(o.start) / 60)));
  const to = Math.max(18, ...all.map((o) => Math.ceil(Planner.mins(o.end) / 60)));
  const HOUR = phone ? 60 : 64; const gutter = phone ? 32 : 44;
  const col = phone && !wideCols ? (cardW ? (cardW - gutter) / shown.length : 0)
    : Math.max(112, cardW ? (cardW - 2 - gutter) / shown.length : 0);
  const tight = col < 90;
  const nowDt = new Date(nowMs);
  const nowMins = nowDt.getHours() * 60 + nowDt.getMinutes();
  const overflow = !cardW || (gutter + col * shown.length + 2 > cardW + 1);
  useEffect(() => {
    setTabSwipeBlocked(!!(wideCols && overflow));
    return () => setTabSwipeBlocked(false);
  }, [wideCols, overflow]);
  return (
    <Page max={1400}>
      {header}
      {phone ? (
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: -S(2) }}>
          <Button kind="plain" small label={wideCols ? 'Fit week' : 'Wide columns'} onPress={() => setWideCols((v) => !v)} />
        </View>
      ) : null}
      <View>
        <View onLayout={(e) => setCardW(e.nativeEvent.layout.width)} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} scrollEnabled={overflow}>
          <View>
            <View style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: c.line }}>
              <View style={{ width: gutter }} />
              {shown.map(({ d, items }) => {
                const dt = Planner.parse(d); const on = d === today;
                return (
                  <View key={d} style={{ width: col, paddingVertical: S(2), paddingHorizontal: tight ? 0 : S(2), alignItems: tight ? 'center' : 'flex-start', borderLeftWidth: 1, borderColor: c.line }}>
                    <Txt kind="small" muted>{tight ? DAYS[dt.getDay()].slice(0, 2) : DAYS[dt.getDay()]}</Txt>
                    <View style={{ alignSelf: tight ? 'center' : 'flex-start', paddingHorizontal: on ? 6 : 0, borderRadius: R.chip, backgroundColor: on ? c.accent : 'transparent' }}>
                      <Txt kind="headline" style={{ color: on ? '#fff' : c.text, fontVariant: ['tabular-nums'] }}>{dt.getDate()}</Txt>
                    </View>
                    {/* the day's exams and events: their names when there's room, coloured bars when not */}
                    {items.map((t) => (
                      <Pressable key={t.id} accessibilityRole="button" accessibilityLabel={`${t.exam ? 'Exam' : 'Event'}: ${t.text}${t.at ? `, ${fmtTime(t.at)}` : ''}`} onPress={() => onItem(t)} hitSlop={4}
                        style={{ alignSelf: 'stretch', marginTop: 3, borderRadius: 4, paddingHorizontal: tight ? 0 : 4, minHeight: tight ? 4 : undefined, backgroundColor: t.exam ? c.badBg : c.infoBg }}>
                        {tight ? <View style={{ height: 4, borderRadius: 2, backgroundColor: t.exam ? c.bad : c.info }} />
                          : <Txt kind="small" numberOfLines={1} style={{ fontSize: 11, fontWeight: '600', color: t.exam ? c.bad : c.info }}>{t.text}</Txt>}
                      </Pressable>
                    ))}
                  </View>
                );
              })}
            </View>
            <View style={{ flexDirection: 'row', height: (to - from) * HOUR }}>
              <View style={{ width: gutter }}>
                {Array.from({ length: to - from }, (_, i) => <Txt key={i} kind="small" faint style={{ position: 'absolute', top: i * HOUR + 2, right: 6, fontSize: 11 }}>{phone ? String(from + i) : fmtTime(`${String(from + i).padStart(2, '0')}:00`)}</Txt>)}
              </View>
              {shown.map(({ d, list }) => (
                <View key={d} style={{ width: col, borderLeftWidth: 1, borderColor: c.line }}>
                  {Array.from({ length: to - from }, (_, i) => <View key={i} style={{ position: 'absolute', top: i * HOUR, left: 0, right: 0, height: 1, backgroundColor: c.line }} />)}
                  {lanes(list).map(({ o, lane, of }) => {
                    const top = ((Planner.mins(o.start) - from * 60) / 60) * HOUR; const h = ((Planner.mins(o.end) - Planner.mins(o.start)) / 60) * HOUR;
                    const w = (col - (tight ? 2 : 6)) / of;
                    const sub = classSub(o.cls, mode);
                    const chip = STATUS[o.status]; const extra = chip && h >= 44 ? 26 : 0; // the status chip sits at the bottom of the block, like desktop
                    const dashed = o.status !== 'normal' && o.status !== 'online';
                    // On compact phones (e.g. Z Flip 5 360dp), show wrapped Subject Name alongside code whenever height allows
                    const tightSub = sub || (mode === 'code' && o.cls.name && o.cls.name !== o.cls.code ? o.cls.name : '');
                    return (
                      <Pressable key={o.key} accessibilityRole="button" accessibilityLabel={`${classLabel(o.cls, mode)} ${fmtTime(o.start)}${chip ? `, ${chip[0]}` : ''}`} onPress={() => onPick(o)}
                        style={({ pressed }) => ({ position: 'absolute', top: top + 2, left: (tight ? 1 : 3) + lane * w, width: w - (of > 1 ? 2 : 0), height: h - 4, borderRadius: tight ? 6 : 8, borderCurve: 'continuous', padding: tight ? 3 : S(2), gap: 1, overflow: 'hidden',
                          backgroundColor: `${o.cls.color}${pressed || picked === o.key ? '33' : '1f'}`, borderLeftWidth: 3, borderLeftColor: o.cls.color, opacity: o.live ? 1 : 0.5,
                          ...(dashed ? { borderWidth: 1, borderLeftWidth: 3, borderStyle: 'dashed' as const, borderColor: o.live ? o.cls.color : c.line } : null),
                          outlineWidth: picked === o.key ? 2 : 0, outlineColor: o.cls.color })}>
                        <Txt kind="small" numberOfLines={tight ? (h >= 56 && !tightSub ? 2 : 1) : 1} adjustsFontSizeToFit={tight && !tightSub} minimumFontScale={0.7} style={{ fontWeight: '700', fontSize: tight ? 10.5 : 13, lineHeight: tight ? 12 : 18, textDecorationLine: o.live ? 'none' : 'line-through' }}>{classLabel(o.cls, mode)}</Txt>
                        {tight ? (
                          <>
                            {tightSub && h >= 44 ? <Txt kind="small" muted numberOfLines={h >= 84 ? 2 : 1} style={{ fontSize: 9.5, lineHeight: 11 }}>{tightSub}</Txt> : null}
                            {chip ? <View style={{ marginTop: 'auto', width: 6, height: 6, borderRadius: 3, backgroundColor: c[chip[1]] }} /> : null}
                          </>
                        ) : <>
                        {sub && h > 60 + extra ? <Txt kind="small" numberOfLines={1} style={{ fontWeight: '500', fontSize: 12 }}>{sub}</Txt> : null}
                        {h > 44 + extra ? <Txt kind="small" muted numberOfLines={1} style={{ fontSize: 12 }}>{[KIND[o.kind], o.section].filter(Boolean).join(' · ')}</Txt> : null}
                        {h > 76 + extra && !o.notes?.length ? <Txt kind="small" muted numberOfLines={1} style={{ fontSize: 12 }}>{o.mode === 'online' ? 'Online' : o.venue}</Txt> : null}
                        {o.notes?.length && h > 76 + extra ? <Txt kind="small" numberOfLines={1} style={{ fontSize: 12, fontWeight: '700', color: c.warn }}>{o.notes.map((n) => Planner.NOTE_TAGS[n.tag ?? 'other']?.[0] ?? 'Note').join(' · ')}</Txt> : null}
                        {chip && h >= 44 ? <View style={{ marginTop: 'auto', maxWidth: '100%' }}><Chip label={chip[0]} tone={chip[1]} small={col < 132} /></View> : null}
                        </>}
                      </Pressable>
                    );
                  })}
                  {d === today && nowMins > from * 60 && nowMins < to * 60 ? <View style={{ position: 'absolute', left: 0, right: 0, top: ((nowMins - from * 60) / 60) * HOUR, height: 2, backgroundColor: c.bad }} /> : null}
                </View>
              ))}
            </View>
          </View>
        </ScrollView>
      </View>
    </Page>
  );
}

function OccurrenceSheet({ o, onClose }: { o: Occurrence | null; onClose: () => void }) {
  const mode = useStore((s) => s.settings.classLabel);
  if (!o) return <Sheet open={false} onClose={onClose} title="">{null}</Sheet>;
  return (
    <Sheet open onClose={onClose} title={classLabel(o.cls, mode)} footer={<View style={{ flex: 1, flexDirection: 'row', gap: S(2) }}>
      <Button kind="primary" icon="cal" label="Class page" onPress={() => { onClose(); router.push({ pathname: '/classes/[id]', params: { id: o.classId } }); }} style={{ flex: 1 }} />
      <Button kind="secondary" icon="edit" label="Edit class" onPress={() => { onClose(); router.push({ pathname: '/class', params: { id: o.classId } }); }} style={{ flex: 1 }} />
    </View>}>
      <OccurrenceBody key={o.key} o={o} onDone={onClose} />
    </Sheet>
  );
}

// Landscape tablets: the same details in a panel beside the week, so the grid stays in view
function SidePanel({ o, onClose }: { o: Occurrence; onClose: () => void }) {
  const { c } = useTheme();
  const mode = useStore((s) => s.settings.classLabel);
  return (
    <View style={{ width: 360, borderLeftWidth: 1, borderColor: c.line, backgroundColor: c.raised }}>
      <ScrollView contentContainerStyle={{ padding: S(5), paddingTop: S(8), gap: S(4) }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: S(2) }}>
          <Txt kind="title" style={{ flex: 1 }} numberOfLines={2}>{classLabel(o.cls, mode)}</Txt>
          <IconButton icon="close" label="Close details" onPress={onClose} />
        </View>
        <OccurrenceBody key={o.key} o={o} onDone={onClose} />
        <Button kind="primary" icon="cal" label="Class page" onPress={() => router.push({ pathname: '/classes/[id]', params: { id: o.classId } })} />
        <Button kind="secondary" icon="edit" label="Edit class" onPress={() => router.push({ pathname: '/class', params: { id: o.classId } })} />
      </ScrollView>
    </View>
  );
}

const isLink = (v: string) => /^https:\/\/\S+$/i.test(v.trim());
const KIND_OPTIONS: [Kind, string][] = [['lecture', 'Lecture'], ['tutorial', 'Tutorial'], ['lab', 'Lab']];
const NO_CHANGE = { sessionId: null, classId: null, toDate: null, start: null, end: null, venue: '', link: '', note: '' };
type Form = { date: string | null; start: string; end: string; venue: string; link: string; note: string; kind?: Kind; section?: string };

// The same choices as the desktop app: cancel, online, move or replace one date, and undo any of them.
function OccurrenceBody({ o, onDone }: { o: Occurrence; onDone: () => void }) {
  const { c } = useTheme();
  const mode = useStore((s) => s.settings.classLabel);
  const [sub, setSub] = useState<null | 'online' | 'move' | 'replace' | 'edit-replace'>(null);
  const [f, setF] = useState<Form>({ date: o.date, start: o.start, end: o.end, venue: '', link: '', note: '' });
  const [err, setErr] = useState('');
  const set = (patch: Partial<Form>) => { setF((x) => ({ ...x, ...patch })); setErr(''); };
  // one change per class session per date; replacements are separate entries
  const setChange = (change: Partial<Change> | null) => {
    let removed: Change[] = []; const added = change ? Schema.newId('x') : null;
    setPlanner((p) => {
      const gone = !change && (o.status === 'replacement' || o.status === 'moved-in'); // its notes go with it
      const rest = p.changes.filter((x) => x.id !== o.change?.id && !(x.sessionId && x.sessionId === o.sessionId && x.date === o.date && x.type !== 'replacement' && x.type !== 'note') && !(gone && x.type === 'note' && x.ref === o.ref));
      removed = p.changes.filter((x) => !rest.includes(x));
      return { changes: change ? [...rest, { id: added!, ...NO_CHANGE, date: o.date, ...change } as Change] : rest };
    });
    // cancelling a class can be undone from the toast (v3 A7): drop the new change, put back what it replaced
    if (change?.type === 'cancelled') {
      undoToast(`Cancelled: ${classLabel(o.cls, mode)}, ${fmtDate(o.date)}`, () => setPlanner((p) => ({
        changes: [...p.changes.filter((x) => x.id !== added), ...removed.filter((r) => !p.changes.some((x) => x.id === r.id))],
      })), 'ban');
    }
    onDone();
  };
  const open = (kind: 'online' | 'move' | 'replace' | 'edit-replace') => {
    setSub(kind); setErr('');
    setF(kind === 'move' ? { date: Planner.addDays(o.date, 7), start: o.start, end: o.end, venue: '', link: '', note: '' }
      : kind === 'edit-replace' ? { date: o.date, start: o.start, end: o.end, venue: o.venue || '', link: o.link || '', note: o.note || '', kind: o.kind, section: o.section || '' }
        : kind === 'replace' ? { date: Planner.addDays(o.date, 1), start: o.start, end: o.end, venue: o.venue, link: '', note: '', kind: o.kind, section: o.section || '' }
          : { date: o.date, start: o.start, end: o.end, venue: '', link: o.link || '', note: '' });
  };
  const submit = () => {
    if (sub === 'online') {
      if (f.link && !isLink(f.link)) { setErr('Use a full https:// meeting link.'); return; }
      setChange({ type: 'online', sessionId: o.sessionId, link: f.link.trim() }); return;
    }
    const e = !f.date ? 'Pick a date.' : !f.start || !f.end || f.end <= f.start ? 'The end time has to be after the start.' : f.link && !isLink(f.link) ? 'Use a full https:// meeting link.' : '';
    if (e) { setErr(e); return; }
    const when = { start: f.start, end: f.end, venue: f.venue.trim(), link: f.link.trim() };
    if (sub === 'move') setChange({ type: 'moved', sessionId: o.sessionId, toDate: f.date, ...when });
    else if (sub === 'edit-replace' && o.change) {
      setPlanner((p) => ({ changes: p.changes.map((x) => (x.id === o.change!.id ? { ...x, date: f.date!, ...when, note: f.note.trim(), kind: f.kind ?? 'lecture', section: f.section ?? '' } : x)) }));
      onDone();
    } else {
      setPlanner((p) => ({ changes: [...p.changes, { id: Schema.newId('x'), ...NO_CHANGE, type: 'replacement', classId: o.classId, date: f.date!, ...when, note: f.note.trim(), kind: f.kind ?? 'lecture', section: f.section ?? '' } as Change] }));
      onDone();
    }
  };
  // copy a regular session's time, venue and link, on that weekday (from the date already in the form)
  const copySession = (x: Occurrence['cls']['sessions'][number]) => {
    const d = f.date || o.date;
    set({ start: x.start, end: x.end, venue: x.venue || '', link: x.link || '', kind: x.kind, section: x.section || '', date: Planner.addDays(d, (x.day - Planner.weekday(d) + 7) % 7) });
  };
  const planner = useStore((s) => s.planner);
  const places = useMemo(() => Planner.venues(planner).slice(0, 8), [planner]);
  const clash = useMemo(() => {
    if (!sub || sub === 'online' || !f.date || !f.start || !f.end) return '';
    const hit = Planner.clashes(planner, f.date, f.start, f.end, sub === 'move' ? o.key : null).filter((x) => !(sub === 'replace' && x.key === o.key && f.date === o.date));
    return hit.length ? `Clashes with ${hit.map((x) => `${classLabel(x.cls, mode)} ${fmtTime(x.start)}–${fmtTime(x.end)}`).join(', ')}` : '';
  }, [sub, f.date, f.start, f.end, planner, o.key, o.date, mode]);
  const note = o.status === 'cancelled' ? 'This class is cancelled on this date.'
    : o.status === 'moved' ? `Moved to ${o.toDate ? fmtDate(o.toDate) : 'another day'}${o.change?.start ? `, ${fmtTime(o.change.start)}` : ''}.`
      : o.status === 'moved-in' ? `Moved here from ${o.fromDate ? fmtDate(o.fromDate) : 'another day'}.`
        : o.status === 'replacement' ? `Replacement class${o.note ? `: ${o.note}` : '.'}` : o.status === 'online' ? 'Online for this date only.' : '';
  const changeable = !!o.sessionId && (o.status === 'normal' || o.status === 'online');
  return (
    <>
      <View style={{ flexDirection: 'row', gap: S(3), alignItems: 'center' }}>
        <ClassIcon cls={o.cls} size={44} />
        <View style={{ flex: 1 }}>
          {o.cls.name && o.cls.name !== classLabel(o.cls, mode) ? <Txt kind="headline">{o.cls.name}</Txt> : null}
          <Txt muted>{[KIND[o.kind], o.section].filter(Boolean).join(' · ')}</Txt>
        </View>
        {STATUS[o.status] ? <Chip label={STATUS[o.status][0]} tone={STATUS[o.status][1]} /> : null}
      </View>
      <Card>
        <Row><Icon name="cal" color={c.muted} size={18} /><Txt>{fmtDate(o.date)}</Txt></Row><Divider inset={48} />
        <Row><Icon name="clock" color={c.muted} size={18} /><Txt style={{ fontVariant: ['tabular-nums'] }}>{`${fmtTime(o.start)} – ${fmtTime(o.end)}`}</Txt></Row><Divider inset={48} />
        <Row><Icon name={o.mode === 'online' ? 'video' : 'pin'} color={c.muted} size={18} /><Txt selectable style={{ flex: 1 }}>{o.mode === 'online' ? 'Online' : o.venue || 'Venue not set'}</Txt></Row>
      </Card>
      {note ? <Txt muted>{note}</Txt> : null}
      {!sub ? <AttOcc o={o} /> : null}
      {o.link && o.live ? <Button kind="primary" icon="video" label="Join meeting" onPress={() => { openJoin(o.link!).catch(() => {}); }} /> : null}
      {sub ? (
        <View style={{ gap: S(3) }}>
          <Txt kind="headline">{sub === 'online' ? 'Online this time' : sub === 'move' ? 'Postpone or move' : sub === 'edit-replace' ? 'Edit replacement class' : 'Add a replacement class'}</Txt>
          {sub !== 'online' ? <>
            {o.cls.sessions.length ? (
              <View style={{ gap: S(1) }}>
                <Txt kind="small" muted>Same time as</Txt>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: S(2) }}>
                  {o.cls.sessions.map((x) => <Pick key={x.id} label={`${DAYS[x.day]} ${fmtTime(x.start)}–${fmtTime(x.end)} · ${KIND[x.kind]}`} on={f.start === x.start && f.end === x.end && !!f.date && Planner.weekday(f.date) === x.day} onPress={() => copySession(x)} />)}
                </ScrollView>
              </View>
            ) : null}
            <DateField label={sub === 'move' ? 'New date' : 'Date'} value={f.date} onChange={(date) => set({ date })} />
            <View style={{ flexDirection: 'row', gap: S(3) }}>
              <View style={{ flex: 1 }}><TimeField label="Starts" value={f.start} onChange={(start) => set({ start })} /></View>
              <View style={{ flex: 1 }}><TimeField label="Ends" value={f.end} onChange={(end) => set({ end })} /></View>
            </View>
            {clash ? <View style={{ flexDirection: 'row', gap: S(2), alignItems: 'center' }}><Icon name="info" size={16} color={c.warn} /><Txt kind="small" style={{ color: c.warn, flex: 1 }}>{clash}</Txt></View> : null}
            <Field label="Venue" value={f.venue} onChangeText={(venue) => set({ venue })} placeholder="Same as usual" maxLength={80} />
            {places.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: S(2) }}>
                {places.map((v) => <Pick key={v} icon="pin" label={v} on={f.venue === v} onPress={() => set({ venue: v })} />)}
              </ScrollView>
            ) : null}
          </> : null}
          <Field label={sub === 'online' ? 'Meeting link (optional)' : 'Meeting link (if online)'} value={f.link} onChangeText={(link) => set({ link })} placeholder="https://…" keyboardType="url" autoCapitalize="none" autoCorrect={false} />
          {sub === 'replace' || sub === 'edit-replace' ? <Segmented label="Kind" value={f.kind ?? 'lecture'} onChange={(k) => set({ kind: k })} options={KIND_OPTIONS} /> : null}
          {sub === 'replace' || sub === 'edit-replace' ? <Field label="Note" value={f.note} onChangeText={(n) => set({ note: n })} placeholder="e.g. replaces the cancelled lecture on Tuesday" maxLength={200} /> : null}
          {err ? <Txt kind="small" style={{ color: c.bad }}>{err}</Txt> : null}
          <View style={{ flexDirection: 'row', gap: S(2), flexWrap: 'wrap' }}>
            <Button kind="primary" small label={sub === 'online' ? 'Make it online' : sub === 'move' ? 'Move class' : sub === 'edit-replace' ? 'Save replacement' : 'Add replacement'} onPress={submit} />
            <Button kind="plain" small label="Cancel" onPress={() => { setSub(null); setErr(''); }} />
          </View>
        </View>
      ) : (
        <View style={{ gap: S(2) }}>
          {o.status === 'replacement' && o.change ? (
            <View style={{ gap: S(1), marginBottom: S(2) }}>
              <Txt kind="small" muted>Kind</Txt>
              <Segmented label="Kind" value={o.kind} options={KIND_OPTIONS} onChange={(k) => setPlanner((p) => ({ changes: p.changes.map((x) => (x.id === o.change!.id ? { ...x, kind: k } : x)) }))} />
            </View>
          ) : null}
          <ClassNotes o={o} />
          <ClassTasks cls={o.cls} />
          {changeable ? <Txt kind="small" muted>Just this date</Txt> : null}
          <View style={{ flexDirection: 'row', gap: S(2), flexWrap: 'wrap' }}>
            {o.change && o.status !== 'replacement' && o.status !== 'moved-in' ? <Button small icon="reload" label="Undo this change" onPress={() => setChange(null)} /> : null}
            {o.status === 'replacement' && o.change ? <Button small icon="edit" label="Edit replacement…" onPress={() => open('edit-replace')} /> : null}
            {o.status === 'replacement' ? <Button small kind="danger" icon="trash" label="Remove replacement" onPress={() => setChange(null)} /> : null}
            {o.status === 'moved-in' ? <Button small icon="reload" label="Undo move" onPress={() => setChange(null)} /> : null}
            {changeable ? <>
              {o.status === 'normal' ? <Button small icon="ban" label="Cancelled" onPress={() => setChange({ type: 'cancelled', sessionId: o.sessionId })} /> : null}
              {o.status === 'normal' ? <Button small icon="video" label="Online" onPress={() => open('online')} /> : null}
              <Button small icon="cal" label="Postpone / move…" onPress={() => open('move')} />
            </> : null}
            <Button small icon="plus" label="Add replacement…" onPress={() => open('replace')} />
          </View>
        </View>
      )}
    </>
  );
}

function SemesterSheet({ open, onClose, semester }: { open: boolean; onClose: () => void; semester: Semester }) {
  const [d, setD] = useState(semester);
  const [seen, setSeen] = useState(open);
  if (open !== seen) { setSeen(open); if (open) setD(semester); }
  const { c } = useTheme();
  const problem = d.start && d.end && d.end < d.start ? 'The semester ends before it starts.'
    : d.breaks.some((b) => b.end < b.start) ? 'A break ends before it starts.'
    : d.start && d.end && d.breaks.some((b) => b.start > d.end! || b.end < d.start!) ? 'A break falls outside the semester.' : '';
  return (
    <Sheet open={open} onClose={onClose} title="Semester" footer={<><Button kind="plain" label="Cancel" onPress={onClose} /><Button kind="primary" label="Save" disabled={!!problem} onPress={() => { setPlanner({ semester: d }); onClose(); }} /></>}>
      <Txt muted>Classes repeat every week between these dates and skip breaks. Week numbers come from the start date.</Txt>
      {problem ? <Txt kind="small" style={{ color: c.bad }}>{problem}</Txt> : null}
      <Field label="Name" value={d.name} onChangeText={(name) => setD({ ...d, name })} placeholder="e.g. Trimester 2530" maxLength={60} />
      <View style={{ flexDirection: 'row', gap: S(3), flexWrap: 'wrap' }}>
        <DateField label="Starts" value={d.start} onChange={(start) => setD({ ...d, start })} clearable />
        <DateField label="Ends" value={d.end} onChange={(end) => setD({ ...d, end })} clearable />
      </View>
      <Txt kind="headline">Breaks</Txt>
      {d.breaks.map((b, i) => (
        <View key={i} style={{ gap: S(2), flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <Field label="Name" value={b.label} onChangeText={(label) => setD({ ...d, breaks: d.breaks.map((x, j) => (j === i ? { ...x, label } : x)) })} maxLength={40} />
          <DateField label="From" value={b.start} onChange={(start) => setD({ ...d, breaks: d.breaks.map((x, j) => (j === i ? { ...x, start: start || x.start } : x)) })} />
          <DateField label="To" value={b.end} onChange={(end) => setD({ ...d, breaks: d.breaks.map((x, j) => (j === i ? { ...x, end: end || x.end } : x)) })} />
          <IconButton icon="trash" label="Remove break" onPress={() => setD({ ...d, breaks: d.breaks.filter((_, j) => j !== i) })} />
        </View>
      ))}
      <Button small icon="plus" label="Add a break" onPress={() => { const t = Planner.today(); setD({ ...d, breaks: [...d.breaks, { label: 'Mid-semester break', start: t, end: Planner.addDays(t, 6) }] }); }} />
    </Sheet>
  );
}
