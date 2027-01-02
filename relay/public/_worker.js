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

    // Call relay (TURN) for the camera/mic when a direct connection is blocked (work and mobile
    // networks). Short-lived credentials from Cloudflare Realtime TURN; the key lives only in this
    // Pages project's secrets (TURN_KEY_ID, TURN_KEY_API_TOKEN), never in git or on Render.
    if (url.pathname === '/wx/turn' && env.TURN_KEY_ID && env.TURN_KEY_API_TOKEN) {
      return turnCredentials(env)
    }

    // Subtitles for everyone: the OpenSubtitles key lives only in this Pages project's secrets
    // (OS_KEY), never in git or on Render. Visitors with their own key in the page still use theirs.
    if (url.pathname === '/wx/subs/status') {
      return new Response(JSON.stringify({ shared: !!env.OS_KEY }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
    }
    if (env.OS_KEY && (url.pathname === '/wx/subs/search' || url.pathname === '/wx/subs/get') && !request.headers.get('x-os-key')) {
      const h = new Headers(request.headers)
      h.set('x-os-key', env.OS_KEY)
      h.delete('host')
      return fetch(target, { method: 'GET', headers: h })
    }

    // Telegram library: the app id/hash (from my.telegram.org) live only in this Pages project's
    // secrets (TG_API_ID, TG_API_HASH). They identify the app, not an account: signing in still
    // needs the code Telegram sends to your phone.
    if (url.pathname === '/wx/tg/config') {
      const ok = !!(env.TG_API_ID && env.TG_API_HASH)
      const body = ok ? { ok: true, apiId: Number(env.TG_API_ID), apiHash: env.TG_API_HASH } : { ok: false }
      return new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
    }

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

let turnCache = null // { body, until }
async function turnCredentials(env) {
  const json = (body, status) => new Response(body, { status: status || 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
  if (turnCache && Date.now() < turnCache.until) return json(turnCache.body)
  try {
    const r = await fetch('https://rtc.live.cloudflare.com/v1/turn/keys/' + env.TURN_KEY_ID + '/credentials/generate-ice-servers', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + env.TURN_KEY_API_TOKEN, 'content-type': 'application/json' },
      body: JSON.stringify({ ttl: 43200 }),
    })
    if (!r.ok) return json('{"iceServers":[]}')
    const j = await r.json()
    let list = Array.isArray(j.iceServers) ? j.iceServers : (j.iceServers ? [j.iceServers] : [])
    // Browsers time out on port 53, so leave those addresses out (Cloudflare's own advice).
    list = list.map((s) => Object.assign({}, s, { urls: [].concat(s.urls).filter((u) => !/:53(\?|$)/.test(u)) })).filter((s) => s.urls.length)
    const body = JSON.stringify({ iceServers: list })
    turnCache = { body, until: Date.now() + 6 * 3600 * 1000 }
    return json(body)
  } catch {
    return json('{"iceServers":[]}')
  }
}
