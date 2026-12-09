/* CRAYDL landing pages (/, /deck, /homeowners): vanilla JS, no dependencies.
   Tracking (2026-11-18, see PIXEL_PLAN.md): the pixel base code in each page's <head> fires ViewContent on load
   (skipped on the ?booked=true confirmation). This file fires exactly ONE event: fbq('track','Lead'), once per
   browser session, only when the booked confirmation renders (calendar booking message or ?booked=true), with an
   eventID equal to the webhook's meta_event_id so the CAPI Lead (/api/meta/track) is deduplicated. Nothing fires
   on any form screen, the contact submit, the software claim or the not-ready path.
   Lead form (2026-12-04, ORDER 1203v/1203w/1203x): the avatar-first flow, see "Lead form" below. */
/* craydl.com copy (2026-12-08): runs inside /intake/form.html, framed by /book-now.html. Changes from trycraydl.com:
   uploads go to window.CRAYDL_UPLOAD_API (Google Drive via an AWS Lambda) or fall back to the paste-a-link field;
   no Vercel Blob and no Meta CAPI relay; leads carry lead_source=craydl.com and the source-craydl-com tag;
   the parent page is told about height changes and bookings (postMessage) so it can size the frame and
   fire craydl.com's own Google Ads / Meta conversions. */
(function () {
  'use strict';

  var CONFIG = {
    calendarBase: 'https://api.leadconnectorhq.com/widget/booking/LAbd5bA0XCLXKkogNnar',
    calendarId: 'LAbd5bA0XCLXKkogNnar',
    calendarScript: 'https://link.msgsndr.com/js/form_embed.js',
    calendarOrigin: 'https://api.leadconnectorhq.com',
    pixelId: '3177691705765870',
    variant: (document.body && document.body.getAttribute('data-variant')) || 'vsl'
  };

  var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var existing = document.querySelector('script[src="' + src + '"]');
      if (existing) {
        if (existing.getAttribute('data-loaded') === '1') return resolve();
        existing.addEventListener('load', function () { resolve(); });
        existing.addEventListener('error', reject);
        return;
      }
      var s = document.createElement('script');
      s.src = src; s.async = true;
      s.onload = function () { s.setAttribute('data-loaded', '1'); resolve(); };
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  // craydl.com: talk to /book-now.html (same origin) when framed
  function tellParent(msg) {
    try { if (window.parent && window.parent !== window) window.parent.postMessage(msg, window.location.origin); } catch (e) { /* no parent */ }
  }
  (function reportHeight() {
    if (window.parent === window) return;
    var last = '';
    // Question steps are built to fit one screen (CSS 100dvh chain), so the parent sizes the frame to its viewport
    // ("fit"). Calendar / booked / software screens are long: the parent sizes the frame to their content.
    function send() {
      var panel = document.querySelector('.cf-panel');
      var state = panel ? panel.getAttribute('data-state') : 'form';
      var fit = state !== 'booked' && state !== 'software' && state !== 'calendar';
      var h = fit ? 0 : Math.ceil(document.querySelector('main').getBoundingClientRect().height + 8);
      var key = fit ? 'fit' : String(Math.round(h / 4));
      if (key !== last) { last = key; tellParent({ type: 'craydl-height', fit: fit, height: h }); }
    }
    if (window.ResizeObserver) new ResizeObserver(send).observe(document.documentElement);
    window.addEventListener('load', send);
    setInterval(send, 1000);
  })();

  function focusQuietly(el) {
    try { if (el) el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  /* ---------- Vidalytics (standard loader: loader.min.js -> player.min.js -> new Vidalytics.Embed().run(id)) ----------
     Our code never requests autoplay and never calls play(); autoplay, chapters, captions and the player colour
     are configured in the Vidalytics dashboard. */
  var vidalyticsStarted = {};
  function runVidalytics(el) {
    if (!el) return;
    var id = el.id, base = el.getAttribute('data-vidalytics-base');
    if (!id || !base || vidalyticsStarted[id]) return;
    vidalyticsStarted[id] = true;
    var w = window;
    if (!w.Vidalytics) w.Vidalytics = {};
    if (!w.VidalyticsL) w.VidalyticsL = {};
    if (!w._vidalytics) w._vidalytics = {};
    loadScript(base + 'loader.min.js').then(function () {
      var LoaderCtor = w.VidalyticsL && w.VidalyticsL.Loader;
      if (typeof LoaderCtor !== 'function') throw new Error('Vidalytics loader unavailable');
      var loader = new LoaderCtor();
      loader.loadScript(base + 'player.min.js', function () {
        try {
          var Embed = w.Vidalytics && w.Vidalytics.Embed;
          new Embed().run(id);
          var frame = el.closest('.vsl__frame');
          if (frame) watchPlayerReady(el, frame);
        } catch (e) { vidalyticsStarted[id] = false; }
      });
    }).catch(function () { vidalyticsStarted[id] = false; });
  }
  function watchPlayerReady(el, frame) {
    var done = function () {
      frame.classList.add('is-ready');
      var facade = frame.querySelector('.vsl__placeholder');
      if (facade) {
        if (document.activeElement === facade) focusQuietly(el.querySelector('button, [tabindex], iframe') || el);
        facade.tabIndex = -1;
        facade.setAttribute('aria-hidden', 'true');
      }
    };
    if (el.children.length) { setTimeout(done, 300); return; }
    var mo = new MutationObserver(function () {
      if (el.children.length) { mo.disconnect(); setTimeout(done, 300); }
    });
    mo.observe(el, { childList: true });
    setTimeout(function () { mo.disconnect(); done(); }, 8000);
  }

  // Hero VSL: the player loads the moment the visitor touches, scrolls or types anything, or on its own once the page
  // has settled (VSL_IDLE_MS after load, when the browser is idle). Its player code is heavy, so it never competes with
  // the page's first paint. A tap on the video itself always plays (see playWhenReady). The thumbnail covers the
  // reserved 16:9 box until the player has rendered: no empty frame, no layout shift.
  var VSL_IDLE_MS = 3500;
  function initHeroVsl() {
    var el = document.getElementById('vidalytics_embed_q5EnhTu9MYICAYKs');
    if (!el) return;
    var events = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'scroll', 'wheel'];
    var start = function () {
      events.forEach(function (ev) { window.removeEventListener(ev, start, { passive: true }); });
      runVidalytics(el);
    };
    events.forEach(function (ev) { window.addEventListener(ev, start, { passive: true, once: true }); });
    var idle = function () {
      setTimeout(function () {
        if ('requestIdleCallback' in window) window.requestIdleCallback(start, { timeout: 1500 }); else start();
      }, VSL_IDLE_MS);
    };
    if (document.readyState === 'complete') idle(); else window.addEventListener('load', idle, { once: true });
    var frame = document.getElementById('vsl-frame');
    var facade = frame && frame.querySelector('.vsl__placeholder');
    if (!facade) return;
    // A tap that lands before the player is ready is not lost: show a loading ring, then press the player's own
    // Play button the moment it exists (unless the player already started the video itself). Never plays without a tap.
    var pending = false;
    function playWhenReady() {
      if (pending || frame.classList.contains('is-ready')) return;
      pending = true;
      frame.classList.add('is-loading');
      runVidalytics(el);   // a tap before the page finished loading starts the player now
      var tries = 0;
      (function pressPlay() {
        var playing = Array.prototype.some.call(el.querySelectorAll('video:not(.Thumbnail__video)'), function (v) { return !v.paused && !v.muted; });
        var btn = el.querySelector('.BigControls__button--primary[aria-label="Play"]') || el.querySelector('button[aria-label="Play"]');
        if (playing) { frame.classList.remove('is-loading'); return; }
        if (btn && frame.classList.contains('is-ready')) { btn.click(); frame.classList.remove('is-loading'); return; }
        if (++tries < 100) setTimeout(pressPlay, 100); else frame.classList.remove('is-loading');   // give up after ~10 s
      })();
    }
    facade.addEventListener('click', playWhenReady);
    if (window.__vslTap) playWhenReady();   // tapped before this script ran (inline onclick in index.html)
  }

  /* ---------- Fade-up on scroll (once) ---------- */
  function initReveal() {
    var els = document.querySelectorAll('.reveal');
    if (reduceMotion || !('IntersectionObserver' in window)) {
      els.forEach(function (el) { el.classList.add('is-in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) { entry.target.classList.add('is-in'); io.unobserve(entry.target); }
      });
    }, { rootMargin: '0px 0px -40px 0px', threshold: 0.01 });
    els.forEach(function (el) { io.observe(el); });
  }

  /* ---------- Booking CTAs open the application pop-up ----------
     Every booking button keeps its href (#apply / #apply-2), so without JS (or without <dialog> support) it still
     jumps to the inline form. With JS, the click is intercepted and the pop-up instance opens instead. */
  var apps = [];
  // 2026-11-18 pages have no pop-up: booking buttons (hero, sticky bar, deck slide 10) scroll to the one application
  // without changing the URL hash, so nothing in the page (or Meta's history listener) sees a navigation.
  function initAnchorScroll() {
    document.querySelectorAll('.js-open-apply, [data-deck-cta]').forEach(function (a) {
      a.addEventListener('click', function (e) {
        if (e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        var target = document.getElementById((a.getAttribute('href') || '').replace('#', ''));
        if (!target) return;
        e.preventDefault();
        if (target.classList.contains('js-app')) ensureVisible(target);   // 1204h: the form block lands centred
        else target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
        var t = target.querySelector('.cf__h') || target.querySelector('legend.q__legend:not([hidden] *)');   // never an input: no keyboard pop on phones
        setTimeout(function () { focusQuietly(t || target); }, reduceMotion ? 0 : 450);
      });
    });
  }
  function initModal() {
    var dialog = document.getElementById('apply-modal');
    var supported = !!(dialog && typeof dialog.showModal === 'function');
    var modalApp = supported ? apps.filter(function (a) { return a.panel.closest('dialog') === dialog; })[0] : null;
    if (!modalApp) { initAnchorScroll(); return; }
    var opener = null;
    var root = document.documentElement;

    function lockScroll() {
      var gap = window.innerWidth - root.clientWidth;   // keep the page from jumping when the scrollbar goes away
      if (gap > 0) document.body.style.paddingRight = gap + 'px';
      root.classList.add('is-modal-open');
    }
    function unlockScroll() {
      root.classList.remove('is-modal-open');
      document.body.style.paddingRight = '';
    }
    function open(from) {
      if (dialog.open) return;
      opener = from || document.activeElement;
      lockScroll();
      dialog.showModal();
      modalApp.onOpen();
    }
    function close() { if (dialog.open) dialog.close(); }

    document.querySelectorAll('.js-open-apply').forEach(function (a) {
      a.addEventListener('click', function (e) {
        if (e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        open(a);
      });
    });
    dialog.querySelector('[data-close]').addEventListener('click', close);
    dialog.addEventListener('close', function () {
      unlockScroll();
      var o = opener; opener = null;
      if (o && document.contains(o)) { try { o.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
    });
    // Backdrop click closes the pop-up only before anything has been typed or picked (no accidental loss).
    dialog.addEventListener('click', function (e) {
      if (e.target !== dialog) return;
      var r = dialog.getBoundingClientRect();
      var outside = e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      if (outside && !modalApp.isDirty()) close();
    });
  }

  /* ---------- Sticky bar (mobile only; CSS hides it at >= 768px) ----------
     Shown once the hero buttons have scrolled away; hidden while the hero buttons or ANY application panel
     is in view, so it can never cover a Continue / See Available Times button. */
  function initStickyBar() {
    var bar = document.getElementById('stickybar');
    if (!bar) return;
    if ('inert' in bar) bar.inert = true;
    if (!('IntersectionObserver' in window)) return;
    var heroCta = document.getElementById('hero-cta');
    var inlineApps = Array.prototype.slice.call(document.querySelectorAll('.js-app')).filter(function (p) { return !p.closest('dialog'); });
    var blockers = [heroCta].concat(inlineApps).filter(Boolean);
    var visible = new Map();
    var heroPassed = false;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        visible.set(en.target, en.isIntersecting);
        if (en.target === heroCta) heroPassed = !en.isIntersecting && en.boundingClientRect.top < 0;
      });
      var blocked = false;
      visible.forEach(function (v) { if (v) blocked = true; });
      var on = heroPassed && !blocked;
      bar.classList.toggle('is-on', on);
      if ('inert' in bar) bar.inert = !on;
    });
    blockers.forEach(function (el) { io.observe(el); });
  }

  /* ---------- Lazy posters (keeps below-the-fold images off the critical path) ---------- */
  function initLazyPosters() {
    var vids = document.querySelectorAll('video[data-poster]');
    function apply(v) { if (!v.getAttribute('poster')) v.setAttribute('poster', v.getAttribute('data-poster')); }
    if (!('IntersectionObserver' in window)) { vids.forEach(apply); return; }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) { if (e.isIntersecting) { apply(e.target); io.unobserve(e.target); } });
    }, { rootMargin: '800px 0px' });
    vids.forEach(function (v) { io.observe(v); });
  }

  /* ---------- Muted b-roll videos (lazy: src is set only when the video nears the viewport) ---------- */
  function loadVideo(v) {
    if (v.getAttribute('data-loaded')) return;
    if (!v.getAttribute('poster') && v.getAttribute('data-poster')) v.setAttribute('poster', v.getAttribute('data-poster'));
    v.src = v.getAttribute('data-src');
    v.setAttribute('data-loaded', '1');
  }
  function playMuted(v) {
    if (reduceMotion) return; // reduced motion: no autoplay, native controls / poster only
    v.muted = true;
    var p = v.play(); if (p && p.catch) p.catch(function () {});
  }
  function initLoop() {
    var vids = document.querySelectorAll('.js-loop');
    if (!vids.length || !('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        var v = entry.target;
        if (entry.isIntersecting) {
          if (reduceMotion && !v.hasAttribute('controls')) return;
          loadVideo(v);
          if (!v.hasAttribute('data-user-paused')) playMuted(v);
        } else if (v.getAttribute('data-loaded') && !v.paused) { v.pause(); }
      });
    }, { rootMargin: '200px 0px' });
    vids.forEach(function (v) {
      // Respect a viewer who pauses with the native controls: do not restart it on scroll.
      v.addEventListener('pause', function () { if (v.getAttribute('data-autopause') !== '1' && isVisible(v)) v.setAttribute('data-user-paused', '1'); });
      v.addEventListener('play', function () { v.removeAttribute('data-user-paused'); });
      io.observe(v);
    });
  }
  function isVisible(el) {
    var r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < (window.innerHeight || document.documentElement.clientHeight);
  }

  /* ---------- How we solve it: tabs swap the copy and the video ---------- */
  function initSolve() {
    var root = document.querySelector('.solve');
    if (!root) return;
    var tabs = Array.prototype.slice.call(root.querySelectorAll('[role="tab"]'));
    var inView = false;
    function panelOf(tab) { return document.getElementById(tab.getAttribute('aria-controls')); }
    function activeVideo() {
      var t = root.querySelector('[role="tab"][aria-selected="true"]');
      var p = t && panelOf(t);
      return p ? p.querySelector('video') : null;
    }
    function syncVideo() {
      tabs.forEach(function (t) {
        var v = panelOf(t) && panelOf(t).querySelector('video');
        if (v && t.getAttribute('aria-selected') !== 'true' && !v.paused) v.pause();
      });
      var v = activeVideo();
      if (!v) return;
      if (v.getAttribute('data-poster') && !v.getAttribute('poster')) v.setAttribute('poster', v.getAttribute('data-poster'));
      if (!inView) { if (!v.paused) v.pause(); return; }
      if (reduceMotion) { v.setAttribute('controls', ''); loadVideo(v); return; }
      loadVideo(v);
      playMuted(v);
    }
    function select(tab, focus) {
      tabs.forEach(function (t) {
        var on = t === tab;
        t.setAttribute('aria-selected', String(on));
        t.tabIndex = on ? 0 : -1;
        var p = panelOf(t); if (p) p.hidden = !on;
      });
      if (focus) tab.focus();
      syncVideo();
    }
    tabs.forEach(function (tab, i) {
      tab.addEventListener('click', function () { select(tab, false); });
      tab.addEventListener('keydown', function (e) {
        var n = null;
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = tabs[(i + 1) % tabs.length];
        else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = tabs[(i - 1 + tabs.length) % tabs.length];
        else if (e.key === 'Home') n = tabs[0];
        else if (e.key === 'End') n = tabs[tabs.length - 1];
        if (n) { e.preventDefault(); select(n, true); }
      });
    });
    if (!('IntersectionObserver' in window)) return;
    var io = new IntersectionObserver(function (entries) {
      inView = entries.some(function (e) { return e.isIntersecting; });
      syncVideo();
    }, { rootMargin: '200px 0px' });
    root.querySelectorAll('.solve__media').forEach(function (m) { io.observe(m); });
  }

  /* ---------- Testimonial videos: click-to-play ---------- */
  function initTestimonials() {
    var cards = document.querySelectorAll('.vcard');
    var videos = [];
    cards.forEach(function (card) {
      var video = card.querySelector('video');
      var btn = card.querySelector('.vcard__play');
      if (!video || !btn) return;
      videos.push(video);
      btn.addEventListener('click', function () {
        card.classList.add('is-playing');
        video.setAttribute('controls', '');
        video.preload = 'auto';
        var p = video.play();
        if (p && p.catch) p.catch(function () { /* user can use native controls */ });
        focusQuietly(video);
      });
      video.addEventListener('play', function () {
        videos.forEach(function (other) { if (other !== video && !other.paused) other.pause(); });
      });
    });
  }

  /* ---------- FAQ accordion ---------- */
  function initFaq() {
    var root = document.getElementById('faq');
    if (!root) return;
    var buttons = Array.prototype.slice.call(root.querySelectorAll('.acc__btn'));
    buttons.forEach(function (btn, i) {
      var panel = document.getElementById(btn.getAttribute('aria-controls'));
      btn.addEventListener('click', function () {
        var open = btn.getAttribute('aria-expanded') === 'true';
        btn.setAttribute('aria-expanded', String(!open));
        if (panel) panel.classList.toggle('is-open', !open);
      });
      btn.addEventListener('keydown', function (e) {
        var next = null;
        if (e.key === 'ArrowDown') next = buttons[(i + 1) % buttons.length];
        else if (e.key === 'ArrowUp') next = buttons[(i - 1 + buttons.length) % buttons.length];
        else if (e.key === 'Home') next = buttons[0];
        else if (e.key === 'End') next = buttons[buttons.length - 1];
        if (next) { e.preventDefault(); next.focus(); }
      });
    });
  }

  /* ---------- Lead form (ORDER 1203v + 1203w): avatar-first, one question per screen ----------
     Path: Role -> Need -> Project status (-> a sentence about it, on Yes) -> Plans and docs (per role) -> Upload
     -> Flag it -> Builder in mind (everyone except Builder / GC) -> Free software -> Contact -> Calendar.
     Every .js-app panel (/, /deck x2, /homeowners x2) builds its own independent copy of the flow from the data below.
     Answers persist in sessionStorage (per page + panel), so a refresh keeps them.
     Webhook (GHL inbound, one POST per stage, never a partial before contact details exist):
       application : contact submitted on screen 9 (every answer + tags)
       software    : "Try our software free" claimed AFTER the application (not ready to book)
       booked      : the calendar reports a booking (or the ?booked=true return)
     Pixel: nothing fires in the flow. The ONE Lead fires on the booked confirmation only (fireLeadOnce, same eventID
     as the CAPI mirror /api/meta/track and as meta_event_id in the webhook). No one is dead-ended (1203w). */
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  function normalizeUsPhone(raw) {
    var d = digits(raw);
    if (d.length === 11 && d.charAt(0) === '1') d = d.slice(1);
    if (d.length !== 10) return null;
    if (!/^[2-9]\d{2}[2-9]\d{6}$/.test(d)) return null;
    return d;
  }
  function formatUsPhone(d) { return '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6); }
  var EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[A-Za-z]{2,}$/;

  var FLOW = {
    // 1203w: the promise is 24 hours, worded exactly like this everywhere.
    quotePromise: 'within 24 hours of getting your documents',
    // OPEN ITEM: the link that opens the free builder software. Empty = access is delivered by email (GHL workflow on
    // the software-magnet-claimed tag) and the confirmation says it is on its way. Set it and a button appears.
    softwareAccessUrl: '',
    softwareCopy: 'The platform that replaces Buildertrend. Budgets, proposals, financials, docs, messaging and scheduling in one place. It talks to QuickBooks Online, Google Workspace, Dropbox and more. Free for every CRAYDL client.',
    maxFiles: 20,
    maxFileMb: 2048,
    uploadApi: window.CRAYDL_UPLOAD_API || '',
    blobApi: '',
    blobBundle: 'assets/blob-client.js',
    advanceMs: 320
  };
  /* TEST MODE (ORDER 1203y): set in each page's <head> (every non-prod host, or prod with ?test=1). Pixel, CAPI and the
     GHL webhook are off; a drawer shows what WOULD be sent. "Send to GHL as TEST" (off by default) posts for real,
     tagged TEST-1203y. */
  var TEST = !!window.CRAYDL_TEST;
  var TEST_TAG = 'TEST-1203y';
  var testUi = null;
  function testRun() {
    var r = '';
    try { r = sessionStorage.getItem('craydl_test_run') || ''; if (!r) { r = Date.now().toString(36); sessionStorage.setItem('craydl_test_run', r); } } catch (e) { r = 'x'; }
    return r;
  }
  function testSendOn() { try { return sessionStorage.getItem('craydl_test_send') === '1'; } catch (e) { return false; } }
  function testLog(entry) {
    if (!TEST) return;
    entry.at = new Date().toLocaleTimeString();
    (window.__craydlTestLog = window.__craydlTestLog || []).push(entry);
    try { sessionStorage.setItem('craydl_test_log', JSON.stringify(window.__craydlTestLog.slice(-40))); } catch (e) { /* storage full */ }
    if (testUi) testUi.refresh();
  }
  var ALLOWED_EXT = /\.(pdf|dwg|dxf|rvt|rfa|skp|ifc|zip|e57|las|laz|rcp|rcs|jpe?g|png|gif|webp|heic|heif|tiff?|bmp|svg)$/i;

  var ROLES = [
    { v: 'builder', label: 'Builder / General Contractor', tag: 'avatar-builder', img: 'role-builder', alt: 'A builder walking a CRAYDL client job site' },
    { v: 'developer', label: 'Developer', tag: 'avatar-developer', img: 'role-developer', alt: 'Rendered luxury estate with pool, modeled before construction' },
    { v: 'architect', label: 'Architect', tag: 'avatar-architect', img: 'role-architect', alt: 'Coordinated floor plan on a tablet' },
    { v: 'designer', label: 'Interior Designer', tag: 'avatar-designer', img: 'role-designer', alt: 'Kitchen selections shown in a full-scale render' },
    { v: 'homeowner', label: 'Homeowner', tag: 'avatar-homeowner', img: 'role-homeowner', alt: 'Walking a home in virtual reality before it is built' },
    { v: 'other', label: 'Other', tag: 'avatar-other', img: 'role-other', alt: 'Stone entry tower of a CRAYDL digital model' }
  ];
  var NEED_META = {
    visualization: { t: 'Visualization', tag: 'need-visualization', img: 'need-visualization', alt: 'Photoreal render of a finished estate' },
    existing: { t: 'Existing conditions', tag: 'need-existing-conditions', img: 'need-existing', alt: 'Laser scan laid over a digital model of the site' },
    documentation: { t: 'Documentation', tag: 'need-documentation', img: 'need-documentation', alt: 'A coordinated drawing set' }
  };
  // Screen 2 copy per role (blueprint, verbatim; "Other" has no blueprint copy, so it uses neutral wording)
  var NEEDS = {
    builder: { h: 'What problems are you experiencing the most?', order: ['visualization', 'existing', 'documentation'], docTitle: 'Documentation & coordination', d: {
      visualization: 'Walk your clients through the finished home before ground breaks. Changes happen on screen, not in the field.',
      existing: 'Laser scans that catch what the drawings miss, before your trades do.',
      documentation: 'One coordinated set. Trades stop finding each other’s problems in the field.' } },
    developer: { h: 'What problems are you experiencing the most?', order: ['visualization', 'existing', 'documentation'], d: {
      visualization: 'Sell the project before it’s built. Show buyers and lenders the finished product.',
      existing: 'Know exactly what’s on site before you price the deal.',
      documentation: 'A coordinated set your GC and trades can actually build from.' } },
    architect: { h: 'What problems are you experiencing the most?', order: ['existing', 'documentation', 'visualization'], d: {
      existing: 'Accurate as-built scans so your documents match reality.',
      documentation: 'Coordination support so your set survives construction.',
      visualization: 'Show clients the design at full scale before it’s built.' } },
    designer: { h: 'What problems are you experiencing the most?', order: ['visualization', 'existing', 'documentation'], d: {
      visualization: 'Show your selections in context, at full scale, before install.',
      existing: 'Verified dimensions so nothing you spec fights the field.',
      documentation: 'Your decisions documented and coordinated with the build.' } },
    homeowner: { h: 'What would help you most?', order: ['visualization', 'existing', 'documentation'], d: {
      visualization: 'See your finished home before it’s built. Walk every room, day and night.',
      existing: 'Know what’s really there before you remodel.',
      documentation: 'Every decision documented. No mid-build surprises.' } },
    other: { h: 'What problems are you experiencing the most?', order: ['visualization', 'existing', 'documentation'], d: {
      visualization: 'See the finished project at full scale before it’s built.',
      existing: 'Laser scans that catch what the drawings miss.',
      documentation: 'One coordinated set the whole team can build from.' } }
  };
  /* 1204a: screen 2 leads with the PAIN POINT. GHL gets pain_point with the ORIGINAL form's field_problem values
     (same strings as the old radios, so the existing GHL mapping keeps working). */
  var PAIN_VALUES = {
    visualization: ['Owner sign-off delays or "that\'s not what I pictured"', 'Change orders from the homeowner mid-build'],
    existing: ['Trades finding problems in the field'],
    documentation: ['Trades finding problems in the field', 'Margin being killed from rework and coordination gaps']
  };
  var PAINS = {
    builder: {
      visualization: ['Owner sign-off delays or “that’s not what I pictured”', 'Change orders from the homeowner mid-build'],
      existing: ['Drawings that don’t match what’s on site, so your trades find it first and you pay for the rework'],
      documentation: ['Trades finding problems in the field', 'Margin being killed by rework and coordination gaps'] },
    developer: {
      visualization: ['Buyers and lenders can’t picture it yet', 'Change orders from the owner mid-build'],
      existing: ['Pricing the deal on drawings that don’t match the site'],
      documentation: ['Trades finding problems in the field', 'Margin being killed by rework and coordination gaps'] },
    architect: {
      existing: ['Your documents don’t match what’s really on site'],
      documentation: ['Your set doesn’t survive construction', 'Trades finding problems in the field'],
      visualization: ['Client sign-off delays or “that’s not what I pictured”'] },
    designer: {
      visualization: ['Client sign-off delays or “that’s not what I pictured”'],
      existing: ['Selections that fight the field because the dimensions were off'],
      documentation: ['Your decisions getting lost between design and the build', 'Trades finding problems in the field'] },
    homeowner: {
      visualization: ['Not sure it’ll look how you pictured'],
      existing: ['Not knowing what’s really there before you remodel'],
      documentation: ['Surprises and change orders mid-build'] },
    other: {
      visualization: ['Sign-off delays or “that’s not what I pictured”', 'Change orders mid-build'],
      existing: ['Drawings that don’t match what’s on site'],
      documentation: ['Trades finding problems in the field', 'Margin being killed by rework and coordination gaps'] }
  };
  function painPoints(needs) {
    var out = [];
    (needs || []).forEach(function (n) { (PAIN_VALUES[n] || []).forEach(function (v) { if (out.indexOf(v) === -1) out.push(v); }); });
    return out;
  }
  var STATUSES = [
    { v: 'planning', label: 'Yes, actively planning', tag: 'status-planning', img: 'status-planning', alt: 'Coordination model of a home being planned', yes: true },
    { v: 'breaking-ground', label: 'Yes, breaking ground soon', tag: 'status-breaking-ground', img: 'status-ground', alt: 'Team walking an active job site', yes: true },
    { v: 'exploring', label: 'Not yet, exploring options', tag: 'status-exploring', img: 'status-exploring', alt: 'Render of a finished home entry', yes: false }
  ];
  var YES_DOCS = { v: 'yes', label: 'Yes', img: 'sheet-plans', alt: 'A drawing set' };
  var NO_DOCS = { v: 'no', label: 'No', img: '', alt: '' };
  // Screen 4 per role (blueprint). tags = what each answer adds; plans-* is always set so every submission has a plans status.
  var DOCS = {
    builder: { type: 'single', q: 'Do you already have plans for the project?', opts: [
      { v: 'full', label: 'Yes, full set', tags: ['plans-full'], img: 'need-documentation', alt: 'A full drawing set' },
      { v: 'partial', label: 'Partial / in progress', tags: ['plans-partial'], img: 'plans-partial', alt: 'Drawings in progress' },
      { v: 'none', label: 'No, still in design', tags: ['plans-none'], img: 'status-planning', alt: 'A design still in the model' }] },
    developer: { type: 'toggles', q: 'Where are your documents today?', rows: [
      { k: 'forecast', q: 'Do you have a forecast ready?', yes: ['forecast-ready'], no: [] },
      { k: 'planset', q: 'Do you already have a plan set?', yes: ['plans-full'], no: ['plans-none'] },
      { k: 'otherdocs', q: 'Do you have interior, landscape, or civil docs?', yes: [], no: [], which: [
        { v: 'interior', label: 'Interior', tag: 'docs-interior' },
        { v: 'landscape', label: 'Landscape', tag: 'docs-landscape' },
        { v: 'civil', label: 'Civil', tag: 'docs-civil' }] }] },
    architect: { type: 'multi', q: 'Which of these do you have for the project?', opts: [
      { v: 'architecture', label: 'Building design docs', tags: ['docs-architecture'], img: 'sheet-arch', alt: 'Building design floor plan' },
      { v: 'civil', label: 'Civil docs', tags: ['docs-civil'], img: 'sheet-civil', alt: 'Site model with scan data' },
      { v: 'landscape', label: 'Landscape docs', tags: ['docs-landscape'], img: 'sheet-land', alt: 'Rendered landscape courtyard' },
      { v: 'interior', label: 'Interior docs', tags: ['docs-interior'], img: 'sheet-int', alt: 'Interior elevation drawing' },
      { v: 'none', label: 'None yet', tags: ['plans-none'], img: '', alt: '', exclusive: true }] },
    designer: { type: 'single', q: 'Do you have design docs, selections, or drawings for the project?', opts: [
      { v: 'yes', label: 'Yes', tags: ['docs-interior', 'plans-partial'], img: 'sheet-int', alt: 'Interior selections' },
      { v: 'no', label: 'No', tags: ['plans-none'], img: '', alt: '' }] },
    homeowner: { type: 'single', q: 'Do you have plans or drawings yet?', opts: [
      { v: 'yes', label: YES_DOCS.label, tags: ['plans-full'], img: YES_DOCS.img, alt: YES_DOCS.alt },
      { v: 'no', label: NO_DOCS.label, tags: ['plans-none'], img: '', alt: '' }] }
  };
  DOCS.other = DOCS.homeowner;   // "Other" has no blueprint wording: same plain question as the homeowner
  var BUILDER_OPTS = [
    { v: 'yes', label: 'Yes', tag: 'builder-in-mind-yes', img: 'builder-yes', alt: 'A builder and his team on site' },
    { v: 'no', label: 'No', tag: 'builder-in-mind-no', img: 'builder-no', alt: 'A CRAYDL partner crew on a job site' }
  ];

  /* Meta click attribution for GHL's Conversions API step (values for the webhook only, no tracking calls). */
  var CLICK_KEY = 'craydl_fbclid';
  var CLICK_TTL = 7 * 24 * 3600 * 1000;
  function readCookie(name) {
    var m = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
    return m ? decodeURIComponent(m[1]) : '';
  }
  function rememberClick() {
    var id = '';
    try { id = new URLSearchParams(window.location.search).get('fbclid') || ''; } catch (e) { /* old browser */ }
    if (!id) return;
    try { localStorage.setItem(CLICK_KEY, JSON.stringify({ id: id, t: Date.now() })); } catch (e) { /* storage blocked */ }
  }
  function clickIds() {
    var id = '', t = Date.now();
    try { id = new URLSearchParams(window.location.search).get('fbclid') || ''; } catch (e) { /* old browser */ }
    if (!id) {
      try {
        var saved = JSON.parse(localStorage.getItem(CLICK_KEY) || 'null');
        if (saved && Date.now() - saved.t < CLICK_TTL) { id = saved.id; t = saved.t; }
      } catch (e) { /* storage blocked */ }
    }
    return { fbclid: id, fbc: readCookie('_fbc') || (id ? 'fb.1.' + t + '.' + id : ''), fbp: readCookie('_fbp') };
  }
  rememberClick();

  // POST JSON to the GHL inbound webhook (CORS allows application/json); network failure falls back to sendBeacon.
  function postWebhook(url, payload) {
    var body = JSON.stringify(payload);
    if (!url) return Promise.resolve(false);
    var controller = ('AbortController' in window) ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 8000) : null;
    return fetch(url, {
      method: 'POST', mode: 'cors', credentials: 'omit', keepalive: body.length < 60000,
      headers: { 'Content-Type': 'application/json' }, body: body,
      signal: controller ? controller.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      return res.ok;
    }).catch(function (err) {
      if (timer) clearTimeout(timer);
      if (err && err.name === 'AbortError') return false;
      try {
        if (navigator.sendBeacon) return navigator.sendBeacon(url, new Blob([body], { type: 'text/plain;charset=UTF-8' }));
      } catch (e) { /* ignore */ }
      return false;
    });
  }

  function calendarUrl(c) {
    var q = [['first_name', c.first_name], ['last_name', c.last_name], ['email', c.email], ['phone', c.phone]]
      .map(function (p) { return encodeURIComponent(p[0]) + '=' + encodeURIComponent(p[1] || ''); }).join('&');
    return CONFIG.calendarBase + '?' + q;
  }

  /* Meta "Lead": once per browser session, only from the booked confirmation (unchanged since 2026-11-18). */
  var LEAD_ID_KEY = 'craydl_lead_event_id';
  var LEAD_FIRED_KEY = 'craydl_lead_fired';
  var LEAD_UD_KEY = 'craydl_lead_ud';
  var leadFiredInPage = false;
  function storeUserData(c) {
    return Promise.all([
      sha256Hex(c.email.toLowerCase()), sha256Hex(e164Digits(c.phone)),
      sha256Hex(c.first_name.toLowerCase()), sha256Hex(c.last_name.toLowerCase())
    ]).then(function (h) {
      var ud = {};
      if (h[0]) ud.em = h[0];
      if (h[1]) ud.ph = h[1];
      if (h[2]) ud.fn = h[2];
      if (h[3]) ud.ln = h[3];
      try { sessionStorage.setItem(LEAD_UD_KEY, JSON.stringify(ud)); } catch (e) { /* storage blocked */ }
      return ud;
    });
  }
  function fireLeadOnce(extra) {
    var done = leadFiredInPage;
    try { done = done || sessionStorage.getItem(LEAD_FIRED_KEY) === '1'; } catch (e) { /* storage blocked */ }
    if (TEST) {
      if (done) return false;
      leadFiredInPage = true;
      try { sessionStorage.setItem(LEAD_FIRED_KEY, '1'); } catch (e) { /* storage blocked */ }
      testLog({ type: 'lead', title: 'Meta Lead: BLOCKED (test mode). On the live page it fires here, once.', data: { eventID: leadEventId(), params: extra || {} } });
      return true;
    }
    if (done || typeof window.fbq !== 'function') return false;
    leadFiredInPage = true;
    try { sessionStorage.setItem(LEAD_FIRED_KEY, '1'); } catch (e) { /* storage blocked */ }
    var lid = leadEventId();
    var ud = null;
    try { ud = JSON.parse(sessionStorage.getItem(LEAD_UD_KEY) || 'null'); } catch (e) { /* storage blocked */ }
    try {
      if (ud && Object.keys(ud).length) window.fbq('init', CONFIG.pixelId, ud);
      window.fbq('track', 'Lead', extra || {}, { eventID: lid });
    } catch (e) { /* pixel blocked */ }
    relayLead(lid, ud, extra);
    return true;
  }
  function relayLead(eventId, ud, extra) {
    return;   // craydl.com: no Meta CAPI relay on this site (the parent page fires craydl.com's own pixel)
    if (TEST) return;   // 1203y: never in test mode
    try {
      fetch('/api/meta/track', {
        method: 'POST', keepalive: true, credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ eventName: 'Lead', eventId: eventId, eventSourceUrl: window.location.href,
          userData: ud || {}, customData: extra || {} })
      }).catch(function () { /* relay failed: browser Lead still counts */ });
    } catch (e) { /* fetch unavailable */ }
  }
  function e164Digits(s) { var d = digits(s); return d.length === 10 ? '1' + d : d; }
  function leadEventId() {
    var id = '';
    try { id = sessionStorage.getItem(LEAD_ID_KEY) || ''; } catch (e) { /* storage blocked */ }
    if (!id) {
      id = (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID()
        : 'lead.' + Date.now() + '.' + Math.random().toString(36).slice(2, 10);
      try { sessionStorage.setItem(LEAD_ID_KEY, id); } catch (e) { /* storage blocked */ }
    }
    return id;
  }
  function sha256Hex(s) {
    if (!s || !window.crypto || !window.crypto.subtle || !window.TextEncoder) return Promise.resolve('');
    return window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)).then(function (buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
    }, function () { return ''; });
  }

  // 1204h: centre the step (the whole panel) in the visible viewport; the panel is sized to fit (CSS max-height).
  function topInset() { return document.documentElement.classList.contains('is-test-mode') ? 22 : 0; }
  function ensureVisible(el, smooth) {
    if (window.parent !== window) {   // craydl.com: framed, so the parent page does the scrolling
      var rr = el.getBoundingClientRect();
      tellParent({ type: 'craydl-scroll', top: rr.top + window.pageYOffset, height: rr.height, smooth: !(reduceMotion || smooth === false) });
      return;
    }
    var vv = window.visualViewport, vh = vv ? vv.height : window.innerHeight;
    var r = el.getBoundingClientRect(), inset = topInset();
    var free = vh - inset - r.height;
    var target = window.pageYOffset + r.top - inset - Math.max(0, free / 2);
    if (Math.abs(target - window.pageYOffset) < 2) return;
    window.scrollTo({ top: Math.max(0, target), behavior: (reduceMotion || smooth === false) ? 'auto' : 'smooth' });
  }

  // Upload provider (1204b): Vercel Blob when its token exists in the project, else the dormant Google Drive path
  // (api/upload-session, only when its credential exists), else none (link field only). Asked once per page.
  var uploadCheck = null;
  function getJson(u) {
    return fetch(u, { credentials: 'omit', cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : { enabled: false }; })
      .then(function (j) { return !!(j && j.enabled); }, function () { return false; });
  }
  function uploadProvider() {
    if (!uploadCheck) {
      uploadCheck = !FLOW.uploadApi ? Promise.resolve('')
        : getJson(FLOW.uploadApi).then(function (drv) { return drv ? 'drive' : ''; });
    }
    return uploadCheck;
  }
  function uploadsEnabled() { return uploadProvider().then(function (p) { return !!p; }); }
  var blobLoad = null;
  function blobClient() {
    if (!blobLoad) blobLoad = loadScript(FLOW.blobBundle).then(function () { if (!window.CraydlBlob) throw new Error('blob_client'); return window.CraydlBlob; });
    return blobLoad;
  }
  function azDay() { return new Date(Date.now() - 7 * 3600 * 1000).toISOString().slice(0, 10); }
  function uploadApi(body) {
    return fetch(FLOW.uploadApi, { method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(TEST ? Object.assign({ test: true }, body) : body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.error || 'upload_api'); return j; }); });
  }
  // PUT the bytes straight to the Drive resumable session (XHR for progress events).
  function putToDrive(url, file, onProgress) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open('PUT', url, true);
      x.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded / e.total); };
      x.onload = function () {
        if (x.status >= 200 && x.status < 300) { try { resolve(JSON.parse(x.responseText || '{}')); } catch (e) { resolve({}); } }
        else reject(new Error('drive_put_' + x.status));
      };
      x.onerror = function () { reject(new Error('drive_put_network')); };
      x.send(file);
    });
  }

  /* ---- tiny DOM helper ---- */
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v == null || v === false) return;
      if (k === 'text') el.textContent = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    });
    (kids || []).forEach(function (c) { if (c != null) el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return el;
  }
  var SVG_CHECK = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  /* ---- Line drawings (ORDER 1203z: no photos). Inline SVG, 160 x 120, thin architectural strokes.
     Every stroke has pathLength=1 and draws on (stroke-dashoffset) when the card appears, staggered by --i.
     .k = ink detail strokes, .f = soft tan fills that fade in, .lp* = the one subtle loop (runs on hover / selected).
     Colours come from CSS variables, so the selected card turns black with bright tan lines. ---- */
  function L(d, i, cls) { return '<path class="d' + (cls ? ' ' + cls : '') + '" pathLength="1" style="--i:' + i + '" d="' + d + '"/>'; }
  function F(shape, i, cls) { return shape.replace('/>', ' class="f' + (cls ? ' ' + cls : '') + '" style="--i:' + i + '"/>'); }
  function T(x, y, s, i, size) { return '<text class="t" style="--i:' + i + '" x="' + x + '" y="' + y + '" text-anchor="middle" font-size="' + (size || 10) + '">' + s + '</text>'; }
  function sheet(label) {
    return L('M50 14H100L112 26V106H50Z', 0) + L('M100 14V26H112', 1) +
      L('M58 34H104', 2, 'k') + L('M58 44H96', 3, 'k') + L('M58 54H104', 4, 'k') + L('M58 64H88', 5, 'k') +
      '<g class="lp lp-bob">' + L('M56 78H106V98H56Z', 6) + T(81, 92, label, 7, 11) + '</g>';
  }
  function compass(cx, cy, r) {
    return L('M' + (cx - r) + ' ' + cy + 'a' + r + ' ' + r + ' 0 1 0 ' + (2 * r) + ' 0a' + r + ' ' + r + ' 0 1 0 ' + (-2 * r) + ' 0', 0) +
      L('M' + cx + ' ' + (cy - r) + 'v6M' + cx + ' ' + (cy + r) + 'v-6M' + (cx - r) + ' ' + cy + 'h6M' + (cx + r) + ' ' + cy + 'h-6', 1, 'k') +
      '<g class="lp lp-needle" style="transform-origin:' + cx + 'px ' + cy + 'px">' +
      L('M' + cx + ' ' + (cy - r + 9) + 'L' + (cx + 6) + ' ' + cy + 'L' + cx + ' ' + (cy + r - 9) + 'L' + (cx - 6) + ' ' + cy + 'Z', 2) +
      F('<path d="M' + cx + ' ' + (cy - r + 9) + 'L' + (cx + 6) + ' ' + cy + 'L' + (cx - 6) + ' ' + cy + 'Z"/>', 4) + '</g>' +
      T(cx, cy - r - 4, 'N', 3, 9);
  }
  var ART = {
    'role-builder':
      L('M10 104H150', 0, 'k') +
      '<g class="lp lp-rise">' + [52, 68, 84, 100, 116, 132].map(function (x, k) { return L('M' + x + ' 104V54', 1 + k * 0.5); }).join('') + '</g>' +
      L('M48 54H136', 4) + L('M48 54L92 26L136 54', 5) + L('M70 40V54M114 40V54M92 26V54', 6, 'k') +
      '<g class="lp lp-tilt" style="transform-origin:30px 100px">' + L('M10 100H50', 6) + L('M14 100C14 78 46 78 46 100', 7) + L('M30 82V100', 8, 'k') + F('<path d="M14 100C14 78 46 78 46 100Z"/>', 9) + '</g>',
    'role-developer':
      L('M14 14H146V106H14Z', 0) + L('M14 56H146M14 64H146', 1, 'k') + L('M78 14V56M78 64V106', 2, 'k') +
      [[20, 20], [50, 20], [84, 20], [114, 20], [20, 70], [50, 70], [84, 70], [114, 70]].map(function (p, k) {
        return L('M' + p[0] + ' ' + p[1] + 'h24v30h-24z', 2 + k * 0.4) + F('<rect x="' + (p[0] + 2) + '" y="' + (p[1] + 2) + '" width="20" height="26"/>', 6 + k * 0.6, 'lp lp-lot');
      }).join(''),
    'role-architect':
      L('M14 12H146V108H14Z', 0) + L('M110 92H146M110 92V108', 1, 'k') +
      L('M30 26H96V80H30Z', 2) + L('M62 26V52H96', 3) + L('M30 60H48', 4) + L('M48 60A12 12 0 0 1 60 72', 5, 'k') +
      L('M30 90H96M30 87V93M96 87V93', 6, 'k') +
      '<g class="lp lp-draw">' + L('M108 62L130 40L136 46L114 68Z', 6) + L('M108 62L104 72L114 68', 7) + '</g>',
    'role-designer':
      L('M40 18H124V72H40Z', 0) + L('M40 72L14 106M124 72L150 106M14 106H150', 1, 'k') +
      L('M54 66V56Q54 50 60 50H104Q110 50 110 56V66', 3) + L('M48 66H116V80H48Z', 4) + L('M54 80V86M110 80V86', 5, 'k') +
      L('M134 34V72M126 34H142L138 24H130Z', 5) +
      '<g class="lp lp-bob">' + F('<rect x="56" y="26" width="12" height="12"/>', 7) + F('<rect x="72" y="26" width="12" height="12"/>', 8) + F('<rect x="88" y="26" width="12" height="12"/>', 9) +
      L('M56 26h12v12h-12zM72 26h12v12h-12zM88 26h12v12h-12z', 6) + '</g>',
    'role-homeowner':
      L('M8 104H152', 0, 'k') + L('M30 104V60L80 24L130 60V104', 1) + L('M22 66L80 24L138 66', 2) +
      L('M72 104V80H88V104', 3) + L('M42 70H60V86H42ZM100 70H118V86H100Z', 4, 'k') +
      F('<rect x="43" y="71" width="16" height="14"/>', 7, 'lit lp lp-glow') + F('<rect x="101" y="71" width="16" height="14"/>', 8, 'lit lp lp-glow') +
      F('<rect x="73" y="81" width="14" height="22"/>', 9, 'lit lp lp-glow'),
    'role-other': compass(80, 62, 36),
    'need-visualization':
      '<g class="lp lp-turn" style="transform-origin:80px 64px">' +
      L('M40 92L80 104L120 92', 0) + L('M40 92V62M80 104V74M120 92V62', 1) + L('M40 62L80 74L120 62', 2) +
      L('M40 62L60 38L80 74', 3) + L('M60 38L100 26L120 62', 4) + L('M40 92L80 80L120 92M80 80V50', 5, 'k o') + L('M66 96V82L74 84V98', 6, 'k') + '</g>',
    'need-existing':
      L('M58 106L68 80L78 106M68 80V70', 0, 'k') + L('M60 56H76V70H60Z', 1) + L('M76 62H80', 2) +
      '<g class="lp lp-sweep" style="transform-origin:80px 62px">' + L('M80 62L148 22M80 62L150 62M80 62L148 102', 3) + '</g>' +
      (function () {
        var s = '', k = 0, x, y;
        for (x = 104; x <= 148; x += 6) s += F('<circle cx="' + x + '" cy="20" r="1.6"/>', 4 + (k++) * 0.25);
        for (y = 26; y <= 104; y += 6) s += F('<circle cx="150" cy="' + y + '" r="1.6"/>', 4 + (k++) * 0.25);
        for (x = 144; x >= 104; x -= 6) s += F('<circle cx="' + x + '" cy="106" r="1.6"/>', 4 + (k++) * 0.25);
        return s;
      })(),
    'need-documentation':
      '<g class="lp lp-stack3">' + L('M30 30H90V104H30Z', 0, 'k') + '</g>' +
      '<g class="lp lp-stack2">' + L('M48 22H108V96H48Z', 1) + '</g>' +
      '<g class="lp lp-stack1">' + L('M66 14H126V88H66Z', 2) + L('M74 26H118M74 34H110M74 42H118M74 50H100', 3, 'k') + L('M98 66H122V84H98Z', 4) + '</g>' +
      L('M134 14V88M130 14H138M130 88H138', 5, 'k'),
    'status-planning':
      L('M18 14H128V106H18Z', 0, 'k') +
      L('M34 84L36 54L74 30L112 55L110 85Z', 1) + L('M33 85C60 83 85 86 111 84', 2) + L('M64 84V66H82V84', 3, 'k') +
      '<g class="lp lp-draw">' + L('M118 70L144 44L150 50L124 76Z', 4) + L('M118 70L114 80L124 76', 5) + '</g>',
    'status-ground':
      L('M8 98H58Q80 84 102 98H152', 0, 'k') +
      '<g class="lp lp-dig" style="transform-origin:86px 92px">' + L('M104 22L88 82', 1) + L('M96 20H112', 2) + L('M80 78L86 100L98 88L92 74Z', 3) + F('<path d="M80 78L86 100L98 88L92 74Z"/>', 5) + '</g>' +
      F('<circle cx="64" cy="92" r="2"/>', 6) + F('<circle cx="112" cy="94" r="2"/>', 6.5) + F('<circle cx="70" cy="86" r="1.5"/>', 7),
    'status-exploring':
      compass(104, 58, 30) + F('<circle cx="20" cy="100" r="2"/>', 5) + F('<circle cx="32" cy="94" r="2"/>', 5.5) + F('<circle cx="44" cy="96" r="2"/>', 6) + F('<circle cx="56" cy="90" r="2"/>', 6.5) + F('<circle cx="66" cy="82" r="2"/>', 7),
    'plans-partial':
      L('M50 14H100L112 26V106H50Z', 0) + L('M100 14V26H112', 1) + L('M58 34H104M58 44H96', 2, 'k') + L('M58 54H80', 3, 'k') +
      '<g class="lp lp-draw">' + L('M88 74L118 44L124 50L94 80Z', 4) + L('M88 74L84 84L94 80', 5) + '</g>',
    'builder-yes':
      L('M10 104H150', 0, 'k') + L('M36 96H84M40 96C40 70 80 70 80 96', 1) + L('M60 74V96', 2, 'k') + F('<path d="M40 96C40 70 80 70 80 96Z"/>', 4) +
      '<g class="lp lp-bob">' + L('M92 62a18 18 0 1 0 36 0a18 18 0 1 0 -36 0', 3) + L('M101 62L108 69L120 55', 5) + '</g>',
    'builder-no':
      L('M30 84L80 40L130 84M30 84H130', 0, 'k') +
      [[30, 84], [80, 40], [130, 84]].map(function (p, k) {
        var x = p[0], y = p[1];
        return '<g class="lp lp-bob" style="animation-delay:' + (k * 160) + 'ms">' + L('M' + (x - 16) + ' ' + (y + 6) + 'H' + (x + 16) + 'M' + (x - 13) + ' ' + (y + 6) + 'C' + (x - 13) + ' ' + (y - 14) + ' ' + (x + 13) + ' ' + (y - 14) + ' ' + (x + 13) + ' ' + (y + 6), 1 + k) +
          F('<path d="M' + (x - 13) + ' ' + (y + 6) + 'C' + (x - 13) + ' ' + (y - 14) + ' ' + (x + 13) + ' ' + (y - 14) + ' ' + (x + 13) + ' ' + (y + 6) + 'Z"/>', 4 + k) + '</g>';
      }).join(''),
    'none':
      L('M54 20H106V100H54Z', 0) + L('M62 36H98M62 46H92', 1, 'k o') +
      '<g class="lp lp-bob">' + L('M96 92a14 14 0 1 0 28 0a14 14 0 1 0 -28 0', 2) + L('M104 92H116M110 86V98', 3, 'k') + '</g>'
  };
  ART['need-docs'] = ART['need-documentation'];
  var SHEET_ART = { 'sheet-arch': 'ARCH', 'sheet-civil': 'CIVIL', 'sheet-land': 'LAND', 'sheet-int': 'INT', 'sheet-plans': 'PLANS' };
  function artSvg(name, cls) {
    var inner = ART[name] || (SHEET_ART[name] ? sheet(SHEET_ART[name]) : ART.none);
    return '<svg class="cf__art' + (cls ? ' ' + cls : '') + '" viewBox="0 0 160 120" aria-hidden="true" focusable="false">' + inner + '</svg>';
  }
  // Upload screen: a folder receiving sheets. Software: calendar + doc + chat bubble UI.
  var ART_UPLOAD = '<svg class="cf__art cf__art--icon" viewBox="0 0 96 72" aria-hidden="true" focusable="false">' +
    '<g class="lp lp-drop">' + L('M34 6H58V30H34Z', 0) + L('M39 14H53M39 20H50', 1, 'k') + '</g>' +
    L('M14 30H38L44 36H82V66H14Z', 2) + L('M14 40H82', 3, 'k') + '</svg>';
  var ART_SOFTWARE = '<svg class="cf__art cf__art--wide" viewBox="0 0 320 120" aria-hidden="true" focusable="false">' +
    L('M8 8H312V112H8Z', 0) + L('M8 22H312', 1, 'k') + L('M16 15h0.1M24 15h0.1M32 15h0.1', 1, 'k') + L('M60 22V112', 2, 'k') +
    L('M18 34H50M18 46H44M18 58H48M18 70H40', 3, 'k') +
    L('M72 32H180V102H72Z', 3) + L('M72 46H180M72 60H180M72 74H180M72 88H180M99 32V102M126 32V102M153 32V102', 4, 'k') +
    F('<rect x="100" y="61" width="25" height="12"/>', 7, 'lp lp-glow') + F('<rect x="154" y="75" width="25" height="12"/>', 8) +
    L('M194 32H240L252 44V102H194Z', 5) + L('M240 32V44H252', 6) + L('M202 56H242M202 66H236M202 76H244M202 86H226', 6, 'k') +
    L('M262 40H306V72H284L274 82V72H262Z', 7) +
    '<g class="lp lp-typing">' + F('<circle cx="274" cy="56" r="2.6"/>', 9) + F('<circle cx="284" cy="56" r="2.6"/>', 9.3) + F('<circle cx="294" cy="56" r="2.6"/>', 9.6) + '</g>' +
    L('M262 88H306V104H262Z', 8, 'k') + '</svg>';
  // 1204c feature copy bank (Brennan's blueprint), condensed for the grid; icons are tiny line drawings.
  var FEATURES = [
    ['Budget Calculator', 'Upload plans or answer a few questions and watch a real budget build line by line.', 'M4 3h16v18H4zM8 7h8M8 11h2M12 11h2M16 11h0M8 15h2M12 15h2M8 19h8'],
    ['AI Project Setup', 'Walks your scope room by room. Every phase, no spreadsheet gymnastics.', 'M3 21V9l9-6 9 6v12zM9 21v-6h6v6M12 3v4'],
    ['Proposal Generation', 'Client-ready proposals with Approve, Decline and Ask Question built in.', 'M6 2h9l4 4v16H6zM15 2v4h4M9 14l2 2 4-4'],
    ['Financials Management', 'AR, PO commitments, vendor bills and AR aging, synced live to QuickBooks Online.', 'M4 20V10M10 20V4M16 20v-7M22 20H2'],
    ['Invoicing & POs', 'Invoices with a pay link, tracked from Sent to Paid. Vendor POs in a click.', 'M5 2h14v20l-3-2-2 2-2-2-2 2-2-2-3 2zM9 8h6M9 12h6'],
    ['Document Management', 'Organized folders your clients can read and upload into. Mark up plans.', 'M2 6h7l2 2h11v12H2zM2 10h20'],
    ['Messaging', 'Project chats with @mentions, attached to the job, not buried in your texts.', 'M3 4h18v12H9l-5 4v-4H3zM7 9h10M7 12h6'],
    ['Scheduling', 'Full Gantt by phase with dependencies and push-schedule warnings.', 'M3 4h18v17H3zM3 9h18M8 2v4M16 2v4M6 13h6M10 17h7'],
    ['Time Keeping', 'Crews clock in from their phone with work photos. Reports by user and task.', 'M12 22a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v5l3 2M10 2h4'],
    ['Integrations', 'QuickBooks Online, Nickel, Miro, Google Drive, Google Workspace and more.', 'M8 8h8v8H8zM12 2v6M12 16v6M2 12h6M16 12h6']
  ];
  function featureGrid() {
    var ul = h('ul', { 'class': 'cf__feats', role: 'list' });
    FEATURES.forEach(function (f, i) {
      var li = h('li', { 'class': 'cf__feat' });
      var ic = h('span', { 'class': 'cf__feati', 'aria-hidden': 'true' });
      ic.innerHTML = '<svg viewBox="0 0 24 24" class="cf__art"><path class="d" pathLength="1" style="--i:' + i + '" d="' + f[2] + '"/></svg>';
      li.appendChild(ic);
      li.appendChild(h('span', { 'class': 'cf__featt' }, [h('strong', { text: f[0] }), h('span', { text: f[1] })]));
      ul.appendChild(li);
    });
    return ul;
  }
  /* 1204o: software screenshots = a FLAT viewer the visitor scrolls. No auto-advance, no zoom, no pan, no float.
     Each image is shown whole (object-fit: contain) and sharp. Swipe (touch), trackpad / shift-wheel, mouse drag,
     arrow buttons, dots and the keyboard arrows all move it. Nothing sits on top of the image: the feature name,
     the arrows and the dots are in a row BELOW the frame. webp 720/1200, lazy after the first two. */
  var SW_SLIDES = [
    ['01-budget-calculator', 'Budget Calculator', 'Budget calculator building a project budget room by room'],
    ['02-estimates', 'AI Project Setup', 'Estimate with the scope grouped room by room'],
    ['03-proposals', 'Proposal Generation', 'Proposal recipients with approve, decline and signature options'],
    ['04-financials', 'Financials Management', 'Financials dashboard: outstanding AR, open PO commitments, unpaid vendor bills, collected'],
    ['05-project-financials', 'Invoicing & POs', 'Project receivables and purchase orders'],
    ['06-budget', 'Budget line items', 'Budget line items for foundation and framing'],
    ['07-documents', 'Document Management', 'Project documents in organized folders'],
    ['08-markup', 'Plan markup', 'Marked-up document with comments and to-dos'],
    ['09-messages', 'Messaging', 'Project chats with comments and to-dos'],
    ['10-schedule', 'Scheduling', 'Gantt schedule by phase with dependencies'],
    ['11-time-report', 'Time Keeping', 'Company time report by user'],
    ['12-project-time', 'Time Keeping', 'Project time report by task'],
    ['13-integrations', 'Integrations', 'Integrations: QuickBooks Online, Miro, Google Drive, email, Nickel']
  ];
  // 1204o: the Learn more walkthrough = one slide per feature (feature copy bank, GHL_EMAIL_SETUP.md magnet email),
  // each mapped to its screenshot.
  var SW_TOUR = [
    ['01-budget-calculator', 'Budget Calculator', 'Upload your plans, or answer a few questions if you have none. Watch a real budget build line by line, down to permits and engineering.'],
    ['02-estimates', 'AI Project Setup', 'The calculator walks your scope room by room. Every room, every phase, no spreadsheet gymnastics.'],
    ['03-proposals', 'Proposal Generation', 'Turn that budget into a client-ready proposal with Approve, Decline and Ask Question buttons built in. Send for signature, track versions and see exactly who opened it and when.'],
    ['04-financials', 'Financials Management', 'Outstanding AR, open PO commitments, unpaid vendor bills, collected to date and AR aging. Every dollar on every project in one dashboard, synced live to QuickBooks Online.'],
    ['05-project-financials', 'Invoicing & POs', 'Send invoices with a pay link and watch them move from Sent to Opened to Paid. Issue purchase orders to vendors with pass-through costs tagged automatically.'],
    ['07-documents', 'Document Management', 'Client docs, architecture, interior design, landscape, engineering and vendor bids in organized folders your clients can read and upload into. Annotate plans and assign to-dos.'],
    ['09-messages', 'Messaging', 'Project chats with @mentions and to-do comments. Client and trade communication attached to the job, not buried in your texts.'],
    ['10-schedule', 'Scheduling', 'Full Gantt by phase, from feasibility to permits. Dependencies, push-schedule warnings, and save any project as a template for the next one.'],
    ['11-time-report', 'Time Keeping', 'Crews clock in and out from their phone with work photos. Time rolls up into reports with internal and billable rates, by user and by task, exportable to CSV or PDF.'],
    ['13-integrations', 'Integrations', 'QuickBooks Online, Nickel, Miro, Google Drive, Google Workspace email, and a vendor invoices inbox that turns emailed bills into records. It plugs into what you already run.']
  ];
  function swSrc(n, w) { return 'assets/software/sw-' + n + '-' + w + '.webp'; }
  var ARROW_L = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M12.5 4.5L7 10l5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var ARROW_R = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M7.5 4.5L13 10l-5.5 5.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  // The one scroller both views use. items: [[key, name, alt or description]]; opts.tour = text slides (walkthrough).
  function swViewer(items, opts) {
    opts = opts || {};
    var n = items.length, cur = 0;
    var root = h('div', { 'class': 'sv' + (opts.tour ? ' sv--tour' : ''), role: 'region', 'aria-roledescription': 'carousel', 'aria-label': opts.label || 'CRAYDL software screenshots' });
    var track = h('div', { 'class': 'sv__track', tabindex: '0', 'aria-label': (opts.label || 'CRAYDL software screenshots') + ', scroll sideways' });
    var slides = items.map(function (it, i) {
      var img = h('img', { alt: opts.tour ? it[1] + ' screen in CRAYDL' : it[2], width: '720', height: '373', decoding: 'async', draggable: 'false',
        sizes: opts.inline ? '(min-width: 900px) 1200px, 96vw' : (opts.tour ? '(min-width: 900px) 660px, 94vw' : '(min-width: 960px) 880px, 96vw') });
      if (i < 2) { img.srcset = swSrc(it[0], 720) + ' 720w, ' + swSrc(it[0], 1200) + ' 1200w'; img.src = swSrc(it[0], 720); }
      else img.loading = 'lazy';
      var shot = h('div', { 'class': 'sv__shot' }, [img]);
      var kids = [shot];
      if (opts.tour) kids.push(h('div', { 'class': 'sv__text' }, [
        h('p', { 'class': 'sv__count', text: 'Feature ' + (i + 1) + ' of ' + n }),
        h('p', { 'class': 'sv__name', text: it[1] }),
        h('p', { 'class': 'sv__desc', text: it[2] })
      ]));
      var el = h('div', { 'class': 'sv__slide', role: 'group', 'aria-roledescription': 'slide', 'aria-label': (i + 1) + ' of ' + n + ': ' + it[1] }, kids);
      track.appendChild(el);
      return { el: el, img: img, key: it[0] };
    });
    function load(i) {
      var s2 = slides[i];
      if (s2 && !s2.img.getAttribute('src')) { s2.img.srcset = swSrc(s2.key, 720) + ' 720w, ' + swSrc(s2.key, 1200) + ' 1200w'; s2.img.src = swSrc(s2.key, 720); s2.img.loading = 'eager'; }
    }
    var frame = opts.tour ? track : h('div', { 'class': 'cf__browser sv__frame' }, [h('span', { 'class': 'cf__browserbar', 'aria-hidden': 'true' }, [h('i'), h('i'), h('i')]), track]);
    root.appendChild(frame);
    var prev = h('button', { type: 'button', 'class': 'sv__arrow sv__prev', 'aria-label': 'Previous', html: ARROW_L, onclick: function () { go(cur - 1); } });
    var nextB = h('button', { type: 'button', 'class': 'sv__arrow sv__next', 'aria-label': 'Next', html: ARROW_R, onclick: function () { go(cur + 1); } });
    var dots = h('div', { 'class': 'sv__dots' });
    var dotEls = items.map(function (it, i) {
      var d = h('button', { type: 'button', 'class': 'sv__dot' + (i === 0 ? ' is-on' : ''), 'aria-label': 'Show ' + (i + 1) + ': ' + it[1], onclick: function () { go(i); } });
      dots.appendChild(d);
      return d;
    });
    var cap = opts.tour ? null : h('p', { 'class': 'sv__cap', 'aria-live': 'polite', text: items[0][1] });
    root.appendChild(h('div', { 'class': 'sv__bar' }, [cap, h('div', { 'class': 'sv__nav' }, [prev, dots, nextB])]));
    function sync(i) {
      if (i === cur && root.getAttribute('data-ready')) return;
      cur = i; root.setAttribute('data-ready', '1');
      dotEls.forEach(function (d, k) { d.classList.toggle('is-on', k === i); if (k === i) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
      prev.disabled = i === 0; nextB.disabled = i === n - 1;
      if (cap) cap.textContent = items[i][1];
      load(i); load(i + 1); load(i - 1);
      if (opts.onChange) opts.onChange(i);
    }
    function go(i) {
      i = Math.max(0, Math.min(n - 1, i));
      load(i);
      track.scrollTo({ left: i * track.clientWidth, behavior: reduceMotion ? 'auto' : 'smooth' });
      sync(i);
    }
    var raf = null;
    track.addEventListener('scroll', function () {
      if (raf) return;
      raf = requestAnimationFrame(function () { raf = null; var w = track.clientWidth || 1; sync(Math.max(0, Math.min(n - 1, Math.round(track.scrollLeft / w)))); });
    }, { passive: true });
    track.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight') { e.preventDefault(); go(cur + 1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); go(cur - 1); }
    });
    // mouse drag (touch and trackpads scroll natively)
    var drag = null;
    track.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag = { x: e.clientX, left: track.scrollLeft, moved: false };
      track.classList.add('is-drag');
    });
    window.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x;
      if (Math.abs(dx) > 3) drag.moved = true;
      track.scrollLeft = drag.left - dx;
    });
    window.addEventListener('pointerup', function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, w = track.clientWidth || 1;
      track.classList.remove('is-drag');
      var base = Math.round(drag.left / w);
      drag = null;
      go(Math.abs(dx) > w * 0.12 ? base + (dx < 0 ? 1 : -1) : base);
    });
    window.addEventListener('resize', function () { if (track.isConnected) track.scrollLeft = cur * track.clientWidth; });
    root.go = go;
    root.current = function () { return cur; };
    sync(0);
    return root;
  }
  // 1204o: the Learn more walkthrough (dialog). Header, the feature scroller, then a pinned footer with
  // "Send me access" and "Continue", so both are reachable on every slide.
  function swTour(o) {
    var last = document.activeElement;
    var viewer = swViewer(SW_TOUR, { tour: true, label: 'CRAYDL software features' });
    var close = function () { document.removeEventListener('keydown', onKey); if (dlg.parentNode) dlg.parentNode.removeChild(dlg); document.documentElement.classList.remove('sv-open'); if (last && last.focus) try { last.focus({ preventScroll: true }); } catch (e) { /* ignore */ } };
    var send = h('button', { type: 'button', 'class': 'btn btn--primary sv__send', onclick: function () { close(); o.onSend(); } }, [(typeof o.sendLabel === 'function' ? o.sendLabel() : o.sendLabel) || 'Send me access']);
    var cont = h('button', { type: 'button', 'class': 'btn btn--ghost sv__cont', onclick: function () { close(); if (o.onContinue) o.onContinue(); } }, [o.continueLabel || 'Continue']);
    var dlg = h('div', { 'class': 'svd', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'svd-title' }, [
      h('div', { 'class': 'svd__box' }, [
        h('div', { 'class': 'svd__head' }, [
          h('p', { 'class': 'svd__title', id: 'svd-title', tabindex: '-1', text: 'Inside the CRAYDL builder software' }),
          h('button', { type: 'button', 'class': 'svd__x', 'aria-label': 'Close the feature tour', onclick: close, html: '<svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>' })
        ]),
        h('div', { 'class': 'svd__body' }, [viewer]),
        h('div', { 'class': 'svd__foot' }, [send, cont])
      ])
    ]);
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); close(); return; }
      if (e.key === 'Tab') {   // keep focus inside the dialog
        var f = Array.prototype.filter.call(dlg.querySelectorAll('button:not([disabled]), [tabindex="0"]'), function (x) { return x.offsetParent !== null; });
        if (!f.length) return;
        if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
      }
    }
    dlg.addEventListener('click', function (e) { if (e.target === dlg) close(); });
    document.addEventListener('keydown', onKey);
    document.documentElement.classList.add('sv-open');
    document.body.appendChild(dlg);
    try { dlg.querySelector('#svd-title').focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    return dlg;
  }
  function picture(name, alt) {
    var w = h('span', { 'class': 'cf__media cf__media--art', 'aria-hidden': 'true' });   // decorative: the card label says it
    w.innerHTML = artSvg(name || 'none');
    return w;
  }
  function fmtSize(b) {
    if (b < 1024 * 1024) return Math.max(1, Math.round(b / 1024)) + ' KB';
    return (b / (1024 * 1024)).toFixed(b < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
  }
  function cleanName(n) { return String(n || 'file').replace(/[^A-Za-z0-9._ ()-]+/g, '_').replace(/\s+/g, ' ').slice(-120); }
  // 1204p: the storage path never has spaces or brackets, so the file URL is one clean, copyable token
  function blobName(n) { return cleanName(n).replace(/[ ()]+/g, '_').replace(/_+/g, '_'); }
  // 1204p: a file URL as one percent-encoded token (no spaces), or '' if it is not a real https link
  function fileUrl(u) {
    var s = String(u || '').trim();
    if (!/^https:\/\/[^\s/]+\.[^\s/]+\//i.test(s.replace(/ /g, '%20'))) return '';
    try { s = encodeURI(decodeURI(s)); } catch (e) { s = s.replace(/ /g, '%20'); }
    return s;
  }
  // 1204p: copy ONLY the URL. navigator.clipboard first, then a hidden-textarea execCommand fallback.
  function copyText(t) {
    function legacy() {
      return new Promise(function (resolve, reject) {
        var ta = document.createElement('textarea');
        ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '0'; ta.style.left = '0'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.focus(); ta.select(); try { ta.setSelectionRange(0, t.length); } catch (e) { /* ignore */ }
        var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
        document.body.removeChild(ta);
        if (ok) resolve(); else reject(new Error('copy_failed'));
      });
    }
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).catch(legacy);
    return legacy();
  }
  // 1204p: one uploaded file = clickable name (new tab) + Open + Copy link. Used in the TEST drawer and the confirmation.
  function fileRow(f, cls) {
    var u = fileUrl(f.url);
    if (!u) return null;
    var copyBtn = h('button', { type: 'button', 'class': 'fl__btn fl__copy', 'data-url': u, 'aria-label': 'Copy link to ' + f.name }, ['Copy link']);
    copyBtn.addEventListener('click', function () {
      copyText(u).then(function () { copyBtn.textContent = 'Copied'; }, function () { copyBtn.textContent = 'Copy failed, long press the link'; });
      setTimeout(function () { copyBtn.textContent = 'Copy link'; }, 2200);
    });
    return h('li', { 'class': 'fl__item' + (cls ? ' ' + cls : '') }, [
      h('a', { 'class': 'fl__name', href: u, target: '_blank', rel: 'noopener', text: f.name }),
      f.size ? h('span', { 'class': 'fl__size', text: fmtSize(f.size) }) : null,
      h('a', { 'class': 'fl__url', href: u, target: '_blank', rel: 'noopener', text: u }),
      h('span', { 'class': 'fl__btns' }, [h('a', { 'class': 'fl__btn fl__open', href: u, target: '_blank', rel: 'noopener', 'aria-label': 'Open ' + f.name }, ['Open']), copyBtn])
    ]);
  }
  function fileList(files, title, cls) {
    var rows = (files || []).map(function (f) { return fileRow(f); }).filter(Boolean);
    if (!rows.length) return null;
    return h('div', { 'class': 'fl' + (cls ? ' ' + cls : '') }, [title ? h('p', { 'class': 'fl__k', text: title }) : null, h('ul', { 'class': 'fl__list', role: 'list' }, rows)]);
  }
  function validLink(s) { return /^https?:\/\/[^\s.]+\.[^\s]{2,}/i.test(String(s || '').trim()); }

  /* One flow per panel. */
  function createApplication(panel, index) {
    var mount = panel.querySelector('[data-flow]');
    if (!mount) return null;
    var section = panel.closest('.js-apply') || panel;
    var pid = panel.id || ('apply-' + index);
    var webhook = panel.getAttribute('data-webhook');
    var statusEl = panel.querySelector('.js-status');
    var backBtn = panel.querySelector('[data-action="back"]');
    var countEl = panel.querySelector('[data-count]');
    var fillEl = panel.querySelector('[data-fill]');
    var calendarWrap = panel.querySelector('[data-calendar]');
    var STORE_KEY = 'craydl_flow_1203v_' + CONFIG.variant + '_' + pid + (TEST ? '_test_' + testRun() : '');
    var advanceTimer = null;
    var submitting = false;
    var current = null;     // the screen element on show
    var st = load() || fresh();
    if (CONFIG.variant === 'homeowners' && !st.a.role) st.a.role = 'homeowner';   // pre-segmented page: preselected
    if (TEST && index === 0) window.__craydlFiles = okFiles();

    function fresh() {
      return { screen: 'role', a: { role: '', needs: [], status: '', project: '', docs: {}, files: [], link: '', flag: '', builder: '', builderName: '', software: false },
        c: { first_name: '', last_name: '', email: '', phone: '' }, view: 'form', submitted: null, bookedSent: false, softwareSent: false };
    }
    function load() { try { var s = JSON.parse(sessionStorage.getItem(STORE_KEY) || 'null'); return s && s.a ? s : null; } catch (e) { return null; } }
    function save() {
      try { sessionStorage.setItem(STORE_KEY, JSON.stringify(st)); } catch (e) { /* storage blocked */ }
      if (TEST && index === 0) { window.__craydlFiles = okFiles(); if (testUi && testUi.files) testUi.files(); }   // 1204p: live file list in the drawer
    }
    function uploadPrefix() {
      if (!st.a.uploadId) {
        var r = (window.crypto && crypto.getRandomValues) ? Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(12)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join('') : (Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
        st.a.uploadId = r; st.a.uploadDay = azDay(); save();
      }
      return 'leads/' + (TEST ? '_TEST/' : '') + st.a.uploadDay + '/' + st.a.uploadId + '/';
    }
    var folderReq = null;
    function ensureFolder() {
      if (st.a.folder && st.a.folder.folder) return Promise.resolve(st.a.folder);
      if (!folderReq) folderReq = uploadApi({ action: 'folder' }).then(function (f) { st.a.folder = f; save(); return f; }, function (e) { folderReq = null; throw e; });
      return folderReq;
    }
    function announce(msg) {
      if (!statusEl) return;
      statusEl.textContent = '';
      setTimeout(function () { statusEl.textContent = msg; }, 60);
    }
    function role() { return st.a.role; }
    function isYesStatus() { var s = STATUSES.filter(function (x) { return x.v === st.a.status; })[0]; return !!(s && s.yes); }

    /* The screen path depends on the answers (branching exactly as the blueprint). */
    function path() {
      var p = ['role', 'need', 'status'];
      if (isYesStatus()) p.push('project');
      p.push('docs', 'upload', 'flag');
      if (role() !== 'builder') p.push('builder');
      p.push('software', 'contact');
      return p;
    }

    /* ---- tags + payload ---- */
    function docsTags() {
      var r = role(), d = DOCS[r] || DOCS.other, a = st.a.docs || {}, tags = [];
      if (d.type === 'single') {
        var o = d.opts.filter(function (x) { return x.v === a.choice; })[0];
        if (o) tags = tags.concat(o.tags);
      } else if (d.type === 'multi') {
        var sel = a.multi || [];
        d.opts.forEach(function (o) { if (sel.indexOf(o.v) !== -1) tags = tags.concat(o.tags); });
        if (sel.length && sel.indexOf('none') === -1) tags.push(sel.indexOf('architecture') !== -1 ? 'plans-full' : 'plans-partial');
      } else if (d.type === 'toggles') {
        d.rows.forEach(function (row) {
          var v = a[row.k];
          if (v === 'yes') tags = tags.concat(row.yes);
          if (v === 'no') tags = tags.concat(row.no);
          if (row.which && v === 'yes') row.which.forEach(function (w) { if ((a.which || []).indexOf(w.v) !== -1) tags.push(w.tag); });
        });
      }
      return tags;
    }
    // 1204p: only files that really uploaded (a real https URL) are ever logged or sent
    function okFiles() { return st.a.files.filter(function (f) { return !!fileUrl(f.url); }); }
    function docsUploaded() { return okFiles().length > 0 || validLink(st.a.link); }
    function allTags() {
      var t = [];
      var r = ROLES.filter(function (x) { return x.v === role(); })[0];
      if (r) t.push(r.tag);
      st.a.needs.forEach(function (n) { if (NEED_META[n]) t.push(NEED_META[n].tag); });
      var s = STATUSES.filter(function (x) { return x.v === st.a.status; })[0];
      if (s) t.push(s.tag);
      t = t.concat(docsTags());
      if (docsUploaded()) t.push('docs-uploaded');
      if (st.a.flag.trim()) t.push('questions-flagged');
      if (role() !== 'builder' && st.a.builder) t.push(st.a.builder === 'yes' ? 'builder-in-mind-yes' : 'builder-in-mind-no');
      if (st.a.software) { t.push('software-magnet-claimed'); t.push('software requested'); }   // 1204w: GHL contact tag
      return t.filter(function (x, i) { return t.indexOf(x) === i; });
    }
    function docsSummary() {
      var r = role(), d = DOCS[r] || DOCS.other, a = st.a.docs || {};
      if (d.type === 'single') { var o = d.opts.filter(function (x) { return x.v === a.choice; })[0]; return o ? o.label : ''; }
      if (d.type === 'multi') return d.opts.filter(function (o) { return (a.multi || []).indexOf(o.v) !== -1; }).map(function (o) { return o.label; }).join(', ');
      return d.rows.map(function (row) {
        var v = a[row.k] ? (a[row.k] === 'yes' ? 'Yes' : 'No') : 'Not answered';
        if (row.which && a[row.k] === 'yes') {
          var w = row.which.filter(function (x) { return (a.which || []).indexOf(x.v) !== -1; }).map(function (x) { return x.label; });
          if (w.length) v += ' (' + w.join(', ') + ')';
        }
        return row.q + ' ' + v;
      }).join(' | ');
    }
    function payload(stage) {
      var a = st.a, c = st.c, tags = allTags();
      var r = ROLES.filter(function (x) { return x.v === a.role; })[0];
      var s = STATUSES.filter(function (x) { return x.v === a.status; })[0];
      var needs = a.needs.map(function (n) { return NEED_META[n] ? NEED_META[n].t : n; });
      var plans = tags.filter(function (t) { return /^plans-/.test(t); })[0] || '';
      var links = okFiles().map(function (f) { return fileUrl(f.url); });
      var notes = [
        'Role: ' + (r ? r.label : ''),
        'Pain points: ' + painPoints(a.needs).join(', '),
        'Needs: ' + needs.join(', '),
        'Project status: ' + (s ? s.label : ''),
        a.project.trim() ? 'Project: ' + a.project.trim() : '',
        'Plans and docs: ' + docsSummary(),
        'Docs uploaded: ' + (docsUploaded() ? 'Yes' : 'No'),
        a.folder && links.length ? 'Upload folder: ' + a.folder.url : '',
        links.length ? 'Files: ' + okFiles().map(function (f) { return f.name; }).join(', ') : '',
        validLink(a.link) ? 'Folder link: ' + a.link.trim() : '',
        a.flag.trim() ? 'Flagged for the call: ' + a.flag.trim() : '',
        a.role !== 'builder' && a.builder ? 'Builder in mind: ' + (a.builder === 'yes' ? 'Yes' + (a.builderName.trim() ? ', ' + a.builderName.trim() : '') : 'No') : '',
        'Free software claimed: ' + (a.software ? 'Yes' : 'No')
      ].filter(Boolean).join('\n');
      var p = {
        stage: stage, partial: false, qualified: 'yes',
        first_name: c.first_name, last_name: c.last_name, email: c.email, phone: c.phone, company_name: '',
        role: r ? r.label : '', avatar: r ? r.tag : '',
        pain_point: painPoints(a.needs).join(', '),
        needs: needs.join(', '), need_tags: a.needs.map(function (n) { return NEED_META[n] ? NEED_META[n].tag : ''; }).join(','),
        project_status: s ? s.label : '', status_tag: s ? s.tag : '',
        project_description: a.project.trim(),
        plans_status: plans, plans_docs: docsSummary(),
        docs_tags: tags.filter(function (t) { return /^(docs-(architecture|civil|landscape|interior)|forecast-ready)$/.test(t); }).join(','),
        docs_uploaded: docsUploaded() ? 'yes' : 'no',
        upload_folder_url: validLink(a.link) ? a.link.trim() : (a.folder && links.length ? a.folder.url : ''), upload_folder_name: a.folder && links.length ? (a.folder.name || '') : '',
        // 1204p: filename on one line, the URL ALONE on the next line (mail apps auto-link it, copy pastes a clean URL)
        file_links: okFiles().map(function (f) { return f.name + '\n' + fileUrl(f.url); }).join('\n\n'), file_count: okFiles().length, docs_link: validLink(a.link) ? a.link.trim() : '',
        flagged_questions: a.flag.trim(),
        builder_in_mind: a.role === 'builder' ? '' : (a.builder || ''), builder_name: a.builder === 'yes' ? a.builderName.trim() : '',
        software_claimed: a.software ? 'yes' : 'no',
        software_tag: a.software ? 'software requested' : '',   // 1204w: GHL 'Add contact tag' uses {{inboundWebhookRequest.software_tag}}
        tags: tags.concat(['source-craydl-com']).join(','),
        lead_source: 'craydl.com',
        call_prep_notes: notes,
        // legacy keys kept so the existing GHL mapping keeps working
        project_type: '', project_value: '', timeline: s ? s.label : '', field_problem: painPoints(a.needs).join(', '), build_worry: '',
        page_url: window.location.href, page_variant: CONFIG.variant,
        meta_event_id: leadEventId()
      };
      p.email_summary = emailSummary(stage, p, r, s, needs);
      var ids = clickIds();
      p.fbclid = ids.fbclid; p.fbc = ids.fbc; p.fbp = ids.fbp;
      return p;
    }
    // 1204b: one plain-text email body with every answer and every file link, so a GHL "Send Email" step only needs
    // {{inboundWebhookRequest.email_summary}}.
    function emailSummary(stage, p, r, s, needs) {
      var a = st.a, lines = [];
      function add(label, v) { if (v !== undefined && v !== null && String(v).trim() !== '') lines.push(label + ': ' + String(v).trim()); }
      lines.push(stage === 'booked' ? 'CRAYDL consultation BOOKED' : stage === 'software' ? 'CRAYDL lead: not ready to book, asked for the free software' : 'New CRAYDL consultation request');
      lines.push('');
      add('Name', (p.first_name + ' ' + p.last_name).trim()); add('Email', p.email); add('Phone', p.phone); add('Role', r ? r.label : '');
      lines.push('');
      add('Pain points', p.pain_point); add('Wants help with', needs.join(', ')); add('Project status', s ? s.label : '');
      add('Project', p.project_description); add('Plans and docs', p.plans_docs);
      lines.push('');
      var fl = okFiles();
      lines.push('Uploaded files (' + fl.length + '):');
      if (fl.length) fl.forEach(function (f, i) { if (i) lines.push(''); lines.push(f.name + ' (' + fmtSize(f.size || 0) + ')'); lines.push(fileUrl(f.url)); }); else lines.push('None');
      if (validLink(a.link)) { lines.push(''); lines.push('Folder link they pasted:'); lines.push(a.link.trim()); }
      lines.push('');
      add('Flagged for the call', p.flagged_questions);
      if (a.role !== 'builder') add('Builder in mind', a.builder === 'yes' ? 'Yes' + (p.builder_name ? ', ' + p.builder_name : '') : (a.builder === 'no' ? 'No, introduce builders we trust' : ''));
      add('Free software requested', a.software ? 'Yes' : 'No');
      lines.push('');
      add('Tags', p.tags); add('Page', p.page_url);
      if (p.test_mode) lines.push('THIS IS A TEST SUBMISSION (' + p.test_mode + ')');
      return lines.join('\n');
    }
    function send(stage) {
      var p = payload(stage);
      if (!TEST) return postWebhook(webhook, p);
      var real = testSendOn();
      if (real) { p.tags = p.tags ? p.tags + ',' + TEST_TAG : TEST_TAG; p.test_mode = TEST_TAG; p.call_prep_notes = '[' + TEST_TAG + '] ' + p.call_prep_notes; p.email_summary = p.email_summary + '\nTHIS IS A TEST SUBMISSION (' + TEST_TAG + ')'; }
      testLog({ type: 'webhook', title: 'GHL webhook, stage "' + stage + '": ' + (real ? 'SENT to GHL as ' + TEST_TAG : 'NOT sent (test mode)'), data: p, files: okFiles() });
      return real ? postWebhook(webhook, p) : Promise.resolve(true);
    }
    function simulateBooking() {
      testLog({ type: 'note', title: 'Simulated booking (no real appointment was made)' });
      showBooked();
      appApi.sendBooked();
      if (appApi.isBooked()) fireLeadOnce(bookedParams());
    }

    /* ---- progress, navigation ---- */
    function progress() {
      var p = path(), i = p.indexOf(st.screen);
      var total = p.length + 1;   // + the calendar
      var pos = st.view === 'form' ? i + 1 : total;
      if (fillEl) fillEl.style.transform = 'scaleX(' + (pos / total).toFixed(4) + ')';
      if (countEl) countEl.textContent = st.view === 'form' ? 'Step ' + pos + ' of ' + total : '';
      if (backBtn) backBtn.hidden = st.view !== 'form' || i <= 0;
      return { pos: pos, total: total };
    }
    function cancelAdvance() { if (advanceTimer) { clearTimeout(advanceTimer); advanceTimer = null; } }
    function go(screen, dir) {
      cancelAdvance();
      st.screen = screen; st.view = 'form'; save();
      render(dir || 1, true);
    }
    function next() {
      var p = path(), i = p.indexOf(st.screen);
      if (i < p.length - 1) go(p[i + 1], 1);
    }
    function back() {
      var p = path(), i = p.indexOf(st.screen);
      if (i > 0) go(p[i - 1], -1);
    }
    function autoNext() {
      cancelAdvance();
      var at = st.screen;
      advanceTimer = setTimeout(function () { advanceTimer = null; if (st.screen === at && st.view === 'form') next(); }, FLOW.advanceMs);
    }

    /* ---- screen builders ---- */
    function screenShell(title, sub) {
      // 1204h: a flex column (div role=group) so the step can be fitted to the viewport; the heading names the group
      var fs = h('div', { 'class': 'cf__screen', role: 'group', 'aria-labelledby': pid + '-h-' + st.screen, 'data-screen': st.screen });
      var lg = h('p', { 'class': 'q__legend cf__h', tabindex: '-1', id: pid + '-h-' + st.screen, text: title });
      fs.appendChild(lg);
      if (sub) fs.appendChild(h('p', { 'class': 'cf__sub', text: sub }));
      return fs;
    }
    function continueRow(label, enabled, onClick, extra) {
      var btn = h('button', { type: 'button', 'class': 'btn btn--primary btn--block cf__next', onclick: onClick }, [label]);
      if (!enabled) btn.setAttribute('aria-disabled', 'true');
      var row = h('div', { 'class': 'cf__actions' }, [btn]);
      if (extra) row.appendChild(extra);
      return row;
    }
    function errorLine() { return h('p', { 'class': 'field__error cf__err', role: 'alert' }); }
    // A picture card (radio or checkbox). opt: {v,label,desc,img,alt}
    function card(type, name, opt, checked, layout) {
      var id = pid + '-' + name + '-' + opt.v;
      var input = h('input', { type: type, name: pid + '-' + name, value: opt.v, id: id, 'class': 'cf__input' });
      input.checked = !!checked;
      var body = opt.pains ? h('span', { 'class': 'cf__body cf__body--pain' }, [
        h('span', { 'class': 'cf__pains' }, opt.pains.map(function (t) { return h('span', { 'class': 'cf__pain', text: t }); })),
        h('span', { 'class': 'cf__rule', 'aria-hidden': 'true' }),
        h('span', { 'class': 'cf__fix' }, ['We handle it with: ', h('strong', { text: opt.label })]),
        h('span', { 'class': 'cf__desc', text: opt.desc })
      ]) : h('span', { 'class': 'cf__body' }, [
        h('span', { 'class': 'cf__label', text: opt.label }),
        opt.desc ? h('span', { 'class': 'cf__desc', text: opt.desc }) : null
      ]);
      var tick = h('span', { 'class': 'cf__tick', 'aria-hidden': 'true', html: SVG_CHECK });
      return h('label', { 'class': 'cf__card' + (layout ? ' cf__card--' + layout : ''), 'for': id }, [
        input, h('span', { 'class': 'cf__face' }, [picture(opt.img, opt.alt), tick, body])
      ]);
    }

    function sRole() {
      var fs = screenShell('What best describes you?');
      var grid = h('div', { 'class': 'cf__grid cf__grid--roles' });
      ROLES.forEach(function (r) { grid.appendChild(card('radio', 'role', { v: r.v, label: r.label, img: r.img, alt: r.alt }, st.a.role === r.v)); });
      fs.appendChild(grid);
      var err = errorLine();
      fs.appendChild(err);
      grid.addEventListener('change', function (e) {
        if (st.a.role !== e.target.value) { st.a.docs = {}; }   // docs answers are role-specific
        st.a.role = e.target.value; save(); err.textContent = ''; markNext(fs, true);
      });
      bindPick(grid, function () { return !!st.a.role; });
      fs.appendChild(continueRow('Continue', !!st.a.role, function () {
        if (!st.a.role) { err.textContent = 'Choose the option that describes you.'; return; }
        next();
      }));
      return fs;
    }
    function sNeed() {
      var cfg = NEEDS[role()] || NEEDS.other;
      var fs = screenShell(cfg.h, 'Choose one or more.');
      var list = h('div', { 'class': 'cf__list' });
      cfg.order.forEach(function (k) {
        var m = NEED_META[k];
        var title = (k === 'documentation' && cfg.docTitle) ? cfg.docTitle : m.t;
        var pains = (PAINS[role()] || PAINS.other)[k];
        list.appendChild(card('checkbox', 'need', { v: k, label: title, desc: cfg.d[k], img: m.img, alt: m.alt, pains: pains }, st.a.needs.indexOf(k) !== -1, 'pain'));
      });
      fs.appendChild(list);
      var err = errorLine();
      fs.appendChild(err);
      list.addEventListener('change', function () {
        st.a.needs = Array.prototype.slice.call(list.querySelectorAll('input:checked')).map(function (i) { return i.value; });
        save(); err.textContent = ''; markNext(fs, st.a.needs.length > 0);
      });
      enterContinues(list, function () { return st.a.needs.length > 0; });
      fs.appendChild(continueRow('Continue', st.a.needs.length > 0, function () {
        if (!st.a.needs.length) { err.textContent = 'Pick at least one.'; return; }
        next();
      }));
      return fs;
    }
    function sStatus() {
      var fs = screenShell('Do you have a project in mind right now?');
      var grid = h('div', { 'class': 'cf__grid cf__grid--3' });
      STATUSES.forEach(function (s) { grid.appendChild(card('radio', 'status', s, st.a.status === s.v)); });
      fs.appendChild(grid);
      var err = errorLine();
      fs.appendChild(err);
      grid.addEventListener('change', function (e) { st.a.status = e.target.value; save(); err.textContent = ''; markNext(fs, true); progress(); });
      bindPick(grid, function () { return !!st.a.status; });
      fs.appendChild(continueRow('Continue', !!st.a.status, function () {
        if (!st.a.status) { err.textContent = 'Choose where you are.'; return; }
        next();
      }));
      return fs;
    }
    function sProject() {
      var fs = screenShell('Tell us about it in a sentence or two.', 'Project type, location, rough size.');
      var id = pid + '-project';
      var ta = h('textarea', { id: id, 'class': 'cf__textarea', rows: '4', maxlength: '1200', 'aria-labelledby': pid + '-h-project',
        placeholder: 'e.g. 9,000 sq ft custom home, Paradise Valley, AZ', oninput: function () { st.a.project = ta.value; save(); } });
      ta.value = st.a.project;
      fs.appendChild(h('div', { 'class': 'field cf__field' }, [ta]));
      fs.appendChild(continueRow('Continue', true, next));
      return fs;
    }
    function sDocs() {
      var d = DOCS[role()] || DOCS.other;
      var a = st.a.docs = st.a.docs || {};
      var fs = screenShell(d.q, d.type === 'multi' ? 'Choose all that apply.' : null);
      var err = errorLine();
      function ok() {
        if (d.type === 'single') return !!a.choice;
        if (d.type === 'multi') return (a.multi || []).length > 0;
        return d.rows.every(function (r) { return !!a[r.k]; });
      }
      if (d.type === 'single') {
        var grid = h('div', { 'class': 'cf__grid ' + (d.opts.length === 3 ? 'cf__grid--3' : 'cf__grid--2') });
        d.opts.forEach(function (o) { grid.appendChild(card('radio', 'docs', o, a.choice === o.v)); });
        grid.addEventListener('change', function (e) { a.choice = e.target.value; save(); err.textContent = ''; markNext(fs, true); });
        bindPick(grid, ok);
        fs.appendChild(grid);
      } else if (d.type === 'multi') {
        var g2 = h('div', { 'class': 'cf__grid cf__grid--roles' });
        d.opts.forEach(function (o) { g2.appendChild(card('checkbox', 'docs', o, (a.multi || []).indexOf(o.v) !== -1)); });
        g2.addEventListener('change', function (e) {
          var t = e.target;
          if (t.checked && t.value === 'none') g2.querySelectorAll('input').forEach(function (i) { if (i !== t) i.checked = false; });
          if (t.checked && t.value !== 'none') { var n = g2.querySelector('input[value="none"]'); if (n) n.checked = false; }
          a.multi = Array.prototype.slice.call(g2.querySelectorAll('input:checked')).map(function (i) { return i.value; });
          save(); err.textContent = ''; markNext(fs, ok());
        });
        enterContinues(g2, ok);
        fs.appendChild(g2);
      } else {
        var rows = h('div', { 'class': 'cf__toggles' });
        d.rows.forEach(function (row) {
          var gid = pid + '-tg-' + row.k;
          var seg = h('div', { 'class': 'cf__seg', role: 'radiogroup', 'aria-labelledby': gid + '-q' });
          ['yes', 'no'].forEach(function (v) {
            var id = gid + '-' + v;
            var inp = h('input', { type: 'radio', name: gid, id: id, value: v, 'class': 'cf__input' });
            inp.checked = a[row.k] === v;
            seg.appendChild(h('label', { 'class': 'cf__pill', 'for': id }, [inp, h('span', { text: v === 'yes' ? 'Yes' : 'No' })]));
          });
          var wrap = h('div', { 'class': 'cf__toggle' }, [h('p', { 'class': 'cf__tq', id: gid + '-q', text: row.q }), seg]);
          var which = null;
          if (row.which) {
            which = h('div', { 'class': 'cf__which', role: 'group', 'aria-label': 'Which ones?' }, [h('p', { 'class': 'cf__whichq', text: 'Which ones?' })]);
            row.which.forEach(function (w) {
              var id = gid + '-w-' + w.v;
              var cb = h('input', { type: 'checkbox', id: id, value: w.v, 'class': 'cf__input' });
              cb.checked = (a.which || []).indexOf(w.v) !== -1;
              which.appendChild(h('label', { 'class': 'cf__chip', 'for': id }, [cb, h('span', { 'class': 'cf__chiptick', 'aria-hidden': 'true', html: SVG_CHECK }), h('span', { text: w.label })]));
            });
            which.hidden = a[row.k] !== 'yes';
            which.addEventListener('change', function () {
              a.which = Array.prototype.slice.call(which.querySelectorAll('input:checked')).map(function (i) { return i.value; });
              save();
            });
            wrap.appendChild(which);
          }
          seg.addEventListener('change', function (e) {
            a[row.k] = e.target.value;
            if (which) which.hidden = a[row.k] !== 'yes';
            save(); err.textContent = ''; markNext(fs, ok());
          });
          rows.appendChild(wrap);
        });
        fs.appendChild(rows);
      }
      fs.appendChild(err);
      fs.appendChild(continueRow('Continue', ok(), function () {
        if (!ok()) { err.textContent = d.type === 'toggles' ? 'Answer each one with Yes or No.' : 'Choose an answer.'; return; }
        next();
      }));
      return fs;
    }
    function sUpload() {
      var fs = screenShell('Upload whatever you have.', 'Plans, drawings, scans, docs. Anything helps. The more you upload, the more we can do before we talk.');
      fs.appendChild(h('p', { 'class': 'cf__hook' }, [
        h('strong', { text: 'Upload your full project package' }),
        ' and we can have a quote back to you ' + FLOW.quotePromise + ', plus a Zoom call to walk through it together.'
      ]));
      var zoneWrap = h('div', { 'class': 'cf__zonewrap', hidden: true });
      var fileInput = h('input', { type: 'file', multiple: true, id: pid + '-files', 'class': 'cf__file',
        accept: '.pdf,.dwg,.dxf,.rvt,.rfa,.skp,.ifc,.zip,.e57,.las,.laz,.rcp,.rcs,image/*,application/pdf' });
      var zone = h('label', { 'class': 'cf__zone', 'for': pid + '-files' }, [
        h('span', { 'class': 'cf__zoneicon', 'aria-hidden': 'true', html: ART_UPLOAD }),
        h('span', { 'class': 'cf__zonet' }, [h('strong', { text: 'Drop files here' }), ' or tap to choose']),
        h('span', { 'class': 'cf__zones', text: 'PDF, DWG, DXF, RVT, SKP, IFC, images, ZIP, E57 / LAS / RCP scans. Up to ' + FLOW.maxFiles + ' files, 2 GB each.' })
      ]);
      var chips = h('ul', { 'class': 'cf__chips', role: 'list', 'aria-label': 'Uploaded files' });
      zoneWrap.appendChild(fileInput); zoneWrap.appendChild(zone); zoneWrap.appendChild(chips);
      fs.appendChild(zoneWrap);
      var linkId = pid + '-link';
      var link = h('input', { type: 'url', id: linkId, 'class': 'cf__input-text', inputmode: 'url', autocomplete: 'url', spellcheck: 'false', autocapitalize: 'off',
        placeholder: 'https://drive.google.com/...', maxlength: '600', 'aria-describedby': linkId + '-err' });
      link.value = st.a.link;
      var linkErr = h('p', { 'class': 'field__error', id: linkId + '-err' });
      var linkLabel = h('label', { 'for': linkId, 'class': 'cf__linklabel', text: 'Or paste a link to your Drive or Dropbox folder.' });
      fs.appendChild(h('div', { 'class': 'field cf__field' }, [linkLabel, link, linkErr]));
      link.addEventListener('input', function () { st.a.link = link.value; save(); linkErr.textContent = ''; link.removeAttribute('aria-invalid'); updateBtn(); });
      var pending = 0;
      var cont = continueRow('Continue', true, function () {
        if (pending) { announce('Please wait, your files are still uploading.'); return; }
        if (link.value.trim() && !validLink(link.value)) { linkErr.textContent = 'Paste the full link, starting with https://'; link.setAttribute('aria-invalid', 'true'); link.focus(); return; }
        next();
      });
      var contBtn = cont.querySelector('button');
      function updateBtn() {
        contBtn.textContent = pending ? 'Uploading…' : (docsUploaded() ? 'Continue' : 'Skip for now');
      }
      updateBtn();
      fs.appendChild(cont);

      function chip(f, state) {
        var li = h('li', { 'class': 'cf__chipf' + (state ? ' is-' + state : '') });
        li.appendChild(h('span', { 'class': 'cf__chipname', text: f.name }));
        var meta = h('span', { 'class': 'cf__chipmeta', text: fmtSize(f.size) });
        li.appendChild(meta);
        var bar = h('span', { 'class': 'cf__chipbar', 'aria-hidden': 'true' }, [h('span')]);
        li.appendChild(bar);
        return { li: li, meta: meta, bar: bar.firstChild };
      }
      function drawSaved() {
        // 1204p: redraw only the finished chips; chips still uploading or failed (tap to retry) stay where they are
        Array.prototype.slice.call(chips.querySelectorAll('.cf__chipf.is-done')).forEach(function (el) { chips.removeChild(el); });
        var firstLive = chips.firstChild;
        st.a.files.forEach(function (f, i) {
          var c = chip(f, 'done');
          c.meta.textContent = fmtSize(f.size) + ', uploaded';
          c.li.appendChild(h('button', { type: 'button', 'class': 'cf__chipx', 'aria-label': 'Remove ' + f.name, html: '<svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true"><path d="M5 5l10 10M15 5L5 15" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
            onclick: function () { st.a.files.splice(i, 1); save(); drawSaved(); updateBtn(); announce(f.name + ' removed.'); } }));
          chips.insertBefore(c.li, firstLive);
        });
      }
      drawSaved();
      function addFiles(list) {
        var files = Array.prototype.slice.call(list || []);
        if (!files.length) return;
        var room = FLOW.maxFiles - st.a.files.length - pending;
        if (files.length > room) { announce('Up to ' + FLOW.maxFiles + ' files. Paste a folder link for the rest.'); files = files.slice(0, Math.max(0, room)); }
        files.forEach(function (file) {
          var c = chip({ name: file.name, size: file.size }, 'up');
          chips.appendChild(c.li);
          if (!ALLOWED_EXT.test(file.name)) { c.li.className = 'cf__chipf is-err'; c.meta.textContent = 'This file type is not accepted, paste a link instead'; return; }
          if (file.size > FLOW.maxFileMb * 1024 * 1024) { c.li.className = 'cf__chipf is-err'; c.meta.textContent = 'Too large, paste a link instead'; return; }
          startUpload(file, c);
        });
      }
      // 1204p: one upload attempt. A file is only saved (and later logged / sent) once storage returned a real https URL.
      // A failure turns the chip into "Upload failed, tap to retry"; tapping it retries the same file.
      function startUpload(file, c) {
        pending++; updateBtn();
        c.li.className = 'cf__chipf is-up'; c.li.removeAttribute('role'); c.li.removeAttribute('tabindex'); c.li.onclick = null; c.li.onkeydown = null;
        c.meta.textContent = fmtSize(file.size);
        var bar = function (r) { c.bar.style.transform = 'scaleX(' + Math.max(0, Math.min(1, r)).toFixed(3) + ')'; };
        bar(0);
        uploadProvider().then(function (prov) {
          if (prov === 'blob') {
            return blobClient().then(function (B) {
              return B.upload(uploadPrefix() + blobName(file.name), file, {
                access: 'public', handleUploadUrl: FLOW.blobApi, multipart: file.size > 50 * 1024 * 1024,
                clientPayload: JSON.stringify({ test: TEST }),
                onUploadProgress: function (p) { bar((p && p.percentage ? p.percentage : 0) / 100); }
              });
            }).then(function (blob) { return { url: blob && blob.url }; });
          }
          if (prov !== 'drive') throw new Error('no_upload_provider');
          return ensureFolder().then(function (f) {
            return uploadApi({ action: 'file', folder: f.folder, token: f.token, name: cleanName(file.name), size: file.size, type: file.type || '' });
          }).then(function (sres) {
            return putToDrive(sres.uploadUrl, file, bar);
          }).then(function (meta) { return { url: meta && meta.id ? 'https://drive.google.com/file/d/' + meta.id + '/view' : '' }; });
        }).then(function (done) {
          var u = fileUrl(done && done.url);
          if (!u) throw new Error('no_file_url');
          pending--;
          if (c.li.parentNode) c.li.parentNode.removeChild(c.li);
          st.a.files.push({ name: file.name, size: file.size, url: u });
          save(); drawSaved(); updateBtn();
          announce(file.name + ' uploaded.');
        }).catch(function (err) {
          pending--; updateBtn();
          if (TEST) testLog({ type: 'note', title: 'Upload FAILED (no link logged): ' + file.name + ' (' + String(err && err.message || err).slice(0, 80) + ')' });
          c.li.className = 'cf__chipf is-err is-retry';
          c.meta.textContent = 'Upload failed, tap to retry';
          c.li.setAttribute('role', 'button'); c.li.setAttribute('tabindex', '0');
          c.li.setAttribute('aria-label', file.name + ': upload failed, tap to retry');
          c.li.onclick = function () { startUpload(file, c); };
          c.li.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); startUpload(file, c); } };
          try { c.li.scrollIntoView({ block: 'nearest', behavior: reduceMotion ? 'auto' : 'smooth' }); } catch (e) { /* old browsers */ }
          announce(file.name + ' did not upload. Tap it to retry, or paste a folder link instead.');
        });
      }
      fileInput.addEventListener('change', function () { addFiles(fileInput.files); fileInput.value = ''; });
      ['dragenter', 'dragover'].forEach(function (t) { zone.addEventListener(t, function (e) { e.preventDefault(); zone.classList.add('is-over'); }); });
      ['dragleave', 'drop'].forEach(function (t) { zone.addEventListener(t, function (e) { e.preventDefault(); zone.classList.remove('is-over'); }); });
      zone.addEventListener('drop', function (e) { addFiles(e.dataTransfer && e.dataTransfer.files); });
      uploadsEnabled().then(function (on) {
        zoneWrap.hidden = !on;
        if (!on && TEST) {   // 1203y: show the upload UI in test mode, with a note, if no upload store is connected
          zoneWrap.hidden = false;
          fileInput.disabled = true;
          zone.classList.add('is-off');
          zoneWrap.insertBefore(h('p', { 'class': 'cf__testnote', text: 'Test mode note: file upload is not connected on this deployment yet. The link field below works now.' }), zone);
          return;
        }
        if (!on) linkLabel.textContent = 'Paste a link to your Drive or Dropbox folder.';
      });
      return fs;
    }
    function sFlag() {
      var fs = screenShell('Anything important you want us to go over on the call?', 'Drop it here. We’ll flag it and have answers ready before we meet.');
      var ta = h('textarea', { id: pid + '-flag', 'class': 'cf__textarea', rows: '4', maxlength: '2000', 'aria-labelledby': pid + '-h-flag',
        placeholder: 'Optional', oninput: function () { st.a.flag = ta.value; save(); upd(); } });
      ta.value = st.a.flag;
      fs.appendChild(h('div', { 'class': 'field cf__field' }, [ta]));
      var row = continueRow('Continue', true, next);
      function upd() { row.querySelector('button').textContent = st.a.flag.trim() ? 'Continue' : 'Skip'; }
      upd();
      fs.appendChild(row);
      return fs;
    }
    function sBuilder() {
      var fs = screenShell('Do you have a builder in mind for the project?');
      var grid = h('div', { 'class': 'cf__grid cf__grid--2' });
      BUILDER_OPTS.forEach(function (o) { grid.appendChild(card('radio', 'builder', o, st.a.builder === o.v)); });
      fs.appendChild(grid);
      var nameId = pid + '-builder-name';
      var nameIn = h('input', { type: 'text', id: nameId, 'class': 'cf__input-text', maxlength: '160', autocapitalize: 'words',
        oninput: function () { st.a.builderName = nameIn.value; save(); } });
      nameIn.value = st.a.builderName;
      var yesBox = h('div', { 'class': 'field cf__field cf__reveal' }, [h('label', { 'for': nameId, text: 'Who? Name or company is fine. We probably know them.' }), nameIn]);
      var noBox = h('p', { 'class': 'cf__note cf__reveal', text: 'No worries. You partner with the best. We’ll introduce you to builders we trust who build the CRAYDL way.' });
      var err = errorLine();
      function sync() { yesBox.hidden = st.a.builder !== 'yes'; noBox.hidden = st.a.builder !== 'no'; }
      sync();
      fs.appendChild(yesBox); fs.appendChild(noBox); fs.appendChild(err);
      grid.addEventListener('change', function (e) {
        st.a.builder = e.target.value; save(); sync(); err.textContent = ''; markNext(fs, true);
        setTimeout(function () { ensureVisible(panel); }, 60);   // 1204h: re-centre once the follow-up appears
        if (st.a.builder === 'yes') setTimeout(function () { focusQuietly(nameIn); }, 50);
      });
      fs.appendChild(continueRow('Continue', !!st.a.builder, function () {
        if (!st.a.builder) { err.textContent = 'Choose Yes or No.'; return; }
        next();
      }));
      return fs;
    }
    // 1204c/1204g: the REAL product screenshots (privacy-redacted) as a slideshow in a browser frame, plus the feature grid.
    // 1204o: flat, user-scrolled viewer (no zoom / pan / auto-advance) + a "Learn more" button that opens the
    // one-slide-per-feature walkthrough. tour = { onSend, onContinue, sendLabel, continueLabel } (omit = no Learn more here).
    function softwareBlock(compact, features, tour) {
      // 1204s (Brennan): no Learn more button; every slide shows the feature name + description; a swipe hint sits above it.
      var desk = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
      var hint = h('p', { 'class': 'sv__hint' }, [h('span', { 'class': 'sv__cue', 'aria-hidden': 'true', html: ARROW_R }), desk ? 'Swipe or use the arrows to learn more' : 'Swipe to learn more']);
      var viewer = swViewer(SW_TOUR, { tour: true, inline: true, label: 'CRAYDL software features', onChange: function (i) { if (i > 0) hint.classList.add('is-done'); } });
      var f = h('figure', { 'class': 'cf__soft cf__soft--shot cf__soft--feat' + (compact ? ' cf__soft--compact' : '') }, [hint, viewer]);
      if (features) f.appendChild(featureGrid());
      return f;
    }
    function learnMoreBtn(tour, cls) {
      return h('button', { type: 'button', 'class': cls || 'btn btn--ghost cf__learn', 'aria-haspopup': 'dialog', onclick: function () { swTour(tour); } }, ['Learn more']);
    }
    function claimFromTour() {   // "Send me access" inside the walkthrough on the confirmation / software pages
      st.a.software = true; save();
      if (!st.softwareSent) { st.softwareSent = true; save(); send('software'); }
      announce('Your free software access is on its way.');
    }
    function sSoftware() {
      var fs = screenShell('Before you book. Want free access to our builder software?');
      fs.appendChild(softwareBlock());
      fs.appendChild(h('p', { 'class': 'cf__sub cf__sub--soft', text: FLOW.softwareCopy }));
      var accept = function () { st.a.software = true; save(); next(); };
      var decline = function () { st.a.software = false; save(); next(); };
      var sendLabel = st.a.software ? 'Access requested. Continue' : 'Send me access';
      var skip = h('button', { type: 'button', 'class': 'cf__textbtn', onclick: decline }, ['No thanks, take me to booking']);
      var row = continueRow(sendLabel, true, accept, skip);
      // Learn more comes FIRST, side by side with Send me access
      fs.appendChild(row);
      return fs;
    }
    function sContact() {
      var fs = screenShell('Book your consultation.', 'Your details fill in the calendar for you, so booking is one click.');
      var defs = [
        { k: 'first_name', l: 'First name', ac: 'given-name', t: 'text', half: true, msg: 'Enter your first name.' },
        { k: 'last_name', l: 'Last name', ac: 'family-name', t: 'text', half: true, msg: 'Enter your last name.' },
        { k: 'email', l: 'Email', ac: 'email', t: 'email', im: 'email', msg: 'Enter a valid email address, like name@company.com.' },
        { k: 'phone', l: 'Phone', ac: 'tel', t: 'tel', im: 'tel', msg: 'Enter a valid 10-digit US phone number.', ph: '(480) 555-0123' }
      ];
      var inputs = {};
      var two = h('div', { 'class': 'fields fields--2' });
      defs.forEach(function (d) {
        var id = pid + '-' + d.k;
        var inp = h('input', { id: id, name: d.k, type: d.t, autocomplete: d.ac, inputmode: d.im, required: true, maxlength: d.k === 'phone' ? '20' : '120',
          'aria-describedby': id + '-err', placeholder: d.ph, spellcheck: d.t === 'email' ? 'false' : null, autocapitalize: d.t === 'email' ? 'off' : (d.t === 'text' ? 'words' : null) });
        inp.value = st.c[d.k] || '';
        var errp = h('p', { 'class': 'field__error', id: id + '-err' });
        var f = h('div', { 'class': 'field' }, [h('label', { 'for': id, text: d.l }), inp, errp]);
        inputs[d.k] = { el: inp, err: errp, def: d };
        inp.addEventListener('input', function () { st.c[d.k] = inp.value; save(); if (inp.getAttribute('aria-invalid')) check(d.k); });
        inp.addEventListener('blur', function () {
          if (d.k === 'phone') { var n = normalizeUsPhone(inp.value); if (n) { inp.value = formatUsPhone(n); st.c.phone = inp.value; save(); } }
          if (inp.value.trim()) check(d.k);
        });
        if (d.half) two.appendChild(f); else fs.appendChild(f);
      });
      fs.insertBefore(two, fs.querySelector('.field'));
      function check(k) {
        var x = inputs[k], v = x.el.value.trim(), bad;
        if (k === 'email') bad = !EMAIL_RE.test(v);
        else if (k === 'phone') bad = !normalizeUsPhone(v);
        else bad = !v;
        x.err.textContent = bad ? x.def.msg : '';
        if (bad) x.el.setAttribute('aria-invalid', 'true'); else x.el.removeAttribute('aria-invalid');
        return !bad;
      }
      var submit = h('button', { type: 'submit', 'class': 'btn btn--primary btn--block btn--submit cf__next' }, [
        h('span', { 'class': 'btn__label', text: 'See Available Times' }), h('span', { 'class': 'btn__spinner', 'aria-hidden': 'true' })]);
      var form = h('form', { 'class': 'cf__form', novalidate: true }, []);
      fs.appendChild(h('div', { 'class': 'cf__actions' }, [submit]));
      fs.appendChild(h('p', { 'class': 'formstep__fine', text: 'Your details are used only to schedule and prepare for your consultation.' }));
      form.appendChild(fs);
      fs.addEventListener('keydown', function (e) {
        if (e.key !== 'Enter' || e.target.tagName !== 'INPUT') return;
        var order = ['first_name', 'last_name', 'email', 'phone'], i = order.indexOf(e.target.name);
        if (i >= 0 && i < order.length - 1 && !inputs[order[i + 1]].el.value.trim()) { e.preventDefault(); inputs[order[i + 1]].el.focus(); }
      });
      form.addEventListener('submit', function (e) {
        e.preventDefault();
        if (submitting) return;
        var firstBad = null;
        ['first_name', 'last_name', 'email', 'phone'].forEach(function (k) { if (!check(k) && !firstBad) firstBad = inputs[k].el; });
        if (firstBad) { announce('Please correct the highlighted fields.'); firstBad.focus(); return; }
        submitting = true;
        submit.disabled = true; submit.setAttribute('data-state', 'loading'); submit.setAttribute('aria-busy', 'true');
        var n = normalizeUsPhone(st.c.phone);
        st.c = { first_name: st.c.first_name.trim(), last_name: st.c.last_name.trim(), email: st.c.email.trim(), phone: n ? '+1' + n : st.c.phone };
        save();
        announce('Submitting your answers.');
        storeUserData(st.c).catch(function () { /* hashing unavailable */ });
        try { sessionStorage.setItem('craydl_variant', CONFIG.variant); } catch (err) { /* storage blocked */ }
        // Name the lead's Drive folder now that we know who it is ("First Last - email - date"), then send everything.
        var renamed = (st.a.folder && st.a.folder.folder)
          ? Promise.race([uploadApi({ action: 'rename', folder: st.a.folder.folder, token: st.a.folder.token, first: st.c.first_name, last: st.c.last_name, email: st.c.email })
              .then(function (r) { if (r && r.url) { st.a.folder.url = r.url; st.a.folder.name = r.name; save(); } }, function () {}),
              new Promise(function (r) { setTimeout(r, 5000); })])
          : Promise.resolve();
        var post = renamed.then(function () { return send('application'); });
        st.submitted = true; save();
        var minWait = new Promise(function (r) { setTimeout(r, 500); });
        function done() { submitting = false; showCalendar(); }
        Promise.all([post, minWait]).then(done, done);
      });
      return form;
    }
    var BUILDERS = { role: sRole, need: sNeed, status: sStatus, project: sProject, docs: sDocs, upload: sUpload, flag: sFlag, builder: sBuilder, software: sSoftware, contact: sContact };

    function markNext(fs, ok) {
      var b = fs.querySelector('.cf__next');
      if (b) { if (ok) b.removeAttribute('aria-disabled'); else b.setAttribute('aria-disabled', 'true'); }
    }
    // Single-select cards: a tap or click (or Space / Enter) picks and moves on after a short beat; arrow keys only browse.
    var navKey = false;
    function bindPick(grid, ok) {
      grid.addEventListener('keydown', function (e) {
        if (/^Arrow/.test(e.key)) { navKey = true; setTimeout(function () { navKey = false; }, 0); cancelAdvance(); return; }
        if (e.key === 'Enter' && e.target.type === 'radio') {
          e.preventDefault();
          if (!e.target.checked) { e.target.checked = true; e.target.dispatchEvent(new Event('change', { bubbles: true })); }
          if (ok()) next();
        }
      });
      grid.addEventListener('click', function (e) {
        if (!e.target || e.target.type !== 'radio' || navKey) return;
        autoNext();
      });
    }
    function enterContinues(el, ok) {
      el.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && e.target.type === 'checkbox') { e.preventDefault(); if (ok()) next(); }
      });
    }

    function render(dir, focus) {
      var p = path();
      if (p.indexOf(st.screen) === -1) st.screen = p[Math.min(p.length - 1, Math.max(0, p.indexOf('docs')))] || 'role';
      setView('form');
      var el = BUILDERS[st.screen]();
      el.classList.add('cf__pane');
      if (!reduceMotion && dir) el.classList.add(dir < 0 ? 'is-in-back' : 'is-in');
      mount.innerHTML = '';
      mount.appendChild(el);
      current = el;
      var pr = progress();
      var hd = el.querySelector('.cf__h');
      if (focus) {
        announce('Step ' + pr.pos + ' of ' + pr.total + ': ' + (hd ? hd.textContent : ''));
        var target = el.querySelector('.cf__input:checked') || hd;
        focusQuietly(target);
        ensureVisible(panel);
      }
    }

    function setView(v) {
      st.view = v; save();
      panel.setAttribute('data-state', v);
      mount.hidden = v !== 'form';
      ['calendar', 'software', 'booked'].forEach(function (name) { var el = panel.querySelector('[data-view="' + name + '"]'); if (el) el.hidden = v !== name; });
      progress();
    }

    function notReadyBox() {
      var box = panel.querySelector('[data-notready]');
      if (!box) return;
      box.innerHTML = '';
      box.appendChild(h('p', { 'class': 'cf__nrk', text: 'Not ready to book?' }));
      if (st.a.software) {
        box.appendChild(h('p', { 'class': 'cf__nrt', text: 'Your free software access is on its way to ' + (st.c.email || 'your inbox') + '.' }));
        return;
      }
      box.appendChild(h('p', { 'class': 'cf__nrt', text: 'Try our software free. The platform that replaces Buildertrend: budgets, proposals, financials, docs, messaging and scheduling in one place. Free for every CRAYDL client.' }));
      box.appendChild(h('button', { type: 'button', 'class': 'btn btn--ghost cf__nrbtn', onclick: claimSoftware }, ['Try our software free']));
    }
    function claimSoftware() {
      st.a.software = true; save();
      if (!st.softwareSent) { st.softwareSent = true; save(); send('software'); }
      showSoftware();
    }
    function showCalendar() {
      setView('calendar');
      calendarWrap.innerHTML = '';
      if (TEST) {
        calendarWrap.appendChild(h('div', { 'class': 'cf__testcal' }, [
          h('p', { 'class': 'cf__testcal-t', text: 'Test mode: the real calendar is ' + (testSendOn() ? 'shown below. A booking there is REAL.' : 'not loaded, so no real booking can be made.') }),
          h('p', { 'class': 'cf__testcal-u', text: 'Prefilled link: ' + calendarUrl(st.c) }),
          h('button', { type: 'button', 'class': 'btn btn--primary', onclick: simulateBooking }, ['Simulate a booking'])
        ]));
        if (!testSendOn()) {
          notReadyBox();
          focusQuietly(panel.querySelector('[data-title="calendar"]'));
          ensureVisible(panel);
          return;
        }
      }
      var iframe = document.createElement('iframe');
      iframe.src = calendarUrl(st.c);
      iframe.id = CONFIG.calendarId + '_' + Date.now();
      iframe.title = 'Book your CRAYDL pre-construction consultation';
      iframe.setAttribute('scrolling', 'no');
      iframe.style.width = '100%'; iframe.style.border = 'none'; iframe.style.overflow = 'hidden';
      calendarWrap.appendChild(iframe);
      loadScript(CONFIG.calendarScript).catch(function () { /* iframe still works without the resizer */ });
      notReadyBox();
      announce('Answers received. Choose a time for your consultation.');
      focusQuietly(panel.querySelector('[data-title="calendar"]'));
      ensureVisible(panel);
    }
    function showSoftware() {
      setView('software');
      var v = panel.querySelector('[data-view="software"]');
      v.innerHTML = '';
      v.appendChild(h('p', { 'class': 'booked__title', 'data-title': 'software', tabindex: '-1', text: 'Your free software is on its way.' }));
      v.appendChild(softwareBlock(true, true, { onSend: claimFromTour, sendLabel: function () { return st.a.software ? 'Access requested' : 'Send me access'; }, continueLabel: 'Continue' }));
      v.appendChild(h('p', { 'class': 'booked__lede', text: 'Check ' + (st.c.email || 'your inbox') + ' for your access. ' + FLOW.softwareCopy }));
      if (FLOW.softwareAccessUrl) v.appendChild(h('a', { 'class': 'btn btn--primary cf__softlink', href: FLOW.softwareAccessUrl, target: '_blank', rel: 'noopener' }, ['Open your software']));
      if (docsUploaded()) v.appendChild(h('p', { 'class': 'cf__promise', text: 'Uploaded your docs? Your quote lands ' + FLOW.quotePromise + '.' }));
      var myFiles = fileList(okFiles(), 'Your uploaded files', 'fl--confirm');   // 1204p
      if (myFiles) v.appendChild(myFiles);
      v.appendChild(h('p', { 'class': 'booked__fine', text: 'Ready to talk it through? Your calendar is one click away.' }));
      v.appendChild(h('button', { type: 'button', 'class': 'btn btn--primary', onclick: function () { showCalendar(); } }, ['Back to the calendar']));
      announce('Your free software access is on its way.');
      focusQuietly(v.querySelector('[data-title="software"]'));
      ensureVisible(panel);
    }
    // Confirmation additions (blueprint): restate the promise, one-click decision-maker link, software if claimed.
    function bookedExtras() {
      var v = panel.querySelector('[data-view="booked"]');
      var slot = v && v.querySelector('[data-booked-extra]');
      if (!slot) return;
      slot.innerHTML = '';
      slot.appendChild(h('p', { 'class': 'cf__promise', text: 'Uploaded your docs? Your quote lands ' + FLOW.quotePromise + ' and we’ll walk through it on a Zoom.' }));
      var myFiles = fileList(okFiles(), 'Your uploaded files', 'fl--confirm');   // 1204p
      if (myFiles) slot.appendChild(myFiles);
      slot.appendChild(h('div', { 'class': 'cf__dm' }, [
        h('p', { 'class': 'cf__dmt' }, [h('strong', { text: 'Bring the decision-maker.' }), ' Partner, client or lender: send them this link to add themselves to the call.']),
        h('a', { 'class': 'btn btn--ghost', href: CONFIG.calendarBase, target: '_blank', rel: 'noopener' }, ['Add a decision-maker'])
      ]));
      var sw = h('div', { 'class': 'cf__swdone' });
      var swt = h('div', { 'class': 'cf__swtext' });
      sw.appendChild(swt);
      function swText() {
        swt.innerHTML = '';
        swt.appendChild(h('p', {}, st.a.software
          ? [h('strong', { text: 'Your free builder software.' }), ' Access is on its way to ' + (st.c.email || 'your inbox') + '.']
          : [h('strong', { text: 'Want our builder software too?' }), ' ' + FLOW.softwareCopy]));
        if (st.a.software && FLOW.softwareAccessUrl) swt.appendChild(h('a', { 'class': 'btn btn--primary', href: FLOW.softwareAccessUrl, target: '_blank', rel: 'noopener' }, ['Open your software']));
        if (!st.a.software) swt.appendChild(h('button', { type: 'button', 'class': 'btn btn--primary', onclick: function () {
          st.a.software = true; save();
          if (!st.softwareSent) { st.softwareSent = true; save(); send('software'); }
          swText(); announce('Your free software access is on its way.');
        } }, ['Send me access']));
      }
      swText();
      sw.appendChild(softwareBlock(true, true, { onSend: function () { claimFromTour(); swText(); }, sendLabel: function () { return st.a.software ? 'Access requested' : 'Send me access'; }, continueLabel: 'Continue' }));
      slot.appendChild(sw);
    }
    function showBooked(opts) {
      opts = opts || {};
      if (panel.getAttribute('data-state') !== 'booked') {
        setView('booked');
        calendarWrap.innerHTML = '';
        var player = document.querySelector('.vsl__frame--post');
        var slot = panel.querySelector('[data-post-slot]');
        if (player && slot && player.parentNode !== slot) slot.appendChild(player);
        runVidalytics(document.getElementById('vidalytics_embed_ylzf0eQ7NbxmgJGM'));
        bookedExtras();
        announce("You're booked. Check your email for the calendar invite.");
        tellParent({ type: 'craydl-booked', test: !!TEST });
      }
      if (opts.scroll) {
        var goTo = function () { section.scrollIntoView({ behavior: 'auto', block: 'start' }); focusQuietly(panel.querySelector('[data-title="booked"]')); };
        if (document.readyState === 'complete') goTo(); else window.addEventListener('load', goTo);
        requestAnimationFrame(goTo);
      } else {
        focusQuietly(panel.querySelector('[data-title="booked"]'));
        ensureVisible(panel);
      }
    }

    if (backBtn) backBtn.addEventListener('click', back);

    // 1204h: on phones keep the focused text field AND the Next button above the on-screen keyboard.
    function keepAboveKeyboard(field) {
      var vv = window.visualViewport;
      if (!vv || !field || !panel.contains(field)) return;
      var next = panel.querySelector('.cf__pane .cf__next') || panel.querySelector('.cf__pane .btn--submit');
      var vt = vv.offsetTop + topInset(), vb = vv.offsetTop + vv.height;
      var fr = field.getBoundingClientRect(), nr = next ? next.getBoundingClientRect() : fr;
      var top = Math.min(fr.top, nr.top), bottom = Math.max(fr.bottom, nr.bottom), dy = 0;
      if (bottom > vb - 8) dy = bottom - (vb - 8);
      if (fr.top - dy < vt + 8) dy = fr.top - vt - 8;   // never push the field itself out of view
      if (Math.abs(dy) > 2) window.scrollBy({ top: dy, behavior: reduceMotion ? 'auto' : 'smooth' });
    }
    // 1204h: when the step grows or shrinks (a follow-up field, chips, the upload box appearing), re-centre it,
    // unless the visitor is typing (the keyboard logic owns the scroll then) or has scrolled the form out of view.
    if ('ResizeObserver' in window) {
      var roTimer = null, lastH = 0;
      new ResizeObserver(function () {
        var hgt = panel.getBoundingClientRect().height;
        if (Math.abs(hgt - lastH) < 4) return;
        lastH = hgt;
        clearTimeout(roTimer);
        roTimer = setTimeout(function () {
          if (panel.getAttribute('data-state') !== 'form' || isTextField(document.activeElement)) return;
          var r = panel.getBoundingClientRect(), vh = window.innerHeight;
          var visible = Math.min(r.bottom, vh) - Math.max(r.top, 0);
          if (visible > Math.min(r.height, vh) * 0.5) ensureVisible(panel);
        }, 90);
      }).observe(panel);
    }
    function isTextField(t) { return t && (t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && !/^(radio|checkbox|file|hidden)$/.test(t.type))); }
    panel.addEventListener('focusin', function (e) { if (isTextField(e.target)) setTimeout(function () { keepAboveKeyboard(e.target); }, 350); });
    if (window.visualViewport) window.visualViewport.addEventListener('resize', function () {
      var a = document.activeElement;
      if (isTextField(a) && panel.contains(a)) keepAboveKeyboard(a);
    });

    // Restore: a refresh lands on the same screen (or the calendar, once the answers were sent).
    if (st.view === 'calendar' && st.submitted) showCalendar();
    else if (st.view === 'software' && st.submitted) showSoftware();
    else render(0, false);

    var appApi = {
      panel: panel,
      section: section,
      showBooked: showBooked,
      sendBooked: function () {
        if (st.bookedSent || !st.submitted) return;
        st.bookedSent = true; save();
        send('booked');
      },
      hasSubmission: function () { return !!st.submitted; },
      isBooked: function () {
        var v = panel.querySelector('[data-view="booked"]');
        return panel.getAttribute('data-state') === 'booked' && v && !v.hidden && v.offsetParent !== null;
      },
      ownsWindow: function (win) { var f = calendarWrap.querySelector('iframe'); return !!(f && win && f.contentWindow === win); },
      isDirty: function () { return st.screen !== 'role' || !!st.a.role; },
      onOpen: function () { focusQuietly(panel.querySelector('.cf__h')); }
    };
    return appApi;
  }

  /* Test mode drawer: badge, what WOULD be sent, "send to GHL as TEST" toggle, restart. */
  function initTestMode() {
    if (!TEST) return;
    document.documentElement.classList.add('is-test-mode');
    try {   // keep the log across page loads in this test session (e.g. the ?booked=true return)
      var prev = JSON.parse(sessionStorage.getItem('craydl_test_log') || '[]');
      window.__craydlTestLog = prev.concat(window.__craydlTestLog || []);
    } catch (e) { /* ignore */ }
    var badge = h('button', { type: 'button', 'class': 'tm__badge', 'aria-expanded': 'false', 'aria-controls': 'tm-drawer' }, ['TEST MODE: pixel off']);
    var list = h('ol', { 'class': 'tm__log', reversed: true });
    var filesBox = h('div', { 'class': 'tm__files' });   // 1204p: uploaded files, live: clickable, Open, Copy link
    function drawFiles() {
      filesBox.innerHTML = '';
      var fl = window.__craydlFiles || [];
      filesBox.appendChild(h('p', { 'class': 'tm__k', text: 'Uploaded files (' + fl.length + ')' }));
      var l = fileList(fl, '', 'fl--drawer');
      filesBox.appendChild(l || h('p', { 'class': 'tm__p', text: 'None yet. Files appear here as soon as they finish uploading.' }));
    }
    var toggle = h('input', { type: 'checkbox', id: 'tm-send' });
    toggle.checked = testSendOn();
    toggle.addEventListener('change', function () {
      try { sessionStorage.setItem('craydl_test_send', toggle.checked ? '1' : '0'); } catch (e) { /* ignore */ }
      testLog({ type: 'note', title: toggle.checked ? 'Send to GHL as TEST: ON (next submits post for real, tagged ' + TEST_TAG + ')' : 'Send to GHL as TEST: OFF' });
    });
    var drawer = h('aside', { 'class': 'tm__drawer', id: 'tm-drawer', hidden: true, 'aria-label': 'Test mode' }, [
      h('div', { 'class': 'tm__head' }, [h('strong', { text: 'Test mode' }), h('button', { type: 'button', 'class': 'tm__close', 'aria-label': 'Close test mode panel', onclick: function () { open(false); } }, ['×'])]),
      h('p', { 'class': 'tm__p', text: 'Meta pixel and Conversions API are OFF on this page. Nothing below reaches GHL unless the switch is on.' }),
      h('label', { 'class': 'tm__switch', 'for': 'tm-send' }, [toggle, h('span', { text: 'Send to GHL as TEST (adds tag ' + TEST_TAG + ')' })]),
      h('div', { 'class': 'tm__row' }, [
        h('button', { type: 'button', 'class': 'tm__btn', onclick: function () {
          try { Object.keys(sessionStorage).forEach(function (k) { if (/^craydl_/.test(k) && k !== 'craydl_test' && k !== 'craydl_test_send' && k !== 'craydl_qa_live') sessionStorage.removeItem(k); }); } catch (e) { /* ignore */ }
          window.location.href = window.location.pathname + (/[?&]test=1/.test(window.location.search) ? '?test=1' : '') + '#apply';
          setTimeout(function () { window.location.reload(); }, 50);
        } }, ['Restart form'])
      ]),
      filesBox,
      h('p', { 'class': 'tm__k', text: 'What would be sent' }),
      list
    ]);
    function open(on) { drawer.hidden = !on; badge.setAttribute('aria-expanded', String(on)); }
    badge.addEventListener('click', function () { open(drawer.hidden); });
    document.body.appendChild(badge);
    document.body.appendChild(drawer);
    function row(e) {
      var li = h('li', { 'class': 'tm__item tm__item--' + e.type });
      li.appendChild(h('p', { 'class': 'tm__t', text: (e.at ? e.at + '  ' : '') + (e.title || (e.type === 'pixel-blocked' ? 'Pixel call blocked: ' + JSON.stringify(e.args) : e.type)) }));
      if (e.data) {
        var d = e.data;
        if (d.tags !== undefined) li.appendChild(h('p', { 'class': 'tm__tags', text: 'Tags: ' + (d.tags || '(none)') }));
        if (d.pain_point !== undefined) li.appendChild(h('p', { 'class': 'tm__tags', text: 'pain_point: ' + (d.pain_point || '(none)') }));
        var fl = e.files && e.files.length ? fileList(e.files, 'Files in this submission', 'fl--drawer') : null;   // 1204p
        if (fl) li.appendChild(fl);
        if (d.email_summary) li.appendChild(h('details', { open: true }, [h('summary', { text: 'Email Brennan and Adam would get' }), h('pre', { 'class': 'tm__pre', text: d.email_summary })]));
        else if (d.call_prep_notes) li.appendChild(h('pre', { 'class': 'tm__pre', text: d.call_prep_notes }));
        var det = h('details', {}, [h('summary', { text: 'All fields' }), h('pre', { 'class': 'tm__pre', text: JSON.stringify(d, null, 1) })]);
        li.appendChild(det);
      }
      return li;
    }
    testUi = { files: drawFiles, refresh: function () {
      drawFiles();
      list.innerHTML = '';
      (window.__craydlTestLog || []).slice().reverse().forEach(function (e) { list.appendChild(row(e)); });
      var last = (window.__craydlTestLog || []).slice(-1)[0];
      if (last && last.type === 'webhook') { badge.classList.remove('is-pulse'); void badge.offsetWidth; badge.classList.add('is-pulse'); }
    } };
    testUi.refresh();
  }

  function initForms() {
    document.querySelectorAll('.js-app').forEach(function (panel, i) {
      var app = createApplication(panel, i);
      if (app) apps.push(app);
    });
  }

  /* ---------- Booking confirmation: the ONE place the Meta Lead fires ----------
     (a) the GHL calendar's booking-complete postMessage, or (b) a page load of ?booked=true (GHL's redirect). */
  function bookedParams() {
    var v = CONFIG.variant;
    try { v = sessionStorage.getItem('craydl_variant') || v; } catch (e) { /* storage blocked */ }
    return { content_name: 'CRAYDL Consultation Booked', page_variant: v };
  }
  function initBookingSignals() {
    if (!apps.length) return;
    var params;
    try { params = new URLSearchParams(window.location.search); } catch (e) { params = null; }
    if (params && params.get('booked') === 'true') {
      if (window.self !== window.top) {
        try {
          if (window.top.location.origin === window.location.origin) {
            window.top.location.href = window.top.location.pathname + window.location.search;
            return;
          }
        } catch (e) { /* cross-origin parent: render here */ }
      }
      var app0 = apps.filter(function (a) { return a.hasSubmission(); })[0] || apps[0];
      app0.section.querySelectorAll('.reveal').forEach(function (el) { el.classList.add('is-in'); });
      app0.showBooked({ scroll: true });
      app0.sendBooked();
      if (app0.isBooked() || app0.panel.getAttribute('data-state') === 'booked') fireLeadOnce(bookedParams());
    }

    window.addEventListener('message', function (e) {
      if (e.origin !== CONFIG.calendarOrigin) return;
      var data = e.data;
      if (typeof data === 'string') { try { data = JSON.parse(data); } catch (err) { return; } }
      if (!data || typeof data !== 'object') return;
      var booked = Array.isArray(data) ? data[0] === 'msgsndr-booking-complete'
        : (data.message === 'AppointmentScheduled' || data.event === 'appointment_scheduled');
      if (booked) {
        var app = apps.filter(function (a) { return a.ownsWindow(e.source); })[0]
          || apps.filter(function (a) { return a.panel.getAttribute('data-state') === 'calendar'; })[0]
          || apps[0];
        app.showBooked();
        app.sendBooked();
        if (app.isBooked()) fireLeadOnce(bookedParams());
      }
    });
  }

  /* ---------- Deck sales letter (/deck): native HTML slides, scroll-snap swipe + buttons + keyboard ---------- */
  function initDeck() {
    var deck = document.querySelector('[data-deck]');
    if (!deck) return;
    var track = deck.querySelector('[data-deck-track]');
    var slides = Array.prototype.slice.call(track.querySelectorAll('.slide'));
    var prev = deck.querySelector('[data-deck-prev]');
    var next = deck.querySelector('[data-deck-next]');
    var nEl = deck.querySelector('[data-deck-n]');
    var dotsWrap = deck.querySelector('[data-deck-dots]');
    var current = -1;
    var dots = slides.map(function (s, i) {
      var d = document.createElement('button');
      d.type = 'button';
      d.className = 'deck__dot';
      d.tabIndex = -1;
      d.setAttribute('aria-label', 'Go to slide ' + (i + 1));
      d.addEventListener('click', function () { go(i); });
      dotsWrap.appendChild(d);
      return d;
    });
    function index() { return Math.max(0, Math.min(slides.length - 1, Math.round(track.scrollLeft / Math.max(1, track.clientWidth)))); }
    function sync() {
      var i = index();
      if (i === current) return;
      current = i;
      if (nEl) nEl.textContent = String(i + 1);
      slides.forEach(function (s, k) {
        s.classList.toggle('is-active', k === i);
        s.setAttribute('aria-hidden', k === i ? 'false' : 'true');
        s.querySelectorAll('a, button').forEach(function (el) { el.tabIndex = k === i ? 0 : -1; });
      });
      dots.forEach(function (d, k) { d.classList.toggle('is-on', k === i); });
      prev.disabled = i === 0;
      next.disabled = i === slides.length - 1;
      deck.classList.toggle('is-last', i === slides.length - 1);
    }
    function go(i) {
      i = Math.max(0, Math.min(slides.length - 1, i));
      track.scrollTo({ left: i * track.clientWidth, behavior: reduceMotion ? 'auto' : 'smooth' });
    }
    var raf = 0;
    track.addEventListener('scroll', function () {
      if (raf) return;
      raf = requestAnimationFrame(function () { raf = 0; sync(); });
    }, { passive: true });
    prev.addEventListener('click', function () { go(index() - 1); });
    next.addEventListener('click', function () { go(index() + 1); });
    deck.addEventListener('keydown', function (e) {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      var k = e.key, i = index();
      if (k === 'ArrowRight' || k === 'PageDown') { e.preventDefault(); go(i + 1); }
      else if (k === 'ArrowLeft' || k === 'PageUp') { e.preventDefault(); go(i - 1); }
      else if (k === 'Home') { e.preventDefault(); go(0); }
      else if (k === 'End') { e.preventDefault(); go(slides.length - 1); }
    });
    // keep the same slide in view when the viewport (and so the slide width) changes
    var resizeTimer = null;
    window.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      var keep = current < 0 ? 0 : current;
      resizeTimer = setTimeout(function () { track.scrollTo({ left: keep * track.clientWidth, behavior: 'auto' }); sync(); }, 120);
    });
    // fetch the later slides' images once the page has settled, so swiping never shows a blank slide
    var eager = function () { deck.querySelectorAll('img[loading="lazy"]').forEach(function (img) { img.loading = 'eager'; }); };
    if (document.readyState === 'complete') setTimeout(eager, 1200); else window.addEventListener('load', function () { setTimeout(eager, 1200); }, { once: true });
    sync();
  }

  /* ---------- Boot ---------- */
  function boot() {
    initHeroVsl();   // first, so the player starts loading as early as possible
    initReveal();
    initTestMode();
    initForms();
    initModal();
    initStickyBar();
    initFaq();
    initLazyPosters();
    initTestimonials();
    initLoop();
    initSolve();
    initBookingSignals();
    initDeck();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
