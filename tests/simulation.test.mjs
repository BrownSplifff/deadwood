import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { DESERT_PLAN } from '../js/world.js';
import { nearby, climate } from '../js/regions.js';
globalThis.document = { createElement: () => createCanvas(1, 1) };
const { Simulation } = await import('../server/simulation.mjs');
const messages = [];
const sim = new Simulation({ seed: 1337, level: 'Standard' }, (event, data, id) =>
  messages.push({ event, data, id }),
);
const join = (id, slot) => sim.receive({ id, slot, type: 'enter', name: id });
join('a', 0);
join('b', 1);
const a = sim.players.get('a'),
  b = sim.players.get('b');
const act = (p, kind, data = {}) => sim.receive({ id: p.id, type: 'action', data: { kind, ...data } });
const input = (p, mask) =>
  sim.receive({ id: p.id, type: 'input', data: { seq: p.seq + 1, yaw: 0, pitch: 0, mask } });

test('regenerated chunk collision shapes and seed weather are stable', () => {
  const shape = () =>
    JSON.stringify(
      sim.world
        .getChunkData(18, 19)
        .cells.flat()
        .map((c) => [c.x, c.z, c.r, c.h]),
    );
  const snapshot = shape();
  sim.world.invalidateChunkData();
  assert.equal(shape(), snapshot);
  assert.ok(snapshot.length > 1000);
  assert.deepEqual(climate(307, 1337), climate(307, 1337));
  assert.notEqual(climate(307, 1337).rainState, climate(100, 1337).rainState);
  assert.ok(nearby({ x: 99, z: 0 }, { x: 101, z: 0 }));
  assert.ok(!nearby({ x: 99, z: 0 }, { x: 210, z: 0 }));
});

test('simultaneous pickup, invalid quantity and transfer', () => {
  sim.drop('med', a.body.pos, 1, undefined, 'shared');
  for (const p of [a, b]) act(p, 'pickup', { id: 'shared', count: 999 });
  assert.equal(a.inv.count('med') + b.inv.count('med'), 1);
  act(a, 'drop', { index: -1 });
  act(a, 'drop', { index: a.inv.indexOf('med') });
  const id = [...sim.loot.keys()].at(-1);
  act(b, 'pickup', { id });
  assert.equal(b.inv.count('med'), 1);
  assert.equal(a.inv.count('med'), 0);
});

test('server enforces cooldown, ammo, damage, shared kill and one drop', () => {
  a.body.pos.set(9, sim.world.hgt(9, 14), 14);
  b.body.pos.copy(a.body.pos);
  input(a, 0);
  input(b, 0);
  const e = sim.zombies.spawn('walker', 9, 10);
  e.y = a.body.pos.y;
  e.parts.root.position.y = e.y;
  e.hp = 1;
  const before = sim.loot.size;
  act(a, 'fire', { damage: 1e9 });
  act(a, 'fire');
  act(b, 'fire');
  assert.equal(a.ammo[0].mag, 29);
  assert.equal(e.dead, true);
  assert.equal(sim.loot.size, before + 1);
  assert.equal(a.kills + b.kills, 1);
  assert.equal(b.body.health, 100);
  a.ammo[0].mag = 0;
  a.cool = 0;
  act(a, 'fire');
  assert.equal(a.shots, 1);
});

test('horse trust and exclusive ownership', () => {
  sim.animals.spawn({ id: 'test', species: 'horse', x: 9, z: 14 });
  for (let i = 0; i < 5; i++) act(a, 'animal', { id: 'test' });
  act(b, 'animal', { id: 'test' });
  assert.equal(a.mount?.rider, 'a');
  assert.ok(!b.mount);
  act(a, 'animal', { id: 'test' });
  assert.ok(!a.mount);
});

test('revive requires continuous proximity and infection is fatal', () => {
  a.body.pos.copy(b.body.pos);
  sim.hurt(a, 100);
  for (let i = 0; i < 62; i++) {
    input(b, 128);
    sim.step(0.05);
  }
  assert.equal(a.body.health, 40);
  a.inv.add('flesh', 6);
  for (let i = 0; i < 6; i++) act(a, 'use', { index: a.inv.indexOf('flesh') });
  assert.ok(a.fatal && a.down);
  for (let i = 0; i < 95; i++) {
    input(b, 128);
    sim.step(0.05);
  }
  assert.equal(a.body.health, 100);
  assert.equal(a.infection, 0);
});

test('separate regions get removals and re-entry restores stable IDs', () => {
  sim.drop('med', a.body.pos, 1, undefined, 'fixed');
  sim.frame(a, [a, b]);
  const pos = a.body.pos.clone();
  a.body.pos.set(1500, sim.world.hgt(1500, 1200), 1200);
  sim.step(0.05);
  sim.frame(a, [a, b]);
  assert.ok(messages.slice(-4).some((m) => m.id === 'a' && m.data.removed?.includes('loot:fixed')));
  a.body.pos.copy(pos);
  sim.frame(a, [a, b]);
  assert.equal(messages.at(-1).data.entities.filter((e) => e.id === 'fixed').length, 1);
});
test('simultaneous desert camp, railway, pyramid and worm region', () => {
  join('c', 2);
  join('d', 3);
  const points = [DESERT_PLAN.camps[0], sim.rail.coaches[0], sim.mummy.m, DESERT_PLAN.zones[0]];
  for (const [i, p] of [...sim.players.values()].entries()) {
    const { x, z } = points[i];
    p.body.pos.set(x, sim.world.hgt(x, z), z);
  }
  for (let i = 0; i < 120; i++) sim.step(0.05);
  assert.ok(sim.encounters.active.some((g) => g.kind === 'camp'));
  assert.ok(sim.rail.active.size);
  assert.ok(messages.some((m) => m.data.entities?.some((e) => e.kind === 'worm')));
  assert.ok(messages.some((m) => m.data.entities?.some((e) => e.kind === 'boss')));
});
test('SQLite checkpoint restores world and inventory only to the matching identity', async () => {
  const { snapshot, restore, openStore } = await import('../server/checkpoints.mjs');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const dir = await mkdtemp('dist/checkpoint-');
  const file = dir + '/world.db';
  a.identity = 'owner';
  a.inv.add('coin', 7);
  sim.stones.active.add('camp');
  const expected = a.body.pos.toArray();
  let store = await openStore(file, 'world');
  try {
    store.write(snapshot(sim));
    store.close();
    store = await openStore(file, 'world');
    const fresh = new Simulation({ seed: 1337, level: 'Standard' }, () => {});
    restore(fresh, store.read());
    fresh.receive({ id: 'new', name: a.name, slot: 0, type: 'enter', identity: 'stranger' });
    assert.equal(fresh.players.get('new').inv.count('coin'), 0);
    fresh.receive({ id: 'old', name: 'other', slot: 1, type: 'enter', identity: 'owner' });
    assert.equal(fresh.players.get('old').inv.count('coin'), 7);
    assert.deepEqual(fresh.players.get('old').body.pos.toArray(), expected);
    assert.ok(fresh.stones.active.has('camp'));
    assert.ok(fresh.loot.has('fixed'));
    fresh.step(0.05);
  } finally {
    store.close();
    await rm(file);
    await rm(dir, { recursive: true });
  }
});
