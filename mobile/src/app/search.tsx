// Search everything (v4 Phase 8c): classes, tasks, exams, events, notes and dates, plus your apps and a few actions.
// The same search as the desktop's Ctrl+K (src/ui/search-core.js), all on the phone. Opens full screen from the search
// button on Today (or the sidebar on a tablet); recent searches are kept on this phone only.
import { useMemo, useState } from 'react';
import { Keyboard, Pressable, ScrollView, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { haptic } from '../lib/haptics';
import { allApps, kv, openApp, useStore } from '../lib/store';
import { SearchCore, type SearchExtra, type SearchHit } from '../lib/shared';
import { focus } from '../lib/focus';
import { useToday } from '../lib/hooks';
import { fmtDate } from '../lib/format';
import { Head, Line, Txt } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { R, S, T, useTheme } from '../ui/theme';
import { SECTIONS } from '../ui/SettingsSections';

const RECENT = 'search.recent';
const MAX_RECENT = 8;
const TRY = ['quiz', 'tomorrow', 'week 7', 'lab'];
const ICON: Partial<Record<SearchHit['kind'], string>> = { class: 'book', classnote: 'edit', note: 'edit', task: 'check', exam: 'exam', event: 'cal', meeting: 'clock', day: 'cal', action: 'target', setting: 'settings' };

const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

export default function SearchScreen() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const planner = useStore((s) => s.planner);
  const settings = useStore((s) => s.settings);
  const today = useToday();
  const [q, setQ] = useState('');
  const [recent, setRecent] = useState<string[]>(() => kv.get<string[]>(RECENT, []).filter((x) => typeof x === 'string').slice(0, MAX_RECENT));
  const index = useMemo(() => SearchCore.build(planner), [planner]);
  const extra = useMemo<SearchExtra[]>(() => [
    ...allApps(settings).map((a) => ({ kind: 'app' as const, id: a.id, title: a.name, sub: 'App', keywords: 'open', group: 'apps', groupLabel: 'Apps', color: a.color })),
    { kind: 'action', id: 'focus', title: 'Start focus', sub: 'Focus timer', keywords: 'timer pomodoro study', group: 'actions', groupLabel: 'Actions' },
    { kind: 'action', id: 'settings', title: 'Settings', sub: 'Action', group: 'actions', groupLabel: 'Actions' },
    ...SECTIONS.map(([id, title]) => ({ kind: 'setting' as const, id, title: `Settings: ${title}`, sub: 'Settings', group: 'actions', groupLabel: 'Actions' })),
  ], [settings]);
  const res = useMemo(() => SearchCore.search(index, q, { planner, today, semester: planner.semester, weekStart: settings.weekStart, extra, limit: 6 }), [index, q, planner, today, settings.weekStart, extra]);
  const classOf = (id?: string | null) => (id ? planner.classes.find((k) => k.id === id) : undefined);

  const remember = (text: string) => {
    const t = text.trim(); if (!t) return;
    const next = [t, ...recent.filter((x) => x.toLowerCase() !== t.toLowerCase())].slice(0, MAX_RECENT);
    setRecent(next); kv.set(RECENT, next);
  };
  const clearRecent = () => { setRecent([]); kv.set(RECENT, []); };

  // where each result goes: the class page, the task's sheet, the day in the timetable, the app
  function open(h: SearchHit) {
    haptic('tap'); remember(q); Keyboard.dismiss();
    const go = (path: Parameters<typeof router.navigate>[0]) => { router.back(); setTimeout(() => router.navigate(path), 0); };
    switch (h.kind) {
      case 'class': case 'classnote': case 'note': case 'meeting':
        if (h.classId) { router.replace({ pathname: '/classes/[id]', params: { id: h.classId } }); } break;
      case 'task': go({ pathname: '/tasks', params: { open: h.id } }); break;
      case 'exam': case 'event': go({ pathname: '/timetable', params: { date: h.date ?? '', edit: h.id } }); break;
      case 'day': go({ pathname: '/timetable', params: { date: h.date ?? '' } }); break;
      case 'app': openApp(h.id); go('/apps'); break;
      case 'action': if (h.id === 'focus') { focus.start(); router.replace('/focus'); } else router.replace('/settings'); break;
      case 'setting': router.replace({ pathname: '/settings/[section]', params: { section: h.id } }); break;
    }
  }

  const icon = (h: SearchHit) => {
    const k = classOf(h.classId);
    const tint = h.kind === 'class' || h.kind === 'meeting' ? (k?.color ?? h.color) : h.kind === 'app' ? h.color : undefined;
    return (
      <View style={{ width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: tint ?? c.sunken }}>
        <Icon name={h.kind === 'app' ? 'apps' : ICON[h.kind] ?? 'search'} size={18} color={tint ? '#fff' : c.muted} />
      </View>
    );
  };
  const sub = (h: SearchHit) => [h.sub, h.date && h.kind !== 'note' && h.kind !== 'meeting' && h.kind !== 'day' ? fmtDate(h.date) : ''].filter(Boolean).join(' · ');

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + S(2) }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S(2), paddingHorizontal: S(4), paddingBottom: S(2) }}>
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: S(2), minHeight: 48, paddingHorizontal: S(3), borderRadius: R.input, backgroundColor: c.sunken }}>
          <Icon name="search" size={18} color={c.faint} />
          <TextInput autoFocus value={q} onChangeText={setQ} placeholder="Classes, tasks, dates, apps…" placeholderTextColor={c.faint}
            accessibilityLabel="Search" returnKeyType="search" autoCorrect={false} autoCapitalize="none" onSubmitEditing={() => { remember(q); const first = res.groups[0]?.items[0]; if (first) open(first); }}
            style={[T.body, { flex: 1, color: c.text, paddingVertical: S(2) }]} />
          {q ? <Pressable accessibilityRole="button" accessibilityLabel="Clear" hitSlop={10} onPress={() => setQ('')}><Icon name="close" size={18} color={c.faint} /></Pressable> : null}
        </View>
        <Pressable accessibilityRole="button" hitSlop={8} onPress={close} style={{ minHeight: 48, justifyContent: 'center' }}>
          <Txt style={{ color: c.accentText, fontWeight: '600' }}>Cancel</Txt>
        </Pressable>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingHorizontal: S(4), paddingBottom: insets.bottom + S(10), gap: S(6), paddingTop: S(2) }}>
        {!q.trim() ? (
          <>
            {recent.length ? (
              <View style={{ gap: S(1) }}>
                <Head title="Recent" link="Clear" onLink={clearRecent} />
                {recent.map((r, i) => (
                  <Line key={r} first={!i} onPress={() => setQ(r)}>
                    <Icon name="clock" size={18} color={c.faint} />
                    <Txt style={{ flex: 1 }} numberOfLines={1}>{r}</Txt>
                    <Icon name="arrow" size={16} color={c.faint} />
                  </Line>
                ))}
              </View>
            ) : null}
            <View style={{ gap: S(2) }}>
              <Txt kind="small" muted>Search your classes, tasks, exams and notes. Days work too:</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: S(2) }}>
                {TRY.map((t) => (
                  <Pressable key={t} accessibilityRole="button" onPress={() => setQ(t)}
                    style={({ pressed }) => ({ paddingHorizontal: S(3), minHeight: 36, justifyContent: 'center', borderRadius: 18, backgroundColor: pressed ? c.hover : c.sunken })}>
                    <Txt kind="small" style={{ fontWeight: '600' }}>{t}</Txt>
                  </Pressable>
                ))}
              </View>
            </View>
          </>
        ) : !res.groups.length ? (
          <View style={{ alignItems: 'center', paddingVertical: S(10), gap: S(2) }}>
            <Icon name="search" size={28} color={c.faint} />
            <Txt kind="headline">Nothing matches</Txt>
            <Txt muted style={{ textAlign: 'center' }}>Try fewer letters, a class code like CSP1123, or a day like “fri”.</Txt>
          </View>
        ) : res.groups.map((g) => (
          <View key={g.key} style={{ gap: S(1) }}>
            <Head title={g.label} />
            {g.items.map((h, i) => (
              <Line key={`${h.kind}:${h.id}`} first={!i} onPress={() => open(h)}>
                {icon(h)}
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt numberOfLines={1} style={h.done ? { color: c.muted, textDecorationLine: 'line-through' } : h.kind === 'day' ? { fontWeight: '600' } : undefined}>{h.title}</Txt>
                  {sub(h) ? <Txt kind="small" muted numberOfLines={1}>{sub(h)}</Txt> : null}
                </View>
              </Line>
            ))}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
