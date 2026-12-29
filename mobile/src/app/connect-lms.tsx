// Connect the learning site's deadlines (v4 Phase 8d). Moodle (Ebwise at MMU): its calendar export page opens here,
// with the sign-in you already have in WakeUp's apps (Android shares WebView cookies). If it asks you to sign in, you
// do it on this page and it carries on. WakeUp picks "All courses" and "Recent and upcoming", asks for the link and
// keeps it in the phone's secure storage. Nothing is imported until it has the link.
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { WebView } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, IconButton, Txt } from '../ui/kit';
import { S, useTheme } from '../ui/theme';
import { LmsCore } from '../lib/shared';
import { connectFeed, lmsPreset } from '../lib/extras';
import { toast } from '../ui/Toast';

const RUN = `(function(){try{var r=${LmsCore.EXPORT_SCRIPT};window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify({wakeupLms:r}));}catch(e){}})();true;`;

export default function ConnectLms() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const p = lmsPreset();
  const page = p.lms ? LmsCore.exportPage(p.lms.url) : null;
  const [state, setState] = useState<'loading' | 'login' | 'working' | 'unknown' | 'error'>('loading');
  const [err, setErr] = useState('');
  const done = useRef(false);
  const lmsHost = (() => { try { return page ? new URL(page).hostname.toLowerCase() : ''; } catch { return ''; } })();
  const onMessage = async (data: string, url?: string) => {
    if (lmsHost && url) {
      try { if (new URL(url).hostname.toLowerCase() !== lmsHost) return; } catch { return; }
    }
    let r: { state?: string; url?: string } | undefined;
    try { r = JSON.parse(data).wakeupLms; } catch { return; }
    if (!r || done.current) return;
    if (r.state === 'url' && r.url) {
      done.current = true; setState('working');
      try { await connectFeed(r.url, p.lms?.name); toast({ icon: 'check', text: `${p.lms?.name ?? 'Deadlines'} connected. Deadlines are in Tasks.` }); router.back(); } catch (e) { done.current = false; setState('error'); setErr(e instanceof Error ? e.message : String(e)); }
    } else if (r.state === 'login') setState('login');
    else if (r.state === 'submitted') setState('working');
    else setState('unknown');
  };
  const words = state === 'login' ? `Sign in to ${p.lms?.name ?? 'the site'} below. WakeUp carries on by itself after that.`
    : state === 'working' ? 'Getting your calendar link…'
      : state === 'unknown' ? 'This page looks different from what WakeUp expects. Go back and paste the calendar link instead.'
        : state === 'error' ? err : `Opening ${p.lms?.name ?? 'your learning site'}’s calendar page…`;
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: S(2), paddingHorizontal: S(2), paddingVertical: S(2) }}>
        <IconButton icon="close" label="Cancel" onPress={() => router.back()} color={c.text} />
        <View style={{ flex: 1 }}>
          <Txt kind="headline">{`Connect ${p.lms?.name ?? ''} deadlines`}</Txt>
          <Txt kind="small" muted>{words}</Txt>
        </View>
      </View>
      {page ? (
        <WebView source={{ uri: page }} originWhitelist={['https://*']} injectedJavaScript={RUN}
          onMessage={(e) => { onMessage(e.nativeEvent.data, e.nativeEvent.url); }}
          onError={(e) => { setState('error'); setErr(e.nativeEvent.description || 'Could not load the calendar page.'); }}
          sharedCookiesEnabled thirdPartyCookiesEnabled javaScriptEnabled style={{ flex: 1 }} />
      ) : (
        <View style={{ padding: S(4), gap: S(3) }}><Txt>Your university has no learning site set.</Txt><Button label="Back" onPress={() => router.back()} /></View>
      )}
    </View>
  );
}
