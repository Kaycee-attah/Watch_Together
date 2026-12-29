/*
 * Watch Together — movie-night extras (served as /extras.js, loaded after the main page script).
 *
 *  • Subtitles from a file (.srt / .vtt / .ass / .ssa), shared with your partner automatically.
 *  • Subtitle timing (−1s / −0.1s / +0.1s / +1s), shared, instant; size per person.
 *  • Netflix-style controls: ⟲10 · play/pause · 10⟳ that fade after 3.5 s; double-tap left/right
 *    to skip ∓10 s (keeps adding up: −10s, −20s…).
 *  • Speed 0.5×–2×, shared.
 *  • Resume where you left off ("Resume at 1:02:11" for both of you).
 *  • Dialogue boost, ambient light in the black bars, picture-in-picture (per person).
 *
 * Only NEW message types are sent ("wx-…"); the main page relays them unchanged. If this file fails
 * to load, Watch Together works exactly as before.
 */
(function () {
  'use strict';
  var WT = window.WT;
  if (!WT || !WT.video) { return; }
  var video = WT.video;
  var screenEl = document.querySelector('.screen');
  var stageEl = WT.stage || document.querySelector('.stage');
  if (!screenEl || !stageEl) { return; }

  var ua = navigator.userAgent;
  var isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text != null) { e.textContent = text; }
    return e;
  }
  function store(key, val) { try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) {} }
  function load(key, def) { try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? def : v; } catch (e) { return def; } }
  function fmt(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    var two = function (n) { return (n < 10 ? '0' : '') + n; };
    return (h > 0 ? h + ':' + two(m) : m) + ':' + two(s);
  }
  function media() { return WT.media(); }
  function localVideo() { var m = media(); return m && m.kind === 'video' && !!video.src; }
  function partner() { return (WT.state && WT.state.peerName) || 'Your partner'; }
  function myName() { return (WT.state && WT.state.name) || 'You'; }

  // ---------------------------------------------------------------- styles
  var css = '' +
    '.wx-layer{position:absolute;left:0;right:0;top:0;bottom:64px;z-index:3;touch-action:manipulation;-webkit-tap-highlight-color:transparent;}' +
    '.wx-center{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:6;display:flex;align-items:center;gap:34px;transition:opacity .35s ease;}' +
    '.wx-center.wx-hide{opacity:0;pointer-events:none;transition:opacity .6s ease;}' +
    '.wx-cbtn{width:64px;height:64px;border-radius:50%;border:1px solid rgba(255,255,255,.18);background:rgba(21,18,29,.55);color:#fff;' +
      'backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:700;' +
      'cursor:pointer;padding:0;line-height:1;}' +
    '.wx-cbtn.wx-big{width:82px;height:82px;font-size:30px;}' +
    '.wx-cbtn:active{transform:scale(.95);}' +
    '.wx-cbtn small{display:block;font-size:10px;font-weight:600;opacity:.8;margin-top:2px;}' +
    '.wx-bubble{position:absolute;top:50%;transform:translateY(-50%);z-index:6;padding:12px 18px;border-radius:100px;background:rgba(21,18,29,.6);' +
      'color:#fff;font:600 17px system-ui,sans-serif;pointer-events:none;opacity:0;transition:opacity .25s ease;}' +
    '.wx-bubble.wx-on{opacity:1;}' +
    '.wx-bubble.wx-l{left:12%;} .wx-bubble.wx-r{right:12%;}' +
    '.wx-sub{position:absolute;left:6%;right:6%;bottom:13%;z-index:5;text-align:center;pointer-events:none;}' +
    '.wx-sub span{display:inline;background:rgba(0,0,0,.62);color:#fff;padding:.12em .45em;border-radius:.25em;line-height:1.45;' +
      'box-decoration-break:clone;-webkit-box-decoration-break:clone;text-shadow:0 1px 2px rgba(0,0,0,.8);font-family:system-ui,-apple-system,"Segoe UI",sans-serif;}' +
    '.wx-sub.wx-s0 span{font-size:clamp(13px,2.1vw,22px);} .wx-sub.wx-s1 span{font-size:clamp(15px,2.8vw,30px);} .wx-sub.wx-s2 span{font-size:clamp(18px,3.6vw,40px);}' +
    '.stage:fullscreen .wx-sub.wx-s0 span{font-size:2.2vw;} .stage:fullscreen .wx-sub.wx-s1 span{font-size:2.9vw;} .stage:fullscreen .wx-sub.wx-s2 span{font-size:3.7vw;}' +
    '.wx-chip{position:absolute;top:14px;left:50%;transform:translateX(-50%);z-index:9;display:flex;align-items:center;gap:8px;' +
      'background:rgba(21,18,29,.78);border:1px solid var(--line);border-radius:100px;padding:6px 6px 6px 14px;color:var(--ink);font-size:13px;' +
      'backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);white-space:nowrap;}' +
    '.wx-chip button{border:none;border-radius:100px;padding:7px 12px;font-weight:600;font-size:13px;color:#2a1a06;' +
      'background:linear-gradient(180deg,var(--lamp-soft),var(--lamp));}' +
    '.wx-chip button.wx-ghost{background:transparent;color:var(--muted);padding:7px 9px;}' +
    '.wx-toast{position:absolute;top:14px;left:50%;transform:translateX(-50%);z-index:9;background:rgba(21,18,29,.82);color:var(--ink);' +
      'border:1px solid var(--line);border-radius:100px;padding:8px 16px;font-size:13px;pointer-events:none;opacity:0;transition:opacity .3s ease;max-width:90%;' +
      'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
    '.wx-toast.wx-on{opacity:1;}' +
    '.wx-glow{position:absolute;inset:0;width:100%;height:100%;z-index:0;filter:blur(38px) saturate(1.5);opacity:.75;transform:scale(1.15);pointer-events:none;display:none;}' +
    '.screen.wx-ambient .wx-glow{display:block;}' +
    '.screen.wx-ambient #video{background:transparent !important;position:relative;z-index:1;}' +
    '.wx-panel{position:absolute;top:12px;right:12px;bottom:12px;width:330px;max-width:calc(100% - 24px);z-index:28;overflow-y:auto;' +
      'background:rgba(21,18,29,.9);border:1px solid var(--line);border-radius:18px;padding:16px 16px 20px;color:var(--ink);' +
      'backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);box-shadow:0 20px 60px -20px rgba(0,0,0,.7);font-size:14px;}' +
    '.wx-panel.wx-closed{display:none;}' +
    '.wx-panel h3{font-family:var(--serif);font-weight:500;font-size:18px;margin:0;}' +
    '.wx-panel h4{font-size:11px;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin:18px 0 8px;font-weight:700;}' +
    '.wx-head{display:flex;align-items:center;justify-content:space-between;}' +
    '.wx-head button{background:none;border:none;color:var(--muted);font-size:20px;}' +
    '.wx-row{display:flex;flex-wrap:wrap;gap:6px;align-items:center;}' +
    '.wx-pill{border:1px solid var(--line);background:var(--panel-2);color:var(--ink);border-radius:100px;padding:8px 12px;font-size:13px;cursor:pointer;}' +
    '.wx-pill.wx-sel{background:linear-gradient(180deg,var(--lamp-soft),var(--lamp));color:#2a1a06;border-color:transparent;font-weight:600;}' +
    '.wx-pill[disabled]{opacity:.4;cursor:default;}' +
    '.wx-note{color:var(--muted);font-size:12px;line-height:1.5;margin:6px 0 0;}' +
    '.wx-offset{font-family:var(--serif);font-size:20px;color:var(--lamp-soft);min-width:70px;}' +
    '.wx-file{display:inline-block;}' +
    '@media (max-width:620px){.wx-cbtn{width:54px;height:54px;font-size:13px;}.wx-cbtn.wx-big{width:68px;height:68px;font-size:26px;}.wx-center{gap:24px;}' +
      '.wx-panel{position:fixed;top:auto;left:8px;right:8px;bottom:8px;width:auto;max-height:72vh;}}';
  var styleEl = document.createElement('style');
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  // ---------------------------------------------------------------- DOM
  var glow = el('canvas', 'wx-glow');
  glow.width = 32; glow.height = 18;
  screenEl.insertBefore(glow, screenEl.firstChild);

  var layer = el('div', 'wx-layer');
  var subBox = el('div', 'wx-sub wx-s1');
  var center = el('div', 'wx-center wx-hide');
  var back = el('button', 'wx-cbtn'); back.type = 'button'; back.innerHTML = '⟲<small>10</small>'; back.title = 'Back 10 seconds';
  var playBtn = el('button', 'wx-cbtn wx-big', '▶'); playBtn.type = 'button'; playBtn.title = 'Play / pause';
  var fwd = el('button', 'wx-cbtn'); fwd.type = 'button'; fwd.innerHTML = '⟳<small>10</small>'; fwd.title = 'Forward 10 seconds';
  center.appendChild(back); center.appendChild(playBtn); center.appendChild(fwd);
  var bubL = el('div', 'wx-bubble wx-l'), bubR = el('div', 'wx-bubble wx-r');
  var chip = el('div', 'wx-chip'); chip.style.display = 'none';
  var toastEl = el('div', 'wx-toast');
  [layer, subBox, center, bubL, bubR, chip, toastEl].forEach(function (n) { screenEl.appendChild(n); });

  // ---------------------------------------------------------------- toast
  var toastTimer = null;
  function toast(text) {
    toastEl.textContent = text;
    toastEl.classList.add('wx-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('wx-on'); }, 3200);
  }

  // ---------------------------------------------------------------- show / hide
  function refreshVisibility() {
    var on = localVideo();
    layer.style.display = on ? '' : 'none';
    center.style.display = on ? '' : 'none';
    subBox.style.display = (on && subsOn) ? '' : 'none';
    if (!on) { glow.getContext('2d').clearRect(0, 0, glow.width, glow.height); }
    playBtn.textContent = video.paused ? '▶' : '❚❚';
  }
  var hideTimer = null;
  var panelOpen = false;
  function showControls() {
    if (!localVideo()) { return; }
    center.classList.remove('wx-hide');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () {
      if (!video.paused && !panelOpen) { center.classList.add('wx-hide'); }
    }, 3500);
  }
  function hideControls() { clearTimeout(hideTimer); if (!video.paused && !panelOpen) { center.classList.add('wx-hide'); } }
  screenEl.addEventListener('mousemove', function () { if (!coarse) { showControls(); } }, { passive: true });
  video.addEventListener('play', function () { refreshVisibility(); showControls(); });
  video.addEventListener('pause', function () { refreshVisibility(); center.classList.remove('wx-hide'); clearTimeout(hideTimer); });
  video.addEventListener('loadedmetadata', function () { refreshVisibility(); center.classList.remove('wx-hide'); showControls(); });
  video.addEventListener('emptied', refreshVisibility);
  setInterval(refreshVisibility, 1000); // cheap: catches switching to YouTube and back

  // ---------------------------------------------------------------- seeking
  function seekBy(delta) {
    var m = media();
    if (!m || !m.isReady()) { return; }
    var d = m.getDuration();
    var t = Math.max(0, m.getTime() + delta);
    if (isFinite(d)) { t = Math.min(t, Math.max(0, d - 0.5)); }
    m.setTime(t); // a native <video> broadcasts its own 'seeked' to your partner
    if (m.kind === 'youtube' && WT.sendControl) { WT.sendControl('seek'); }
  }
  function togglePlay() {
    var m = media();
    if (!m || !m.isReady()) { return; }
    if (m.isPaused()) { var p = m.play(); if (p && p.catch) { p.catch(function () {}); } } else { m.pause(); }
  }
  back.addEventListener('click', function (e) { e.stopPropagation(); seekBy(-10); showControls(); });
  fwd.addEventListener('click', function (e) { e.stopPropagation(); seekBy(10); showControls(); });
  playBtn.addEventListener('click', function (e) { e.stopPropagation(); togglePlay(); showControls(); });

  // Double-tap left/right half: ∓10 s, and every further tap on that side within a moment adds 10 more.
  var bubbleTotal = 0, bubbleSide = 0, bubbleTimer = null;
  function bubble(side) {
    if (side !== bubbleSide) { bubbleTotal = 0; }
    bubbleSide = side;
    bubbleTotal += 10;
    var b = side < 0 ? bubL : bubR, other = side < 0 ? bubR : bubL;
    other.classList.remove('wx-on');
    b.textContent = (side < 0 ? '⟲ −' : '⟳ +') + bubbleTotal + 's';
    b.classList.add('wx-on');
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(function () { b.classList.remove('wx-on'); bubbleTotal = 0; bubbleSide = 0; }, 800);
  }
  var lastTapAt = 0, lastTapSide = 0, singleTimer = null, streakUntil = 0;
  layer.addEventListener('pointerup', function (e) {
    if (e.button && e.button !== 0) { return; }
    var r = layer.getBoundingClientRect();
    var side = (e.clientX - r.left) < r.width / 2 ? -1 : 1;
    var now = Date.now();
    var isDouble = (now - lastTapAt < 320 && side === lastTapSide) || (now < streakUntil && side === bubbleSide);
    lastTapAt = now; lastTapSide = side;
    if (isDouble) {
      clearTimeout(singleTimer);
      seekBy(side * 10);
      bubble(side);
      streakUntil = now + 700;
      lastTapAt = 0;
      return;
    }
    var mouse = e.pointerType === 'mouse';
    clearTimeout(singleTimer);
    singleTimer = setTimeout(function () {
      if (mouse) { togglePlay(); showControls(); }
      else if (center.classList.contains('wx-hide')) { showControls(); }
      else { hideControls(); }
    }, 300);
  });
  layer.addEventListener('dblclick', function (e) { e.preventDefault(); });

  // ---------------------------------------------------------------- subtitles
  var cues = [];        // [{s: ms, e: ms, t: text}]
  var subName = null;
  var offsetMs = 0;     // + = subtitles later
  var subsOn = true;
  var subSize = load('wx_subSize', 1);
  var fileKey = null;   // name|size of the local file
  var nativeTrack = null; // iPhone native fullscreen shows these instead of the overlay

  function decode(buf) {
    var bytes = new Uint8Array(buf);
    if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) { return new TextDecoder('utf-16le').decode(bytes); }
    if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) { return new TextDecoder('utf-16be').decode(bytes); }
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch (e) { return new TextDecoder('windows-1252').decode(bytes); }
  }

  function toMs(h, m, s, frac) {
    var f = String(frac || '0');
    var ms = f.length === 1 ? +f * 100 : (f.length === 2 ? +f * 10 : +f.slice(0, 3));
    return ((+h || 0) * 3600 + (+m) * 60 + (+s)) * 1000 + ms;
  }

  function cleanText(t) {
    return t.replace(/\{\\[^}]*\}/g, '')        // ASS override tags
      .replace(/\\N/gi, '\n').replace(/\\h/g, ' ')
      .replace(/<[^>]+>/g, '')                   // <i>, <font …>, VTT voice tags
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
      .split('\n').map(function (l) { return l.trim(); }).filter(function (l) { return l; }).join('\n');
  }

  function parseSubs(text) {
    var out = [];
    text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    if (/^\s*\[Script Info\]/i.test(text) || /^Dialogue:/m.test(text)) {
      var format = null;
      text.split('\n').forEach(function (line) {
        if (/^Format:/i.test(line) && format === null && /Start/i.test(line) && /Text/i.test(line)) {
          // the [Events] Format line (the first one with Start and Text)
          format = line.slice(7).split(',').map(function (x) { return x.trim().toLowerCase(); });
          return;
        }
        if (!/^Dialogue:/i.test(line)) { return; }
        var f = format || ['layer', 'start', 'end', 'style', 'name', 'marginl', 'marginr', 'marginv', 'effect', 'text'];
        var parts = line.slice(9).split(',');
        var ti = f.indexOf('text');
        var vals = parts.slice(0, ti).concat([parts.slice(ti).join(',')]);
        var st = vals[f.indexOf('start')], en = vals[f.indexOf('end')];
        var a = /(\d+):(\d{2}):(\d{2})[.,](\d+)/.exec(st || ''), b = /(\d+):(\d{2}):(\d{2})[.,](\d+)/.exec(en || '');
        var tx = cleanText(vals[ti] || '');
        if (a && b && tx) { out.push({ s: toMs(a[1], a[2], a[3], a[4]), e: toMs(b[1], b[2], b[3], b[4]), t: tx }); }
      });
    } else {
      var re = /(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})\s*-->\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})[,.](\d{1,3})[^\n]*\n([\s\S]*?)(?=\n\s*\n|$)/g;
      var m;
      while ((m = re.exec(text)) !== null) {
        var tx2 = cleanText(m[9].replace(/\n\d+\s*$/, ''));
        if (tx2) { out.push({ s: toMs(m[1], m[2], m[3], m[4]), e: toMs(m[5], m[6], m[7], m[8]), t: tx2 }); }
      }
    }
    out.sort(function (x, y) { return x.s - y.s; });
    return out;
  }

  // Latest cue that has started, if it hasn't ended (binary search; cheap at 10 Hz).
  function activeText(ms) {
    var lo = 0, hi = cues.length - 1, idx = -1;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (cues[mid].s <= ms) { idx = mid; lo = mid + 1; } else { hi = mid - 1; } }
    if (idx < 0) { return null; }
    var lines = [];
    for (var i = idx; i >= 0 && i > idx - 4; i--) { if (cues[i].e > ms && cues[i].s <= ms) { lines.unshift(cues[i].t); } }
    return lines.length ? lines.join('\n') : null;
  }

  var shown = null;
  function renderSub() {
    var txt = (subsOn && cues.length && localVideo()) ? activeText(video.currentTime * 1000 - offsetMs) : null;
    if (txt === shown) { return; }
    shown = txt;
    subBox.textContent = '';
    if (!txt) { return; }
    txt.split('\n').forEach(function (line, i) {
      if (i > 0) { subBox.appendChild(document.createElement('br')); }
      subBox.appendChild(el('span', null, line));
    });
  }
  setInterval(renderSub, 100);

  function applySize() {
    subBox.classList.remove('wx-s0', 'wx-s1', 'wx-s2');
    subBox.classList.add('wx-s' + subSize);
  }
  applySize();

  // iPhone: Apple's own fullscreen player can't show page overlays, so the cues also go in a native track.
  function rebuildNativeTrack() {
    if (!isIOS || !window.VTTCue) { return; }
    try {
      if (!nativeTrack) { nativeTrack = video.addTextTrack('subtitles', 'Subtitles', 'en'); nativeTrack.mode = 'hidden'; }
      var old = nativeTrack.cues ? Array.prototype.slice.call(nativeTrack.cues) : [];
      old.forEach(function (c) { nativeTrack.removeCue(c); });
      cues.forEach(function (c) {
        var s = (c.s + offsetMs) / 1000, e = (c.e + offsetMs) / 1000;
        if (e > 0) { nativeTrack.addCue(new VTTCue(Math.max(0, s), e, c.t)); }
      });
    } catch (e) {}
  }
  video.addEventListener('webkitbeginfullscreen', function () { if (nativeTrack && subsOn) { nativeTrack.mode = 'showing'; } });
  video.addEventListener('webkitendfullscreen', function () { if (nativeTrack) { nativeTrack.mode = 'hidden'; } });

  function setSubs(text, name, fromPartner) {
    var parsed = parseSubs(text);
    if (!parsed.length) { toast('That file has no subtitles Watch Together can read'); return false; }
    cues = parsed; subName = name; subsOn = true; shown = undefined;
    rebuildNativeTrack();
    refreshVisibility(); renderSub(); updatePanel();
    if (fileKey) { store('wx_sub_' + fileKey, { name: name, text: text.length < 1500000 ? text : null }); }
    if (!fromPartner) {
      shareSubs(text);
      toast('Subtitles on: ' + name);
    } else {
      toast(partner() + ' added subtitles: ' + name);
    }
    return true;
  }

  var lastSubText = null;
  function shareSubs(text) {
    lastSubText = text;
    if (text.length > 900000) { toast('Subtitle file is too big to share; ' + partner() + ' needs to load it too'); return; }
    WT.send({ type: 'wx-subs', name: subName, text: text, offset: offsetMs });
  }

  function setOffset(ms, fromPartner) {
    offsetMs = Math.round(ms);
    shown = undefined; renderSub(); rebuildNativeTrack(); updatePanel();
    if (fileKey) { store('wx_off_' + fileKey, offsetMs); }
    if (!fromPartner) { WT.send({ type: 'wx-suboffset', ms: offsetMs }); }
  }

  // ---------------------------------------------------------------- speed (shared)
  var rate = 1;
  function setSpeed(r, fromPartner) {
    rate = r;
    if (localVideo()) { video.playbackRate = r; }
    updatePanel();
    if (!fromPartner) { WT.send({ type: 'wx-rate', rate: r }); }
    else { toast(partner() + ' set the speed to ' + r + '×'); }
  }
  video.addEventListener('loadedmetadata', function () { if (rate !== 1) { video.playbackRate = rate; } });

  // ---------------------------------------------------------------- resume
  var positions = load('wx_pos', {});
  var resumeShownFor = null;
  setInterval(function () {
    if (!fileKey || !localVideo() || video.paused) { return; }
    savePos();
  }, 5000);
  video.addEventListener('pause', function () { if (fileKey && localVideo()) { savePos(); } });
  function savePos() {
    var d = video.duration, t = video.currentTime;
    if (!isFinite(d) || d <= 0) { return; }
    if (t > d - 90) { delete positions[fileKey]; } // finished
    else if (t > 15) { positions[fileKey] = { t: t, at: Date.now() }; }
    var keys = Object.keys(positions);
    if (keys.length > 60) { keys.sort(function (a, b) { return positions[a].at - positions[b].at; }).slice(0, keys.length - 60).forEach(function (k) { delete positions[k]; }); }
    store('wx_pos', positions);
  }
  function offerResume() {
    var p = fileKey && positions[fileKey];
    if (!p || resumeShownFor === fileKey) { return; }
    var d = video.duration;
    // Your partner may already be mid-movie (the page asks them where to be): only offer it if we're still at the start.
    setTimeout(function () {
      if (!localVideo() || video.currentTime > 5) { return; }
      if (isFinite(d) && p.t > d - 60) { return; }
      resumeShownFor = fileKey;
      chip.textContent = '';
      chip.appendChild(el('span', null, 'You stopped at ' + fmt(p.t)));
      var go = el('button', null, 'Resume for both'); go.type = 'button';
      var no = el('button', 'wx-ghost', '✕'); no.type = 'button';
      go.addEventListener('click', function () { video.currentTime = p.t; chip.style.display = 'none'; });
      no.addEventListener('click', function () { chip.style.display = 'none'; });
      chip.appendChild(go); chip.appendChild(no);
      chip.style.display = 'flex';
      setTimeout(function () { chip.style.display = 'none'; }, 20000);
    }, 1800);
  }

  // ---------------------------------------------------------------- a new local file
  function onFile(e) {
    var f = e.target.files && e.target.files[0];
    if (!f) { return; }
    fileKey = f.name + '|' + f.size;
    resumeShownFor = null;
    // Same movie as last time: its subtitles and timing come back (and go to your partner).
    var saved = load('wx_sub_' + fileKey, null);
    cues = []; subName = null; shown = undefined; offsetMs = load('wx_off_' + fileKey, 0);
    if (saved && saved.text) {
      setTimeout(function () { setSubs(saved.text, saved.name || 'subtitles', false); WT.send({ type: 'wx-suboffset', ms: offsetMs }); }, 600);
    } else if (pendingPartnerSubs) {
      var ps = pendingPartnerSubs; pendingPartnerSubs = null;
      setTimeout(function () { offsetMs = ps.offset || 0; setSubs(ps.text, ps.name, true); }, 300);
    }
    rebuildNativeTrack(); updatePanel();
    video.addEventListener('loadedmetadata', function once() { video.removeEventListener('loadedmetadata', once); offerResume(); });
  }
  ['file', 'file2'].forEach(function (id) { var i = $(id); if (i) { i.addEventListener('change', onFile); } });

  // ---------------------------------------------------------------- messages from your partner
  var pendingPartnerSubs = null;
  window.WTX = {
    baseRate: function () { return rate; },
    onMessage: function (msg) {
      switch (msg.type) {
        case 'wx-subs':
          if (typeof msg.text !== 'string') { return; }
          lastSubText = msg.text;
          if (!localVideo()) { pendingPartnerSubs = { text: msg.text, name: msg.name || 'subtitles', offset: msg.offset || 0 }; toast(partner() + ' added subtitles — they\'ll show once your movie is loaded'); return; }
          offsetMs = +msg.offset || 0;
          setSubs(msg.text, msg.name || 'subtitles', true);
          break;
        case 'wx-suboffset':
          if (isFinite(+msg.ms)) { setOffset(+msg.ms, true); toast(partner() + ' moved the subtitles: ' + offsetLabel()); }
          break;
        case 'wx-rate':
          var r = +msg.rate;
          if (r >= 0.25 && r <= 3) { setSpeed(r, true); }
          break;
        case 'peer-joined':
          // Bring a (re)joining partner up to date with what's shared.
          setTimeout(function () {
            if (lastSubText && cues.length) { WT.send({ type: 'wx-subs', name: subName, text: lastSubText, offset: offsetMs }); }
            if (rate !== 1) { WT.send({ type: 'wx-rate', rate: rate }); }
          }, 1500);
          break;
      }
    }
  };

  // ---------------------------------------------------------------- dialogue boost (per person)
  var audio = null, boostOn = false;
  function setBoost(on) {
    try {
      if (!audio) {
        var Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) { toast('This browser can\'t do dialogue boost'); return; }
        var ctx = new Ctx();
        var src = ctx.createMediaElementSource(video);
        var comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -26; comp.knee.value = 24; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.25;
        var voice = ctx.createBiquadFilter(); voice.type = 'peaking'; voice.frequency.value = 2400; voice.Q.value = 0.9; voice.gain.value = 5;
        var lowcut = ctx.createBiquadFilter(); lowcut.type = 'lowshelf'; lowcut.frequency.value = 160; lowcut.gain.value = -4;
        var gain = ctx.createGain(); gain.gain.value = 1.7;
        comp.connect(voice); voice.connect(lowcut); lowcut.connect(gain); gain.connect(ctx.destination);
        audio = { ctx: ctx, src: src, chainIn: comp };
      }
      audio.ctx.resume();
      audio.src.disconnect();
      audio.src.connect(on ? audio.chainIn : audio.ctx.destination);
      boostOn = on;
      updatePanel();
      toast(on ? 'Dialogue boost on: quiet voices louder, loud bangs softer' : 'Dialogue boost off');
    } catch (e) { toast('Dialogue boost isn\'t available here'); }
  }

  // ---------------------------------------------------------------- ambient light (per person, local files)
  var ambientOn = !coarse && load('wx_ambient', true);
  var gctx = glow.getContext('2d');
  function ambientTick() {
    var on = ambientOn && localVideo() && video.readyState >= 2 && !document.hidden;
    screenEl.classList.toggle('wx-ambient', !!on);
    if (!on) { return; }
    try { gctx.drawImage(video, 0, 0, glow.width, glow.height); } catch (e) { ambientOn = false; screenEl.classList.remove('wx-ambient'); }
  }
  setInterval(function () { if (!video.paused || !screenEl.classList.contains('wx-ambient')) { ambientTick(); } }, 120);
  video.addEventListener('seeked', ambientTick);

  // ---------------------------------------------------------------- picture-in-picture
  function pipSupported() {
    return (document.pictureInPictureEnabled && video.requestPictureInPicture) ||
      (typeof video.webkitSupportsPresentationMode === 'function' && video.webkitSupportsPresentationMode('picture-in-picture'));
  }
  function togglePip() {
    try {
      if (document.pictureInPictureElement) { document.exitPictureInPicture(); return; }
      if (video.requestPictureInPicture) { video.requestPictureInPicture().catch(function () { toast('Picture-in-picture was blocked'); }); return; }
      if (video.webkitSetPresentationMode) {
        video.webkitSetPresentationMode(video.webkitPresentationMode === 'picture-in-picture' ? 'inline' : 'picture-in-picture');
      }
    } catch (e) { toast('Picture-in-picture isn\'t available here'); }
  }

  // ---------------------------------------------------------------- the 🎬 Movie panel
  var panel = el('div', 'wx-panel wx-closed');
  stageEl.appendChild(panel);
  function offsetLabel() {
    if (!offsetMs) { return 'in sync'; }
    return (offsetMs > 0 ? '+' : '−') + (Math.abs(offsetMs) / 1000).toFixed(1) + 's ' + (offsetMs > 0 ? 'later' : 'earlier');
  }
  function pill(label, sel, onClick, disabled) {
    var b = el('button', 'wx-pill' + (sel ? ' wx-sel' : ''), label);
    b.type = 'button';
    if (disabled) { b.disabled = true; }
    b.addEventListener('click', function (e) { e.stopPropagation(); onClick(); });
    return b;
  }
  function section(title) { panel.appendChild(el('h4', null, title)); }
  function row() { var r = el('div', 'wx-row'); panel.appendChild(r); return r; }
  function note(t) { panel.appendChild(el('p', 'wx-note', t)); }

  var subInput = document.createElement('input');
  subInput.type = 'file';
  if (!isIOS) { subInput.accept = '.srt,.vtt,.ass,.ssa,.sub,.txt'; } // iPhone greys out .srt if it's filtered
  subInput.style.display = 'none';
  document.body.appendChild(subInput);
  subInput.addEventListener('change', function () {
    var f = subInput.files && subInput.files[0];
    subInput.value = '';
    if (!f) { return; }
    if (!localVideo()) { toast('Load the movie first, then its subtitles'); return; }
    f.arrayBuffer().then(function (buf) { offsetMs = 0; setSubs(decode(buf), f.name, false); setOffset(0, false); });
  });

  function updatePanel() {
    if (!panelOpen) { return; }
    panel.textContent = '';
    var head = el('div', 'wx-head');
    head.appendChild(el('h3', null, 'Movie'));
    var close = el('button', null, '✕'); close.type = 'button';
    close.addEventListener('click', function () { openPanel(false); });
    head.appendChild(close);
    panel.appendChild(head);
    var vid = localVideo();
    if (!vid) { note('Load a movie file first. (Subtitles, timing and speed work with movie files, not YouTube.)'); }

    section('Subtitles');
    var r1 = row();
    r1.appendChild(pill(cues.length ? 'Load another file' : 'Load subtitle file (.srt)', false, function () { subInput.click(); }, !vid));
    if (cues.length) {
      r1.appendChild(pill(subsOn ? 'On' : 'Off', subsOn, function () {
        subsOn = !subsOn; shown = undefined; renderSub(); refreshVisibility();
        if (nativeTrack) { nativeTrack.mode = 'hidden'; }
        updatePanel();
      }));
      note(subName + ' · ' + cues.length + ' lines · shared with ' + partner().replace('Your partner', 'your partner'));
    } else {
      note('Whoever loads a subtitle file, it appears for both of you.');
    }

    section('Subtitle timing (for both of you)');
    var r2 = row();
    r2.appendChild(el('span', 'wx-offset', offsetLabel()));
    [[-1000, '−1s'], [-100, '−0.1s'], [100, '+0.1s'], [1000, '+1s']].forEach(function (x) {
      r2.appendChild(pill(x[1], false, function () { setOffset(offsetMs + x[0], false); }, !cues.length));
    });
    r2.appendChild(pill('Reset', false, function () { setOffset(0, false); }, !cues.length || !offsetMs));
    note('Subtitles too early? Press +. Too late? Press −.');

    section('Subtitle size (just you)');
    var r3 = row();
    ['Small', 'Medium', 'Large'].forEach(function (l, i) {
      r3.appendChild(pill(l, subSize === i, function () { subSize = i; store('wx_subSize', i); applySize(); updatePanel(); }));
    });

    section('Speed (for both of you)');
    var r4 = row();
    [0.5, 0.75, 1, 1.25, 1.5, 2].forEach(function (r) {
      r4.appendChild(pill(r + '×', rate === r, function () { setSpeed(r, false); }, !vid));
    });

    section('Sound & picture (just you)');
    var r5 = row();
    r5.appendChild(pill(boostOn ? 'Dialogue boost: on' : 'Dialogue boost: off', boostOn, function () { setBoost(!boostOn); }, !vid));
    if (!coarse) {
      r5.appendChild(pill(ambientOn ? 'Ambient light: on' : 'Ambient light: off', ambientOn, function () {
        ambientOn = !ambientOn; store('wx_ambient', ambientOn); ambientTick(); updatePanel();
      }));
    }
    if (pipSupported()) { r5.appendChild(pill('Picture-in-picture', false, togglePip, !vid)); }
    note('Ambient light colours the black bars with the picture\'s edges. Picture-in-picture shows the movie without subtitles.');

    section('Shortcuts');
    note(coarse ? 'Double-tap the left or right side to skip 10 s (keep tapping to skip more). Tap once to show the buttons.'
      : 'Double-click left/right side: ∓10 s · click: play/pause · ← → arrows: ∓10 s · F: fullscreen · V: hide cams');
  }
  function openPanel(open) {
    panelOpen = open;
    panel.classList.toggle('wx-closed', !open);
    if (open) { updatePanel(); center.classList.remove('wx-hide'); } else { showControls(); }
  }

  // "🎬 Movie" next to the existing buttons (normal dock and fullscreen bar).
  function addButton(container, cls) {
    if (!container) { return; }
    var b = el('button', cls, '🎬 Movie');
    b.type = 'button';
    b.addEventListener('click', function (e) { e.stopPropagation(); openPanel(!panelOpen); });
    var reacts = container.querySelector('.reacts');
    container.insertBefore(b, reacts || null);
  }
  addButton(document.querySelector('.dock'), 'ctrl primary');
  addButton($('fsBar'), 'ctrl');

  refreshVisibility();
})();
