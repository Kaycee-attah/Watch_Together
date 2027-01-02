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
    '.wx-center{pointer-events:none;} .wx-center .wx-cbtn{pointer-events:auto;} .wx-center.wx-hide .wx-cbtn{pointer-events:none;}' +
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
    '.wx-banner{position:absolute;top:14px;left:50%;transform:translate(-50%,-8px);z-index:40;display:flex;align-items:center;gap:10px;max-width:calc(100% - 28px);padding:10px 12px 10px 14px;border-radius:14px;background:rgba(150,28,28,.92);color:#fff;font-size:15px;font-weight:600;box-shadow:0 8px 30px rgba(0,0,0,.5);opacity:0;pointer-events:none;transition:opacity .25s,transform .25s;}' +
    '.wx-banner.wx-on{opacity:1;pointer-events:auto;transform:translate(-50%,0);}' +
    '.wx-banner.wx-ok{background:rgba(30,120,60,.92);}' +
    '.chatHead span{display:flex;flex-direction:column;}' +
    '.wx-chatstatus{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;font-size:11.5px;color:var(--muted);margin-top:3px;font-weight:500;}' +
    '.wx-chatstatus:empty{display:none;}' +
    '.wx-chatstatus.wx-here{color:#67d98b;} .wx-chatstatus.wx-typing{color:var(--lamp-soft);font-style:italic;}' +
    '.wx-receipt{font-size:10.5px;color:var(--muted);margin-top:3px;} .wx-receipt.wx-seen{color:#67d98b;}' +
    '.wx-msgpop{position:absolute;left:14px;bottom:76px;z-index:27;max-width:min(360px,70%);padding:9px 14px;border-radius:14px 14px 14px 4px;background:rgba(21,18,29,.92);border:1px solid rgba(243,181,106,.45);color:var(--ink);font-size:14px;line-height:1.35;box-shadow:0 10px 30px rgba(0,0,0,.45);opacity:0;transform:translateY(8px);pointer-events:none;transition:opacity .25s,transform .25s;cursor:pointer;overflow-wrap:anywhere;}' +
    '.wx-msgpop.wx-on{opacity:1;transform:none;pointer-events:auto;}' +
    '.wx-msgpop.wx-typingpop{font-style:italic;color:var(--muted);}' +
    '.wx-bar{position:absolute;left:0;right:0;bottom:0;z-index:6;display:flex;align-items:center;gap:10px;padding:8px 12px 10px;background:linear-gradient(transparent,rgba(0,0,0,.65));color:#fff;font:600 12px system-ui,-apple-system,sans-serif;transition:opacity .35s ease;touch-action:none;}' +
    '.stage.wx-ui-off .wx-bar{opacity:0;pointer-events:none;}' +
    '.wx-track{position:relative;flex:1;height:30px;cursor:pointer;}' +
    '.wx-track:before{content:"";position:absolute;left:0;right:0;top:13px;height:4px;border-radius:4px;background:rgba(255,255,255,.25);}' +
    '.wx-buf,.wx-fill{position:absolute;left:0;top:13px;height:4px;border-radius:4px;}' +
    '.wx-buf{background:rgba(255,255,255,.4);} .wx-fill{background:var(--lamp);}' +
    '.wx-knob{position:absolute;top:7px;width:16px;height:16px;margin-left:-8px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.5);}' +
    '.wx-bt{min-width:40px;text-align:center;font-variant-numeric:tabular-nums;}' +
    '.wx-bfs{background:none;border:0;color:#fff;font-size:18px;padding:4px 6px;}' +
    '.stage.wx-pfs .wx-bar{bottom:50px;}' +
    '.stage:not(.wx-ui-off) .screen.wx-hasbar .wx-sub{bottom:58px;}' +
    '.stage.wx-pfs:not(.wx-ui-off) .screen.wx-hasbar .wx-sub{bottom:104px;}' +
    '.wx-brb{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:30;display:none;flex-direction:column;align-items:center;gap:14px;padding:22px 28px;border-radius:20px;background:rgba(21,18,29,.9);border:1px solid var(--line);color:var(--ink);font-size:17px;text-align:center;max-width:86%;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);box-shadow:0 20px 60px -20px rgba(0,0,0,.7);}' +
    '.wx-brb.wx-on{display:flex;}' +
    '.wx-brb button{border:none;border-radius:100px;padding:10px 20px;font-weight:600;font-size:15px;color:#2a1a06;background:linear-gradient(180deg,var(--lamp-soft),var(--lamp));}' +
    '#remoteWrap{width:var(--wx-cam-w,176px) !important;transition:width .25s ease;}' +
    '#remoteWrap video{object-fit:contain;background:#000;}' +
    '#tap{z-index:20;}' +
    '#remoteWrap.wx-talk{box-shadow:0 0 0 3px #3ddc84,0 0 18px rgba(61,220,132,.55) !important;}' +
    '.wx-live{box-shadow:0 0 0 3px #3ddc84 !important;}' +
    '.wx-micbadge{display:none;position:absolute;right:6px;bottom:6px;z-index:3;width:26px;height:26px;border-radius:50%;background:rgba(150,28,28,.85);font-size:13px;line-height:26px;text-align:center;}' +
    '#remoteWrap.wx-micoff .wx-micbadge{display:block;}' +
    '.wx-hearbtn{position:absolute;top:6px;right:6px;z-index:3;height:30px;padding:0 8px;border-radius:15px;border:0;background:rgba(0,0,0,.55);color:#fff;font-size:13px;cursor:pointer;opacity:0;transition:opacity .2s;}' +
    '#remoteWrap:hover .wx-hearbtn{opacity:1;}' +
    'html.wx-phone .wx-hearbtn,#remoteWrap.wx-camoff .wx-hearbtn{display:none;}' +
    '.wx-hearpill{position:absolute;left:50%;top:40%;transform:translate(-50%,-50%);z-index:41;display:none;border:0;border-radius:100px;padding:14px 24px;font-size:17px;font-weight:700;color:#2a1a06;background:linear-gradient(180deg,var(--lamp-soft),var(--lamp));box-shadow:0 8px 30px rgba(0,0,0,.5);cursor:pointer;}' +
    '.wx-hearpill.wx-on{display:block;}' +
    '.wx-hnote{top:auto;bottom:120px;background:rgba(40,60,130,.95);font-size:14px;line-height:1.4;}' +
    '.wx-camsize{position:absolute;top:6px;left:6px;z-index:3;width:30px;height:30px;border-radius:50%;border:0;background:rgba(0,0,0,.55);color:#fff;font-size:15px;line-height:30px;padding:0;cursor:pointer;}' +
    /* ---------- phone layout (phones only; laptops unchanged) ---------- */
    'html.wx-phone .dock{display:none !important;}' +
    'html.wx-phone .themeToggle{display:none !important;}' +
    'html.wx-phone .stage:not(.wx-pfs){place-items:start center;align-content:start;padding:8px;}' +
    'html.wx-phone .stage.wx-pfs .warnBar{top:58px;left:max(8px,env(safe-area-inset-left));right:auto;max-width:62%;border-radius:12px;font-size:12px;padding:6px 10px;border:1px solid rgba(232,127,149,.45);background:rgba(40,20,30,.88);}' +
    'html.wx-phone .titleCard{display:none !important;}' +
    'html.wx-phone .warnBar{font-size:12px;padding:6px 10px;line-height:1.3;}' +
    'html.wx-phone .stage:not(.wx-pfs) > .wx-mbar{position:static;justify-content:center;margin:10px auto 0;opacity:1 !important;pointer-events:auto !important;}' +
    '#remoteWrap.wx-camoff{aspect-ratio:1 !important;width:96px !important;}' +
    'html.wx-phone #remoteWrap.wx-camoff{width:72px !important;}' +
    '#remoteWrap.wx-camoff .wx-camsize{display:none;}' +
    'html.wx-phone .topbar .invite,html.wx-phone .together{display:none !important;}' +
    'html.wx-phone .topbar{padding:8px 12px;gap:10px;}' +
    'html.wx-phone #localWrap{display:none;}' +
    'html.wx-phone.wx-selfview #localWrap,html.wx-phone .stage.wx-selfflash #localWrap{display:block;}' +
    'html.wx-phone .stage.wx-pfs .fsBar{display:none !important;}' +
    'html.wx-phone .stage.wx-pfs{touch-action:manipulation;}' +
    '.wx-mbar{position:absolute;top:8px;left:max(8px,env(safe-area-inset-left));z-index:8;display:flex;gap:8px;transition:opacity .35s ease;}' +
    '.stage.wx-ui-off:not(.wx-nomovie) .wx-mbar{opacity:0;pointer-events:none;}' +
    '.wx-mbtn{position:relative;width:42px;height:42px;border-radius:50%;border:0;background:rgba(0,0,0,.55);color:#fff;font-size:19px;line-height:42px;padding:0;text-align:center;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);}' +
    '.wx-mbtn.wx-off{background:rgba(150,28,28,.75);}' +
    '.wx-mbadge{position:absolute;top:-3px;right:-3px;min-width:17px;height:17px;padding:0 4px;border-radius:9px;background:var(--rose);color:#2a1a06;font-size:10px;font-weight:700;line-height:17px;font-family:system-ui,sans-serif;}' +
    '.wx-mbar .wx-fsbtn{position:static;width:42px;height:42px;line-height:42px;font-size:20px;}' +
    'html.wx-phone .stage.wx-pfs .wx-bar{bottom:0;padding-left:max(12px,env(safe-area-inset-left));padding-right:max(12px,env(safe-area-inset-right));padding-bottom:max(10px,env(safe-area-inset-bottom));}' +
    'html.wx-phone .stage.wx-pfs .wx-layer{bottom:56px;}' +
    'html.wx-phone .stage.wx-pfs:not(.wx-ui-off) .screen.wx-hasbar .wx-sub{bottom:60px;}' +
    'html.wx-phone .stage.wx-pfs .wx-msgpop{bottom:64px;left:max(14px,env(safe-area-inset-left));}' +
    'html.wx-phone .stage.wx-pfs .calls{right:max(10px,env(safe-area-inset-right));}' +
    'html.wx-phone .stage.wx-pfs .chatPanel{right:max(10px,env(safe-area-inset-right));bottom:10px;}' +
    'html.wx-phone #remoteWrap{border-radius:16px;}' +
    'html.wx-phone .wx-camsize{width:26px;height:26px;line-height:26px;font-size:13px;}' +
    '@media (max-width:620px){html.wx-phone .middle > .chatPanel{top:49% !important;border-radius:18px 18px 0 0;}}' +
    '.wx-quick{display:none;gap:6px;padding:8px 12px 0;overflow-x:auto;}' +
    'html.wx-phone .wx-quick{display:flex;}' +
    '.wx-quick button{flex:none;border:1px solid var(--line);background:var(--panel-2);border-radius:100px;padding:6px 10px;font-size:18px;}' +
    '.wx-sheet{position:absolute;inset:0;z-index:35;display:none;background:rgba(0,0,0,.45);}' +
    '.wx-sheet.wx-on{display:block;}' +
    '.wx-sheet-in{position:absolute;left:50%;bottom:0;transform:translateX(-50%);width:min(560px,100%);max-height:86%;overflow-y:auto;background:rgba(21,18,29,.97);border:1px solid var(--line);border-bottom:0;border-radius:20px 20px 0 0;padding:10px 14px max(14px,env(safe-area-inset-bottom));color:var(--ink);}' +
    '.wx-sheet-grab{width:40px;height:4px;border-radius:2px;background:rgba(255,255,255,.25);margin:0 auto 10px;}' +
    '.wx-sheet-reacts{display:flex;justify-content:space-around;margin:0 0 12px;}' +
    '.wx-sheet-reacts button{border:0;background:none;font-size:28px;padding:4px 6px;}' +
    '.wx-sheet-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;}' +
    '.wx-tile{display:flex;flex-direction:column;align-items:center;gap:5px;border:1px solid var(--line);background:var(--panel-2);color:var(--ink);border-radius:14px;padding:10px 4px;font-size:11.5px;line-height:1.2;text-align:center;}' +
    '.wx-tile b{font-size:22px;font-weight:400;line-height:1;}' +
    '.wx-pnote{top:auto;bottom:70px;background:rgba(150,90,10,.95);font-size:14px;line-height:1.4;}' +
    '.wx-banner button{border:0;border-radius:100px;padding:6px 12px;font:inherit;font-size:13px;background:#fff;color:#7a1414;cursor:pointer;}' +
    '.wx-banner button.wx-ghost{background:transparent;color:#fff;padding:6px 8px;}' +
    '.wx-bdot{width:10px;height:10px;border-radius:50%;background:#ffd24a;flex:none;animation:wxpulse 1s infinite;}' +
    '.wx-banner.wx-ok .wx-bdot{background:#9dffb0;animation:none;}' +
    '@keyframes wxpulse{50%{opacity:.25;}}' +
    '.tap:not(.hidden) ~ .wx-center,.tap:not(.hidden) ~ .wx-layer{display:none !important;}' +
    '.wx-fsbtn{position:absolute;top:10px;left:10px;z-index:7;width:44px;height:44px;border-radius:50%;border:0;background:rgba(0,0,0,.5);color:#fff;font-size:22px;line-height:44px;transition:opacity .35s ease;}' +
    '.wx-center.wx-hide ~ .wx-fsbtn{opacity:0;pointer-events:none;}' +
    'html.wx-pfs-on,html.wx-pfs-on body{overflow:hidden;}' +
    '.stage.wx-pfs{position:fixed !important;left:0;top:0;z-index:9000;margin:0 !important;padding:0 !important;max-width:none !important;border-radius:0 !important;background:#000;box-shadow:none;}' +
    '.stage.wx-pfs .screen{max-width:none;width:100%;height:100%;aspect-ratio:unset;border-radius:0;border:none;}' +
    '.stage.wx-pfs .fsBar{display:flex;align-items:center;flex-wrap:nowrap;gap:6px;max-width:94%;overflow-x:auto;-webkit-overflow-scrolling:touch;position:absolute;left:50%;bottom:8px;transform:translateX(-50%);z-index:26;background:rgba(21,18,29,.6);border:1px solid var(--line);padding:5px 8px;border-radius:14px;transition:opacity .35s ease;}' +
    '.stage.wx-pfs .fsBar > *{flex:none;}' +
    '.stage.wx-pfs .fsBar .reacts{display:flex;flex-wrap:nowrap;}' +
    '.stage.wx-pfs.wx-ui-off .fsBar{opacity:0;pointer-events:none;}' +
    '.stage.wx-pfs:not(.wx-ui-off) .wx-sub{bottom:64px;}' +
    '.stage.wx-pfs .fsBar .ctrl,.stage.wx-pfs .fsBar .invite{font-size:12px;padding:6px 10px;}' +
    '.stage.wx-pfs .fsBar .reacts button{font-size:16px;padding:2px 4px;}' +
    '.stage.wx-pfs #ytOpenBtnFS{display:none;}' +
    '.stage.wx-pfs .chatPanel{position:absolute;top:10px;right:10px;bottom:60px;width:300px;max-width:70%;z-index:25;background:rgba(21,18,29,.72);backdrop-filter:blur(12px);border:1px solid var(--line);border-radius:16px;overflow:hidden;transition:transform .3s ease,opacity .3s ease;}' +
    '.stage.wx-pfs .chatPanel.closed{width:300px;transform:translateX(120%);opacity:0;pointer-events:none;}' +
    '.stage.wx-pfs .calls{position:absolute;right:10px;bottom:auto;top:10px;z-index:8;}' +
    '.stage.wx-pfs .cam{width:110px;}' +
    '.stage.wx-pfs .wx-layer{bottom:56px;}' +
    '.wx-input{flex:1 1 160px;min-width:0;border:1px solid var(--line);background:var(--panel-2);color:var(--ink);border-radius:10px;padding:8px 10px;font-size:16px;}' +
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
  // The landscape-mode bar fades together with these controls.
  if (window.MutationObserver) { new MutationObserver(function () { stageEl.classList.toggle('wx-ui-off', center.classList.contains('wx-hide')); }).observe(center, { attributes: true, attributeFilter: ['class'] }); }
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
    seekTo(t);
  }
  // Tell your partner right away (not only once the seek lands: on a phone that can take a second,
  // and a sync message in between used to drag you back, so -10/+10 seemed to do nothing).
  function seekTo(t) {
    var m = media();
    if (!m || !m.isReady()) { return; }
    if (WT.state) { WT.state.localSeekAt = Date.now(); WT.state.userSeekAt = Date.now(); }
    m.setTime(t);
    if (WT.sendControl) { WT.sendControl('seek'); }
  }
  function togglePlay() {
    // iPhone blocked starting by itself and shows the page's "Tap to sync ▶": that's the button that works.
    var tapEl = $('tap');
    if (tapEl && !tapEl.classList.contains('hidden')) { $('tapBtn').click(); return; }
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
  // ---------------------------------------------------------------- phone landscape mode
  // iPhones can't make the page fullscreen (only the bare video, without cams), and with rotation
  // lock on nothing turns. So on touch screens: turning the phone sideways fills the screen with the
  // movie + cams + controls, and the ⤢ button does it even while held upright (rotates the view).
  var pfs = { on: false, manual: false };
  var fsBtn = el('button', 'wx-fsbtn', '⤢'); fsBtn.type = 'button'; fsBtn.title = 'Landscape';
  if (coarse) { screenEl.appendChild(fsBtn); }
  function realFsOk() { return !isIOS && !!(stageEl.requestFullscreen || stageEl.webkitRequestFullscreen); }
  function layoutPfs() {
    if (!pfs.on) { return; }
    var w = window.innerWidth, h = window.innerHeight, rot = pfs.manual && h > w;
    stageEl.classList.toggle('wx-rot', rot);
    stageEl.style.width = (rot ? h : w) + 'px';
    stageEl.style.height = (rot ? w : h) + 'px';
    stageEl.style.transformOrigin = 'top left';
    stageEl.style.transform = rot ? 'translateX(' + w + 'px) rotate(90deg)' : '';
  }
  function setPfs(on, manual) {
    pfs.on = on; pfs.manual = !!manual;
    stageEl.classList.toggle('wx-pfs', on);
    // Chat floats over the movie here, like in laptop fullscreen.
    var chat = $('chatPanel'), middle = document.querySelector('.middle');
    if (chat && middle) {
      if (on && chat.parentElement !== stageEl) { stageEl.appendChild(chat); }
      if (!on && chat.parentElement === stageEl && !(document.fullscreenElement || document.webkitFullscreenElement)) { middle.appendChild(chat); }
    }
    document.documentElement.classList.toggle('wx-pfs-on', on);
    if (!on) { ['width', 'height', 'transform', 'transformOrigin'].forEach(function (k) { stageEl.style[k] = ''; }); stageEl.classList.remove('wx-rot'); }
    else { window.scrollTo(0, 0); layoutPfs(); }
    fsBtn.textContent = on ? '✕' : '⤢';
    showControls();
  }
  fsBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    if (pfs.on) { setPfs(false); return; }
    if (realFsOk()) {
      var req = stageEl.requestFullscreen || stageEl.webkitRequestFullscreen;
      try {
        var p = req.call(stageEl);
        var lock = function () { try { if (screen.orientation && screen.orientation.lock) { screen.orientation.lock('landscape').catch(function () {}); } } catch (x) {} };
        if (p && p.then) { p.then(lock).catch(function () { setPfs(true, true); }); } else { lock(); }
        return;
      } catch (x) {}
    }
    setPfs(true, true);
  });
  function onTurn() {
    var landscape = window.innerWidth > window.innerHeight;
    var hasMovie = media() && media().isReady();
    if (coarse && landscape && hasMovie && !pfs.on && !(document.fullscreenElement || document.webkitFullscreenElement)) { setPfs(true, false); return; }
    if (pfs.on && !pfs.manual && !landscape) { setPfs(false); return; }
    if (pfs.on && pfs.manual && landscape) { pfs.manual = false; } // turned the phone for real: no need to rotate the view
    layoutPfs();
  }
  window.addEventListener('resize', function () { setTimeout(onTurn, 60); });
  window.addEventListener('orientationchange', function () { setTimeout(onTurn, 250); });
  video.addEventListener('loadedmetadata', function () { setTimeout(onTurn, 300); });
  // In the rotated view the movie's left side is the top of the screen.
  function tapSide(e, r) {
    if (stageEl.classList.contains('wx-rot')) { return (e.clientY - r.top) < r.height / 2 ? -1 : 1; }
    return (e.clientX - r.left) < r.width / 2 ? -1 : 1;
  }

  layer.addEventListener('pointerup', function (e) {
    if (e.button && e.button !== 0) { return; }
    var r = layer.getBoundingClientRect();
    var side = tapSide(e, r);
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
  // When the <video> itself goes fullscreen (iPhone always; laptops via the player's own ⛶ button)
  // the page — and our overlay — is hidden. So the same lines also live in a real <track> on the
  // video, switched on only then. The connection warning rides along as an extra line.
  var trackEl = null, trackUrl = null, trackTimer = null, alertText = null;
  function videoIsFullscreen() {
    var fe = document.fullscreenElement || document.webkitFullscreenElement;
    return fe === video || !!video.webkitDisplayingFullscreen;
  }
  function vttTime(ms) {
    ms = Math.max(0, Math.round(ms));
    var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
    var r = ms % 1000;
    return p2(Math.floor(ms / 3600000)) + ':' + p2(Math.floor(ms / 60000) % 60) + ':' + p2(Math.floor(ms / 1000) % 60) + '.' + (r < 10 ? '00' : r < 100 ? '0' : '') + r;
  }
  function trackMode() {
    if (!trackEl || !trackEl.track) { return; }
    trackEl.track.mode = videoIsFullscreen() ? 'showing' : 'hidden';
  }
  function rebuildNativeTrack() {
    clearTimeout(trackTimer);
    trackTimer = setTimeout(buildTrack, 150);
  }
  function buildTrack() {
    try {
      var out = ['WEBVTT', ''];
      if (alertText) {
        var t = (video.currentTime || 0) * 1000;
        out.push(vttTime(t - 1000) + ' --> ' + vttTime(t + 3600000) + ' line:5%', '⚠ ' + alertText, '');
      }
      if (subsOn) {
        cues.forEach(function (c) {
          var s0 = c.s + offsetMs, e0 = c.e + offsetMs;
          if (e0 > 0) { out.push(vttTime(s0) + ' --> ' + vttTime(e0), c.t.replace(/-->/g, '→'), ''); }
        });
      }
      var old = trackEl, oldUrl = trackUrl;
      if (!cues.length && !alertText) { trackEl = null; trackUrl = null; }
      else {
        trackUrl = URL.createObjectURL(new Blob([out.join('\n')], { type: 'text/vtt' }));
        trackEl = document.createElement('track');
        trackEl.kind = 'subtitles'; trackEl.label = subName ? 'Subtitles' : 'Watch Together'; trackEl.srclang = 'en';
        trackEl.src = trackUrl;
        video.appendChild(trackEl);
        trackMode();
        trackEl.addEventListener('load', trackMode);
      }
      if (old) { if (old.track) { old.track.mode = 'disabled'; } old.remove(); }
      if (oldUrl) { setTimeout(function () { URL.revokeObjectURL(oldUrl); }, 5000); }
      nativeTrack = trackEl && trackEl.track;
    } catch (e) {}
  }
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (ev) { document.addEventListener(ev, trackMode); });
  video.addEventListener('webkitbeginfullscreen', function () { setTimeout(trackMode, 0); });
  video.addEventListener('webkitendfullscreen', function () { setTimeout(trackMode, 0); });
  video.addEventListener('webkitpresentationmodechanged', function () { setTimeout(trackMode, 0); });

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
    curFile = f; autoRun++; stopSync(); autoStatus = '';
    // Same movie as last time: its subtitles and timing come back (and go to your partner).
    var saved = load('wx_sub_' + fileKey, null);
    cues = []; subName = null; shown = undefined; offsetMs = load('wx_off_' + fileKey, 0);
    if (saved && saved.text) {
      setTimeout(function () { setSubs(saved.text, saved.name || 'subtitles', false); WT.send({ type: 'wx-suboffset', ms: offsetMs }); }, 600);
    } else if (pendingPartnerSubs) {
      var ps = pendingPartnerSubs; pendingPartnerSubs = null;
      setTimeout(function () { offsetMs = ps.offset || 0; setSubs(ps.text, ps.name, true); }, 300);
    } else {
      // Your partner may already have subtitles for this movie: ask them to send them again.
      var k1 = fileKey;
      setTimeout(function () { if (k1 === fileKey && !cues.length) { WT.send({ type: 'wx-need-subs' }); } }, 1200);
      sharedKnown.then(function () {
        if (autoOn && !haveKey()) {
          setTimeout(function () { if (k1 === fileKey && !cues.length && !pendingPartnerSubs) { toast('No subtitles yet · 🎬 Movie → Auto subtitles: paste your OpenSubtitles key once to find them automatically'); } }, 4000);
        } else if (autoOn) {
          // Nothing yet: quietly look online once the movie is up (unless your partner shares some first).
          // One of you looks (the one who opened the room); the other waits, so the daily downloads aren't spent twice.
          var lead = !(WT.state && WT.state.connected) || WT.state.initiator;
          setTimeout(function () { if (k1 === fileKey && !cues.length && !pendingPartnerSubs) { autoFind(f, false); } }, lead ? 3500 : 10000);
        }
      });
    }
    rebuildNativeTrack(); updatePanel();
    video.addEventListener('loadedmetadata', function once() { video.removeEventListener('loadedmetadata', once); offerResume(); });
  }
  ['file', 'file2'].forEach(function (id) { var i = $(id); if (i) { i.addEventListener('change', onFile); } });
  window.addEventListener('wt-open', function (e) { if (e.detail && e.detail.file) { onFile({ target: { files: [e.detail.file] } }); } });

  // ---------------------------------------------------------------- connection alert (works in fullscreen)
  // Both of you send a tiny "still here" every 2 s. If your partner's stop arriving (their wifi
  // dropped, laptop slept) or your own connection is down, a banner shows on the movie itself,
  // so nobody keeps watching alone without noticing. The server takes up to ~30 s to notice a
  // dead connection; this notices within ~6 s.
  var conn = { lastAlive: 0, armed: false, droppedAt: null, droppedPos: null, mine: false, mineSince: 0, left: false };
  var banner = el('div', 'wx-banner');
  var bText = el('span', 'wx-btext');
  var bPause = el('button', null, 'Pause'); bPause.type = 'button';
  var bClose = el('button', 'wx-ghost', '✕'); bClose.type = 'button';
  banner.appendChild(el('i', 'wx-bdot')); banner.appendChild(bText); banner.appendChild(bPause); banner.appendChild(bClose);
  stageEl.appendChild(banner);
  var bannerDismissed = null, lastBannerMsg = '';
  bPause.addEventListener('click', function (e) { e.stopPropagation(); var m = media(); if (m && !m.isPaused()) { m.pause(); } updateConn(); });
  bClose.addEventListener('click', function (e) { e.stopPropagation(); bannerDismissed = lastBannerMsg.replace(/ · .*$/, ''); banner.classList.remove('wx-on'); });

  function wsOpen() { var w = WT.state && WT.state.ws; return !!(w && w.readyState === 1) && navigator.onLine !== false; }
  setInterval(function () { if (wsOpen()) { WT.send({ type: 'wx-alive' }); } }, 2000);

  function ago(ms) { var s = Math.round(ms / 1000); return s < 60 ? s + ' s ago' : Math.floor(s / 60) + ' min ago'; }
  function showBanner(kind, text, ok) {
    lastBannerMsg = text;
    var key = text.replace(/ · .*$/, '');
    if (bannerDismissed === key && !ok) { return; }
    bText.textContent = text;
    banner.className = 'wx-banner wx-on' + (ok ? ' wx-ok' : '');
    var m = media();
    bPause.style.display = (!ok && m && !m.isPaused()) ? '' : 'none';
    setIosAlert(ok ? null : text);
  }
  function hideBanner() { banner.classList.remove('wx-on'); setIosAlert(null); }
  var okTimer = null;
  function updateConn() {
    var now = Date.now();
    var mineDown = !wsOpen();
    if (mineDown && !conn.mineSince) { conn.mineSince = now; }
    if (!mineDown) { conn.mineSince = 0; }
    if (mineDown && now - conn.mineSince > 2500 && conn.armed) {
      conn.mine = true;
      showBanner('mine', 'You\'re offline · reconnecting… (' + ago(now - conn.mineSince) + ')');
      return;
    }
    if (conn.mine && !mineDown) { conn.mine = false; conn.lastAlive = now; bannerDismissed = null; hideBanner(); }
    if (!conn.armed) { return; }
    var silent = now - conn.lastAlive;
    if (silent > 6500 || conn.left) {
      if (!conn.droppedAt) { conn.droppedAt = conn.lastAlive || now; conn.droppedPos = localVideo() || media() ? safeTime() : null; bannerDismissed = null; }
      var where = conn.droppedPos != null ? ' at ' + fmt(conn.droppedPos) : '';
      showBanner('peer', partner() + (conn.left ? ' left' : '\'s connection dropped') + where + ' · ' + ago(now - conn.droppedAt) + ' — they\'re not watching right now');
    }
  }
  function safeTime() { try { return media().getTime(); } catch (e) { return null; } }
  setInterval(updateConn, 1000);

  function partnerBack() {
    var was = conn.droppedAt;
    conn.lastAlive = Date.now(); conn.left = false; conn.armed = true;
    if (was) {
      conn.droppedAt = null; bannerDismissed = null;
      showBanner('ok', partner() + ' is back ✓', true);
      clearTimeout(okTimer); okTimer = setTimeout(function () { if (!conn.droppedAt && !conn.mine) { hideBanner(); } }, 4000);
    }
  }

  // When the video itself is fullscreen the page is hidden, so the warning goes into the video's track too.
  function setIosAlert(text) {
    if (text === alertText) { return; }
    if (text && alertText && text.replace(/ · .*$/, '') === alertText.replace(/ · .*$/, '')) { return; } // just the "N s ago" ticking
    alertText = text; rebuildNativeTrack();
  }

  // ---------------------------------------------------------------- "this device can't play the file"
  // iPhones can't play MKV/AVI files (or DTS audio, some HEVC) and the browser fails silently: play
  // just does nothing. Say so on this screen and on your partner's, so nobody keeps pressing play.
  var pnote = el('div', 'wx-banner wx-pnote');
  var pnText = el('span', 'wx-btext');
  var pnClose = el('button', 'wx-ghost', '✕'); pnClose.type = 'button';
  pnote.appendChild(pnText); pnote.appendChild(pnClose);
  stageEl.appendChild(pnote);
  pnClose.addEventListener('click', function (e) { e.stopPropagation(); pnote.classList.remove('wx-on'); });
  var lastProblem = null;
  function devName() { return isIOS ? (/iPad/.test(ua) ? 'iPad' : 'iPhone') : (coarse ? 'phone' : 'browser'); }
  function problem(text, tell) {
    if (lastProblem === text) { return; }
    lastProblem = text;
    pnText.textContent = text; pnote.classList.add('wx-on');
    setIosAlert(text);
    if (tell) { WT.send({ type: 'wx-cantplay', text: text, dev: devName(), file: curFile ? curFile.name : '' }); }
  }
  function clearProblem() { if (lastProblem) { lastProblem = null; pnote.classList.remove('wx-on'); setIosAlert(null); } }
  function fileExt() { var n = curFile ? curFile.name : ''; var m = /\.([a-z0-9]{2,5})$/i.exec(n); return m ? m[1].toLowerCase() : ''; }
  function cantPlayText(why) {
    var ext = fileExt();
    var fmt = ext ? ext.toUpperCase() + ' file' : 'file';
    return 'This ' + devName() + ' can\'t play this ' + fmt + (why ? ' (' + why + ')' : '') +
      (/^(mp4|m4v|mov)$/.test(ext) ? '. Its video or sound inside uses a format this device doesn\'t support: try another copy (H.264 video + AAC sound plays everywhere)'
        : '. Use an MP4 version of the movie' + (isIOS ? ' (H.264/AAC plays on every iPhone)' : '')) + (isIOS ? ', or watch on a laptop.' : '.');
  }
  ['file', 'file2'].forEach(function (id) { var i = $(id); if (i) { i.addEventListener('change', function () {
    clearProblem();
    if (isIOS && /^(mkv|avi|wmv|flv)$/.test(fileExt())) { setTimeout(function () { problem(cantPlayText(), true); }, 400); }
  }); } });
  video.addEventListener('error', function () {
    if (!localVideo() && !video.src) { return; }
    var c = video.error && video.error.code;
    if (c === 1) { return; } // aborted (picked another file)
    problem(cantPlayText(c === 3 ? 'it failed while decoding' : c === 2 ? 'the file couldn\'t be read' : 'format not supported'), true);
  });
  // play() failing for any reason other than "needs a tap" (which "Tap to sync ▶" handles).
  var nativePlay = video.play;
  video.play = function () {
    var p = nativePlay.apply(video, arguments);
    if (p && p.catch) {
      p.catch(function (e) {
        var n = e && e.name;
        if (n === 'NotAllowedError' || n === 'AbortError') { return; }
        problem(cantPlayText(n === 'NotSupportedError' ? 'format not supported' : (e && e.message) || n), true);
      });
    }
    return p;
  };
  // Sound but no picture (video codec unsupported): the size stays 0 after the metadata loaded.
  video.addEventListener('loadedmetadata', function () {
    setTimeout(function () {
      if (localVideo() && video.readyState >= 1 && !video.videoWidth && !video.error) { problem(cantPlayText('its video format isn\'t supported, only the sound would play'), true); }
    }, 1500);
  });
  // Pressed play but nothing moves for a while.
  var stuck = { t: -1, since: 0 };
  setInterval(function () {
    if (!localVideo() || video.paused || video.error) { stuck.since = 0; return; }
    var t = video.currentTime;
    if (Math.abs(t - stuck.t) > 0.05) { stuck.t = t; stuck.since = Date.now(); if (lastProblem && /still loading/.test(lastProblem)) { clearProblem(); } return; }
    if (!stuck.since) { stuck.since = Date.now(); return; }
    if (Date.now() - stuck.since > 8000 && video.currentTime < 1 && video.readyState < 3) {
      problem('The movie isn\'t starting on this ' + devName() + ' (still loading after 8 s). If it stays like this, this ' + fileExt().toUpperCase() + ' file probably isn\'t supported here: try an MP4 version.', true);
    }
  }, 1000);

  // ---------------------------------------------------------------- messages from your partner
  var pendingPartnerSubs = null;
  window.WTX = {
    baseRate: function () { return rate; },
    onMessage: function (msg) {
      try { moreOnMessage(msg); } catch (e) {}
      if (msg.from || msg.type === 'wx-alive') { if (msg.type === 'wx-alive' || conn.armed) { partnerBack(); } }
      switch (msg.type) {
        case 'wx-cantplay':
          if (typeof msg.text === 'string') {
            var who = msg.fromName || partner();
            var t = who + '\'s ' + (msg.dev || 'device') + ' can\'t play ' + (msg.file ? '"' + msg.file + '"' : 'this movie') + ': ' +
              msg.text.replace(/^This [^ ]+ /, 'it ');
            pnText.textContent = t.slice(0, 300); pnote.classList.add('wx-on');
            clearTimeout(pnote._t); pnote._t = setTimeout(function () { pnote.classList.remove('wx-on'); }, 30000);
          }
          break;
        case 'wx-need-subs':
          if (lastSubText && cues.length) { WT.send({ type: 'wx-subs', name: subName, text: lastSubText, offset: offsetMs }); }
          break;
        case 'peer-left':
          if (conn.armed) { conn.left = true; updateConn(); }
          break;
        case 'wx-subs':
          if (typeof msg.text !== 'string') { return; }
          lastSubText = msg.text;
          if (!localVideo()) { pendingPartnerSubs = { text: msg.text, name: msg.name || 'subtitles', offset: msg.offset || 0 }; toast(partner() + ' added subtitles — they\'ll show once your movie is loaded'); return; }
          offsetMs = +msg.offset || 0;
          autoRun++; stopSync();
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
  // One Web Audio graph for the movie: source → analyser (timing auto-sync listens here) → speakers,
  // or → the dialogue-boost chain → speakers. Only built once the browser lets audio run, so the
  // movie is never left silent.
  var audio = null, boostOn = false, audioPending = null, gestureHooked = false;
  function ensureAudio() {
    if (audio) { if (audio.ctx.state !== 'running') { audio.ctx.resume(); } return Promise.resolve(audio); }
    if (audioPending) { return audioPending; }
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) { return Promise.resolve(null); }
    var ctx;
    try { ctx = new Ctx(); } catch (e) { return Promise.resolve(null); }
    var resumed = ctx.state === 'running' ? Promise.resolve() : Promise.race([
      ctx.resume().catch(function () {}), new Promise(function (r) { setTimeout(r, 600); })]);
    audioPending = resumed.then(function () {
      audioPending = null;
      if (ctx.state !== 'running') {
        try { ctx.close(); } catch (e) {}
        if (!gestureHooked) {
          gestureHooked = true;
          var retry = function () {
            gestureHooked = false;
            document.removeEventListener('pointerdown', retry, true); document.removeEventListener('keydown', retry, true);
            if (sync) { ensureAudio(); }
          };
          document.addEventListener('pointerdown', retry, true); document.addEventListener('keydown', retry, true);
        }
        return null;
      }
      try {
        var src = ctx.createMediaElementSource(video);
        var tap = ctx.createAnalyser(); tap.fftSize = 1024; tap.smoothingTimeConstant = 0.2;
        var comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -26; comp.knee.value = 24; comp.ratio.value = 5; comp.attack.value = 0.004; comp.release.value = 0.25;
        var voice = ctx.createBiquadFilter(); voice.type = 'peaking'; voice.frequency.value = 2400; voice.Q.value = 0.9; voice.gain.value = 5;
        var lowcut = ctx.createBiquadFilter(); lowcut.type = 'lowshelf'; lowcut.frequency.value = 160; lowcut.gain.value = -4;
        var gain = ctx.createGain(); gain.gain.value = 1.7;
        comp.connect(voice); voice.connect(lowcut); lowcut.connect(gain); gain.connect(ctx.destination);
        src.connect(tap); tap.connect(ctx.destination);
        audio = { ctx: ctx, src: src, tap: tap, analyser: tap, chainIn: comp };
        return audio;
      } catch (e) { try { ctx.close(); } catch (x) {} return null; }
    });
    return audioPending;
  }
  function setBoost(on) {
    ensureAudio().then(function (a) {
      if (!a) { toast('Dialogue boost isn\'t available here'); return; }
      try {
        a.tap.disconnect();
        a.tap.connect(on ? a.chainIn : a.ctx.destination);
        boostOn = on;
        updatePanel();
        toast(on ? 'Dialogue boost on: quiet voices louder, loud bangs softer' : 'Dialogue boost off');
      } catch (e) { toast('Dialogue boost isn\'t available here'); }
    });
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

  // ---------------------------------------------------------------- auto subtitles (find + download + sync)
  // Needs an OpenSubtitles API key pasted once in this browser (🎬 Movie → Auto subtitles).
  // Only one of you needs it: whatever is found is shared with your partner like a loaded file.
  var os = { key: load('wx_os_key', ''), user: load('wx_os_user', ''), pass: load('wx_os_pass', '') };
  // The Cloudflare link has a key of its own, so subtitles work in any browser without pasting one.
  var sharedKey = false;
  var sharedKnown = fetch('/wx/subs/status', { cache: 'no-store' }).then(function (r) { return r.json(); })
    .then(function (j) { sharedKey = !!(j && j.shared); updatePanel(); return sharedKey; }).catch(function () { return false; });
  function haveKey() { return !!os.key || sharedKey; }
  var subLang = load('wx_lang', 'en');
  var autoOn = load('wx_autosubs', true);
  var autoStatus = '';
  var curFile = null, autoRun = 0;
  var LANGS = [['en', 'English'], ['fr', 'Français'], ['es', 'Español'], ['pt-pt', 'Português'], ['de', 'Deutsch']];

  function setStatus(t) { autoStatus = t; updatePanel(); }

  // OpenSubtitles "moviehash": file size + the 64-bit little-endian words of the first and last 64 KiB.
  function movieHash(f) {
    if (typeof BigInt === 'undefined' || f.size < 131072) { return Promise.resolve(null); }
    var CH = 65536, MASK = (BigInt(1) << BigInt(64)) - BigInt(1);
    function sum(buf) {
      var dv = new DataView(buf), h = BigInt(0);
      for (var i = 0; i + 8 <= buf.byteLength; i += 8) {
        h = (h + (BigInt(dv.getUint32(i + 4, true)) << BigInt(32)) + BigInt(dv.getUint32(i, true))) & MASK;
      }
      return h;
    }
    return Promise.all([f.slice(0, CH).arrayBuffer(), f.slice(f.size - CH).arrayBuffer()]).then(function (b) {
      var h = (BigInt(f.size) + sum(b[0]) + sum(b[1])) & MASK;
      var s = h.toString(16);
      while (s.length < 16) { s = '0' + s; }
      return s;
    }).catch(function () { return null; });
  }

  // "Show.Name.S03E02.1080p.WEB.x264-GRP.mkv" → {query:"show name", season:3, episode:2}
  // "The.Dark.Knight.2008.1080p.BluRay.x264.mp4" → {query:"the dark knight", year:2008}
  function nameInfo(fileName) {
    var base = fileName.replace(/\.[a-z0-9]{2,4}$/i, '');
    var s = base.replace(/\[[^\]]*\]/g, ' ').replace(/@\w+/g, ' ').replace(/[._]+/g, ' ');
    var info = { tokens: tokensOf(base) };
    var ep = /\bS(\d{1,2}) ?E(\d{1,3})\b/i.exec(s) || /\b(\d{1,2})x(\d{2,3})\b/.exec(s);
    if (ep) {
      info.season = +ep[1]; info.episode = +ep[2];
      s = s.slice(0, ep.index).replace(/\b(19|20)\d{2}\s*$/, '');
    } else {
      var y = /\b(19|20)\d{2}\b/.exec(s);
      if (y && y.index > 0) { info.year = +y[0]; s = s.slice(0, y.index); }
      s = s.replace(/\b(2160p|1080p|720p|480p|4k|uhd|x264|x265|h ?264|h ?265|hevc|web[- ]?dl|webrip|bluray|blu[- ]?ray|brrip|bdrip|hdrip|dvdrip|hdtv|yify|yts|rarbg|proper|repack|extended|remastered|aac|ac3|dts|ddp?5 1)\b.*$/i, '');
    }
    info.query = s.replace(/[()\-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
    return info;
  }
  function tokensOf(t) { return String(t).toLowerCase().replace(/\.[a-z0-9]{2,4}$/, '').split(/[^a-z0-9]+/).filter(function (x) { return x; }); }

  function scoreOf(r, info) {
    var sc = 0;
    if (r.hash) { sc += 1000; }
    if (info.season && r.season && (r.season !== info.season || r.episode !== info.episode)) { return -1e9; }
    var rt = tokensOf(r.release + ' ' + r.file), set = {};
    rt.forEach(function (x) { set[x] = 1; });
    var common = 0;
    info.tokens.forEach(function (x) { if (set[x]) { common++; } });
    sc += 100 * common / Math.max(1, Math.max(info.tokens.length, rt.length / 2));
    var grp = info.tokens[info.tokens.length - 1];
    if (grp && grp.length > 1 && set[grp]) { sc += 15; }
    // Compare the titles themselves: "The Karate Kid Part III" isn't "The Karate Kid".
    var want = (info.query || '').split(' ').filter(Boolean), got = nameInfo(r.release || r.file || '').query.split(' ').filter(Boolean);
    var wantSet = {}; want.forEach(function (x) { wantSet[x] = 1; });
    var extra = got.filter(function (x) { return !wantSet[x]; }).length;
    var missing = want.filter(function (x) { return got.indexOf(x) < 0; }).length;
    if (want.length && got.length) { sc -= 30 * Math.min(3, extra) + 30 * Math.min(3, missing); }
    if (info.year && r.year && Math.abs(r.year - info.year) > 1) { sc -= 80; }
    if (r.machine) { sc -= 300; }
    if (r.hi) { sc -= 4; }
    sc += Math.log(1 + (r.downloads || 0)) / Math.LN10 * 4;
    return sc;
  }

  function osHeaders() {
    var h = {};
    if (os.key) { h['X-Os-Key'] = os.key; }
    if (os.key && os.user && os.pass) { h['X-Os-User'] = os.user; h['X-Os-Pass'] = os.pass; }
    return h;
  }
  function apiSearch(params) {
    var qs = Object.keys(params).filter(function (k) { return params[k] != null && params[k] !== ''; })
      .map(function (k) { return k + '=' + encodeURIComponent(params[k]); }).join('&');
    return fetch('/wx/subs/search?' + qs, { headers: osHeaders() }).then(function (r) {
      return r.json().then(function (j) { if (!r.ok) { throw new Error(j.error || ('error ' + r.status)); } return j.results || []; });
    });
  }
  function apiGet(id) {
    return fetch('/wx/subs/get?id=' + id, { headers: osHeaders() }).then(function (r) {
      if (!r.ok) { return r.json().then(function (j) { var e = new Error(j.error || ('error ' + r.status)); e.status = r.status; throw e; }); }
      return r.arrayBuffer().then(function (buf) {
        var n = r.headers.get('X-Sub-Name');
        return { buf: buf, name: n ? decodeURIComponent(n) : 'subtitles.srt' };
      });
    });
  }

  function autoFind(f, manual) {
    if (!haveKey()) { if (manual) { setStatus('Paste your OpenSubtitles API key first.'); } return; }
    if (!f || !localVideo()) { if (manual) { setStatus('Load a movie file first.'); } return; }
    var run = ++autoRun;
    var info = nameInfo(f.name);
    if (!info.query) { setStatus('Couldn\'t read a title from the file name.'); return; }
    setStatus('Looking for ' + (LANGS.filter(function (l) { return l[0] === subLang; })[0] || [0, subLang])[1] + ' subtitles…');
    movieHash(f).then(function (hash) {
      if (run !== autoRun) { return null; }
      var p = { languages: subLang, moviehash: hash, query: info.query, season_number: info.season, episode_number: info.episode, year: info.year };
      return apiSearch(p).then(function (res) {
        if (res.length || !info.year) { return res; }
        p.year = null; return apiSearch(p); // the year in the file name is sometimes wrong
      }).then(function (res) {
        // Nothing for "editted karate kid"? Drop extra words at the start or end ("the karate kid", "karate kid").
        var words = info.query.split(' ');
        var variants = [];
        for (var cut = 1; cut <= 2 && words.length - cut >= 2; cut++) {
          variants.push(words.slice(cut).join(' '));
          variants.push(words.slice(0, words.length - cut).join(' '));
        }
        var next = function (i) {
          if (res.length || i >= variants.length || run !== autoRun) { return res; }
          return apiSearch({ languages: subLang, query: variants[i], season_number: info.season, episode_number: info.episode }).then(function (r2) {
            if (r2.length) { info.query = variants[i]; info.tokens = tokensOf(variants[i]); }
            res = r2; return next(i + 1);
          });
        };
        return next(0);
      });
    }).then(function (res) {
      if (!res || run !== autoRun) { return; }
      var ranked = res.map(function (r) { return { r: r, s: scoreOf(r, info) }; })
        .filter(function (x) { return x.s > -1e8; })
        .sort(function (a, b) { return b.s - a.s; });
      if (!ranked.length) { setStatus('No subtitles found for "' + info.query + '". Try a subtitle file.'); if (manual) { toast('No subtitles found online for this one'); } return; }
      var tries = ranked.slice(0, 3);
      var attempt = function (i) {
        if (i >= tries.length) { setStatus('Couldn\'t download a subtitle. Try again later or load a file.'); return; }
        var pick = tries[i].r;
        if (!manual && cues.length) { setStatus('Subtitles already on (shared by ' + partner() + ').'); return; }
        return apiGet(pick.id).then(function (got) {
          if (run !== autoRun || !localVideo()) { return; }
          if (cues.length && !manual) { setStatus('Subtitles already on. (Found one too: ' + pick.release + ')'); return; }
          var text = decode(got.buf);
          offsetMs = 0;
          if (!setSubs(text, pick.release || got.name, false)) { return attempt(i + 1); }
          setOffset(0, false);
          if (pick.hash) {
            setStatus('Exact match for this file: ' + pick.release);
            toast('Subtitles found for both of you · exact match for this file');
          } else {
            setStatus('Found: ' + pick.release + '. Timing will be checked against the voices as you watch.');
            toast('Subtitles found for both of you · fine-tuning timing as you watch');
            startSync();
          }
        }).catch(function (e) {
          if (run !== autoRun) { return; }
          if (e.status === 429 || e.status === 401) { setStatus(e.message); if (manual) { toast(e.message); } return; }
          return attempt(i + 1);
        });
      };
      return attempt(0);
    }).catch(function (e) {
      if (run !== autoRun) { return; }
      setStatus(e.message || 'Subtitle search failed.');
      if (manual) { toast(e.message || 'Subtitle search failed'); }
    });
  }

  // ---------------------------------------------------------------- timing auto-sync
  // Listens to the movie (voice band 300–3400 Hz, 20× a second) while you watch and lines the
  // subtitles up with the speech: tries every shift within ±20 s, plus the 23.976 ↔ 25 fps stretch
  // (the usual reason a "right" subtitle slowly drifts). Applied for both of you once it's sure.
  var sync = null; // { energy, seen, n, checks, manual }
  function startSync() {
    if (isIOS || coarse) { return; } // phones: keep audio untouched
    var d = video.duration;
    if (!isFinite(d) || d <= 0) { return; }
    var len = Math.ceil(d * 20) + 1;
    sync = { energy: new Float32Array(len), seen: new Uint8Array(len), n: 0, nextCheck: 1500, checks: 0, done: false, key: fileKey };
    ensureAudio(false);
  }
  function stopSync() { sync = null; }
  var freqBuf = null;
  setInterval(function () {
    if (!sync || sync.done || !audio || !audio.analyser || video.paused || video.seeking || video.muted || !localVideo()) { return; }
    if (sync.key !== fileKey) { sync = null; return; }
    var a = audio.analyser;
    if (!freqBuf || freqBuf.length !== a.frequencyBinCount) { freqBuf = new Float32Array(a.frequencyBinCount); }
    a.getFloatFrequencyData(freqBuf);
    var hz = audio.ctx.sampleRate / 2 / freqBuf.length;
    var lo = Math.floor(300 / hz), hi = Math.ceil(3400 / hz), p = 0;
    for (var i = lo; i <= hi && i < freqBuf.length; i++) { p += Math.pow(10, freqBuf[i] / 10); }
    if (!(p > 1e-11)) { return; } // silence / no signal
    var bin = Math.floor(video.currentTime * 20);
    if (bin < 0 || bin >= sync.energy.length) { return; }
    if (!sync.seen[bin]) { sync.n++; }
    sync.seen[bin] = 1;
    sync.energy[bin] = 10 * Math.log(p) / Math.LN10;
    if (sync.n >= sync.nextCheck) { sync.nextCheck += 2400; setTimeout(analyseSync, 0); }
  }, 50);

  function analyseSync() {
    if (!sync || sync.done || !cues.length) { return; }
    var E = sync.energy, S = sync.seen, L = E.length;
    var idx = [];
    for (var i = 0; i < L; i++) { if (S[i]) { idx.push(i); } }
    if (idx.length < 1200) { return; }
    // High-pass: each sample minus the average of the ~10 s of listened audio around it, clipped.
    var x = new Float32Array(idx.length), W = 100, acc = 0, lo = 0, hi = -1;
    for (var k = 0; k < idx.length; k++) {
      while (hi + 1 < idx.length && hi + 1 <= k + W) { hi++; acc += E[idx[hi]]; }
      while (lo < k - W) { acc -= E[idx[lo]]; lo++; }
      var v = E[idx[k]] - acc / (hi - lo + 1);
      x[k] = v > 12 ? 12 : (v < -12 ? -12 : v);
    }
    var mean = 0;
    for (k = 0; k < x.length; k++) { mean += x[k]; }
    mean /= x.length;
    for (k = 0; k < x.length; k++) { x[k] -= mean; }
    var R = 400; // ±20 s in 50 ms bins
    var scales = [1, 25 / 23.976, 23.976 / 25];
    var best = { sc: -Infinity, k: 0, d: 0 }, curScore = -Infinity, perScale = [];
    scales.forEach(function (sk, si) {
      // Cue bitmap with this stretch, padded by R on both sides.
      var C = new Uint8Array(L + 2 * R), covered = 0;
      cues.forEach(function (c) {
        var a = Math.floor(c.s * sk / 50), b = Math.floor(c.e * sk / 50);
        if (b < 0 || a >= L) { return; }
        for (var j = Math.max(a, -R); j <= b && j < L + R; j++) { C[j + R] = 1; }
        covered++;
      });
      var scores = new Float32Array(2 * R + 1);
      for (var d = -R; d <= R; d++) {
        var sum = 0;
        for (var q = 0; q < idx.length; q++) { var ci = idx[q] - d + R; if (ci >= 0 && ci < C.length && C[ci]) { sum += x[q]; } }
        scores[d + R] = sum;
        if (sum > best.sc) { best = { sc: sum, k: si, d: d }; }
      }
      perScale.push(scores);
      if (si === 0) { var cd = Math.round(offsetMs / 50); if (cd >= -R && cd <= R) { curScore = scores[cd + R]; } }
    });
    // How sure: the winning shift must clearly beat any shift more than 1.5 s away from it.
    var sc0 = perScale[best.k], second = -Infinity;
    for (var dd = -R; dd <= R; dd++) { if (Math.abs(dd - best.d) > 30 && sc0[dd + R] > second) { second = sc0[dd + R]; } }
    sync.checks++;
    var sure = best.sc > 0 && best.sc > second * 1.2 && best.sc > curScore * 1.08;
    var newOff = best.d * 50;
    if (!sure) { if (sync.checks >= 4) { sync.done = true; setStatus(autoStatus.replace(/ Timing will.*$/, '') + ' Timing looks fine.'); } return; }
    if (best.k === 0 && Math.abs(newOff - offsetMs) < 200) { if (sync.checks >= 2) { sync.done = true; } return; }
    if (sync.manual) { return; }
    if (best.k !== 0) {
      var f = scales[best.k];
      cues = cues.map(function (c) { return { s: Math.round(c.s * f), e: Math.round(c.e * f), t: c.t }; });
      var srt = toSrt(cues);
      setSubs(srt, subName, false);
    }
    setOffset(newOff, false);
    var msg = 'Subtitle timing fixed for both of you: ' + (newOff === 0 ? 'speed matched' : offsetLabel()) + (best.k ? ' (frame-rate corrected)' : '');
    setStatus(msg);
    toast(msg);
    if (sync.checks >= 3) { sync.done = true; }
  }
  function toSrt(list) {
    function ts(ms) {
      ms = Math.max(0, Math.round(ms));
      var h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60, r = ms % 1000;
      var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
      return p2(h) + ':' + p2(m) + ':' + p2(s) + ',' + (r < 10 ? '00' : r < 100 ? '0' : '') + r;
    }
    return list.map(function (c, i) { return (i + 1) + '\n' + ts(c.s) + ' --> ' + ts(c.e) + '\n' + c.t + '\n'; }).join('\n');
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
    autoRun++;
    f.arrayBuffer().then(function (buf) { offsetMs = 0; if (setSubs(decode(buf), f.name, false)) { setOffset(0, false); autoStatus = ''; startSync(); } });
  });

  function updatePanel() {
    if (!panelOpen) { return; }
    var ae = document.activeElement;
    if (ae && ae.classList && ae.classList.contains('wx-input') && panel.contains(ae)) { return; } // don't wipe what you're typing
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
        rebuildNativeTrack();
        updatePanel();
      }));
      note(subName + ' · ' + cues.length + ' lines · shared with ' + partner().replace('Your partner', 'your partner'));
    } else {
      note('Whoever loads a subtitle file, it appears for both of you.');
    }

    section('Auto subtitles');
    if (!haveKey()) {
      note('Paste your OpenSubtitles API key once (the same one Reel uses) and subtitles are found and timed for you. It stays in this browser; your partner doesn\'t need one.');
      var kr = row();
      var kin = document.createElement('input');
      kin.type = 'password'; kin.placeholder = 'OpenSubtitles API key'; kin.className = 'wx-input'; kin.autocomplete = 'off';
      kr.appendChild(kin);
      kr.appendChild(pill('Save', false, function () {
        kin.blur();
        var v = kin.value.trim();
        if (v.length < 10) { toast('That doesn\'t look like an API key'); return; }
        os.key = v; store('wx_os_key', v); updatePanel();
        if (vid && !cues.length && curFile) { autoFind(curFile, true); }
      }));
    } else {
      var ar = row();
      ar.appendChild(pill(cues.length ? 'Find better subtitles' : 'Find subtitles now', false, function () { autoFind(curFile, true); }, !vid || !curFile));
      ar.appendChild(pill(autoOn ? 'Auto-find: on' : 'Auto-find: off', autoOn, function () { autoOn = !autoOn; store('wx_autosubs', autoOn); updatePanel(); }));
      var lr = row();
      LANGS.forEach(function (l) {
        lr.appendChild(pill(l[1], subLang === l[0], function () { subLang = l[0]; store('wx_lang', l[0]); updatePanel(); }));
      });
      if (autoStatus) { note(autoStatus); }
      if (!os.user) {
        var lg = row();
        var uin = document.createElement('input'); uin.placeholder = 'OpenSubtitles username (optional)'; uin.className = 'wx-input'; uin.autocomplete = 'off';
        var pin = document.createElement('input'); pin.type = 'password'; pin.placeholder = 'password'; pin.className = 'wx-input'; pin.autocomplete = 'off';
        lg.appendChild(uin); lg.appendChild(pin);
        lg.appendChild(pill('Save login', false, function () {
          uin.blur(); pin.blur();
          if (!uin.value.trim() || !pin.value) { return; }
          os.user = uin.value.trim(); os.pass = pin.value; store('wx_os_user', os.user); store('wx_os_pass', os.pass); updatePanel();
        }));
        note('A login raises the daily download limit (5 → 20).');
      }
      if (!os.key) { note('Using this site\'s shared key, nothing to set up.'); }
      var fr = row();
      if (os.key) fr.appendChild(pill('Forget key' + (os.user ? ' & login' : ''), false, function () {
        os = { key: '', user: '', pass: '' }; ['wx_os_key', 'wx_os_user', 'wx_os_pass'].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
        updatePanel();
      }));
    }

    section('Subtitle timing (for both of you)');
    var r2 = row();
    r2.appendChild(el('span', 'wx-offset', offsetLabel()));
    [[-1000, '−1s'], [-100, '−0.1s'], [100, '+0.1s'], [1000, '+1s']].forEach(function (x) {
      r2.appendChild(pill(x[1], false, function () { if (sync) { sync.manual = true; } setOffset(offsetMs + x[0], false); }, !cues.length));
    });
    r2.appendChild(pill('Reset', false, function () { if (sync) { sync.manual = true; } setOffset(0, false); }, !cues.length || !offsetMs));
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

  // ================================================================ chat: times, typing, "seen", ding, pop-ups
  var chatPanel = $('chatPanel'), chatLog = $('chatLog'), chatInput = $('chatInput');
  var chatHeadSpan = document.querySelector('#chatPanel .chatHead span');
  var chatStatus = el('div', 'wx-chatstatus');
  if (chatHeadSpan) { chatHeadSpan.appendChild(chatStatus); }
  var peerChat = { open: null, typingUntil: 0 };
  var lastInId = null, seenSent = null, sentOpen = null;
  var myMsgs = {};
  var receipt = el('div', 'wx-receipt');
  function hhmm() { return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }
  function chatVisible() { return !!chatPanel && !chatPanel.classList.contains('closed') && document.visibilityState === 'visible'; }
  function peerHere() { return !!(WT.state && WT.state.connected); }
  function renderChatStatus() {
    var who = partner(), t = '', cls = '';
    if (Date.now() < peerChat.typingUntil) { t = who + ' is typing…'; cls = 'wx-typing'; }
    else if (!peerHere()) { t = WT.state && WT.state.peerName ? who + ' isn\'t here right now' : ''; }
    else if (peerChat.open === true) { t = '● ' + who + ' has the chat open'; cls = 'wx-here'; }
    else if (peerChat.open === false) { t = who + '\'s chat is closed · they get a ding'; }
    if (chatStatus.textContent !== t) { chatStatus.textContent = t; }
    chatStatus.className = 'wx-chatstatus ' + cls;
  }
  setInterval(renderChatStatus, 1000);
  function sendChatState(force) {
    var o = chatVisible();
    if (o !== sentOpen || force) { sentOpen = o; WT.send({ type: 'wx-chat-state', open: o }); }
    if (o) { markSeen(); }
  }
  function markSeen() {
    if (lastInId && lastInId !== seenSent && chatVisible()) { seenSent = lastInId; WT.send({ type: 'wx-chat-seen', id: lastInId }); }
  }
  if (chatPanel && window.MutationObserver) { new MutationObserver(function () { sendChatState(); }).observe(chatPanel, { attributes: true, attributeFilter: ['class'] }); }
  document.addEventListener('visibilitychange', function () { sendChatState(); });
  setInterval(function () { sendChatState(true); }, 15000);

  function mineIds() { return Array.prototype.map.call(chatLog ? chatLog.querySelectorAll('.msg.mine[data-id]') : [], function (n) { return n; }); }
  function renderReceipt() {
    var all = mineIds(), m = all[all.length - 1];
    if (!m) { if (receipt.parentNode) { receipt.parentNode.removeChild(receipt); } return; }
    var st = myMsgs[m.getAttribute('data-id')] || {};
    receipt.textContent = st.seen ? 'Seen ' + st.seen : st.delivered ? (peerChat.open === false ? 'Delivered · chat closed' : 'Delivered') : 'Sent';
    receipt.className = 'wx-receipt' + (st.seen ? ' wx-seen' : '');
    var c = m.querySelector('.content');
    if (c && receipt.parentNode !== c) { c.appendChild(receipt); }
  }
  if (chatLog && window.MutationObserver) {
    new MutationObserver(function () { renderReceipt(); chatLog.scrollTop = chatLog.scrollHeight; }).observe(chatLog, { childList: true });
  }

  // typing…
  var typingSentAt = 0, typingStop = null;
  function stopTyping() { clearTimeout(typingStop); if (typingSentAt) { typingSentAt = 0; WT.send({ type: 'wx-typing', on: false }); } }
  if (chatInput) {
    chatInput.addEventListener('input', function () {
      if (!chatInput.value.trim()) { stopTyping(); return; }
      if (Date.now() - typingSentAt > 2500) { typingSentAt = Date.now(); WT.send({ type: 'wx-typing', on: true }); }
      clearTimeout(typingStop); typingStop = setTimeout(stopTyping, 4000);
    });
    chatInput.addEventListener('blur', stopTyping);
    if (chatInput.form) { chatInput.form.addEventListener('submit', function () { setTimeout(stopTyping, 0); }); }
  }

  // a soft ding (one audio context, unlocked by your first tap: phones block sound before that)
  var dingCtx = null;
  function unlockDing() {
    try {
      if (!dingCtx) { var C = window.AudioContext || window.webkitAudioContext; if (C) { dingCtx = new C(); } }
      if (dingCtx && dingCtx.state !== 'running') { dingCtx.resume(); }
    } catch (e) {}
  }
  document.addEventListener('pointerdown', unlockDing, true);
  document.addEventListener('keydown', unlockDing, true);
  function ding() {
    try {
      if (!dingCtx || dingCtx.state !== 'running') { return; }
      var t = dingCtx.currentTime;
      [[880, 0], [1320, 0.12]].forEach(function (n) {
        var o = dingCtx.createOscillator(), g = dingCtx.createGain();
        o.type = 'sine'; o.frequency.value = n[0];
        g.gain.setValueAtTime(0.0001, t + n[1]);
        g.gain.exponentialRampToValueAtTime(0.25, t + n[1] + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + n[1] + 0.4);
        o.connect(g); g.connect(dingCtx.destination); o.start(t + n[1]); o.stop(t + n[1] + 0.45);
      });
    } catch (e) {}
  }

  // the message pops up on the movie (also in fullscreen) while your chat is closed; tap it to reply
  var pop = el('div', 'wx-msgpop');
  stageEl.appendChild(pop);
  function showPop(text, typing) {
    if (typing && pop.classList.contains('wx-on') && !pop.classList.contains('wx-typingpop')) { return; }
    pop.textContent = text.length > 180 ? text.slice(0, 177) + '…' : text;
    pop.classList.add('wx-on'); pop.classList.toggle('wx-typingpop', !!typing);
    clearTimeout(pop._t); pop._t = setTimeout(function () { pop.classList.remove('wx-on'); }, typing ? 6000 : 7000);
  }
  pop.addEventListener('click', function (e) { e.stopPropagation(); pop.classList.remove('wx-on'); var b = $('chatBtn'); if (b && !chatVisible()) { b.click(); } });

  // ================================================================ who did what (so a sudden pause/jump makes sense)
  var lastCtlToast = '', lastCtlAt = 0, quietUntil = 0;
  function fmtDelta(s) { return s < 90 ? Math.round(s) + ' s' : fmt(s); }
  function controlToast(msg) {
    var m = media();
    if (!m || !m.isReady() || Date.now() < quietUntil) { return; }
    var who = msg.fromName || partner(), t = '';
    if (msg.kind === 'pause') { if (m.isPaused()) { return; } t = '⏸ ' + who + ' paused'; }
    else if (msg.kind === 'play') { if (!m.isPaused()) { return; } t = '▶ ' + who + ' pressed play'; }
    else if (msg.kind === 'seek') {
      var cur = safeTime(); if (cur == null) { return; }
      var d = msg.mediaTime - cur; if (Math.abs(d) < 2) { return; }
      t = (d < 0 ? '⟲ ' : '⟳ ') + who + ' jumped ' + (d < 0 ? 'back ' : 'ahead ') + fmtDelta(Math.abs(d)) + ' · ' + fmt(msg.mediaTime);
    }
    if (!t || (t === lastCtlToast && Date.now() - lastCtlAt < 2000)) { return; }
    lastCtlToast = t; lastCtlAt = Date.now(); toast(t);
  }

  // ================================================================ seek bar on touch screens
  // The page covers the video's own controls (for tap/double-tap), so phones had no way to scrub.
  var bar = null;
  if (coarse) {
    bar = el('div', 'wx-bar');
    var bCur = el('span', 'wx-bt', '0:00'), bTrack = el('div', 'wx-track'), bLeft = el('span', 'wx-bt', '-0:00');
    var bBuf = el('i', 'wx-buf'), bFill = el('i', 'wx-fill'), bKnob = el('i', 'wx-knob');
    bTrack.appendChild(bBuf); bTrack.appendChild(bFill); bTrack.appendChild(bKnob);
    bar.appendChild(bCur); bar.appendChild(bTrack); bar.appendChild(bLeft);
    if (isIOS && video.webkitEnterFullscreen) {
      // iPhone's own full-screen player (with its scrubber); the page's sync keeps working in it.
      var bFs = el('button', 'wx-bfs', '⛶'); bFs.type = 'button'; bFs.title = 'iPhone full screen';
      bFs.addEventListener('click', function (e) { e.stopPropagation(); try { video.webkitEnterFullscreen(); } catch (x) {} });
      bar.appendChild(bFs);
    }
    screenEl.appendChild(bar);
    screenEl.classList.add('wx-hasbar');
    video.controls = false;
    var drag = null;
    var frac = function (e) {
      var r = bTrack.getBoundingClientRect();
      var f = stageEl.classList.contains('wx-rot') ? (e.clientY - r.top) / r.height : (e.clientX - r.left) / r.width;
      return Math.min(1, Math.max(0, f));
    };
    var paintBar = function (t) {
      var d = video.duration || 0, f = d ? t / d : 0;
      bFill.style.width = (f * 100) + '%'; bKnob.style.left = (f * 100) + '%';
      bCur.textContent = fmt(t); bLeft.textContent = '-' + fmt(Math.max(0, d - t));
      var b = 0;
      try { for (var i = 0; i < video.buffered.length; i++) { if (video.buffered.start(i) <= video.currentTime + 1) { b = Math.max(b, video.buffered.end(i)); } } } catch (x) {}
      bBuf.style.width = (d ? b / d * 100 : 0) + '%';
    };
    bar.addEventListener('pointerdown', function (e) { e.stopPropagation(); showControls(); });
    bTrack.addEventListener('pointerdown', function (e) {
      e.preventDefault();
      if (!isFinite(video.duration) || !video.duration) { return; }
      drag = { f: frac(e) };
      try { bTrack.setPointerCapture(e.pointerId); } catch (x) {}
      paintBar(drag.f * video.duration);
    });
    bTrack.addEventListener('pointermove', function (e) { if (!drag) { return; } drag.f = frac(e); paintBar(drag.f * video.duration); showControls(); });
    bTrack.addEventListener('pointerup', function () { if (!drag) { return; } var t = drag.f * video.duration; drag = null; seekTo(t); showControls(); });
    bTrack.addEventListener('pointercancel', function () { drag = null; });
    video.addEventListener('timeupdate', function () { if (!drag) { paintBar(video.currentTime); } });
    setInterval(function () {
      bar.style.display = localVideo() ? '' : 'none';
      if (!drag && localVideo()) { paintBar(video.currentTime); }
    }, 500);
  }

  // ================================================================ cameras: restart a preview the phone froze
  // iPhones pause camera <video>s when the app goes to the background (or Snapchat's browser is
  // closed and reopened); they then stay black. Nudge them back, and say so if the camera itself stopped.
  var camWarned = false;
  function kickCams() {
    ['localVideo', 'remoteVideo'].forEach(function (id) {
      var v = $(id);
      if (v && v.srcObject && v.paused) { try { var p = v.play(); if (p && p.catch) { p.catch(function () {}); } } catch (e) {} }
    });
    var lv = $('localVideo'), s = lv && lv.srcObject;
    var vt = s && s.getVideoTracks ? s.getVideoTracks()[0] : null;
    var camOn = $('camBtn') && !$('camBtn').classList.contains('off');
    if (vt && camOn && vt.readyState === 'ended' && !camWarned) { camWarned = true; toast('Your camera stopped (the phone paused it) · tap 📷 Camera off and on again'); }
    if (vt && vt.readyState === 'live') { camWarned = false; }
  }
  setInterval(kickCams, 3000);
  document.addEventListener('pointerdown', kickCams, true);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') { setTimeout(kickCams, 300); } });

  // ================================================================ ☕ Be right back
  var brb = { me: false, peer: false, counting: false };
  var brbEl = el('div', 'wx-brb'), brbText = el('div', 'wx-brbtext'), brbBtn = el('button', null, 'I\'m back ▶');
  brbBtn.type = 'button';
  brbEl.appendChild(brbText); brbEl.appendChild(brbBtn);
  stageEl.appendChild(brbEl);
  function renderBrb() {
    if (brb.counting) { return; }
    if (brb.me) { brbText.textContent = '☕ Paused for both of you · take your time'; brbBtn.style.display = ''; brbEl.classList.add('wx-on'); }
    else if (brb.peer) { brbText.textContent = '☕ ' + partner() + ' will be right back · paused'; brbBtn.style.display = 'none'; brbEl.classList.add('wx-on'); }
    else { brbEl.classList.remove('wx-on'); }
  }
  function countdown(lead) {
    brb.counting = true; brbBtn.style.display = 'none'; brbEl.classList.add('wx-on');
    var n = 3;
    (function tick() {
      if (n === 0) {
        brb.counting = false; brbEl.classList.remove('wx-on');
        if (lead) { var m = media(); if (m && m.isReady() && m.isPaused()) { var p = m.play(); if (p && p.catch) { p.catch(function () { toast('Tap ▶ to start'); showControls(); }); } } }
        return;
      }
      brbText.textContent = (lead ? 'Playing for both of you in ' : partner() + ' is back · playing in ') + n + '…';
      n--; setTimeout(tick, 1000);
    })();
  }
  function setBrb(on) {
    if (on) {
      var m = media(); if (m && m.isReady() && !m.isPaused()) { m.pause(); }
      brb.me = true; WT.send({ type: 'wx-brb', on: true }); renderBrb();
    } else {
      brb.me = false; WT.send({ type: 'wx-brb', on: false }); countdown(true);
    }
  }
  brbBtn.addEventListener('click', function (e) { e.stopPropagation(); setBrb(false); });
  video.addEventListener('play', function () {
    if (brb.counting) { return; }
    if (brb.me) { brb.me = false; WT.send({ type: 'wx-brb', on: false, silent: true }); }
    brb.peer = false; renderBrb();
  });
  function addBrbButton(container, cls) {
    if (!container) { return; }
    var b = el('button', cls, '☕ BRB'); b.type = 'button'; b.title = 'Be right back: pauses for both of you';
    b.addEventListener('click', function (e) { e.stopPropagation(); if (brb.me) { setBrb(false); } else { setBrb(true); } });
    container.insertBefore(b, container.querySelector('.reacts') || null);
  }
  addBrbButton(document.querySelector('.dock'), 'ctrl');
  addBrbButton($('fsBar'), 'ctrl');


  // ================================================================ bigger partner camera
  // Her camera box: 4 sizes (⤢ cycles), large by default, and shaped like her real picture
  // (a phone held upright is tall), so you see all of her instead of a cropped strip.
  var remoteWrap = $('remoteWrap'), remoteVid = $('remoteVideo');
  var camLevel = load('wx_camsize', coarse ? 1 : 2); // phones: one step smaller to start (the screen is small)
  function camWidths() {
    if (stageEl.classList.contains('wx-pfs')) { return [110, 150, 200, 260]; }
    if (window.innerWidth <= 620) { return [118, 150, 190, 230]; }
    return [176, 260, 360, 480];
  }
  // "Camera off" only disables the picture (the other side still gets black frames), so each page
  // says when its camera is on or off.
  var peerCamOn = null, myCamSent = null;
  function myCamOn() { var b = $('camBtn'); return !!(b && !b.classList.contains('off')); }
  setInterval(function () { var on = myCamOn(); if (on !== myCamSent) { myCamSent = on; WT.send({ type: 'wx-cam', on: on }); } }, 800);
  setInterval(function () { if (myCamSent !== null) { WT.send({ type: 'wx-cam', on: myCamSent }); } }, 10000);
  function remoteCamOff() {
    if (peerCamOn === false) { return true; }
    var off = $('remoteOff'), s = remoteVid && remoteVid.srcObject;
    var vt = s && s.getVideoTracks ? s.getVideoTracks().filter(function (t) { return t.readyState === 'live' && t.enabled && !t.muted; }) : [];
    return (off && !off.classList.contains('hidden')) || !vt.length;
  }
  function layoutCam() {
    if (!remoteWrap) { return; }
    // Their camera is off: a small tile with their name instead of a big black box.
    remoteWrap.classList.toggle('wx-camoff', remoteCamOff());
    var w = camWidths()[camLevel] || 360;
    var ar = (remoteVid && remoteVid.videoWidth && remoteVid.videoHeight) ? remoteVid.videoWidth / remoteVid.videoHeight : 4 / 3;
    // Tall pictures: keep the box from growing taller than ~60% of the screen.
    var maxH = Math.max(120, (stageEl.classList.contains('wx-pfs') ? window.innerHeight * 0.55 : window.innerHeight * 0.6));
    if (w / ar > maxH) { w = Math.round(maxH * ar); }
    remoteWrap.style.setProperty('--wx-cam-w', w + 'px');
    remoteWrap.style.aspectRatio = ar.toFixed(4);
  }
  if (remoteWrap) {
    var camBtn = el('button', 'wx-camsize', '⤢'); camBtn.type = 'button'; camBtn.title = 'Bigger / smaller';
    camBtn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    camBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      camLevel = (camLevel + 1) % 4; store('wx_camsize', camLevel); layoutCam();
      toast(['Small', 'Medium', 'Large', 'Extra large'][camLevel] + ' camera');
    });
    remoteWrap.appendChild(camBtn);
    if (remoteVid) { ['resize', 'loadedmetadata'].forEach(function (ev) { remoteVid.addEventListener(ev, layoutCam); }); }
    window.addEventListener('resize', layoutCam);
    if (window.MutationObserver) { new MutationObserver(layoutCam).observe(stageEl, { attributes: true, attributeFilter: ['class'] }); }
    setInterval(layoutCam, 1500);
    layoutCam();
  }

  // ================================================================ phone layout
  // On phones: no rows of buttons. Sideways = the movie edge to edge; a tap shows ⟲ ▶ ⟳, the seek bar
  // and one row of icons (✕ 🎙 📷 💬 ❤️ ⋯); everything else lives in the ⋯ sheet. Only your partner's
  // camera shows (your own flashes up for a moment when you turn it on).
  var phone = coarse && Math.min(screen.width || 9999, screen.height || 9999) <= 520;
  if (phone) {
    document.documentElement.classList.add('wx-phone');
    if (load('wx_selfview', false)) { document.documentElement.classList.add('wx-selfview'); }
    var mbar = el('div', 'wx-mbar');
    var mk = function (txt, title, fn) {
      var b = el('button', 'wx-mbtn', txt); b.type = 'button'; b.title = title;
      b.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
      b.addEventListener('click', function (e) { e.stopPropagation(); fn(); showControls(); });
      mbar.appendChild(b); return b;
    };
    var clickEl = function (id) { var x = $(id); if (x) { x.click(); } };
    mbar.appendChild(fsBtn); // ⤢ / ✕ landscape
    var micB = mk('🎙', 'Mic', function () { clickEl('micBtnFS'); });
    var camB = mk('📷', 'Camera', function () { clickEl('camBtnFS'); });
    var chatB = mk('💬', 'Chat', function () { clickEl('chatBtnFS'); });
    var chatBadge = el('span', 'wx-mbadge'); chatBadge.style.display = 'none'; chatB.appendChild(chatBadge);
    mk('❤️', 'Send a heart', function () { var r = document.querySelector('#reactsFS button[data-e="❤️"]') || document.querySelector('#reacts button[data-e="❤️"]'); if (r) { r.click(); } });
    mk('⋯', 'More', function () { openSheet(true); });
    screenEl.appendChild(mbar);
    // Upright the movie is small: the icons sit in a strip under it instead of on top of it.
    var placeMbar = function () {
      var target = stageEl.classList.contains('wx-pfs') ? screenEl : stageEl;
      if (mbar.parentNode !== target) {
        if (target === stageEl) { stageEl.insertBefore(mbar, screenEl.nextSibling); } else { screenEl.appendChild(mbar); }
      }
    };
    if (window.MutationObserver) { new MutationObserver(placeMbar).observe(stageEl, { attributes: true, attributeFilter: ['class'] }); }
    placeMbar();

    // Keep icons in step with the real buttons (mic/camera on or off, unread messages).
    var camWasOn = false;
    var syncIcons = function () {
      var micOff = $('micBtnFS') && $('micBtnFS').classList.contains('off');
      micB.textContent = micOff ? '🔇' : '🎙'; micB.classList.toggle('wx-off', !!micOff);
      var camOn = $('camBtnFS') && !$('camBtnFS').classList.contains('off');
      camB.classList.toggle('wx-off', !camOn); camB.title = camOn ? 'Camera on' : 'Camera off';
      if (camOn && !camWasOn) { stageEl.classList.add('wx-selfflash'); setTimeout(function () { stageEl.classList.remove('wx-selfflash'); }, 4000); }
      camWasOn = camOn;
      var b = $('chatBadgeFS'), n = b && !b.classList.contains('hidden') ? b.textContent : '';
      chatBadge.textContent = n; chatBadge.style.display = n ? '' : 'none';
      stageEl.classList.toggle('wx-nomovie', !localVideo());
    };
    setInterval(syncIcons, 600); syncIcons();

    // ⋯ sheet
    var sheet = el('div', 'wx-sheet'), sin = el('div', 'wx-sheet-in');
    sheet.appendChild(sin); stageEl.appendChild(sheet);
    sheet.addEventListener('click', function (e) { if (e.target === sheet) { openSheet(false); } });
    sheet.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    var openSheet = function (on) { if (on) { buildSheet(); } sheet.classList.toggle('wx-on', on); panelOpen = on || !panel.classList.contains('wx-closed'); if (!on) { showControls(); } else { center.classList.remove('wx-hide'); } };
    var buildSheet = function () {
      sin.textContent = '';
      sin.appendChild(el('div', 'wx-sheet-grab'));
      var rr = el('div', 'wx-sheet-reacts');
      ['❤️', '😂', '😮', '😍', '🥹', '👏'].forEach(function (em) {
        var b = el('button', null, em); b.type = 'button';
        b.addEventListener('click', function () { var r = document.querySelector('#reactsFS button[data-e="' + em + '"]') || document.querySelector('#reacts button[data-e="' + em + '"]'); if (r) { r.click(); } openSheet(false); });
        rr.appendChild(b);
      });
      sin.appendChild(rr);
      var grid = el('div', 'wx-sheet-grid');
      var tile = function (icon, label, fn) {
        var t = el('button', 'wx-tile'); t.type = 'button';
        t.appendChild(el('b', null, icon)); t.appendChild(el('span', null, label));
        t.addEventListener('click', function () { openSheet(false); fn(); });
        grid.appendChild(t);
      };
      if (window.WTL) { tile('📚', 'Our library', function () { window.WTL.open(); }); }
      tile('🎬', 'Subtitles & speed', function () { openPanel(true); });
      tile('☕', brb.me ? 'I\'m back' : 'Be right back', function () { setBrb(!brb.me); });
      var callsHidden = $('calls') && $('calls').classList.contains('hidden');
      tile(callsHidden ? '👀' : '🫥', callsHidden ? 'Show cameras' : 'Hide cameras', function () { clickEl('camsToggleFS'); });
      var selfOn = document.documentElement.classList.contains('wx-selfview');
      tile('🙋', selfOn ? 'Hide my camera' : 'Show my camera', function () { document.documentElement.classList.toggle('wx-selfview', !selfOn); store('wx_selfview', !selfOn); });
      tile('🔈', 'Can\'t hear ' + partner() + '?', soundCheck);
      tile('⤢', 'Camera size', function () { var cb = document.querySelector('#remoteWrap .wx-camsize'); if (cb) { cb.click(); } });
      tile('📁', 'Another movie', function () { clickEl('file2'); });
      tile('▶️', 'YouTube', function () { clickEl('ytOpenBtn2'); });
      tile('🔗', 'Invite link', function () { clickEl('inviteBtn'); toast('Invite link copied'); });
      tile(document.getElementById('themeToggle') && $('themeToggle').textContent.indexOf('☀') >= 0 ? '☀️' : '🌙', 'Theme', function () { clickEl('themeToggle'); });
      sin.appendChild(grid);
    };

    // Quick emoji replies above the chat box.
    var form = $('chatForm');
    if (form && form.parentNode) {
      var quick = el('div', 'wx-quick');
      ['😂', '❤️', '😮', '👍', '🙈', '😭'].forEach(function (em) {
        var b = el('button', null, em); b.type = 'button';
        b.addEventListener('click', function () { var i = $('chatInput'); i.value = em; if (form.requestSubmit) { form.requestSubmit(); } else { form.dispatchEvent(new Event('submit', { cancelable: true })); } });
        quick.appendChild(b);
      });
      form.parentNode.insertBefore(quick, form);
    }
  }
  // ================================================================ sound check: who can't hear whom
  // A green ring on their camera while their voice arrives, a glow on your mic button while it picks
  // you up, a 🔇 badge when their mic is off, and "Can't hear?" which finds out which side is the
  // problem and fixes what it can (mic stopped / browser blocked the sound).
  var snd = { hist: [], peerMic: null, fixAt: 0 };
  function micState() { var b = $('micBtn'); if (!b) { return 'none'; } if (/No mic/.test(b.textContent)) { return 'none'; } return b.classList.contains('off') ? 'off' : 'on'; }
  function myAudioTrack() { var s = WT.state.localStream; return s && s.getAudioTracks ? s.getAudioTracks()[0] : null; }
  function readAudioStats() {
    var pc = WT.state.pc;
    if (!pc || !pc.getStats) { return Promise.resolve(null); }
    return pc.getStats().then(function (r) {
      var o = { inPk: 0, inLvl: -1, srcLvl: -1 };
      r.forEach(function (s) {
        var kind = s.kind || s.mediaType;
        if (kind !== 'audio') { return; }
        if (s.type === 'inbound-rtp') { o.inPk += s.packetsReceived || 0; if (typeof s.audioLevel === 'number') { o.inLvl = Math.max(o.inLvl, s.audioLevel); } }
        if (s.type === 'track' && s.remoteSource && typeof s.audioLevel === 'number') { o.inLvl = Math.max(o.inLvl, s.audioLevel); }
        if (s.type === 'media-source' && typeof s.audioLevel === 'number') { o.srcLvl = Math.max(o.srcLvl, s.audioLevel); }
      });
      return o;
    }).catch(function () { return null; });
  }
  function recentSnd(ms) { var now = Date.now(); return snd.hist.filter(function (x) { return now - x.t < ms; }); }
  var hearPill = el('button', 'wx-hearpill'); hearPill.type = 'button';
  stageEl.appendChild(hearPill);
  function unblockRemote() {
    var rv = $('remoteVideo'); if (!rv) { return; }
    rv.muted = false; rv.volume = 1;
    try { var p = rv.play(); if (p && p.catch) { p.catch(function () {}); } } catch (e) {}
    var ab = $('audioBar'); if (ab) { ab.classList.add('hidden'); }
  }
  hearPill.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
  hearPill.addEventListener('click', function (e) { e.stopPropagation(); unblockRemote(); hearPill.classList.remove('wx-on'); });
  var hnote = el('div', 'wx-banner wx-hnote'), hnText = el('span', 'wx-btext'), hnClose = el('button', 'wx-ghost', '✕');
  hnClose.type = 'button'; hnote.appendChild(hnText); hnote.appendChild(hnClose); stageEl.appendChild(hnote);
  var hnTimer = null;
  hnClose.addEventListener('click', function (e) { e.stopPropagation(); hnote.classList.remove('wx-on'); });
  function hearNote(text, ok) {
    hnText.textContent = text; hnote.classList.toggle('wx-ok', !!ok); hnote.classList.add('wx-on');
    clearTimeout(hnTimer); hnTimer = setTimeout(function () { hnote.classList.remove('wx-on'); }, 20000);
  }
  var talkUntil = 0, liveUntil = 0;
  setInterval(function () {
    readAudioStats().then(function (o) {
      if (!o) { return; }
      var now = Date.now(), prev = snd.hist.length ? snd.hist[snd.hist.length - 1] : null;
      o.t = now; o.flow = !!(prev && o.inPk > prev.inPk);
      snd.hist.push(o); while (snd.hist.length && now - snd.hist[0].t > 20000) { snd.hist.shift(); }
      if (o.inLvl > 0.02) { talkUntil = now + 450; }
      if (o.srcLvl > 0.02 && micState() === 'on') { liveUntil = now + 450; }
      if (remoteWrap) { remoteWrap.classList.toggle('wx-talk', now < talkUntil); }
      var live = now < liveUntil;
      ['micBtn', 'micBtnFS'].forEach(function (id) { var b = $(id); if (b) { b.classList.toggle('wx-live', live); } });
      var mb = document.querySelector('.wx-mbtn[title="Mic"]'); if (mb) { mb.classList.toggle('wx-live', live); }
      // Their sound is arriving but the browser holds the box paused/muted: one tap fixes it.
      var rv = $('remoteVideo');
      if (o.flow && rv && rv.srcObject && (rv.paused || rv.muted)) { hearPill.textContent = '🔊 Tap to hear ' + partner(); hearPill.classList.add('wx-on'); }
      else if (!rv || (!rv.paused && !rv.muted)) { hearPill.classList.remove('wx-on'); }
    });
  }, 500);
  // Your mic stopped (Bluetooth headset switched, another app took it, the laptop slept): get it back.
  function fixMic(why) {
    snd.fixAt = Date.now();
    var s = WT.state.localStream, pc = WT.state.pc;
    if (!s || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { return Promise.resolve(false); }
    var old = myAudioTrack(), wasOn = micState() !== 'off';
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(function (ns) {
      var nt = ns.getAudioTracks()[0]; if (!nt) { return false; }
      nt.enabled = wasOn;
      var sender = null;
      if (pc && pc.getSenders) { pc.getSenders().forEach(function (x) { if (!sender && x.track && (x.track === old || x.track.kind === 'audio')) { sender = x; } }); }
      if (!sender && pc && pc.getTransceivers) { pc.getTransceivers().forEach(function (x) { if (!sender && x.receiver && x.receiver.track && x.receiver.track.kind === 'audio') { sender = x.sender; } }); }
      if (old) { try { s.removeTrack(old); old.stop(); } catch (e) {} }
      s.addTrack(nt);
      if (why) { toast(why); }
      return sender ? sender.replaceTrack(nt).then(function () { return true; }, function () { return false; }) : false;
    }).catch(function () { hearNote('Couldn\'t get your mic. Allow it with the 🔒 icon at the left of the address bar, then reload.'); return false; });
  }
  setInterval(function () {
    var t = myAudioTrack();
    if (t && t.readyState === 'ended' && Date.now() - snd.fixAt > 15000) { fixMic('Your mic stopped · reconnected it'); }
  }, 2000);
  // Tell the other side whether your mic is on.
  var micSent = null;
  setInterval(function () { var m = micState(); if (m !== micSent) { micSent = m; WT.send({ type: 'wx-mic', state: m }); } }, 800);
  setInterval(function () { if (micSent !== null) { WT.send({ type: 'wx-mic', state: micSent }); } }, 10000);
  var micBadge = el('div', 'wx-micbadge', '🔇');
  if (remoteWrap) { remoteWrap.appendChild(micBadge); }
  function peerMic(state) {
    var was = snd.peerMic; snd.peerMic = state;
    if (remoteWrap) { remoteWrap.classList.toggle('wx-micoff', state !== 'on'); }
    if (was === 'on' && state === 'off') { toast('🔇 ' + partner() + ' muted their mic'); }
    if (was === 'off' && state === 'on') { toast('🎙 ' + partner() + '\'s mic is on'); }
  }
  // "Can't hear them?"
  function soundCheck() {
    unblockRemote();
    if (!WT.state.pc) { toast('Nobody is in the call yet'); return; }
    var r = recentSnd(10000);
    var flow = r.length > 1 && r[r.length - 1].inPk > r[0].inPk;
    var voice = r.some(function (x) { return x.inLvl > 0.02; });
    WT.send({ type: 'wx-cant-hear', flow: flow, voice: voice });
    var who = partner();
    if (snd.peerMic === 'off') { hearNote('🔇 ' + who + '\'s mic is off. They\'ve been asked to turn it on.'); }
    else if (snd.peerMic === 'none') { hearNote(who + '\'s browser has no mic. They\'ve been told how to allow it.'); }
    else if (!flow) { hearNote('No sound is coming from ' + who + '. Reconnecting their mic, try again in a few seconds.'); }
    else if (voice) { hearNote(who + '\'s voice reaches this device (the green ring on their camera moves when they talk). Turn up the volume, or check which speakers/headphones the sound goes to.', true); }
    else { hearNote('Sound comes from ' + who + ' but it\'s silent. Their mic is being reconnected; ask them to say something.'); }
  }
  if (remoteWrap) {
    var hearBtn = el('button', 'wx-hearbtn', '🔈?'); hearBtn.type = 'button'; hearBtn.title = 'Can\'t hear them?';
    hearBtn.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    hearBtn.addEventListener('click', function (e) { e.stopPropagation(); soundCheck(); });
    remoteWrap.appendChild(hearBtn);
  }
  function onCantHear(msg) {
    var m = micState(), who = msg.fromName || partner();
    var mine = recentSnd(10000).some(function (x) { return x.srcLvl > 0.02; });
    if (m === 'off') { hearNote('🔇 ' + who + ' can\'t hear you: your mic is off. Tap 🎙 to turn it on.'); return; }
    if (m === 'none') { hearNote(who + ' can\'t hear you: this browser has no mic. Allow it with the 🔒 icon at the left of the address bar, then reload.'); return; }
    if (msg.voice) { hearNote(who + ' can\'t hear you, but your voice reaches their device. It\'s their volume or speakers.'); return; }
    if (!mine) { hearNote(who + ' can\'t hear you and your mic picks up nothing. Reconnecting it… If that doesn\'t help, check the mic chosen in the 🔒 icon by the address bar, or Windows Sound settings → Input.'); }
    else { hearNote(who + ' can\'t hear you. Reconnecting your mic…'); }
    fixMic();
  }

  // ================================================================ messages for the features above
  function moreOnMessage(msg) {
    switch (msg.type) {
      case 'chat':
        if (msg.id) { lastInId = msg.id; WT.send({ type: 'wx-chat-ack', id: msg.id }); }
        peerChat.typingUntil = 0;
        if (chatVisible()) { setTimeout(markSeen, 50); }
        else { ding(); showPop((msg.fromName || partner()) + ': ' + String(msg.text || ''), false); }
        renderChatStatus();
        break;
      case 'wx-cam':
        peerCamOn = !!msg.on;
        if ($('remoteOff')) { $('remoteOff').classList.toggle('hidden', peerCamOn); }
        layoutCam();
        break;
      case 'wx-mic':
        peerMic(msg.state);
        break;
      case 'wx-cant-hear':
        onCantHear(msg);
        break;
      case 'wx-chat-ack':
        if (msg.id) { (myMsgs[msg.id] = myMsgs[msg.id] || {}).delivered = true; renderReceipt(); }
        break;
      case 'wx-chat-seen':
        if (msg.id) {
          var all = mineIds(), when = hhmm();
          for (var i = 0; i < all.length; i++) {
            var id = all[i].getAttribute('data-id'); var st = (myMsgs[id] = myMsgs[id] || {});
            st.delivered = true; if (!st.seen) { st.seen = when; }
            if (id === msg.id) { break; }
          }
          renderReceipt();
        }
        break;
      case 'wx-chat-state':
        peerChat.open = !!msg.open; renderChatStatus(); renderReceipt();
        break;
      case 'wx-typing':
        peerChat.typingUntil = msg.on ? Date.now() + 6000 : 0; renderChatStatus();
        if (msg.on && !chatVisible()) { showPop(partner() + ' is typing…', true); }
        else if (!msg.on && pop.classList.contains('wx-typingpop')) { pop.classList.remove('wx-on'); }
        break;
      case 'control':
        controlToast(msg);
        break;
      case 'wx-brb':
        if (msg.on) { brb.peer = true; renderBrb(); }
        else { brb.peer = false; if (msg.silent) { renderBrb(); } else { countdown(false); } }
        break;
      case 'joined':
      case 'peer-joined':
        quietUntil = Date.now() + 3000; sentOpen = null; myCamSent = null; micSent = null;
        setTimeout(function () { sendChatState(true); }, 1200);
        if (brb.me) { setTimeout(function () { WT.send({ type: 'wx-brb', on: true }); }, 1500); }
        break;
      case 'peer-left':
        peerCamOn = null;
        snd.peerMic = null; if (remoteWrap) { remoteWrap.classList.remove('wx-micoff', 'wx-talk'); }
        peerChat.open = null; peerChat.typingUntil = 0; brb.peer = false; renderBrb(); renderChatStatus();
        break;
    }
  }

  refreshVisibility();
})();
