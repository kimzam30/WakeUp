// Month view of the Timetable (v4): the whole month at a glance. Each day shows its classes as coloured dots and its
// quizzes, tests, exams and events (as words on tablets, as coloured bars on phones). Tap a day to open its week.
import { Pressable, View } from 'react-native';
import { Txt, useLayout } from './kit';
import { R, S, useTheme } from './theme';
import { Planner } from '../lib/shared';
import { useStore } from '../lib/store';
import { DAYS, classLabel, fmtDate } from '../lib/format';
import { useToday } from '../lib/hooks';

type Mark = { label: string; tone: 'bad' | 'warn' | 'info' | 'good' };

export function MonthGrid({ month, onPickDay }: { month: string; onPickDay: (d: string) => void }) {
  const { c } = useTheme();
  const { size } = useLayout();
  const planner = useStore((s) => s.planner);
  const weekStart = useStore((s) => s.settings.weekStart);
  const mode = useStore((s) => s.settings.classLabel);
  const today = useToday();
  const words = size !== 'compact'; // room for words in a cell
  const m = Planner.parse(month);
  const next = Planner.ymd(new Date(m.getFullYear(), m.getMonth() + 1, 1));
  const start = Planner.startOfWeek(month, weekStart);
  const weeks = Math.ceil(Planner.daysBetween(start, next) / 7);
  const names = Array.from({ length: 7 }, (_, i) => DAYS[(weekStart + i) % 7]);
  const cellH = words ? 104 : 64;
  return (
    <View style={{ borderTopWidth: 1, borderLeftWidth: 1, borderColor: c.line, borderRadius: R.card, borderCurve: 'continuous', overflow: 'hidden' }}>
      <View style={{ flexDirection: 'row', backgroundColor: c.sunken }}>
        {names.map((n) => <Txt key={n} kind="small" muted style={{ flex: 1, paddingVertical: S(1), textAlign: 'center', borderRightWidth: 1, borderColor: c.line }}>{words ? n : n.slice(0, 2)}</Txt>)}
      </View>
      {Array.from({ length: weeks }, (_, w) => (
        <View key={w} style={{ flexDirection: 'row' }}>
          {Array.from({ length: 7 }, (_, i) => {
            const d = Planner.addDays(start, w * 7 + i); const inMonth = d >= month && d < next;
            const occ = Planner.occurrencesOn(d, planner).filter((o) => o.live);
            const marks: Mark[] = [
              ...Planner.dayItems(d, planner).map((t): Mark => ({ label: t.text, tone: t.exam ? 'bad' : 'info' })),
              ...occ.flatMap((o) => (o.notes ?? []).filter((n) => n.tag !== 'other' && n.tag !== 'bring').map((n): Mark => ({ label: `${Planner.NOTE_TAGS[n.tag as keyof typeof Planner.NOTE_TAGS]?.[0] ?? 'Note'} · ${classLabel(o.cls, mode)}`, tone: n.tag === 'test' ? 'bad' : 'warn' }))),
              ...occ.filter((o) => o.status === 'replacement' || o.status === 'moved-in').map((o): Mark => ({ label: `Replacement · ${classLabel(o.cls, mode)}`, tone: 'good' })),
            ];
            const on = d === today;
            return (
              <Pressable key={d} accessibilityRole="button" accessibilityLabel={`${fmtDate(d)}: ${occ.length} class${occ.length === 1 ? '' : 'es'}${marks.length ? `, ${marks.map((x) => x.label).join(', ')}` : ''}`}
                onPress={() => onPickDay(d)}
                style={({ pressed }) => ({ flex: 1, height: cellH, padding: 3, gap: 2, borderRightWidth: 1, borderBottomWidth: 1, borderColor: c.line, overflow: 'hidden',
                  backgroundColor: pressed ? c.hover : inMonth ? c.bg : c.sunken })}>
                <View style={{ alignSelf: 'flex-start', minWidth: 22, height: 22, paddingHorizontal: 4, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : 'transparent' }}>
                  <Txt kind="small" style={{ fontWeight: '600', fontVariant: ['tabular-nums'], color: on ? '#fff' : inMonth ? c.text : c.faint }}>{String(Planner.parse(d).getDate())}</Txt>
                </View>
                {occ.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2, paddingHorizontal: 2 }}>{occ.slice(0, 5).map((o) => <View key={o.key} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: o.cls.color }} />)}</View> : null}
                {words ? marks.slice(0, 2).map((x, k) => (
                  <Txt key={k} kind="small" numberOfLines={1} style={{ fontSize: 11, fontWeight: '600', paddingHorizontal: 3, borderRadius: 4, overflow: 'hidden', color: c[x.tone], backgroundColor: c[`${x.tone}Bg` as 'badBg'] }}>{x.label}</Txt>
                )) : marks.slice(0, 3).map((x, k) => <View key={k} style={{ height: 4, borderRadius: 2, marginHorizontal: 2, backgroundColor: c[x.tone] }} />)}
                {words && marks.length > 2 ? <Txt kind="small" faint style={{ fontSize: 10, paddingHorizontal: 3 }}>{`+${marks.length - 2} more`}</Txt> : null}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
