// Watch Together: "Our library", backed by Telegram.
//
// - Sign in with Telegram once (phone, code, 2FA). Kept in this browser (localStorage), like Telegram Web.
// - Every movie you watch together is uploaded quietly, in the background, to the private channel
//   "Reel Library" (the same one the Reel app uses, same caption format, so Reel sees them too).
//   Only the channel's owner/admin uploads; files over 2 GB (Telegram's limit without Premium) are skipped.
// - The history of what you watched together (title, where you stopped, a small picture) is kept in that
//   channel as one file (watch-together-history.json), on each device, and sent to your partner.
// - Tap anything in the library and it streams from Telegram for both of you (tgsw.js turns Telegram
//   reads into normal video ranges). Your partner joins the channel with an invite link and signs in with
//   their own Telegram, so nobody shares a login.
// - "Add movies" uploads files ahead of time (they show under "Ready to watch", with everything else in the
//   channel, e.g. Reel's backups), so later you just tap one and watch.
(function () {
  'use strict';
  var WT = window.WT;
  if (!WT) { return; }
  var $ = function (id) { return document.getElementById(id); };
  function load(k, d) { try { var v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
  function store(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) { n.className = cls; } if (text != null) { n.textContent = text; } return n; }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function partner() { return (WT.state && WT.state.peerName) || 'your partner'; }
  function fmt(s) {
    s = Math.max(0, Math.floor(s || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x;
  }
  var video = WT.video;
  var isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  var MB = 1048576, PART = 524288, MAX_PARTS = 4000, MAX_BYTES = PART * MAX_PARTS; // 2000 MiB
  var CHANNEL = 'Reel Library', HIST_NAME = 'watch-together-history.json';
  var VIDEO_EXT = /\.(mp4|mkv|m4v|webm|avi|mov|ts)$/i;

  // ------------------------------------------------------------------ titles (same rules as Reel)
  function titleOf(name) { return String(name || '').replace(/\.[^.]{1,5}$/, ''); }
  function keyOf(title, size) { return title + '|' + size; }
  function clean(s) {
    return String(s).replace(/\[[^\]]*\]/g, ' ').replace(/@\w+/g, ' ').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s-]+|[\s-]+$/g, '');
  }
  function episodeOf(t) {
    var m = /^(.*?)[\s._-]*S(\d{1,2})[\s._-]*E(\d{1,3})/i.exec(t);
    if (!m) { return null; }
    var show = clean(m[1]).replace(/\s*\((19|20)\d{2}\)$/, '').replace(/\s+(19|20)\d{2}$/, '');
    return show ? { show: show, season: +m[2], episode: +m[3] } : null;
  }
  function yearOf(t) {
    var m = /^(.*?)[\s._(\[]+((?:19|20)\d{2})(?:[\s._)\]]|$)/.exec(t);
    return m && clean(m[1]) ? { name: clean(m[1]), year: m[2] } : null;
  }
  function pretty(t) {
    var e = episodeOf(t); if (e) { return e.show + ' · S' + e.season + ' E' + e.episode; }
    var y = yearOf(t); if (y) { return y.name + ' (' + y.year + ')'; }
    return clean(String(t).replace(/\b(2160p|1080p|720p|480p|x264|x265|h264|h265|hevc|web[- ]?dl|webrip|bluray|brrip|hdrip)\b.*$/i, '')) || t;
  }
  function tag(s) {
    return String(s).split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join('').slice(0, 40);
  }
  function caption(title, dur) {
    var tags = [], e = episodeOf(title), y = !e && yearOf(title);
    if (e) { var sh = tag(e.show); tags = ['#TV', '#' + sh, '#' + sh + '_S' + (e.season < 10 ? '0' : '') + e.season]; }
    else if (y) { tags = ['#Movie', '#Year' + y.year]; }
    else { tags = ['#Video']; }
    var out = pretty(title) + '\n' + tags.join(' ');
    if (dur > 0) { out += '\n⏱ ' + fmt(dur); }
    out += '\n🎞 ' + title;
    return out.slice(0, 1000);
  }
  function mimeOf(name, fallback) {
    if (fallback) { return fallback; }
    var ext = (/\.([a-z0-9]+)$/i.exec(name || '') || [])[1] || '';
    ext = ext.toLowerCase();
    return { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska', avi: 'video/x-msvideo', ts: 'video/mp2t' }[ext] || 'video/mp4';
  }
  function playType(mime) { return /matroska/.test(mime) && !isIOS ? 'video/webm' : mime; }

  // ------------------------------------------------------------------ state
  var tg = { cfg: null, client: null, me: null, channel: null, canPost: false, docs: {}, byKey: {}, histMsg: null, listed: false,
    state: 'off', err: '', step: null, asker: null };
  var hist = load('wt_lib_hist', []); // [{key,title,name,size,msgId,first,last,pos,dur,thumb,with}]
  var cur = null;      // the movie on screen: {key,title,name,size,file (real File or null),msgId}
  var present = false; // partner in the room
  var ups = [];        // upload queue: {key,file,title,pct,state}
  var upNow = null;

  // ------------------------------------------------------------------ history
  function findItem(key) { for (var i = 0; i < hist.length; i++) { if (hist[i].key === key) { return hist[i]; } } return null; }
  function sortHist() { hist.sort(function (a, b) { return (b.last || 0) - (a.last || 0); }); if (hist.length > 300) { hist.length = 300; } }
  function saveLocal() { sortHist(); store('wt_lib_hist', hist); }
  function merge(items) {
    var changed = false;
    (items || []).forEach(function (n) {
      if (!n || !n.key) { return; }
      var o = findItem(n.key);
      if (!o) { hist.push(n); changed = true; return; } // hidden ones too: they keep it out of "Ready to watch"
      if ((n.last || 0) > (o.last || 0)) { ['last', 'pos', 'dur', 'with', 'name', 'title', 'gone'].forEach(function (k) { if (n[k] != null) { o[k] = n[k]; } }); changed = true; }
      if (!o.thumb && n.thumb) { o.thumb = n.thumb; changed = true; }
      if (!o.msgId && n.msgId) { o.msgId = n.msgId; changed = true; }
      if (!o.first || (n.first && n.first < o.first)) { o.first = n.first || o.first; }
    });
    if (changed) { saveLocal(); render(); }
    return changed;
  }
  function visible() { return hist.filter(function (x) { return !x.gone; }); }
  function snap(w, v) {
    v = v || video;
    try {
      if (!v.videoWidth) { return null; }
      var c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * v.videoHeight / v.videoWidth);
      c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.7);
    } catch (e) { return null; }
  }
  // Record while you watch together (every 15 s, on pause and when it ends).
  function record(force) {
    if (!cur || !present || !video.duration || !isFinite(video.duration)) { return; }
    if (!force && video.paused) { return; }
    var it = findItem(cur.key);
    var now = Date.now();
    if (!it) { it = { key: cur.key, title: cur.title, name: cur.name, size: cur.size, first: now }; hist.push(it); }
    it.last = now; it.pos = Math.floor(video.currentTime); it.dur = Math.floor(video.duration); it.with = partner(); it.gone = false;
    var e = tg.byKey[cur.key]; if (e) { it.msgId = e.msgId; } else if (cur.msgId) { it.msgId = cur.msgId; }
    if (!it.thumb && video.currentTime > 15) { it.thumb = snap(160); }
    saveLocal(); render();
    WT.send({ type: 'wx-lib-item', item: it });
    saveRemoteSoon(force ? 5000 : 180000);
  }
  setInterval(function () { record(false); }, 15000);
  video.addEventListener('pause', function () { record(true); });
  video.addEventListener('ended', function () { record(true); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') { record(true); } });

  // ------------------------------------------------------------------ Telegram connection
  var gramP = null;
  function loadGram() {
    if (window.Gram) { return Promise.resolve(); }
    if (gramP) { return gramP; }
    gramP = new Promise(function (ok, no) {
      var s = document.createElement('script'); s.src = '/gram.js'; s.onload = function () { ok(); }; s.onerror = function () { gramP = null; no(new Error('Couldn\'t load the Telegram library')); };
      document.head.appendChild(s);
    });
    return gramP;
  }
  function getConfig() {
    if (tg.cfg) { return Promise.resolve(tg.cfg); }
    return fetch('/wx/tg/config', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (c) { tg.cfg = c; return c; }).catch(function () { return { ok: false }; });
  }
  function errText(e) {
    var m = (e && (e.errorMessage || e.message)) || String(e);
    if (/PHONE_NUMBER_INVALID/.test(m)) { return 'That phone number doesn\'t look right. Use the full number with the country code, like +234…'; }
    if (/PHONE_CODE_INVALID/.test(m)) { return 'Wrong code. Check the latest message from Telegram and try again.'; }
    if (/PHONE_CODE_EXPIRED/.test(m)) { return 'That code expired. Start again to get a new one.'; }
    if (/PASSWORD_HASH_INVALID/.test(m)) { return 'Wrong password (your Telegram two-step verification password).'; }
    if (/FLOOD/.test(m)) { return 'Telegram says to wait a little before trying again.'; }
    if (/AUTH_KEY_UNREGISTERED|SESSION_REVOKED|USER_DEACTIVATED/.test(m)) { return 'You were signed out of Telegram. Sign in again.'; }
    return m;
  }
  function saveSession() { try { store('wt_tg_sess', tg.client.session.save()); } catch (e) {} }
  async function connect() {
    var c = await getConfig();
    if (!c.ok) { tg.state = 'noconfig'; render(); return false; }
    tg.state = 'connecting'; render();
    await loadGram();
    if (!tg.client) {
      tg.client = new Gram.TelegramClient(new Gram.StringSession(load('wt_tg_sess', '') || ''), c.apiId, c.apiHash,
        { connectionRetries: 10, useWSS: true, deviceModel: 'Watch Together (web)', appVersion: '1.0' });
      tg.client.setLogLevel('error');
    }
    await tg.client.connect();
    if (await tg.client.checkAuthorization()) { await afterLogin(); return true; }
    tg.state = 'signedout'; render();
    return false;
  }
  function ask(step) {
    tg.step = step; render();
    return new Promise(function (ok, no) { tg.asker = { ok: ok, no: no }; });
  }
  async function signIn() {
    tg.err = '';
    try {
      if (!tg.client) { if (!(await connect()) && tg.state !== 'signedout') { return; } }
      if (await tg.client.checkAuthorization()) { await afterLogin(); return; }
      await tg.client.start({
        phoneNumber: function () { return ask('phone'); },
        phoneCode: function () { return ask('code'); },
        password: function () { return ask('password'); },
        onError: function (e) { tg.err = errText(e); render(); if (/cancel/i.test(String(e && e.message))) { return true; } return false; },
      });
      tg.step = null; tg.err = '';
      saveSession();
      await afterLogin();
    } catch (e) {
      tg.step = null;
      if (!/cancel/i.test(String(e && e.message))) { tg.err = errText(e); }
      tg.state = 'signedout'; render();
    }
  }
  async function signOut() {
    try { await tg.client.invoke(new Gram.Api.auth.LogOut()); } catch (e) {}
    try { await tg.client.disconnect(); } catch (e) {}
    tg.client = null; tg.me = null; tg.channel = null; tg.canPost = false; tg.docs = {}; tg.byKey = {}; tg.histMsg = null; tg.listed = false;
    store('wt_tg_sess', ''); tg.state = 'signedout'; render();
  }
  async function afterLogin() {
    tg.state = 'ready'; tg.err = '';
    tg.me = await tg.client.getMe();
    saveSession();
    render();
    await findChannel();
    if (tg.channel) { await listChannel(); await loadRemoteHist(); }
    render();
    queueCurrent();
  }
  async function findChannel() {
    var best = null;
    var dialogs = await tg.client.getDialogs({ limit: 400 });
    dialogs.forEach(function (d) {
      var ent = d.entity;
      if (!ent || ent.className !== 'Channel' || !ent.broadcast || ent.title !== CHANNEL || ent.left) { return; }
      var post = !!(ent.creator || (ent.adminRights && ent.adminRights.postMessages));
      if (!best || (post && !best.post)) { best = { ent: ent, post: post }; }
    });
    tg.channel = best ? best.ent : null; tg.canPost = !!(best && best.post);
    render();
  }
  async function createChannel() {
    var r = await tg.client.invoke(new Gram.Api.channels.CreateChannel({ title: CHANNEL, about: 'Private. Videos backed up by the Reel app and Watch Together. Deleting a post here deletes that backup.', broadcast: true }));
    tg.channel = (r.chats || [])[0] || null; tg.canPost = !!tg.channel; tg.listed = true;
    render(); queueCurrent();
  }
  function docName(doc) {
    var a = (doc.attributes || []).filter(function (x) { return x.className === 'DocumentAttributeFilename'; })[0];
    return a ? a.fileName : '';
  }
  function secs(t) { var p = String(t).trim().split(':').map(Number); if (p.some(isNaN)) { return 0; } return p.reduce(function (a, b) { return a * 60 + b; }, 0); }
  function num(v) { return v == null ? 0 : (typeof v === 'number' ? v : Number(v.toString())); }
  function addDoc(m) {
    var doc = m && m.media && m.media.document;
    if (!doc || doc.className !== 'Document') { return null; }
    var name = docName(doc);
    if (name === HIST_NAME) { if (!tg.histMsg || m.id > tg.histMsg.id) { tg.histMsg = m; } return null; }
    if (!VIDEO_EXT.test(name) && !/^video\//.test(doc.mimeType || '')) { return null; }
    var raw = String(m.message || '').split('\n').filter(function (l) { return l.indexOf('🎞 ') === 0; })[0];
    var title = raw ? raw.slice(3).trim() : titleOf(name);
    var dl = String(m.message || '').split('\n').filter(function (l) { return l.indexOf('⏱ ') === 0; })[0];
    var e = { msgId: m.id, msg: m, doc: doc, name: name || (title + '.mp4'), title: title, size: num(doc.size), mime: doc.mimeType || mimeOf(name), date: (m.date || 0) * 1000, dur: dl ? secs(dl.slice(2)) : 0 };
    tg.docs[m.id] = e; tg.byKey[keyOf(title, e.size)] = e;
    return e;
  }
  async function listChannel() {
    tg.docs = {}; tg.byKey = {};
    var it = tg.client.iterMessages(tg.channel, { limit: 6000 });
    for await (var m of it) { addDoc(m); }
    tg.listed = true; tg.listedAt = Date.now();
    hist.forEach(function (h) { var e = tg.byKey[h.key]; if (e && !h.msgId) { h.msgId = e.msgId; } });
    saveLocal();
  }
  async function loadRemoteHist() {
    if (!tg.histMsg) { return; }
    try {
      var buf = await tg.client.downloadMedia(tg.histMsg, {});
      var data = JSON.parse(new TextDecoder().decode(buf));
      if (data && data.items) { merge(data.items); }
    } catch (e) {}
  }
  function fromUpdates(r) {
    var ups = (r && r.updates) || [];
    for (var i = 0; i < ups.length; i++) { var u = ups[i]; if ((u.className === 'UpdateNewChannelMessage' || u.className === 'UpdateNewMessage') && u.message) { return u.message; } }
    return null;
  }
  var remoteTimer = null, remoteDue = 0, remoteBusy = false;
  function saveRemoteSoon(ms) {
    if (!tg.canPost || !tg.channel || tg.state !== 'ready') { return; }
    if (remoteTimer && remoteDue <= Date.now() + ms) { return; } // already due sooner
    clearTimeout(remoteTimer); remoteDue = Date.now() + ms;
    remoteTimer = setTimeout(function () { remoteTimer = null; saveRemote(); }, ms);
  }
  async function saveRemote() {
    if (remoteBusy || !tg.canPost || !tg.channel) { return; }
    remoteBusy = true;
    try {
      var A = Gram.Api;
      var bytes = Gram.Buffer.from(JSON.stringify({ v: 1, saved: Date.now(), items: hist.slice(0, 300) }));
      var file = await tg.client.uploadFile({ file: new Gram.CustomFile(HIST_NAME, bytes.length, '', bytes), workers: 1 });
      var media = new A.InputMediaUploadedDocument({ file: file, mimeType: 'application/json', attributes: [new A.DocumentAttributeFilename({ fileName: HIST_NAME })], forceFile: true });
      var text = 'Watch Together history (the list of what you watched together; please keep this post)';
      var done = false;
      if (tg.histMsg) {
        try { await tg.client.invoke(new A.messages.EditMessage({ peer: tg.channel, id: tg.histMsg.id, media: media, message: text })); done = true; } catch (e) { if (/MESSAGE_NOT_MODIFIED/.test(e.errorMessage || '')) { done = true; } }
      }
      if (!done) {
        var r = await tg.client.invoke(new A.messages.SendMedia({ peer: tg.channel, media: media, message: text, randomId: Gram.generateRandomLong(), silent: true }));
        var m = fromUpdates(r); if (m) { tg.histMsg = m; }
      }
    } catch (e) {}
    remoteBusy = false;
  }

  // ------------------------------------------------------------------ background upload
  function queueCurrent() {
    if (!cur || !cur.file || tg.state !== 'ready' || !tg.canPost || !tg.channel || !tg.listed) { return; }
    if (tg.byKey[cur.key]) { return; }
    if (ups.some(function (u) { return u.key === cur.key; })) { return; }
    var u = { key: cur.key, file: cur.file, title: cur.title, pct: 0, state: 'waiting' };
    if (cur.size > MAX_BYTES) { u.state = 'toobig'; }
    else if (cur.size < 10 * MB) { return; }
    ups.push(u); render();
    pump();
  }
  function waiting() { return ups.filter(function (x) { return x.state === 'waiting'; }); }
  // Upload ahead: pick files now, watch them later.
  function probe(f) {
    return new Promise(function (ok) {
      var v = document.createElement('video'), url = URL.createObjectURL(f), done = false;
      var fin = function (r) { if (done) { return; } done = true; try { v.removeAttribute('src'); v.load(); } catch (e) {} URL.revokeObjectURL(url); ok(r || {}); };
      v.muted = true; v.preload = 'auto'; v.playsInline = true;
      v.addEventListener('loadedmetadata', function () {
        var d = v.duration;
        if (!isFinite(d) || !d) { fin({}); return; }
        v.addEventListener('seeked', function () { setTimeout(function () { fin({ dur: d, thumb: snap(320, v) }); }, 150); }, { once: true });
        v.currentTime = Math.min(d * 0.1, 300);
      });
      v.addEventListener('error', function () { fin({}); });
      setTimeout(function () { fin({}); }, 12000);
      v.src = url;
    });
  }
  function addFiles(files) {
    var added = 0, dup = 0, big = 0;
    Array.prototype.forEach.call(files || [], function (f) {
      if (!VIDEO_EXT.test(f.name) && !/^video\//.test(f.type || '')) { return; }
      var t = titleOf(f.name), k = keyOf(t, f.size);
      var old = upFor(k);
      if (tg.byKey[k] || (old && old.state !== 'error')) { dup++; return; }
      if (old) { ups.splice(ups.indexOf(old), 1); }
      var u = { key: k, file: f, title: t, pct: 0, state: f.size > MAX_BYTES ? 'toobig' : 'waiting', ahead: true, added: Date.now() };
      if (u.state === 'toobig') { big++; } else { added++; }
      ups.push(u);
    });
    var bits = [];
    if (added) { bits.push(added === 1 ? 'Saving 1 video to Telegram.' : 'Saving ' + added + ' videos to Telegram, one at a time.'); }
    if (dup) { bits.push(dup === 1 ? '1 is already in your library.' : dup + ' are already in your library.'); }
    if (big) { bits.push(big + ' over 2 GB can\'t go to Telegram (no Premium).'); }
    if (added) { bits.push('Keep this tab open until it\'s done.'); }
    libMsg(bits.join(' ') || 'Pick video files (MP4 works everywhere, MKV not on iPhone).');
    render(); pump(); wake();
  }
  // Keep the screen (and so the upload) awake while videos are waiting.
  var wakeLock = null;
  async function wake() {
    var need = !!upNow || waiting().length > 0;
    try {
      if (need && !wakeLock && navigator.wakeLock && document.visibilityState === 'visible') { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', function () { wakeLock = null; }); }
      else if (!need && wakeLock) { var w = wakeLock; wakeLock = null; await w.release(); }
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { wake(); } });
  var addInp = el('input'); addInp.type = 'file'; addInp.multiple = true; addInp.accept = 'video/*,.mkv,.mp4,.m4v,.webm,.mov,.avi,.ts'; addInp.style.display = 'none';
  document.body.appendChild(addInp);
  addInp.addEventListener('change', function () { var fs = Array.prototype.slice.call(addInp.files || []); addInp.value = ''; addFiles(fs); });
  // Everything in the channel that isn't in your history yet (added ahead, Reel's backups) plus uploads in progress.
  var thumbs = {}, thumbQ = [], thumbBusy = false;
  function readyItems() {
    var inHist = {}; hist.forEach(function (h) { inHist[h.key] = true; });
    var out = [], seen = {};
    ups.forEach(function (u) {
      if (!u.ahead || u.state === 'saved' || inHist[u.key]) { return; }
      seen[u.key] = true;
      out.push({ key: u.key, title: u.title, name: u.file.name, size: u.file.size, up: u, thumb: u.meta && u.meta.thumb, dur: u.meta && u.meta.dur, date: u.added });
    });
    Object.keys(tg.docs).forEach(function (id) {
      var e = tg.docs[id], k = keyOf(e.title, e.size);
      if (inHist[k] || seen[k]) { return; }
      seen[k] = true;
      out.push({ key: k, title: e.title, name: e.name, size: e.size, msgId: e.msgId, doc: e, thumb: thumbs[e.msgId], dur: e.dur, date: e.date });
    });
    out.sort(function (a, b) { return (b.date || 0) - (a.date || 0); });
    return out;
  }
  function wantThumb(e) {
    if (!e || thumbs[e.msgId] !== undefined || !e.doc.thumbs || !e.doc.thumbs.length) { return; }
    thumbs[e.msgId] = null; thumbQ.push(e); pumpThumbs();
  }
  async function pumpThumbs() {
    if (thumbBusy) { return; }
    thumbBusy = true;
    while (thumbQ.length && tg.state === 'ready') {
      var e = thumbQ.shift();
      try {
        var ts = e.doc.thumbs.filter(function (t) { return t.className === 'PhotoSize' || t.className === 'PhotoSizeProgressive'; });
        var buf = await tg.client.downloadMedia(e.msg, { thumb: ts.length ? ts[ts.length - 1] : 0 });
        if (buf && buf.length && buf.length < 400000) { thumbs[e.msgId] = URL.createObjectURL(new Blob([buf], { type: 'image/jpeg' })); if (libOpen) { render(); } }
      } catch (err) {}
    }
    thumbBusy = false;
  }
  function size(b) { return b >= 1073741824 ? (b / 1073741824).toFixed(1) + ' GB' : Math.round(b / MB) + ' MB'; }
  function upFor(key) { for (var i = 0; i < ups.length; i++) { if (ups[i].key === key) { return ups[i]; } } return null; }
  async function callBusy() {
    try {
      var pc = WT.state.pc; if (!pc || !pc.getStats) { return false; }
      var busy = false, r = await pc.getStats();
      r.forEach(function (s) { if (s.type === 'outbound-rtp' && (s.kind || s.mediaType) === 'video' && s.qualityLimitationReason === 'bandwidth') { busy = true; } });
      return busy;
    } catch (e) { return false; }
  }
  async function pump() {
    if (upNow) { return; }
    var u = ups.filter(function (x) { return x.state === 'waiting'; })[0];
    if (!u) { return; }
    upNow = u;
    try { if (u.ahead && !u.meta) { u.meta = await probe(u.file); render(); } await upload(u); } catch (e) { u.state = 'error'; u.err = errText(e); }
    upNow = null; render(); wake();
    if (u.state === 'error') { setTimeout(function () { if (u.state === 'error') { u.state = 'waiting'; pump(); } }, 60000); }
    pump();
  }
  async function upload(u) {
    var A = Gram.Api, f = u.file, size = f.size, parts = Math.ceil(size / PART);
    var saved = load('wt_up_' + u.key, null);
    var fid = saved && saved.fid ? Gram.bigInt(saved.fid) : Gram.generateRandomLong();
    var next = saved && saved.next ? saved.next : 0;
    u.state = 'uploading';
    for (var attempt = 0; attempt < 4; attempt++) {
      var done = {}, low = next, doneCount = next, workers = 2, lastBusy = 0, busy = false;
      var take = function () { return next < parts ? next++ : -1; };
      var markDone = function (i) {
        done[i] = true; doneCount++;
        while (done[low]) { delete done[low]; low++; }
        u.pct = Math.floor(doneCount * 100 / parts);
        if (doneCount % 8 === 0) { store('wt_up_' + u.key, { fid: fid.toString(), next: low }); render(); }
      };
      var worker = async function (w) {
        for (;;) {
          if (Date.now() - lastBusy > 10000) { lastBusy = Date.now(); busy = await callBusy(); }
          if (busy && w > 0) { await sleep(2000); continue; } // the call needs the bandwidth: one part at a time
          var i = take(); if (i < 0) { return; }
          var bytes = Gram.Buffer.from(await f.slice(i * PART, Math.min(size, (i + 1) * PART)).arrayBuffer());
          for (var tries = 0; ; tries++) {
            try { await tg.client.invoke(new A.upload.SaveBigFilePart({ fileId: fid, filePart: i, fileTotalParts: parts, bytes: bytes })); break; }
            catch (e) { if (tries > 20) { throw e; } await sleep(Math.min(30000, 2000 * (tries + 1))); }
          }
          markDone(i);
          if (busy) { await sleep(400); }
        }
      };
      var ws = []; for (var w = 0; w < workers; w++) { ws.push(worker(w)); }
      await Promise.all(ws);
      store('wt_up_' + u.key, { fid: fid.toString(), next: parts });
      u.pct = 100; u.state = 'finishing'; render();
      // Finish: the post, with a thumbnail and Reel's caption.
      var thumb;
      if (cur && cur.key === u.key) { var d = snap(320); } else if (u.meta) { d = u.meta.thumb; }
      {
        if (d) { try { var tb = Gram.Buffer.from(d.split(',')[1], 'base64'); thumb = await tg.client.uploadFile({ file: new Gram.CustomFile('thumb.jpg', tb.length, '', tb), workers: 1 }); } catch (e) {} }
      }
      var it = findItem(u.key);
      var dur = (cur && cur.key === u.key && isFinite(video.duration)) ? video.duration : (it && it.dur) || (u.meta && u.meta.dur) || 0;
      var media = new A.InputMediaUploadedDocument({
        file: new A.InputFileBig({ id: fid, parts: parts, name: f.name }),
        thumb: thumb, mimeType: mimeOf(f.name, f.type), forceFile: true,
        attributes: [new A.DocumentAttributeFilename({ fileName: f.name })],
      });
      try {
        var r = await tg.client.invoke(new A.messages.SendMedia({ peer: tg.channel, media: media, message: caption(u.title, dur), randomId: Gram.generateRandomLong(), silent: true }));
        var m = fromUpdates(r);
        var e = m ? addDoc(m) : null;
        localStorage.removeItem('wt_up_' + u.key);
        u.state = 'saved';
        if (e && u.meta && u.meta.thumb) { thumbs[e.msgId] = u.meta.thumb; }
        if (e) { WT.send({ type: 'wx-lib-added', msgId: e.msgId }); }
        if (e) {
          if (it) { it.msgId = e.msgId; saveLocal(); WT.send({ type: 'wx-lib-item', item: it }); saveRemoteSoon(3000); }
          if (cur && cur.key === u.key) { cur.msgId = e.msgId; }
        }
        render();
        return;
      } catch (err) {
        var mm = /FILE_PART_(\d+)_MISSING/.exec(err.errorMessage || '');
        if (!mm) { throw err; }
        next = Number(mm[1]); u.state = 'uploading';
      }
    }
    throw new Error('Upload didn\'t finish');
  }
  window.addEventListener('beforeunload', function (e) {
    if ((upNow && upNow.state === 'uploading') || waiting().length) { e.preventDefault(); e.returnValue = 'A movie is still being saved to Telegram. It will continue next time you open it.'; }
  });

  // ------------------------------------------------------------------ streaming from Telegram
  var chunks = new Map(), inflight = new Map(), CACHE_MAX = isIOS ? 20 : 48;
  async function docFor(msgId) {
    if (tg.docs[msgId]) { return tg.docs[msgId]; }
    var ms = await tg.client.getMessages(tg.channel, { ids: [Number(msgId)] });
    return addDoc(ms && ms[0]);
  }
  async function fetchChunk(e, i, again) {
    var A = Gram.Api;
    var sender = await tg.client.getSender(e.doc.dcId);
    var loc = new A.InputDocumentFileLocation({ id: e.doc.id, accessHash: e.doc.accessHash, fileReference: e.doc.fileReference, thumbSize: '' });
    try {
      var r = await tg.client.invokeWithSender(new A.upload.GetFile({ location: loc, offset: Gram.bigInt(i * MB), limit: MB, precise: false, cdnSupported: false }), sender);
      var b = r.bytes;
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
    } catch (err) {
      if (!again && /FILE_REFERENCE/.test(err.errorMessage || '')) {
        delete tg.docs[e.msgId];
        var fresh = await docFor(e.msgId);
        if (fresh) { e.doc = fresh.doc; return fetchChunk(e, i, true); }
      }
      throw err;
    }
  }
  function getChunk(e, i) {
    var k = e.msgId + ':' + i;
    if (chunks.has(k)) { var v = chunks.get(k); chunks.delete(k); chunks.set(k, v); return Promise.resolve(v); }
    if (inflight.has(k)) { return inflight.get(k); }
    var p = fetchChunk(e, i).then(function (buf) {
      inflight.delete(k); chunks.set(k, buf);
      while (chunks.size > CACHE_MAX) { chunks.delete(chunks.keys().next().value); }
      return buf;
    }, function (err) { inflight.delete(k); throw err; });
    inflight.set(k, p);
    return p;
  }
  async function readRange(e, a, b) { // [a, b)
    var out = new Uint8Array(Math.max(0, b - a)), pos = a;
    while (pos < b) {
      var i = Math.floor(pos / MB), buf = await getChunk(e, i);
      var from = pos - i * MB, to = Math.min(buf.byteLength, b - i * MB);
      if (to <= from) { break; }
      out.set(new Uint8Array(buf, from, to - from), pos - a); pos = i * MB + to;
    }
    return out.buffer;
  }
  var swReady = null;
  function ensureSW() {
    if (swReady) { return swReady; }
    if (!('serviceWorker' in navigator)) { return Promise.reject(new Error('This browser can\'t stream from Telegram')); }
    swReady = navigator.serviceWorker.register('/tgsw.js', { scope: '/' }).then(function () { return navigator.serviceWorker.ready; }).then(function () {
      if (navigator.serviceWorker.controller) { return; }
      return new Promise(function (ok) { navigator.serviceWorker.addEventListener('controllerchange', function () { ok(); }, { once: true }); setTimeout(ok, 4000); });
    }).then(function () {
      if (!navigator.serviceWorker.controller) { throw new Error('Reload the page once, then try again'); }
      navigator.serviceWorker.controller.postMessage({ t: 'tghello' });
    });
    swReady.catch(function () { swReady = null; });
    return swReady;
  }
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', function (ev) {
      var d = ev.data, port = ev.ports && ev.ports[0];
      if (!d || d.t !== 'tgchunk' || !port) { return; }
      var go = async function () {
        if (!tg.client || !tg.channel) { throw new Error('Not signed in to Telegram'); }
        var e = await docFor(d.m); if (!e) { throw new Error('Not in the library any more'); }
        var buf = await getChunk(e, d.i);
        for (var j = 1; j <= 3; j++) { if ((d.i + j) * MB < e.size) { getChunk(e, d.i + j).catch(function () {}); } } // read ahead
        return buf.slice(0);
      };
      go().then(function (copy) { port.postMessage({ buf: copy }, [copy]); }, function (err) { port.postMessage({ err: errText(err) }); });
    });
    if (navigator.serviceWorker.controller) { navigator.serviceWorker.controller.postMessage({ t: 'tghello' }); }
  }
  async function stream(e, pos, tell) {
    await ensureSW();
    var mime = e.mime || mimeOf(e.name);
    var url = '/tgstream/' + encodeURIComponent(e.name) + '?m=' + e.msgId + '&s=' + e.size + '&t=' + encodeURIComponent(playType(mime));
    var fake = { name: e.name, size: e.size, type: mime, fromTelegram: true, slice: function (a, b) { if (a < 0) { a = e.size + a; } if (b == null) { b = e.size; } return { arrayBuffer: function () { return readRange(e, a, b); } }; } };
    cur = { key: keyOf(e.title, e.size), title: e.title, name: e.name, size: e.size, file: null, msgId: e.msgId };
    WT.openSource(url, fake);
    if (tell) { WT.send({ type: 'wx-lib-open', key: cur.key, msgId: e.msgId, title: e.title, pos: pos || 0 }); }
    if (pos > 10) {
      video.addEventListener('loadedmetadata', function once() {
        video.removeEventListener('loadedmetadata', once);
        if (video.currentTime < pos - 5) { video.currentTime = pos; if (tell) { setTimeout(function () { WT.sendControl('seek'); }, 300); } }
      });
    }
    closeLib();
  }
  // Local files picked the normal way.
  ['file', 'file2'].forEach(function (id) {
    var inp = $(id); if (!inp) { return; }
    inp.addEventListener('change', function () {
      var f = inp.files && inp.files[0]; if (!f) { return; }
      var t = titleOf(f.name);
      cur = { key: keyOf(t, f.size), title: t, name: f.name, size: f.size, file: f, msgId: 0 };
      queueCurrent(); render();
      if (tg.state === 'signedout' && !load('wt_lib_tip', false) && f.size >= 10 * MB) {
        store('wt_lib_tip', true);
        note('📚 Sign in to Telegram once and everything you watch together is kept in your library.', 'Open library', openLib);
      }
    });
  });

  // ------------------------------------------------------------------ opening something from the library
  async function openItem(it) {
    if (it.up && it.up.state !== 'saved') { libMsg(it.up.state === 'toobig' ? 'That one is over 2 GB, so Telegram won\'t take it without Premium.' : pretty(it.title) + ' is still being saved (' + it.up.pct + '%). It\'s ready to watch when that finishes.'); return; }
    var e = tg.byKey[it.key] || (it.msgId && tg.state === 'ready' && tg.channel ? await docFor(it.msgId).catch(function () { return null; }) : null);
    if (e && tg.state === 'ready') {
      try { await stream(e, it.pos || 0, true); } catch (err) { libMsg(errText(err)); }
      return;
    }
    if ((it.msgId || e) && tg.state !== 'ready') { libMsg('It\'s in Telegram. Sign in to Telegram above to stream it, or pick your copy of the file.'); return; }
    WT.send({ type: 'wx-lib-open', key: it.key, msgId: 0, title: it.title, pos: it.pos || 0 });
    libMsg('This one isn\'t in Telegram yet. Pick the file on this device and it will be saved while you watch.');
    var f = $('file2') || $('file'); if (f) { f.click(); }
  }
  async function partnerOpened(msg) {
    if (cur && cur.key === msg.key) { return; }
    var it = findItem(msg.key) || { key: msg.key, title: msg.title };
    var nice = pretty(msg.title || it.title || '');
    if (msg.msgId && tg.state === 'ready' && tg.channel) {
      try { var e = await docFor(msg.msgId); if (e) { await stream(e, msg.pos || 0, false); toast('▶ ' + partner() + ' opened ' + nice + ' from your library'); return; } } catch (err) {}
    }
    if (msg.msgId) { note('▶ ' + partner() + ' opened ' + nice + ' from your library. Sign in to Telegram to stream it, or pick your copy.', 'Open library', openLib); }
    else { note('▶ ' + partner() + ' opened ' + nice + '. Pick your copy of the file to join.', 'Pick file', function () { var f = $('file2') || $('file'); if (f) { f.click(); } }); }
  }
  async function invitePartner() {
    try {
      var r = await tg.client.invoke(new Gram.Api.messages.ExportChatInvite({ peer: tg.channel, usageLimit: 1, title: 'Watch Together' }));
      WT.send({ type: 'wx-lib-invite', link: r.link, by: (tg.me && tg.me.firstName) || '' });
      libMsg('Invite sent to ' + partner() + '. They tap Join, then sign in to Telegram here.');
    } catch (e) { libMsg(errText(e)); }
  }

  // ------------------------------------------------------------------ messages from your partner
  window.addEventListener('wt-msg', function (ev) {
    var msg = ev.detail || {};
    switch (msg.type) {
      case 'joined': present = !!msg.peerName; if (present) { sendHist(); } break;
      case 'peer-joined': present = true; setTimeout(sendHist, 1500); break;
      case 'peer-left': present = false; break;
      case 'wx-lib-hist': present = true; merge(msg.items); break;
      case 'wx-lib-added': if (msg.msgId && tg.state === 'ready' && tg.channel) { docFor(msg.msgId).then(function (e) { if (e) { render(); } }, function () {}); } break;
      case 'wx-lib-item': present = true; if (msg.item) { merge([msg.item]); saveRemoteSoon(180000); } break;
      case 'wx-lib-open': partnerOpened(msg); break;
      case 'wx-lib-invite':
        if (msg.link && /^https:\/\/t\.me\//.test(msg.link)) {
          note('📚 ' + partner() + ' invited you to your shared library on Telegram. Join, then sign in here to watch anything from it anytime.', 'Join in Telegram', function () { window.open(msg.link, '_blank'); pendingJoin = true; });
        }
        break;
    }
    if (msg.from && !present && /^(control|sync|chat|wx-)/.test(msg.type || '')) { present = true; }
  });
  function sendHist() { if (hist.length) { WT.send({ type: 'wx-lib-hist', items: hist.slice(0, 80) }); } }
  var pendingJoin = false;
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && pendingJoin && tg.state === 'ready') { pendingJoin = false; findChannel().then(function () { if (tg.channel) { return listChannel().then(loadRemoteHist).then(render); } }); }
  });

  // ------------------------------------------------------------------ UI
  var css = '' +
    '.wtl{position:fixed;inset:0;z-index:200;display:none;align-items:center;justify-content:center;background:rgba(8,6,14,.72);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);}' +
    '.wtl.wtl-on{display:flex;}' +
    '.wtl-in{width:min(920px,94vw);max-height:90vh;max-height:90dvh;overflow:auto;background:var(--panel,#221d31);color:var(--ink,#f1ecf7);border:1px solid var(--line,rgba(255,255,255,.09));border-radius:20px;padding:18px 20px 22px;box-shadow:0 20px 60px rgba(0,0,0,.6);}' +
    '.wtl-head{display:flex;align-items:center;gap:10px;margin-bottom:10px;} .wtl-head h2{margin:0;font-size:20px;flex:1;}' +
    '.wtl-x{border:0;background:rgba(255,255,255,.08);color:inherit;width:34px;height:34px;border-radius:50%;font-size:16px;cursor:pointer;}' +
    '.wtl-acct{background:var(--panel-2,#2a2439);border-radius:14px;padding:12px 14px;margin-bottom:14px;font-size:14px;line-height:1.45;}' +
    '.wtl-acct p{margin:0 0 8px;} .wtl-muted{color:var(--muted,#9c93ab);font-size:13px;}' +
    '.wtl-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:6px;}' +
    '.wtl-btn{border:0;border-radius:100px;padding:9px 16px;font:inherit;font-size:14px;font-weight:600;cursor:pointer;color:#2a1a06;background:linear-gradient(180deg,var(--lamp-soft,#f6c88b),var(--lamp,#f3b56a));}' +
    '.wtl-btn.wtl-ghost{background:rgba(255,255,255,.08);color:inherit;font-weight:500;}' +
    '.wtl-in input{flex:1;min-width:180px;padding:10px 12px;border-radius:12px;border:1px solid var(--line,rgba(255,255,255,.12));background:rgba(0,0,0,.25);color:inherit;font:inherit;font-size:16px;}' +
    '.wtl-err{color:#ff9b9b;font-size:13px;margin-top:6px;} .wtl-msg{color:var(--lamp-soft,#f6c88b);font-size:13px;margin-top:6px;}' +
    '.wtl-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;}' +
    '.wtl-card{position:relative;text-align:left;border:0;padding:0;border-radius:14px;overflow:hidden;background:var(--panel-2,#2a2439);color:inherit;cursor:pointer;font:inherit;}' +
    '.wtl-card:hover{outline:2px solid var(--lamp,#f3b56a);}' +
    '.wtl-pic{position:relative;aspect-ratio:16/9;background:#0c0a12 center/cover no-repeat;display:flex;align-items:center;justify-content:center;font-size:30px;}' +
    '.wtl-bar{position:absolute;left:0;right:0;bottom:0;height:4px;background:rgba(255,255,255,.2);} .wtl-bar i{display:block;height:100%;background:var(--lamp,#f3b56a);}' +
    '.wtl-t{padding:8px 10px 2px;font-weight:600;font-size:14px;line-height:1.3;} .wtl-s{padding:0 10px 9px;font-size:12px;color:var(--muted,#9c93ab);}' +
    '.wtl-badge{position:absolute;top:6px;left:6px;padding:3px 8px;border-radius:100px;font-size:11px;background:rgba(0,0,0,.65);color:#fff;}' +
    '.wtl-del{position:absolute;top:6px;right:6px;width:24px;height:24px;border-radius:50%;border:0;background:rgba(0,0,0,.6);color:#fff;font-size:12px;cursor:pointer;opacity:0;}' +
    '.wtl-card:hover .wtl-del{opacity:1;} html.wx-phone .wtl-del{opacity:.8;}' +
    '.wtl-h{margin:16px 2px 8px;font-size:15px;font-weight:600;color:var(--muted,#9c93ab);}' +
    '.wtl-in input.wtl-q{display:block;width:100%;box-sizing:border-box;margin:0 0 4px;}' +
    '.wtl-empty{padding:30px 10px;text-align:center;color:var(--muted,#9c93ab);}' +
    '.wtl-note{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:190;display:none;align-items:center;gap:10px;max-width:min(560px,92vw);padding:11px 12px 11px 16px;border-radius:14px;background:rgba(40,60,130,.96);color:#fff;font-size:14px;line-height:1.4;box-shadow:0 8px 30px rgba(0,0,0,.5);}' +
    '.wtl-note.wtl-on{display:flex;} .wtl-note button{border:0;border-radius:100px;padding:7px 12px;font:inherit;font-size:13px;font-weight:600;background:#fff;color:#1d2a5a;cursor:pointer;white-space:nowrap;} .wtl-note button.wtl-nx{background:transparent;color:#fff;padding:7px 6px;}' +
    '.wtl-toast{position:fixed;left:50%;top:18px;transform:translateX(-50%);z-index:210;padding:9px 16px;border-radius:100px;background:rgba(20,16,28,.92);color:#fff;font-size:14px;display:none;} .wtl-toast.wtl-on{display:block;}' +
    '.wtl-cont{display:block;margin:14px auto 0;max-width:320px;} .wtl-cont small{display:block;font-weight:400;opacity:.8;}' +
    '@media (max-width:620px){.wtl-in{width:100vw;max-height:100vh;max-height:100dvh;height:100dvh;border-radius:0;padding:14px 14px 30px;} .wtl-grid{grid-template-columns:repeat(2,1fr);gap:9px;}}';
  var st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  var lib = el('div', 'wtl'), libIn = el('div', 'wtl-in');
  lib.appendChild(libIn); document.body.appendChild(lib);
  lib.addEventListener('click', function (e) { if (e.target === lib) { closeLib(); } });
  var libOpen = false, libNote = '', libQ = '';
  function openLib() {
    libOpen = true; libNote = ''; lib.classList.add('wtl-on'); render();
    if (tg.state === 'off' || tg.state === 'error') { boot(true); }
    else if (tg.state === 'ready' && tg.channel && tg.listed && Date.now() - (tg.listedAt || 0) > 120000) { listChannel().then(render, function () {}); }
  }
  function closeLib() { libOpen = false; lib.classList.remove('wtl-on'); if (tg.asker) { tg.asker.no(new Error('cancelled')); tg.asker = null; } }
  function libMsg(t) { libNote = t; render(); if (!libOpen) { toast(t); } }

  var noteEl = el('div', 'wtl-note'), noteText = el('span'), noteBtn = el('button'), noteX = el('button', 'wtl-nx', '✕');
  noteEl.appendChild(noteText); noteEl.appendChild(noteBtn); noteEl.appendChild(noteX); document.body.appendChild(noteEl);
  var noteFn = null, noteTimer = null;
  noteBtn.addEventListener('click', function () { noteEl.classList.remove('wtl-on'); if (noteFn) { noteFn(); } });
  noteX.addEventListener('click', function () { noteEl.classList.remove('wtl-on'); });
  function note(text, btn, fn) {
    noteText.textContent = text; noteBtn.textContent = btn || 'OK'; noteBtn.style.display = btn ? '' : 'none'; noteFn = fn || null;
    noteEl.classList.add('wtl-on'); clearTimeout(noteTimer); noteTimer = setTimeout(function () { noteEl.classList.remove('wtl-on'); }, 30000);
  }
  var toastEl = el('div', 'wtl-toast'); document.body.appendChild(toastEl);
  var toastTimer = null;
  function toast(t) { toastEl.textContent = t; toastEl.classList.add('wtl-on'); clearTimeout(toastTimer); toastTimer = setTimeout(function () { toastEl.classList.remove('wtl-on'); }, 3500); }

  function btn(text, fn, ghost) {
    var b = el('button', 'wtl-btn' + (ghost ? ' wtl-ghost' : ''), text); b.type = 'button';
    b.addEventListener('click', function (e) { e.stopPropagation(); fn(); });
    return b;
  }
  function acctBox() {
    var box = el('div', 'wtl-acct');
    var s = tg.state;
    if (s === 'noconfig') {
      box.appendChild(el('p', null, 'Telegram storage works on the watch-together-bp8.pages.dev link. Open the site from that link to keep and replay your movies.'));
    } else if (tg.step && tg.step !== 'wait') {
      var labels = { phone: ['Your Telegram phone number', '+234…', 'tel', 'Send code'], code: ['The code Telegram just sent you (look in the Telegram app)', '12345', 'text', 'Sign in'], password: ['Your Telegram two-step verification password', 'Password', 'password', 'Continue'] }[tg.step];
      box.appendChild(el('p', null, labels[0]));
      var row = el('div', 'wtl-row'), inp = el('input'); inp.type = labels[2]; inp.placeholder = labels[1];
      if (tg.step === 'code') { inp.inputMode = 'numeric'; inp.autocomplete = 'one-time-code'; }
      var submit = function () { var v = inp.value.trim(); if (!v || !tg.asker) { return; } var a = tg.asker, was = tg.step; tg.asker = null; tg.err = ''; tg.step = 'wait'; render(); a.ok(was === 'phone' ? v.replace(/[\s()-]/g, '') : v); };
      inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') { submit(); } });
      row.appendChild(inp); row.appendChild(btn(labels[3], submit));
      row.appendChild(btn('Cancel', function () { if (tg.asker) { tg.asker.no(new Error('cancelled')); tg.asker = null; } tg.step = null; render(); }, true));
      box.appendChild(row);
      setTimeout(function () { try { inp.focus(); } catch (e) {} }, 50);
    } else if (tg.step === 'wait') {
      box.appendChild(el('p', null, 'Talking to Telegram…'));
    } else if (s === 'signedout' || s === 'off' || s === 'error') {
      box.appendChild(el('p', null, 'Keep every movie and episode you watch together in your private Telegram channel (free), and come back to any of them anytime, on any device.'));
      var r2 = el('div', 'wtl-row'); r2.appendChild(btn('Sign in with Telegram', signIn)); box.appendChild(r2);
      box.appendChild(el('div', 'wtl-muted', 'You stay signed in on this browser. Sign out here when you\'re done on a shared computer.'));
    } else if (s === 'connecting' || (tg.step === 'wait')) {
      box.appendChild(el('p', null, 'Connecting to Telegram…'));
    } else if (s === 'ready') {
      var who = tg.me ? ((tg.me.firstName || '') + (tg.me.username ? ' (@' + tg.me.username + ')' : '')) : '';
      var r3 = el('div', 'wtl-row'); r3.appendChild(el('span', null, 'Telegram: ' + who)); r3.appendChild(btn('Sign out', signOut, true)); box.appendChild(r3);
      if (!tg.channel) {
        box.appendChild(el('p', 'wtl-muted', 'You\'re not in the "' + CHANNEL + '" channel yet. If ' + partner() + ' keeps the library, ask them to tap "Invite" in their library. Otherwise create it (Reel uses the same one).'));
        var r4 = el('div', 'wtl-row'); r4.appendChild(btn('Create my library', function () { createChannel().catch(function (e) { libMsg(errText(e)); }); }, true));
        r4.appendChild(btn('I\'ve joined · check again', function () { findChannel().then(function () { if (tg.channel) { return listChannel().then(loadRemoteHist); } }).then(render); }, true));
        box.appendChild(r4);
      } else if (tg.canPost) {
        var u = upNow || ups.filter(function (x) { return x.state === 'waiting'; })[0];
        var nw = waiting().filter(function (x) { return x !== u; }).length;
        var line = u ? ('Saving ' + pretty(u.title) + ' to Telegram · ' + u.pct + '%' + (nw ? ' (' + nw + ' more waiting)' : '') + (ups.some(function (x) { return x.ahead && (x.state === 'waiting' || x.state === 'uploading'); }) ? '. Keep this tab open.' : '')) : 'Movies you watch together are saved to "' + CHANNEL + '" while you watch. Add more ahead of time and they\'ll be ready to tap.';
        box.appendChild(el('div', 'wtl-muted', line));
        var r5 = el('div', 'wtl-row'); r5.appendChild(btn('＋ Add movies', function () { addInp.click(); }));
        if (present) { r5.appendChild(btn('Invite ' + partner() + ' to the library', invitePartner, true)); }
        box.appendChild(r5);
      } else {
        box.appendChild(el('div', 'wtl-muted', 'Streaming from your shared "' + CHANNEL + '".'));
      }
    }
    if (tg.err) { box.appendChild(el('div', 'wtl-err', tg.err)); }
    if (libNote) { box.appendChild(el('div', 'wtl-msg', libNote)); }
    return box;
  }
  function badgeFor(it) {
    var u = upFor(it.key);
    if (u && u.state === 'toobig') { return 'Over 2 GB · not in Telegram'; }
    if (u && (u.state === 'uploading' || u.state === 'finishing')) { return '↑ Saving ' + u.pct + '%'; }
    if (u && u.state === 'waiting') { return '↑ Waiting to save'; }
    if (u && u.state === 'error') { return '⚠ Retrying soon'; }
    if (tg.byKey[it.key] || it.msgId) { return '☁ In Telegram'; }
    return '';
  }
  function when(ts) {
    if (!ts) { return ''; }
    var d = new Date(ts), now = new Date();
    var days = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
    if (days === 0) { return 'today'; } if (days === 1) { return 'yesterday'; } if (days < 7) { return days + ' days ago'; }
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
  }
  function render() {
    renderContinue();
    if (!libOpen) { return; }
    libIn.textContent = '';
    var head = el('div', 'wtl-head'); head.appendChild(el('h2', null, '📚 Our library'));
    var x = el('button', 'wtl-x', '✕'); x.type = 'button'; x.addEventListener('click', closeLib); head.appendChild(x);
    libIn.appendChild(head);
    libIn.appendChild(acctBox());
    var items = visible(), ready = readyItems();
    if (!items.length && !ready.length) { libIn.appendChild(el('div', 'wtl-empty', 'Nothing here yet. Movies and episodes you watch together show up here' + (tg.canPost ? ', and so does anything you add ahead with "＋ Add movies".' : '.'))); return; }
    var many = items.length + ready.length > 12;
    if (many) {
      var q = el('input', 'wtl-q'); q.type = 'search'; q.placeholder = 'Search the library'; q.value = libQ;
      q.addEventListener('input', function () { libQ = q.value; var pos = q.selectionStart; render(); var n = libIn.querySelector('.wtl-q'); if (n) { n.focus(); try { n.setSelectionRange(pos, pos); } catch (e) {} } });
      libIn.appendChild(q);
    }
    var match = function (it) { if (!many || !libQ.trim()) { return true; } var h = (pretty(it.title || '') + ' ' + (it.title || '')).toLowerCase(); return libQ.toLowerCase().split(/\s+/).filter(Boolean).every(function (w) { return h.indexOf(w) >= 0; }); };
    items = items.filter(match); ready = ready.filter(match);
    if (items.length) { if (ready.length) { libIn.appendChild(el('h3', 'wtl-h', 'Watched together')); } libIn.appendChild(histGrid(items)); }
    if (ready.length) { libIn.appendChild(el('h3', 'wtl-h', 'Ready to watch')); libIn.appendChild(readyGrid(ready)); }
    if (many && !items.length && !ready.length) { libIn.appendChild(el('div', 'wtl-empty', 'Nothing matches "' + libQ + '".')); }
  }
  function readyGrid(list) {
    var grid = el('div', 'wtl-grid');
    list.slice(0, 400).forEach(function (it) {
      if (it.doc && !it.thumb) { wantThumb(it.doc); }
      var c = el('button', 'wtl-card wtl-ready'); c.type = 'button';
      var pic = el('div', 'wtl-pic');
      if (it.thumb) { pic.style.backgroundImage = 'url("' + it.thumb + '")'; } else { pic.textContent = episodeOf(it.title || '') ? '📺' : '🎬'; }
      var b = it.up ? badgeFor(it) : ''; if (b) { pic.appendChild(el('span', 'wtl-badge', b)); }
      if (it.up && it.up.state !== 'toobig') { var bar = el('div', 'wtl-bar'), fill = el('i'); fill.style.width = it.up.pct + '%'; bar.appendChild(fill); pic.appendChild(bar); }
      if (it.up ? it.up.state !== 'uploading' && it.up.state !== 'finishing' : true) {
        var del = el('span', 'wtl-del', '✕'); del.title = it.up ? 'Don\'t save this one' : 'Hide from the library';
        del.addEventListener('click', function (e) {
          e.stopPropagation();
          if (it.up) { ups.splice(ups.indexOf(it.up), 1); render(); wake(); return; }
          if (!confirm('Hide ' + pretty(it.title) + ' from the library? (The file stays in Telegram.)')) { return; }
          var h = { key: it.key, title: it.title, name: it.name, size: it.size, msgId: it.msgId, first: Date.now(), last: Date.now(), gone: true };
          hist.push(h); saveLocal(); render(); WT.send({ type: 'wx-lib-item', item: h }); saveRemoteSoon(3000);
        });
        pic.appendChild(del);
      }
      c.appendChild(pic);
      c.appendChild(el('div', 'wtl-t', pretty(it.title || it.name || '')));
      c.appendChild(el('div', 'wtl-s', [it.dur ? fmt(it.dur) : '', it.size ? size(it.size) : '', it.up ? '' : (it.date ? 'added ' + when(it.date) : '')].filter(Boolean).join(' · ')));
      c.addEventListener('click', function () { openItem(it); });
      grid.appendChild(c);
    });
    return grid;
  }
  function histGrid(items) {
    var grid = el('div', 'wtl-grid');
    items.forEach(function (it) {
      var c = el('button', 'wtl-card'); c.type = 'button';
      var pic = el('div', 'wtl-pic');
      if (it.thumb) { pic.style.backgroundImage = 'url("' + it.thumb + '")'; } else { pic.textContent = episodeOf(it.title || '') ? '📺' : '🎬'; }
      var b = badgeFor(it); if (b) { pic.appendChild(el('span', 'wtl-badge', b)); }
      var bar = el('div', 'wtl-bar'), fill = el('i'); fill.style.width = (it.dur ? Math.min(100, Math.round(100 * (it.pos || 0) / it.dur)) : 0) + '%'; bar.appendChild(fill); pic.appendChild(bar);
      var del = el('span', 'wtl-del', '✕'); del.title = 'Remove from history';
      del.addEventListener('click', function (e) {
        e.stopPropagation();
        if (!confirm('Remove ' + pretty(it.title) + ' from your history? (The file stays in Telegram.)')) { return; }
        it.gone = true; it.last = Date.now(); saveLocal(); render(); WT.send({ type: 'wx-lib-item', item: it }); saveRemoteSoon(3000);
      });
      pic.appendChild(del);
      c.appendChild(pic);
      c.appendChild(el('div', 'wtl-t', pretty(it.title || it.name || '')));
      var left = it.dur ? (it.dur - (it.pos || 0) < 90 ? 'Watched' : fmt(it.pos) + ' of ' + fmt(it.dur)) : '';
      c.appendChild(el('div', 'wtl-s', [left, when(it.last)].filter(Boolean).join(' · ')));
      c.addEventListener('click', function () { openItem(it); });
      grid.appendChild(c);
    });
    return grid;
  }

  // Buttons: dock (laptop), the "Load something" screen, and the phone ⋯ sheet (extras.js adds it).
  var dock = document.querySelector('.dock');
  if (dock) {
    var db = el('button', 'ctrl', '📚 Library'); db.type = 'button'; db.id = 'libBtn';
    db.addEventListener('click', openLib);
    var reacts = $('reacts'); dock.insertBefore(db, reacts || null);
  }
  var choices = document.querySelector('#empty .sourceChoices');
  var contBtn = null;
  if (choices) {
    var eb = el('button', 'load', '📚 Our library'); eb.type = 'button'; eb.id = 'libBtnEmpty';
    eb.addEventListener('click', openLib); choices.appendChild(eb);
    contBtn = el('button', 'wtl-btn wtl-cont'); contBtn.type = 'button'; contBtn.style.display = 'none';
    choices.parentNode.insertBefore(contBtn, choices.nextSibling);
    contBtn.addEventListener('click', function () { var it = visible()[0]; if (it) { openItem(it); } });
  }
  function renderContinue() {
    if (!contBtn) { return; }
    var it = visible().filter(function (x) { return !x.dur || x.dur - (x.pos || 0) >= 90; })[0];
    if (!it) { contBtn.style.display = 'none'; return; }
    contBtn.textContent = '▶ Continue ' + pretty(it.title || '');
    contBtn.appendChild(el('small', null, (it.dur ? fmt(it.pos) + ' of ' + fmt(it.dur) + ' · ' : '') + when(it.last)));
    contBtn.style.display = '';
  }
  window.WTL = { open: openLib, items: function () { return hist; }, state: function () { return tg; } };

  // ------------------------------------------------------------------ start
  async function boot(fromUser) {
    var c = await getConfig();
    if (!c.ok) { tg.state = 'noconfig'; render(); return; }
    if (!load('wt_tg_sess', '') && !fromUser) { tg.state = 'signedout'; render(); return; }
    try { await connect(); } catch (e) { tg.state = 'error'; tg.err = errText(e); render(); }
  }
  render();
  setTimeout(function () { boot(false); }, 1500);
})();
