// Month view of the Timetable (v3.0.0 Phase 5):
// - Draggable vertical handle (and Expand/Compact toggle) expands cells to reveal colored Subject Code + Name chips inline.
// - Tapping any day selects it and shows a Day Agenda card below with full subject name, code, time, venue, and 1-tap details.
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS, useSharedValue } from 'react-native-reanimated';
import { Button, Chip, Head, Line, Txt, useLayout } from './kit';
import { R, S, useTheme } from './theme';
import { Planner } from '../lib/shared';
import { useStore } from '../lib/store';
import { DAYS, KIND, classLabel, classSub, fmtDate, fmtTime } from '../lib/format';
import { useToday } from '../lib/hooks';
import { haptic } from '../lib/haptics';
import type { Occurrence, Task } from '../lib/types';

type Mark = { label: string; tone: 'bad' | 'warn' | 'info' | 'good' };

export function MonthGrid({
  month, onOpenWeek, onPickOcc, onEditItem,
}: {
  month: string;
  onOpenWeek: (d: string) => void;
  onPickOcc: (o: Occurrence) => void;
  onEditItem: (t: Task) => void;
}) {
  const { c } = useTheme();
  const { size, width, height } = useLayout();
  const planner = useStore((s) => s.planner);
  const weekStart = useStore((s) => s.settings.weekStart);
  const mode = useStore((s) => s.settings.classLabel);
  const today = useToday();
  const words = size !== 'compact' && size !== 'cover'; // tablets, foldables, DeX
  const m = Planner.parse(month);
  const next = Planner.ymd(new Date(m.getFullYear(), m.getMonth() + 1, 1));
  const start = Planner.startOfWeek(month, weekStart);
  const weeks = Math.ceil(Planner.daysBetween(start, next) / 7);
  const names = Array.from({ length: 7 }, (_, i) => DAYS[(weekStart + i) % 7]);

  // Fluid height bounds that adapt to ANY screen size (cover, 320-430dp phones, split-screen, foldables, tablets, DeX)
  const minH = size === 'cover' ? 46 : words ? Math.max(88, Math.min(112, Math.round(height * 0.085))) : Math.max(54, Math.min(68, Math.round(width * 0.16)));
  const maxH = size === 'cover' ? 84 : words ? Math.max(132, Math.min(168, Math.round(height * 0.14))) : Math.max(104, Math.min(128, Math.round(width * 0.30)));
  const [rawCellH, setCellH] = useState(minH);
  const cellH = Math.max(minH, Math.min(maxH, rawCellH));
  const curH = useSharedValue(minH);
  const startH = useSharedValue(minH);
  const [selected, setSelected] = useState(() => (today >= month && today < next ? today : month));
  const activeDay = selected >= month && selected < next ? selected : (today >= month && today < next ? today : month);
  const expanded = cellH >= Math.round(minH + (maxH - minH) * 0.48);

  const setH = (h: number) => {
    const v = Math.max(minH, Math.min(maxH, Math.round(h)));
    curH.set(v);
    setCellH(v);
  };
  const pan = Gesture.Pan()
    .activeOffsetY([-10, 10])
    .onStart(() => { startH.value = curH.value; })
    .onUpdate((e) => {
      const nextH = Math.max(minH, Math.min(maxH, Math.round(startH.value + e.translationY * 0.6)));
      curH.value = nextH;
      runOnJS(setCellH)(nextH);
    })
    .onEnd((e) => {
      const target = e.velocityY > 250 ? maxH : e.velocityY < -250 ? minH : (curH.value >= (minH + maxH) / 2 ? maxH : minH);
      curH.value = target;
      runOnJS(haptic)('tap');
      runOnJS(setCellH)(target);
    });

  const dayOcc = Planner.occurrencesOn(activeDay, planner);
  const dayItems = Planner.dayItems(activeDay, planner);

  return (
    <View style={{ gap: S(3) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Txt kind="small" muted>{expanded ? 'Showing subject names inside cells' : 'Drag handle down to expand cells'}</Txt>
        <Button kind="plain" small label={expanded ? 'Compact cells' : 'Expand cells'} onPress={() => { haptic('tap'); setH(expanded ? minH : maxH); }} />
      </View>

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
              const isToday = d === today;
              const isSel = d === activeDay;
              const maxChips = words ? 3 : 2;
              return (
                <Pressable key={d} accessibilityRole="button" accessibilityState={{ selected: isSel }}
                  accessibilityLabel={`${fmtDate(d)}: ${occ.length} class${occ.length === 1 ? '' : 'es'}${marks.length ? `, ${marks.map((x) => x.label).join(', ')}` : ''}`}
                  onPress={() => { haptic('tap'); setSelected(d); }}
                  style={({ pressed }) => ({
                    flex: 1, height: cellH, padding: 3, gap: 2, borderRightWidth: 1, borderBottomWidth: 1,
                    borderColor: isSel ? c.accent : c.line, overflow: 'hidden',
                    backgroundColor: pressed ? c.hover : isSel ? c.accentSoft : inMonth ? c.bg : c.sunken,
                  })}>
                  <View style={{ alignSelf: 'flex-start', minWidth: 20, height: 20, paddingHorizontal: 4, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: isToday ? c.accent : 'transparent' }}>
                    <Txt kind="small" style={{ fontSize: 11, fontWeight: '600', fontVariant: ['tabular-nums'], color: isToday ? '#fff' : inMonth ? c.text : c.faint }}>{String(Planner.parse(d).getDate())}</Txt>
                  </View>
                  {expanded ? (
                    <>
                      {occ.slice(0, maxChips).map((o) => {
                        const sub = classSub(o.cls, mode);
                        const text = sub ? `${classLabel(o.cls, mode)} ${sub}` : classLabel(o.cls, mode);
                        return (
                          <View key={o.key} style={{ borderRadius: 4, paddingHorizontal: 3, paddingVertical: 1, backgroundColor: `${o.cls.color}26`, borderLeftWidth: 2, borderLeftColor: o.cls.color }}>
                            <Txt kind="small" numberOfLines={words ? 1 : 2} style={{ fontSize: words ? 10 : 8.5, lineHeight: words ? 12 : 10, fontWeight: '600', color: c.text }}>{text}</Txt>
                          </View>
                        );
                      })}
                      {occ.length > maxChips ? <Txt kind="small" faint style={{ fontSize: 9, paddingHorizontal: 2 }}>{`+${occ.length - maxChips}`}</Txt> : null}
                      {marks.slice(0, 1).map((x, k) => (
                        <Txt key={k} kind="small" numberOfLines={1} style={{ fontSize: words ? 10 : 8.5, fontWeight: '600', paddingHorizontal: 3, borderRadius: 4, overflow: 'hidden', color: c[x.tone], backgroundColor: c[`${x.tone}Bg` as 'badBg'] }}>{x.label}</Txt>
                      ))}
                    </>
                  ) : (
                    <>
                      {occ.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 2, paddingHorizontal: 2 }}>{occ.slice(0, 5).map((o) => <View key={o.key} style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: o.cls.color }} />)}</View> : null}
                      {words ? marks.slice(0, 2).map((x, k) => (
                        <Txt key={k} kind="small" numberOfLines={1} style={{ fontSize: 11, fontWeight: '600', paddingHorizontal: 3, borderRadius: 4, overflow: 'hidden', color: c[x.tone], backgroundColor: c[`${x.tone}Bg` as 'badBg'] }}>{x.label}</Txt>
                      )) : marks.slice(0, 3).map((x, k) => <View key={k} style={{ height: 4, borderRadius: 2, marginHorizontal: 2, backgroundColor: c[x.tone] }} />)}
                      {words && marks.length > 2 ? <Txt kind="small" faint style={{ fontSize: 10, paddingHorizontal: 3 }}>{`+${marks.length - 2} more`}</Txt> : null}
                    </>
                  )}
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <GestureDetector gesture={pan}>
        <Pressable accessibilityRole="button" accessibilityLabel={expanded ? 'Collapse month cells' : 'Expand month cells'} onPress={() => { haptic('tap'); setH(expanded ? minH : maxH); }}
          style={{ alignItems: 'center', paddingVertical: S(2), borderRadius: R.input, backgroundColor: c.sunken, borderWidth: 1, borderColor: c.line, gap: 4 }}>
          <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: c.faint }} />
          <Txt kind="small" muted>{expanded ? 'Drag up or tap to compact' : 'Drag down or tap to show subject names'}</Txt>
        </Pressable>
      </GestureDetector>

      <View style={{ gap: S(1) }}>
        <Head title={activeDay === today ? `Today · ${fmtDate(activeDay)}` : fmtDate(activeDay)} link="Open week" onLink={() => onOpenWeek(activeDay)} />
        {dayItems.map((t, i) => (
          <Line key={t.id} first={!i} onPress={() => onEditItem(t)}>
            <Txt kind="small" muted style={{ width: 60, fontVariant: ['tabular-nums'] }}>{t.at ? fmtTime(t.at) : 'All day'}</Txt>
            <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: t.exam ? c.bad : c.info }} />
            <View style={{ flex: 1 }}>
              <Txt kind="headline" numberOfLines={1}>{t.text}</Txt>
              <Txt kind="small" muted numberOfLines={1}>{[t.exam ? 'Exam' : 'Event', t.end ? `until ${fmtTime(t.end)}` : '', t.venue].filter(Boolean).join(' · ')}</Txt>
            </View>
            <Chip small label={t.exam ? 'Exam' : 'Event'} tone={t.exam ? 'bad' : 'info'} />
          </Line>
        ))}
        {dayOcc.length ? dayOcc.map((o, i) => (
          <Line key={o.key} first={!i && !dayItems.length} onPress={() => onPickOcc(o)}>
            <Txt kind="small" muted style={{ width: 60, fontVariant: ['tabular-nums'] }}>{fmtTime(o.start)}</Txt>
            <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: o.cls.color, opacity: o.live ? 1 : 0.4 }} />
            <View style={{ flex: 1, opacity: o.live ? 1 : 0.55 }}>
              <Txt kind="headline" numberOfLines={1} style={{ textDecorationLine: o.live ? 'none' : 'line-through' }}>
                {o.cls.code ? `${o.cls.code} · ${o.cls.name}` : o.cls.name}
              </Txt>
              <Txt kind="small" muted numberOfLines={1}>{[`until ${fmtTime(o.end)}`, KIND[o.kind], o.section, o.mode === 'online' ? 'Online' : o.venue].filter(Boolean).join(' · ')}</Txt>
            </View>
          </Line>
        )) : dayItems.length ? null : <Line first><Txt muted>No classes or events on this day.</Txt></Line>}
      </View>
    </View>
  );
}
