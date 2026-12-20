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
