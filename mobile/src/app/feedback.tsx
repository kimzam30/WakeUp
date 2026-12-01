// Help & feedback (v4 Phase 8e): something's broken, an idea, or a question, straight to Kim. Optional screenshot
// (made smaller, as WebP), optional app details (shown in full before sending), optional email for a reply.
// Offline, it waits and goes when you're back. Open it from Settings, a "Report" on an error, or by shaking the phone.
import { useState } from 'react';
import { Image, ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Card, Field, IconButton, Segmented, Switch, Txt } from '../ui/kit';
import { S, useTheme } from '../ui/theme';
import { appDetails, sendFeedback, type FbKind, type FbShot } from '../lib/extras';
import { useStore } from '../lib/store';
import { toast } from '../ui/Toast';

export default function Feedback() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { prefill } = useLocalSearchParams<{ prefill?: string }>();
  const sync = useStore((x) => x.sync);
  const [kind, setKind] = useState<FbKind>('bug');
  const [message, setMessage] = useState(prefill ? `${prefill}\n\nWhat I was doing: ` : '');
  const [email, setEmail] = useState(sync.signedIn ? sync.email ?? '' : '');
  const [include, setInclude] = useState(true);
  const [show, setShow] = useState(false);
  const [shot, setShot] = useState<(FbShot & { uri: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [details] = useState(appDetails);
  const attach = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
    if (r.canceled || !r.assets?.[0]) return;
    const a = r.assets[0];
    try {
      let out = await manipulateAsync(a.uri, a.width > 1280 ? [{ resize: { width: 1280 } }] : [], { format: SaveFormat.WEBP, compress: 0.7, base64: true });
      if ((out.base64?.length ?? 0) > 2.6e6) out = await manipulateAsync(a.uri, [{ resize: { width: 900 } }], { format: SaveFormat.WEBP, compress: 0.5, base64: true });
      if (!out.base64 || out.base64.length > 2.6e6) { setErr('That picture is too big. Try a smaller one.'); return; }
      setShot({ base64: out.base64, ext: 'webp', uri: out.uri }); setErr('');
    } catch { setErr('Couldn’t use that picture.'); }
  };
  const send = async () => {
    setBusy(true); setErr('');
    try {
      const r = await sendFeedback({ kind, message, email, includeDetails: include, shot: shot ? { base64: shot.base64, ext: shot.ext } : null });
      toast({ icon: 'check', text: r === 'queued' ? 'Saved. It goes out when you’re back online.' : 'Thanks, it’s sent to Kim.' });
      router.back();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  };
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S(2), padding: S(2) }}>
        <IconButton icon="close" label="Close" onPress={() => router.back()} color={c.text} />
        <Txt kind="headline" style={{ flex: 1 }}>Help & feedback</Txt>
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: S(4), paddingBottom: insets.bottom + S(24), gap: S(3) }}>
        <Segmented label="What is it" value={kind} onChange={setKind} options={[['bug', 'Broken'], ['idea', 'Idea'], ['question', 'Question']]} />
        <Field label={kind === 'bug' ? 'What happened, and what did you expect?' : kind === 'idea' ? 'What would help you?' : 'Your question'} value={message} onChangeText={setMessage} placeholder={kind === 'bug' ? 'Say what you pressed and what you saw' : 'Write it here'}
          multiline maxLength={4000} style={{ minHeight: 120, textAlignVertical: 'top' }} />
        {shot ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: S(3) }}>
            <Image source={{ uri: shot.uri }} style={{ width: 72, height: 120, borderRadius: 8 }} accessibilityLabel="Your screenshot" />
            <Button small label="Remove screenshot" onPress={() => setShot(null)} />
          </View>
        ) : <Button small icon="file" label="Attach a screenshot" onPress={attach} />}
        <Card>
          <View style={{ padding: S(4), gap: S(2) }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: S(3) }}>
              <View style={{ flex: 1 }}><Txt kind="headline" style={{ fontWeight: '500' }}>Include app details</Txt><Txt kind="small" muted>Version, phone model, your university and WakeUp’s last 50 log lines (emails and keys hidden).</Txt></View>
              <Switch label="Include app details" value={include} onChange={setInclude} />
            </View>
            <Button small kind="plain" label={show ? 'Hide' : 'See exactly what’s sent'} onPress={() => setShow(!show)} />
            {show ? <Txt kind="small" muted selectable style={{ fontFamily: 'monospace' }}>{JSON.stringify(include ? details : { version: details.version, app: 'phone' }, null, 2)}</Txt> : null}
          </View>
        </Card>
        <Field label="Email for a reply (optional)" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={254} />
        <Txt kind="small" muted>{sync.signedIn ? 'Sent with your account, so you can see what happens to it in Settings → Help & feedback.' : 'You’re not signed in: that’s fine, it’s sent without your account (up to 3 a day).'}</Txt>
        {err ? <Txt kind="small" style={{ color: c.bad }}>{err}</Txt> : null}
        <Button kind="primary" full label={busy ? 'Sending…' : 'Send'} disabled={busy || !message.trim()} onPress={send} />
      </ScrollView>
    </View>
  );
}
