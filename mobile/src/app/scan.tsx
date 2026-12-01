// Timetable from a screenshot (v4 Phase 8d). Pick a picture, the phone reads it (Google ML Kit, on the device), and
// you check what it found: fix any row, untick what isn't yours. Nothing is added until you press Add.
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Ocr from '../../modules/wakeup-ocr';
import { Button, Card, Divider, Empty, Field, IconButton, Segmented, Txt } from '../ui/kit';
import { Icon } from '../ui/Icon';
import { S, useTheme } from '../ui/theme';
import { OcrCore, Schema, type OcrRow } from '../lib/shared';
import { getState, setPlanner } from '../lib/store';
import { lmsPreset } from '../lib/extras';
import { toast } from '../ui/Toast';

type Row = OcrRow & { on: boolean };
const DAYS: [number, string][] = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']];
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

export default function Scan() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const pick = async () => {
    setErr('');
    if (!Ocr) { setErr('Text recognition isn’t built into this version of WakeUp.'); return; }
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (r.canceled || !r.assets?.[0]) return;
    setBusy(true);
    try {
      const words = await Ocr.recognize(r.assets[0].uri);
      setRows(OcrCore.parse(words, lmsPreset().timetable).map((x) => ({ ...x, on: true })));
    } catch { setErr('Couldn’t read that picture. Try a sharper screenshot.'); } finally { setBusy(false); }
  };
  const set = (i: number, p: Partial<Row>) => setRows((rs) => rs!.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const ok = (r: Row) => r.code.trim() && HM.test(r.start) && HM.test(r.end) && r.end > r.start;
  const chosen = (rows || []).filter((r) => r.on);
  const add = () => {
    const good = chosen.filter(ok);
    const r = OcrCore.addToPlanner(getState().planner, good.map((x) => ({ ...x, code: x.code.trim().toUpperCase() })), Schema.newId);
    setPlanner({ classes: r.planner.classes });
    toast({ icon: 'check', text: `Added ${r.added} class meeting${r.added === 1 ? '' : 's'}. Give each class its full name in the timetable.` });
    router.back();
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S(2), padding: S(2) }}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} color={c.text} />
        <Txt kind="headline" style={{ flex: 1 }}>Timetable from a screenshot</Txt>
      </View>
      <ScrollView contentContainerStyle={{ padding: S(4), paddingBottom: insets.bottom + S(24), gap: S(3) }}>
        {!rows ? (
          <Empty icon="cal" title={busy ? 'Reading your timetable…' : 'Pick a screenshot of your timetable'}
            body="WakeUp reads it on your phone. You check every class before anything is added."
            action={<Button kind="primary" label={busy ? 'Reading…' : 'Pick a screenshot'} disabled={busy} onPress={pick} />} />
        ) : !rows.length ? (
          <Empty icon="cal" title="No classes found" body="Try a sharper or larger screenshot, or add classes by hand in the timetable." action={<Button label="Try another" onPress={pick} />} />
        ) : (
          <>
            <Txt kind="small" muted>Fix anything that’s wrong and untick what isn’t yours. Nothing is added until you press Add.</Txt>
            {rows.map((r, i) => (
              <Card key={i} style={{ opacity: r.on ? 1 : 0.55 }}>
                <View style={{ padding: S(3), gap: S(2) }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: S(2) }}>
                    <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: r.on }} accessibilityLabel={`Add ${r.code}`} hitSlop={8} onPress={() => set(i, { on: !r.on })}
                      style={{ width: 26, height: 26, borderRadius: 7, borderWidth: 2, borderColor: r.on ? c.accent : c.faint, backgroundColor: r.on ? c.accent : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                      {r.on ? <Icon name="check" size={16} color="#fff" /> : null}
                    </Pressable>
                    <Field style={{ flex: 1 }} label="Code" value={r.code} onChangeText={(code) => set(i, { code })} autoCapitalize="characters" maxLength={20} />
                  </View>
                  <Segmented label="Day" value={r.day} onChange={(day) => set(i, { day })} options={DAYS} />
                  <View style={{ flexDirection: 'row', gap: S(2) }}>
                    <Field style={{ flex: 1 }} label="From" value={r.start} onChangeText={(start) => set(i, { start })} maxLength={5} keyboardType="numbers-and-punctuation" />
                    <Field style={{ flex: 1 }} label="To" value={r.end} onChangeText={(end) => set(i, { end })} maxLength={5} keyboardType="numbers-and-punctuation" />
                  </View>
                  <Segmented label="Kind" value={r.kind} onChange={(kind) => set(i, { kind })} options={[['lecture', 'Lecture'], ['tutorial', 'Tutorial'], ['lab', 'Lab']]} />
                  <Field label="Room" value={r.venue} onChangeText={(venue) => set(i, { venue })} maxLength={80} />
                  {r.on && !ok(r) ? <Txt kind="small" style={{ color: c.bad }}>Check the code and the times (like 08:00).</Txt> : null}
                </View>
              </Card>
            ))}
            <Divider />
            <Button kind="primary" full label={`Add ${chosen.length} class meeting${chosen.length === 1 ? '' : 's'}`} disabled={!chosen.length || !chosen.every(ok)} onPress={add} />
            <Button full label="Pick another screenshot" onPress={pick} />
          </>
        )}
        {err ? <Txt kind="small" style={{ color: c.bad }}>{err}</Txt> : null}
      </ScrollView>
    </View>
  );
}
