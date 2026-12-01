// Shake to report a problem (v4 Phase 8e): off by default (Settings → Help & feedback). Two strong shakes within a
// second open the feedback form. The accelerometer only listens while the switch is on and WakeUp is open.
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { router } from 'expo-router';
import { Accelerometer } from 'expo-sensors';
import { useStore } from './store';

export function useShakeToReport(ready: boolean) {
  const on = useStore((x) => !!x.settings.shakeReport);
  useEffect(() => {
    if (!on || !ready) return;
    let sub: { remove: () => void } | null = null; let hits: number[] = []; let last = 0;
    const start = () => {
      if (sub) return;
      Accelerometer.setUpdateInterval(100);
      sub = Accelerometer.addListener(({ x, y, z }) => {
        const g = Math.sqrt(x * x + y * y + z * z); const now = Date.now();
        if (g < 2.4) return;
        hits = [...hits.filter((t) => now - t < 1000), now];
        if (hits.length >= 2 && now - last > 5000) { last = now; hits = []; router.push('/feedback'); }
      });
    };
    const stop = () => { sub?.remove(); sub = null; };
    start();
    const as = AppState.addEventListener('change', (s) => (s === 'active' ? start() : stop()));
    return () => { stop(); as.remove(); };
  }, [on, ready]);
}
