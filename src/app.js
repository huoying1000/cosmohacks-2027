import example, { floorY } from './campus-data.js';
import { planSchedule, auditCampus, allNodes, plan, parseNode, nodeId, placeName, formatDuration } from './router.js';

import {validateCampus, exportCampusJson, MAX_BYTES} from './campus-schema.js';

let campus = validateCampus(example).campus;
let custom = false;
const $ = (id) => document.getElementById(id);
const SVG = 'http://www.w3.org/2000/svg';
const byId = (list, id) => list.find((x) => x.id === id);

const state = readHash() || { ...campus.defaults, out: [...campus.defaults.out] };

// ---------- controls ----------
function fillBuildings(sel) {
  sel.innerHTML = campus.buildings.map((b) => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
}
function fillFloors(sel, bId, keep) {
  const b = byId(campus.buildings, bId);
  sel.innerHTML = Array.from({ length: b.floors }, (_, i) => `<option value="${i + 1}">Floor ${i + 1}</option>`).join('');
  sel.value = String(Math.min(keep || 1, b.floors));
}

function buildOutages() {
  const box = $('outages');
  box.querySelectorAll('.out-group,.hint').forEach(n => n.remove());
  for (const b of campus.buildings) {
    const lifts = campus.elevators.filter((e) => e.building === b.id);
    if (!lifts.length) continue;
    const group = document.createElement('div');
    group.className = 'out-group';
    group.innerHTML = `<span class="out-b">${esc(b.name)}</span>` + lifts.map((e) => `
      <label class="toggle"><input type="checkbox" value="${e.id}" name="out">
        <span>${esc(e.name)} <small>(floors ${e.floors.length === e.floors.at(-1)-e.floors[0]+1 ? e.floors[0]+'–'+e.floors.at(-1) : e.floors.join(', ')})</small></span></label>`).join('');
    box.appendChild(group);
  }
  const ramp = document.createElement('p');
  ramp.className = 'hint';
  ramp.textContent = 'Willow Student Union has an interior ramp instead of an elevator.';
  if (!custom) box.appendChild(ramp);
  $('scenario').innerHTML = campus.scenarios.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('') + '<option value="custom">Custom</option>';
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
  const v = el.value.trim() ? Number(el.value) : NaN;
  return Number.isFinite(v) && v >= lo && v <= hi ? v : fallback;
}

function readControls() {
  state.from = nodeId($('from-b').value, $('from-f').value);
  state.to = nodeId($('to-b').value, $('to-f').value);
  state.periodMin = Math.round(num($('period'), 1, 60, campus.defaults.periodMin));
  state.speed = num($('speed'), 0.2, 2, campus.defaults.speed);
  state.wait = num($('wait'), 0, 600, campus.defaults.wait);
  state.out = [...document.querySelectorAll('#outages input:checked')].map((c) => c.value);
}

// ---------- URL state (shareable, nothing leaves the browser) ----------
function writeHash() {
  if (custom) return history.replaceState(null, '', location.pathname + location.search);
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
    return b && Number.isInteger(floor) && id === nodeId(building,floor) && floor >= 1 && floor <= b.floors;
  };
  const from = p.get('from');
  const to = p.get('to');
  if (!valid(from) || !valid(to)) return null;
  const numOr = (k, lo, hi, d) => { const v = Number(p.get(k) || NaN); return Number.isFinite(v) && v >= lo && v <= hi ? v : d; };
  const out = [...new Set((p.get('out') || '').split(',').filter(id => byId(campus.elevators,id)))];
  const d = campus.defaults;
  return { from, to, out, periodMin: numOr('period', 1, 60, d.periodMin), speed: numOr('speed', 0.2, 2, d.speed), wait: numOr('wait', 0, 600, d.wait) };
}

// ---------- results ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const liftName = (id) => byId(campus.elevators, id)?.name || id;

function render() {
  const key = JSON.stringify(state);
  if ($('result').dataset.trip === key) return;
  $('result').dataset.trip = key;
  const r = plan(campus, state);
  $('map').classList.toggle('wide',campus.viewBox[2]>1450);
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
    <p class="big"><strong>${esc(there)}</strong> is unreachable step-free ${r.status === "never" ? "even with every elevator running" : "with these closures"} in this model.</p>`;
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
    </ul>` + noteBlock(r, `${there} is not reachable step-free today according to the current campus model. Could we arrange a way for me to take part in today's class, such as joining remotely or meeting at an accessible location?`);
  drawMap(r, r.closest ? r.closestLegs || [] : []);
  return r;
}

function noteBlock(r, body) {
  const text = `Hi, this is [your name] from [course]. ${body} Thank you.`;
  return `<div class="note">
    <label for="note-text">Message draft (copy and edit, nothing is sent)</label>
    <textarea id="note-text" rows="4">${esc(text)}</textarea>
    <button type="button" id="copy-note" data-copy="note-text" class="ghost">Copy message</button>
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
  if (!custom && leg.edge.kind === 'ramp' && leg.from.startsWith('OUT') && leg.to.startsWith('OUT')) {
    return [[a.x, a.y], [700, b.y], [b.x, b.y]];
  }
  return [[a.x, a.y], [b.x, b.y]];
}

function drawMap(r, legs) {
  const svg = $('map');
  [...svg.querySelectorAll(':scope > g')].forEach((g) => g.remove());
  const base = el('g', { class: 'base' });
  const H = campus.floorHeight;
  svg.setAttribute('viewBox',campus.viewBox.join(' '));
  svg.style.width = custom ? `min(100%, ${Math.max(440,campus.viewBox[2]*1.5)}px)` : '100%';
  svg.style.setProperty('--map-width', Math.min(20000,campus.viewBox[2]*1.15)+'px');
  $('map-title').textContent = 'Side view of ' + campus.name;
  if (!custom) {
    // ground: lower quad, hill, upper quad
    base.appendChild(el('path', { class: 'ground', d: `M0 372 H560 L700 ${372 - H} H980 V430 H0 Z` }));
    base.appendChild(el('text', { x: 300, y: 398, class: 'g-label' }, 'Lower Quad'));
    base.appendChild(el('text', { x: 860, y: 398 - H, class: 'g-label' }, 'Upper Quad'));
    // hill steps & ramp
    base.appendChild(el('path', { class: 'stairs-out', d: `M565 372 l12 -10 l12 -10 l12 -10 l12 -10 l12 -10 l12 -8` }));
    base.appendChild(el('text', { x: 612, y: 352, class: 'g-label ramp-label', transform: 'rotate(-22 612 352)' }, 'ramp'));

  } else {
    for (const l of campus.links.filter(l=>l.kind !== 'skybridge')) {
      const a = pos(l.a), b = pos(l.b);
      base.appendChild(el('line',{x1:a.x,x2:b.x,y1:a.y,y2:b.y,class:l.stepFree?'walk':'stairs'}));
    }
  }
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
    g.appendChild(el('text', { x: b.x + b.w / 2, y: top - 8, class: 'b-name', 'text-anchor': 'middle' }, custom && b.name.length > (b.w+30)/7 ? b.name.slice(0,Math.floor(b.w/7))+'…' : b.name));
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
    base.appendChild(el('line', {x1:a.x,x2:b.x,y1:a.y,y2:b.y,class:l.stepFree?'bridge':'stairs'}));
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

// Schedule controls stay mounted when assumptions change, preserving keyboard focus.
let active = 1, legs = [], audit, auditKey;
const metrics = pairs => pairs.map(([label,value]) =>
  `<div><dt>${label}</dt><dd>${value}</dd></div>`).join('');
const duration = route => route.found ? formatDuration(route.seconds) : 'No route';
const places = () => allNodes(campus).filter(id => !id.startsWith('OUT:')).map(id =>
  `<option value="${id}">${esc(placeName(campus,id))}</option>`).join('');

function loadSample(sample) {
  const {from,to,periodMin} = state;
  legs = sample ? sample.legs.map(l=>({...l})) :
    [{from,to,periodMin,label:'Class 1'}, {from:to,to:from,periodMin,label:'Class 2'}];
  buildLegs();
}

function buildLegs() {
  const options = places();
  $('legs').innerHTML = legs.map((l,i) => `
    <fieldset class="leg" data-index="${i}">
      <legend>Transfer ${i+1}</legend>
      <div class="leg-fields">
        <label>Class<input type="text" maxlength="100" data-field="label"></label>
        <label>From<select data-field="from">${options}</select></label>
        <label>To<select data-field="to">${options}</select></label>
        <label>Minutes<input type="number" min="1" max="60" data-field="periodMin"></label>
      </div>
      <div class="row"><div id="leg-${i}"></div><div class="actions">
        <button class="ghost" data-inspect="${i}">Inspect on map</button>
        <button class="remove" data-remove="${i}" ${legs.length===2?'disabled':''}>Remove</button>
      </div></div>
    </fieldset>`).join('');
  for (const input of $('legs').querySelectorAll('[data-field]')) {
    input.value = legs[input.closest('fieldset').dataset.index][input.dataset.field];
  }
  $('add').disabled = legs.length >= 6;
}
function renderDay() {
  const day = planSchedule(campus,legs,state);
  const {fits,late,blocked,never,extraSec} = day.totals;
  $('day-summary').innerHTML = metrics([['On time',fits+' / '+legs.length],['Late',late],
    ['No route',blocked+never],['Extra on reachable trips','+'+formatDuration(extraSec)]]);
  $('repair').innerHTML = '<h3>Best Repair for Your Day</h3>' +
    (day.bestRepairs.map((r,i) => `<p><strong>${i+1}. ${esc(liftName(r.id))}</strong> · ${r.rescued} more on time · ${r.restored} reopened · ${formatDuration(r.savedSec)} saved</p>`).join('') +
      (day.bestRepairs.length ? '<small>Restore one at a time. Reopened trips can also be on time. Savings compare reachable trips only.</small>' : 'All elevators are running.'));
  const issues = [];
  day.legs.forEach((r,i) => {
    const tag = {fits:'On time',late:'Late',blocked:'Blocked',never:'No baseline route'}[r.status];
    const tone = r.status==='fits'?'ok':r.status==='late'?'warn':'stop';
    const detail = r.now.found
      ? `+${formatDuration(r.extraSec)} · ${formatDuration(Math.abs(r.slackSec))} ${r.slackSec>=0?'spare':'over'}`
      : r.closest ? 'Closest reachable floor · '+placeName(campus,r.closest) : 'No reachable floor in destination building';
    $('leg-'+i).innerHTML = `<span class="badge ${tone}">${tag}</span> Usual ${duration(r.usual)} → Today ${duration(r.now)}
      <div class="hint">${esc(detail)}</div>`;
    if (r.status !== 'fits') issues.push(`${r.label} at ${placeName(campus,r.to)} — ${r.now.found ? formatDuration(-r.slackSec)+' over my passing period' : 'no step-free route available'}.`);
  });
  $('daily').hidden = !issues.length;
  const draft = `Hello, my step-free transfers today may affect these classes:\n${issues.join('\n')}\nCould we arrange accessible locations, remote access or extra travel time? Thank you.`;
  if ($('day-note').dataset.original !== draft) {
    $('day-note').value = draft;
    $('day-note').dataset.original = draft;
    $('daily').querySelector('[role=status]').textContent = '';
  }
}

function renderAudit() {
  $('limit').value = state.periodMin;
  const key = [state.speed,state.wait,state.periodMin].join('/');
  if (key === auditKey) return;
  auditKey = key;
  audit = auditCampus(campus,state);
  const {pairs,reachablePairs,rows} = audit;
  const critical = rows.filter(r=>r.disconnectedPairs).length;
  $('audit-summary').innerHTML = metrics([['Ordered floor pairs',pairs],['Reachable at baseline',reachablePairs],
    ['Single points of failure',critical+' / '+rows.length]]);
  const brief = [`${campus.name} · ${$('source').textContent} · independent elevator failures`,
    `${reachablePairs} of ${pairs} ordered pairs accessible at baseline. ${state.periodMin} min between classes, ${state.speed} m/s, ${state.wait} s wait.`];
  $('risk').innerHTML = rows.map((r,i) => {
    const color = {critical:'stop',high:'warn',moderate:'middle',low:'ok'}[r.severity];
    const affected = r.disconnectedPairs+r.detourPairs;
    const pct = 100*affected/(reachablePairs||1);
    brief.push(`${i+1}. ${r.name} (${r.id}) · ${r.severity} · ${r.disconnectedPairs} disconnected, ${r.newlyLatePairs} newly late, ${r.detourPairs} detours (mean ${formatDuration(r.avgExtraSec)}, max ${formatDuration(r.maxExtraSec)}).`);
    return `<li><div class="row"><h3>${i+1}. ${esc(r.name)} <span class="badge ${color}">${r.severity}</span></h3>
      <button class="ghost" data-simulate="${i}">Simulate outage</button></div>
      <div class="track"><div class="${color}" style="width:${pct}%"></div></div>
      <div class="risk-numbers"><strong>${r.disconnectedPairs} disconnected</strong><strong>${r.newlyLatePairs} newly late</strong>
        <span>${r.detourPairs} detours</span><span>Max +${formatDuration(r.maxExtraSec)}</span></div>
      <p class="hint">${pct.toFixed(1)}% of reachable pairs affected · ${r.worstExample ? 'Inspect '+r.worstExample.from+' → '+r.worstExample.to : 'No impact on shortest times'}</p></li>`;
  }).join('') || '<li>No elevators to simulate.</li>';
  $('brief').value = brief.join('\n')+'\nPlease verify conditions on site. Counts refer to routes, not students.';
  document.querySelector('[data-copy="brief"]').nextElementSibling.textContent = '';
}

function refresh() {
  const stats = `${campus.buildings.length} buildings · ${campus.elevators.length} elevators · ${state.out.length} out`;
  $('stats').textContent = stats;
  $('data-info').textContent = [campus.name,$('source').textContent,stats].join(' · ');
  writeHash();
  if (active===1) render();
  if (active===2) renderDay();
  if (active===3) renderAudit();
}
function show(n) {
  active = n;
  for (let i=1;i<=4;i++) {
    $('tab'+i).tabIndex = i===n ? 0 : -1;
    $('tab'+i).setAttribute('aria-selected',String(i===n));
    $('panel'+i).hidden = i!==n;
  }
  refresh();
  $('tab'+n).focus();
}
function inspect({from,to,periodMin},out=state.out) {
  Object.assign(state,{from,to,periodMin,out});
  syncControls();
  show(1);
  $('result').focus();
}
function mount() {
  auditKey = null;
  delete $('result').dataset.trip;
  $('campus-name').textContent = campus.name;
  $('source').textContent = custom ? 'Local custom' : 'Synthetic demo';
  $('flag').textContent = custom ? 'Local data · session only' : 'Example Campus is fictional';
  fillBuildings($('from-b'));
  fillBuildings($('to-b'));
  buildOutages();
  syncControls();
  $('sample').innerHTML = campus.sampleSchedules.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('') +
    '<option value="custom">My schedule</option>';
  loadSample(campus.sampleSchedules[0]);
  $('editor').value = exportCampusJson(campus);
  refresh();
}

function update() {
  readControls();
  syncControls();
  refresh();
}
for (const side of ['from','to']) {
  $(side+'-b').onchange = () => { fillFloors($(side+'-f'),$(side+'-b').value,1); update(); };
  $(side+'-f').onchange = update;
}
for (const id of ['outages','period','speed','wait']) $(id).onchange = update;
$('scenario').onchange = () => {
  const s = byId(campus.scenarios,$('scenario').value);
  if (s) state.out = [...s.out];
  syncControls();
  refresh();
};
$('settings').onclick = () => $('settings').setAttribute('aria-expanded',String($('settings').getAttribute('aria-expanded')!=='true'));
$('trip').onsubmit = e => { e.preventDefault(); update(); };
$('swap').onclick = () => {
  [state.from,state.to] = [state.to,state.from];
  syncControls();
  show(1);
  $('swap').focus();
};
$('sample').onchange = () => {
  const sample = byId(campus.sampleSchedules,$('sample').value);
  if (sample) loadSample(sample);
  renderDay();
};
$('legs').onchange = e => {
  const input = e.target, key = input.dataset.field;
  const i = Number(input.closest('fieldset').dataset.index);
  const value = key === 'periodMin' ? Math.round(num(input,1,60,legs[i][key])) : input.value.trim() || 'Class '+(i+1);
  input.value = legs[i][key] = value;
  $('sample').value = 'custom';
  renderDay();
};
function editList(i) {
  $('sample').value = 'custom';
  buildLegs();
  renderDay();
  $('legs').children[i].querySelector('input').focus();
}
$('add').onclick = () => {
  legs.push({from:legs.at(-1).to,to:legs[0].from,label:'Class '+(legs.length+1),periodMin:state.periodMin});
  editList(legs.length-1);
};
$('legs').onclick = e => {
  const {remove,inspect:index} = e.target.dataset;
  if (remove !== undefined && legs.length>2) {
    legs.splice(Number(remove),1);
    editList(Math.min(Number(remove),legs.length-1));
  }
  if (index !== undefined) inspect(legs[index]);
};
$('limit').onchange = () => {
  state.periodMin = Math.round(num($('limit'),1,60,state.periodMin));
  syncControls();
  refresh();
};
$('risk').onclick = e => {
  const row = audit.rows[e.target.dataset.simulate];
  if (row) inspect(row.worstExample || state,[row.id]);
};
document.addEventListener('click',async e=>{
  if (!e.target.dataset.copy) return;
  const field = $(e.target.dataset.copy);
  if (!field) return;
  const reply = e.target.nextElementSibling;
  try {
    await navigator.clipboard.writeText(field.value);
    reply.textContent = 'Copied locally.';
  } catch {
    field.select();
    reply.textContent = 'Copy selected text with Ctrl+C or Command+C.';
  }
});

function report(errors=[],message='') {
  $('issues').textContent = errors.join('\n');
  $('editor').setAttribute('aria-invalid',String(errors.length>0));
  $('data-msg').textContent = message;
}
function apply(raw,isLocal) {
  const result = validateCampus(raw);
  if (!result.ok) {
    report(['Campus unchanged. Check the following:',...result.errors]);
    return;
  }
  custom = isLocal;
  campus = result.campus;
  Object.assign(state,campus.defaults);
  mount();
  report([],campus.name+' loaded. Trip, schedule and audit updated.');
}
$('download').onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([exportCampusJson(campus)],{type:'application/json'}));
  link.download = 'StepAround-campus.json';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
$('current').onclick = () => {
  $('editor').value = exportCampusJson(campus);
  report([],'Loaded current campus into the editor.');
};
$('pick').onclick = () => $('file').click();
$('zoom').onclick = () => {
  const large = $('zoom').getAttribute('aria-pressed') !== 'true';
  $('zoom').setAttribute('aria-pressed',String(large));
  $('map').classList.toggle('enlarged',large);
  $('zoom').textContent = large ? 'Fit map' : 'Enlarge map';
};
$('file').onchange = () => {
  const file = $('file').files[0];
  if (!file) return;
  $('file').value = '';
  if (file.size>MAX_BYTES) return report(['File exceeds 1 MiB. Campus unchanged.']);
  const reader = new FileReader();
  reader.onload = () => {
    $('editor').value = reader.result;
    report([],'File read locally. Review the JSON and apply when ready.');
  };
  reader.onerror = () => report(['Cannot read file. Campus unchanged.']);
  reader.readAsText(file);
};
$('apply').onclick = () => apply($('editor').value,true);
$('reset').onclick = () => apply(example,false);
document.querySelector('[role=tablist]').onclick = e => {
  const tab = e.target.closest('[role=tab]');
  if (tab) show(Number(tab.id.at(-1)));
};
document.querySelector('[role=tablist]').onkeydown = e => {
  const n = {ArrowRight:active%4+1,ArrowDown:active%4+1,ArrowLeft:(active+2)%4+1,ArrowUp:(active+2)%4+1,Home:1,End:4}[e.key];
  if (n) { e.preventDefault(); show(n); }
};
document.querySelector('.skip').onclick = e => { e.preventDefault(); $('tab'+active).focus(); };
document.addEventListener('keydown',e => {
  if (!e.altKey || e.ctrlKey || e.metaKey) return;
  const k = e.key.toLowerCase();
  if (/^[1-4]$/.test(k)) { e.preventDefault(); show(Number(k)); }
  if (k==='s') { e.preventDefault(); $('swap').click(); }
  if (k==='r') { e.preventDefault(); show(1); $('result').focus(); }
});
window.onhashchange = () => {
  if (custom) return;
  const s = readHash();
  if (s) { Object.assign(state,s); syncControls(); show(1); }
};
mount();
