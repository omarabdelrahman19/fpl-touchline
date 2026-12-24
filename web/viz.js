/* FPL CINEMA — Lightweight Visual Engines (100% vanilla ES6, zero external libraries).
 *  - createRadar(container, opts):   dual-polygon SVG radar with finite 240ms ease-out
 *  - createPer90(container):         per-90 percentile telemetry bars
 *  - createUniverse(host, opts):     UMAP tactical pitch with 1-click 2D / 3D Isometric
 *                                    CSS toggle, delegated events, and bezier arcs.
 * Zero continuous idle animation loops; all dynamic styles use CSS custom properties. */
(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const POS_SET = new Set(['GKP', 'DEF', 'MID', 'FWD']);
  const reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const num = (v, d) => { const n = Number(v); return Number.isFinite(n) ? n : (d === undefined ? 0 : d); };

  function svgEl(tag, attrs) {
    const node = document.createElementNS(SVG_NS, tag);
    if (attrs) Object.keys(attrs).forEach((k) => node.setAttribute(k, String(attrs[k])));
    return node;
  }
  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  /* =====================================================================
   *  DUAL-POLYGON RADAR (finite 240ms ease-out, 0% idle CPU)
   * ===================================================================== */
  function createRadar(container, opts) {
    const o = opts || {};
    const axes = Array.isArray(o.axes) ? o.axes : [];
    const n = Math.max(3, axes.length);
    const cx = 170, cy = 170, R = 116;
    container.textContent = '';

    const svg = svgEl('svg', { class: 'radar-svg', viewBox: '0 0 340 340', role: 'img', 'aria-label': o.label || 'Radar comparison' });
    const gRings = svgEl('g', { class: 'radar-rings' });
    const gAxes = svgEl('g', { class: 'radar-axes' });
    const gLabels = svgEl('g', { class: 'radar-labels' });
    const polyB = svgEl('polygon', { class: 'radar-poly poly-b' });
    const polyA = svgEl('polygon', { class: 'radar-poly poly-a' });
    const gDots = svgEl('g', { class: 'radar-dots' });

    const angleOf = (i) => -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const pt = (v, i) => {
      const r = (R * clamp(num(v), 0, 100)) / 100;
      return [cx + Math.cos(angleOf(i)) * r, cy + Math.sin(angleOf(i)) * r];
    };
    const pts = (vals) => vals.map((v, i) => pt(v, i).map((c) => c.toFixed(1)).join(',')).join(' ');

    for (let k = 1; k <= 4; k++) {
      gRings.appendChild(svgEl('polygon', { class: 'radar-ring', points: pts(new Array(n).fill(25 * k)) }));
    }
    const dotsA = [];
    for (let i = 0; i < n; i++) {
      const [x, y] = pt(100, i);
      gAxes.appendChild(svgEl('line', { class: 'radar-axis', x1: cx, y1: cy, x2: x.toFixed(1), y2: y.toFixed(1) }));
      const lx = cx + Math.cos(angleOf(i)) * (R + 24);
      const ly = cy + Math.sin(angleOf(i)) * (R + 24);
      const c = Math.cos(angleOf(i));
      const t = svgEl('text', {
        class: 'radar-label', x: lx.toFixed(1), y: ly.toFixed(1),
        'text-anchor': Math.abs(c) < 0.2 ? 'middle' : (c > 0 ? 'start' : 'end'),
        'dominant-baseline': 'middle',
      });
      t.textContent = axes[i] ? String(axes[i].label) : '';
      gLabels.appendChild(t);
      const d = svgEl('circle', { class: 'radar-dot', r: '3.2', cx: cx, cy: cy });
      dotsA.push(d);
      gDots.appendChild(d);
    }
    svg.append(gRings, gAxes, polyB, polyA, gDots, gLabels);
    container.appendChild(svg);

    const zeros = () => new Array(n).fill(0);
    let curA = zeros();
    let curB = zeros();
    let raf = 0;

    function draw(va, vb) {
      polyA.setAttribute('points', pts(va));
      polyB.setAttribute('points', pts(vb));
      for (let i = 0; i < n; i++) {
        const [x, y] = pt(va[i], i);
        dotsA[i].setAttribute('cx', x.toFixed(1));
        dotsA[i].setAttribute('cy', y.toFixed(1));
      }
    }
    function norm(vals) {
      const out = zeros();
      if (Array.isArray(vals)) for (let i = 0; i < n; i++) out[i] = clamp(num(vals[i]), 0, 100);
      return out;
    }
    function update(a, b) {
      if (raf) { window.cancelAnimationFrame(raf); raf = 0; }
      const tgtA = norm(a);
      const tgtB = b ? norm(b) : zeros();
      polyB.classList.toggle('is-hidden', !b);
      if (reducedMQ.matches) {
        curA = tgtA; curB = tgtB;
        draw(curA, curB);
        return;
      }
      const fromA = curA.slice();
      const fromB = curB.slice();
      const t0 = performance.now();
      const dur = 240;
      const maxFrames = Math.ceil(dur / 8) + 20;
      let frames = 0;
      const step = (now) => {
        frames += 1;
        const t = clamp((now - t0) / dur, 0, 1);
        const e = 1 - Math.pow(1 - t, 3);
        if (t >= 1 || frames >= maxFrames) {
          curA = tgtA; curB = tgtB;
          draw(curA, curB);
          raf = 0;
          return;
        }
        for (let i = 0; i < n; i++) {
          curA[i] = fromA[i] + (tgtA[i] - fromA[i]) * e;
          curB[i] = fromB[i] + (tgtB[i] - fromB[i]) * e;
        }
        draw(curA, curB);
        raf = window.requestAnimationFrame(step);
      };
      raf = window.requestAnimationFrame(step);
    }
    return { update };
  }

  /* =====================================================================
   *  PER-90 TELEMETRY (pure CSS transitions, zero JS loops)
   * ===================================================================== */
  function createPer90(container) {
    container.textContent = '';
    const list = el('div', 'p90-list');
    container.appendChild(list);
    const rows = new Map();

    function update(player, compare, metrics) {
      const p = player || {};
      const c = compare || null;
      const frag = document.createDocumentFragment();
      (Array.isArray(metrics) ? metrics : []).forEach((m) => {
        if (!m || !m.key) return;
        let row = rows.get(m.key);
        if (!row) {
          const r = el('div', 'p90-row');
          const cat = el('span', 'p90-cat', m.category || '');
          const lbl = el('span', 'p90-lbl', m.label || m.key);
          const track = el('span', 'p90-track');
          const fill = el('i', 'p90-fill');
          const ghost = el('i', 'p90-ghost');
          track.append(fill, ghost);
          const val = el('span', 'p90-val num');
          const pct = el('span', 'p90-pct num');
          r.append(cat, lbl, track, val, pct);
          frag.appendChild(r);
          row = { r, fill, ghost, val, pct };
          rows.set(m.key, row);
        }
        const stats = p.stats || {};
        const raw = stats[m.key] !== undefined ? stats[m.key] : p[m.key];
        const dec = clamp(num(m.decimals, 2), 0, 3);
        row.val.textContent = Number.isFinite(Number(raw)) ? Number(raw).toFixed(dec) : '—';
        const pc = clamp(num((p.percentiles || {})[m.key]), 0, 100);
        row.pct.textContent = 'P' + Math.round(pc);
        row.r.classList.toggle('is-elite', pc >= 85);
        row.r.classList.toggle('is-low', pc < 30);
        const gp = c ? clamp(num((c.percentiles || {})[m.key]), 0, 100) : -1;
        row.ghost.classList.toggle('is-hidden', gp < 0);
        row.fill.style.setProperty('--w', (pc / 100).toFixed(3));
        if (gp >= 0) row.ghost.style.setProperty('--g', (gp / 100).toFixed(3));
      });
      if (frag.childNodes.length) list.appendChild(frag);
    }
    return { update };
  }

  /* =====================================================================
   *  UMAP UNIVERSE — 1-click 2D / 3D Isometric CSS Toggle (zero JS loops)
   * ===================================================================== */
  function createUniverse(host, opts) {
    const o = opts || {};
    const BOARD_W = 1500, BOARD_H = 1000;
    host.textContent = '';

    const viewport = el('div', 'uni-viewport');
    viewport.setAttribute('aria-label', 'UMAP player universe');

    const board = el('div', 'uni-board is-iso');
    const turf = el('div', 'uni-turf');
    ['uni-mk uni-half', 'uni-mk uni-circle', 'uni-mk uni-box uni-box-l', 'uni-mk uni-box uni-box-r', 'uni-mk uni-six uni-six-l', 'uni-mk uni-six uni-six-r', 'uni-mk uni-spot']
      .forEach((c) => turf.appendChild(el('span', c)));

    const arcs = svgEl('svg', { class: 'uni-arcs', viewBox: '0 0 ' + BOARD_W + ' ' + BOARD_H, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    const gActive = svgEl('g', { class: 'arcs-active' });
    const gHover = svgEl('g', { class: 'arcs-hover' });
    arcs.append(gActive, gHover);

    const dotsLayer = el('div', 'uni-dots');
    board.append(turf, arcs, dotsLayer);
    viewport.appendChild(board);

    const tip = el('div', 'uni-tip');
    tip.hidden = true;
    const tipName = el('strong', 'uni-tip-name');
    const tipMeta = el('span', 'uni-tip-meta num');
    tip.append(tipName, tipMeta);

    const legend = el('div', 'uni-legend');
    ['GKP', 'DEF', 'MID', 'FWD'].forEach((p) => {
      const s = el('span', 'uni-leg');
      s.append(el('i', 'uni-leg-dot pos-' + p), document.createTextNode(p));
      legend.appendChild(s);
    });
    const readout = el('div', 'uni-readout num', '3D ISOMETRIC');
    host.append(viewport, tip, legend, readout);

    const dots = new Map();
    const pos = new Map();
    let activeId = null;
    let activeRepl = [];
    let hoverId = null;
    let filterSet = null;

    function setIso(on) {
      const iso = !!on;
      board.classList.toggle('is-iso', iso);
      readout.textContent = iso ? '3D ISOMETRIC' : '2D TACTICAL';
    }

    function setData(list) {
      const players = (Array.isArray(list) ? list : []).filter((p) => p && p.umap && Number.isFinite(Number(p.umap.x)) && Number.isFinite(Number(p.umap.y)));
      dotsLayer.textContent = '';
      dots.clear();
      pos.clear();
      if (!players.length) return;
      const xs = players.map((p) => Number(p.umap.x));
      const ys = players.map((p) => Number(p.umap.y));
      const minX = Math.min(...xs), maxX = Math.max(...xs);
      const minY = Math.min(...ys), maxY = Math.max(...ys);
      const spanX = maxX - minX || 1, spanY = maxY - minY || 1;
      const frag = document.createDocumentFragment();
      players.forEach((p) => {
        const id = Number(p.id);
        const nx = 5 + ((Number(p.umap.x) - minX) / spanX) * 90;
        const ny = 6 + ((Number(p.umap.y) - minY) / spanY) * 88;
        pos.set(id, [nx, ny]);
        const ps = POS_SET.has(p.pos) ? p.pos : 'MID';
        const b = el('button', 'uni-dot pos-' + ps);
        b.type = 'button';
        b.tabIndex = -1;
        b.dataset.id = String(id);
        b.setAttribute('aria-label', String(p.web_name || p.name || 'Player') + ', ' + String(p.club_short || '') + ' ' + ps);
        b.style.setProperty('--x', nx.toFixed(2));
        b.style.setProperty('--y', ny.toFixed(2));
        const head = el('span', 'uni-head');
        head.appendChild(el('span', 'uni-lbl', p.web_name || p.name || ''));
        b.appendChild(head);
        frag.appendChild(b);
        dots.set(id, b);
      });
      dotsLayer.appendChild(frag);
      refreshLit();
      applyFilterClasses();
      drawArcs(gActive, activeId, activeRepl, 'is-active');
    }

    function arcPath(fromId, toId) {
      const a = pos.get(fromId), b = pos.get(toId);
      const x1 = (a[0] / 100) * BOARD_W, y1 = (a[1] / 100) * BOARD_H;
      const x2 = (b[0] / 100) * BOARD_W, y2 = (b[1] / 100) * BOARD_H;
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy) || 1;
      const bend = Math.min(200, len * 0.34);
      const qx = mx - (dy / len) * bend;
      const qy = my + (dx / len) * bend;
      return 'M' + x1.toFixed(1) + ' ' + y1.toFixed(1) + ' Q' + qx.toFixed(1) + ' ' + qy.toFixed(1) + ' ' + x2.toFixed(1) + ' ' + y2.toFixed(1);
    }

    function drawArcs(group, fromId, toIds, cls) {
      group.textContent = '';
      if (fromId === null || fromId === undefined || !pos.has(fromId)) return;
      (toIds || []).forEach((id) => {
        if (!pos.has(id) || id === fromId) return;
        const d = arcPath(fromId, id);
        const glow = svgEl('path', { d, class: 'uni-arc-glow ' + cls, pathLength: '1' });
        const line = svgEl('path', { d, class: 'uni-arc ' + cls, pathLength: '1' });
        group.append(glow, line);
      });
    }

    function refreshLit() {
      dots.forEach((b, id) => {
        b.classList.toggle('is-active', id === activeId);
        b.classList.toggle('is-repl', id !== activeId && activeRepl.includes(id));
        b.classList.toggle('is-hover', id === hoverId);
      });
    }

    function applyFilterClasses() {
      dots.forEach((b, id) => b.classList.toggle('is-dim', !!filterSet && !filterSet.has(id) && id !== activeId));
    }

    function setActive(id, replIds) {
      activeId = Number(id);
      activeRepl = (replIds || []).map(Number);
      refreshLit();
      applyFilterClasses();
      drawArcs(gActive, activeId, activeRepl, 'is-active');
    }

    function setFilter(set) {
      filterSet = set instanceof Set ? set : null;
      applyFilterClasses();
    }

    function setHover(id, dotEl) {
      const next = id === null ? null : Number(id);
      if (next === hoverId) return;
      const prev = hoverId;
      hoverId = next;
      if (prev !== null && dots.has(prev)) dots.get(prev).classList.remove('is-hover');
      if (hoverId !== null && dots.has(hoverId)) dots.get(hoverId).classList.add('is-hover');
      if (hoverId === null || hoverId === activeId) {
        gHover.textContent = '';
        tip.hidden = true;
        viewport.classList.remove('has-hover');
        return;
      }
      viewport.classList.add('has-hover');
      const repl = typeof o.getReplacements === 'function' ? o.getReplacements(hoverId) : [];
      drawArcs(gHover, hoverId, repl, 'is-hover');
      const info = typeof o.describe === 'function' ? o.describe(hoverId) : null;
      if (info && dotEl) {
        const hr = host.getBoundingClientRect();
        const dr = dotEl.getBoundingClientRect();
        const tx = clamp(Math.round(dr.left - hr.left + 14), 8, Math.max(8, hr.width - 210));
        const ty = clamp(Math.round(dr.top - hr.top - 52), 8, Math.max(8, hr.height - 60));
        tip.style.setProperty('--tx', tx + 'px');
        tip.style.setProperty('--ty', ty + 'px');
        tipName.textContent = info.name;
        tipMeta.textContent = info.meta;
        tip.hidden = false;
      }
    }

    /* Single delegated listeners on dotsLayer (zero per-dot listeners, zero pointermove). */
    dotsLayer.addEventListener('pointerover', (e) => {
      if (e.pointerType !== 'mouse') return;
      const b = e.target.closest ? e.target.closest('.uni-dot') : null;
      if (b) setHover(b.dataset.id, b);
    });
    dotsLayer.addEventListener('pointerout', (e) => {
      const b = e.target.closest ? e.target.closest('.uni-dot') : null;
      const to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('.uni-dot') : null;
      if (b && b !== to) setHover(null);
    });
    viewport.addEventListener('pointerleave', () => setHover(null));
    dotsLayer.addEventListener('click', (e) => {
      const b = e.target.closest ? e.target.closest('.uni-dot') : null;
      if (b && typeof o.onSelect === 'function') o.onSelect(Number(b.dataset.id));
    });

    return { setData, setActive, setFilter, setIso };
  }

  window.FplViz = Object.freeze({ createRadar, createPer90, createUniverse });
})();
