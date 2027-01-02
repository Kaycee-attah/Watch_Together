// Watch Together: plays movies straight from your Telegram library.
// The <video> asks for /tgstream/...?m=<message>&s=<size>&t=<type> with normal HTTP ranges; this worker
// answers them with bytes the page fetches from Telegram (the page holds the signed-in Telegram
// connection). Every other request passes through untouched.
const MB = 1048576;
const pages = new Set();

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('message', (e) => {
  if (e.data && e.data.t === 'tghello' && e.source) { pages.add(e.source.id); }
});

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== self.location.origin || !u.pathname.startsWith('/tgstream/')) { return; }
  e.respondWith(stream(e, u));
});

async function pickPage(e) {
  if (e.clientId) { const c = await self.clients.get(e.clientId); if (c) { return c; } }
  const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  return all.find((c) => pages.has(c.id) && c.visibilityState === 'visible') || all.find((c) => pages.has(c.id)) || all[0] || null;
}

function ask(page, req) {
  return new Promise((resolve, reject) => {
    const ch = new MessageChannel();
    const timer = setTimeout(() => reject(new Error('timeout')), 90000);
    ch.port1.onmessage = (ev) => {
      clearTimeout(timer);
      if (ev.data && ev.data.buf) { resolve(ev.data.buf); } else { reject(new Error((ev.data && ev.data.err) || 'no data')); }
    };
    page.postMessage(req, [ch.port2]);
  });
}

async function stream(e, u) {
  const msg = u.searchParams.get('m');
  const size = Number(u.searchParams.get('s')) || 0;
  const type = u.searchParams.get('t') || 'video/mp4';
  const range = e.request.headers.get('range');
  let start = 0, end = size - 1;
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m && m[1]) { start = Number(m[1]); if (m[2]) { end = Math.min(Number(m[2]), size - 1); } }
    else if (m && m[2]) { start = Math.max(0, size - Number(m[2])); }
  }
  if (!size || start >= size || end < start) {
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } });
  }
  const page = await pickPage(e);
  if (!page) { return new Response('Open Watch Together first', { status: 503 }); }
  let pos = start;
  const body = new ReadableStream({
    async pull(ctrl) {
      if (pos > end) { ctrl.close(); return; }
      const i = Math.floor(pos / MB);
      try {
        const buf = await ask(page, { t: 'tgchunk', m: msg, i: i, s: size });
        const from = pos - i * MB;
        const to = Math.min(buf.byteLength, end - i * MB + 1);
        if (to <= from) { ctrl.close(); return; }
        ctrl.enqueue(new Uint8Array(buf, from, to - from));
        pos = i * MB + to;
        if (pos > end) { ctrl.close(); }
      } catch (err) { ctrl.error(err); }
    },
    cancel() { pos = end + 1; },
  }, { highWaterMark: 0 });
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1), 'Cache-Control': 'no-store' };
  if (range) { headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size; }
  return new Response(body, { status: range ? 206 : 200, headers: headers });
}
