// "Add" on the Timetable: one button for everything that goes in it, in plain words (v4, same choices as desktop's
// timetable.js). A class opens the class editor; a quiz or test goes on one of that day's classes (a 'note' change);
// a replacement class is a 'replacement' change; an exam or an event is a task with its own fields (exam / event),
// so they show on the day instead of in the to-do list. Tapping an exam or event in the timetable edits it here.
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Button, Field, Pick, Segmented, Sheet, Txt } from './kit';
import { DateField, TimeField } from './DateField';
import { Icon } from './Icon';
import { R, S, useTheme } from './theme';
import { toast, undoToast } from './Toast';
import { Planner, Schema } from '../lib/shared';
import { setPlanner, useStore } from '../lib/store';
import { KIND, classLabel, fmtDate, fmtTime } from '../lib/format';
import { haptic } from '../lib/haptics';
import type { Change, Kind, Planner as PlannerData, Task } from '../lib/types';

export type AddWhat = 'class' | 'quiz' | 'replacement' | 'exam' | 'event';
const CHOICES: [AddWhat, string, string, string][] = [
  ['class', 'A class', 'Every week, like a lecture or a tutorial', 'cal'],
  ['quiz', 'A quiz or test', 'In one of your classes, on a day', 'exam'],
  ['replacement', 'A replacement class', 'An extra class on a day', 'reload'],
  ['exam', 'An exam', 'With a countdown on Today', 'exam'],
  ['event', 'Something else on a day', 'A talk, a club meeting, a deadline…', 'plus'],
];
const TAGS = Object.entries(Planner.NOTE_TAGS).filter(([k]) => k !== 'other') as [string, [string, string]][];
const KIND_OPTIONS = Object.entries(KIND) as [Kind, string][];
const NO_CHANGE = { sessionId: null, classId: null, toDate: null, start: null, end: null, venue: '', link: '', note: '' };

type Form = { date: string; title: string; at: string; end: string; venue: string; link: string; note: string; tag: string; classId: string; occ: string; kind: Kind };

export function AddSheet({ open, date, editId, onClose }: { open: boolean; date: string; editId?: string | null; onClose: () => void }) {
  const { c } = useTheme();
  const planner = useStore((s) => s.planner);
  const mode = useStore((s) => s.settings.classLabel);
  const editing = editId ? planner.tasks.find((t) => t.id === editId) ?? null : null;
  const [what, setWhat] = useState<AddWhat | null>(null);
  const [f, setF] = useState<Form | null>(null);
  const [err, setErr] = useState('');
  // reset form only when opening (not when closing, avoiding mid-close animation flicker)
  const [wasOpen, setWasOpen] = useState(false);
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  const key = open ? `${editId ?? ''}|${date}` : null;
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setOpenedFor(key); setErr('');
      if (editing) {
        setWhat(editing.exam ? 'exam' : 'event');
        setF({ ...blank(date), date: editing.due ?? date, title: editing.text, at: editing.at ?? '', end: editing.end ?? '', venue: editing.venue ?? '', classId: editing.classId ?? '' });
      } else { setWhat(null); setF(null); }
    }
  } else if (open && key !== openedFor) {
    setOpenedFor(key); setErr('');
    if (editing) {
      setWhat(editing.exam ? 'exam' : 'event');
      setF({ ...blank(date), date: editing.due ?? date, title: editing.text, at: editing.at ?? '', end: editing.end ?? '', venue: editing.venue ?? '', classId: editing.classId ?? '' });
    } else { setWhat(null); setF(null); }
  }
  const choose = (w: AddWhat) => {
    haptic('tap');
    if (w === 'class') { onClose(); router.push('/class'); return; }
    const occ = live(planner, date)[0]?.key ?? '__standalone__';
    setWhat(w); setErr('');
    setF({ ...blank(date), tag: w === 'quiz' ? 'quiz' : '', occ, classId: w === 'replacement' ? planner.classes[0]?.id ?? '' : '', at: w === 'replacement' ? '09:00' : '', end: w === 'replacement' ? '11:00' : '' });
  };
  const set = (p: Partial<Form>) => setF((x) => (x ? { ...x, ...p } : x));

  const save = () => {
    if (!f || !what) return;
    const fail = (m: string) => { setErr(m); haptic('light'); };
    if (what === 'quiz') {
      const o = f.occ !== '__standalone__' ? live(planner, f.date).find((x) => x.key === f.occ) : null;
      if (o) {
        setPlanner((p) => ({ changes: [...p.changes, { id: Schema.newId('x'), ...NO_CHANGE, type: 'note', classId: o.classId, ref: o.ref, date: o.date, tag: f.tag, note: f.note.trim() } as Change] }));
        toast({ icon: 'check', text: `${Planner.NOTE_TAGS[f.tag as keyof typeof Planner.NOTE_TAGS]?.[0] ?? 'Note'} added to ${classLabel(o.cls, mode)}` });
      } else {
        if (f.at && f.end && f.end <= f.at) return fail('The end time has to be after the start.');
        const tagLabel = Planner.NOTE_TAGS[f.tag as keyof typeof Planner.NOTE_TAGS]?.[0] ?? 'Quiz';
        const detail = f.note.trim();
        const text = detail ? `${tagLabel}: ${detail}` : tagLabel;
        setPlanner((p) => ({ tasks: [{ id: Schema.newId('t'), done: false, created: Date.now(), doneAt: null, text, due: f.date, classId: f.classId || null, event: true, at: f.at || null, end: f.at && f.end ? f.end : null, venue: f.venue.trim() } as Task, ...p.tasks] }));
        toast({ icon: 'check', text: `${text} added for ${fmtDate(f.date)}` });
      }
    } else if (what === 'replacement') {
      if (!f.classId) return fail('Pick the class.');
      if (!f.at || !f.end || f.end <= f.at) return fail('The end time has to be after the start.');
      if (f.link && !/^https:\/\//.test(f.link.trim())) return fail('Use a full https:// meeting link.');
      setPlanner((p) => ({ changes: [...p.changes, { id: Schema.newId('x'), ...NO_CHANGE, type: 'replacement', classId: f.classId, date: f.date, start: f.at, end: f.end, venue: f.venue.trim(), link: f.link.trim(), kind: f.kind, section: '' } as Change] }));
      toast({ icon: 'check', text: `Replacement class added for ${fmtDate(f.date)}` });
    } else {
      if (!f.title.trim()) return fail(what === 'exam' ? 'Name the exam, e.g. Calculus final.' : 'Say what it is.');
      if (f.at && f.end && f.end <= f.at) return fail('The end time has to be after the start.');
      const extra = what === 'exam' ? { exam: true, at: f.at || null, end: f.at && f.end ? f.end : null, venue: f.venue.trim() } : { event: true, at: f.at || null, end: f.at && f.end ? f.end : null, venue: f.venue.trim() };
      const base = { text: f.title.trim(), due: f.date, classId: f.classId || null, ...extra };
      if (editing) setPlanner((p) => ({ tasks: p.tasks.map((t) => (t.id === editing.id ? { ...strip(t), ...base } : t)) }));
      else setPlanner((p) => ({ tasks: [{ id: Schema.newId('t'), done: false, created: Date.now(), doneAt: null, ...base } as Task, ...p.tasks] }));
    }
    haptic('success'); onClose();
  };
  const remove = () => {
    if (!editing) return;
    let at = -1;
    setPlanner((p) => { at = p.tasks.findIndex((x) => x.id === editing.id); return { tasks: p.tasks.filter((x) => x.id !== editing.id) }; });
    onClose();
    undoToast(`Deleted: ${editing.text}`, () => setPlanner((p) => { if (p.tasks.some((x) => x.id === editing.id)) return {}; const tasks = [...p.tasks]; tasks.splice(Math.max(0, Math.min(at, tasks.length)), 0, editing); return { tasks }; }), 'trash');
  };

  const title = !what ? 'Add to your timetable' : what === 'quiz' ? 'Add a quiz or test' : what === 'replacement' ? 'Add a replacement class'
    : what === 'exam' ? (editing ? 'Exam' : 'Add an exam') : editing ? 'Event' : 'Add something on a day';
  return (
    <Sheet open={open} onClose={onClose} title={title} footer={what && f ? (
      <View style={{ flex: 1, flexDirection: 'row', gap: S(2) }}>
        {editing ? <Button kind="danger" icon="trash" label="Delete" onPress={remove} /> : <Button kind="secondary" label="Back" onPress={() => { setWhat(null); setErr(''); }} />}
        <Button kind="primary" label={editing ? 'Save' : 'Add'} onPress={save} style={{ flex: 1 }} />
      </View>
    ) : undefined}>
      {!what || !f ? <Choices onPick={choose} /> : <AddForm what={what} f={f} set={set} />}
      {err ? <Txt kind="small" style={{ color: c.bad }}>{err}</Txt> : null}
    </Sheet>
  );
}

const blank = (date: string): Form => ({ date, title: '', at: '', end: '', venue: '', link: '', note: '', tag: '', classId: '', occ: '', kind: 'lecture' });
const live = (p: PlannerData, d: string) => Planner.occurrencesOn(d, p).filter((o) => o.live);
// a task without its exam / event fields, so switching kinds doesn't leave the old ones behind
function strip(t: Task): Task { const { exam: _e, event: _v, at: _a, end: _n, venue: _p, ...rest } = t; return rest as Task; }

function Choices({ onPick }: { onPick: (w: AddWhat) => void }) {
  const { c } = useTheme();
  return (
    <View style={{ gap: S(1) }}>
      {CHOICES.map(([k, label, hint, icon]) => (
        <Pressable key={k} accessibilityRole="button" accessibilityLabel={`${label}. ${hint}`} onPress={() => onPick(k)}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: S(3), minHeight: 60, paddingHorizontal: S(3), borderRadius: R.card, borderCurve: 'continuous', backgroundColor: pressed ? c.hover : 'transparent' })}>
          <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: c.sunken }}><Icon name={icon} size={20} color={c.accentText} /></View>
          <View style={{ flex: 1 }}>
            <Txt kind="headline">{label}</Txt>
            <Txt kind="small" muted>{hint}</Txt>
          </View>
          <Icon name="chevR" size={18} color={c.faint} />
        </Pressable>
      ))}
    </View>
  );
}

function AddForm({ what, f, set }: { what: AddWhat; f: Form; set: (p: Partial<Form>) => void }) {
  const planner = useStore((s) => s.planner);
  const mode = useStore((s) => s.settings.classLabel);
  const occ = useMemo(() => live(planner, f.date), [planner, f.date]);
  const places = useMemo(() => Planner.venues(planner).slice(0, 8), [planner]);
  const setDay = (d: string | null) => { if (!d) return; set(what === 'quiz' ? { date: d, occ: live(planner, d)[0]?.key ?? '' } : { date: d }); };
  const classPicks = (optional: boolean) => (
    <View style={{ gap: S(1) }}>
      <Txt kind="small" muted>{optional ? 'Class (optional)' : 'Class'}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S(2) }}>
        {planner.classes.map((k) => <Pick key={k.id} dot={k.color} label={classLabel(k, mode)} on={f.classId === k.id} onPress={() => set({ classId: optional && f.classId === k.id ? '' : k.id })} />)}
      </View>
    </View>
  );
  const placeField = (
    <>
      <Field label={what === 'replacement' ? 'Place' : 'Place (optional)'} value={f.venue} onChangeText={(venue) => set({ venue })} placeholder={what === 'replacement' ? 'Same as usual' : undefined} maxLength={80} />
      {places.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S(2) }}>
          {places.slice(0, 4).map((v) => <Pick key={v} icon="pin" label={v} on={f.venue === v} onPress={() => set({ venue: v })} />)}
        </View>
      ) : null}
    </>
  );
  if (what === 'quiz') {
    const standalone = !occ.length || f.occ === '__standalone__';
    return (
      <View style={{ gap: S(4) }}>
        <DateField label="Day" value={f.date} onChange={(d) => { if (!d) return; const nextOcc = live(planner, d)[0]?.key ?? '__standalone__'; set({ date: d, occ: nextOcc }); }} />
        <View style={{ gap: S(1) }}>
          <Txt kind="small" muted>What</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S(2) }}>
            {TAGS.map(([k, [l]]) => <Pick key={k} label={l} on={f.tag === k} onPress={() => set({ tag: k })} />)}
          </View>
        </View>
        <View style={{ gap: S(1) }}>
          <Txt kind="small" muted>Attach to</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S(2) }}>
            {occ.map((o) => <Pick key={o.key} dot={o.cls.color} label={`${classLabel(o.cls, mode)} · ${fmtTime(o.start)}`} on={f.occ === o.key} onPress={() => set({ occ: o.key })} />)}
            <Pick icon="cal" label="Any day / custom time" on={standalone} onPress={() => set({ occ: '__standalone__' })} />
          </View>
        </View>
        {standalone ? (
          <>
            {planner.classes.length ? classPicks(true) : null}
            <View style={{ flexDirection: 'row', gap: S(3), alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}>{f.at ? <TimeField label="Starts" value={f.at} onChange={(at) => set({ at })} /> : <Button kind="secondary" icon="clock" label="Add a time" onPress={() => set({ at: '14:00', end: '15:00' })} />}</View>
              {f.at ? <View style={{ flex: 1 }}><TimeField label="Ends" value={f.end || f.at} onChange={(end) => set({ end })} /></View> : null}
            </View>
            {f.at ? <Button kind="plain" small label="No set time" onPress={() => set({ at: '', end: '' })} /> : null}
            {placeField}
          </>
        ) : null}
        <Field label={standalone ? 'Title / details' : 'Details (optional)'} value={f.note} onChangeText={(note) => set({ note })} placeholder={f.tag === 'bring' ? 'e.g. calculator, printed notes' : 'e.g. Midterm Quiz 1 (chapters 1-3)'} maxLength={200} />
      </View>
    );
  }
  if (what === 'replacement') {
    return (
      <View style={{ gap: S(4) }}>
        {classPicks(false)}
        <DateField label="Day" value={f.date} onChange={setDay} />
        <View style={{ flexDirection: 'row', gap: S(3) }}>
          <View style={{ flex: 1 }}><TimeField label="Starts" value={f.at || '09:00'} onChange={(at) => set({ at })} /></View>
          <View style={{ flex: 1 }}><TimeField label="Ends" value={f.end || '11:00'} onChange={(end) => set({ end })} /></View>
        </View>
        <Segmented label="Kind" value={f.kind} onChange={(kind) => set({ kind })} options={KIND_OPTIONS} />
        {placeField}
        <Field label="Meeting link (if online)" value={f.link} onChangeText={(link) => set({ link })} placeholder="https://…" keyboardType="url" autoCapitalize="none" autoCorrect={false} />
      </View>
    );
  }
  return (
    <View style={{ gap: S(4) }}>
      <Field label={what === 'exam' ? 'Which exam' : 'What'} value={f.title} onChangeText={(title) => set({ title })} placeholder={what === 'exam' ? 'e.g. Calculus final' : 'e.g. Career fair'} maxLength={300} />
      <DateField label="Day" value={f.date} onChange={setDay} />
      <View style={{ flexDirection: 'row', gap: S(3), alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>{f.at ? <TimeField label="Starts" value={f.at} onChange={(at) => set({ at })} /> : <Button kind="secondary" icon="clock" label="Add a time" onPress={() => set({ at: '09:00', end: '10:00' })} />}</View>
        {f.at ? <View style={{ flex: 1 }}><TimeField label="Ends" value={f.end || f.at} onChange={(end) => set({ end })} /></View> : null}
      </View>
      {f.at ? <Button kind="plain" small label="No set time" onPress={() => set({ at: '', end: '' })} /> : null}
      {placeField}
      {planner.classes.length ? classPicks(true) : null}
    </View>
  );
}
