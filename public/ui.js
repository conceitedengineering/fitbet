// Small DOM helpers and the barbell odds figure.
import { EXERCISES, repLabel } from './shared/core.js';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'muted') (el.muted = true), el.setAttribute('muted', '');
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export function toast(message) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 3200);
}

export function avatar(name) {
  return h('span', { class: 'avatar', 'aria-hidden': 'true' }, (name || '?').slice(0, 1).toUpperCase());
}

export const pct = (share) => `${Math.round(share * 100)}%`;

export function when(iso) {
  const d = new Date(iso);
  const diff = d - Date.now();
  const days = Math.round(diff / 86400000);
  const fmt = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  if (diff < 0) return `closed ${fmt}`;
  if (days === 0) return `closes today`;
  if (days === 1) return `closes tomorrow`;
  if (days < 8) return `closes in ${days} days`;
  return `closes ${fmt}`;
}

export function exerciseSummary(byExercise) {
  const parts = Object.entries(byExercise)
    .sort((a, b) => b[1] - a[1])
    .map(([ex, reps]) => repLabel(ex, reps));
  return parts.length ? parts.join(', ') : 'nothing yet';
}

export function stakeLabel(exercise, reps) {
  return repLabel(exercise, reps);
}

export { EXERCISES };

/**
 * The barbell. Each side loads plates in proportion to its effort, heaviest
 * plates next to the collar, the way a real bar is loaded.
 */
export function barbell(pools, { big = false } = {}) {
  const NS = 'http://www.w3.org/2000/svg';
  const W = 320;
  const H = 96;
  const c = W / 2;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'barbell-figure');
  svg.setAttribute('aria-hidden', 'true');
  const el = (name, a) => {
    const n = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(a)) n.setAttribute(k, v);
    svg.append(n);
    return n;
  };
  el('rect', { x: 6, y: H / 2 - 3, width: W - 12, height: 6, rx: 3, fill: '#22252a' });
  el('rect', { x: c - 3, y: H / 2 - 9, width: 6, height: 18, rx: 1, fill: '#22252a' });

  const total = pools.total || 0;
  const slots = 8; // plates that fit on one sleeve
  const load = (effort) => (total === 0 ? 0 : Math.max(effort > 0 ? 1 : 0, Math.round((effort / total) * slots)));
  const heights = [88, 80, 72, 64, 58, 52, 46, 40];
  for (const [side, dir, colour] of [['yes', -1, '#2459e0'], ['no', 1, '#e0283c']]) {
    const n = load(pools[side].effort);
    let x = c + dir * 14;
    el('rect', { x: dir < 0 ? x - 6 : x, y: H / 2 - 13, width: 6, height: 26, rx: 1.5, fill: '#4a4f57' });
    x += dir * 9;
    for (let i = 0; i < n; i++) {
      const ph = heights[i];
      const pw = 13;
      el('rect', {
        class: 'plate',
        x: dir < 0 ? x - pw : x,
        y: (H - ph) / 2,
        width: pw,
        height: ph,
        rx: 3,
        fill: colour,
      });
      x += dir * (pw + 2.5);
    }
  }

  const yes = pools.yesShare;
  return h(
    'div',
    { class: `barbell${big ? ' big' : ''}`, role: 'img', 'aria-label': `${pct(yes)} chance of yes, ${pct(1 - yes)} chance of no` },
    h('div', { class: 'odds yes' }, pct(yes), h('small', {}, 'yes')),
    svg,
    h('div', { class: 'odds no' }, pct(1 - yes), h('small', {}, 'no'))
  );
}
