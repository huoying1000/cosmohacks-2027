// Import is transactional. Only finite, bounded, referentially valid graphs leave this module.
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const inRange = (v, lo, hi) => Number.isFinite(v) && lo <= v && v <= hi;
const tokenId = /^[A-Za-z0-9_-]{1,40}$/;
const kinds = ['entrance', 'path', 'ramp', 'stairs', 'skybridge'];
export const MAX_BYTES = 1024 * 1024;

export function validateCampus(raw) {
  const errors = [];
  const fail = () => ({ok: false, errors});
  try {
    const json = typeof raw === 'string' ? raw : JSON.stringify(raw, (_, value) => {
      if (typeof value === 'number' && !Number.isFinite(value)) throw Error('Non-finite number');
      return value;
    });
    if (!json || new TextEncoder().encode(json).length > MAX_BYTES) {
      errors.push('Provide a JSON object of at most 1 MiB.');
      return fail();
    }
    const c = JSON.parse(json);
    if (!object(c)) return {ok: false, errors: ['Expected a campus object.']};
    const check = (ok, path, message) => { if (!ok) errors.push(path + ' — ' + message); };
    const keys = (o, path, names) => {
      for (const key of Object.keys(o)) check(names.includes(key), path + '.' + key, 'unknown property');
    };
    const name = (value, path) => check(typeof value === 'string' && value.trim() && value.length <= 100, path, 'expected 1–100 characters');
    function rows(list, path, min, max, fields, fn) {
      if (!Array.isArray(list) || !inRange(list.length, min, max)) {
        errors.push(`${path} — expected an array of ${min}–${max} items`);
        return;
      }
      const seen = new Set();
      list.forEach((row, i) => {
        const p = `${path}[${i}]`;
        if (!object(row)) return errors.push(p + ' — expected an object');
        keys(row, p, fields.split(' '));
        if (fields.includes('id ')) {
          const id = row.id;
          const valid = typeof id === 'string' && (path === 'outdoor'
            ? id.startsWith('OUT:') && tokenId.test(id.slice(4))
            : tokenId.test(id) && id !== 'OUT' && id !== 'custom');
          check(valid && !seen.has(id), p + '.id', 'invalid or duplicate ID');
          seen.add(id);
          name(row.name, p + '.name');
        }
        for (const k of ['x','y','base','w','shaft']) {
          if (k in row) check(inRange(row[k], k === 'w' ? 40 : 0, k === 'shaft' ? 1 : 20000), p + '.' + k, 'invalid layout value');
        }
        fn(row, p);
      });
    }
    keys(c, 'campus', ['name','buildings','elevators','outdoor','links','scenarios','sampleSchedules','defaults','floorHeight','viewBox']);
    if ('viewBox' in c) check(Array.isArray(c.viewBox) && c.viewBox.length===4 &&
      c.viewBox.every((v,i)=>Number.isFinite(v) && (i<2 || v>0)), 'viewBox','expected four finite SVG coordinates with positive size');
    if (!('name' in c)) c.name = 'Local campus';
    name(c.name, 'name');
    if ('floorHeight' in c) check(c.floorHeight === 58, 'floorHeight', 'expected 58 or omit');
    c.floorHeight = 58;
    const buildings = new Map(), floors = new Set(), nodes = new Set(), lifts = new Set();
    rows(c.buildings, 'buildings', 1, 40, 'id name floors x w base', (b,p) => {
      if (!Number.isInteger(b.floors) || !inRange(b.floors,1,30)) return errors.push(p + '.floors — expected an integer from 1 to 30');
      buildings.set(b.id, b);
      for (let f=1; f<=b.floors; f++) floors.add(b.id + ':' + f);
    });
    check(floors.size <= 160, 'buildings', 'at most 160 floors total for local audits');
    floors.forEach(id => nodes.add(id));
    rows(c.elevators, 'elevators', 0, 30, 'id name building floors corridor shaft', (e,p) => {
      const b = buildings.get(e.building);
      check(b, p + '.building', 'unknown building');
      const valid = Array.isArray(e.floors) && inRange(e.floors.length,2,30)
        && new Set(e.floors).size === e.floors.length
        && e.floors.every(f => Number.isInteger(f) && inRange(f,1,b?.floors));
      check(valid,p + '.floors','provide at least two distinct floors in this building');
      if (valid) e.floors.sort((a,b) => a-b);
      check(inRange(e.corridor,0,1e6),p + '.corridor','expected 0–1000000 metres');
      lifts.add(e.id);
    });
    rows(c.outdoor, 'outdoor', 0, 80, 'id name x y', o => nodes.add(o.id));
    rows(c.links, 'links', 0, 800, 'a b kind meters label stepFree', (l,p) => {
      for (const k of ['a','b']) check(nodes.has(l[k]), p + '.' + k, 'unknown node ' + l[k]);
      check(l.a !== l.b,p,'endpoints must differ');
      check(kinds.includes(l.kind), p + '.kind','unknown link type');
      check(inRange(l.meters,0,1e6), p + '.meters','expected 0–1000000 metres');
      if (!('label' in l)) l.label = l.kind;
      name(l.label,p + '.label');
      if (!('stepFree' in l)) l.stepFree = l.kind !== 'stairs';
      check(typeof l.stepFree === 'boolean' && !(l.kind === 'stairs' && l.stepFree), p + '.stepFree','expected boolean, stairs must be false');
    });
    const endpoints = (o,p) => {
      for (const k of ['from','to']) check(floors.has(o[k]),p + '.' + k,'unknown building floor');
      check(Number.isInteger(o.periodMin) && inRange(o.periodMin,1,60), p + '.periodMin','expected 1–60 whole minutes');
    };
    const outages = (o,p) => check(Array.isArray(o.out) && new Set(o.out).size === o.out.length && o.out.every(id => lifts.has(id)),p + '.out','expected unique elevator IDs');
    if (!('scenarios' in c)) c.scenarios = [];
    rows(c.scenarios,'scenarios',0,50,'id name out',outages);
    if (!('sampleSchedules' in c)) c.sampleSchedules = [];
    rows(c.sampleSchedules,'sampleSchedules',0,20,'id name legs',(s,p) => {
      rows(s.legs,p + '.legs',2,6,'label from to periodMin',(l,key) => {
        name(l.label,key + '.label');
        endpoints(l,key);
      });
    });
    if (!('defaults' in c)) c.defaults = {};
    if (!object(c.defaults)) errors.push('defaults — expected an object');
    else {
      keys(c.defaults,'defaults',['from','to','periodMin','speed','wait','out']);
      const ids = [...floors];
      const d = c.defaults = {from:ids[0],to:ids.at(-1),speed:1,wait:45,periodMin:10,out:[],...c.defaults};
      endpoints(d,'defaults');
      outages(d,'defaults');
      check(inRange(d.speed,0.2,2),'defaults.speed','expected 0.2–2 m/s');
      check(inRange(d.wait,0,600),'defaults.wait','expected 0–600 seconds');
    }
    if (errors.length) return fail();
    if (!c.scenarios.some(s => !s.out.length) && c.scenarios.length < 50) {
      let id = 'clear';
      while (c.scenarios.some(s => s.id === id)) id += '_';
      c.scenarios.unshift({id, name:'All elevators running', out:[]});
    }
    layout(c);
    return {ok:true, campus:c, errors:[]};
  } catch (e) {
    errors.push('Invalid JSON — ' + e.message);
    return fail();
  }
}

function layout(c) {
  const h = c.floorHeight;
  const ground = Math.max(...c.buildings.map(b => b.floors)) * h + 62;
  const auto = c.buildings.some(b => b.x === undefined || b.w === undefined || b.base === undefined);
  let right = 40;
  for (const b of c.buildings) {
    const group = c.elevators.filter(e => e.building === b.id);
    if (auto) Object.assign(b,{x:right,base:ground,w:Math.max(144,group.length*32+40,Math.min(320,b.name.length*9))});
    if (group.some(e => e.shaft === undefined)) group.forEach((e,i) => e.shaft = (i+1)/(group.length+1));
    right = Math.max(right,b.x+b.w+64);
  }
  c.outdoor.forEach((o,i) => {
    o.x ??= Math.round(right*(i+1)/(c.outdoor.length+1));
    o.y ??= Math.max(...c.buildings.map(b => b.base)) + 44;
  });
  const x = Math.min(0,...c.buildings.map(b=>b.x-35),...c.outdoor.map(o=>o.x-15));
  const y = Math.min(0,...c.buildings.map(b=>b.base-b.floors*h-48),...c.outdoor.map(o=>o.y-25));
  const width = Math.max(right,...c.outdoor.map(o=>o.x+30))-x;
  const height = Math.max(...c.buildings.map(b=>b.base),...c.outdoor.map(o=>o.y))+50-y;
  c.viewBox = [x,y,width,height];
}

export function exportCampusJson(campus) {
  const {name, buildings, elevators, outdoor, links, scenarios, sampleSchedules, defaults, floorHeight} = campus;
  return JSON.stringify({name, buildings, elevators, outdoor, links, scenarios, sampleSchedules, defaults, floorHeight},null,2) + '\n';
}
