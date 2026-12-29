'use strict';
// Update checks shared by the desktop app (main process) and the Android app. No dependencies.
//
// A release is published on GitHub when the version in package.json changes on `main` (see
// .github/workflows/release.yml). Each release carries the desktop builds (a tarball of the unpacked app, an
// AppImage, .deb and .rpm packages and a Windows installer), the Android APK, and SHA256SUMS listing a checksum for every file. An app only installs a file whose
// checksum matches, and only from this repository's own release downloads.
// SHA256SUMS.sig is an Ed25519 signature of SHA256SUMS, made in CI with a key only the release job has. The
// desktop app refuses an update without a valid one, so a tampered release (or a stolen GitHub login) can't push
// code to it. Android checks the APK's own signing key instead, which it does by itself.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api; else root.UpdateCore = api;
}(typeof self !== 'undefined' ? self : this, () => {
  const REPO = 'kimzam30/WakeUp';
  const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
  const DOWNLOAD_PREFIX = `https://github.com/${REPO}/releases/download/`;
  // the public half of the release-signing key (the private half: ~/.config/wakeup-signing and the
  // UPDATE_SIGNING_KEY secret). Changing it means old apps can't update to releases signed with the new one.
  const SIGNING_KEY = 'MCowBQYDK2VwAyEAjBSiILR/8UjxP6xbuZfrnD8Ay+pOKUBTopwvZfDrM4s=';

  // '2.10.1' → [2, 10, 1]; a leading 'v' and anything after '-' or '+' are ignored
  const parts = (v) => String(v || '').replace(/^v/i, '').split(/[-+]/)[0].split('.').map((n) => Number.parseInt(n, 10) || 0);
  function compare(a, b) {
    const x = parts(a); const y = parts(b);
    for (let i = 0; i < Math.max(x.length, y.length, 3); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
    return 0;
  }
  const isNewer = (latest, current) => compare(latest, current) > 0;

  // Android versionCode from a version: 2.5.0 → 20500 (always grows with the version)
  const versionCode = (v) => { const [a, b, c] = parts(v); return a * 10000 + b * 100 + c; };

  // "hash  name" lines (sha256sum's format) → { name: hash }
  function parseSums(text) {
    const out = {};
    for (const line of String(text || '').split('\n')) {
      const m = line.trim().match(/^([a-f0-9]{64})\s+\*?(.+)$/i);
      if (m) out[m[2].trim()] = m[1].toLowerCase();
    }
    return out;
  }

  // The files of a GitHub release this app cares about. `kind`: 'tarball' (installed desktop app), 'appimage', 'apk',
  // 'deb' and 'rpm' (Linux packages: updated with the package manager), 'nsis' (the Windows installer).
  const PATTERNS = {
    tarball: /^WakeUp-.+-linux-x64\.tar\.gz$/, appimage: /^WakeUp-.+\.AppImage$/, apk: /^WakeUp-.+\.apk$/,
    deb: /^WakeUp-.+-amd64\.deb$/, rpm: /^WakeUp-.+-x86_64\.rpm$/, nsis: /^WakeUp-Setup-.+\.exe$/,
  };
  const fromRepo = (url) => typeof url === 'string' && url.startsWith(DOWNLOAD_PREFIX);
  function pick(release, kind) {
    if (!release || release.draft || release.prerelease) return null;
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const file = assets.find((a) => PATTERNS[kind]?.test(a?.name) && !/[/\\]/.test(a.name) && fromRepo(a.browser_download_url));
    const sums = assets.find((a) => a?.name === 'SHA256SUMS' && fromRepo(a.browser_download_url));
    const sig = assets.find((a) => a?.name === 'SHA256SUMS.sig' && fromRepo(a.browser_download_url));
    if (!file || !sums) return null;
    const pagePrefix = `https://github.com/${REPO}/releases/`;
    const page = typeof release.html_url === 'string' && release.html_url.startsWith(pagePrefix) ? release.html_url : `https://github.com/${REPO}/releases`;
    return {
      version: String(release.tag_name || '').replace(/^v/i, ''),
      name: file.name, url: file.browser_download_url, size: Number(file.size) || 0, sumsUrl: sums.browser_download_url, sigUrl: sig?.browser_download_url || null,
      notes: cleanNotes(release.body), page,
    };
  }
  // Release notes as a few plain lines: GitHub's markdown headings, links and the changelog footer dropped
  function cleanNotes(body) {
    return String(body || '').split('\n')
      .map((l) => l.replace(/^#+\s*/, '').replace(/\*\*/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim())
      .filter((l) => l && !/^full changelog/i.test(l) && !/^what's changed$/i.test(l))
      .slice(0, 12).join('\n');
  }

  return { REPO, LATEST, DOWNLOAD_PREFIX, SIGNING_KEY, compare, isNewer, versionCode, parseSums, pick, fromRepo };
}));
