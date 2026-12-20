import campus, { floorY } from './campus-data.js';
import { plan, parseNode, nodeId, placeName, formatDuration } from './router.js';

const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const byId = (list, id) => list.find((x) => x.id === id);

const state = readHash() || { ...campus.defaults, out: [...campus.defaults.out] };

// ---------- controls ----------
function fillBuildings(sel) {
  sel.innerHTML = campus.buildings.map((b) => `<option value="${b.id}">${b.name}</option>`).join('');
}
function fillFloors(sel, bId, keep) {
  const b = byId(campus.buildings, bId);
  sel.innerHTML = Array.from({ length: b.floors }, (_, i) => `<option value="${i + 1}">Floor ${i + 1}</option>`).join('');
  sel.value = String(Math.min(keep || 1, b.floors));
}

function buildOutages() {
  const box = $('outages');
  for (const b of campus.buildings) {
    const lifts = campus.elevators.filter((e) => e.building === b.id);
    if (!lifts.length) continue;
    const group = document.createElement('div');
    group.className = 'out-group';
    group.innerHTML = `<span class="out-b">${b.name}</span>` + lifts.map((e) => `
      <label class="toggle"><input type="checkbox" value="${e.id}" name="out">
        <span>${e.name} <small>(floors ${e.floors[0]}–${e.floors.at(-1)})</small></span></label>`).join('');
    box.appendChild(group);
  }
  const ramp = document.createElement('p');
  ramp.className = 'hint';
  ramp.textContent = 'Willow Student Union has an interior ramp instead of an elevator.';
  box.appendChild(ramp);
  $('scenario').innerHTML = campus.scenarios.map((s) => `<option value="${s.id}">${s.name}</option>`).join('') + '<option value="custom">Custom</option>';
}

function syncControls() {
  const f = parseNode(state.from);
  const t = parseNode(state.to);
  $('from-b').value = f.building;
  fillFloors($('from-f'), f.building, f.floor);
  $('to-b').value = t.building;
  fillFloors($('to-f'), t.building, t.floor);
  $('period').value = state.periodMin;
  $('speed').value = state.speed;
  $('wait').value = state.wait;
  for (const cb of document.querySelectorAll('#outages input')) cb.checked = state.out.includes(cb.value);
  syncScenario();
}

function syncScenario() {
  const key = [...state.out].sort().join(',');
  const s = campus.scenarios.find((x) => [...x.out].sort().join(',') === key);
  $('scenario').value = s ? s.id : 'custom';
}

function num(el, lo, hi, fallback) {
  const v = Number(el.value);
  return Number.isFinite(v) && v >= lo && v <= hi ? v : fallback;
}

function readControls() {
  state.from = nodeId($('from-b').value, $('from-f').value);
  state.to = nodeId($('to-b').value, $('to-f').value);
  state.periodMin = num($('period'), 1, 60, campus.defaults.periodMin);
  state.speed = num($('speed'), 0.2, 2, campus.defaults.speed);
  state.wait = num($('wait'), 0, 600, campus.defaults.wait);
  state.out = [...document.querySelectorAll('#outages input:checked')].map((c) => c.value);
}

// ---------- URL state (shareable, nothing leaves the browser) ----------
function writeHash() {
  const p = new URLSearchParams({ from: state.from, to: state.to, period: state.periodMin, speed: state.speed, wait: state.wait, out: state.out.join(',') });
  history.replaceState(null, '', '#' + p.toString());
}
function readHash() {
  if (!location.hash) return null;
  const p = new URLSearchParams(location.hash.slice(1));
  const valid = (id) => {
    if (!id) return false;
    const { building, floor } = parseNode(id);
    const b = byId(campus.buildings, building);
    return b && floor >= 1 && floor <= b.floors;
  };
  const from = p.get('from');
  const to = p.get('to');
  if (!valid(from) || !valid(to)) return null;
  const numOr = (k, lo, hi, d) => { const v = Number(p.get(k)); return Number.isFinite(v) && v >= lo && v <= hi ? v : d; };
  const out = (p.get('out') || '').split(',').filter((id) => byId(campus.elevators, id));
  const d = campus.defaults;
  return { from, to, out, periodMin: numOr('period', 1, 60, d.periodMin), speed: numOr('speed', 0.2, 2, d.speed), wait: numOr('wait', 0, 600, d.wait) };
}

// ---------- results ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const liftName = (id) => byId(campus.elevators, id)?.name || id;

function render() {
  const r = plan(campus, state);
  const status = $('status');
  const alert = $('alert');
  const compare = $('compare');
  const steps = $('steps');
  const next = $('next');
  const there = placeName(campus, state.to);
  const period = `${state.periodMin}-minute passing period`;
  alert.innerHTML = '';
  next.innerHTML = '';
  $('steps-lead').textContent = '';
  compare.innerHTML = '';
  $('result').dataset.status = r.status;

  if (state.from === state.to) {
    status.innerHTML = `<p class="badge ok">You are already there</p><p>Start and destination are the same place.</p>`;
    steps.innerHTML = '';
    drawMap(r, []);
    return r;
  }

  if (r.status === 'fits' || r.status === 'late') {
    const fits = r.status === 'fits';
    const when = fits ? `${formatDuration(r.slackSec)} to spare in a ${period}` : `${formatDuration(-r.slackSec)} over a ${period}`;
    status.innerHTML = `<p class="badge ${fits ? 'ok' : 'warn'}">${fits ? 'Step-free route found' : 'Step-free route found, but tight'}</p>
      <p class="big">About <strong>${formatDuration(r.now.seconds)}</strong> to ${esc(there)}: ${when}.</p>`;
    if (r.outCount && r.detour) status.insertAdjacentHTML('beforeend', `<p>This is a detour around the closed elevator${r.outCount > 1 ? 's' : ''}.</p>`);
    else if (r.outCount) status.insertAdjacentHTML('beforeend', `<p>The closures you marked do not affect this trip.</p>`);
    compare.innerHTML = `
      <div><dt>Usual step-free route</dt><dd>${formatDuration(r.usual.seconds)}</dd></div>
      <div><dt>Today, with closures</dt><dd>${formatDuration(r.now.seconds)}</dd></div>
      <div><dt>Extra time</dt><dd>${r.extraSec > 0.5 ? '+' + formatDuration(r.extraSec) : 'none'}</dd></div>`;
    steps.innerHTML = r.directions.map((d) => `<li>${esc(d)}</li>`).join('');
    if (!fits) next.innerHTML = noteBlock(r, `My usual step-free route is closed or slow today, and the detour takes about ${formatDuration(r.now.seconds)}, longer than the ${period}. I may arrive a few minutes late to class.`);
    drawMap(r, r.now.legs);
    return r;
  }

  // blocked / never
  const closest = r.closest ? placeName(campus, r.closest) : null;
  const reopen = r.reopenedBy?.length ? `Reopening the ${r.reopenedBy.map(liftName).join(' or the ')} would restore a step-free route.` : '';
  status.innerHTML = `<p class="badge stop">No step-free route</p>
    <p class="big">With the elevators you marked as out, <strong>${esc(there)}</strong> cannot be reached without stairs in this example data.</p>`;
  alert.innerHTML = `<p class="alert-text"><span aria-hidden="true">⚠</span> Do not count on reaching ${esc(there)} step-free. ${esc(reopen)}</p>`;
  $('steps-lead').textContent = closest ? 'Route to the closest step-free point:' : '';
  if (closest) {
    compare.innerHTML = `<div><dt>Closest step-free point</dt><dd>${esc(closest)}</dd></div>
      <div><dt>Time to get there</dt><dd>${formatDuration(r.closestSeconds)}</dd></div>`;
    steps.innerHTML = r.directions.map((d) => `<li>${esc(d)}</li>`).join('');
  } else {
    steps.innerHTML = '';
  }
  next.innerHTML = `<h3>What you can do</h3>
    <ul class="todo">
      <li>Tell your instructor before class that the room is not reachable step-free today and ask about joining remotely, moving the session, or receiving materials.</li>
      <li>Check with your campus accessibility or facilities office for the latest elevator status and any alternative arrangements.</li>
      ${closest ? `<li>If meeting nearby helps, ${esc(closest)} is the closest point you can reach step-free in this data.</li>` : ''}
    </ul>` + noteBlock(r, `${there} is not reachable step-free today because the ${state.out.map(liftName).join(' and the ')} ${state.out.length > 1 ? 'are' : 'is'} out of service. Could we arrange a way for me to take part in today's class, such as joining remotely or meeting at an accessible location?`);
  drawMap(r, r.closest ? r.closestLegs || [] : []);
  return r;
}

function noteBlock(r, body) {
  const text = `Hi, this is [your name] from [course]. ${body} Thank you.`;
  return `<div class="note">
    <label for="note-text">Message draft (copy and edit, nothing is sent)</label>
    <textarea id="note-text" rows="4">${esc(text)}</textarea>
    <button type="button" id="copy-note" class="ghost">Copy message</button>
    <span id="copy-msg" class="hint" role="status"></span>
  </div>`;
}

// ---------- section map ----------
function el(name, attrs = {}, text) {
  const n = document.createElementNS(SVG, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (text != null) n.textContent = text;
  return n;
}

function pos(id) {
  const o = byId(campus.outdoor, id);
  if (o) return { x: o.x, y: o.y - 8 };
  const { building, floor } = parseNode(id);
  const b = byId(campus.buildings, building);
  return { x: b.x + b.w / 2, y: floorY(b, floor) + 14 };
}

function shaftX(liftId) {
  const e = byId(campus.elevators, liftId);
  const b = byId(campus.buildings, e.building);
  return b.x + b.w * e.shaft;
}

function legPoints(leg) {
  const a = pos(leg.from);
  const b = pos(leg.to);
  if (leg.edge.kind === 'elevator') {
    const x = shaftX(leg.edge.elevator);
    return [[a.x, a.y], [x, a.y], [x, b.y], [b.x, b.y]];
  }
  if (leg.edge.kind === 'ramp' && leg.from.startsWith('OUT') && leg.to.startsWith('OUT')) {
    return [[a.x, a.y], [700, b.y], [b.x, b.y]];
  }
  return [[a.x, a.y], [b.x, b.y]];
}

function drawMap(r, legs) {
  const svg = $('map');
  [...svg.querySelectorAll(':scope > g')].forEach((g) => g.remove());
  const base = el('g', { class: 'base' });
  const H = campus.floorHeight;
  // ground: lower quad, hill, upper quad
  base.appendChild(el('path', { class: 'ground', d: `M0 372 H560 L700 ${372 - H} H980 V430 H0 Z` }));
  base.appendChild(el('text', { x: 300, y: 398, class: 'g-label' }, 'Lower Quad'));
  base.appendChild(el('text', { x: 860, y: 398 - H, class: 'g-label' }, 'Upper Quad'));
  // hill steps & ramp
  base.appendChild(el('path', { class: 'stairs-out', d: `M565 372 l12 -10 l12 -10 l12 -10 l12 -10 l12 -10 l12 -8` }));
  base.appendChild(el('text', { x: 612, y: 352, class: 'g-label ramp-label', transform: 'rotate(-22 612 352)' }, 'ramp'));

  const out = new Set(state.out);
  for (const b of campus.buildings) {
    const g = el('g', { class: 'bldg' });
    const top = b.base - b.floors * H;
    g.appendChild(el('rect', { x: b.x, y: top, width: b.w, height: b.floors * H, rx: 3 }));
    for (let f = 1; f <= b.floors; f++) {
      const y = b.base - f * H;
      if (f > 1) g.appendChild(el('line', { x1: b.x, x2: b.x + b.w, y1: y + H, y2: y + H, class: 'slab' }));
      g.appendChild(el('text', { x: b.x + 6, y: y + 16, class: 'fl' }, String(f)));
    }
    // internal stairs, drawn as a zig-zag near the middle
    const sx = b.x + b.w * 0.55;
    g.appendChild(el('path', { class: 'stairs', d: `M${sx} ${b.base} V${top}` }));
    g.appendChild(el('text', { x: b.x + b.w / 2, y: top - 8, class: 'b-name', 'text-anchor': 'middle' }, b.name));
    base.appendChild(g);
  }
  for (const e of campus.elevators) {
    const b = byId(campus.buildings, e.building);
    const x = shaftX(e.id);
    const y1 = floorY(b, e.floors[0]) + H / 2;
    const y2 = floorY(b, e.floors.at(-1)) - H / 2;
    const closed = out.has(e.id);
    base.appendChild(el('rect', { x: x - 7, y: y2, width: 14, height: y1 - y2, class: closed ? 'shaft closed' : 'shaft' }));
    if (closed) base.appendChild(el('text', { x, y: (y1 + y2) / 2 + 5, class: 'x-mark', 'text-anchor': 'middle' }, '✕'));
  }
  for (const l of campus.links.filter((x) => x.kind === 'skybridge')) {
    const a = pos(l.a);
    const b = pos(l.b);
    const y = a.y - 14 + H / 2 - 18;
    base.appendChild(el('rect', { x: Math.min(a.x, b.x), y: y - 5, width: Math.abs(b.x - a.x), height: 10, class: 'bridge' }));
  }
  svg.appendChild(base);

  const route = el('g', { class: 'route' });
  if (legs.length) {
    const pts = [];
    for (const leg of legs) for (const p of legPoints(leg)) pts.push(p);
    route.appendChild(el('polyline', { points: pts.map((p) => p.join(',')).join(' ') }));
    const s = pos(state.from);
    route.appendChild(el('circle', { cx: s.x, cy: s.y, r: 7, class: 'start' }));
    const end = pts.at(-1);
    route.appendChild(el('circle', { cx: end[0], cy: end[1], r: 7, class: r.status === 'blocked' || r.status === 'never' ? 'stop' : 'end' }));
  }
  const t = pos(state.to);
  if (r.status === 'blocked' || r.status === 'never') {
    route.appendChild(el('circle', { cx: t.x, cy: t.y, r: 9, class: 'target-blocked' }));
  }
  svg.appendChild(route);

  const closures = state.out.length ? `Out of service: ${state.out.map(liftName).join(', ')}.` : 'All elevators running.';
  const summary = r.status === 'fits' || r.status === 'late'
    ? `Route drawn from ${placeName(campus, state.from)} to ${placeName(campus, state.to)}.`
    : `No step-free route to ${placeName(campus, state.to)}.`;
  $('map-desc').textContent = `${summary} ${closures} The written steps list the same route.`;
}

// ---------- wiring ----------
function update() {
  readControls();
  syncScenario();
  writeHash();
  render();
}

function init() {
  fillBuildings($('from-b'));
  fillBuildings($('to-b'));
  buildOutages();
  syncControls();

  $('from-b').addEventListener('change', () => { fillFloors($('from-f'), $('from-b').value, 1); update(); });
  $('to-b').addEventListener('change', () => { fillFloors($('to-f'), $('to-b').value, 1); update(); });
  for (const id of ['from-f', 'to-f']) $(id).addEventListener('change', update);
  for (const id of ['period', 'speed', 'wait']) $(id).addEventListener('change', update);
  $('outages').addEventListener('change', update);
  $('scenario').addEventListener('change', () => {
    const s = byId(campus.scenarios, $('scenario').value);
    if (!s) return;
    for (const cb of document.querySelectorAll('#outages input')) cb.checked = s.out.includes(cb.value);
    update();
  });
  $('swap').addEventListener('click', swap);
  $('trip').addEventListener('submit', (e) => { e.preventDefault(); update(); });
  $('result').addEventListener('click', async (e) => {
    if (e.target.id !== 'copy-note') return;
    const text = $('note-text').value;
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { /* clipboard blocked */ }
    if (!ok) { $('note-text').select(); ok = document.execCommand && document.execCommand('copy'); }
    $('copy-msg').textContent = ok ? 'Copied. Paste it into your own email or chat.' : 'Select the text and copy it manually.';
  });
  document.addEventListener('keydown', (e) => {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    const k = e.key.toLowerCase();
    if (k === 's') { e.preventDefault(); swap(); $('swap').focus(); }
    if (k === 'r') { e.preventDefault(); $('result').focus(); }
  });
  window.addEventListener('hashchange', () => { const s = readHash(); if (s) { Object.assign(state, s); syncControls(); render(); } });
  writeHash();
  render();
}

function swap() {
  [state.from, state.to] = [state.to, state.from];
  syncControls();
  update();
}

init();
