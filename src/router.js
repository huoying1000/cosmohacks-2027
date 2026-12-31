// Step-free routing over a small campus graph. Pure functions, no DOM.

const STAIR_METERS = 12;
const SECONDS_PER_FLOOR = 5;

export function nodeId(buildingId, floor) {
  return `${buildingId}:${floor}`;
}

export function parseNode(id) {
  const [b, f] = id.split(':');
  return { building: b, floor: Number(f) };
}

/** Build an undirected edge list from campus data. */
export function buildEdges(campus) {
  const edges = [];
  let n = 0;
  for (const l of campus.links) {
    edges.push({ id: `L${n++}`, a: l.a, b: l.b, kind: l.kind, meters: l.meters, seconds: 0, label: l.label, stepFree: l.kind !== 'stairs' && l.stepFree !== false });
  }
  for (const b of campus.buildings) {
    for (let f = 1; f < b.floors; f++) {
      edges.push({ id: `S-${b.id}-${f}`, a: nodeId(b.id, f), b: nodeId(b.id, f + 1), kind: 'stairs', meters: STAIR_METERS, seconds: 0, label: `${b.name} stairs`, stepFree: false });
    }
  }
  for (const e of campus.elevators) {
    for (let i = 0; i < e.floors.length; i++) {
      for (let j = i + 1; j < e.floors.length; j++) {
        const fa = e.floors[i];
        const fb = e.floors[j];
        edges.push({
          id: `E-${e.id}-${fa}-${fb}`,
          a: nodeId(e.building, fa),
          b: nodeId(e.building, fb),
          kind: 'elevator',
          elevator: e.id,
          meters: e.corridor * 2,
          seconds: SECONDS_PER_FLOOR * Math.abs(fb - fa),
          label: e.name,
          stepFree: true,
        });
      }
    }
  }
  return edges;
}

export function allNodes(campus) {
  const ids = [];
  for (const b of campus.buildings) for (let f = 1; f <= b.floors; f++) ids.push(nodeId(b.id, f));
  for (const o of campus.outdoor) ids.push(o.id);
  return ids;
}

export function edgeSeconds(edge, opts) {
  const speed = opts.speed > 0 ? opts.speed : 1;
  let s = edge.meters / speed + edge.seconds;
  if (edge.kind === 'elevator') s += opts.wait ?? 0;
  return s;
}

function usable(edge, opts) {
  if (opts.stepFreeOnly !== false && !edge.stepFree) return false;
  if (edge.kind === 'elevator' && opts.out && opts.out.has(edge.elevator)) return false;
  return true;
}

/** Single-source Dijkstra. Returns {dist, prev} keyed by node id. */
export function shortestTree(campus, from, opts, edges = buildEdges(campus)) {
  const adj = new Map();
  for (const id of allNodes(campus)) adj.set(id, []);
  for (const e of edges) {
    if (!usable(e, opts)) continue;
    const w = edgeSeconds(e, opts);
    adj.get(e.a)?.push({ to: e.b, w, e });
    adj.get(e.b)?.push({ to: e.a, w, e });
  }
  const dist = new Map([[from, 0]]);
  const prev = new Map();
  const done = new Set();
  const queue = [[0, from]];
  while (queue.length) {
    let best = 0;
    for (let i = 1; i < queue.length; i++) if (queue[i][0] < queue[best][0]) best = i;
    const [d, u] = queue.splice(best, 1)[0];
    if (done.has(u)) continue;
    done.add(u);
    for (const { to, w, e } of adj.get(u) || []) {
      const nd = d + w;
      if (nd < (dist.get(to) ?? Infinity) - 1e-9) {
        dist.set(to, nd);
        prev.set(to, { from: u, edge: e });
        queue.push([nd, to]);
      }
    }
  }
  return { dist, prev };
}

function trace(tree, from, to) {
  const legs = [];
  let cur = to;
  while (cur !== from) {
    const p = tree.prev.get(cur);
    if (!p) return null;
    legs.unshift({ from: p.from, to: cur, edge: p.edge });
    cur = p.from;
  }
  return legs;
}

export function findRoute(campus, from, to, opts, edges) {
  const tree = shortestTree(campus, from, opts, edges);
  if (from === to) return { found: true, legs: [], seconds: 0, meters: 0 };
  if (!tree.dist.has(to)) return { found: false, tree };
  const legs = trace(tree, from, to);
  const meters = legs.reduce((s, l) => s + l.edge.meters, 0);
  return { found: true, legs, seconds: tree.dist.get(to), meters, tree };
}

function placeName(campus, id) {
  const o = campus.outdoor.find((x) => x.id === id);
  if (o) return o.name;
  const { building, floor } = parseNode(id);
  const b = campus.buildings.find((x) => x.id === building);
  return `${b ? b.name : building}, floor ${floor}`;
}

export { placeName };

/** Human-readable directions for a list of legs. */
export function describe(campus, legs) {
  return legs.map(({ from, to, edge }) => {
    const there = placeName(campus, to);
    const toFloor = to.startsWith('OUT:') ? null : parseNode(to).floor;
    switch (edge.kind) {
      case 'elevator':
        return `Take the ${edge.label} from floor ${parseNode(from).floor} to floor ${toFloor}.`;
      case 'entrance':
        return from.startsWith('OUT:') ? `Enter ${there} through the ${edge.label}.` : `Exit to the ${there} through the ${edge.label}.`;
      case 'skybridge':
        return `Cross the ${edge.label} (${edge.meters} m) to ${there}.`;
      case 'ramp':
        return `Use the ${edge.label} (${edge.meters} m) to ${there}.`;
      case 'stairs':
        return `Take the ${edge.label} to ${there}.`;
      default:
        return `Follow the ${edge.label} (${edge.meters} m) to the ${there}.`;
    }
  });
}

/**
 * Compare the usual step-free route (nothing out of service) with the
 * route under the current outages, and explain what blocks the trip.
 */
export function plan(campus, { from, to, out = [], speed = 1, wait = 45, periodMin = 10 }) {
  const edges = buildEdges(campus);
  const outSet = new Set(out);
  const base = { speed, wait, stepFreeOnly: true };
  const usual = findRoute(campus, from, to, { ...base, out: new Set() }, edges);
  const now = findRoute(campus, from, to, { ...base, out: outSet }, edges);
  const periodSec = periodMin * 60;
  const result = { from, to, usual, now, periodSec, outCount: outSet.size };

  if (now.found) {
    result.status = now.seconds <= periodSec ? 'fits' : 'late';
    result.extraSec = usual.found ? now.seconds - usual.seconds : 0;
    result.slackSec = periodSec - now.seconds;
    result.directions = describe(campus, now.legs);
    result.detour = usual.found && routeKey(usual) !== routeKey(now);
    return result;
  }

  result.status = usual.found ? 'blocked' : 'never';
  // Which single restored elevator would reopen a step-free route?
  result.reopenedBy = [...outSet].filter((id) => {
    const rest = new Set(outSet);
    rest.delete(id);
    return findRoute(campus, from, to, { ...base, out: rest }, edges).found;
  });
  result.closest = closestReachable(campus, from, to, now.tree);
  if (result.closest) {
    const r = findRoute(campus, from, result.closest, { ...base, out: outSet }, edges);
    result.closestSeconds = r.seconds;
    result.closestLegs = r.legs;
    result.directions = describe(campus, r.legs);
  } else {
    result.directions = [];
  }
  return result;
}

function routeKey(r) {
  return r.legs.map((l) => l.edge.id).join('|');
}

/** Nearest reachable floor in the destination building, else nothing. */
export function closestReachable(campus, from, to, tree) {
  if (to.startsWith('OUT:')) return null;
  const { building, floor } = parseNode(to);
  const b = campus.buildings.find((x) => x.id === building);
  let best = null;
  for (let f = 1; f <= b.floors; f++) {
    const id = nodeId(building, f);
    if (!tree.dist.has(id)) continue;
    const gap = Math.abs(f - floor);
    if (!best || gap < best.gap || (gap === best.gap && f < best.floor)) best = { id, gap, floor: f };
  }
  return best ? best.id : null;
}

export function formatDuration(sec) {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m === 0) return `${r} s`;
  return r === 0 ? `${m} min` : `${m} min ${r} s`;
}

// Restoring an unreachable trip has no finite time saving. Count it separately.
export function planSchedule(campus, legs, opts = {}) {
  const out = [...new Set(opts.out || [])].filter(id => campus.elevators.some(e => e.id === id));
  const settings = {speed:opts.speed ?? 1, wait:opts.wait ?? 45};
  const results = legs.map(l => ({label:l.label, periodMin:l.periodMin,
    ...plan(campus,{...settings,from:l.from,to:l.to,periodMin:l.periodMin,out})}));
  const totals = {fits:0,late:0,blocked:0,never:0,extraSec:0};
  for (const r of results) {
    totals[r.status]++;
    totals.extraSec += Math.max(0,r.extraSec || 0);
  }
  const edges = buildEdges(campus);
  const bestRepairs = out.map(id => {
    const remaining = new Set(out);
    remaining.delete(id);
    const row = {id,restored:0,rescued:0,savedSec:0};
    for (const r of results) {
      const after = findRoute(campus,r.from,r.to,{...settings,out:remaining},edges);
      if (!after.found) continue;
      if (r.status === 'blocked') row.restored++;
      if (r.status !== 'fits' && after.seconds <= r.periodSec) row.rescued++;
      if (r.now.found) row.savedSec += Math.max(0,r.now.seconds-after.seconds);
    }
    return row;
  }).sort((a,b) => b.rescued-a.rescued || b.restored-a.restored || b.savedSec-a.savedSec || a.id.localeCompare(b.id));
  return {legs:results, totals, bestRepairs};
}

// One tree per origin, reused across destinations. Compare independent failures
// against the same all-running baseline, regardless of today's checkboxes.
export function auditCampus(campus,{speed=1,wait=45,periodMin=10}={}) {
  const ids = allNodes(campus).filter(id=>!id.startsWith('OUT:'));
  const edges = buildEdges(campus);
  const periodSec = periodMin*60;
  const tree = (from,out) => shortestTree(campus,from,{speed,wait,out},edges).dist;
  const base = ids.map(from=>tree(from,new Set()));
  const pairs = ids.length*(ids.length-1);
  const reachablePairs = base.reduce((count,d,i)=>count+ids.filter(to=>to!==ids[i] && d.has(to)).length,0);
  const rows = campus.elevators.map(lift=>{
    const row = {id:lift.id,name:lift.name,disconnectedPairs:0,newlyLatePairs:0,
      detourPairs:0,avgExtraSec:0,maxExtraSec:0,worstExample:null};
    let sum = 0, rank = 0;
    const out = new Set([lift.id]);
    ids.forEach((from,i)=>{
      const now = tree(from,out);
      for (const to of ids) {
        if (from===to || !base[i].has(to)) continue;
        const usualSec = base[i].get(to), nowSec = now.get(to) ?? null;
        const extraSec = nowSec === null ? null : nowSec-usualSec;
        const late = nowSec > periodSec && usualSec <= periodSec;
        if (nowSec === null) row.disconnectedPairs++;
        else if (extraSec>1e-8) {
          row.detourPairs++;
          sum += extraSec;
          row.maxExtraSec = Math.max(row.maxExtraSec,extraSec);
          if (late) row.newlyLatePairs++;
        } else continue;
        const priority = nowSec===null ? 3 : late ? 2 : 1;
        const prev = row.worstExample;
        if (priority>rank || (priority===rank && (nowSec===null
            ? usualSec<prev.usualSec : extraSec>prev.extraSec))) {
          rank = priority;
          row.worstExample = {from,to,usualSec,nowSec,extraSec,periodMin};
        }
      }
    });
    row.avgExtraSec = row.detourPairs ? sum/row.detourPairs : 0;
    row.severity = ['low','moderate','high','critical'][rank];
    return row;
  }).sort((a,b)=>b.disconnectedPairs-a.disconnectedPairs || b.newlyLatePairs-a.newlyLatePairs ||
    b.avgExtraSec-a.avgExtraSec || a.id.localeCompare(b.id));
  return {pairs,reachablePairs,rows,periodMin};
}
