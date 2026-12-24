/* FPL Tracker — Lightweight 6-View Utility Controller (zero idle CPU/GPU).
 * 100% Vanilla ES6 DOM API (createElement / createElementNS / textContent / classList).
 * Dynamic styling exclusively through element.style.setProperty('--var', value).
 * Preserves the verified 3-step premierleague25 photo loader + inline SVG jersey fallback. */
(function () {
  'use strict';

  /* =====================================================================
   *  CONSTANTS
   * ===================================================================== */
  const DATA_URL = './data/fpl_live.json';
  const APP_NAME = 'FPL Touchline';
  const APP_TAGLINE = 'Squads, L5 & budget moves';
  const SQUAD_PROXY_ORIGIN = 'https://fpl-squad-sync-v9r2.pages.dev';
  const FPL_ENTRY_ID_RE = /^[1-9]\d{0,7}$/;
  const SQUAD_SYNC_COOLDOWN_MS = 2500;
  const SQUAD_SYNC_TIMEOUT_MS = 6000;
  const PHOTO_STEPS = Object.freeze([
    (code) => 'https://resources.premierleague.com/premierleague25/photos/players/250x250/' + code + '.png',
    (code) => 'https://resources.premierleague.com/premierleague25/photos/players/110x140/' + code + '.png',
    (code) => 'https://resources.premierleague.com/premierleague/photos/players/250x250/p' + code + '.png',
  ]);
  const WATCHLIST_KEY = 'fpl-cinema:watchlist:v1';
  const SQUAD_KEY = 'fpl_my_squad_v1';
  const LEAGUES_KEY = 'fpl_my_leagues_v1';
  const THEME_KEY = 'fpl_theme_v1';
  const LEAGUE_STRIP_RE = /[\x00-\x1f\x7f-\x9f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff<>]+/g;
  const BANK_INPUT_RE = /^\s*\d{1,3}(?:\.\d{1,2})?\s*$/;
  const MAX_SEARCH_LEN = 80;
  const MAX_RENDER_ROWS = 120;
  const MAX_PLAYERS_INGEST = 1500;
  const MAX_PRESS_ITEMS = 80;
  const MAX_PRESS_CLUBS = 30;
  const MAX_MATCHES = 30;
  const MAX_SIM_EVENTS = 25;
  const MAX_WATCHLIST = 100;
  const MAX_ACTIVE_BURSTS = 4;
  const MAX_OBSERVED_NODES = 160;
  const BEST_XI_FORMATIONS = Object.freeze([
    { name: '3-4-3', DEF: 3, MID: 4, FWD: 3 },
    { name: '3-5-2', DEF: 3, MID: 5, FWD: 2 },
    { name: '4-3-3', DEF: 4, MID: 3, FWD: 3 },
    { name: '4-4-2', DEF: 4, MID: 4, FWD: 2 },
    { name: '4-5-1', DEF: 4, MID: 5, FWD: 1 },
    { name: '5-3-2', DEF: 5, MID: 3, FWD: 2 },
    { name: '5-4-1', DEF: 5, MID: 4, FWD: 1 },
  ]);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const PHOTO_CODE_RE = /^\d+$/;
  const CLUB_CODE_RE = /^[A-Z]{2,4}$/;
  const ID_RE = /^\d{1,6}$/;
  const POS_SET = new Set(['GKP', 'DEF', 'MID', 'FWD']);
  const SCENE_NAMES = ['Overview', 'Captains', 'Market', 'Compare', 'Players', 'My Squad', 'Press Room'];
  const CLUB_RGB = Object.freeze({
    ARS: [239, 48, 56], AVL: [149, 191, 229], BOU: [218, 41, 28], BRE: [227, 30, 40], BHA: [40, 120, 220],
    CHE: [44, 104, 224], COV: [108, 171, 221], CRY: [62, 112, 215], EVE: [52, 98, 216], FUL: [232, 232, 232],
    HUL: [245, 161, 45], IPS: [72, 122, 210], LEE: [255, 205, 0], LIV: [222, 32, 58], MCI: [108, 171, 221],
    MUN: [218, 41, 28], NEW: [205, 205, 205], NFO: [230, 34, 44], TOT: [210, 216, 236], SUN: [235, 30, 50],
  });
  const DEFAULT_RGB = [46, 160, 67];
  const CLUB_GLOW_RGB = Object.freeze({
    ARS: [220, 38, 38], AVL: [149, 27, 67], BOU: [196, 28, 34], BRE: [210, 35, 42], BHA: [29, 108, 209],
    CHE: [37, 99, 235], COV: [86, 165, 218], CRY: [37, 99, 200], EVE: [29, 78, 216], FUL: [100, 116, 139],
    HUL: [217, 134, 24], IPS: [37, 99, 210], LEE: [202, 162, 18], LIV: [200, 16, 46], MCI: [108, 171, 221],
    MUN: [199, 28, 34], NEW: [100, 116, 139], NFO: [214, 34, 44], TOT: [71, 85, 105], SUN: [215, 32, 46],
    WOL: [217, 134, 24], WHU: [122, 38, 58], BUR: [108, 29, 69], LEI: [29, 78, 216], SOU: [200, 16, 46],
  });
  const CLUB_GLOW_DEFAULT = [100, 116, 139];
  const clubGlowRgb = (s) => CLUB_GLOW_RGB[safeClub(s)] || CLUB_GLOW_DEFAULT;
  const CAP_VIEW_LABELS = Object.freeze({
    xp: 'Projected xP',
    diff: 'Differentials (<15%)',
    matchups: 'Fixture Targets',
    longterm: '5-GW Outlook',
  });
  const VULN_LABEL = Object.freeze({ vs_fwd: 'vs Strikers', vs_mid: 'vs Mids', vs_def: 'vs Defenders' });
  const RADAR_AXES = Object.freeze([
    { key: 'attacking_threat', label: 'Threat' },
    { key: 'creativity_index', label: 'Creativity' },
    { key: 'value_form_index', label: 'Value/Form' },
    { key: 'fixture_solidity_index', label: 'Solidity' },
    { key: 'bps', label: 'BPS' },
    { key: 'ppg', label: 'PPG' },
  ]);
  const DUEL_METRICS = Object.freeze([
    { label: 'Price', get: (p) => p.price, fmt: (v) => '£' + v.toFixed(1) + 'm', lower: true },
    { label: 'Form', get: (p) => p.form, fmt: (v) => v.toFixed(1) },
    { label: 'L5 Avg Min', get: (p) => p.l5_avg_min, fmt: (v) => Math.round(v) + 'm' },
    { label: 'xGI / 90', get: (p) => num(p.stats.xgi_p90), fmt: (v) => v.toFixed(2) },
    { label: 'Total Pts', get: (p) => p.total_points, fmt: (v) => String(Math.round(v)) },
    { label: 'Next-5 FDR Ease', get: (p) => Math.max(0, 5 - p.fdr_avg), fmt: (v, p) => 'FDR ' + p.fdr_avg.toFixed(1) },
  ]);
  const CSV_HEAD = ['ID', 'Name', 'Club', 'Pos', 'Price', 'Total Pts', 'Form', 'TSB %', 'L5 Minutes', 'L5 Avg Min',
    'Nailed Status', 'Net Transfers (GW)', 'xGI', 'xGI/90', 'Next 5', 'FDR Avg', 'PEN', 'Corners', 'FK'];

  const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  const fineMQ = window.matchMedia('(hover: hover) and (pointer: fine)');
  const darkMQ = window.matchMedia('(prefers-color-scheme: dark)');
  const reduced = () => reducedMQ.matches;
  const canHover = () => fineMQ.matches;

  function applyTheme(theme, persist) {
    const next = theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    const tb = $('theme-toggle');
    if (tb) {
      const isDark = next === 'dark';
      tb.textContent = isDark ? 'Light' : 'Dark';
      tb.setAttribute('aria-pressed', isDark ? 'true' : 'false');
      tb.setAttribute('aria-label', isDark ? 'Switch to light mode' : 'Switch to dark mode');
    }
    if (persist) {
      try { window.localStorage.setItem(THEME_KEY, next); } catch (_) { /* storage blocked */ }
    }
  }

  function initTheme() {
    let saved = null;
    try { saved = window.localStorage.getItem(THEME_KEY); } catch (_) { saved = null; }
    if (saved === 'dark' || saved === 'light') {
      applyTheme(saved, false);
    } else {
      applyTheme(darkMQ.matches ? 'dark' : 'light', false);
    }
  }

  /* =====================================================================
   *  HELPERS
   * ===================================================================== */
  const $ = (id) => document.getElementById(id);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  function num(v, d) { const n = Number(v); return Number.isFinite(n) ? n : (d === undefined ? 0 : d); }
  const arr = (v) => (Array.isArray(v) ? v.filter(Boolean) : []);
  function safeText(raw, maxLen) {
    const s = String(raw === null || raw === undefined ? '' : raw).replace(LEAGUE_STRIP_RE, ' ').trim();
    return maxLen && s.length > maxLen ? s.slice(0, maxLen) : s;
  }
  function safeInputQuery(raw) {
    return safeText(raw, MAX_SEARCH_LEN).toLowerCase();
  }
  function parseBankTenths(raw, fallback) {
    const fb = Number.isInteger(fallback) ? clamp(fallback, 0, 500) : 0;
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw) || raw < 0) return fb;
      return clamp(Math.round(raw * 10), 0, 500);
    }
    const s = String(raw === null || raw === undefined ? '' : raw);
    if (!BANK_INPUT_RE.test(s)) return fb;
    const n = Number(s);
    return Number.isFinite(n) ? clamp(Math.round(n * 10), 0, 500) : fb;
  }
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = String(text);
    return n;
  }
  function btn(cls, text, attrs) {
    const b = el('button', cls, text);
    b.type = 'button';
    if (attrs) Object.keys(attrs).forEach((k) => b.setAttribute(k, String(attrs[k])));
    return b;
  }
  function svgEl(tag, attrs) {
    const n = document.createElementNS(SVG_NS, tag);
    if (attrs) Object.keys(attrs).forEach((k) => n.setAttribute(k, String(attrs[k])));
    return n;
  }
  const setVar = (node, k, v) => { if (node) node.style.setProperty(k, String(v)); };
  const safeClub = (code) => { const up = String(code || '').toUpperCase(); return CLUB_CODE_RE.test(up) ? up : 'DEFAULT'; };
  const safePos = (p) => (POS_SET.has(p) ? p : 'MID');
  const clubRgb = (s) => CLUB_RGB[safeClub(s)] || DEFAULT_RGB;
  const rgbStr = (rgb) => rgb.join(' ');
  function setClubClass(node, clubShort) {
    if (!node) return;
    Array.from(node.classList).forEach((c) => { if (c.startsWith('club-')) node.classList.remove(c); });
    node.classList.add('club-' + safeClub(clubShort));
  }
  const fmtPrice = (v) => '£' + num(v).toFixed(1) + 'm';
  function fmtDelta(d) {
    const n = num(d);
    if (Math.abs(n) < 0.05) return '£0.0m';
    return (n > 0 ? '+' : '-') + '£' + Math.abs(n).toFixed(1) + 'm';
  }
  const fmtSigned = (n) => (n > 0 ? '+' : '') + Math.round(n).toLocaleString('en-US');
  const fdrClass = (f) => 'fdr-' + clamp(Math.round(num(f, 3)), 1, 5);
  const fixLabel = (f) => ((f && f.opp) ? f.opp : 'TBD') + ' (' + (f && f.home ? 'H' : 'A') + ')';
  function firstName(p) {
    const parts = String(p.full_name || p.name || '').split(/\s+/).filter(Boolean);
    if (parts.length < 2) return '';
    const last = String(p.web_name || '');
    return parts[0] === last ? '' : parts[0];
  }
  function initialsOf(name) {
    const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  function retrigger(node, cls) {
    if (!node || reduced()) return;
    node.classList.remove(cls);
    void node.offsetWidth;
    node.classList.add(cls);
  }

  /* =====================================================================
   *  MOTION ENGINE (0% idle CPU/GPU, prefers-reduced-motion safe)
   * ===================================================================== */
  const odoFrames = new WeakMap();

  function formatOdoVal(val, opts) {
    const o = opts || {};
    if (typeof o.formatter === 'function') return o.formatter(val);
    const dec = o.decimals !== undefined ? o.decimals : 0;
    const absStr = dec > 0 ? val.toFixed(dec) : String(Math.round(val));
    const sign = o.signed && val > 0 ? '+' : '';
    return (o.prefix || '') + sign + absStr + (o.suffix || '');
  }

  function animateNumber(node, from, to, opts) {
    if (!node) return;
    const o = opts || {};
    const prevRaf = odoFrames.get(node);
    if (prevRaf) {
      window.cancelAnimationFrame(prevRaf);
      odoFrames.delete(node);
    }
    const target = Number(to);
    if (!Number.isFinite(target)) return;
    const start = Number.isFinite(Number(from)) ? Number(from) : target;
    node.dataset.odoVal = String(target);

    if (reduced() || Math.abs(target - start) < 1e-6 || typeof window.requestAnimationFrame !== 'function') {
      node.textContent = formatOdoVal(target, o);
      return;
    }

    const duration = clamp(num(o.duration, 420), 120, 1000);
    const maxFrames = Math.ceil(duration / 8) + 20;
    let frames = 0;
    const t0 = performance.now();
    const tick = (now) => {
      frames += 1;
      const t = Math.min(1, Math.max(0, (now - t0) / duration));
      const eased = 1 - Math.pow(1 - t, 3);
      const val = start + (target - start) * eased;
      node.textContent = formatOdoVal(val, o);
      if (t < 1 && frames < maxFrames) {
        odoFrames.set(node, window.requestAnimationFrame(tick));
      } else {
        node.textContent = formatOdoVal(target, o);
        odoFrames.delete(node);
      }
    };
    odoFrames.set(node, window.requestAnimationFrame(tick));
  }

  let navIndicator = null;
  let navResizeRaf = 0;

  function updateNavIndicator(immediate) {
    const nav = $('topnav');
    if (!nav || !navIndicator) return;
    const active = nav.querySelector('.nav-btn.is-active');
    if (!active || active.offsetWidth === 0) return;
    const snap = !!immediate || reduced();
    navIndicator.classList.toggle('is-instant', snap);
    setVar(navIndicator, '--nav-x', active.offsetLeft + 'px');
    setVar(navIndicator, '--nav-w', String(active.offsetWidth));
    if (snap) {
      void navIndicator.offsetWidth;
      navIndicator.classList.remove('is-instant');
    }
  }

  function initNavIndicator() {
    const nav = $('topnav');
    if (!nav || navIndicator) return;
    navIndicator = el('span', 'nav-indicator');
    navIndicator.setAttribute('aria-hidden', 'true');
    nav.classList.add('has-indicator');
    nav.appendChild(navIndicator);
    window.addEventListener('resize', () => {
      if (navResizeRaf) return;
      navResizeRaf = window.requestAnimationFrame(() => {
        navResizeRaf = 0;
        updateNavIndicator(true);
      });
    }, { passive: true });
    updateNavIndicator(true);
  }

  function capturePitchRects() {
    if (reduced()) return null;
    const map = new Map();
    const roots = [$('sq-pitch'), $('sq-bench')];
    for (let r = 0; r < roots.length; r++) {
      const root = roots[r];
      if (!root) continue;
      const inPitch = r === 0;
      root.querySelectorAll('[data-player-id]').forEach((node) => {
        const pid = node.getAttribute('data-player-id');
        if (!pid) return;
        const rect = node.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;
        map.set(pid, { left: rect.left, top: rect.top, inPitch });
      });
    }
    return map;
  }

  function playPitchFlip(prevRects, opts) {
    if (reduced() || typeof Element.prototype.animate !== 'function') return;
    const freshLoad = !!(opts && opts.freshLoad);
    const hasPrev = !!(prevRects && prevRects.size > 0);
    const spring = 'cubic-bezier(0.22, 1.22, 0.36, 1)';
    const roots = [$('sq-pitch'), $('sq-bench')];
    let idx = 0;
    let animated = 0;

    for (let r = 0; r < roots.length; r++) {
      const root = roots[r];
      if (!root) continue;
      const nowInPitch = r === 0;
      const nodes = root.querySelectorAll('[data-player-id]');
      for (let n = 0; n < nodes.length && animated < 20; n++) {
        const node = nodes[n];
        const pid = node.getAttribute('data-player-id');
        if (!pid) continue;
        if (!hasPrev || freshLoad) {
          const delay = Math.min(idx * 22, 260);
          idx += 1;
          animated += 1;
          node.animate(
            [
              { opacity: 0, transform: 'scale(0.84)' },
              { opacity: 1, transform: 'scale(1.03)', offset: 0.72 },
              { opacity: 1, transform: 'scale(1)' },
            ],
            { duration: 380, delay, easing: spring, fill: 'backwards' }
          );
          continue;
        }
        const old = prevRects.get(pid);
        if (!old) {
          animated += 1;
          node.animate(
            [
              { opacity: 0, transform: 'scale(0.84)' },
              { opacity: 1, transform: 'scale(1.03)', offset: 0.72 },
              { opacity: 1, transform: 'scale(1)' },
            ],
            { duration: 420, easing: spring }
          );
          continue;
        }
        const cur = node.getBoundingClientRect();
        const dx = old.left - cur.left;
        const dy = old.top - cur.top;
        if (Math.abs(dx) <= 1.5 && Math.abs(dy) <= 1.5) continue;
        const promoted = !old.inPitch && nowInPitch;
        const frames = promoted
          ? [
              { transform: 'translate3d(' + dx + 'px, ' + dy + 'px, 0) scale(0.84)' },
              { transform: 'translate3d(0, 0, 0) scale(1.03)', offset: 0.76 },
              { transform: 'translate3d(0, 0, 0) scale(1)' },
            ]
          : [
              { transform: 'translate3d(' + dx + 'px, ' + dy + 'px, 0)' },
              { transform: 'translate3d(0, 0, 0)' },
            ];
        animated += 1;
        node.animate(frames, { duration: 480, easing: spring });
      }
    }
  }

  let activeBursts = 0;

  function spawnMicroBurst(anchorEl) {
    if (reduced() || activeBursts >= MAX_ACTIVE_BURSTS || !anchorEl || typeof anchorEl.animate !== 'function') return;
    const rect = anchorEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    activeBursts += 1;
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const box = el('div', 'fx-burst');
    box.setAttribute('aria-hidden', 'true');
    setVar(box, '--bx', cx.toFixed(1) + 'px');
    setVar(box, '--by', cy.toFixed(1) + 'px');
    document.body.appendChild(box);

    const palette = ['is-gold', 'is-green', 'is-ink'];
    const count = 14;
    const anims = [];
    for (let i = 0; i < count; i++) {
      const dot = el('span', 'fx-dot ' + palette[i % palette.length]);
      box.appendChild(dot);
      const angle = (Math.PI * 2 * i) / count + ((i % 2 === 0 ? 1 : -1) * 0.14);
      const dist = 26 + ((i * 19) % 34);
      const vx = Math.cos(angle) * dist;
      const vy = Math.sin(angle) * dist - 14;
      const grav = 28 + ((i * 7) % 16);
      const rot = (i % 2 === 0 ? 1 : -1) * (120 + i * 14);
      anims.push(
        dot.animate(
          [
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(0.9) rotate(0deg)' },
            { opacity: 1, transform: 'translate3d(' + (vx * 0.72).toFixed(1) + 'px, ' + (vy * 0.78).toFixed(1) + 'px, 0) scale(1.05) rotate(' + (rot * 0.6).toFixed(0) + 'deg)', offset: 0.45 },
            { opacity: 0, transform: 'translate3d(' + vx.toFixed(1) + 'px, ' + (vy + grav).toFixed(1) + 'px, 0) scale(0.35) rotate(' + rot + 'deg)' },
          ],
          { duration: 620, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' }
        )
      );
    }

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      activeBursts = Math.max(0, activeBursts - 1);
      box.remove();
    };
    window.setTimeout(cleanup, 750);
    Promise.all(anims.map((a) => a.finished.catch(() => null))).then(cleanup);
  }

  let revealIO = null;
  function getRevealIO() {
    if (revealIO || typeof window.IntersectionObserver !== 'function') return revealIO;
    revealIO = new window.IntersectionObserver((entries) => {
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!entry.isIntersecting) continue;
        const t = entry.target;
        if (t.classList.contains('js-reveal')) {
          t.classList.add('is-revealed');
          const odoNode = t.querySelector('[data-odo-to]');
          if (odoNode) {
            const fromV = num(odoNode.getAttribute('data-odo-from'), 0);
            const toV = num(odoNode.getAttribute('data-odo-to'), 0);
            odoNode.removeAttribute('data-odo-to');
            animateNumber(odoNode, fromV, toV, { duration: 460, decimals: 0, suffix: '%' });
          }
        }
        if (t.classList.contains('bar-live')) {
          t.classList.add('is-bar-in');
        }
        revealIO.unobserve(t);
      }
    }, { threshold: 0.08 });
    return revealIO;
  }

  function observeReveals(root, selector) {
    if (!root) return;
    const items = root.querySelectorAll(selector);
    if (!items.length) return;
    const io = reduced() ? null : getRevealIO();
    items.forEach((node, idx) => {
      node.classList.add('js-reveal');
      if (!io || idx >= MAX_OBSERVED_NODES) {
        node.classList.add('is-revealed');
        return;
      }
      setVar(node, '--stagger', Math.min(idx * 30, 240) + 'ms');
      node.classList.remove('is-revealed');
      io.observe(node);
    });
  }

  const barTrackMap = new WeakMap();
  let barIO = null;

  function animateBarFill(bar) {
    if (!bar || reduced() || typeof bar.animate !== 'function') return;
    if (bar.classList.contains('eq-fill')) {
      bar.animate(
        [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }],
        { duration: 520, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
      return;
    }
    if (bar.classList.contains('pr-meter-fill') || bar.classList.contains('bxi-meter-fill')) {
      const pct = bar.style.getPropertyValue('--pct') || '1';
      bar.animate(
        [{ transform: 'scaleX(0)' }, { transform: 'scaleX(' + pct + ')' }],
        { duration: 520, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
      );
      return;
    }
    bar.animate(
      [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
      { duration: 520, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
    );
  }

  function getBarIO() {
    if (barIO || typeof window.IntersectionObserver !== 'function') return barIO;
    barIO = new window.IntersectionObserver((entries) => {
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!entry.isIntersecting) continue;
        const bar = barTrackMap.get(entry.target);
        if (bar) animateBarFill(bar);
        barIO.unobserve(entry.target);
      }
    }, { threshold: 0.01 });
    return barIO;
  }

  function observeBars(root) {
    if (!root || reduced()) return;
    const bars = root.querySelectorAll('.lens-fill, .eq-fill, .pr-meter-fill, .cr-fill, .bxi-meter-fill');
    if (!bars.length) return;
    const io = getBarIO();
    const vh = window.innerHeight || document.documentElement.clientHeight || 0;
    const limit = Math.min(bars.length, MAX_OBSERVED_NODES);
    for (let i = 0; i < limit; i++) {
      const bar = bars[i];
      const track = bar.parentElement || bar;
      const rect = track.getBoundingClientRect();
      if (rect.height > 0 && rect.top < vh && rect.bottom > 0) {
        animateBarFill(bar);
        continue;
      }
      if (!io) continue;
      barTrackMap.set(track, bar);
      io.observe(track);
    }
  }
  function nailedInfo(status) {
    if (status === 'nailed') return { cls: 'is-nailed', text: 'NAILED' };
    if (status === 'benched') return { cls: 'is-benched', text: 'BENCHED' };
    return { cls: 'is-rotation', text: 'ROTATION RISK' };
  }
  function applyStamp(node, status, avg) {
    if (!node) return;
    node.classList.remove('is-nailed', 'is-rotation', 'is-benched');
    const i = nailedInfo(status);
    node.classList.add(i.cls);
    node.textContent = i.text + (avg !== undefined && avg !== null ? ' · ' + Math.round(num(avg)) + 'm' : '');
  }
  function nailedDot(status) {
    const i = nailedInfo(status);
    const d = el('span', 'n-dot ' + i.cls);
    d.title = 'L5 ' + i.text;
    d.setAttribute('aria-label', 'L5 ' + i.text);
    return d;
  }
  function minutesRiskReason(p) {
    if (!p) return '';
    const reasons = [];
    const avg = num(p.l5_avg_min, 90);
    if (avg < 65) reasons.push('L5 avg ' + Math.round(avg) + 'm');
    const cop = p.chance_of_playing !== null && p.chance_of_playing !== undefined ? Number(p.chance_of_playing) : null;
    if (cop !== null && Number.isFinite(cop) && cop < 100) reasons.push(cop + '% chance of playing');
    else if (p.status && p.status !== 'a') reasons.push('Availability flagged');
    return reasons.length ? 'Minutes / availability risk: ' + reasons.join(' · ') : '';
  }
  function createRiskDot(p) {
    const reason = minutesRiskReason(p);
    if (!reason) return null;
    const dot = el('span', 'risk-dot');
    dot.title = reason;
    dot.setAttribute('aria-label', reason);
    return dot;
  }
  function nameWithRisk(tag, cls, text, player) {
    const node = el(tag, cls);
    node.appendChild(document.createTextNode(String(text || '—')));
    const dot = createRiskDot(player);
    if (dot) node.appendChild(dot);
    return node;
  }

  /* CSV formula-injection guard */
  function sanitizeCsvCell(val) {
    let s = String(val === null || val === undefined ? '' : val);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[",\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }
  function downloadCsv(filename, rows) {
    const csv = rows.map((r) => r.map(sanitizeCsvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function csvRow(p) {
    return [
      p.id, p.name, p.club_short, p.pos, p.price.toFixed(1), p.total_points, p.form.toFixed(1), p.tsb.toFixed(1),
      p.l5_minutes.join(' / '), p.l5_avg_min.toFixed(1), p.nailed_status, p.net_transfers_event,
      p.xgi.toFixed(2), num(p.stats.xgi_p90).toFixed(2),
      p.next_5.map((f) => fixLabel(f) + ' FDR ' + num(f.fdr, 3)).join(' | '), p.fdr_avg.toFixed(1),
      p.pen_order === null || p.pen_order === undefined ? '' : p.pen_order,
      p.corner_order === null || p.corner_order === undefined ? '' : p.corner_order,
      p.fk_order === null || p.fk_order === undefined ? '' : p.fk_order,
    ];
  }

  /* =====================================================================
   *  VERIFIED 3-STEP PHOTO LOADER
   *  premierleague25 250x250 -> premierleague25 110x140 -> legacy p-prefixed -> SVG jersey
   * ===================================================================== */
  function buildJerseySvg(initials) {
    const svg = svgEl('svg', { class: 'jersey-svg', viewBox: '0 0 100 100', 'aria-hidden': 'true' });
    const body = svgEl('path', {
      class: 'jersey-body',
      d: 'M34 14 L20 22 L8 38 L22 48 L30 39 L30 88 L70 88 L70 39 L78 48 L92 38 L80 22 L66 14 Q50 26 34 14 Z',
    });
    const collar = svgEl('path', { class: 'jersey-collar', d: 'M34 14 Q50 26 66 14 Q50 19 34 14 Z' });
    const txt = svgEl('text', { class: 'jersey-txt', x: '50', y: '58', 'text-anchor': 'middle', 'dominant-baseline': 'central' });
    txt.textContent = initials;
    svg.append(body, collar, txt);
    return svg;
  }

  function renderPhoto(box, player) {
    if (!box) return;
    const p = player || {};
    const code = p.photo_code !== null && p.photo_code !== undefined ? String(p.photo_code).trim() : '';
    const club = safeClub(p.club_short);
    const key = (p.id || '') + '|' + code + '|' + club;
    if (box.dataset.photoKey === key) return;
    box.dataset.photoKey = key;

    setVar(box, '--jersey-rgb', rgbStr(clubRgb(p.club_short)));
    box.classList.remove('is-loaded', 'is-fallback');
    box.textContent = '';

    const mono = el('span', 'photo-mono');
    mono.setAttribute('aria-hidden', 'true');
    mono.appendChild(buildJerseySvg(initialsOf(p.web_name || p.name)));
    box.appendChild(mono);

    if (!PHOTO_CODE_RE.test(code)) {
      box.classList.add('is-fallback');
      return;
    }

    const img = document.createElement('img');
    img.className = 'photo-img';
    img.alt = String(p.name || p.web_name || 'Premier League player');
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.dataset.photoStep = '0';

    const onLoad = () => {
      if (box.dataset.photoKey !== key) return;
      box.classList.add('is-loaded');
      box.classList.remove('is-fallback');
    };
    const onError = () => {
      if (box.dataset.photoKey !== key) return;
      const nextStep = Number(img.dataset.photoStep || '0') + 1;
      if (nextStep < PHOTO_STEPS.length) {
        img.dataset.photoStep = String(nextStep);
        img.src = PHOTO_STEPS[nextStep](code);
        return;
      }
      img.dataset.photoStep = String(PHOTO_STEPS.length);
      box.classList.add('is-fallback');
      box.classList.remove('is-loaded');
    };
    img.addEventListener('load', onLoad);
    img.addEventListener('error', onError);
    img.src = PHOTO_STEPS[0](code);
    box.appendChild(img);
    if (img.complete && img.naturalWidth > 0) onLoad();
  }

  function photoBox(cls, player) {
    const b = el('span', 'photo-box ' + cls);
    renderPhoto(b, player);
    return b;
  }

  function createTokenPortrait(player) {
    const p = player || {};
    const code = p.photo_code !== null && p.photo_code !== undefined ? String(p.photo_code).trim() : '';
    const avatar = el('span', 'tok-avatar');
    setVar(avatar, '--jersey-rgb', rgbStr(clubRgb(p.club_short)));
    const init = el('span', 'tok-initials', initialsOf(p.web_name || p.name));
    init.setAttribute('aria-hidden', 'true');
    avatar.appendChild(init);

    if (!PHOTO_CODE_RE.test(code)) {
      avatar.classList.add('is-fallback');
      return avatar;
    }

    const img = document.createElement('img');
    img.className = 'tok-img';
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.dataset.photoStep = '0';

    const onLoad = () => {
      avatar.classList.add('is-loaded');
      avatar.classList.remove('is-fallback');
    };
    const onError = () => {
      const nextStep = Number(img.dataset.photoStep || '0') + 1;
      if (nextStep < PHOTO_STEPS.length) {
        img.dataset.photoStep = String(nextStep);
        img.src = PHOTO_STEPS[nextStep](code);
        return;
      }
      img.hidden = true;
      avatar.classList.add('is-fallback');
      avatar.classList.remove('is-loaded');
    };
    img.addEventListener('load', onLoad);
    img.addEventListener('error', onError);
    img.src = PHOTO_STEPS[0](code);
    avatar.appendChild(img);
    if (img.complete && img.naturalWidth > 0) onLoad();
    return avatar;
  }

  /* =====================================================================
   *  STATE
   * ===================================================================== */
  const state = {
    meta: {},
    players: [],
    byId: new Map(),
    xpById: new Map(),
    filtered: [],
    vuln: {},
    radar: { risers: [], fallers: [] },
    cap: {
      gw: 0, top: [], diff: [],
      target_matchups: { vs_fwd: [], vs_mid: [], vs_set_piece: [] },
      long_term: { gws: [], top_5gw_holders: [], gw_best_matrix: [], best_rotation_pairs: [] },
    },

    pos: 'ALL',
    club: 'ALL',
    qf: { nailed: false, rotation: false, rising: false, diff: false },

    activeId: null,
    scene: 0,
    replMode: 'similar',
    lensIdx: 0,

    capView: 'xp',
    capSel: 0,
    matchupPos: 'vs_fwd',

    ghostId: null,
    marketTab: 'risers',
    marketView: 'radar',
    tickerSort: 'fdr',
    ticker: { gws: [], clubs: [], dgw_bgw_alerts: [] },

    duelA: null,
    duelB: null,
    duelSource: '',

    labMode: 'table',
    uniIso: true,
    dbPos: 'ALL',
    dbClub: 'ALL',
    dbSort: 'pts',
    dbClubsBuilt: false,

    liveGw: { gw: 0, average_score: 0, highest_score: 0, finished: false, matches: [] },
    prefillSquad: null,
    squad: null,
    includeProvBonus: true,
    editingSquad: false,
    builderPicks: [],
    builderPos: 'ALL',
    selectedTileId: null,
    swapSourceId: null,
    replaceTargetId: null,
    simEvents: [],
    leagues: [],
    bankTenths: 0,
    btFt: 1,
    btFilter: 'all',
    lastBestXiXp: null,
    fplSyncBusy: false,
    fplSyncLastAt: 0,

    pressRoom: {
      model_label: '',
      model_summary: '',
      verified_samples: 0,
      clubs: [],
      items: [],
    },
    pressFilter: 'all',

    watchlist: [],
    sheetOpen: false,
    sheetTab: 'search',
    sheetBuilt: false,
    pickSide: null,
    results: [],
    resIdx: 0,

    rendered: { cap: false, market: false },
    spotDirty: false,
    toastTimer: 0,
    undo: null,
  };

  let uni = null;
  let duelRadar = null;
  let labRadar = null;
  let labP90 = null;
  let lastFocus = null;
  let ready = false;

  const activePlayer = () => state.byId.get(state.activeId) || null;

  /* =====================================================================
   *  DATA INGEST
   * ===================================================================== */
  function normalizePlayer(p) {
    p.id = Number(p.id);
    ['price', 'total_points', 'form', 'ep_next', 'tsb', 'ppg', 'xgi', 'l5_avg_min', 'l2_avg_min', 'net_transfers_event', 'cost_change_event', 'value_season', 'l5_starts']
      .forEach((k) => { p[k] = num(p[k]); });
    p.fdr_avg = num(p.fdr_avg, 3);
    p.l5_minutes = Array.isArray(p.l5_minutes) ? p.l5_minutes.map((m) => num(m)) : [];
    p.next_5 = arr(p.next_5);
    p.replacements = arr(p.replacements);
    p.cheaper_replacements = arr(p.cheaper_replacements);
    p.stats = p.stats && typeof p.stats === 'object' ? p.stats : {};
    p.percentiles = p.percentiles && typeof p.percentiles === 'object' ? p.percentiles : {};
    p.pillars = p.pillars && typeof p.pillars === 'object' ? p.pillars : {};
    p.web_name = String(p.web_name || p.name || 'Unknown');
    p.name = String(p.name || p.web_name);
    p.club = String(p.club || p.club_short || '');
    p.club_short = String(p.club_short || '');
    p.role_tag = String(p.role_tag || '');
    p.news = String(p.news || '');
    p.pos = safePos(p.pos);
    p.nailed_status = ['nailed', 'rotation', 'benched'].includes(p.nailed_status) ? p.nailed_status : 'rotation';
    p.price_velocity_pct = num(p.price_velocity_pct);
    p.price_alert_level = String(p.price_alert_level || 'stable');
    const ls = p.live_gw_stats && typeof p.live_gw_stats === 'object' ? p.live_gw_stats : {};
    p.live_gw_stats = {
      pts: num(ls.pts),
      prov_bonus: num(ls.prov_bonus),
      bonus_finalized: !!ls.bonus_finalized,
      bps: num(ls.bps),
      min: num(ls.min),
      g: num(ls.g),
      a: num(ls.a),
      cs: num(ls.cs),
      played_or_started: !!ls.played_or_started,
      match_finished: !!ls.match_finished,
    };
    return p;
  }

  function ingest(data) {
    const d = data && typeof data === 'object' ? data : {};
    state.meta = d.meta && typeof d.meta === 'object' ? d.meta : {};
    state.players = arr(d.players)
      .slice(0, MAX_PLAYERS_INGEST)
      .filter((p) => Number.isFinite(Number(p.id)))
      .map(normalizePlayer)
      .sort((a, b) => b.total_points - a.total_points);
    state.byId = new Map(state.players.map((p) => [p.id, p]));
    state.vuln = d.team_vulnerabilities && typeof d.team_vulnerabilities === 'object' ? d.team_vulnerabilities : {};
    const pr = d.price_radar || {};
    state.radar = { risers: arr(pr.risers).slice(0, 50), fallers: arr(pr.fallers).slice(0, 50) };
    const c = d.captaincy || {};
    const tm = c.target_matchups && typeof c.target_matchups === 'object' ? c.target_matchups : {};
    const lt = c.long_term && typeof c.long_term === 'object' ? c.long_term : {};
    state.cap = {
      gw: num(c.gw, num(state.meta.next_gw)),
      top: arr(c.top_picks).slice(0, 50),
      diff: arr(c.differential_picks).slice(0, 50),
      target_matchups: {
        vs_fwd: arr(tm.vs_fwd),
        vs_mid: arr(tm.vs_mid),
        vs_set_piece: arr(tm.vs_set_piece),
      },
      long_term: {
        gws: arr(lt.gws),
        top_5gw_holders: arr(lt.top_5gw_holders),
        gw_best_matrix: arr(lt.gw_best_matrix),
        best_rotation_pairs: arr(lt.best_rotation_pairs),
      },
    };
    const ft = d.fixture_ticker && typeof d.fixture_ticker === 'object' ? d.fixture_ticker : {};
    state.ticker = {
      gws: arr(ft.gws),
      clubs: arr(ft.clubs),
      dgw_bgw_alerts: arr(ft.dgw_bgw_alerts),
    };
    const lg = d.live_gw && typeof d.live_gw === 'object' ? d.live_gw : {};
    state.liveGw = {
      gw: num(lg.gw, num(state.meta.current_gw)),
      average_score: num(lg.average_score),
      highest_score: num(lg.highest_score),
      finished: !!lg.finished,
      most_captained_id: lg.most_captained_id ? Number(lg.most_captained_id) : null,
      most_transferred_in_id: lg.most_transferred_in_id ? Number(lg.most_transferred_in_id) : null,
      matches: arr(lg.matches).slice(0, MAX_MATCHES),
    };
    state.prefillSquad = d.prefill_squad && typeof d.prefill_squad === 'object' ? d.prefill_squad : null;
    const prRoom = d.press_room && typeof d.press_room === 'object' ? d.press_room : {};
    const validTiers = new Set(['High', 'Mixed', 'Low']);
    const validClaims = new Set(['ruled_out', 'late_fitness_test', 'minor_knock', 'fit_returning']);
    const rawClubs = Array.isArray(prRoom.clubs) ? prRoom.clubs : (Array.isArray(prRoom.managers) ? prRoom.managers : []);
    const resolveClubName = (teamShort, explicitName) => {
      if (explicitName && String(explicitName).trim()) return String(explicitName).trim();
      const v = state.vuln && state.vuln[teamShort];
      if (v && v.club) return String(v.club);
      return teamShort || 'Club';
    };
    state.pressRoom = {
      model_label: safeText(prRoom.model_label || 'Bayesian-Calibrated NLP · Brier Score', 80),
      model_summary: safeText(prRoom.model_summary || '', 240),
      verified_samples: Math.max(0, Math.round(num(prRoom.verified_samples, 0))),
      clubs: arr(rawClubs).slice(0, MAX_PRESS_CLUBS).map((c) => {
        const tshort = String(c.team_short || '').toUpperCase().slice(0, 4);
        const relRaw = c.reliability_pct !== undefined ? c.reliability_pct : c.honesty_pct;
        return {
          team_short: tshort,
          club_name: safeText(resolveClubName(tshort, c.club_name), 60),
          reliability_pct: clamp(Math.round(num(relRaw, 60)), 15, 98),
          reliability_tier: validTiers.has(c.reliability_tier) ? c.reliability_tier : 'Mixed',
          verified_samples: Math.max(0, Math.round(num(c.verified_samples, 0))),
        };
      }),
      items: arr(prRoom.items).slice(0, MAX_PRESS_ITEMS).map((it) => {
        const tshort = String(it.team_short || '').toUpperCase().slice(0, 4);
        const relRaw = it.reliability_pct !== undefined ? it.reliability_pct : it.honesty_pct;
        const ocRaw = it.official_chance;
        const officialChance = ocRaw === null || ocRaw === undefined || ocRaw === ''
          ? null
          : clamp(Math.round(num(ocRaw, 0)), 0, 100);
        return {
          player_id: Number(it.player_id),
          player_name: safeText(it.player_name || 'Player', 60),
          team_short: tshort,
          club_name: safeText(resolveClubName(tshort, it.club_name), 60),
          news_text: safeText(it.news_text || '', 200),
          news_date: safeText(it.news_date || '', 40),
          claim_class: validClaims.has(it.claim_class) ? it.claim_class : 'late_fitness_test',
          official_chance: officialChance,
          ml_play_prob: clamp(Math.round(num(it.ml_play_prob, 50)), 1, 98),
          reliability_pct: clamp(Math.round(num(relRaw, 60)), 15, 98),
          reliability_tier: validTiers.has(it.reliability_tier) ? it.reliability_tier : 'Mixed',
          verified_samples: Math.max(0, Math.round(num(it.verified_samples, 0))),
        };
      }),
    };
    buildXpLookup();
    loadSquad();
    state.filtered = state.players.slice();
  }

  function computeFallbackXp(p) {
    const fx = p.next_5[0];
    if (!fx) return 0;
    const baseMin = p.status === 'a'
      ? Math.max(p.l5_avg_min, p.l2_avg_min || p.l5_avg_min)
      : (p.status === 'd' ? p.l5_avg_min * 0.75 : 0);
    const xmin = clamp(baseMin, 0, 90);
    if (xmin < 12) return Number(Math.max(0, num(p.ep_next) * 0.35).toFixed(1));
    const xApp = 2.0 * Math.min(1, xmin / 65);
    const goalPts = p.pos === 'FWD' ? 4 : (p.pos === 'MID' ? 5 : 6);
    const csPts = p.pos === 'FWD' ? 0 : (p.pos === 'MID' ? 1 : 4);
    const v = state.vuln[fx.opp];
    const oppMult = clamp((v ? num(v.blended_xgc_p90, 1.55) / 1.55 : 1.0) * (fx.home ? 1.05 : 0.95), 0.72, 1.42);
    const rel = Math.min(1, Math.pow(num(p.minutes, 450) / 900, 1.4));
    const pXg = p.pos === 'FWD' ? 0.24 : (p.pos === 'MID' ? 0.12 : (p.pos === 'DEF' ? 0.04 : 0));
    const pXa = p.pos === 'FWD' ? 0.07 : (p.pos === 'MID' ? 0.10 : (p.pos === 'DEF' ? 0.05 : 0));
    const sXg = rel * num(p.stats.xg_p90) + (1 - rel) * pXg;
    const sXa = rel * num(p.stats.xa_p90) + (1 - rel) * pXa;
    const xAtt = (sXg * goalPts + sXa * 3) * oppMult * (xmin / 90);
    const oppAtt = v ? clamp(num(v.season_att_xg_pm, 1.52), 0.85, 2.35) : 1.52;
    const csProb = Math.exp(-oppAtt * (fx.home ? 0.95 : 1.05));
    const xCs = csProb * csPts * Math.min(1, xmin / 65);
    const xSave = p.pos === 'GKP' ? (num(p.stats.saves_p90, 2.8) / 3) * (xmin / 90) : 0;
    const xBps = Math.min(1.4, 0.18 * xAtt + (p.pos === 'GKP' || p.pos === 'DEF' ? csProb * 0.42 : 0));
    return Number((xApp + xAtt + xCs + xSave + xBps).toFixed(1));
  }

  function buildXpLookup() {
    state.xpById = new Map();
    const record = (id, val) => {
      const n = Number(id);
      const v = Number(val);
      if (Number.isFinite(n) && Number.isFinite(v) && v >= 0 && !state.xpById.has(n)) {
        state.xpById.set(n, v);
      }
    };
    state.cap.top.forEach((c) => record(c.id, c.xp));
    state.cap.diff.forEach((c) => record(c.id, c.xp));
    ['vs_fwd', 'vs_mid', 'vs_set_piece'].forEach((k) => {
      arr(state.cap.target_matchups[k]).forEach((m) => {
        arr(m.attackers).forEach((a) => record(a.id, a.xp));
      });
    });
    arr(state.cap.long_term.top_5gw_holders).forEach((h) => {
      const g0 = arr(h.gw_scores)[0];
      if (g0 && g0.xp !== undefined) record(h.id, g0.xp);
    });
    const m0 = arr(state.cap.long_term.gw_best_matrix)[0];
    if (m0) arr(m0.picks).forEach((pk) => record(pk.id, pk.xp));
    state.players.forEach((p) => {
      if (!state.xpById.has(p.id)) state.xpById.set(p.id, computeFallbackXp(p));
    });
  }

  function playerNextXp(p) {
    if (!p) return 0;
    return state.xpById.has(p.id) ? num(state.xpById.get(p.id)) : computeFallbackXp(p);
  }

  function formatUpdatedStamp(iso) {
    if (!iso) return 'Live';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return 'Live';
    return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  }

  /* =====================================================================
   *  FILTERS
   * ===================================================================== */
  function passes(p) {
    if (state.pos !== 'ALL' && p.pos !== state.pos) return false;
    if (state.club !== 'ALL' && p.club_short !== state.club) return false;
    const q = state.qf;
    if (q.nailed && p.nailed_status !== 'nailed') return false;
    if (q.rotation && p.nailed_status === 'nailed') return false;
    if (q.rising && p.net_transfers_event <= 0) return false;
    if (q.diff && p.tsb >= 10) return false;
    return true;
  }
  const isFiltering = () => state.pos !== 'ALL' || state.club !== 'ALL' || Object.values(state.qf).some(Boolean);

  function applyFilters() {
    state.filtered = state.players.filter(passes);
    $('pool-count').textContent = state.filtered.length + ' players';
    $('f-reset').disabled = !isFiltering();
    syncSeg($('f-pos'), 'data-pos', state.pos);
    $('f-qf').querySelectorAll('.qf-chip').forEach((c) => {
      const on = !!state.qf[c.dataset.qf];
      c.classList.toggle('is-on', on);
      c.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    $('f-club').value = state.club;
    if (state.sheetOpen && state.sheetTab === 'search') runSearch();
    if (uni) uni.setFilter(isFiltering() ? new Set(state.filtered.map((p) => p.id)) : null);
  }

  function syncSeg(root, attr, value) {
    if (!root) return;
    root.querySelectorAll('[' + attr + ']').forEach((b) => {
      const on = b.getAttribute(attr) === String(value);
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  /* =====================================================================
   *  SCENE ENGINE — 1 mounted active scene (display:none on inactive)
   * ===================================================================== */
  function goScene(idx, opts) {
    const i = clamp(Math.round(num(idx)), 0, 6);
    const from = state.scene;
    const force = !!(opts && opts.force);
    if (i === from && !force) return;
    const scenes = document.querySelectorAll('.scene');
    const outEl = scenes[from];
    const inEl = scenes[i];
    if (!inEl) return;
    state.scene = i;

    if (outEl && outEl !== inEl) {
      outEl.classList.remove('is-active', 'is-entering');
      outEl.inert = true;
      outEl.setAttribute('aria-hidden', 'true');
    }
    inEl.classList.add('is-active');
    inEl.inert = false;
    inEl.removeAttribute('aria-hidden');
    inEl.scrollTop = 0;
    window.scrollTo(0, 0);
    if (!reduced() && !force) {
      retrigger(inEl, 'is-entering');
    }

    document.body.dataset.scene = String(i);
    document.querySelectorAll('[data-go]').forEach((b) => {
      const on = Number(b.dataset.go) === i;
      b.classList.toggle('is-active', on);
      if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    });
    updateNavIndicator(force);
    onSceneEnter(i);
  }

  function onSceneEnter(i) {
    if (!ready) return;
    if (i === 0 && state.spotDirty) {
      renderSpotlight();
    } else if (i === 1) {
      state.rendered.cap = true;
      renderCaptaincy();
    } else if (i === 2) {
      if (!state.rendered.market) { state.rendered.market = true; renderMarket(); }
      else renderMyPriceAlerts();
    } else if (i === 3) {
      renderDuel();
    } else if (i === 4) {
      renderLab();
    } else if (i === 5) {
      renderLiveHub();
    } else if (i === 6) {
      renderPressRoom();
    }
  }

  /* =====================================================================
   *  ACTIVE PLAYER
   * ===================================================================== */
  function computeReplacementScore(target, cand, rawScore, mode) {
    const tStats = target.stats || {};
    const cStats = cand.stats || {};
    const isDef = target.pos === 'DEF' || target.pos === 'GKP';

    const dXgi = Math.abs(num(tStats.xgi_p90) - num(cStats.xgi_p90)) / 0.65;
    const dForm = Math.abs(num(target.form) - num(cand.form)) / 6.0;
    const dMin = Math.abs(num(target.l5_avg_min) - num(cand.l5_avg_min)) / 90.0;
    const dPpg = Math.abs(num(target.ppg) - num(cand.ppg)) / 4.5;
    const dCs = isDef ? Math.abs(num(tStats.clean_sheets_p90) - num(cStats.clean_sheets_p90)) / 0.55 : 0;

    const profileDist = isDef
      ? (0.20 * dXgi + 0.24 * dForm + 0.20 * dMin + 0.16 * dPpg + 0.20 * dCs)
      : (0.34 * dXgi + 0.26 * dForm + 0.22 * dMin + 0.18 * dPpg);
    const featureSim = Math.exp(-1.15 * profileDist);

    let base;
    if (mode === 'cheaper') {
      const tL5 = Math.max(0.5, optimizerPlayerL5Score(target) + 1.5);
      const cL5 = Math.max(0, optimizerPlayerL5Score(cand) + 1.5);
      const relL5 = clamp((cL5 / tL5) * 0.85, 0.30, 0.98);
      const fxEase = clamp((5 - num(cand.fdr_avg, 3)) / 3.5, 0.20, 1.0);
      base = 0.50 * featureSim + 0.35 * relL5 + 0.15 * fxEase;
    } else {
      const rawNorm = clamp(num(rawScore, 75) / 100, 0.30, 0.96);
      base = 0.45 * rawNorm + 0.55 * featureSim;
    }

    if (target.role_tag && cand.role_tag) {
      base += target.role_tag === cand.role_tag ? 0.03 : -0.02;
    }

    const gap = Math.abs(num(cand.price) - num(target.price));
    const pricePenalty = mode === 'cheaper'
      ? Math.min(0.08, Math.max(0, gap - 2.0) * 0.012)
      : Math.min(0.16, Math.max(0, gap - 0.8) * 0.022);
    base -= pricePenalty;

    let avail = 1.0;
    const cop = cand.chance_of_playing !== null && cand.chance_of_playing !== undefined ? Number(cand.chance_of_playing) : null;
    if (cand.status === 'i' || cand.status === 's' || cand.status === 'u' || cand.status === 'n' || (cop !== null && Number.isFinite(cop) && cop === 0)) {
      avail = 0.55;
    } else if (cand.status === 'd' || (cop !== null && Number.isFinite(cop) && cop < 100)) {
      avail = 0.86;
    } else if (cand.nailed_status === 'benched') {
      avail = 0.82;
    }

    let pct = base * avail * 100;
    if (pct > 86) {
      pct = 86 + (pct - 86) * 0.42;
    }
    return Number(clamp(pct, 38.0, 93.5).toFixed(1));
  }

  function replList(p, mode) {
    if (!p) return [];
    const src = mode === 'cheaper' ? p.cheaper_replacements : p.replacements;
    return src
      .map((r) => {
        const pl = state.byId.get(Number(r.id));
        if (!pl || pl.id === p.id) return null;
        const priceDelta = num(r.price_delta, pl.price - p.price);
        const calibrated = computeReplacementScore(p, pl, r.score, mode);
        return { r: { ...r, score: calibrated, price_delta: priceDelta }, pl, priceDelta };
      })
      .filter(Boolean)
      .sort((a, b) => (b.r.score - a.r.score) || (a.priceDelta - b.priceDelta) || (a.pl.id - b.pl.id))
      .slice(0, 5);
  }
  const replIds = (p) => replList(p, 'similar').map((x) => x.pl.id);

  function setActive(id) {
    const p = state.byId.get(Number(id));
    if (!p) return false;
    state.activeId = p.id;
    writeUrl(p.id);
    setClubClass(document.body, p.club_short);
    document.title = p.web_name + ' · ' + APP_NAME;
    if (state.scene === 0) renderSpotlight();
    else state.spotDirty = true;
    if (uni) uni.setActive(p.id, replIds(p));
    if (state.scene === 4) renderLab();
    return true;
  }

  function writeUrl(id) {
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('player', String(id));
      window.history.replaceState(null, '', u.toString());
    } catch (_) { /* file:// or sandboxed history */ }
  }
  function readUrl() {
    try {
      const v = new URLSearchParams(window.location.search).get('player');
      return v && ID_RE.test(v) ? Number(v) : null;
    } catch (_) { return null; }
  }

  const poolList = () => (state.filtered.length ? state.filtered : state.players);

  /* =====================================================================
   *  SCENE 01 — SPOTLIGHT
   * ===================================================================== */
  function renderSpotlight() {
    const p = activePlayer();
    if (!p) return;
    state.spotDirty = false;
    setClubClass(document.body, p.club_short);

    $('sp-kicker').textContent = [p.club, p.pos, 'GW ' + (state.meta.next_gw || '—')].join(' · ');
    $('sp-first').textContent = firstName(p) || p.club_short + ' · ' + p.pos;
    const last = $('sp-last');
    last.textContent = p.web_name;
    last.classList.toggle('is-long', p.web_name.length > 11);
    retrigger(last, 'is-in');
    $('sp-role').textContent = p.role_tag;

    renderKpis(p);
    applyStamp($('sp-stamp'), p.nailed_status);
    renderEq(p);
    renderDuties($('sp-duties'), p);

    const news = $('sp-news');
    if (p.news || (p.status && p.status !== 'a')) {
      news.hidden = false;
      news.textContent = p.news || 'Availability flagged';
    } else {
      news.hidden = true;
      news.textContent = '';
    }

    $('sp-wm').textContent = p.club_short || 'PL';
    setVar($('sp-figure'), '--club-glow-rgb', clubGlowRgb(p.club_short).join(' '));
    renderPhoto($('sp-photo'), p);
    retrigger($('sp-figure'), 'is-swap');
    syncWatchButton();

    state.lensIdx = 0;
    renderRibbon(p);
    renderLens(p);
    renderStrip(p);
    document.title = p.web_name + ' · ' + APP_NAME;
  }

  function renderKpis(p) {
    const host = $('sp-kpis');
    const items = [
      ['Price', num(p.price), { decimals: 1, prefix: '£', suffix: 'm', duration: 380 }],
      ['PTS', Math.round(num(p.total_points)), { decimals: 0, duration: 420 }],
      ['Form', num(p.form), { decimals: 1, duration: 400 }],
      ['TSB', num(p.tsb), { decimals: 1, suffix: '%', duration: 420 }],
      ['xGI', num(p.xgi), { decimals: 2, duration: 420 }],
    ];
    if (host.childElementCount !== items.length) {
      host.textContent = '';
      items.forEach(([label]) => {
        const c = el('div', 'odo');
        c.append(el('span', 'odo-val num'), el('span', 'odo-lbl', label));
        host.appendChild(c);
      });
    }
    items.forEach(([, target, opts], i) => {
      const node = host.children[i].firstChild;
      const prev = node.dataset.odoVal !== undefined ? num(node.dataset.odoVal, target) : (reduced() ? target : 0);
      animateNumber(node, prev, target, opts);
    });
  }

  function renderEq(p) {
    const host = $('sp-eq');
    const mins = (p.l5_minutes.length ? p.l5_minutes : [0, 0, 0, 0, 0]).slice(-5);
    const gws = arr(state.meta.l5_gws);
    host.textContent = '';
    const frag = document.createDocumentFragment();
    mins.forEach((m, i) => {
      const mv = num(m);
      const ratio = Math.max(0, Math.min(1, mv / 90));
      const col = el('span', 'eq-col' + (mv <= 0 ? ' is-zero' : ''));
      setVar(col, '--h', ratio.toFixed(3));
      const bar = el('span', 'eq-bar');
      const fill = el('i', 'eq-fill');
      setVar(fill, '--h', ratio.toFixed(3));
      bar.appendChild(fill);
      col.append(el('span', 'eq-val num', Math.round(mv) + 'm'), bar, el('span', 'eq-lbl num', gws[i] !== undefined ? 'GW' + gws[i] : 'G' + (i + 1)));
      frag.appendChild(col);
    });
    host.appendChild(frag);
    host.setAttribute('aria-label', 'Last 5 gameweeks minutes: ' + mins.join(', '));
    $('sp-eqavg').textContent = 'L5 AVG ' + Math.round(p.l5_avg_min) + 'm · ' + Math.round(p.l5_starts) + '/5 starts';
    observeBars(host);
  }

  function renderDuties(host, p) {
    host.textContent = '';
    [['PEN', p.pen_order], ['CORNERS', p.corner_order], ['FK', p.fk_order]].forEach(([k, o]) => {
      if (o === null || o === undefined) return;
      const n = Number(o);
      if (!Number.isFinite(n) || n < 1 || n > 3) return;
      host.appendChild(el('span', 'duty' + (n === 1 ? ' is-first' : ''), k + ' #' + n));
    });
    if (!host.childElementCount) host.appendChild(el('span', 'duty is-none', 'No set-piece duties'));
  }

  function renderRibbon(p) {
    const host = $('sp-ribbon');
    host.textContent = '';
    $('sp-fdravg').textContent = 'AVG FDR ' + p.fdr_avg.toFixed(1);
    if (!p.next_5.length) {
      host.appendChild(el('p', 'dim', 'No upcoming fixtures.'));
      return;
    }
    const frag = document.createDocumentFragment();
    p.next_5.forEach((f, i) => {
      const g = btn('gate ' + fdrClass(f.fdr), null, {
        'data-idx': i,
        'aria-label': 'Gameweek ' + num(f.gw) + ' ' + fixLabel(f) + ', difficulty ' + num(f.fdr, 3),
      });
      const inner = el('span', 'gate-inner');
      inner.append(
        el('span', 'gate-gw num', 'GW' + num(f.gw)),
        el('span', 'gate-opp', f.opp || 'TBD'),
        el('span', 'gate-ha', f.home ? '(H)' : '(A)'),
        el('span', 'gate-fdr num', 'FDR ' + num(f.fdr, 3)),
      );
      g.appendChild(inner);
      frag.appendChild(g);
    });
    host.appendChild(frag);
    syncGates();
  }

  function syncGates() {
    $('sp-ribbon').querySelectorAll('.gate').forEach((g, i) => {
      const on = i === state.lensIdx;
      g.classList.toggle('is-on', on);
      g.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function setLens(i) {
    const p = activePlayer();
    if (!p || i === state.lensIdx || !p.next_5[i]) return;
    state.lensIdx = i;
    syncGates();
    renderLens(p);
  }

  function renderLens(p) {
    const host = $('sp-lens');
    host.textContent = '';
    const f = p.next_5[state.lensIdx];
    if (!f) {
      host.appendChild(el('p', 'dim', 'Select a fixture above to inspect opponent defense.'));
      return;
    }
    const v = state.vuln[f.opp];
    const head = el('div', 'lens-head');
    head.append(el('span', 'micro', 'Opponent Defensive Profile'), el('span', 'micro num', 'GW' + num(f.gw) + ' · ' + (f.home ? 'Home' : 'Away')));
    const title = el('div', 'lens-title');
    title.append(el('strong', 'lens-opp', f.opp || 'TBD'), el('span', 'lens-club', v ? v.club : 'Unknown club'));
    host.append(head, title);
    if (!v) {
      host.appendChild(el('p', 'dim', 'No defensive sample for this opponent.'));
      retrigger(host, 'is-morph');
      return;
    }
    const focusKey = p.pos === 'FWD' ? 'vs_fwd' : p.pos === 'MID' ? 'vs_mid' : 'vs_def';
    [['vs_fwd', 'vs FWD', 'Center'], ['vs_mid', 'vs MID', 'Wide / AM'], ['vs_def', 'vs DEF', 'Set-Pieces']].forEach(([k, l, sub]) => {
      const d = v[k] || {};
      const rank = clamp(Math.round(num(d.rank, 20)), 1, 20);
      const row = el('div', 'lens-row ' + (rank <= 5 ? 'is-hot' : rank <= 10 ? 'is-warm' : 'is-cold') + (k === focusKey ? ' is-focus' : ''));
      const lab = el('span', 'lens-lbl');
      lab.append(el('b', null, l), el('small', null, sub));
      const track = el('span', 'lens-track');
      const fill = el('i', 'lens-fill');
      setVar(fill, '--w', ((21 - rank) / 20).toFixed(3));
      track.appendChild(fill);
      row.append(lab, track, el('span', 'lens-rank num', '#' + rank), el('span', 'lens-xgi num', num(d.xgi_pm).toFixed(2)));
      host.appendChild(row);
    });
    const fr = Math.round(num((v[focusKey] || {}).rank, 20));
    const verdict = fr <= 5 ? 'PRIME TARGET' : fr <= 10 ? 'FAVOURABLE' : fr <= 15 ? 'NEUTRAL' : 'AVOID';
    const foot = el('p', 'lens-foot num');
    foot.append(
      el('b', 'lens-verdict v-' + verdict.split(' ')[0].toLowerCase(), verdict),
      document.createTextNode(' for a ' + p.pos + ' · ' + num(v.overall_xgc_per_match).toFixed(2) + ' xGC/m · Weakest ' + (v.primary_weakness || '—') + ' · Rank 1 = weakest'),
    );
    host.appendChild(foot);
    retrigger(host, 'is-morph');
    observeBars(host);
  }

  function renderStrip(p) {
    const host = $('sp-strip');
    host.textContent = '';
    syncSeg($('repl-seg'), 'data-rmode', state.replMode);
    const items = replList(p, state.replMode);
    if (!items.length) {
      host.appendChild(el('li', 'strip-empty dim', 'No replacement candidates for this profile.'));
      return;
    }
    const frag = document.createDocumentFragment();
    items.forEach(({ r, pl }, i) => {
      const li = el('li', 'frame-li');
      const b = btn('frame', null, {
        'data-id': pl.id,
        'aria-label': 'Compare ' + pl.web_name + '. Double-click to open in Overview.',
      });
      const top = el('span', 'frame-top');
      top.append(el('span', 'frame-rank num', '#' + (i + 1)), el('span', 'frame-score num', num(r.score).toFixed(1) + '%'));
      const delta = num(r.price_delta, pl.price - p.price);
      const info = el('span', 'frame-info');
      info.append(el('span', 'frame-name', pl.web_name), el('span', 'frame-meta num', pl.club_short + ' · ' + pl.pos + ' · ' + fmtPrice(pl.price)));
      b.append(
        top, photoBox('frame-photo', pl), info,
        el('span', 'frame-delta num ' + (delta < -0.05 ? 'is-cheaper' : delta > 0.05 ? 'is-dearer' : 'is-even'), fmtDelta(delta)),
        nailedDot(pl.nailed_status),
      );
      li.appendChild(b);
      frag.appendChild(li);
    });
    host.appendChild(frag);
    observeReveals(host, '.frame-li');
  }

  /* =====================================================================
   *  SCENE 02 — CAPTAINCY WAR ROOM (4 Clean Views, True Projected xP)
   * ===================================================================== */
  function capList() {
    if (state.capView === 'diff') return arr(state.cap.diff).slice(0, 10);
    return arr(state.cap.top).slice(0, 10);
  }
  function capCurrent() {
    const list = capList();
    return list[state.capSel] || list[0] || null;
  }
  function capXpOf(obj) {
    if (!obj) return 0;
    if (obj.xp !== undefined && obj.xp !== null) return num(obj.xp);
    return num(obj.score) / 10;
  }

  function buildCapChrome() {
    const arcHost = $('cap-arc');
    if (arcHost) {
      const arc = svgEl('svg', { class: 'arc-svg', viewBox: '0 0 80 80', 'aria-hidden': 'true' });
      arc.append(
        svgEl('circle', { class: 'arc-track', cx: 40, cy: 40, r: 34 }),
        svgEl('circle', { class: 'arc-fill', cx: 40, cy: 40, r: 34 }),
      );
      arcHost.insertBefore(arc, arcHost.firstChild);
    }
  }

  function setPaneVisible(node, visible) {
    if (!node) return;
    node.hidden = !visible;
    node.classList.toggle('is-hidden', !visible);
  }

  function renderCaptaincy() {
    $('cap-gw').textContent = state.cap.gw || '—';
    const tabs = $('cap-view-tabs');
    if (tabs) {
      tabs.querySelectorAll('[data-cap-view]').forEach((b) => {
        const on = b.getAttribute('data-cap-view') === state.capView;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
      });
    }

    const isRanked = state.capView === 'xp' || state.capView === 'diff';
    const isMatchups = state.capView === 'matchups';
    const isLongterm = state.capView === 'longterm';

    setPaneVisible($('cap-view-ranked'), isRanked);
    setPaneVisible($('cap-view-matchups'), isMatchups);
    setPaneVisible($('cap-view-longterm'), isLongterm);

    if (isMatchups) {
      renderTargetMatchups();
      return;
    }
    if (isLongterm) {
      renderLongTermCaptaincy();
      return;
    }
    renderRankedCaptaincy();
  }

  function renderRankedCaptaincy() {
    const list = capList();
    state.capSel = clamp(state.capSel, 0, Math.max(0, list.length - 1));
    const titleEl = $('cap-list-title');
    if (titleEl) {
      titleEl.textContent = state.capView === 'diff' ? 'Top 10 Differentials (<15% TSB)' : 'Top 10 Projected xP';
    }
    renderCapRows(list);
    renderCapStage();
  }

  function renderCapRows(list) {
    const host = $('cap-rows');
    if (!host) return;
    host.textContent = '';
    if (!list.length) {
      host.appendChild(el('li', 'dim', 'No projected captaincy picks available yet.'));
      return;
    }
    const maxXp = Math.max(1, ...list.map((c) => capXpOf(c)));
    const frag = document.createDocumentFragment();
    list.forEach((c, i) => {
      const pl = state.byId.get(Number(c.id)) || c;
      const xpVal = capXpOf(c);
      const li = el('li', 'cap-li');
      const b = btn('cap-row' + (i === 0 ? ' is-rank-1' : ''), null, { 'data-cap-idx': i });
      const txt = el('span', 'cr-txt');
      const fxTxt = c.fixture ? fixLabel(c.fixture) : ((c.opp || 'TBD') + (c.home ? ' (H)' : ' (A)'));
      txt.append(
        nameWithRisk('strong', 'cr-name', c.web_name || pl.web_name, pl),
        el('span', 'cr-sub num', (c.club_short || '') + ' · ' + safePos(c.pos) + ' · vs ' + fxTxt + ' · ' + num(c.tsb).toFixed(1) + '%'),
      );
      const score = el('span', 'cr-score');
      const track = el('span', 'cr-track');
      const fill = el('i', 'cr-fill');
      setVar(fill, '--w', (xpVal / maxXp).toFixed(3));
      track.appendChild(fill);
      score.append(track, el('b', 'num', xpVal.toFixed(1) + ' xP'));
      b.append(el('span', 'cr-rank num' + (i === 0 ? ' is-first' : ''), '#' + (i + 1)), photoBox('cr-photo', pl), txt, score);
      li.appendChild(b);
      frag.appendChild(li);
    });
    host.appendChild(frag);
    syncCapRows();
    observeReveals(host, '.cap-li');
    observeBars(host);
  }

  function syncCapRows() {
    const host = $('cap-rows');
    if (!host) return;
    host.querySelectorAll('.cap-row').forEach((b, i) => {
      const on = i === state.capSel;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  function renderCapStage() {
    const c = capCurrent();
    const stage = $('cap-stage');
    if (!c) {
      $('cap-name').textContent = 'No captaincy data';
      $('cap-arc-val').textContent = '—';
      $('cap-mult-lbl').textContent = 'Matchup Mult — · xMin —';
      $('cap-reasons').textContent = '';
      return;
    }
    const pl = state.byId.get(Number(c.id)) || c;
    const xpVal = capXpOf(c);
    setVar(stage, '--cap-rgb', rgbStr(clubRgb(c.club_short)));
    renderPhoto($('cap-photo'), pl);
    $('cap-tag').textContent = '#' + (state.capSel + 1) + ' ' + (CAP_VIEW_LABELS[state.capView] || 'Projected xP');
    $('cap-name').textContent = c.web_name || pl.web_name;
    $('cap-meta').textContent = [c.club || pl.club, safePos(c.pos), fmtPrice(c.price), num(c.tsb).toFixed(1) + '% TSB', 'Form ' + num(c.form).toFixed(1)].join(' · ');

    const badges = $('cap-badges');
    badges.textContent = '';
    const f = c.fixture || { opp: c.opp || 'TBD', home: !!c.home, fdr: num(c.fdr, 3) };
    const st = el('span', 'stamp stamp-sm');
    applyStamp(st, c.nailed_status);
    badges.append(
      el('span', 'badge-fix ' + fdrClass(f.fdr), 'vs ' + fixLabel(f) + ' · FDR ' + num(f.fdr, 3)),
      el('span', 'badge-ghost num', 'xMin ' + Math.round(num(c.xmin, c.l5_avg_min))),
      el('span', 'badge-ghost num', num(c.opp_mult, 1).toFixed(2) + 'x Mult'),
      st,
    );
    const duties = el('span', 'duty-row duty-inline');
    renderDuties(duties, c);
    badges.appendChild(duties);

    setVar($('cap-arc'), '--s', clamp(xpVal / 10.0, 0, 1).toFixed(3));
    $('cap-arc-val').textContent = xpVal.toFixed(1);
    $('cap-mult-lbl').textContent = 'Matchup Mult ' + num(c.opp_mult, 1).toFixed(2) + 'x · xMin ' + Math.round(num(c.xmin, c.l5_avg_min));

    const ol = $('cap-reasons');
    ol.textContent = '';
    arr(c.reasons).forEach((r, i) => {
      const li = el('li', 'reason');
      li.append(el('span', 'reason-n num', String(i + 1).padStart(2, '0')), el('span', 'reason-t', r));
      ol.appendChild(li);
    });
    retrigger(stage, 'is-swap');
  }

  function renderTargetMatchups() {
    syncSeg($('cap-matchup-pills'), 'data-matchup-pos', state.matchupPos);
    const host = $('cap-matchup-grid');
    if (!host) return;
    host.textContent = '';
    const tm = state.cap.target_matchups || {};
    const rows = arr(tm[state.matchupPos]);
    if (!rows.length) {
      host.appendChild(el('p', 'dim', 'No target matchup data available yet. Rebuild live data.'));
      return;
    }
    const posLbl = state.matchupPos === 'vs_fwd' ? 'vs FWD' : (state.matchupPos === 'vs_mid' ? 'vs MID' : 'vs Set-Pieces / DEF');
    const frag = document.createDocumentFragment();
    rows.forEach((m) => {
      const card = el('article', 'mu-card');
      const head = el('div', 'mu-card-head');
      head.append(
        el('h3', 'mu-club', m.club + ' (' + m.club_short + ')'),
        el('span', 'mu-rank', '#' + num(m.pos_rank) + ' leakiest ' + posLbl),
      );
      const metrics = el('div', 'mu-metrics num');
      metrics.append(
        el('span', null, 'Season xGC/90: ' + num(m.season_xgc_p90).toFixed(2)),
        el('span', null, 'L6 xGC/90: ' + num(m.l6_xgc_p90).toFixed(2)),
        el('span', null, 'Blended #' + num(m.opp_xgc_rank) + ' (' + num(m.blended_xgc_p90).toFixed(2) + ')'),
      );
      card.append(head, metrics);

      const attList = el('div', 'mu-att-list');
      const attackers = arr(m.attackers);
      if (!attackers.length) {
        attList.appendChild(el('span', 'micro dim', 'No eligible opposing attackers in this GW.'));
      } else {
        attackers.forEach((a) => {
          const pl = state.byId.get(Number(a.id)) || a;
          const row = el('div', 'mu-att-row');
          const mainBtn = btn('mu-att-btn', null, { 'data-cap-spot': a.id });
          const info = el('span', 'mu-att-info');
          info.append(
            nameWithRisk('strong', 'mu-att-name', a.web_name, pl),
            el('span', 'mu-att-meta num', a.club_short + ' · ' + safePos(a.pos) + ' · ' + fmtPrice(a.price) + ' · ' + num(a.opp_mult, 1).toFixed(2) + 'x · xMin ' + Math.round(num(a.xmin))),
          );
          mainBtn.append(photoBox('mu-att-photo', pl), info, el('strong', 'mu-att-xp num', capXpOf(a).toFixed(2) + ' xP'));
          row.append(mainBtn, btn('btn btn-secondary btn-sm', 'Compare', { 'data-cap-duel-id': a.id }));
          attList.appendChild(row);
        });
      }
      card.appendChild(attList);
      frag.appendChild(card);
    });
    host.appendChild(frag);
  }

  function renderLongTermCaptaincy() {
    const lt = (state.cap && state.cap.long_term)
      ? state.cap.long_term
      : { gws: [], top_5gw_holders: [], gw_best_matrix: [], best_rotation_pairs: [] };
    const gws = arr(lt.gws);
    const holders = arr(lt.top_5gw_holders);
    const pairs = arr(lt.best_rotation_pairs);
    const matrix = arr(lt.gw_best_matrix);

    const gwsLbl = $('lt-gws-lbl');
    if (gwsLbl) {
      gwsLbl.textContent = gws.length
        ? 'Top 10 Single Holds · GW' + gws[0] + '–GW' + gws[gws.length - 1] + ' Total xP'
        : 'Top 10 Single Holds · Next 5 GWs';
    }

    const hHost = $('lt-holders');
    if (hHost) {
      hHost.textContent = '';
      if (!holders.length) {
        hHost.appendChild(el('li', 'dim', 'No 5-GW leaderboard data available yet.'));
      } else {
        const hFrag = document.createDocumentFragment();
        holders.forEach((h, i) => {
          const pl = state.byId.get(Number(h.id)) || h;
          const totalXp = h.total_5gw_xp !== undefined ? num(h.total_5gw_xp) : arr(h.gw_scores).reduce((s, g) => s + capXpOf(g), 0);
          const li = el('li');
          const row = btn('lt-row', null, { 'data-cap-spot': h.id });
          const idBox = el('span', 'lt-id');
          idBox.append(
            nameWithRisk('strong', 'lt-name', h.web_name || pl.web_name, pl),
            el('span', 'lt-sub num', (h.club_short || '') + ' · ' + safePos(h.pos) + ' · ' + fmtPrice(h.price) + ' · ' + num(h.tsb).toFixed(1) + '%'),
          );
          const avgBox = el('span', 'lt-avg num');
          avgBox.append(el('strong', null, totalXp.toFixed(1)), el('small', null, '5GW xP'));
          const gwsBox = el('span', 'lt-gws');
          arr(h.gw_scores).forEach((g) => {
            const chipCls = 'lt-chip ' + (g.is_bgw ? 'is-bgw' : fdrClass(g.fdr)) + (g.is_dgw ? ' is-dgw' : '');
            const ch = el('span', chipCls);
            ch.append(
              el('small', null, 'GW' + num(g.gw) + (g.is_dgw ? ' DGW' : '')),
              el('b', null, g.is_bgw ? 'BGW' : ((g.opp || 'TBD') + (g.home ? '(H)' : '(A)'))),
              el('small', null, capXpOf(g).toFixed(1) + ' xP'),
            );
            gwsBox.appendChild(ch);
          });
          row.append(el('span', 'lt-rank num', '#' + (i + 1)), photoBox('lt-photo', pl), idBox, avgBox, gwsBox);
          li.appendChild(row);
          hFrag.appendChild(li);
        });
        hHost.appendChild(hFrag);
      }
    }

    const pHost = $('lt-pairs');
    if (pHost) {
      pHost.textContent = '';
      if (!pairs.length) {
        pHost.appendChild(el('li', 'dim', 'No captaincy rotation pair data available yet.'));
      } else {
        const pFrag = document.createDocumentFragment();
        pairs.forEach((pr, i) => {
          if (!pr || !pr.player_a || !pr.player_b) return;
          const pa = state.byId.get(Number(pr.player_a.id)) || pr.player_a;
          const pb = state.byId.get(Number(pr.player_b.id)) || pr.player_b;
          const totXp = pr.total_5gw_xp !== undefined ? num(pr.total_5gw_xp) : arr(pr.gw_split).reduce((s, x) => s + capXpOf(x), 0);
          const li = el('li', 'pair-card');
          const left = el('div', 'pair-left');
          const avs = el('div', 'pair-avatars');
          avs.append(photoBox('pair-photo', pa), photoBox('pair-photo', pb));
          const meta = el('div', 'pair-meta');
          meta.append(
            el('strong', 'pair-names', '#' + (i + 1) + ' ' + pa.web_name + ' + ' + pb.web_name),
            el('span', 'pair-sub num', 'Combined ' + fmtPrice(pr.combined_price) + ' · Total ' + totXp.toFixed(1) + ' xP'),
          );
          left.append(avs, meta);
          const split = el('div', 'pair-split');
          arr(pr.gw_split).forEach((s) => {
            const cell = el('span', 'ps-cell');
            cell.append(
              el('small', 'num', 'GW' + num(s.gw) + (s.is_dgw ? ' DGW' : '')),
              el('strong', null, (s.captain_name || '—') + ' (C)'),
              el('small', 'num', (s.opp || 'TBD') + ' · ' + capXpOf(s).toFixed(1)),
            );
            split.appendChild(cell);
          });
          li.append(left, split);
          pFrag.appendChild(li);
        });
        pHost.appendChild(pFrag);
      }
    }

    const mHost = $('lt-matrix');
    if (mHost) {
      mHost.textContent = '';
      if (!matrix.length) {
        mHost.appendChild(el('p', 'dim', 'No 5-GW captaincy matrix data available yet.'));
      } else {
        const mFrag = document.createDocumentFragment();
        matrix.forEach((colData) => {
          if (!colData) return;
          const col = el('div', 'mat-col');
          col.appendChild(el('span', 'mat-gw', 'GW ' + num(colData.gw)));
          arr(colData.picks).forEach((pk, idx) => {
            const b = btn('mat-pick', null, { 'data-cap-spot': pk.id });
            const txt = el('span');
            txt.append(
              el('b', null, pk.web_name || '—'),
              el('small', 'num', (pk.club_short || '') + ' vs ' + (pk.opp || 'TBD') + (pk.is_dgw ? ' DGW' : (pk.home ? ' (H)' : ' (A)'))),
            );
            b.append(el('span', 'micro num', '#' + (idx + 1)), txt, el('strong', 'mat-sc num', capXpOf(pk).toFixed(1)));
            col.appendChild(b);
          });
          mFrag.appendChild(col);
        });
        mHost.appendChild(mFrag);
      }
    }
  }

  function launchCapDuel() {
    const list = capList();
    const a = list[0];
    let b = capCurrent();
    if (!a) return;
    if (!b || Number(a.id) === Number(b.id)) b = list[1];
    if (!b) return;
    openDuel(a.id, b.id, 'Captaincy · ' + (CAP_VIEW_LABELS[state.capView] || 'Projected xP'));
  }

  /* =====================================================================
   *  SCENE 03 — MARKET PULSE
   * ===================================================================== */
  function findRadarEntry(id) {
    const n = Number(id);
    return state.radar.risers.find((x) => Number(x.id) === n) || state.radar.fallers.find((x) => Number(x.id) === n) || null;
  }

  function renderMarket() {
    syncSeg($('mk-view-seg'), 'data-mview', state.marketView);
    const isTicker = state.marketView === 'ticker';
    const mkTitle = $('scene-2').querySelector('.scene-title');
    if (mkTitle) mkTitle.textContent = isTicker ? 'Fixture Difficulty Ticker' : 'Price Change Watch';
    $('mk-radar-wrap').hidden = isTicker;
    $('market-tabs').hidden = isTicker;
    $('mk-ticker-wrap').hidden = !isTicker;
    if (isTicker) {
      renderFixtureTicker();
      return;
    }
    const r = state.radar;
    const nets = r.risers.concat(r.fallers).map((x) => Math.abs(num(x.net_transfers_event)));
    const maxNet = Math.max(1, ...nets);
    fillMarket($('mk-risers'), r.risers.slice(0, 8), maxNet, 'rise');
    fillMarket($('mk-fallers'), r.fallers.slice(0, 8), maxNet, 'fall');
    renderMyPriceAlerts();
    const stamp = state.meta.updated_at ? ' · Updated ' + formatUpdatedStamp(state.meta.updated_at) : '';
    $('mk-meta').textContent = 'GW ' + (state.meta.current_gw || '—') + ' Net Transfers' + stamp;
    const first = r.risers[0] || r.fallers[0];
    if (first) setGhost(first.id);
    syncMarketTab();
  }

  function renderMyPriceAlerts() {
    const host = $('mk-my-alerts');
    host.textContent = '';
    const savedIds = new Set(state.watchlist);
    if (state.squad) {
      state.squad.starters.concat(state.squad.bench).forEach((id) => savedIds.add(id));
    }
    const flagged = Array.from(savedIds)
      .map((id) => state.byId.get(id))
      .filter((p) => p && (p.price_alert_level === 'rise_soon' || p.price_alert_level === 'drop_risk'))
      .sort((a, b) => Math.abs(b.price_velocity_pct) - Math.abs(a.price_velocity_pct));
    if (!flagged.length) {
      host.hidden = true;
      return;
    }
    host.hidden = false;
    host.appendChild(el('span', 'micro', 'My Squad & Watchlist Price Alerts'));
    flagged.forEach((p) => {
      const isRise = p.price_alert_level === 'rise_soon';
      const b = btn('al-pill ' + (isRise ? 'is-rise' : 'is-drop'), p.web_name + ' · ' + (isRise ? 'RISE SOON ' : 'DROP RISK ') + (p.price_velocity_pct > 0 ? '+' : '') + p.price_velocity_pct + '%', { 'data-aid': p.id });
      host.appendChild(b);
    });
  }

  function renderFixtureTicker() {
    syncSeg($('tk-sort-seg'), 'data-tksort', state.tickerSort);
    const tk = state.ticker;
    const alertsHost = $('tk-alerts');
    alertsHost.textContent = '';
    if (tk.dgw_bgw_alerts.length) {
      alertsHost.appendChild(el('span', 'micro', 'DGW / BGW Alerts (Next 6 GWs)'));
      tk.dgw_bgw_alerts.slice(0, 10).forEach((a) => {
        const cls = 'al-pill ' + (a.type === 'DGW' ? 'is-dgw' : 'is-drop');
        const txt = 'GW' + num(a.gw) + ' ' + a.club_short + ' ' + a.type + (a.opponents && a.opponents.length ? ' (' + a.opponents.join('/') + ')' : '');
        alertsHost.appendChild(el('span', cls, txt));
      });
    } else {
      alertsHost.appendChild(el('span', 'micro dim', 'DGW / BGW Radar: No Double or Blank Gameweeks scheduled in the next 6 GWs.'));
    }

    $('tk-meta').textContent = 'All 20 Clubs · GW' + (tk.gws[0] || '—') + '–GW' + (tk.gws[tk.gws.length - 1] || '—');
    const thead = $('tk-thead');
    const tbody = $('tk-tbody');
    thead.textContent = '';
    tbody.textContent = '';

    const hr = document.createElement('tr');
    hr.appendChild(el('th', null, 'Club'));
    tk.gws.forEach((gw) => hr.appendChild(el('th', 'num', 'GW' + gw)));
    ['Avg FDR', 'Attack Ease', 'Home', 'Swing'].forEach((h) => hr.appendChild(el('th', null, h)));
    thead.appendChild(hr);

    const clubs = tk.clubs.slice();
    if (state.tickerSort === 'attack') clubs.sort((a, b) => num(b.attack_ease_score) - num(a.attack_ease_score) || num(a.avg_fdr_6) - num(b.avg_fdr_6));
    else if (state.tickerSort === 'swing') clubs.sort((a, b) => num(b.swing_delta) - num(a.swing_delta) || num(a.avg_fdr_6) - num(b.avg_fdr_6));
    else clubs.sort((a, b) => num(a.avg_fdr_6) - num(b.avg_fdr_6) || num(b.attack_ease_score) - num(a.attack_ease_score));

    const frag = document.createDocumentFragment();
    clubs.forEach((c) => {
      const tr = document.createElement('tr');
      const tdClub = el('td', 'tk-club');
      tdClub.append(document.createTextNode(c.club), el('small', null, c.club_short));
      tr.appendChild(tdClub);
      arr(c.fixtures).forEach((f) => {
        const td = document.createElement('td');
        const cls = 'tk-cell ' + (f.is_bgw ? 'is-bgw' : fdrClass(f.fdr)) + (f.is_dgw ? ' is-dgw' : '');
        const txt = f.is_bgw ? 'BGW' : (f.opp + (f.is_dgw ? ' DGW' : (f.home ? ' (H)' : ' (A)')));
        td.appendChild(el('span', cls, txt));
        tr.appendChild(td);
      });
      tr.appendChild(el('td', 'num', num(c.avg_fdr_6).toFixed(2)));
      tr.appendChild(el('td', 'num', String(Math.round(num(c.attack_ease_score)))));
      tr.appendChild(el('td', 'num', String(Math.round(num(c.home_count)))));
      const tdSw = document.createElement('td');
      const sw = num(c.swing_delta);
      const swTxt = c.positive_swing ? 'POSITIVE SWING +' + sw.toFixed(1) : ((sw > 0 ? '+' : '') + sw.toFixed(2));
      tdSw.appendChild(el('span', 'swing-badge' + (c.positive_swing ? ' is-pos' : ''), swTxt));
      tr.appendChild(tdSw);
      frag.appendChild(tr);
    });
    tbody.appendChild(frag);
  }

  function fillMarket(host, list, maxNet, kind) {
    host.textContent = '';
    if (!list.length) {
      host.appendChild(el('li', 'dim', 'No movement recorded this gameweek.'));
      return;
    }
    const frag = document.createDocumentFragment();
    list.forEach((x) => {
      const pl = state.byId.get(Number(x.id)) || x;
      const chg = num(x.cost_change_event);
      const vel = num(x.price_velocity_pct);
      const isImmDrop = kind === 'fall' && vel <= -85;
      const isImmRise = kind === 'rise' && (vel >= 85 || x.price_alert_level === 'rise_soon');
      const li = el('li', 'mk-li');
      const rowCls = 'mk-row' + (isImmDrop ? ' is-imminent-drop' : (isImmRise ? ' is-imminent-rise' : ''));
      const row = btn(rowCls, null, { 'data-id': x.id, 'aria-label': 'Open ' + (x.web_name || pl.web_name) + ' in Overview' });
      const body = el('span', 'mk-body');
      const top = el('span', 'mk-top');
      top.append(nameWithRisk('strong', 'mk-name', x.web_name || pl.web_name, pl), el('span', 'mk-price num', fmtPrice(x.price)));
      const bar = el('span', 'mk-bar');
      const fill = el('i', 'mk-fill');
      setVar(fill, '--w', (Math.abs(num(x.net_transfers_event)) / maxNet).toFixed(3));
      bar.appendChild(fill);
      const chgCls = chg > 0.04 ? 'is-up' : chg < -0.04 ? 'is-down' : (kind === 'rise' ? 'is-up is-watch' : 'is-down is-watch');
      const chgTxt = Math.abs(chg) > 0.04
        ? (chg > 0 ? '\u2191 ' : '\u2193 ') + fmtDelta(chg)
        : (x.price_alert_level === 'rise_soon' ? '\u2191 RISE SOON' : x.price_alert_level === 'drop_risk' ? '\u2193 DROP RISK' : (kind === 'rise' ? '\u2191 WATCH' : '\u2193 WATCH'));
      const velCls = 'mk-vel ' + (vel >= 55 ? 'is-rise' : vel <= -55 ? 'is-drop' : '');
      const foot = el('span', 'mk-foot num');
      foot.append(
        el('span', 'mk-net', fmtSigned(num(x.net_transfers_event)) + ' net'),
        el('span', velCls, (vel > 0 ? '+' : '') + vel + '% VEL'),
        el('span', 'mk-chg ' + chgCls, chgTxt),
        nailedDot(x.nailed_status),
      );
      body.append(top, el('span', 'mk-meta num', (x.club_short || '') + ' · ' + safePos(x.pos) + ' · Form ' + num(x.form).toFixed(1) + ' · ' + num(x.tsb).toFixed(1) + '%'), bar, foot);
      row.append(photoBox('mk-photo', pl), body);
      li.appendChild(row);
      if (kind === 'fall') li.appendChild(btn('mk-escape btn-ghost', 'Cheaper Replacements', { 'data-id': x.id }));
      frag.appendChild(li);
    });
    host.appendChild(frag);
  }

  function setGhost(id) {
    const n = Number(id);
    if (state.ghostId === n) return;
    const pl = state.byId.get(n);
    const x = findRadarEntry(n);
    const p = pl || x;
    if (!p) return;
    state.ghostId = n;
    renderPhoto($('gh-photo'), p);
    setVar($('mk-ghost'), '--ghost-rgb', rgbStr(clubRgb(p.club_short)));
    const net = num((x || p).net_transfers_event);
    $('gh-kicker').textContent = (net >= 0 ? 'Riser' : 'Faller') + ' · ' + (p.club_short || '') + ' · ' + safePos(p.pos);
    $('gh-name').textContent = p.web_name || p.name || '—';
    $('gh-net').textContent = fmtSigned(net);
    const stats = $('gh-stats');
    stats.textContent = '';
    [['Price', fmtPrice(p.price)], ['Form', num(p.form).toFixed(1)], ['TSB', num(p.tsb).toFixed(1) + '%'], ['L5', Math.round(num(p.l5_avg_min)) + 'm']]
      .forEach(([l, v]) => { const s = el('span', 'gs'); s.append(el('small', null, l), el('b', null, v)); stats.appendChild(s); });
    const fix = $('gh-fix');
    fix.textContent = '';
    if (pl) pl.next_5.slice(0, 3).forEach((f) => {
      const s = el('span', 'fx ' + fdrClass(f.fdr));
      s.append(el('b', null, f.opp || 'TBD'), el('small', null, f.home ? 'H' : 'A'));
      fix.appendChild(s);
    });
    $('mk-ghost').classList.toggle('is-fall', net < 0);
    retrigger($('mk-ghost'), 'is-swap');
  }

  function syncMarketTab() {
    $('market-floor').dataset.tab = state.marketTab;
    syncSeg($('market-tabs'), 'data-mtab', state.marketTab);
  }

  function escapeTransfer(id) {
    if (!state.byId.has(Number(id))) return;
    state.replMode = 'cheaper';
    setActive(id);
    goScene(0);
    retrigger($('sp-dock'), 'is-flash');
    toast('Showing cheaper replacements');
  }

  /* =====================================================================
   *  SCENE 04 — DUEL STAGE
   * ===================================================================== */
  function openDuel(aId, bId, source) {
    const a = state.byId.get(Number(aId));
    const b = state.byId.get(Number(bId));
    if (!a || !b) { toast('Player data unavailable for comparison'); return; }
    state.duelA = a.id;
    state.duelB = b.id;
    state.duelSource = source || '';
    if (state.scene === 3) renderDuel(); else goScene(3);
  }

  function ensureDuel() {
    if (state.byId.has(state.duelA) && state.byId.has(state.duelB)) return;
    const a = activePlayer();
    const r = replList(a, 'similar')[0];
    if (a && r) {
      state.duelA = a.id; state.duelB = r.pl.id; state.duelSource = 'Replacement Comparison';
    } else if (state.players.length > 1) {
      state.duelA = state.players[0].id; state.duelB = state.players[1].id; state.duelSource = 'Top Scorers';
    }
  }

  function renderDuel() {
    ensureDuel();
    const a = state.byId.get(state.duelA);
    const b = state.byId.get(state.duelB);
    if (!a || !b) return;
    renderFighter('a', a);
    renderFighter('b', b);
    $('duel-source').textContent = state.duelSource || 'Player Comparison';
    $('leg-a').textContent = a.web_name;
    $('leg-b').textContent = b.web_name;
    renderTug(a, b);
    if (!duelRadar && window.FplViz) duelRadar = window.FplViz.createRadar($('duel-radar'), { axes: RADAR_AXES, label: 'Duel radar overlay' });
    if (duelRadar) duelRadar.update(radarVals(a), radarVals(b));
    renderDuelChips(a);
  }

  function radarVals(p) {
    const pl = p.pillars || {};
    const pc = p.percentiles || {};
    return [num(pl.attacking_threat), num(pl.creativity_index), num(pl.value_form_index), num(pl.fixture_solidity_index), num(pc.bps_p90), num(pc.ppg)];
  }

  function renderFighter(side, p) {
    const root = $('duel-' + side);
    setVar(root, '--f-rgb', rgbStr(clubRgb(p.club_short)));
    renderPhoto($('duel-' + side + '-photo'), p);
    $('duel-' + side + '-name').textContent = p.web_name;
    $('duel-' + side + '-meta').textContent = p.club + ' · ' + p.pos + ' · ' + fmtPrice(p.price) + ' · ' + p.tsb.toFixed(1) + '%';
    applyStamp($('duel-' + side + '-stamp'), p.nailed_status, p.l5_avg_min);
    fixStrip($('duel-' + side + '-fix'), p.next_5);
    if (root.dataset.pid !== String(p.id)) {
      root.dataset.pid = String(p.id);
      retrigger(root, 'is-swap');
    }
  }

  function fixStrip(host, fx) {
    host.textContent = '';
    fx.slice(0, 5).forEach((f) => {
      const s = el('span', 'fx ' + fdrClass(f.fdr));
      s.title = 'GW' + num(f.gw) + ' · FDR ' + num(f.fdr, 3);
      s.append(el('b', null, f.opp || 'TBD'), el('small', null, f.home ? 'H' : 'A'));
      host.appendChild(s);
    });
  }

  function renderTug(a, b) {
    const host = $('duel-tug');
    if (host.childElementCount !== DUEL_METRICS.length) {
      host.textContent = '';
      DUEL_METRICS.forEach((m) => {
        const row = el('div', 'tug-row');
        const track = el('span', 'tug-track');
        track.append(el('i', 'tug-fill fill-a'), el('i', 'tug-fill fill-b'), el('span', 'tug-knot'));
        row.append(el('span', 'tug-val tug-a num'), el('span', 'tug-lbl', m.label), el('span', 'tug-val tug-b num'), track);
        host.appendChild(row);
      });
    }
    DUEL_METRICS.forEach((m, i) => {
      const row = host.children[i];
      const va = num(m.get(a));
      const vb = num(m.get(b));
      let wa;
      let wb;
      if (m.lower) {
        const lo = Math.min(va, vb);
        wa = va > 0 ? lo / va : 1;
        wb = vb > 0 ? lo / vb : 1;
      } else {
        const hi = Math.max(va, vb, 1e-9);
        wa = Math.max(0, va) / hi;
        wb = Math.max(0, vb) / hi;
      }
      const share = wa + wb > 0 ? wa / (wa + wb) : 0.5;
      row.querySelector('.tug-a').textContent = m.fmt(va, a);
      row.querySelector('.tug-b').textContent = m.fmt(vb, b);
      row.classList.toggle('a-wins', wa > wb + 1e-6);
      row.classList.toggle('b-wins', wb > wa + 1e-6);
      setVar(row.querySelector('.fill-a'), '--w', wa.toFixed(3));
      setVar(row.querySelector('.fill-b'), '--w', wb.toFixed(3));
      setVar(row.querySelector('.tug-knot'), '--k', (0.5 - share).toFixed(3));
    });
  }

  function renderDuelChips(a) {
    const ca = $('duel-a-chips');
    const cb = $('duel-b-chips');
    ca.textContent = '';
    cb.textContent = '';
    const seen = new Set();
    const aOpts = [];
    const spot = activePlayer();
    if (spot) aOpts.push({ p: spot, tag: 'Active' });
    state.cap.top.slice(0, 3).forEach((c, i) => {
      const p = state.byId.get(Number(c.id));
      if (p) aOpts.push({ p, tag: 'C#' + (i + 1) });
    });
    aOpts.forEach(({ p, tag }) => {
      if (seen.has(p.id)) return;
      seen.add(p.id);
      ca.appendChild(btn('chip' + (p.id === state.duelA ? ' is-on' : ''), tag + ' · ' + p.web_name, { 'data-side': 'a', 'data-id': p.id }));
    });
    ca.appendChild(btn('chip chip-search', 'Search', { 'data-side': 'a', 'data-pick': '1' }));
    replList(a, 'similar').forEach(({ pl }, i) => {
      cb.appendChild(btn('chip' + (pl.id === state.duelB ? ' is-on' : ''), 'R#' + (i + 1) + ' · ' + pl.web_name, { 'data-side': 'b', 'data-id': pl.id }));
    });
    cb.appendChild(btn('chip chip-search', 'Search', { 'data-side': 'b', 'data-pick': '1' }));
  }

  function duelPreset(kind) {
    if (kind === 'spot') {
      const a = activePlayer();
      const r = replList(a, 'similar')[0];
      if (a && r) openDuel(a.id, r.pl.id, 'Active vs #1 Replacement');
    } else if (kind === 'cap') {
      const t = state.cap.top;
      if (t[0] && t[1]) openDuel(t[0].id, t[1].id, 'Captain #1 vs #2');
    } else if (kind === 'mkt') {
      const r = state.radar.risers[0];
      const f = state.radar.fallers[0];
      if (r && f) openDuel(r.id, f.id, 'Top Riser vs Top Faller');
    }
  }

  /* =====================================================================
   *  SCENE 05 — UNIVERSE / RADAR / PER-90
   * ===================================================================== */
  function ensureUniverse() {
    if (uni || !window.FplViz) return;
    uni = window.FplViz.createUniverse($('uni-host'), {
      onSelect: (id) => {
        if (setActive(id)) {
          const p = activePlayer();
          toast(p.web_name + ' selected');
        }
      },
      getReplacements: (id) => replIds(state.byId.get(Number(id))),
      describe: (id) => {
        const p = state.byId.get(Number(id));
        return p ? { name: p.web_name, meta: p.club_short + ' · ' + p.pos + ' · ' + fmtPrice(p.price) + ' · ' + p.total_points + ' pts' } : null;
      },
    });
    uni.setData(state.players);
    uni.setIso(state.uniIso);
    const a = activePlayer();
    if (a) uni.setActive(a.id, replIds(a));
    if (isFiltering()) uni.setFilter(new Set(state.filtered.map((p) => p.id)));
  }

  function populateDbClubs() {
    if (state.dbClubsBuilt) return;
    const sel = $('db-club');
    if (!sel) return;
    state.dbClubsBuilt = true;
    const clubs = new Map();
    state.players.forEach((p) => { if (p.club_short && !clubs.has(p.club_short)) clubs.set(p.club_short, p.club); });
    const frag = document.createDocumentFragment();
    Array.from(clubs.entries()).sort((a, b) => a[1].localeCompare(b[1])).forEach(([short, name]) => {
      const o = document.createElement('option');
      o.value = short;
      o.textContent = name + ' (' + short + ')';
      frag.appendChild(o);
    });
    sel.appendChild(frag);
  }

  function renderPlayerDatabase() {
    populateDbClubs();
    syncSeg($('db-pos'), 'data-dbpos', state.dbPos);
    const qInput = $('db-search');
    const q = qInput ? safeInputQuery(qInput.value) : '';
    const list = state.players.filter((p) => {
      if (state.dbPos !== 'ALL' && p.pos !== state.dbPos) return false;
      if (state.dbClub !== 'ALL' && p.club_short !== state.dbClub) return false;
      if (q && !(p.web_name + ' ' + p.name + ' ' + p.club + ' ' + p.club_short).toLowerCase().includes(q)) return false;
      return true;
    });

    const sortKey = state.dbSort;
    list.sort((a, b) => {
      if (sortKey === 'xp') return playerNextXp(b) - playerNextXp(a) || b.total_points - a.total_points;
      if (sortKey === 'form') return b.form - a.form || b.total_points - a.total_points;
      if (sortKey === 'price') return b.price - a.price || b.total_points - a.total_points;
      if (sortKey === 'tsb') return b.tsb - a.tsb || b.total_points - a.total_points;
      if (sortKey === 'xgi') return b.xgi - a.xgi || b.total_points - a.total_points;
      if (sortKey === 'min') return b.l5_avg_min - a.l5_avg_min || b.total_points - a.total_points;
      return b.total_points - a.total_points || playerNextXp(b) - playerNextXp(a);
    });

    const countEl = $('db-count');
    if (countEl) countEl.textContent = list.length + ' player' + (list.length === 1 ? '' : 's');

    const tbody = $('db-tbody');
    if (!tbody) return;
    tbody.textContent = '';
    const shown = list.slice(0, MAX_RENDER_ROWS);
    if (!shown.length) {
      const tr = document.createElement('tr');
      const td = el('td', 'db-empty dim', 'No players match the selected database filters.');
      td.colSpan = 11;
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    const frag = document.createDocumentFragment();
    shown.forEach((p) => {
      const tr = document.createElement('tr');
      tr.className = 'db-row' + (p.id === state.activeId ? ' is-active' : '');
      tr.dataset.dbId = String(p.id);

      const tdName = el('td', 'db-player');
      const nameBtn = btn('db-name-btn', null, { 'data-db-id': p.id });
      nameBtn.append(
        nameWithRisk('strong', 'db-pname', p.web_name, p),
        el('span', 'db-pmeta num', p.club_short + ' · ' + p.pos),
      );
      tdName.appendChild(nameBtn);

      const stInfo = nailedInfo(p.nailed_status);
      const tdSt = document.createElement('td');
      tdSt.appendChild(el('span', 'db-status ' + stInfo.cls, p.nailed_status === 'rotation' ? 'ROTATION' : stInfo.text));

      const tdFx = el('td', 'db-fx');
      p.next_5.slice(0, 3).forEach((f) => {
        tdFx.appendChild(el('span', 'fx fx-xs num ' + fdrClass(f.fdr), (f.opp || 'TBD') + (f.home ? '(H)' : '(A)')));
      });

      const tdAct = document.createElement('td');
      tdAct.appendChild(btn('btn btn-secondary btn-xs', 'Compare', { 'data-db-cmp': p.id }));

      tr.append(
        tdName,
        el('td', 'num', fmtPrice(p.price)),
        el('td', 'num db-strong', String(Math.round(p.total_points))),
        el('td', 'num db-xp', playerNextXp(p).toFixed(1)),
        el('td', 'num', p.form.toFixed(1)),
        el('td', 'num', p.tsb.toFixed(1) + '%'),
        el('td', 'num', p.xgi.toFixed(2)),
        el('td', 'num', Math.round(p.l5_avg_min) + 'm'),
        tdSt,
        tdFx,
        tdAct,
      );
      frag.appendChild(tr);
    });
    tbody.appendChild(frag);
  }

  function renderLab() {
    const lab = $('lab');
    lab.dataset.mode = state.labMode;
    syncSeg($('lab-seg'), 'data-lab', state.labMode);
    syncSeg($('uni-dim-seg'), 'data-dim', state.uniIso ? '3d' : '2d');
    $('uni-dim-seg').hidden = state.labMode !== 'universe';
    const a = activePlayer();
    if (state.labMode === 'table') {
      $('lab-player').textContent = state.players.length + ' Premier League Players · Season & Next-GW Metrics';
      renderPlayerDatabase();
      return;
    }
    if (!a || !window.FplViz) return;
    const cmp = replList(a, 'similar')[0];
    const b = cmp ? cmp.pl : null;
    $('lab-player').textContent = a.web_name + (b ? ' vs ' + b.web_name : '');
    if (state.labMode === 'radar') {
      if (!labRadar) labRadar = window.FplViz.createRadar($('lab-radar'), { axes: RADAR_AXES, label: 'Player radar' });
      labRadar.update(radarVals(a), b ? radarVals(b) : null);
      const leg = $('lab-legend');
      leg.textContent = '';
      const mk = (cls, p, tag) => {
        const row = el('div', 'll-row ' + cls);
        row.append(el('i', 'll-sq'), el('b', null, p.web_name), el('span', 'micro', tag));
        return row;
      };
      leg.appendChild(mk('ll-a', a, 'Active player'));
      if (b) leg.appendChild(mk('ll-b', b, 'Top replacement · ' + num(cmp.r.score).toFixed(1) + '% match'));
      RADAR_AXES.forEach((ax, i) => {
        const row = el('div', 'll-stat');
        const va = radarVals(a)[i];
        row.append(el('span', null, ax.label), el('b', 'num', String(Math.round(va))), el('span', 'num dim', b ? String(Math.round(radarVals(b)[i])) : '—'));
        leg.appendChild(row);
      });
    } else if (state.labMode === 'per90') {
      if (!labP90) labP90 = window.FplViz.createPer90($('lab-per90'));
      labP90.update(a, b, arr(state.meta.metrics));
    } else {
      ensureUniverse();
      if (uni) uni.setIso(state.uniIso);
    }
  }

  /* =====================================================================
   *  SCENE 06 — SQUAD LAB, MY SQUAD, AUTO-SUBS, THREAT/SHIELD & WHAT-IF
   * ===================================================================== */
  const POS_QUOTA = Object.freeze({ GKP: 2, DEF: 5, MID: 5, FWD: 3 });

  function parseValidId(raw, playersById) {
    if (typeof raw === 'number') {
      if (!Number.isInteger(raw) || raw <= 0 || raw > 9999) return null;
      return playersById.has(raw) ? raw : null;
    }
    if (typeof raw !== 'string' || !/^\d{1,4}$/.test(raw)) return null;
    const id = Number.parseInt(raw, 10);
    if (!Number.isInteger(id) || id <= 0 || id > 9999) return null;
    return playersById.has(id) ? id : null;
  }

  function validateSquadParts(rawStarters, rawBench, rawCap, rawVice, playersById) {
    if (!Array.isArray(rawStarters) || !playersById) return null;
    const benchIn = Array.isArray(rawBench) ? rawBench : [];
    const seen = new Set();
    const pIds = [];
    for (let i = 0; i < rawStarters.length; i++) {
      const id = parseValidId(rawStarters[i], playersById);
      if (id === null || seen.has(id)) continue;
      seen.add(id);
      pIds.push(id);
    }
    const bIds = [];
    for (let i = 0; i < benchIn.length; i++) {
      const id = parseValidId(benchIn[i], playersById);
      if (id === null || seen.has(id)) continue;
      seen.add(id);
      bIds.push(id);
    }
    const total = pIds.length + bIds.length;
    if (total < 1 || total > 15) return null;

    let starters = pIds;
    let bench = bIds;
    if (bench.length === 0 && pIds.length > 11) {
      starters = pIds.slice(0, 11);
      bench = pIds.slice(11, 15);
    } else if (starters.length > 11 || bench.length > 4) {
      return null;
    }
    if (!starters.length) return null;

    const cParsed = parseValidId(rawCap, playersById);
    const vParsed = parseValidId(rawVice, playersById);
    const captainId = cParsed !== null && starters.includes(cParsed) ? cParsed : starters[0];
    let viceId = vParsed !== null && starters.includes(vParsed) && vParsed !== captainId ? vParsed : null;
    if (viceId === null) {
      viceId = starters.find((id) => id !== captainId) || captainId;
    }
    return { starters, bench, captainId, viceId };
  }

  function applyParsedSquad(parsed) {
    if (!parsed) return false;
    state.squad = parsed;
    state.editingSquad = false;
    state.builderPicks = parsed.starters.concat(parsed.bench);
    state.selectedTileId = null;
    state.swapSourceId = null;
    state.simEvents = [];
    saveSquad();
    renderLiveHub();
    return true;
  }

  function buildSquadFromPicks(picks, capId, viceId) {
    const valid = arr(picks).map((v) => parseValidId(v, state.byId)).filter((id) => id !== null);
    const unique = Array.from(new Set(valid));
    if (unique.length < 15) return null;
    const fifteen = unique.slice(0, 15);
    const byPos = { GKP: [], DEF: [], MID: [], FWD: [] };
    fifteen.forEach((id) => { byPos[state.byId.get(id).pos].push(id); });
    if (byPos.GKP.length !== 2 || byPos.DEF.length !== 5 || byPos.MID.length !== 5 || byPos.FWD.length !== 3) {
      return validateSquadParts(fifteen.slice(0, 11), fifteen.slice(11, 15), capId, viceId, state.byId);
    }
    const starters = [byPos.GKP[0]].concat(byPos.DEF.slice(0, 3), byPos.MID.slice(0, 4), byPos.FWD.slice(0, 3));
    const bench = [byPos.GKP[1], byPos.DEF[3], byPos.MID[4], byPos.DEF[4]];
    return validateSquadParts(starters, bench, capId, viceId, state.byId);
  }

  function loadSquad() {
    try {
      const rawText = window.localStorage.getItem(SQUAD_KEY);
      if (rawText) {
        const raw = JSON.parse(rawText);
        if (raw && typeof raw === 'object' && Array.isArray(raw.starters) && Array.isArray(raw.bench)) {
          const valid = validateSquadParts(raw.starters, raw.bench, raw.captainId, raw.viceId, state.byId);
          if (valid) {
            state.squad = valid;
            return;
          }
        }
      }
    } catch (_) { /* storage unavailable or corrupted */ }

    if (state.prefillSquad && Array.isArray(state.prefillSquad.picks)) {
      state.squad = buildSquadFromPicks(state.prefillSquad.picks, state.prefillSquad.captain_id, state.prefillSquad.vice_id);
      return;
    }
    state.squad = null;
  }

  function saveSquad() {
    if (!state.squad) return;
    try { window.localStorage.setItem(SQUAD_KEY, JSON.stringify(state.squad)); } catch (_) { /* storage blocked */ }
  }

  function resolveLatestFinishedGw() {
    const m = state.meta || {};
    const candidates = [
      m.last_finished_gw,
      m.current_gw,
      state.liveGw ? state.liveGw.gw : null,
      Number.isFinite(Number(m.next_gw)) ? Math.max(1, Number(m.next_gw) - 1) : null,
    ];
    for (let i = 0; i < candidates.length; i++) {
      const n = Number(candidates[i]);
      if (Number.isInteger(n) && n >= 1 && n <= 38) return n;
    }
    return 1;
  }

  function setFplSyncStatus(msg, kind) {
    const elStatus = $('sq-fpl-status');
    if (!elStatus) return;
    elStatus.classList.remove('is-err', 'is-ok');
    if (!msg) {
      elStatus.textContent = '';
      elStatus.hidden = true;
      return;
    }
    elStatus.textContent = msg;
    if (kind === 'err') elStatus.classList.add('is-err');
    else if (kind === 'ok') elStatus.classList.add('is-ok');
    elStatus.hidden = false;
  }

  function sanitizeLeagues(raw) {
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const priv = [];
    const glob = [];
    for (let i = 0; i < raw.length; i++) {
      const it = raw[i];
      if (!it || typeof it !== 'object') continue;
      const id = Number(it.id);
      if (!Number.isInteger(id) || id < 1 || id > 999999999 || seen.has(id)) continue;
      if (typeof it.name !== 'string') continue;
      const name = it.name.replace(LEAGUE_STRIP_RE, '').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
      if (!name) continue;
      const rank = Number.isInteger(it.rank) && it.rank >= 1 ? it.rank : null;
      const lastRank = Number.isInteger(it.last_rank) && it.last_rank >= 1 ? it.last_rank : null;
      const leagueType = it.league_type === 's' ? 's' : 'x';
      seen.add(id);
      const entry = { id, name, rank, last_rank: lastRank, league_type: leagueType };
      if (leagueType === 'x') priv.push(entry);
      else glob.push(entry);
    }
    return priv.concat(glob).slice(0, 25);
  }

  function loadLeagues() {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(LEAGUES_KEY) || '[]');
      state.leagues = sanitizeLeagues(parsed);
    } catch (_) {
      state.leagues = [];
    }
  }

  function saveLeagues() {
    try {
      window.localStorage.setItem(LEAGUES_KEY, JSON.stringify(state.leagues));
    } catch (_) { /* storage blocked */ }
  }

  async function importSquadByFplId() {
    if (state.fplSyncBusy) return;
    const inp = $('sq-fpl-id');
    const loadBtn = $('sq-fpl-load');
    const raw = inp ? inp.value.trim() : '';

    if (!FPL_ENTRY_ID_RE.test(raw)) {
      setFplSyncStatus('Enter a valid numeric FPL Team ID.', 'err');
      return;
    }

    const now = Date.now();
    if (now - state.fplSyncLastAt < SQUAD_SYNC_COOLDOWN_MS) {
      setFplSyncStatus('Sync limit reached. Please try again in a minute.', 'err');
      return;
    }

    const gw = resolveLatestFinishedGw();
    state.fplSyncLastAt = now;
    state.fplSyncBusy = true;
    if (loadBtn) {
      loadBtn.disabled = true;
      loadBtn.textContent = 'Loading...';
    }
    setFplSyncStatus('', null);

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), SQUAD_SYNC_TIMEOUT_MS);

    try {
      const res = await fetch(SQUAD_PROXY_ORIGIN + '/api/squad?id=' + raw + '&gw=' + gw, {
        method: 'GET',
        mode: 'cors',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });

      if (res.status === 404) {
        setFplSyncStatus('Squad not found for GW ' + gw + '. Check your FPL Team ID.', 'err');
        return;
      }
      if (res.status === 403 || res.status === 429) {
        setFplSyncStatus('Sync limit reached. Please try again in a minute.', 'err');
        return;
      }
      if (!res.ok) {
        setFplSyncStatus('Unable to fetch squad right now. Try again shortly.', 'err');
        return;
      }

      let payload = null;
      try {
        payload = await res.json();
      } catch (_) {
        payload = null;
      }

      if (!payload || !Array.isArray(payload.picks) || payload.picks.length < 1 || payload.picks.length > 15) {
        setFplSyncStatus('Unable to fetch squad right now. Try again shortly.', 'err');
        return;
      }

      const seenElements = new Set();
      const seenPositions = new Set();
      let hasCaptain = false;
      let hasVice = false;
      const validPicks = [];

      for (let i = 0; i < payload.picks.length; i++) {
        const item = payload.picks[i];
        if (!item || typeof item !== 'object') continue;
        const elemId = item.element;
        const pos = item.position;
        if (
          !Number.isInteger(elemId) || !state.byId.has(elemId) ||
          !Number.isInteger(pos) || pos < 1 || pos > 15 ||
          seenElements.has(elemId) ||
          seenPositions.has(pos)
        ) {
          continue;
        }
        const isCap = item.is_captain === true && !hasCaptain;
        const isVice = !isCap && item.is_vice_captain === true && !hasVice;
        if (isCap) hasCaptain = true;
        if (isVice) hasVice = true;
        seenElements.add(elemId);
        seenPositions.add(pos);
        validPicks.push({ element: elemId, position: pos, is_captain: isCap, is_vice_captain: isVice });
      }

      if (!validPicks.length) {
        setFplSyncStatus('Unable to fetch squad right now. Try again shortly.', 'err');
        return;
      }

      validPicks.sort((a, b) => a.position - b.position);
      const rawStarters = [];
      const rawBench = [];
      let rawCap = null;
      let rawVice = null;

      for (let i = 0; i < validPicks.length; i++) {
        const pk = validPicks[i];
        if (pk.position <= 11) rawStarters.push(pk.element);
        else rawBench.push(pk.element);
        if (pk.is_captain) rawCap = pk.element;
        if (pk.is_vice_captain) rawVice = pk.element;
      }

      const validated = validateSquadParts(rawStarters, rawBench, rawCap, rawVice, state.byId);
      if (!validated) {
        setFplSyncStatus('Unable to fetch squad right now. Try again shortly.', 'err');
        return;
      }

      const prevRects = capturePitchRects();
      applyParsedSquad(validated);
      playPitchFlip(prevRects, { freshLoad: !prevRects || prevRects.size === 0 });
      const rawBank = payload.bank !== undefined && payload.bank !== null
        ? payload.bank
        : (payload.entry_history && payload.entry_history.bank !== undefined ? payload.entry_history.bank : null);
      if (rawBank !== null && Number.isFinite(Number(rawBank))) {
        const nb = Number(rawBank);
        const tenths = Number.isInteger(nb) && nb >= 0 && nb <= 500 ? nb : Math.round(nb * 10);
        state.bankTenths = clamp(tenths, 0, 500);
        const bankInp = $('bt-bank');
        if (bankInp) bankInp.value = (state.bankTenths / 10).toFixed(1);
      }
      state.leagues = sanitizeLeagues(payload.leagues);
      saveLeagues();
      renderMyLeagues();
      renderMyPriceAlerts();
      const validCount = validated.starters.length + validated.bench.length;
      setFplSyncStatus('Imported ' + validCount + ' players from GW ' + gw + '.', 'ok');
      toast('Squad imported');
    } catch (_) {
      setFplSyncStatus('Unable to fetch squad right now. Try again shortly.', 'err');
    } finally {
      window.clearTimeout(timer);
      state.fplSyncBusy = false;
      if (loadBtn) {
        loadBtn.disabled = false;
        loadBtn.textContent = 'Load Squad';
      }
    }
  }

  function loadTemplateSquad() {
    const byPos = { GKP: [], DEF: [], MID: [], FWD: [] };
    const sorted = state.players.slice().sort((a, b) => b.tsb - a.tsb || b.total_points - a.total_points);
    sorted.forEach((p) => {
      if (byPos[p.pos].length < POS_QUOTA[p.pos]) byPos[p.pos].push(p.id);
    });
    const all = [].concat(byPos.GKP, byPos.DEF, byPos.MID, byPos.FWD);
    if (all.length < 15) { toast('Not enough players to build template squad'); return; }
    const starters = [byPos.GKP[0]].concat(byPos.DEF.slice(0, 3), byPos.MID.slice(0, 4), byPos.FWD.slice(0, 3));
    const bench = [byPos.GKP[1], byPos.DEF[3], byPos.MID[4], byPos.DEF[4]];
    const byTsb = starters.slice().sort((a, b) => state.byId.get(b).tsb - state.byId.get(a).tsb);
    state.squad = { starters, bench, captainId: byTsb[0], viceId: byTsb[1] };
    state.editingSquad = false;
    state.selectedTileId = null;
    state.swapSourceId = null;
    state.simEvents = [];
    const prevRects = capturePitchRects();
    saveSquad();
    renderLiveHub();
    playPitchFlip(prevRects, { freshLoad: true });
    toast('Loaded template 15-man squad');
  }

  function playerLivePts(p) {
    const ls = p.live_gw_stats;
    const base = ls.pts;
    const pb = ls.prov_bonus;
    if (state.includeProvBonus) return ls.bonus_finalized ? base : base + pb;
    return ls.bonus_finalized ? Math.max(0, base - pb) : base;
  }

  function simDeltaForPlayer(id) {
    const n = Number(id);
    return state.simEvents.reduce((acc, ev) => (ev.id === n ? acc + ev.pts : acc), 0);
  }

  function validOutfieldFormation(ids) {
    let gkp = 0;
    let def = 0;
    let fwd = 0;
    ids.forEach((id) => {
      const p = state.byId.get(id);
      if (!p) return;
      if (p.pos === 'GKP') gkp += 1;
      else if (p.pos === 'DEF') def += 1;
      else if (p.pos === 'FWD') fwd += 1;
    });
    return gkp === 1 && def >= 3 && fwd >= 1;
  }

  function evaluateSquad() {
    const sq = state.squad;
    if (!sq) return null;
    const active = sq.starters.slice();
    const subbedOff = new Set();
    const subbedIn = new Set();
    const usedBench = new Set();

    const needsSub = (id) => {
      const p = state.byId.get(id);
      return !!p && p.live_gw_stats.min === 0 && p.live_gw_stats.match_finished;
    };
    const canSubIn = (id) => {
      const p = state.byId.get(id);
      return !!p && p.live_gw_stats.min > 0 && !usedBench.has(id);
    };

    // 1. GKP auto-sub
    const gkIdx = active.findIndex((id) => state.byId.get(id) && state.byId.get(id).pos === 'GKP');
    if (gkIdx >= 0 && needsSub(active[gkIdx])) {
      const bGk = sq.bench.find((id) => state.byId.get(id) && state.byId.get(id).pos === 'GKP' && canSubIn(id));
      if (bGk) {
        subbedOff.add(active[gkIdx]);
        active[gkIdx] = bGk;
        subbedIn.add(bGk);
        usedBench.add(bGk);
      }
    }

    // 2. Outfield auto-subs respecting bench priority & valid FPL formation (>=3 DEF, >=1 FWD)
    for (let i = 0; i < active.length; i++) {
      const sId = active[i];
      const sp = state.byId.get(sId);
      if (!sp || sp.pos === 'GKP' || !needsSub(sId)) continue;
      for (let j = 0; j < sq.bench.length; j++) {
        const bId = sq.bench[j];
        const bp = state.byId.get(bId);
        if (!bp || bp.pos === 'GKP' || !canSubIn(bId)) continue;
        const cand = active.slice();
        cand[i] = bId;
        if (validOutfieldFormation(cand)) {
          subbedOff.add(sId);
          active[i] = bId;
          subbedIn.add(bId);
          usedBench.add(bId);
          break;
        }
      }
    }

    // 3. Captaincy fallback to Vice-Captain
    let effectiveCapId = sq.captainId;
    let vicePromoted = false;
    if (needsSub(sq.captainId) || subbedOff.has(sq.captainId)) {
      const vp = state.byId.get(sq.viceId);
      if (vp && active.includes(sq.viceId) && vp.live_gw_stats.min > 0) {
        effectiveCapId = sq.viceId;
        vicePromoted = true;
      }
    }

    let baseTotal = 0;
    let simTotal = 0;
    const ownMap = new Map();
    active.forEach((id) => {
      const p = state.byId.get(id);
      if (!p) return;
      const mult = id === effectiveCapId ? 2 : 1;
      ownMap.set(id, mult * 100);
      const liveP = playerLivePts(p);
      baseTotal += liveP * mult;
      simTotal += (liveP + simDeltaForPlayer(id)) * mult;
    });

    return {
      active, subbedOff, subbedIn, effectiveCapId, vicePromoted,
      baseTotal, simTotal, autoSubCount: subbedIn.size, ownMap,
    };
  }

  function renderSquadReadiness() {
    const box = $('sq-readiness');
    const lbl = $('sq-ready-lbl');
    const pctEl = $('sq-ready-pct');
    const fill = $('sq-prog-fill');
    if (!box || !lbl || !pctEl || !fill) return;
    let count = 0;
    let hasCap = false;
    if (state.editingSquad) {
      count = state.builderPicks.length;
      hasCap = !!(state.squad && state.squad.captainId);
    } else if (state.squad) {
      count = state.squad.starters.length + state.squad.bench.length;
      hasCap = !!(state.squad.captainId && state.squad.starters.includes(state.squad.captainId));
    } else {
      count = state.builderPicks.length;
    }
    const clamped = clamp(count, 0, 15);
    const ratio = clamped / 15;
    const isReady = clamped === 15 && hasCap && !state.editingSquad;
    box.classList.toggle('is-ready', isReady);
    if (isReady) {
      lbl.textContent = '15 / 15 Squad Ready';
    } else if (clamped === 15 && !hasCap) {
      lbl.textContent = '15 / 15 Players · Pick Captain';
    } else if (clamped > 0) {
      lbl.textContent = clamped + ' / 15 Players · ' + (hasCap ? 'Complete Squad' : 'Pick Captain');
    } else {
      lbl.textContent = '0 / 15 Players · Build or Load Template Squad';
    }
    pctEl.textContent = Math.round(ratio * 100) + '%';
    setVar(fill, '--prog', ratio.toFixed(3));
  }

  function renderLiveHub() {
    const lg = state.liveGw;
    $('live-kicker').textContent = 'Gameweek ' + (lg.gw || state.meta.current_gw || '—') + (lg.finished ? ' · Final Points' : ' · Live Points') + ' & Effective Ownership';
    const provBtn = $('live-prov-toggle');
    provBtn.classList.toggle('is-on', state.includeProvBonus);
    provBtn.setAttribute('aria-pressed', state.includeProvBonus ? 'true' : 'false');

    $('live-safety').textContent = lg.average_score + ' pts';
    $('live-high').textContent = 'Highest ' + lg.highest_score + ' pts';

    const showBuilder = !state.squad || state.editingSquad;
    $('sq-builder').hidden = !showBuilder;
    $('live-main').hidden = !state.squad;
    $('live-edit-btn').textContent = state.editingSquad ? 'Close Editor' : 'Edit Squad';
    $('live-edit-btn').disabled = !state.squad;

    const evalRes = evaluateSquad();
    const arrow = $('live-arrow');
    arrow.classList.remove('is-green', 'is-red');
    if (evalRes) {
      const simDiff = evalRes.simTotal - evalRes.baseTotal;
      const myScoreEl = $('live-my-score');
      const prevScore = myScoreEl.dataset.odoVal !== undefined ? num(myScoreEl.dataset.odoVal, evalRes.simTotal) : (reduced() ? evalRes.simTotal : 0);
      animateNumber(myScoreEl, prevScore, evalRes.simTotal, { duration: 440, decimals: 0, suffix: ' pts' });
      $('live-score-sub').textContent = (state.includeProvBonus ? 'Incl. prov. bonus' : 'Excl. bonus')
        + (simDiff !== 0 ? ' · Sim ' + (simDiff > 0 ? '+' : '') + simDiff : '');
      const diff = evalRes.simTotal - lg.average_score;
      const prevDiff = arrow.dataset.odoVal !== undefined ? num(arrow.dataset.odoVal, diff) : (reduced() ? diff : 0);
      if (diff > 0) arrow.classList.add('is-green');
      else if (diff < 0) arrow.classList.add('is-red');
      animateNumber(arrow, prevDiff, diff, {
        duration: 420,
        formatter: (v) => {
          const r = Math.round(v);
          if (r > 0) return '+' + r + ' vs Safety (Green)';
          if (r < 0) return r + ' vs Safety (Red)';
          return '0 vs Safety (Even)';
        },
      });
      $('live-autosubs').textContent = evalRes.autoSubCount + ' Auto-Sub' + (evalRes.autoSubCount === 1 ? '' : 's') + ' Applied'
        + (evalRes.vicePromoted ? ' · VC → C' : '');
      renderSquadPitch(evalRes);
      renderBestXi();
      renderThreatShield(evalRes);
    } else {
      const myScoreEl = $('live-my-score');
      delete myScoreEl.dataset.odoVal;
      myScoreEl.textContent = '—';
      delete arrow.dataset.odoVal;
      $('live-score-sub').textContent = 'Build or load a squad';
      arrow.textContent = 'NO SQUAD';
      $('live-autosubs').textContent = '0 Auto-Subs Applied';
    }

    if (showBuilder) renderSquadBuilder();
    renderSquadReadiness();
    renderMyLeagues();
    renderBudgetTransfers();
    renderChipAdvisor();
    renderWhatIfSelect(evalRes);
    renderWhatIfSummary(evalRes);
    renderMatchCenter();
  }

  function renderSquadBuilder() {
    if (!state.builderPicks.length && state.squad) {
      state.builderPicks = state.squad.starters.concat(state.squad.bench);
    }
    const picks = state.builderPicks;
    const c = { GKP: 0, DEF: 0, MID: 0, FWD: 0 };
    picks.forEach((id) => { const p = state.byId.get(id); if (p) c[p.pos] += 1; });
    $('sqb-counts').textContent = 'GKP ' + c.GKP + '/2 · DEF ' + c.DEF + '/5 · MID ' + c.MID + '/5 · FWD ' + c.FWD + '/3 · Total ' + picks.length + '/15';
    $('sqb-done').hidden = !state.squad;
    syncSeg($('sqb-pos'), 'data-bpos', state.builderPos);

    const q = safeInputQuery($('sqb-search').value);
    const list = state.players
      .filter((p) => (state.builderPos === 'ALL' || p.pos === state.builderPos)
        && (!q || (p.web_name + ' ' + p.name + ' ' + p.club + ' ' + p.club_short).toLowerCase().includes(q)))
      .slice(0, 48);

    const host = $('sqb-list');
    host.textContent = '';
    const pickSet = new Set(picks);
    const frag = document.createDocumentFragment();
    list.forEach((p) => {
      const picked = pickSet.has(p.id);
      const li = el('li');
      const b = btn('sqb-row' + (picked ? ' is-picked' : ''), null, { 'data-bid': p.id });
      const info = el('span', 'sqb-info');
      info.append(
        el('strong', 'sqb-name', p.web_name),
        el('span', 'sqb-meta num', p.club_short + ' · ' + p.pos + ' · ' + fmtPrice(p.price) + ' · ' + p.tsb.toFixed(1) + '%'),
      );
      b.append(photoBox('sqb-photo', p), info, el('span', 'sqb-tag', picked ? 'IN SQUAD' : '+ ADD'));
      li.appendChild(b);
      frag.appendChild(li);
    });
    host.appendChild(frag);
    renderSquadReadiness();
  }

  function toggleBuilderPick(id) {
    const n = Number(id);
    const p = state.byId.get(n);
    if (!p) return;
    const idx = state.builderPicks.indexOf(n);
    if (idx >= 0) {
      state.builderPicks.splice(idx, 1);
      renderSquadBuilder();
      return;
    }
    const posCount = state.builderPicks.filter((pid) => state.byId.get(pid) && state.byId.get(pid).pos === p.pos).length;
    if (posCount >= POS_QUOTA[p.pos]) {
      toast('Max ' + POS_QUOTA[p.pos] + ' ' + p.pos + ' players reached');
      return;
    }
    state.builderPicks.push(n);
    if (state.builderPicks.length === 15) {
      const sq = buildSquadFromPicks(state.builderPicks, state.squad ? state.squad.captainId : null, state.squad ? state.squad.viceId : null);
      if (sq) {
        state.squad = sq;
        state.editingSquad = false;
        saveSquad();
        renderLiveHub();
        toast('15-man squad saved');
        return;
      }
    }
    renderSquadBuilder();
  }

  function buildSquadTile(p, evalRes, isBench, benchIdx) {
    const sq = state.squad;
    const isCap = p.id === evalRes.effectiveCapId;
    const isOrigCap = p.id === sq.captainId;
    const isVice = p.id === sq.viceId;
    const isOff = evalRes.subbedOff.has(p.id);
    const isIn = evalRes.subbedIn.has(p.id);
    const ls = p.live_gw_stats;
    const rawPts = playerLivePts(p) + simDeltaForPlayer(p.id);
    const dispPts = !isBench && isCap ? rawPts * 2 : rawPts;
    const baseXp = playerNextXp(p);
    const dispXp = !isBench && isCap ? baseXp * 2 : baseXp;
    const nextFx = p.next_5[0];
    const fxTxt = nextFx ? fixLabel(nextFx) : 'BGW';
    const fxCls = nextFx ? fdrClass(nextFx.fdr) : 'fdr-3';

    const cls = 'sq-tile'
      + (!isBench && isCap ? ' is-captain' : '')
      + (isBench ? ' is-bench' : '')
      + (state.selectedTileId === p.id ? ' is-sel' : '')
      + (isOff ? ' is-sub-off' : '')
      + (isIn ? ' is-sub-in' : '');
    const tile = btn(cls, null, {
      'data-tid': p.id,
      'data-player-id': p.id,
      'aria-label': p.web_name + ', ' + p.club_short + ' ' + p.pos + ', next ' + fxTxt + ', ' + dispXp.toFixed(1) + ' xP, ' + dispPts + ' live points',
    });

    const head = el('span', 'tok-head');
    head.appendChild(createTokenPortrait(p));

    if (isCap) head.appendChild(el('span', 'tok-badge is-cap', evalRes.vicePromoted ? 'C*' : 'C'));
    else if (isOrigCap) head.appendChild(el('span', 'tok-badge is-vice', 'C'));
    else if (isVice) head.appendChild(el('span', 'tok-badge is-vice', 'V'));
    else if (isOff) head.appendChild(el('span', 'tok-badge is-off', 'OFF'));
    else if (isIn) head.appendChild(el('span', 'tok-badge is-in', 'IN'));
    else if (isBench) head.appendChild(el('span', 'tok-badge is-bnum', 'B' + (benchIdx + 1)));

    const hasProv = ls.prov_bonus > 0 && !ls.bonus_finalized;
    const ptsEl = el('span', 'tok-pts num' + (dispPts >= 8 ? ' is-haul' : '') + (hasProv ? ' is-prov' : ''), String(dispPts));
    if (hasProv) ptsEl.title = 'Includes +' + ls.prov_bonus + ' provisional bonus';
    head.appendChild(ptsEl);

    const risk = minutesRiskReason(p);
    if (risk) {
      const fl = el('span', 'tok-flag');
      fl.title = risk;
      fl.setAttribute('aria-label', risk);
      head.appendChild(fl);
    }

    const plate = el('span', 'tok-plate');
    plate.append(
      el('span', 'tok-name', p.web_name),
      el('span', 'tok-sub num ' + fxCls, fxTxt + ' · ' + dispXp.toFixed(1)),
    );

    tile.append(head, plate);
    return tile;
  }

  function renderSquadPitch(evalRes) {
    const sq = state.squad;
    const pitch = $('sq-pitch');
    pitch.textContent = '';

    const lines = el('div', 'pitch-lines');
    lines.setAttribute('aria-hidden', 'true');
    lines.append(
      el('span', 'pl-box pl-box-top'),
      el('span', 'pl-six pl-six-top'),
      el('span', 'pl-half'),
      el('span', 'pl-circle'),
      el('span', 'pl-spot'),
      el('span', 'pl-six pl-six-bot'),
      el('span', 'pl-box pl-box-bot'),
    );
    pitch.appendChild(lines);

    const grid = el('div', 'pitch-grid');
    const rows = { GKP: [], DEF: [], MID: [], FWD: [] };
    sq.starters.forEach((id) => {
      const p = state.byId.get(id);
      if (p) rows[p.pos].push(p);
    });
    ['GKP', 'DEF', 'MID', 'FWD'].forEach((pos) => {
      if (!rows[pos].length) return;
      const r = el('div', 'pitch-row');
      r.dataset.posRow = pos;
      rows[pos].forEach((p) => r.appendChild(buildSquadTile(p, evalRes, false, -1)));
      grid.appendChild(r);
    });
    pitch.appendChild(grid);

    const bench = $('sq-bench');
    bench.textContent = '';
    sq.bench.forEach((id, i) => {
      const p = state.byId.get(id);
      if (p) bench.appendChild(buildSquadTile(p, evalRes, true, i));
    });

    const bar = $('tile-bar');
    const selP = state.selectedTileId ? state.byId.get(state.selectedTileId) : null;
    if (selP && (sq.starters.includes(selP.id) || sq.bench.includes(selP.id))) {
      bar.hidden = false;
      $('tile-sel-name').textContent = selP.web_name + ' (' + selP.club_short + ' · ' + selP.pos + ')';
      const own = evalRes.ownMap.get(selP.id) || 0;
      const swing1 = (own - selP.tsb) / 100;
      const swing5 = swing1 * 5;
      const s1 = (swing1 >= 0 ? '+' : '') + swing1.toFixed(2);
      const s5 = (swing5 >= 0 ? '+' : '') + swing5.toFixed(2);
      $('tile-eo').textContent = 'Global EO Proxy ' + selP.tsb.toFixed(1) + '% · Yours ' + own + '% · Net Swing: ' + s1 + '/pt (' + s5 + ' per 5pt goal)';
      const inBench = sq.bench.includes(selP.id);
      $('tb-cap').disabled = inBench;
      $('tb-vice').disabled = inBench;
      $('tb-swap').textContent = state.swapSourceId === selP.id ? 'Cancel Swap' : 'Swap';
    } else {
      bar.hidden = true;
    }
    $('swap-hint').hidden = !state.swapSourceId;
  }

  function handleTileClick(id) {
    const n = Number(id);
    if (!state.squad || !state.byId.has(n)) return;
    if (state.swapSourceId !== null) {
      if (state.swapSourceId === n) {
        state.swapSourceId = null;
        renderLiveHub();
        return;
      }
      performSquadSwap(state.swapSourceId, n);
      return;
    }
    state.selectedTileId = state.selectedTileId === n ? null : n;
    renderLiveHub();
  }

  function performSquadSwap(aId, bId) {
    const sq = state.squad;
    const pa = state.byId.get(aId);
    const pb = state.byId.get(bId);
    if (!sq || !pa || !pb) return;
    const aSt = sq.starters.indexOf(aId);
    const bSt = sq.starters.indexOf(bId);
    const aBn = sq.bench.indexOf(aId);
    const bBn = sq.bench.indexOf(bId);

    if (aSt >= 0 && bSt >= 0) {
      state.swapSourceId = null;
      toast('Select a bench player to swap with a starter');
      renderLiveHub();
      return;
    }
    if (aBn >= 0 && bBn >= 0) {
      sq.bench[aBn] = bId;
      sq.bench[bBn] = aId;
    } else {
      const sIdx = aSt >= 0 ? aSt : bSt;
      const bIdx = aBn >= 0 ? aBn : bBn;
      const sPlayer = state.byId.get(sq.starters[sIdx]);
      const bPlayer = state.byId.get(sq.bench[bIdx]);
      if ((sPlayer.pos === 'GKP') !== (bPlayer.pos === 'GKP')) {
        toast('Goalkeepers can only swap with goalkeepers');
        state.swapSourceId = null;
        renderLiveHub();
        return;
      }
      const nextSt = sq.starters.slice();
      nextSt[sIdx] = bPlayer.id;
      if (!validOutfieldFormation(nextSt)) {
        toast('Invalid formation (minimum 3 DEF and 1 FWD required)');
        state.swapSourceId = null;
        renderLiveHub();
        return;
      }
      sq.starters[sIdx] = bPlayer.id;
      sq.bench[bIdx] = sPlayer.id;
      if (sq.captainId === sPlayer.id) sq.captainId = bPlayer.id;
      if (sq.viceId === sPlayer.id) sq.viceId = bPlayer.id;
    }
    const prevRects = capturePitchRects();
    state.swapSourceId = null;
    state.selectedTileId = null;
    saveSquad();
    renderLiveHub();
    playPitchFlip(prevRects);
    toast('Squad updated');
  }

  /* ---- Suggested Best XI Optimizer (Last 5 GWs) & My Leagues ---- */
  function optimizerPlayerL5Score(p) {
    if (!p) return 0;
    if (p.status === 'i' || p.status === 's' || p.status === 'u' || p.status === 'n') return 0;
    const cop = p.chance_of_playing !== null && p.chance_of_playing !== undefined ? Number(p.chance_of_playing) : null;
    if (cop !== null && Number.isFinite(cop) && cop === 0) return 0;
    if (!Array.isArray(p.next_5) || p.next_5.length === 0) return 0;

    let availMult = 1.0;
    if (cop !== null && Number.isFinite(cop) && cop < 100) availMult = clamp(cop / 100, 0, 1);
    else if (p.status === 'd') availMult = 0.65;

    const l5Min = num(p.l5_avg_min);
    const l2Min = num(p.l2_avg_min);
    const effMin = l2Min > l5Min ? (0.55 * l5Min + 0.45 * l2Min) : l5Min;
    const minRatio = clamp(effMin / 90, 0, 1);
    const startRatio = clamp(num(p.l5_starts) / 5, 0, 1);
    const playFactor = 0.65 * minRatio + 0.35 * startRatio;
    let minRel = 0.25 + 0.75 * Math.pow(playFactor, 0.85);
    if (effMin < 15 && num(p.l5_starts) === 0) minRel *= 0.45;

    const xg90 = num(p.stats && p.stats.xg_p90);
    const xa90 = num(p.stats && p.stats.xa_p90);
    const cs90 = num(p.stats && p.stats.clean_sheets_p90);
    const sv90 = num(p.stats && p.stats.saves_p90);
    let posUnderlying = 0;
    if (p.pos === 'FWD') posUnderlying = xg90 * 4 + xa90 * 3;
    else if (p.pos === 'MID') posUnderlying = xg90 * 5 + xa90 * 3 + cs90 * 1;
    else if (p.pos === 'DEF') posUnderlying = xg90 * 6 + xa90 * 3 + cs90 * 4;
    else posUnderlying = cs90 * 4 + sv90 / 3;

    const formScore = Math.max(0, num(p.form));
    const threatScore = 2.0 * minRatio + posUnderlying;
    const nextXp = Math.max(0, playerNextXp(p));
    const isDefPos = p.pos === 'GKP' || p.pos === 'DEF';
    const composite = isDefPos
      ? (0.38 * formScore + 0.30 * threatScore + 0.32 * nextXp)
      : (0.60 * formScore + 0.25 * threatScore + 0.15 * nextXp);
    const res = composite * minRel * availMult;
    return Number.isFinite(res) ? Number(clamp(res, 0, 10).toFixed(2)) : 0;
  }

  /* Independent Best XI composite model (40% L5 & Min / 35% Fixture / 25% Projection).
   * Evaluated across all 11 starters strictly by baseScore so one-GW captaincy ceiling
   * cannot distort the rest of the lineup. */
  function optimizerBestXiScore(p) {
    if (!p) return 0;
    if (p.status === 'i' || p.status === 's' || p.status === 'u' || p.status === 'n') return 0;
    const cop = p.chance_of_playing !== null && p.chance_of_playing !== undefined ? Number(p.chance_of_playing) : null;
    if (cop !== null && Number.isFinite(cop) && cop === 0) return 0;
    if (!Array.isArray(p.next_5) || p.next_5.length === 0) return 0;

    let availMult = 1.0;
    if (cop !== null && Number.isFinite(cop) && cop < 100) availMult = clamp(cop / 100, 0, 1);
    else if (p.status === 'd') availMult = 0.65;

    /* 1. L5 & Minutes Reliability (40%): recent form, role output, minutes consistency */
    const l5Min = clamp(num(p.l5_avg_min), 0, 90);
    const l2Min = clamp(num(p.l2_avg_min), 0, 90);
    const effMin = l2Min > l5Min ? (0.55 * l5Min + 0.45 * l2Min) : l5Min;
    const minRatio = clamp(effMin / 90, 0, 1);
    const startRatio = clamp(num(p.l5_starts) / 5, 0, 1);
    const playRel = clamp(0.65 * minRatio + 0.35 * startRatio, 0, 1);
    let minRel = 0.25 + 0.75 * Math.pow(playRel, 0.85);
    if (effMin < 15 && num(p.l5_starts) === 0) minRel *= 0.35;

    const xg90 = clamp(num(p.stats && p.stats.xg_p90), 0, 3);
    const xa90 = clamp(num(p.stats && p.stats.xa_p90), 0, 3);
    const cs90 = clamp(num(p.stats && p.stats.clean_sheets_p90), 0, 1);
    const sv90 = clamp(num(p.stats && p.stats.saves_p90), 0, 8);
    let posUnderlying = 0;
    if (p.pos === 'FWD') posUnderlying = clamp(xg90 * 4 + xa90 * 3, 0, 10);
    else if (p.pos === 'MID') posUnderlying = clamp(xg90 * 5 + xa90 * 3 + cs90 * 1, 0, 10);
    else if (p.pos === 'DEF') posUnderlying = clamp(xg90 * 6 + xa90 * 3 + cs90 * 4, 0, 10);
    else posUnderlying = clamp(cs90 * 4.5 + sv90 / 2.5, 0, 10);

    const formNorm = clamp(Math.max(0, num(p.form)), 0, 10);
    const l5Comp = clamp(0.62 * formNorm + 0.23 * posUnderlying + 0.15 * (playRel * 10), 0, 10);

    /* 2. Fixture Ease (35%): next FDR + home/away + GKP/DEF clean-sheet ease boost */
    const fx = p.next_5[0];
    const fdr = clamp(num(fx && fx.fdr, 3), 1, 5);
    const isHome = !!(fx && fx.home);
    const baseEase = clamp((5.6 - fdr) * 2.15, 1.5, 9.6);
    const homeAdj = isHome ? 0.65 : -0.45;
    const v = fx && fx.opp && state.vuln ? state.vuln[fx.opp] : null;
    let fixComp = 0;
    if (p.pos === 'GKP' || p.pos === 'DEF') {
      const oppAtt = v ? clamp(num(v.season_att_xg_pm, 1.52), 0.75, 2.50) : 1.52;
      const csProb = Math.exp(-oppAtt * (isHome ? 0.92 : 1.06));
      const defFdrBonus = fdr <= 2 ? 0.90 : (fdr === 3 && isHome ? 0.45 : 0);
      fixComp = clamp(baseEase + homeAdj + (csProb * 4.2) + defFdrBonus - 0.65, 0, 10);
    } else {
      const oppConcede = v ? clamp(num(v.blended_xgc_p90, 1.55) / 1.55, 0.72, 1.42) : 1.0;
      fixComp = clamp(baseEase + homeAdj + (oppConcede - 1.0) * 2.8, 0, 10);
    }

    /* 3. Captaincy / Projection Signal (25%): ep_next + xP blend, softly capped */
    const nextXp = clamp(Math.max(0, playerNextXp(p)), 0, 12);
    const epNext = clamp(Math.max(0, num(p.ep_next)), 0, 12);
    const rawProj = epNext > 0 ? (0.65 * nextXp + 0.35 * epNext) : nextXp;
    const projComp = clamp(rawProj, 0, 10);

    const raw = (0.40 * l5Comp + 0.35 * fixComp + 0.25 * projComp) * minRel * availMult;
    return Number.isFinite(raw) ? Number(clamp(raw, 0, 10).toFixed(2)) : 0;
  }

  function compareOptPlayers(a, b) {
    if (b.score !== a.score) return b.score - a.score;
    if (b.p.l5_avg_min !== a.p.l5_avg_min) return b.p.l5_avg_min - a.p.l5_avg_min;
    if (b.p.form !== a.p.form) return b.p.form - a.p.form;
    return a.p.id - b.p.id;
  }

  function computeBestXi(sq) {
    if (!sq) return null;
    const seen = new Set();
    const groups = { GKP: [], DEF: [], MID: [], FWD: [] };
    sq.starters.concat(sq.bench).forEach((id) => {
      const p = state.byId.get(id);
      if (!p || seen.has(p.id)) return;
      seen.add(p.id);
      groups[p.pos].push({ p, score: optimizerBestXiScore(p) });
    });
    if (seen.size !== 15) return null;
    ['GKP', 'DEF', 'MID', 'FWD'].forEach((pos) => groups[pos].sort(compareOptPlayers));

    let best = null;
    for (let i = 0; i < BEST_XI_FORMATIONS.length; i++) {
      const f = BEST_XI_FORMATIONS[i];
      if (groups.GKP.length < 1 || groups.DEF.length < f.DEF || groups.MID.length < f.MID || groups.FWD.length < f.FWD) {
        continue;
      }
      const xi = [groups.GKP[0]]
        .concat(groups.DEF.slice(0, f.DEF), groups.MID.slice(0, f.MID), groups.FWD.slice(0, f.FWD));
      const rankedXi = xi.slice().sort(compareOptPlayers);
      const cap = rankedXi[0];
      const vice = rankedXi[1] || rankedXi[0];
      const baseScore = xi.reduce((acc, item) => acc + item.score, 0);
      const totalScore = baseScore;

      if (!best || baseScore > best.baseScore + 1e-9) {
        const xiIds = new Set(xi.map((item) => item.p.id));
        const benchGkp = groups.GKP.slice(1).filter((item) => !xiIds.has(item.p.id));
        const benchOut = []
          .concat(groups.DEF, groups.MID, groups.FWD)
          .filter((item) => !xiIds.has(item.p.id))
          .sort(compareOptPlayers);
        const bench = benchGkp.concat(benchOut).map((item) => item.p.id);
        best = {
          formation: f.name,
          starters: xi.map((item) => item.p.id),
          bench,
          captainId: cap.p.id,
          viceId: vice.p.id,
          totalScore,
          baseScore,
        };
      }
    }
    if (!best) return null;

    const curSet = new Set(sq.starters);
    const bestSet = new Set(best.starters);
    const inStarters = best.starters.filter((id) => !curSet.has(id));
    const outStarters = sq.starters.filter((id) => !bestSet.has(id));
    const sameBench = best.bench.length === sq.bench.length && best.bench.every((id, idx) => id === sq.bench[idx]);
    const isOptimal = inStarters.length === 0 && outStarters.length === 0 && sameBench
      && best.captainId === sq.captainId && best.viceId === sq.viceId;

    best.inStarters = inStarters;
    best.outStarters = outStarters;
    best.isOptimal = isOptimal;
    return best;
  }

  function renderBestXi() {
    const formEl = $('bxi-formation');
    const body = $('bxi-body');
    if (!body || !formEl) return;
    body.textContent = '';

    const best = computeBestXi(state.squad);
    if (!best) {
      formEl.textContent = '—';
      body.appendChild(el('p', 'micro dim', 'Build or load a full 15-man squad to calculate the Best XI based on Last 5 GWs.'));
      return;
    }

    formEl.textContent = best.formation;
    const capP = state.byId.get(best.captainId);
    const viceP = state.byId.get(best.viceId);

    body.appendChild(el('p', 'bxi-sub', 'Independent Model · 40% L5 & Min · 35% Fixture · 25% Projection'));

    const kpis = el('div', 'bxi-kpis');
    const kScore = el('div', 'bxi-kpi');
    const scoreValEl = el('strong', 'bxi-val num');
    const prevScore = state.lastBestXiXp !== null ? state.lastBestXiXp : (reduced() ? best.baseScore : Math.max(0, best.baseScore - 12));
    state.lastBestXiXp = best.baseScore;
    animateNumber(scoreValEl, prevScore, best.baseScore, { duration: 420, decimals: 1, suffix: ' pts' });
    kScore.append(el('span', 'micro', 'Best XI Score (40/35/25)'), scoreValEl);
    const kCv = el('div', 'bxi-kpi');
    const cvLines = el('div', 'bxi-cv num');
    cvLines.append(
      el('span', 'bxi-cv-line', 'C · ' + (capP ? capP.web_name : '—')),
      el('span', 'bxi-cv-line dim', 'V · ' + (viceP ? viceP.web_name : '—')),
    );
    kCv.append(el('span', 'micro', 'Recommended C / V'), cvLines);
    kpis.append(kScore, kCv);
    body.appendChild(kpis);

    const bxiMeter = el('div', 'bxi-meter');
    bxiMeter.setAttribute('aria-hidden', 'true');
    const bxiFill = el('i', 'bxi-meter-fill');
    setVar(bxiFill, '--pct', clamp(best.baseScore / 80, 0.08, 1).toFixed(3));
    bxiMeter.appendChild(bxiFill);
    body.appendChild(bxiMeter);

    if (best.inStarters.length > 0 && best.outStarters.length > 0) {
      const swaps = el('ul', 'bxi-swaps');
      const count = Math.max(best.inStarters.length, best.outStarters.length);
      for (let i = 0; i < count; i++) {
        const li = el('li', 'bxi-swap');
        const pIn = best.inStarters[i] !== undefined ? state.byId.get(best.inStarters[i]) : null;
        const pOut = best.outStarters[i] !== undefined ? state.byId.get(best.outStarters[i]) : null;
        if (pIn) {
          li.append(
            el('span', 'bxi-tag is-in', 'IN'),
            el('span', 'bxi-sname', pIn.web_name),
            el('span', 'bxi-smeta num', '(F ' + num(pIn.form).toFixed(1) + ' · ' + Math.round(num(pIn.l5_avg_min)) + 'm)'),
          );
        }
        if (pOut) {
          li.append(
            el('span', 'bxi-tag is-out', 'OUT'),
            el('span', 'bxi-sname dim', pOut.web_name),
            el('span', 'bxi-smeta num', '(F ' + num(pOut.form).toFixed(1) + ' · ' + Math.round(num(pOut.l5_avg_min)) + 'm)'),
          );
        }
        swaps.appendChild(li);
      }
      body.appendChild(swaps);
    } else if (best.isOptimal) {
      body.appendChild(el('p', 'bxi-status is-ok', 'Your pitch already matches the independent 40/35/25 Best XI.'));
    } else {
      body.appendChild(el('p', 'bxi-status', 'Same starting XI · Recommended C/V or bench order update.'));
    }

    const applyBtn = btn('btn btn-primary bxi-apply', best.isOptimal ? 'Best XI Active' : 'Apply Best XI', { 'data-apply-bxi': '1' });
    applyBtn.disabled = best.isOptimal;
    body.appendChild(applyBtn);
    observeBars(body);
  }

  function applyBestXi() {
    if (!state.squad) return;
    const best = computeBestXi(state.squad);
    if (!best) return;
    const prevRects = capturePitchRects();
    state.squad = {
      starters: best.starters.slice(),
      bench: best.bench.slice(),
      captainId: best.captainId,
      viceId: best.viceId,
    };
    state.selectedTileId = null;
    state.swapSourceId = null;
    saveSquad();
    renderLiveHub();
    playPitchFlip(prevRects);
    const capAnchor = document.querySelector('#sq-pitch .sq-tile.is-captain .tok-head') || $('best-xi-panel');
    spawnMicroBurst(capAnchor);
    toast('Applied Best XI (' + best.formation + ')');
  }

  function renderMyLeagues() {
    const panel = $('my-leagues-panel');
    const body = $('lg-body');
    const meta = $('lg-meta');
    if (!panel || !body || !meta) return;

    if (!state.leagues.length && !state.squad) {
      panel.hidden = true;
      body.textContent = '';
      return;
    }

    panel.hidden = false;
    body.textContent = '';

    if (!state.leagues.length) {
      meta.textContent = 'Sync to load';
      body.appendChild(el('p', 'lg-empty', 'Load your FPL Team ID above to view your classic mini-leagues and rank arrows.'));
      return;
    }

    const priv = state.leagues.filter((l) => l.league_type === 'x');
    const glob = state.leagues.filter((l) => l.league_type === 's');
    meta.textContent = state.leagues.length + ' Classic League' + (state.leagues.length === 1 ? '' : 's');

    const appendGroup = (title, items) => {
      if (!items.length) return;
      body.appendChild(el('div', 'lg-group-head', title));
      const ul = el('ul', 'lg-list');
      items.forEach((lg) => {
        const li = el('li', 'lg-row');
        const nameEl = el('span', 'lg-name', lg.name);
        const rankTxt = lg.rank !== null ? '#' + lg.rank.toLocaleString('en-US') : '—';
        const rankEl = el('span', 'lg-rank num', rankTxt);
        const arrowEl = el('span', 'lg-arrow num');
        if (lg.rank !== null && lg.last_rank !== null) {
          const delta = lg.last_rank - lg.rank;
          if (delta > 0) {
            arrowEl.classList.add('is-up');
            arrowEl.textContent = '▲ +' + delta.toLocaleString('en-US');
          } else if (delta < 0) {
            arrowEl.classList.add('is-down');
            arrowEl.textContent = '▼ ' + Math.abs(delta).toLocaleString('en-US');
          } else {
            arrowEl.classList.add('is-flat');
            arrowEl.textContent = '—';
          }
        } else {
          arrowEl.classList.add('is-flat');
          arrowEl.textContent = '—';
        }
        li.append(nameEl, rankEl, arrowEl);
        ul.appendChild(li);
      });
      body.appendChild(ul);
    };

    appendGroup('Private / Mini-Leagues', priv);
    appendGroup('Global Leagues', glob);
    observeReveals(body, '.lg-row');
  }

  /* ---- Budget-Aware Transfer Suggestions (100% client-side, integer tenths) ---- */
  const toTenths = (price) => Math.round(num(price) * 10);
  const fmtTenths = (t) => '£' + (t / 10).toFixed(1) + 'm';
  const fmtDeltaTenths = (t) => {
    if (t === 0) return '£0.0m';
    return (t > 0 ? '+£' : '-£') + (Math.abs(t) / 10).toFixed(1) + 'm';
  };

  function transferCandidateScore(p) {
    let s = optimizerPlayerL5Score(p);
    if (s <= 0) return 0;
    const cop = p.chance_of_playing !== null && p.chance_of_playing !== undefined ? Number(p.chance_of_playing) : null;
    if (p.status === 'd' || (cop !== null && Number.isFinite(cop) && cop < 100)) s *= 0.85;
    if (p.nailed_status === 'benched') s *= 0.75;
    return Number(s.toFixed(2));
  }

  function passesBtFilter(deltaTenths, gain, filterMode, isDouble) {
    const minGain = isDouble ? 0.3 : 0.15;
    if (filterMode === 'upgrade') return deltaTenths >= 0 && gain > minGain;
    if (filterMode === 'save') return deltaTenths < 0 && gain >= -0.35;
    return gain > minGain;
  }

  function computeSingleTransfers(sq, bankTenths, filterMode) {
    const squadIds = sq.starters.concat(sq.bench);
    const squadSet = new Set(squadIds);
    const clubCounts = {};
    const outList = [];

    squadIds.forEach((id) => {
      const p = state.byId.get(id);
      if (!p) return;
      clubCounts[p.club_short] = (clubCounts[p.club_short] || 0) + 1;
      outList.push({ p, score: optimizerPlayerL5Score(p), priceT: toTenths(p.price) });
    });

    const poolByPos = { GKP: [], DEF: [], MID: [], FWD: [] };
    state.players.forEach((p) => {
      if (squadSet.has(p.id)) return;
      const sc = transferCandidateScore(p);
      if (sc <= 0) return;
      poolByPos[p.pos].push({ p, score: sc, priceT: toTenths(p.price) });
    });
    ['GKP', 'DEF', 'MID', 'FWD'].forEach((pos) => {
      poolByPos[pos].sort((a, b) => b.score - a.score || a.priceT - b.priceT);
    });

    const results = [];
    for (let i = 0; i < outList.length; i++) {
      const out = outList[i];
      const maxBudgetT = out.priceT + bankTenths;
      const cands = poolByPos[out.p.pos];
      let taken = 0;
      for (let j = 0; j < cands.length && taken < 4; j++) {
        const inc = cands[j];
        if (inc.priceT > maxBudgetT) continue;
        const postClubCount = (clubCounts[inc.p.club_short] || 0) - (inc.p.club_short === out.p.club_short ? 1 : 0);
        if (postClubCount >= 3) continue;
        const deltaT = inc.priceT - out.priceT;
        const gain = Number((inc.score - out.score).toFixed(2));
        if (!passesBtFilter(deltaT, gain, filterMode, false)) continue;
        results.push({
          legs: [{ out: out.p, in: inc.p, outT: out.priceT, inT: inc.priceT }],
          gain,
          deltaT,
          remT: bankTenths - deltaT,
        });
        taken += 1;
      }
    }

    results.sort((a, b) => (filterMode === 'save'
      ? (a.deltaT - b.deltaT || b.gain - a.gain)
      : (b.gain - a.gain || a.deltaT - b.deltaT)));
    return results.slice(0, 5);
  }

  function computeDoubleTransfers(sq, bankTenths, filterMode) {
    const squadIds = sq.starters.concat(sq.bench);
    const squadSet = new Set(squadIds);
    const clubCounts = {};
    const outList = [];

    squadIds.forEach((id) => {
      const p = state.byId.get(id);
      if (!p) return;
      clubCounts[p.club_short] = (clubCounts[p.club_short] || 0) + 1;
      outList.push({ p, score: optimizerPlayerL5Score(p), priceT: toTenths(p.price) });
    });

    outList.sort((a, b) => a.score - b.score || b.priceT - a.priceT);
    const weakOuts = outList.slice(0, 6);

    const poolByPos = { GKP: [], DEF: [], MID: [], FWD: [] };
    state.players.forEach((p) => {
      if (squadSet.has(p.id)) return;
      const sc = transferCandidateScore(p);
      if (sc <= 0) return;
      poolByPos[p.pos].push({ p, score: sc, priceT: toTenths(p.price) });
    });
    ['GKP', 'DEF', 'MID', 'FWD'].forEach((pos) => {
      poolByPos[pos].sort((a, b) => b.score - a.score || a.priceT - b.priceT);
      poolByPos[pos] = poolByPos[pos].slice(0, 12);
    });

    const results = [];
    const seenPairs = new Set();
    for (let i = 0; i < weakOuts.length; i++) {
      for (let j = i + 1; j < weakOuts.length; j++) {
        const oA = weakOuts[i];
        const oB = weakOuts[j];
        const budgetT = oA.priceT + oB.priceT + bankTenths;
        const cA = poolByPos[oA.p.pos];
        const cB = poolByPos[oB.p.pos];
        for (let a = 0; a < cA.length; a++) {
          const iA = cA[a];
          for (let b = 0; b < cB.length; b++) {
            const iB = cB[b];
            if (iA.p.id === iB.p.id) continue;
            const totalInT = iA.priceT + iB.priceT;
            if (totalInT > budgetT) continue;
            const pairKey = [oA.p.id, oB.p.id].sort((x, y) => x - y).join(',') + '>' + [iA.p.id, iB.p.id].sort((x, y) => x - y).join(',');
            if (seenPairs.has(pairKey)) continue;

            const c1 = (clubCounts[iA.p.club_short] || 0)
              - (iA.p.club_short === oA.p.club_short ? 1 : 0)
              - (iA.p.club_short === oB.p.club_short ? 1 : 0) + 1;
            const c2 = (clubCounts[iB.p.club_short] || 0)
              - (iB.p.club_short === oA.p.club_short ? 1 : 0)
              - (iB.p.club_short === oB.p.club_short ? 1 : 0)
              + (iB.p.club_short === iA.p.club_short ? 1 : 0) + 1;
            if (c1 > 3 || c2 > 3) continue;

            const deltaT = totalInT - (oA.priceT + oB.priceT);
            const gain = Number(((iA.score + iB.score) - (oA.score + oB.score)).toFixed(2));
            if (!passesBtFilter(deltaT, gain, filterMode, true)) continue;
            seenPairs.add(pairKey);
            results.push({
              legs: [
                { out: oA.p, in: iA.p, outT: oA.priceT, inT: iA.priceT },
                { out: oB.p, in: iB.p, outT: oB.priceT, inT: iB.priceT },
              ],
              gain,
              deltaT,
              remT: bankTenths - deltaT,
            });
          }
        }
      }
    }

    results.sort((a, b) => (filterMode === 'save'
      ? (a.deltaT - b.deltaT || b.gain - a.gain)
      : (b.gain - a.gain || a.deltaT - b.deltaT)));
    return results.slice(0, 5);
  }

  function renderBudgetTransfers() {
    const panel = $('budget-transfers-panel');
    const list = $('bt-list');
    const meta = $('bt-meta');
    if (!panel || !list || !meta) return;

    if (!state.squad) {
      panel.hidden = true;
      list.textContent = '';
      return;
    }

    panel.hidden = false;
    syncSeg($('bt-ft'), 'data-bt-ft', String(state.btFt));
    syncSeg($('bt-filter'), 'data-bt-filter', state.btFilter);

    const bankInp = $('bt-bank');
    if (bankInp && document.activeElement !== bankInp) {
      bankInp.value = (state.bankTenths / 10).toFixed(1);
    }

    const suggestions = state.btFt === 2
      ? computeDoubleTransfers(state.squad, state.bankTenths, state.btFilter)
      : computeSingleTransfers(state.squad, state.bankTenths, state.btFilter);

    meta.textContent = 'Bank ' + fmtTenths(state.bankTenths) + ' · Max 3/Club · L5';
    list.textContent = '';

    if (!suggestions.length) {
      list.appendChild(el('p', 'bt-empty', 'No legal swaps match this budget and filter. Try raising bank or switching filter.'));
      return;
    }

    const frag = document.createDocumentFragment();
    suggestions.forEach((s) => {
      const card = el('div', 'bt-card');
      const legsWrap = el('div', 'bt-legs');
      s.legs.forEach((leg) => {
        const row = el('div', 'bt-leg');
        row.append(
          el('span', 'bt-pill is-out', 'OUT'),
          el('span', 'bt-pname', leg.out.web_name),
          el('span', 'bt-pmeta num', leg.out.club_short + ' · ' + fmtTenths(leg.outT)),
          el('span', 'bt-arrow', '→'),
          el('span', 'bt-pill is-in', 'IN'),
          el('span', 'bt-pname', leg.in.web_name),
          el('span', 'bt-pmeta num', leg.in.club_short + ' · ' + fmtTenths(leg.inT)),
        );
        legsWrap.appendChild(row);
      });

      const metrics = el('div', 'bt-metrics num');
      const gainCls = s.gain > 0 ? 'is-pos' : (s.gain < 0 ? 'is-neg' : '');
      const gainTxt = (s.gain > 0 ? '+' : '') + s.gain.toFixed(1) + ' L5';
      const deltaCls = s.deltaT < 0 ? 'is-save' : (s.deltaT > 0 ? 'is-spend' : '');
      metrics.append(
        el('span', 'bt-gain ' + gainCls, gainTxt),
        el('span', 'bt-delta ' + deltaCls, fmtDeltaTenths(s.deltaT)),
        el('span', 'bt-rem', 'Bank left: ' + fmtTenths(s.remT)),
      );

      card.append(legsWrap, metrics);
      frag.appendChild(card);
    });
    list.appendChild(frag);
    observeReveals(list, '.bt-card');
  }

  function renderThreatShield(evalRes) {
    const threatsHost = $('live-threats');
    const shieldsHost = $('live-shields');
    threatsHost.textContent = '';
    shieldsHost.textContent = '';

    const threatsPanel = threatsHost.closest('.live-panel');
    const threatsMicro = threatsPanel ? threatsPanel.querySelector('.lp-head .micro') : null;
    if (threatsMicro) threatsMicro.textContent = 'Unowned players only · Global EO Proxy (TSB%)';

    const ownedIds = new Set();
    if (state.squad) {
      state.squad.starters.forEach((id) => ownedIds.add(Number(id)));
      state.squad.bench.forEach((id) => ownedIds.add(Number(id)));
    }
    evalRes.ownMap.forEach((_, id) => ownedIds.add(Number(id)));

    const threats = state.players
      .filter((p) => !ownedIds.has(Number(p.id)))
      .sort((a, b) => b.tsb - a.tsb || b.total_points - a.total_points)
      .slice(0, 5);

    const shields = evalRes.active
      .map((id) => state.byId.get(id))
      .filter(Boolean)
      .map((p) => ({ p, own: evalRes.ownMap.get(p.id) || 100, lev: (evalRes.ownMap.get(p.id) || 100) - p.tsb }))
      .sort((a, b) => b.lev - a.lev)
      .slice(0, 5);

    const makeRow = (p, isThreat, impactTxt, subTxt) => {
      const li = el('li');
      const b = btn('ts-row ' + (isThreat ? 'is-threat' : 'is-shield'), null, { 'data-pid': p.id });
      const info = el('span', 'ts-info');
      info.append(
        nameWithRisk('strong', 'ts-name', p.web_name, p),
        el('span', 'ts-meta num', p.club_short + ' · ' + p.pos + ' · ' + p.tsb.toFixed(1) + '% TSB · ' + playerLivePts(p) + ' pts'),
      );
      const imp = el('span', 'ts-impact num ' + (isThreat ? 'is-threat' : 'is-shield'));
      imp.append(el('strong', null, impactTxt), el('span', 'ts-eo-badge ' + (isThreat ? 'is-threat' : 'is-shield'), subTxt));
      b.append(photoBox('ts-photo', p), info, imp);
      li.appendChild(b);
      return li;
    };

    threats.forEach((p) => {
      const sw1 = -p.tsb / 100;
      const sw5 = sw1 * 5;
      threatsHost.appendChild(makeRow(p, true, sw1.toFixed(2) + '/pt · ' + sw5.toFixed(1) + '/5pt', 'EO Proxy -' + p.tsb.toFixed(1) + '%'));
    });
    shields.forEach(({ p, own, lev }) => {
      const sw1 = lev / 100;
      const sw5 = sw1 * 5;
      shieldsHost.appendChild(makeRow(p, false, '+' + sw1.toFixed(2) + '/pt · +' + sw5.toFixed(1) + '/5pt', (own === 200 ? 'Cap 200%' : 'Own 100%') + ' vs ' + p.tsb.toFixed(1) + '%'));
    });
  }

  function renderChipAdvisor() {
    const host = $('chip-adv-grid');
    host.textContent = '';

    // 1. Triple Captain Window (highest single-GW captaincy score or DGW in next 5 GWs)
    const tcCard = el('div', 'chip-card');
    const tcHead = el('div', 'chip-card-head');
    tcHead.append(el('span', 'micro', 'Triple Captain Window'), el('span', 'chip-badge', 'TC'));
    tcCard.appendChild(tcHead);

    const matrix = (state.cap.long_term && state.cap.long_term.gw_best_matrix) ? state.cap.long_term.gw_best_matrix : [];
    let bestTc = null;
    matrix.forEach((col) => {
      const p1 = col.picks && col.picks[0];
      if (!p1) return;
      const valXp = capXpOf(p1);
      const rankScore = valXp + (p1.is_dgw ? 3.5 : 0);
      if (!bestTc || rankScore > bestTc.rankScore) {
        bestTc = { gw: col.gw, pick: p1, valXp, rankScore };
      }
    });
    if (bestTc) {
      tcCard.append(
        el('strong', 'chip-rec', 'GW ' + bestTc.gw + ' · ' + bestTc.pick.web_name),
        el('p', 'chip-desc', (bestTc.pick.is_dgw ? 'Double Gameweek ceiling (' : 'Peak single-GW projection (')
          + bestTc.valXp.toFixed(1) + ' xP) vs ' + bestTc.pick.opp + (bestTc.pick.home ? ' (H)' : ' (A)') + ', FDR ' + num(bestTc.pick.fdr, 3) + '.'),
      );
    } else {
      tcCard.append(el('strong', 'chip-rec', 'TBD'), el('p', 'chip-desc', 'Rebuild live data to compute upcoming Triple Captain windows.'));
    }

    // 2. Bench Boost Window (lowest combined bench FDR for saved My Squad across next 6 GWs)
    const bbCard = el('div', 'chip-card');
    const bbHead = el('div', 'chip-card-head');
    bbHead.append(el('span', 'micro', 'Bench Boost Window'), el('span', 'chip-badge is-bb', 'BB'));
    bbCard.appendChild(bbHead);

    const tk = state.ticker;
    if (state.squad && tk.clubs.length && tk.gws.length) {
      const clubMap = new Map(tk.clubs.map((c) => [c.club_short, c]));
      const benchPlayers = state.squad.bench.map((id) => state.byId.get(id)).filter(Boolean);
      let bestBb = null;
      tk.gws.forEach((gw, gi) => {
        let sumFdr = 0;
        let dgwCnt = 0;
        let bgwCnt = 0;
        const details = [];
        benchPlayers.forEach((bp) => {
          const cObj = clubMap.get(bp.club_short);
          const fx = cObj && cObj.fixtures[gi];
          if (!fx || fx.is_bgw) {
            sumFdr += 6;
            bgwCnt += 1;
            details.push({ name: bp.web_name, txt: 'BGW', fdr: 5 });
          } else {
            sumFdr += num(fx.fdr, 3) - (fx.is_dgw ? 1.5 : 0);
            if (fx.is_dgw) dgwCnt += 1;
            details.push({ name: bp.web_name, txt: fx.opp + (fx.is_dgw ? ' DGW' : (fx.home ? '(H)' : '(A)')), fdr: fx.fdr });
          }
        });
        if (!bestBb || sumFdr < bestBb.sumFdr) {
          bestBb = { gw, sumFdr, avgFdr: sumFdr / Math.max(1, benchPlayers.length), dgwCnt, bgwCnt, details };
        }
      });
      if (bestBb) {
        bbCard.append(
          el('strong', 'chip-rec', 'GW ' + bestBb.gw + ' · Avg Bench FDR ' + Math.max(1, bestBb.avgFdr).toFixed(2)),
          el('p', 'chip-desc', bestBb.dgwCnt > 0 ? bestBb.dgwCnt + ' bench DGW fixture(s) with lowest combined bench difficulty.' : 'Lowest combined fixture difficulty across your 4 bench players.'),
        );
        const fxRow = el('div', 'chip-fx-row');
        bestBb.details.forEach((d) => fxRow.appendChild(el('span', 'fx ' + fdrClass(d.fdr), d.name + ': ' + d.txt)));
        bbCard.appendChild(fxRow);
      }
    } else {
      bbCard.append(
        el('strong', 'chip-rec', 'Load Squad First'),
        el('p', 'chip-desc', 'Build or load your 15-man squad above to calculate the optimal Bench Boost GW for your 4 bench players.'),
      );
    }

    host.append(tcCard, bbCard);
  }

  function renderWhatIfSelect(evalRes) {
    const sel = $('wi-player');
    const prev = sel.value;
    sel.textContent = '';
    const seen = new Set();
    const addOpt = (p, tag) => {
      if (!p || seen.has(p.id)) return;
      seen.add(p.id);
      const o = document.createElement('option');
      o.value = String(p.id);
      o.textContent = p.web_name + ' (' + p.club_short + ' ' + p.pos + ' · ' + tag + ')';
      sel.appendChild(o);
    };
    if (state.squad) {
      state.squad.starters.forEach((id) => addOpt(state.byId.get(id), id === (evalRes && evalRes.effectiveCapId) ? 'C' : 'XI'));
      state.squad.bench.forEach((id) => addOpt(state.byId.get(id), 'Bench'));
    }
    state.players
      .filter((p) => !seen.has(p.id))
      .sort((a, b) => b.tsb - a.tsb)
      .slice(0, 5)
      .forEach((p) => addOpt(p, 'Threat ' + p.tsb.toFixed(1) + '%'));
    if (prev && seen.has(Number(prev))) sel.value = prev;
  }

  function simulateWhatIf(evType) {
    const id = Number($('wi-player').value);
    const p = state.byId.get(id);
    if (!p) return;
    let pts = 0;
    let label = '';
    if (evType === 'goal') {
      pts = p.pos === 'FWD' ? 4 : (p.pos === 'MID' ? 5 : 6);
      label = '+1 Goal';
    } else if (evType === 'assist') {
      pts = 3;
      label = '+1 Assist';
    } else if (evType === 'cs') {
      pts = p.pos === 'FWD' ? 0 : (p.pos === 'MID' ? 1 : 4);
      label = '+Clean Sheet';
    } else if (evType === 'bonus') {
      pts = 3;
      label = '+3 Bonus';
    }
    if (pts === 0) { toast(p.web_name + ' (' + p.pos + ') gets 0 pts for a Clean Sheet'); return; }
    if (state.simEvents.length >= MAX_SIM_EVENTS) {
      toast('Simulation cap reached (' + MAX_SIM_EVENTS + ' events)');
      return;
    }
    state.simEvents.push({ id: p.id, type: evType, label, pts });
    renderLiveHub();
  }

  function renderWhatIfSummary(evalRes) {
    const out = $('wi-out');
    out.classList.remove('is-pos', 'is-neg');
    if (!state.simEvents.length) {
      out.textContent = 'Pick a player and tap an event to simulate live points swing & net gain vs field.';
      return;
    }
    let userSwing = 0;
    let netVsField = 0;
    const summaryParts = [];
    state.simEvents.forEach((ev) => {
      const p = state.byId.get(ev.id);
      if (!p) return;
      const own = evalRes ? (evalRes.ownMap.get(ev.id) || 0) : 0;
      userSwing += ev.pts * (own / 100);
      netVsField += ((own - p.tsb) / 100) * ev.pts;
      summaryParts.push(p.web_name + ' ' + ev.label + ' (+' + ev.pts + ')');
    });
    const signU = userSwing >= 0 ? '+' : '';
    const signN = netVsField >= 0 ? '+' : '';
    out.classList.add(netVsField >= 0 ? 'is-pos' : 'is-neg');
    out.textContent = summaryParts.slice(-3).join(' · ')
      + ' → My Score: ' + signU + userSwing.toFixed(0) + ' pts · Net vs Field: ' + signN + netVsField.toFixed(2) + ' pts';
  }

  function renderMatchCenter() {
    const host = $('mc-grid');
    host.textContent = '';
    const matches = state.liveGw.matches;
    $('mc-meta').textContent = 'GW ' + (state.liveGw.gw || '—') + ' · ' + matches.length + ' Fixtures · Provisional Bonus (3 · 2 · 1)';
    if (!matches.length) {
      host.appendChild(el('p', 'dim', 'No current gameweek fixture data available.'));
      return;
    }
    const frag = document.createDocumentFragment();
    matches.forEach((m) => {
      const card = el('article', 'mc-card');
      const top = el('div', 'mc-top');
      const sc = m.home_score !== null && m.home_score !== undefined ? m.home_score + ' - ' + m.away_score : 'vs';
      top.appendChild(el('strong', 'mc-scoreline', m.home_short + ' ' + sc + ' ' + m.away_short));
      const stTxt = m.finished ? 'FT' : (m.started ? 'LIVE' : 'UPCOMING');
      const stCls = 'mc-status' + (m.finished ? ' is-ft' : (m.started ? ' is-live' : ''));
      top.appendChild(el('span', stCls, stTxt));
      card.appendChild(top);

      const bpsRow = el('div', 'mc-bps');
      const leaders = arr(m.bonus_leaders);
      if (leaders.length) {
        leaders.forEach((b) => {
          const chip = el('span', 'mc-bchip');
          chip.append(el('b', null, '+' + num(b.prov_bonus)), document.createTextNode(b.web_name), el('small', null, num(b.bps) + ' BPS'));
          bpsRow.appendChild(chip);
        });
      } else {
        bpsRow.appendChild(el('span', 'micro dim', m.started ? 'BPS pending' : 'Kickoff upcoming'));
      }
      card.appendChild(bpsRow);
      frag.appendChild(card);
    });
    host.appendChild(frag);
  }

  /* =====================================================================
   *  COMMAND SHEET — search, filters, watchlist
   * ===================================================================== */
  function openSheet(opts) {
    const o = opts || {};
    if (!ready) return;
    if (!state.sheetBuilt) {
      state.sheetBuilt = true;
      populateClubs();
      buildChips();
      applyFilters();
    }
    state.pickSide = o.pickSide === 'a' || o.pickSide === 'b' ? o.pickSide : null;
    state.replaceTargetId = o.replaceSquadId ? Number(o.replaceSquadId) : null;
    state.sheetTab = o.tab === 'watch' ? 'watch' : 'search';
    const sheet = $('sheet');
    const bd = $('sheet-backdrop');
    if (!state.sheetOpen) lastFocus = document.activeElement;
    state.sheetOpen = true;
    sheet.hidden = false;
    bd.hidden = false;
    void sheet.offsetWidth;
    sheet.classList.add('is-open');
    bd.classList.add('is-open');
    document.body.classList.add('sheet-open');
    const banner = $('pick-banner');
    if (state.pickSide) {
      banner.hidden = false;
      banner.textContent = 'Selecting Player ' + state.pickSide.toUpperCase() + ' for Head-to-Head';
    } else if (state.replaceTargetId && state.byId.has(state.replaceTargetId)) {
      const rp = state.byId.get(state.replaceTargetId);
      banner.hidden = false;
      banner.textContent = 'Replacing ' + rp.web_name + ' (' + rp.pos + ') in My Squad';
    } else {
      banner.hidden = true;
      banner.textContent = '';
    }
    syncSheetTab();
  }

  function closeSheet() {
    if (!state.sheetOpen) return;
    state.sheetOpen = false;
    state.pickSide = null;
    state.replaceTargetId = null;
    const sheet = $('sheet');
    const bd = $('sheet-backdrop');
    sheet.classList.remove('is-open');
    bd.classList.remove('is-open');
    document.body.classList.remove('sheet-open');
    window.setTimeout(() => {
      if (!state.sheetOpen) { sheet.hidden = true; bd.hidden = true; }
    }, reduced() ? 0 : 240);
    if (lastFocus && typeof lastFocus.focus === 'function') lastFocus.focus({ preventScroll: true });
  }

  function syncSheetTab() {
    const isSearch = state.sheetTab === 'search';
    $('sheet-tabs').querySelectorAll('.st-btn').forEach((b) => {
      const on = b.dataset.tab === state.sheetTab;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    $('pane-search').hidden = !isSearch;
    $('pane-watch').hidden = isSearch;
    if (isSearch) {
      runSearch();
      $('sheet-input').focus({ preventScroll: true });
    } else {
      renderWatchlist();
    }
  }

  function runSearch() {
    const q = safeText($('sheet-input').value, MAX_SEARCH_LEN);
    const pool = state.filtered;
    let results = [];
    let tags = [];
    if (q && window.FplSpatialSearch) {
      const r = window.FplSpatialSearch.search(q, pool, 24);
      results = arr(r.results).filter((x) => x.player);
      tags = arr(r.tags);
    } else {
      results = pool.slice(0, 40).map((p) => ({ player: p, matchScore: null, reasons: [p.role_tag, nailedInfo(p.nailed_status).text] }));
    }
    state.results = results;
    state.resIdx = 0;
    const tagEl = $('sheet-tags');
    tagEl.textContent = '';
    tagEl.hidden = !tags.length;
    tags.forEach((t) => tagEl.appendChild(el('span', 'res-tag is-intent', t)));
    renderResults();
  }

  function renderResults() {
    const host = $('sheet-results');
    host.textContent = '';
    const frag = document.createDocumentFragment();
    state.results.forEach((r, i) => {
      const p = r.player;
      const li = el('li', 'res-li');
      li.setAttribute('role', 'option');
      li.id = 'res-' + i;
      const b = btn('res-row', null, { 'data-id': p.id, 'data-idx': i, tabindex: '-1' });
      const body = el('span', 'res-body');
      const top = el('span', 'res-top');
      top.append(el('strong', 'res-name', p.web_name), el('span', 'res-score num', r.matchScore !== null && r.matchScore !== undefined ? num(r.matchScore).toFixed(1) : fmtPrice(p.price)));
      const reasons = el('span', 'res-reasons');
      arr(r.reasons).forEach((t) => reasons.appendChild(el('span', 'res-tag', t)));
      body.append(top, el('span', 'res-meta num', p.club_short + ' · ' + p.pos + ' · ' + fmtPrice(p.price) + ' · ' + p.total_points + ' pts · ' + p.tsb.toFixed(1) + '%'), reasons);
      b.append(photoBox('res-photo', p), body);
      if (isWatched(p.id)) b.appendChild(el('span', 'res-star', 'SAVED'));
      b.appendChild(nailedDot(p.nailed_status));
      li.appendChild(b);
      frag.appendChild(li);
    });
    host.appendChild(frag);
    $('sheet-empty').hidden = state.results.length > 0;
    syncResIdx();
  }

  function syncResIdx() {
    const rows = $('sheet-results').querySelectorAll('.res-li');
    rows.forEach((li, i) => {
      const on = i === state.resIdx;
      li.classList.toggle('is-on', on);
      li.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) li.scrollIntoView({ block: 'nearest' });
    });
    const input = $('sheet-input');
    if (rows.length) input.setAttribute('aria-activedescendant', 'res-' + state.resIdx);
    else input.removeAttribute('aria-activedescendant');
  }

  function pickResult(id) {
    const p = state.byId.get(Number(id));
    if (!p) return;
    if (state.replaceTargetId && state.squad) {
      const oldP = state.byId.get(state.replaceTargetId);
      if (oldP && p.pos !== oldP.pos) {
        toast('Pick a ' + oldP.pos + ' to replace ' + oldP.web_name);
        return;
      }
      const allIds = state.squad.starters.concat(state.squad.bench);
      if (allIds.includes(p.id)) {
        toast(p.web_name + ' is already in your squad');
        return;
      }
      const sIdx = state.squad.starters.indexOf(state.replaceTargetId);
      const bIdx = state.squad.bench.indexOf(state.replaceTargetId);
      if (sIdx >= 0) state.squad.starters[sIdx] = p.id;
      else if (bIdx >= 0) state.squad.bench[bIdx] = p.id;
      if (state.squad.captainId === state.replaceTargetId) state.squad.captainId = p.id;
      if (state.squad.viceId === state.replaceTargetId) state.squad.viceId = p.id;
      state.selectedTileId = null;
      saveSquad();
      closeSheet();
      renderLiveHub();
      toast('Replaced with ' + p.web_name);
      return;
    }
    if (state.pickSide) {
      if (state.pickSide === 'a') state.duelA = p.id; else state.duelB = p.id;
      state.duelSource = 'Custom Search Pick';
      closeSheet();
      if (state.scene === 3) renderDuel(); else goScene(3);
      return;
    }
    setActive(p.id);
    closeSheet();
    if (state.scene !== 0 && state.scene !== 4) goScene(0);
  }

  function populateClubs() {
    const sel = $('f-club');
    const clubs = new Map();
    state.players.forEach((p) => { if (p.club_short && !clubs.has(p.club_short)) clubs.set(p.club_short, p.club); });
    const frag = document.createDocumentFragment();
    Array.from(clubs.entries()).sort((a, b) => a[1].localeCompare(b[1])).forEach(([short, name]) => {
      const o = document.createElement('option');
      o.value = short;
      o.textContent = name + ' (' + short + ')';
      frag.appendChild(o);
    });
    sel.appendChild(frag);
  }

  function buildChips() {
    const host = $('sheet-chips');
    host.textContent = '';
    const prompts = window.FplSpatialSearch ? window.FplSpatialSearch.EXAMPLE_PROMPTS : [];
    arr(prompts).slice(0, 4).forEach((pr) => {
      host.appendChild(btn('chip', pr.text, { 'data-prompt': pr.text }));
    });
  }

  /* =====================================================================
   *  VIEW 7 — PRESS ROOM & CLUB PRESS RELIABILITY
   * ===================================================================== */
  const CLAIM_META = Object.freeze({
    ruled_out: { label: 'Ruled Out', cls: 'is-out' },
    late_fitness_test: { label: 'Late Fitness Test', cls: 'is-doubt' },
    minor_knock: { label: 'Minor Knock', cls: 'is-knock' },
    fit_returning: { label: 'Fit / Returning', cls: 'is-fit' },
  });

  function tierCls(tier) {
    if (tier === 'High') return 'is-high';
    if (tier === 'Low') return 'is-low';
    return 'is-mixed';
  }

  function formatPressDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    const d = new Date(iso + 'T12:00:00Z');
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  }

  function renderPressRoom() {
    const pr = state.pressRoom;
    const kicker = $('pr-kicker');
    if (kicker) {
      const base = pr.model_label || 'Bayesian-Calibrated NLP · Brier Score';
      kicker.textContent = pr.verified_samples > 0
        ? base + ' · ' + pr.verified_samples + ' verified GW outcomes'
        : base;
    }

    syncSeg($('pr-filter'), 'data-pr-filter', state.pressFilter);

    const cardsHost = $('pr-cards');
    const emptyEl = $('pr-empty');
    if (cardsHost) {
      cardsHost.textContent = '';
      const filtered = pr.items.filter((item) => {
        if (state.pressFilter === 'low') return item.reliability_tier === 'Low';
        if (state.pressFilter === 'high') return item.reliability_tier === 'High';
        return true;
      });

      const frag = document.createDocumentFragment();
      filtered.slice(0, MAX_PRESS_ITEMS).forEach((item) => {
        const card = el('article', 'pr-card');
        const tcls = tierCls(item.reliability_tier);
        const cmeta = CLAIM_META[item.claim_class] || CLAIM_META.late_fitness_test;

        // Top row: Player + Club + Manager + Date + Claim badge
        const top = el('div', 'pr-card-top');
        const idGroup = el('div', 'pr-card-id');
        if (Number.isFinite(item.player_id) && state.byId.has(item.player_id)) {
          idGroup.appendChild(btn('pr-player', item.player_name, { 'data-pr-pid': item.player_id }));
        } else {
          idGroup.appendChild(el('span', 'pr-player', item.player_name));
        }
        idGroup.appendChild(el('span', 'pr-club', item.team_short));
        idGroup.appendChild(el('span', 'pr-manager', '· ' + item.club_name));

        const metaGroup = el('div', 'pr-card-meta');
        const dt = formatPressDate(item.news_date);
        if (dt) metaGroup.appendChild(el('span', 'pr-date num', dt));
        metaGroup.appendChild(el('span', 'pr-claim ' + cmeta.cls, cmeta.label));
        top.append(idGroup, metaGroup);

        // Middle: Sanitized news text strictly via textContent
        const news = el('p', 'pr-news', item.news_text);

        // Bottom: Club press reliability badge + meter + Official vs ML comparison
        const foot = el('div', 'pr-card-foot');

        const honesty = el('div', 'pr-honesty');
        const hHead = el('div', 'pr-honesty-head');
        const itemSamples = Math.max(0, Math.round(num(item.verified_samples, 0)));
        const itemLbl = itemSamples > 0
          ? item.club_name + ' · Reliability ' + item.reliability_pct + '% (' + itemSamples + ' resolved)'
          : item.club_name + ' · Prior ' + item.reliability_pct + '% (0 resolved)';
        hHead.appendChild(el('span', 'pr-honesty-lbl num', itemLbl));
        hHead.appendChild(el('span', 'pr-tier num ' + tcls, itemSamples > 0 ? item.reliability_tier : 'Prior'));
        const meter = el('div', 'pr-meter');
        meter.setAttribute('role', 'progressbar');
        meter.setAttribute('aria-label', item.club_name + ' press reliability');
        meter.setAttribute('aria-valuemin', '0');
        meter.setAttribute('aria-valuemax', '100');
        meter.setAttribute('aria-valuenow', String(item.reliability_pct));
        const fill = el('i', 'pr-meter-fill ' + tcls);
        setVar(fill, '--pct', (clamp(item.reliability_pct, 0, 100) / 100).toFixed(3));
        meter.appendChild(fill);
        honesty.append(hHead, meter);

        const probs = el('div', 'pr-probs');
        const pOff = el('div', 'pr-prob');
        pOff.append(
          el('span', 'micro', 'Official'),
          el('strong', 'pr-prob-val num', item.official_chance !== null ? item.official_chance + '%' : '—')
        );
        const pMl = el('div', 'pr-prob is-ml');
        const pMlVal = el('strong', 'pr-prob-val num', item.ml_play_prob + '%');
        if (!reduced()) {
          pMlVal.setAttribute('data-odo-from', String(item.official_chance !== null ? item.official_chance : 0));
          pMlVal.setAttribute('data-odo-to', String(item.ml_play_prob));
        }
        pMl.append(
          el('span', 'micro', 'ML Adjusted Play Prob'),
          pMlVal
        );
        probs.append(pOff, pMl);

        foot.append(honesty, probs);
        card.append(top, news, foot);
        frag.appendChild(card);
      });
      cardsHost.appendChild(frag);
      observeReveals(cardsHost, '.pr-card');
      observeBars($('scene-6'));

      if (emptyEl) {
        if (pr.items.length === 0) {
          emptyEl.hidden = false;
          emptyEl.textContent = 'No press room snapshot in fpl_live.json yet. Run python pipeline/build_fpl_data.py (or the scheduled GitHub Action) to generate predictions.';
        } else if (filtered.length === 0) {
          emptyEl.hidden = false;
          emptyEl.textContent = 'No press news items match this reliability filter.';
        } else {
          emptyEl.hidden = true;
          emptyEl.textContent = '';
        }
      }
    }

    // Club Press Reliability sidebar
    const mgrMeta = $('pr-mgr-meta');
    if (mgrMeta) {
      if (!pr.clubs.length) {
        mgrMeta.textContent = 'Bayesian Priors';
      } else if (pr.verified_samples > 0) {
        mgrMeta.textContent = pr.clubs.length + ' Clubs · ' + pr.verified_samples + ' resolved';
      } else {
        mgrMeta.textContent = pr.clubs.length + ' Clubs · Prior (0 resolved)';
      }
    }
    const mgrList = $('pr-mgr-list');
    if (mgrList) {
      mgrList.textContent = '';
      if (!pr.clubs.length) {
        mgrList.appendChild(el('li', 'empty', 'Club reliability index populates after the next pipeline refresh.'));
      } else {
        const mFrag = document.createDocumentFragment();
        pr.clubs.forEach((c) => {
          const tcls = tierCls(c.reliability_tier);
          const li = el('li', 'pr-mgr-row');
          const info = el('div', 'pr-mgr-info');
          const nameLine = el('div', 'pr-mgr-top');
          nameLine.append(
            el('span', 'pr-club', c.team_short),
            el('strong', 'pr-mgr-name', c.club_name)
          );
          const sub = el('span', 'micro num', c.verified_samples > 0
            ? c.verified_samples + ' resolved GW outcome' + (c.verified_samples === 1 ? '' : 's')
            : 'Uncalibrated prior (awaiting GW results)');
          const bar = el('div', 'pr-meter pr-meter-sm');
          const bFill = el('i', 'pr-meter-fill ' + tcls);
          setVar(bFill, '--pct', (clamp(c.reliability_pct, 0, 100) / 100).toFixed(3));
          bar.appendChild(bFill);
          info.append(nameLine, bar, sub);
          const scoreLbl = c.verified_samples > 0
            ? 'Reliability ' + c.reliability_pct + '%'
            : 'Prior ' + c.reliability_pct + '% (0)';
          const score = el('span', 'pr-tier num ' + tcls, scoreLbl);
          li.append(info, score);
          mFrag.appendChild(li);
        });
        mgrList.appendChild(mFrag);
      }
    }

    const footNote = $('pr-footnote');
    if (footNote) {
      const baseFoot = 'NLP Claim Classifier + Bayesian Brier Calibration · Auto-updates every GW';
      footNote.textContent = pr.model_summary ? baseFoot + ' — ' + pr.model_summary : baseFoot;
    }
  }

  /* ---- Watchlist ---- */
  function loadWatchlist() {
    try {
      const v = JSON.parse(window.localStorage.getItem(WATCHLIST_KEY) || '[]');
      state.watchlist = Array.isArray(v) ? v.map(Number).filter((n) => Number.isInteger(n) && n > 0).slice(0, 100) : [];
    } catch (_) {
      state.watchlist = [];
    }
  }
  function saveWatchlist() {
    try { window.localStorage.setItem(WATCHLIST_KEY, JSON.stringify(state.watchlist)); } catch (_) { /* storage blocked */ }
  }
  const isWatched = (id) => state.watchlist.includes(Number(id));

  function toggleWatch(id) {
    const n = Number(id);
    const p = state.byId.get(n);
    if (!p) return;
    if (isWatched(n)) {
      const idx = state.watchlist.indexOf(n);
      state.watchlist.splice(idx, 1);
      toast(p.web_name + ' removed from Watchlist', () => {
        if (!isWatched(n)) {
          state.watchlist.splice(Math.min(idx, state.watchlist.length), 0, n);
          saveWatchlist();
          syncWatchUI();
        }
      });
    } else {
      if (state.watchlist.length >= MAX_WATCHLIST) {
        toast('Watchlist limit reached (' + MAX_WATCHLIST + ')');
        return;
      }
      state.watchlist.unshift(n);
      toast(p.web_name + ' added to Watchlist');
    }
    saveWatchlist();
    syncWatchUI();
  }

  function syncWatchButton() {
    const b = $('sp-watch');
    const on = state.activeId !== null && isWatched(state.activeId);
    b.textContent = on ? 'Saved to Watchlist' : '+ Watchlist';
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.classList.toggle('is-on', on);
  }

  function syncWatchUI() {
    const known = state.watchlist.filter((id) => state.byId.has(id)).length;
    if ($('wl-count')) $('wl-count').textContent = String(known);
    if ($('wl-count-2')) $('wl-count-2').textContent = String(known);
    syncWatchButton();
    if (state.sheetOpen && state.sheetTab === 'watch') renderWatchlist();
  }

  function renderWatchlist() {
    const host = $('wl-list');
    host.textContent = '';
    const list = state.watchlist.map((id) => state.byId.get(id)).filter(Boolean);
    const frag = document.createDocumentFragment();
    list.forEach((p) => {
      const li = el('li', 'res-li wl-li');
      const open = btn('res-row', null, { 'data-id': p.id });
      const body = el('span', 'res-body');
      const top = el('span', 'res-top');
      top.append(el('strong', 'res-name', p.web_name), el('span', 'res-score num', fmtPrice(p.price)));
      body.append(top, el('span', 'res-meta num', p.club_short + ' · ' + p.pos + ' · Form ' + p.form.toFixed(1) + ' · L5 ' + Math.round(p.l5_avg_min) + 'm · ' + p.total_points + ' pts'));
      open.append(photoBox('res-photo', p), body, nailedDot(p.nailed_status));
      const rm = btn('wl-rm btn-danger-quiet', 'Remove', { 'data-rm': p.id, 'aria-label': 'Remove ' + p.web_name + ' from watchlist' });
      li.append(open, rm);
      frag.appendChild(li);
    });
    host.appendChild(frag);
    $('wl-empty').hidden = list.length > 0;
    $('wl-export').disabled = list.length === 0;
  }

  /* ---- Exports ---- */
  function exportPool() {
    const pool = poolList();
    if (!pool.length) return;
    downloadCsv('fpl-gw' + (state.meta.next_gw || 'x') + '-players.csv', [CSV_HEAD].concat(pool.map(csvRow)));
    toast('Exported ' + pool.length + ' players to CSV');
  }
  function exportWatchlist() {
    const list = state.watchlist.map((id) => state.byId.get(id)).filter(Boolean);
    if (!list.length) { toast('Watchlist is empty'); return; }
    downloadCsv('fpl-watchlist.csv', [CSV_HEAD].concat(list.map(csvRow)));
    toast('Exported ' + list.length + ' watchlist players');
  }

  /* ---- Toast ---- */
  function toast(msg, undoFn) {
    const t = $('toast');
    $('toast-msg').textContent = msg;
    state.undo = typeof undoFn === 'function' ? undoFn : null;
    $('toast-undo').hidden = !state.undo;
    t.hidden = false;
    void t.offsetWidth;
    t.classList.add('is-on');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(hideToast, state.undo ? 5200 : 2400);
  }
  function hideToast() {
    const t = $('toast');
    t.classList.remove('is-on');
    state.undo = null;
    window.setTimeout(() => { if (!t.classList.contains('is-on')) t.hidden = true; }, 220);
  }

  /* =====================================================================
   *  EVENT BINDING (delegated, zero mousemove listeners)
   * ===================================================================== */
  function closestIn(e, sel) {
    const t = e && e.target;
    const node = t && t.nodeType === 3 ? t.parentElement : t;
    return node && node.closest ? node.closest(sel) : null;
  }

  function bindStatic() {
    const navGo = (e) => {
      const b = closestIn(e, '[data-go]');
      if (b) goScene(Number(b.dataset.go));
    };
    if ($('topnav')) $('topnav').addEventListener('click', navGo);
    if ($('bottom-nav')) $('bottom-nav').addEventListener('click', navGo);
    if ($('open-press')) $('open-press').addEventListener('click', () => goScene(6));
    if ($('pr-filter')) {
      $('pr-filter').addEventListener('click', (e) => {
        const b = closestIn(e, '[data-pr-filter]');
        if (!b) return;
        const next = b.dataset.prFilter;
        state.pressFilter = next === 'low' || next === 'high' ? next : 'all';
        renderPressRoom();
      });
    }
    if ($('pr-cards')) {
      $('pr-cards').addEventListener('click', (e) => {
        const b = closestIn(e, '[data-pr-pid]');
        if (b && setActive(b.dataset.prPid)) goScene(0);
      });
    }

    if ($('open-search')) $('open-search').addEventListener('click', () => openSheet());
    if ($('theme-toggle')) {
      $('theme-toggle').addEventListener('click', () => {
        const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
        applyTheme(cur === 'dark' ? 'light' : 'dark', true);
      });
    }
    if ($('bt-bank')) {
      const bankEl = $('bt-bank');
      bankEl.addEventListener('input', (e) => {
        const val = String(e.target.value || '').trim();
        if (val === '') {
          state.bankTenths = 0;
          renderBudgetTransfers();
          return;
        }
        if (!BANK_INPUT_RE.test(val)) return;
        state.bankTenths = parseBankTenths(val, state.bankTenths);
        renderBudgetTransfers();
      });
      bankEl.addEventListener('change', (e) => {
        state.bankTenths = parseBankTenths(e.target.value, 0);
        e.target.value = (state.bankTenths / 10).toFixed(1);
        renderBudgetTransfers();
      });
    }
    if ($('bt-ft')) {
      $('bt-ft').addEventListener('click', (e) => {
        const b = closestIn(e, '[data-bt-ft]');
        if (!b) return;
        state.btFt = b.dataset.btFt === '2' ? 2 : 1;
        renderBudgetTransfers();
      });
    }
    if ($('bt-filter')) {
      $('bt-filter').addEventListener('click', (e) => {
        const b = closestIn(e, '[data-bt-filter]');
        if (!b) return;
        const v = b.dataset.btFilter;
        state.btFilter = v === 'upgrade' || v === 'save' ? v : 'all';
        renderBudgetTransfers();
      });
    }
    if ($('open-watch')) $('open-watch').addEventListener('click', () => openSheet({ tab: 'watch' }));
    if ($('export-csv')) $('export-csv').addEventListener('click', exportPool);

    /* Scene 01 */
    $('sp-watch').addEventListener('click', () => { if (state.activeId !== null) toggleWatch(state.activeId); });
    $('sp-duel').addEventListener('click', () => duelPreset('spot'));

    const ribbon = $('sp-ribbon');
    const gateFrom = (e) => { const g = closestIn(e, '.gate'); return g ? Number(g.dataset.idx) : -1; };
    ribbon.addEventListener('pointerover', (e) => { if (canHover()) { const i = gateFrom(e); if (i >= 0) setLens(i); } });
    ribbon.addEventListener('focusin', (e) => { const i = gateFrom(e); if (i >= 0) setLens(i); });
    ribbon.addEventListener('click', (e) => { const i = gateFrom(e); if (i >= 0) setLens(i); });

    $('repl-seg').addEventListener('click', (e) => {
      const b = closestIn(e, '[data-rmode]');
      if (!b || b.dataset.rmode === state.replMode) return;
      state.replMode = b.dataset.rmode === 'cheaper' ? 'cheaper' : 'similar';
      renderStrip(activePlayer());
    });

    let stripTimer = 0;
    $('sp-strip').addEventListener('click', (e) => {
      const b = closestIn(e, '.frame');
      if (!b) return;
      const id = Number(b.dataset.id);
      window.clearTimeout(stripTimer);
      if (e.detail >= 2) {
        if (setActive(id)) toast('Opened in Overview');
        return;
      }
      stripTimer = window.setTimeout(() => openDuel(state.activeId, id, 'Transfer Replacement'), e.detail === 0 ? 0 : 260);
    });

    /* Scene 02 — SINGLE delegated click listener on #scene-1 */
    const sceneCap = $('scene-1');
    sceneCap.addEventListener('click', (e) => {
      const viewBtn = closestIn(e, '[data-cap-view]');
      if (viewBtn) {
        const nextView = viewBtn.dataset.capView;
        if (CAP_VIEW_LABELS[nextView]) {
          state.rendered.cap = true;
          state.capView = nextView;
          state.capSel = 0;
          renderCaptaincy();
        }
        return;
      }
      const mpBtn = closestIn(e, '[data-matchup-pos]');
      if (mpBtn) {
        const pos = mpBtn.dataset.matchupPos;
        if (pos === 'vs_fwd' || pos === 'vs_mid' || pos === 'vs_set_piece') {
          state.matchupPos = pos;
          renderTargetMatchups();
        }
        return;
      }
      const stageDuelBtn = closestIn(e, '[data-cap-duel]');
      if (stageDuelBtn) {
        launchCapDuel();
        return;
      }
      const muDuelBtn = closestIn(e, '[data-cap-duel-id]');
      if (muDuelBtn) {
        const topId = state.cap.top[0] ? state.cap.top[0].id : null;
        openDuel(state.activeId || topId, muDuelBtn.dataset.capDuelId, 'Fixture Target');
        return;
      }
      const spotBtn = closestIn(e, '[data-cap-spot]');
      if (spotBtn) {
        if (setActive(spotBtn.dataset.capSpot)) goScene(0);
        return;
      }
      const rowBtn = closestIn(e, '[data-cap-idx]');
      if (rowBtn) {
        const i = Number(rowBtn.dataset.capIdx);
        if (Number.isFinite(i)) {
          state.capSel = i;
          syncCapRows();
          renderCapStage();
        }
      }
    });
    sceneCap.addEventListener('dblclick', (e) => {
      if (closestIn(e, '[data-cap-idx]')) {
        const c = capCurrent();
        if (c && setActive(c.id)) goScene(0);
      }
    });

    /* Scene 03 */
    $('mk-view-seg').addEventListener('click', (e) => {
      const b = closestIn(e, '[data-mview]');
      if (!b) return;
      state.marketView = b.dataset.mview === 'ticker' ? 'ticker' : 'radar';
      renderMarket();
    });
    $('mk-my-alerts').addEventListener('click', (e) => {
      const b = closestIn(e, '[data-aid]');
      if (b && setActive(b.dataset.aid)) goScene(0);
    });
    $('tk-sort-seg').addEventListener('click', (e) => {
      const b = closestIn(e, '[data-tksort]');
      if (!b) return;
      const s = b.dataset.tksort;
      state.tickerSort = s === 'attack' || s === 'swing' ? s : 'fdr';
      renderFixtureTicker();
    });
    const floor = $('market-floor');
    floor.addEventListener('pointerover', (e) => {
      if (!canHover()) return;
      const r = closestIn(e, '.mk-row');
      if (r) setGhost(r.dataset.id);
    });
    floor.addEventListener('focusin', (e) => { const r = closestIn(e, '.mk-row'); if (r) setGhost(r.dataset.id); });
    floor.addEventListener('click', (e) => {
      const esc = closestIn(e, '.mk-escape');
      if (esc) { escapeTransfer(esc.dataset.id); return; }
      const r = closestIn(e, '.mk-row');
      if (!r) return;
      if (!state.byId.has(Number(r.dataset.id))) { toast('Player not in the live pool'); return; }
      setActive(r.dataset.id);
      goScene(0);
    });
    $('market-tabs').addEventListener('click', (e) => {
      const b = closestIn(e, '[data-mtab]');
      if (!b) return;
      state.marketTab = b.dataset.mtab === 'fallers' ? 'fallers' : 'risers';
      syncMarketTab();
    });

    /* Scene 04 */
    $('duel-p-spot').addEventListener('click', () => duelPreset('spot'));
    $('duel-p-cap').addEventListener('click', () => duelPreset('cap'));
    $('duel-p-mkt').addEventListener('click', () => duelPreset('mkt'));
    $('duel-arena').addEventListener('click', (e) => {
      const c = closestIn(e, '.chip');
      if (!c || !c.dataset.side) return;
      const side = c.dataset.side === 'a' ? 'a' : 'b';
      if (c.dataset.pick) { openSheet({ pickSide: side }); return; }
      const id = Number(c.dataset.id);
      if (!state.byId.has(id)) return;
      if (side === 'a') state.duelA = id; else state.duelB = id;
      state.duelSource = 'Custom Selection';
      renderDuel();
    });
    $('duel-swap').addEventListener('click', () => {
      const t = state.duelA;
      state.duelA = state.duelB;
      state.duelB = t;
      renderDuel();
    });
    $('duel-promote').addEventListener('click', () => {
      if (setActive(state.duelB)) { goScene(0); toast('Opened Player B in Overview'); }
    });

    /* View 5 — Players Database & Visuals */
    $('lab-seg').addEventListener('click', (e) => {
      const b = closestIn(e, '[data-lab]');
      if (!b) return;
      const m = b.dataset.lab;
      state.labMode = m === 'radar' || m === 'per90' || m === 'universe' ? m : 'table';
      renderLab();
    });
    $('uni-dim-seg').addEventListener('click', (e) => {
      const b = closestIn(e, '[data-dim]');
      if (!b) return;
      state.uniIso = b.dataset.dim !== '2d';
      syncSeg($('uni-dim-seg'), 'data-dim', state.uniIso ? '3d' : '2d');
      if (uni) uni.setIso(state.uniIso);
    });
    if ($('db-search')) {
      $('db-search').addEventListener('input', renderPlayerDatabase);
    }
    if ($('db-pos')) {
      $('db-pos').addEventListener('click', (e) => {
        const b = closestIn(e, '[data-dbpos]');
        if (!b) return;
        state.dbPos = POS_SET.has(b.dataset.dbpos) ? b.dataset.dbpos : 'ALL';
        renderPlayerDatabase();
      });
    }
    if ($('db-club')) {
      $('db-club').addEventListener('change', (e) => {
        const v = String(e.target.value || 'ALL');
        state.dbClub = v === 'ALL' || CLUB_CODE_RE.test(v) ? v : 'ALL';
        renderPlayerDatabase();
      });
    }
    if ($('db-sort')) {
      $('db-sort').addEventListener('change', (e) => {
        const v = String(e.target.value || 'pts');
        state.dbSort = ['pts', 'xp', 'form', 'price', 'tsb', 'xgi', 'min'].includes(v) ? v : 'pts';
        renderPlayerDatabase();
      });
    }
    if ($('db-tbody')) {
      $('db-tbody').addEventListener('click', (e) => {
        const cmpBtn = closestIn(e, '[data-db-cmp]');
        if (cmpBtn) {
          const cid = Number(cmpBtn.dataset.dbCmp);
          const baseId = state.activeId && state.activeId !== cid ? state.activeId : (state.players[0] ? state.players[0].id : cid);
          openDuel(baseId, cid, 'Player Database');
          return;
        }
        const row = closestIn(e, '[data-db-id]');
        if (row && setActive(row.dataset.dbId)) {
          goScene(0);
        }
      });
    }

    /* Scene 06 — Squad Lab & My Squad */
    if ($('sq-fpl-load')) {
      $('sq-fpl-load').addEventListener('click', () => { importSquadByFplId(); });
    }
    if ($('sq-fpl-id')) {
      $('sq-fpl-id').addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); importSquadByFplId(); }
      });
    }
    $('live-prov-toggle').addEventListener('click', () => {
      state.includeProvBonus = !state.includeProvBonus;
      renderLiveHub();
    });
    $('live-edit-btn').addEventListener('click', () => {
      if (!state.squad) return;
      state.editingSquad = !state.editingSquad;
      if (state.editingSquad) state.builderPicks = state.squad.starters.concat(state.squad.bench);
      renderLiveHub();
    });
    $('live-reset-btn').addEventListener('click', () => {
      state.squad = null;
      state.builderPicks = [];
      state.editingSquad = false;
      state.selectedTileId = null;
      state.swapSourceId = null;
      state.simEvents = [];
      state.leagues = [];
      state.bankTenths = 0;
      if ($('bt-bank')) $('bt-bank').value = '0.0';
      try {
        window.localStorage.removeItem(SQUAD_KEY);
        window.localStorage.removeItem(LEAGUES_KEY);
      } catch (_) { /* noop */ }
      renderLiveHub();
      toast('Squad cleared');
    });
    if ($('bxi-body')) {
      $('bxi-body').addEventListener('click', (e) => {
        if (closestIn(e, '[data-apply-bxi]')) applyBestXi();
      });
    }
    $('sqb-template').addEventListener('click', loadTemplateSquad);
    $('sqb-done').addEventListener('click', () => {
      state.editingSquad = false;
      renderLiveHub();
    });
    $('sqb-search').addEventListener('input', renderSquadBuilder);
    $('sqb-pos').addEventListener('click', (e) => {
      const b = closestIn(e, '[data-bpos]');
      if (!b) return;
      state.builderPos = POS_SET.has(b.dataset.bpos) ? b.dataset.bpos : 'ALL';
      renderSquadBuilder();
    });
    $('sqb-list').addEventListener('click', (e) => {
      const b = closestIn(e, '[data-bid]');
      if (b) toggleBuilderPick(b.dataset.bid);
    });
    const tileClick = (e) => {
      const t = closestIn(e, '[data-tid]');
      if (t) handleTileClick(t.dataset.tid);
    };
    $('sq-pitch').addEventListener('click', tileClick);
    $('sq-bench').addEventListener('click', tileClick);
    $('tb-cap').addEventListener('click', () => {
      if (!state.squad || !state.selectedTileId || !state.squad.starters.includes(state.selectedTileId)) return;
      if (state.squad.viceId === state.selectedTileId) state.squad.viceId = state.squad.captainId;
      state.squad.captainId = state.selectedTileId;
      saveSquad();
      renderLiveHub();
      const capAnchor = document.querySelector('#sq-pitch .sq-tile.is-captain .tok-head');
      spawnMicroBurst(capAnchor);
      toast('Captain updated');
    });
    $('tb-vice').addEventListener('click', () => {
      if (!state.squad || !state.selectedTileId || !state.squad.starters.includes(state.selectedTileId)) return;
      if (state.squad.captainId === state.selectedTileId) state.squad.captainId = state.squad.viceId;
      state.squad.viceId = state.selectedTileId;
      saveSquad();
      renderLiveHub();
      toast('Vice-Captain updated');
    });
    $('tb-swap').addEventListener('click', () => {
      if (!state.selectedTileId) return;
      state.swapSourceId = state.swapSourceId === state.selectedTileId ? null : state.selectedTileId;
      renderLiveHub();
    });
    $('tb-spot').addEventListener('click', () => {
      if (state.selectedTileId && setActive(state.selectedTileId)) goScene(0);
    });
    $('tb-rm').addEventListener('click', () => {
      if (!state.selectedTileId) return;
      openSheet({ replaceSquadId: state.selectedTileId });
    });
    if ($('tb-del')) {
      $('tb-del').addEventListener('click', () => {
        if (!state.squad || !state.selectedTileId) return;
        const target = state.byId.get(state.selectedTileId);
        const remaining = state.squad.starters.concat(state.squad.bench).filter((id) => id !== state.selectedTileId);
        state.builderPicks = remaining;
        state.builderPos = target ? target.pos : 'ALL';
        state.editingSquad = true;
        state.selectedTileId = null;
        state.swapSourceId = null;
        renderLiveHub();
        toast(target ? 'Removed ' + target.web_name + ' — select a ' + target.pos + ' below' : 'Player removed — select replacement');
      });
    }
    const tsInspect = (e) => {
      const b = closestIn(e, '[data-pid]');
      if (b && setActive(b.dataset.pid)) goScene(0);
    };
    $('live-threats').addEventListener('click', tsInspect);
    $('live-shields').addEventListener('click', tsInspect);
    $('wi-btns').addEventListener('click', (e) => {
      const b = closestIn(e, '[data-wi]');
      if (b) simulateWhatIf(b.dataset.wi);
    });
    $('wi-reset').addEventListener('click', () => {
      state.simEvents = [];
      renderLiveHub();
      toast('Simulation reset');
    });

    /* Sheet */
    $('sheet-backdrop').addEventListener('click', closeSheet);
    $('sheet-close').addEventListener('click', closeSheet);
    $('sheet-tabs').addEventListener('click', (e) => {
      const b = closestIn(e, '.st-btn');
      if (!b) return;
      state.sheetTab = b.dataset.tab === 'watch' ? 'watch' : 'search';
      syncSheetTab();
    });
    let searchTimer = 0;
    const input = $('sheet-input');
    input.addEventListener('input', () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(runSearch, 90);
    });
    input.addEventListener('keydown', (e) => {
      const n = state.results.length;
      if (e.key === 'ArrowDown' && n) { e.preventDefault(); state.resIdx = (state.resIdx + 1) % n; syncResIdx(); }
      else if (e.key === 'ArrowUp' && n) { e.preventDefault(); state.resIdx = (state.resIdx - 1 + n) % n; syncResIdx(); }
      else if (e.key === 'Enter' && n) { e.preventDefault(); pickResult(state.results[state.resIdx].player.id); }
    });
    $('sheet-results').addEventListener('click', (e) => {
      const b = closestIn(e, '.res-row');
      if (b) pickResult(b.dataset.id);
    });
    $('sheet-chips').addEventListener('click', (e) => {
      const c = closestIn(e, '[data-prompt]');
      if (!c) return;
      input.value = c.dataset.prompt;
      runSearch();
      input.focus({ preventScroll: true });
    });
    $('f-pos').addEventListener('click', (e) => {
      const b = closestIn(e, '[data-pos]');
      if (!b) return;
      state.pos = POS_SET.has(b.dataset.pos) ? b.dataset.pos : 'ALL';
      applyFilters();
    });
    $('f-club').addEventListener('change', (e) => {
      const v = String(e.target.value || 'ALL');
      state.club = v === 'ALL' || CLUB_CODE_RE.test(v) ? v : 'ALL';
      applyFilters();
    });
    $('f-qf').addEventListener('click', (e) => {
      const c = closestIn(e, '[data-qf]');
      if (!c || !(c.dataset.qf in state.qf)) return;
      const k = c.dataset.qf;
      state.qf[k] = !state.qf[k];
      if (k === 'nailed' && state.qf.nailed) state.qf.rotation = false;
      if (k === 'rotation' && state.qf.rotation) state.qf.nailed = false;
      applyFilters();
    });
    $('f-reset').addEventListener('click', () => {
      state.pos = 'ALL';
      state.club = 'ALL';
      Object.keys(state.qf).forEach((k) => { state.qf[k] = false; });
      applyFilters();
    });
    $('wl-list').addEventListener('click', (e) => {
      const rm = closestIn(e, '[data-rm]');
      if (rm) { toggleWatch(rm.dataset.rm); return; }
      const open = closestIn(e, '.res-row');
      if (open) pickResult(open.dataset.id);
    });
    $('wl-export').addEventListener('click', exportWatchlist);
    $('toast-undo').addEventListener('click', () => {
      const fn = state.undo;
      hideToast();
      if (fn) fn();
    });

    /* Global keys */
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (state.sheetOpen) { e.preventDefault(); closeSheet(); }
        return;
      }
      if (state.sheetOpen) {
        if (e.key === 'Tab') trapFocus(e);
        return;
      }
      const t = e.target;
      const tag = t && t.tagName ? t.tagName : '';
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag) || (t && t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey || !ready) return;
      if (e.key === '/') { e.preventDefault(); openSheet(); return; }
      if (/^[1-7]$/.test(e.key)) { goScene(Number(e.key) - 1); return; }
      if (e.key === 's' || e.key === 'S') { if (state.activeId !== null) toggleWatch(state.activeId); return; }
      if (e.key === 'd' || e.key === 'D') { duelPreset('spot'); }
    });
  }

  function trapFocus(e) {
    const nodes = Array.from($('sheet').querySelectorAll('button:not([disabled]):not([tabindex="-1"]), input, select'))
      .filter((n) => n.offsetParent !== null);
    if (!nodes.length) return;
    const first = nodes[0];
    const last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* =====================================================================
   *  FAST BOOT (zero artificial delay)
   * ===================================================================== */
  function initScenes() {
    document.querySelectorAll('.scene').forEach((s, si) => {
      if (si !== 0) { s.inert = true; s.setAttribute('aria-hidden', 'true'); }
    });
  }

  function hidePreloader() {
    const pre = $('preloader');
    if (pre) pre.hidden = true;
  }

  function showError(msg) {
    const e = $('load-error');
    e.hidden = false;
    e.textContent = 'Could not load the live FPL data (' + msg + '). Serve the web/ folder over HTTP and refresh.';
    hidePreloader();
  }

  async function boot() {
    initScenes();
    initTheme();
    if ($('brand-name')) $('brand-name').textContent = APP_NAME;
    if ($('brand-tag')) $('brand-tag').textContent = APP_TAGLINE;
    initNavIndicator();
    loadWatchlist();
    loadLeagues();
    buildCapChrome();
    bindStatic();

    let data;
    try {
      const res = await fetch(DATA_URL, { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      data = await res.json();
    } catch (err) {
      showError(err && err.message ? String(err.message) : 'network error');
      return;
    }
    ingest(data);
    if (!state.players.length) { showError('empty player list'); return; }

    if ($('gw-chip')) {
      $('gw-chip').textContent = 'GW ' + (state.meta.next_gw || state.meta.current_gw || '—');
    }
    if ($('upd-chip')) {
      $('upd-chip').textContent = 'Updated ' + formatUpdatedStamp(state.meta.updated_at);
    }

    const deep = readUrl();
    const capTop = state.cap.top[0];
    const startId = deep !== null && state.byId.has(deep) ? deep
      : capTop && state.byId.has(Number(capTop.id)) ? Number(capTop.id)
        : state.players[0].id;

    ready = true;
    setActive(startId);
    syncWatchUI();
    goScene(0, { force: true });
    hidePreloader();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
