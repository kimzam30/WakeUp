'use strict';
// Lightweight sandboxed preload for web app WebContentsViews (v3.0.0 Phase 4):
// 1. Intercepts web Notification() calls and forwards them to main.js (enabling Focus DND, live mute, and click-to-focus).
// 2. Controls per-app audio volume from 0% to 200% (HTMLMediaElement volume + Web Audio GainNode boost for quiet Teams/video).
// Never exposes Node or raw ipcRenderer to the web page.
const { ipcRenderer, webFrame } = require('electron');

let currentVol = 100;

const MAIN_WORLD_HOOK = `(() => {
  if (window.__wakeupWebHooked) return;
  window.__wakeupWebHooked = true;

  // ---- 1. Notification bridge (forwards to isolated preload via window.postMessage)
  const NativeNotif = window.Notification;
  function WakeUpNotification(title, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    try {
      window.postMessage({
        __wakeupNotify: {
          title: String(title ?? '').slice(0, 200),
          body: String(o.body ?? '').slice(0, 500),
          tag: String(o.tag ?? '').slice(0, 100),
          silent: !!o.silent,
        },
      }, '*');
    } catch {}
    return {
      title: String(title ?? ''),
      body: String(o.body ?? ''),
      close() {},
      addEventListener() {},
      removeEventListener() {},
      onclick: null,
      onclose: null,
      onerror: null,
      onshow: null,
    };
  }
  WakeUpNotification.permission = 'granted';
  WakeUpNotification.requestPermission = (cb) => {
    if (typeof cb === 'function') try { cb('granted'); } catch {}
    return Promise.resolve('granted');
  };
  try {
    Object.defineProperty(window, 'Notification', { value: WakeUpNotification, configurable: true, writable: true });
  } catch { window.Notification = WakeUpNotification; }
  void NativeNotif;

  // ---- 2. Per-app 0-200% Volume & Web Audio Gain Boost
  let volPct = 100;
  const masterGains = new Set();
  const boostedEls = new WeakMap(); // HTMLMediaElement -> { ctx, gain, srcObj }
  const NativeAC = window.AudioContext || window.webkitAudioContext;
  const origConnect = NativeAC ? AudioNode.prototype.connect : null;
  let sharedCtx = null;

  if (NativeAC && origConnect) {
    const ctxGain = new WeakMap();
    const getMaster = (ctx) => {
      let g = ctxGain.get(ctx);
      if (!g) {
        g = ctx.createGain();
        g.gain.value = volPct / 100;
        origConnect.call(g, ctx.destination);
        ctxGain.set(ctx, g);
        masterGains.add(g);
      }
      return g;
    };
    AudioNode.prototype.connect = function (dest, ...rest) {
      try {
        if (this.context && dest === this.context.destination && this !== ctxGain.get(this.context)) {
          return origConnect.call(this, getMaster(this.context), ...rest);
        }
      } catch {}
      return origConnect.call(this, dest, ...rest);
    };
  }

  function getSharedCtx() {
    if (!sharedCtx && NativeAC) sharedCtx = new NativeAC();
    return sharedCtx;
  }

  function applyEl(el) {
    if (!(el instanceof HTMLMediaElement)) return;
    const gain = Math.max(0, Math.min(2, volPct / 100));
    let b = boostedEls.get(el);
    if (gain <= 1) {
      if (b) {
        try { b.gain.gain.setTargetAtTime(gain, b.ctx.currentTime, 0.02); } catch {}
      } else {
        try { el.volume = gain; } catch {}
      }
      return;
    }
    // Boost > 100%: route through Web Audio GainNode (supports both MediaStream/WebRTC and HTML5 media)
    const isStream = !!(el.srcObject && typeof MediaStream !== 'undefined' && el.srcObject instanceof MediaStream && el.srcObject.getAudioTracks().length);
    if (b && isStream && b.srcObj && b.srcObj !== el.srcObject) {
      try { b.src?.disconnect(); } catch {}
      b = null;
    }
    if (!b && NativeAC && origConnect) {
      try {
        const ctx = getSharedCtx();
        const g = ctx.createGain();
        g.gain.value = gain;
        let src;
        if (isStream) {
          src = ctx.createMediaStreamSource(el.srcObject);
          origConnect.call(src, g);
          origConnect.call(g, ctx.destination);
          el.volume = 0; // silence raw element so audio plays once through boosted graph
        } else {
          src = ctx.createMediaElementSource(el);
          origConnect.call(src, g);
          origConnect.call(g, ctx.destination);
          el.volume = 1;
        }
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        b = { ctx, gain: g, src, srcObj: isStream ? el.srcObject : null };
        boostedEls.set(el, b);
      } catch {
        try { el.volume = 1; } catch {}
      }
    } else if (b) {
      try {
        if (b.ctx.state === 'suspended') b.ctx.resume().catch(() => {});
        b.gain.gain.setTargetAtTime(gain, b.ctx.currentTime, 0.02);
      } catch {}
    }
  }

  function applyAll() {
    const gain = Math.max(0, Math.min(2, volPct / 100));
    for (const g of masterGains) {
      try { g.gain.setTargetAtTime(gain, g.context.currentTime, 0.02); } catch {}
    }
    document.querySelectorAll('audio, video').forEach(applyEl);
  }

  window.__wakeupSetVolume = (pct) => {
    volPct = Math.max(0, Math.min(200, Number(pct) || 0));
    applyAll();
  };

  const origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...args) {
    applyEl(this);
    return origPlay.apply(this, args);
  };

  const obs = new MutationObserver((muts) => {
    if (volPct === 100) return;
    for (const m of muts) {
      for (const n of m.addedNodes) {
        if (n instanceof HTMLMediaElement) applyEl(n);
        else if (n.querySelectorAll) n.querySelectorAll('audio, video').forEach(applyEl);
      }
    }
  });
  const startObs = () => { if (document.documentElement) obs.observe(document.documentElement, { childList: true, subtree: true }); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startObs, { once: true });
  else startObs();
})();`;

const install = () => {
  webFrame.executeJavaScript(MAIN_WORLD_HOOK, true).catch(() => {});
  if (currentVol !== 100) {
    webFrame.executeJavaScript(`window.__wakeupSetVolume?.(${currentVol})`, true).catch(() => {});
  }
};

window.addEventListener('message', (e) => {
  if (e.source !== window || !e.data || !e.data.__wakeupNotify) return;
  const n = e.data.__wakeupNotify;
  if (typeof n !== 'object') return;
  ipcRenderer.send('web-notify', {
    title: String(n.title || '').slice(0, 200),
    body: String(n.body || '').slice(0, 500),
    tag: String(n.tag || '').slice(0, 100),
    silent: !!n.silent,
  });
});

ipcRenderer.on('wakeup-volume', (_e, vol) => {
  currentVol = Math.max(0, Math.min(200, Math.round(Number(vol) || 0)));
  webFrame.executeJavaScript(`window.__wakeupSetVolume?.(${currentVol})`, true).catch(() => {});
});

install();
window.addEventListener('DOMContentLoaded', install, { once: true });
