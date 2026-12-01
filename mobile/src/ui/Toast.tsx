// Toasts (docs/DESIGN.md → Toast): a glass pill that drops from the top with an icon, one line and an optional
// action (Undo, Open). It stays 4 s, or until you swipe it up. Progress (an update download) shows in the same pill.
// Two at most: a result (Undo) and something in progress, each replacing only its own kind.
import { router } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Glass } from './Glass';
import { Icon } from './Icon';
import { R, S, T, useTheme } from './theme';
import { haptic } from '../lib/haptics';

export type ToastSpec = { id?: string; icon?: string; text: string; action?: { label: string; run: () => void }; ms?: number; progress?: number; tone?: 'bad'; live?: boolean };
type Shown = ToastSpec & { id: string; at: number };
type Slot = 'result' | 'live';

// Two pills: what just happened (Done · Undo, Saved) on top, and below it what's still going on (an update downloading,
// the QR scanner). A toast with progress, or live: true, goes in the second. Each slot holds one; a new toast replaces
// the one in its own slot only, so an Undo never knocks an update's progress away, or the other way round.
const slots: Record<Slot, { current: Shown | null; last: Shown | null; timer: ReturnType<typeof setTimeout> | null}> = {
  result: { current: null, last: null, timer: null },
  live: { current: null, last: null, timer: null },
};
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
let swiped: string | null = null; // a live toast you swiped away (toastFree)
const slotOf = (spec: ToastSpec): Slot => (spec.live || spec.progress != null ? 'live' : 'result');

export function toast(spec: ToastSpec): string {
  // something went wrong: offer to report it, filled in (v4, 8e)
  if (spec.tone === 'bad' && !spec.action) spec = { ...spec, action: { label: 'Report', run: () => router.push({ pathname: '/feedback', params: { prefill: spec.text } }) }, ms: spec.ms ?? 6000 };
  const id = spec.id ?? Math.random().toString(36).slice(2);
  const sl = slots[slotOf(spec)];
  const same = sl.current?.id === id;
  if (id !== swiped) swiped = null;
  sl.current = { ...spec, id, at: same && sl.current ? sl.current.at : Date.now() };
  sl.last = sl.current;
  if (sl.timer) clearTimeout(sl.timer);
  sl.timer = null;
  // progress stays until it's replaced or dismissed
  if (spec.progress == null) sl.timer = setTimeout(() => dismissToast(id), spec.ms ?? 4000);
  if (!same) AccessibilityInfo.announceForAccessibility(spec.text);
  emit();
  return id;
}
// Repeating live toasts (progress ticks) ask first: false after you swiped this one away
export const toastFree = (id: string) => slots.live.current?.id === id || swiped !== id;
export function dismissToast(id?: string, byUser = false) {
  for (const k of ['result', 'live'] as const) {
    const sl = slots[k];
    if (!sl.current || (id && sl.current.id !== id)) continue;
    if (k === 'live') swiped = byUser ? sl.current.id : null;
    sl.current = null; if (sl.timer) clearTimeout(sl.timer); sl.timer = null;
  }
  emit();
}
// "Task deleted · Undo": the change is already made; Undo puts it back
export function undoToast(text: string, undo: () => void, icon = 'check') {
  return toast({ icon, text, action: { label: 'Undo', run: () => { haptic('light'); undo(); } } });
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const resultSnap = () => slots.result.current;
const liveSnap = () => slots.live.current;

// Both pills, stacked under the status bar
export function ToastHost() {
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: insets.top + S(2), left: S(4), right: S(4), alignItems: 'center', gap: S(2) }}>
      <Pill slot="result" />
      <Pill slot="live" />
    </View>
  );
}

function Pill({ slot }: { slot: Slot }) {
  const snap = slot === 'live' ? liveSnap : resultSnap;
  const live = useSyncExternalStore(subscribe, snap, snap);
  const t = live ?? slots[slot].last;
  const { c } = useTheme();
  const reduce = useReducedMotion();
  const y = useSharedValue(-140);
  const o = useSharedValue(0);
  const shown = !!live;
  useEffect(() => {
    if (shown) {
      if (reduce) { y.set(0); o.set(withTiming(1, { duration: 150 })); }
      else { y.set(withSpring(0, { duration: 300, dampingRatio: 0.8 })); o.set(withTiming(1, { duration: 120 })); }
    } else {
      // exits are faster than entrances
      y.set(withTiming(reduce ? 0 : -140, { duration: 180 })); o.set(withTiming(0, { duration: 160 }));
    }
  }, [shown, reduce, y, o]);
  const pan = usePanGesture({
    activeOffsetY: [-8, 8],
    onUpdate: (e) => { 'worklet'; y.set(e.translationY < 0 ? e.translationY : e.translationY * 0.2); },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY < -24 || e.velocityY < -500) { scheduleOnRN(dismissToast, t?.id, true); return; }
      y.set(withSpring(0, { duration: 400, dampingRatio: 1 }));
    },
  });
  const style = useAnimatedStyle(() => ({ opacity: o.value, transform: [{ translateY: y.value }] }));
  return (
    <Animated.View pointerEvents={shown ? 'box-none' : 'none'} style={[{ alignSelf: 'stretch', alignItems: 'center', display: t ? 'flex' : 'none' }, shown ? null : { position: 'absolute', top: 0, left: 0, right: 0 } /* leaving: out of the stack, so the other pill doesn't jump */, style]}>
      {t ? (
        <GestureDetector gesture={pan}>
          <Glass radius={R.pill} style={{ maxWidth: 520, minWidth: 220 }}>
            <View accessibilityRole="alert" style={{ flexDirection: 'row', alignItems: 'center', gap: S(3), minHeight: 52, paddingLeft: S(4), paddingRight: t.action ? S(1) : S(5) }}>
              {t.icon ? <Icon name={t.icon} size={18} color={t.tone === 'bad' ? c.bad : c.text} /> : null}
              <View style={{ flexShrink: 1, gap: 4, paddingVertical: S(3) }}>
                <Text numberOfLines={2} style={[T.small, { color: c.text, fontWeight: '600' }]}>{t.text}</Text>
                {t.progress != null ? (
                  <View style={{ height: 3, width: 180, borderRadius: 2, backgroundColor: c.lineStrong, overflow: 'hidden' }}>
                    <View style={{ height: 3, width: `${Math.round(Math.max(0, Math.min(1, t.progress)) * 100)}%`, backgroundColor: c.accent }} />
                  </View>
                ) : null}
              </View>
              {t.action && shown ? (
                <Pressable accessibilityRole="button" accessibilityLabel={t.action.label} hitSlop={6}
                  onPress={() => { const run = t.action!.run; dismissToast(t.id); run(); }}
                  style={({ pressed }) => ({ height: 40, paddingHorizontal: S(4), borderRadius: R.pill, justifyContent: 'center', backgroundColor: pressed ? c.hover : 'transparent' })}>
                  <Text style={[T.small, { color: c.accentText, fontWeight: '700' }]}>{t.action.label}</Text>
                </Pressable>
              ) : null}
            </View>
          </Glass>
        </GestureDetector>
      ) : null}
    </Animated.View>
  );
}
