import { test } from 'node:test';
import assert from 'node:assert/strict';
import campus from '../src/campus-data.js';
import { plan, findRoute, buildEdges, formatDuration } from '../src/router.js';

const opts = { speed: 1, wait: 45, periodMin: 10 };

test('every link points at a real node', () => {
  const ids = new Set(campus.outdoor.map((o) => o.id));
  for (const b of campus.buildings) for (let f = 1; f <= b.floors; f++) ids.add(`${b.id}:${f}`);
  for (const e of buildEdges(campus)) {
    assert.ok(ids.has(e.a), e.a);
    assert.ok(ids.has(e.b), e.b);
  }
});

test('step-free routes never use stairs', () => {
  const r = plan(campus, { ...opts, from: 'MH:1', to: 'AR:3', out: [] });
  assert.equal(r.status, 'fits');
  assert.ok(r.now.legs.every((l) => l.edge.stepFree));
  assert.ok(r.now.legs.some((l) => l.edge.elevator === 'LB-E1'), 'climbs the hill inside the library');
  const noLib = plan(campus, { ...opts, from: 'MH:1', to: 'AR:3', out: ['LB-E1'] });
  assert.ok(noLib.now.legs.every((l) => l.edge.stepFree));
  assert.ok(noLib.now.legs.some((l) => l.edge.kind === 'ramp'), 'falls back to the switchback ramp');
});

test('stairs would be shorter, proving the filter matters', () => {
  const withStairs = findRoute(campus, 'SC:1', 'OUT:U1', { speed: 1, wait: 45, stepFreeOnly: false, out: new Set() });
  const stepFree = findRoute(campus, 'SC:1', 'OUT:U1', { speed: 1, wait: 45, out: new Set() });
  assert.ok(withStairs.seconds < stepFree.seconds);
});

test('one Science elevator out gives a slower detour', () => {
  const r = plan(campus, { ...opts, from: 'MH:3', to: 'SC:4', out: ['SC-E1'] });
  assert.equal(r.status, 'fits');
  assert.equal(r.detour, true);
  assert.ok(r.extraSec > 0);
  assert.ok(!r.now.legs.some((l) => l.edge.elevator === 'SC-E1'));
});

test('both Science elevators out blocks floor 4 and explains why', () => {
  const r = plan(campus, { ...opts, from: 'MH:3', to: 'SC:4', out: ['SC-E1', 'SC-E2'] });
  assert.equal(r.status, 'blocked');
  assert.deepEqual(r.reopenedBy.sort(), ['SC-E1', 'SC-E2']);
  assert.equal(r.closest, 'SC:3');
  assert.ok(r.directions.length > 0);
});

test('an unrelated outage leaves the usual route alone', () => {
  const r = plan(campus, { ...opts, from: 'MH:3', to: 'SC:4', out: ['AR-E1'] });
  assert.equal(r.detour, false);
  assert.equal(r.extraSec, 0);
});

test('slow pace can exceed the passing period', () => {
  const r = plan(campus, { ...opts, speed: 0.3, periodMin: 5, from: 'MH:4', to: 'AR:3', out: ['LB-E1'] });
  assert.equal(r.status, 'late');
  assert.ok(r.slackSec < 0);
});

test('same start and end is a zero-length trip', () => {
  const r = plan(campus, { ...opts, from: 'LB:2', to: 'LB:2', out: [] });
  assert.equal(r.status, 'fits');
  assert.equal(r.now.seconds, 0);
});

test('arts upper floors become unreachable without its only elevator', () => {
  const r = plan(campus, { ...opts, from: 'LB:1', to: 'AR:3', out: ['AR-E1'] });
  assert.equal(r.status, 'blocked');
  assert.equal(r.closest, 'AR:1');
  assert.deepEqual(r.reopenedBy, ['AR-E1']);
});

test('duration formatting', () => {
  assert.equal(formatDuration(0), '0 s');
  assert.equal(formatDuration(59.6), '1 min');
  assert.equal(formatDuration(135), '2 min 15 s');
});

import { allNodes, planSchedule, auditCampus } from '../src/router.js';
import { validateCampus, exportCampusJson } from '../src/campus-schema.js';

const floors = allNodes(campus).filter(x=>!x.startsWith('OUT:'));
const lifts = campus.elevators.map(e=>e.id);
const stem = campus.sampleSchedules[0].legs;
const both = ['SC-E2','SC-E1'];
const simple = {
  name:'Two halls',
  buildings:[{id:'A',name:'Alpha',floors:2},{id:'B',name:'Beta',floors:1}],
  elevators:[{id:'E',name:'Only lift',building:'A',floors:[2,1],corridor:0}],
  outdoor:[{id:'OUT:mid',name:'Garden'}],
  links:[{a:'A:1',b:'OUT:mid',meters:12,kind:'entrance',stepFree:true},
    {a:'B:1',b:'OUT:mid',meters:18,kind:'entrance',stepFree:true}]
};
const tiny = validateCampus(simple).campus;

test('all ordered floor pairs exclude stairs and closed lifts at baseline and under every single failure',()=>{
  const edges = buildEdges(campus);
  for (const id of [null,...lifts]) {
    const out = new Set(id ? [id] : []);
    for (const from of floors) for (const to of floors) {
      if (from===to) continue;
      const r = findRoute(campus,from,to,{...opts,out},edges);
      if (!r.found) continue;
      assert.ok(r.legs.every(l=>l.edge.stepFree && l.edge.kind!=='stairs' && !out.has(l.edge.elevator)));
      assert.equal(r.legs[0].from,from);
      assert.equal(r.legs.at(-1).to,to);
    }
  }
});

test('morning totals and savings include only reachable trips',()=>{
  const day = planSchedule(campus,stem,campus.defaults);
  assert.deepEqual(day.totals,{fits:2,late:2,blocked:0,never:0,extraSec:450});
  assert.equal(day.legs[0].slackSec,-100);
  assert.equal(day.legs[1].now.seconds,365);
  assert.equal(day.bestRepairs[0].savedSec,450);
  assert.equal(day.bestRepairs[0].rescued,2);
});
test('both closures rank on-time recoveries above ties in restored access',()=>{
  const day = planSchedule(campus,stem,{out:both});
  assert.deepEqual(day.bestRepairs,[
    {id:'SC-E1',restored:3,rescued:3,savedSec:0},
    {id:'SC-E2',restored:3,rescued:1,savedSec:0}]);
  assert.equal(day.legs[0].closest,'SC:3');
  assert.equal(day.totals.blocked,3);
  assert.equal(day.totals.extraSec,0);
});
test('when no one is late, savings break repair ties',()=>{
  const day = planSchedule(campus,[{...stem[0],periodMin:30}],{out:['AR-E1','SC-E1']});
  assert.deepEqual(day.bestRepairs.map(r=>r.savedSec),[150,0]);
  assert.equal(day.bestRepairs[0].rescued,0);
});
test('unreachable even at baseline is separate from an outage',()=>{
  const c = {...tiny,links:[]};
  const day = planSchedule(c,[{from:'A:2',to:'B:1',periodMin:5}],{out:['E']});
  assert.equal(day.totals.never,1);
  assert.equal(day.bestRepairs[0].restored,0);
  assert.equal(day.legs[0].closest,null);
});
test('all-running schedule yields no repair and no extra time',()=>{
  const day = planSchedule(campus,stem);
  assert.equal(day.totals.fits,4);
  assert.equal(day.totals.extraSec,0);
  assert.deepEqual(day.bestRepairs,[]);
});
test('three floors and one lift produce six ordered pairs and four losses',()=>{
  const a = auditCampus(tiny);
  assert.equal(a.pairs,6);
  assert.equal(a.reachablePairs,6);
  assert.equal(a.rows[0].disconnectedPairs,4);
  assert.equal(a.rows[0].severity,'critical');
  assert.equal(a.rows[0].worstExample.nowSec,null);
});
test('audit ignores current outages and ranks by losses, new delays, then average',()=>{
  const a = auditCampus(campus,{periodMin:5});
  assert.deepEqual(a,auditCampus(campus,{periodMin:5,out:both}));
  assert.equal(a.pairs,306);
  assert.equal(a.reachablePairs,306);
  assert.deepEqual(a.rows.map(r=>[r.id,r.disconnectedPairs,r.newlyLatePairs,r.detourPairs]),[
    ['MH-E1',66,0,2],['AR-E1',66,0,0],['LB-E1',34,24,106],['SC-E1',0,36,114],['SC-E2',0,0,0]]);
  assert.equal(a.rows[3].severity,'high');
  assert.equal(a.rows[4].worstExample,null);
  assert.equal(a.rows[2].maxExtraSec,235);
});
test('removing any lift never speeds a trip up and audit agrees with individual plans',()=>{
  for (const row of auditCampus(campus,{periodMin:5}).rows) {
    const setting = {...opts,periodMin:5,out:[row.id]};
    let lost=0, late=0, extra=0, detours=0;
    for (const from of floors) for (const to of floors) {
      if (from===to) continue;
      const r = plan(campus,{...setting,from,to});
      if (r.status==='blocked') lost++;
      if (r.status==='late' && r.usual.seconds<=300) late++;
      if (r.now.found) {
        assert.ok(r.extraSec>=0);
        if (r.extraSec>0) { detours++; extra+=r.extraSec; }
      }
    }
    assert.deepEqual([lost,late,detours,extra/(detours||1)],
      [row.disconnectedPairs,row.newlyLatePairs,row.detourPairs,row.avgExtraSec]);
    if (row.worstExample) {
      const r = plan(campus,{...setting,...row.worstExample});
      assert.equal(r.status,lost?'blocked':late?'late':'fits');
    }
  }
});
test('disconnected baseline pairs are excluded from failure counts',()=>{
  const a = auditCampus({...tiny,links:[]});
  assert.equal(a.reachablePairs,2);
  assert.equal(a.rows[0].disconnectedPairs,2);
});
test('coordinate-free graph gets a deterministic section without mutating input',()=>{
  const again = validateCampus(JSON.stringify(simple));
  assert.deepEqual(again.campus,tiny);
  assert.deepEqual(simple.elevators[0].floors,[2,1]);
  assert.equal(tiny.elevators[0].shaft,0.5);
  assert.ok(tiny.buildings[0].x+tiny.buildings[0].w<tiny.buildings[1].x);
  assert.ok(tiny.outdoor[0].y < tiny.viewBox[3]);
  assert.ok(tiny.viewBox.every(Number.isFinite));
  assert.equal(plan(tiny,{from:'A:2',to:'B:1'}).now.seconds,80);
});
test('both templates round-trip with derived dimensions regenerated',()=>{
  for (const raw of [tiny,campus]) {
    const c = validateCampus(raw).campus;
    const template = exportCampusJson(c);
    assert.ok(!template.includes('viewBox'));
    assert.deepEqual(validateCampus(template).campus,c);
  }
});
test('invalid roots, malformed JSON, unknown keys and non-finite costs fail safely',()=>{
  for (const raw of ['{','[]',null,0,{},'null',{...simple,bad:0},{...simple,elevators:[{...simple.elevators[0],corridor:Infinity}]}]) {
    const result = validateCampus(raw);
    assert.equal(result.ok,false);
    assert.ok(result.errors.length);
  }
});
const badInputs = [
  ['buildings',c=>c.buildings=[]],
  ['buildings[1].id',c=>c.buildings[1].id='A'],
  ['buildings[0].floors',c=>c.buildings[0].floors=31],
  ['elevators[0].building',c=>c.elevators[0].building='ZZ'],
  ['elevators[0].floors',c=>c.elevators[0].floors=[1,1]],
  ['elevators[0].corridor',c=>c.elevators[0].corridor=-1],
  ['outdoor[0].id',c=>c.outdoor[0].id='garden'],
  ['links[0].a',c=>c.links[0].a='A:3'],
  ['links[0].meters',c=>c.links[0].meters=-2],
  ['links[0].kind',c=>c.links[0].kind='teleport'],
  ['links[0].stepFree',c=>c.links[0].kind='stairs'],
  ['links[1].stepFree',c=>c.links[1].stepFree='true'],
  ['defaults.out',c=>c.defaults={out:['ghost']}],
  ['scenarios[0].out',c=>c.scenarios=[{id:'x',name:'x',out:['E','E']}]],
  ['sampleSchedules[0].legs',c=>c.sampleSchedules=[{id:'y',name:'y',legs:[]}]]
];
for (const [path,change] of badInputs) test('schema reports '+path,()=>{
  const c = structuredClone(simple);
  change(c);
  const result = validateCampus(c);
  assert.equal(result.ok,false);
  assert.ok(result.errors.some(error=>error.startsWith(path)),result.errors.join(', '));
});
