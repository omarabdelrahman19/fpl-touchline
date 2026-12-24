/* FPL Cinema — 100% English Natural-Language FPL Search Engine.
 * Client-side only, zero backend, zero external requests, zero Arabic terms.
 * Parses price caps ("under 5m"), ownership ("<10%", "differential"),
 * nailedness ("nailed", "rotation", "benched"), transfer momentum ("rising", "falling"),
 * positions (GKP/DEF/MID/FWD), form, xGI, fixtures, set-pieces, and captaincy. */
(function () {
  'use strict';

  const EXAMPLE_PROMPTS = Object.freeze([
    { text: 'Nailed budget defender under 5m with easy fixtures' },
    { text: 'In-form forward under 8m with rising transfers' },
    { text: 'Differential midfielder under 10% ownership with high xGI' },
    { text: 'Fixture-proof premium captain with penalty duties' },
  ]);

  const MAX_QUERY_LEN = 80;
  const NON_WORD_RE = /[^a-z0-9\s.<>=%-]+/gi;
  const MULTI_SPACE_RE = /\s+/g;
  const PRICE_CAP_RE = /(?:under|below|max|<=?)\s*(?:£|\$)?\s*(\d+(?:\.\d+)?)\s*m?\b/i;
  const TSB_CAP_RE = /(?:under|below|<|<=?)\s*(\d+(?:\.\d+)?)\s*%/i;

  function normalize(text) {
    return String(text || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(NON_WORD_RE, ' ')
      .replace(MULTI_SPACE_RE, ' ')
      .trim();
  }

  function hasAny(norm, list) {
    return list.some((w) => norm.includes(w));
  }

  function search(rawQuery, players, limit = 14) {
    const raw = String(rawQuery || '').slice(0, MAX_QUERY_LEN);
    const q = normalize(raw);
    const pool = Array.isArray(players) ? players : [];
    if (!q) return { results: [], tags: [] };

    const tags = [];
    let posFilter = null;
    if (hasAny(q, ['goalkeeper', 'keeper', 'gkp', 'gk'])) { posFilter = 'GKP'; tags.push('GKP'); }
    else if (hasAny(q, ['defender', 'fullback', 'center back', 'centre back', 'def'])) { posFilter = 'DEF'; tags.push('DEF'); }
    else if (hasAny(q, ['midfielder', 'midfield', 'winger', 'mid'])) { posFilter = 'MID'; tags.push('MID'); }
    else if (hasAny(q, ['forward', 'striker', 'attacker', 'fwd', 'st'])) { posFilter = 'FWD'; tags.push('FWD'); }

    let maxPrice = null;
    const priceMatch = raw.match(PRICE_CAP_RE);
    if (priceMatch) { maxPrice = Number(priceMatch[1]); tags.push('<= £' + maxPrice + 'm'); }
    const wantBudget = maxPrice === null && hasAny(q, ['cheap', 'budget', 'enabler', 'value']);
    if (wantBudget) tags.push('Budget');

    const wantPremium = hasAny(q, ['premium', 'captain', 'captaincy', 'fixture-proof', 'fixture proof', 'elite']);
    if (wantPremium) tags.push('Captaincy');

    let maxTsb = null;
    const tsbMatch = raw.match(TSB_CAP_RE);
    if (tsbMatch) { maxTsb = Number(tsbMatch[1]); tags.push('<' + maxTsb + '% TSB'); }
    else if (hasAny(q, ['differential', 'low owned', 'low-owned', 'punt'])) { maxTsb = 10.0; tags.push('<10% TSB'); }

    const wantNailed = hasAny(q, ['nailed', 'starter', 'minutes', 'regular', 'safe minutes']);
    if (wantNailed) tags.push('Nailed L5');

    const wantRotation = hasAny(q, ['rotation', 'benched', 'risk', 'minutes risk']);
    if (wantRotation) tags.push('Rotation Risk');

    const wantRising = hasAny(q, ['rising', 'price rise', 'transfers in', 'transfer', 'popular', 'rise watch']);
    if (wantRising) tags.push('Price Rising');

    const wantFalling = hasAny(q, ['falling', 'price drop', 'drop watch', 'sold']);
    if (wantFalling) tags.push('Price Falling');

    const wantForm = hasAny(q, ['form', 'hot', 'in-form', 'in form', 'streak']);
    if (wantForm) tags.push('High Form');

    const wantXgi = hasAny(q, ['xgi', 'xg', 'xa', 'threat', 'goals', 'attacking', 'shooting', 'creative']);
    if (wantXgi) tags.push('High xGI');

    const wantFix = hasAny(q, ['fixture', 'easy', 'best next', 'fdr', 'run', 'schedule']);
    if (wantFix) tags.push('Easy Fixtures');

    const wantSP = hasAny(q, ['penalty', 'penalties', 'pen', 'corner', 'free kick', 'set piece', 'set-piece']);
    if (wantSP) tags.push('Set-Pieces');

    const wantFlagged = hasAny(q, ['injured', 'flagged', 'doubt', 'suspended']);
    if (wantFlagged) tags.push('Flagged');

    const hasIntent = Boolean(
      posFilter || maxPrice !== null || wantBudget || wantPremium || maxTsb !== null
      || wantNailed || wantRotation || wantRising || wantFalling
      || wantForm || wantXgi || wantFix || wantSP || wantFlagged
    );

    if (!hasIntent) {
      const direct = pool
        .filter((p) => normalize(p.name + ' ' + p.web_name + ' ' + p.club + ' ' + p.club_short + ' ' + p.role_tag).includes(q))
        .sort((a, b) => b.total_points - a.total_points)
        .slice(0, limit)
        .map((p) => ({
          player: p,
          matchScore: 96,
          reasons: [p.club_short + ' · ' + p.pos, '£' + p.price.toFixed(1) + 'm · ' + p.total_points + ' pts'],
        }));
      return { results: direct, tags: direct.length ? ['Direct Match'] : [] };
    }

    const candidates = pool.filter((p) => {
      if (posFilter && p.pos !== posFilter) return false;
      if (maxPrice !== null && p.price > maxPrice) return false;
      if (maxTsb !== null && p.tsb > maxTsb) return false;
      if (wantNailed && p.nailed_status !== 'nailed') return false;
      if (wantRotation && p.nailed_status === 'nailed') return false;
      if (wantRising && (p.net_transfers_event || 0) <= 0) return false;
      if (wantFalling && (p.net_transfers_event || 0) >= 0) return false;
      if (wantFlagged && p.status === 'a') return false;
      return true;
    });

    const maxForm = Math.max(...pool.map((p) => p.form || 0), 1);
    const maxXgi90 = Math.max(...pool.map((p) => (p.stats ? p.stats.xgi_p90 : 0)), 0.1);
    const maxVal = Math.max(...pool.map((p) => p.value_season || 0), 1);
    const maxNet = Math.max(...pool.map((p) => Math.abs(p.net_transfers_event || 0)), 1);

    const scored = candidates.map((p) => {
      let pts = 40;
      const reasons = [];
      const xgi90 = p.stats ? p.stats.xgi_p90 : 0;

      if (wantForm) { pts += (p.form / maxForm) * 24; reasons.push('Form ' + p.form.toFixed(1)); }
      else { pts += (p.form / maxForm) * 8; }

      if (wantXgi) { pts += (xgi90 / maxXgi90) * 26; reasons.push(xgi90.toFixed(2) + ' xGI/90'); }
      else { pts += (xgi90 / maxXgi90) * 8; }

      if (wantFix) { pts += Math.max(0, (4.5 - p.fdr_avg) / 2.8) * 24; reasons.push('FDR ' + p.fdr_avg.toFixed(2)); }
      else { pts += Math.max(0, (4.0 - p.fdr_avg) / 2.5) * 6; }

      if (wantNailed) { pts += Math.min(1, (p.l5_avg_min || 0) / 90) * 14; reasons.push('L5 ' + Math.round(p.l5_avg_min || 0) + 'm avg'); }
      if (wantRising) {
        const net = p.net_transfers_event || 0;
        pts += (Math.max(0, net) / maxNet) * 22;
        reasons.push('+' + net.toLocaleString('en-US') + ' net');
      }
      if (wantFalling) {
        const net = p.net_transfers_event || 0;
        pts += (Math.max(0, -net) / maxNet) * 22;
        reasons.push(net.toLocaleString('en-US') + ' net');
      }
      if (wantBudget) { pts += (p.value_season / maxVal) * 20 + Math.max(0, (7.0 - p.price) * 3.0); reasons.push('£' + p.price.toFixed(1) + 'm · ' + p.value_season.toFixed(1) + ' pts/£'); }
      if (wantPremium) { pts += (p.price >= 8.0 ? 12 : 0) + (p.pen_order === 1 ? 12 : 0) + (p.total_points / 15); if (p.pen_order === 1) reasons.push('PEN #1'); }
      if (wantSP) {
        if (p.pen_order === 1) { pts += 18; reasons.push('PEN #1'); }
        if (p.corner_order === 1) { pts += 14; reasons.push('CORNERS #1'); }
        if (p.fk_order === 1) { pts += 10; reasons.push('FK #1'); }
      }
      if (maxTsb !== null) reasons.push(p.tsb.toFixed(1) + '% TSB');
      if (reasons.length < 2) reasons.push('£' + p.price.toFixed(1) + 'm · ' + p.total_points + ' pts');

      return {
        player: p,
        matchScore: Math.max(0, Math.min(99.4, Math.round(pts * 10) / 10)),
        reasons: reasons.slice(0, 3),
      };
    });

    scored.sort((a, b) => b.matchScore - a.matchScore || b.player.form - a.player.form);
    return { results: scored.slice(0, limit), tags };
  }

  window.FplSpatialSearch = Object.freeze({ search, EXAMPLE_PROMPTS, normalize });
})();
