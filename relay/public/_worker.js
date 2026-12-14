// Watch Together relay (Cloudflare Pages, free plan).
//
// Why: some Nigerian internet providers can't connect to Render's servers, so
// watch-together-nj57.onrender.com just hangs for those visitors. Cloudflare is
// reachable everywhere and can reach Render, so this relay serves the same app.
//
// What it does: forwards every request to Render unchanged, including the
// WebSocket that carries play/pause/seek and call signalling. Redirects that
// point at the Render address are pointed back here.

const DEFAULT_UPSTREAM = 'https://watch-together-nj57.onrender.com'

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    const self = url.origin
    const UPSTREAM = env.UPSTREAM || DEFAULT_UPSTREAM
    const target = UPSTREAM + url.pathname + url.search

    // WebSocket: hand the upgrade straight through; Cloudflare pipes both ways.
    if ((request.headers.get('upgrade') || '').toLowerCase() === 'websocket') {
      return fetch(new Request(target, request))
    }

    const headers = new Headers(request.headers)
    for (const name of ['origin', 'referer']) {
      const value = headers.get(name)
      if (value && value.startsWith(self)) headers.set(name, UPSTREAM + value.slice(self.length))
    }
    headers.delete('host')

    let res
    try {
      res = await fetch(target, {
        method: request.method,
        headers,
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
        redirect: 'manual',
      })
    } catch {
      return new Response('Watch Together is waking up. Please try again in a moment.', {
        status: 502,
        headers: { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '10' },
      })
    }

    const out = new Headers(res.headers)
    const location = out.get('location')
    if (location && location.startsWith(UPSTREAM)) out.set('location', self + location.slice(UPSTREAM.length))
    out.set('x-served-by', 'watch-together-relay')
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out })
  },
}
