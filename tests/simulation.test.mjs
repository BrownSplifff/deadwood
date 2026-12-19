import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { Dogs, findDogPack } from '../js/dogs.js';
import { DESERT_PLAN } from '../js/world.js';
import { SPAWN, biomeWeights } from '../js/biomes.js';
import { nearby, climate } from '../js/regions.js';
globalThis.document = { createElement: () => createCanvas(1, 1) };
const { Simulation } = await import('../server/simulation.mjs');
const messages = [];
const sim = new Simulation({ seed: 1337, level: 'Standard' }, (event, data, id) =>
  messages.push({ event, data, id }),
);
const join = (id, slot) => sim.receive({ id, slot, type: 'enter', name: id });
test('multiplayer waits 30 seconds and spawns one wave zombie per survivor', () => {
  const game = new Simulation({ seed: 1337, level: 'Standard' }, () => {});
  for (let slot = 0; slot < 4; slot++)
    game.receive({ id: String(slot), slot, type: 'enter', name: 'Player' + slot });
  game.world.findSpot = (x, z) => ({ x: x + 35, z });
  game.time = 29.94;
  game.step(0.05);
  assert.equal(game.zombies.count('wave'), 0);
  game.step(0.05);
  assert.equal(game.zombies.count('wave'), 4);
  assert.equal(game.nextWave, game.time + (game.sky.red ? 60 : 110));
});
join('a', 0);
join('b', 1);
const a = sim.players.get('a'),
  b = sim.players.get('b');
const act = (p, kind, data = {}) => sim.receive({ id: p.id, type: 'action', data: { kind, ...data } });
const input = (p, mask) =>
  sim.receive({ id: p.id, type: 'input', data: { seq: p.seq + 1, yaw: 0, pitch: 0, mask } });

test('dogs are rare and limited to the desert interior or a camp perimeter', () => {
  const world = {
    desert: { insideOf: () => null },
    inBuilding: () => false,
    desertWeight: () => 1,
    findSpot: (x, z) => ({ x: x + 40, z }),
  };
  const camps = [{ x: 530, z: 50 }];
  const find = (x, z, roll = 0.1) => findDogPack(world, camps, [{ pos: { x, z } }], roll);
  assert.equal(find(SPAWN.x, SPAWN.z), null);
  assert.equal(find(530, 116), null);
  assert.equal(find(530, 50).size, 1);
  assert.equal(find(575, 50), null); // candidate lies beyond camp
  assert.equal(find(1050, 0, 0.2), null);
  assert.equal(find(1050, 0, 0.02).size, 2);
  assert.equal(find(1450, 0), null);
});

test('an alerted dog turns back when its target leaves camp territory', () => {
  const dogs = new Dogs({ add() {} }, {
    hgt: () => 0, steer() {}, resolve() {},
  }, {}, {});
  const zone = { x: 530, z: 50, radius: 65 };
  dogs.spawnPack(590, 50, 1, zone);
  const dog = dogs.list[0];
  dog.x = 594;
  dog.z = 50;
  dog.state = 'chase';
  dogs.update(0.05, 1, { pos: { x: 597, z: 50 } }, true);
  assert.equal(dog.state, 'roam');
  assert.ok(dog.x < 594);
});

test('team locations and HP reach distant players and teleport uses the server position', () => {
  const frames = [];
  const game = new Simulation({ seed: 1337, level: 'Standard' }, (event, data, id) => {
    if (event === 'frame' && id === 'a') frames.push(data);
  });
  for (const [slot, id] of ['a', 'b'].entries()) game.receive({ type: 'enter', id, slot, name: id });
  const source = game.players.get('a'), target = game.players.get('b');
  source.body.pos.set(900, 0, 900);
  target.body.health = 37;
  const players = [source, target];
  game.frame(source, players);
  assert.deepEqual(frames.at(-1).team[1], {
    id: 'b', hp: 37, x: Math.round(target.body.pos.x), z: Math.round(target.body.pos.z),
  });
  const tp = id => game.receive({ id: 'a', type: 'action', data: { kind: 'teleport', id, x: 999 } });
  tp('a');
  tp('unknown');
  target.offline = true;
  tp('b');
  assert.equal(source.body.pos.x, 900);
  target.offline = false;
  source.body.vx = 5;
  tp('b');
  assert.ok(source.body.pos.distanceTo(target.body.pos) < 5);
  assert.equal(source.body.vx, 0);
  game.frame(source, players);
  assert.equal(frames.at(-1).teleported, true);
  game.frame(source, players);
  assert.equal(frames.at(-1).teleported, false);
});

test('new players start on sand about ten metres from the trees with four clear slots', () => {
  const weights = biomeWeights(SPAWN.x, SPAWN.z);
  assert.equal(weights.desert, 1);
  assert.equal(weights.hanging, 0);
  const chunk = sim.world.getChunkData(23,19);
  const trees = [...chunk.trees, ...chunk.deadTrees];
  const distance = Math.min(...trees.map(t => Math.hypot(t.x-SPAWN.x, t.z-SPAWN.z) - (t.radius ?? .38*t.s)));
  assert.ok(Math.abs(distance - 10) < 1, 'distance to the nearest trunk: ' + distance);
  assert.equal(a.body.yaw, SPAWN.yaw);
  assert.equal(a.body.pos.x, SPAWN.x);
  assert.equal(a.body.pos.z, SPAWN.z);
  for (let i = 0; i < 4; i++) {
    const x = SPAWN.x - 1.3 * i, z = SPAWN.z + i;
    assert.ok(sim.world.hgt(x,z) > 0);
    assert.equal(sim.world.blocked(x,z,.7), false);
  }
});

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

test('Ember Blade hits across its arc, respects range, cover and cooldown, and uses no ammo', () => {
  const game = new Simulation({ seed: 1337, level: 'Standard' }, () => {});
  game.receive({ type: 'enter', id: 'blade', name: 'Blade', slot: 0 });
  const p = game.players.get('blade');
  const { x, y, z } = p.body.pos;
  const target = (dx, dz) => {
    const e = game.zombies.spawn('walker', x + dx, z + dz);
    e.y = e.parts.root.position.y = y;
    e.parts.root.rotation.y = 0;
    return e;
  };
  const near = target(.86, -1.7), far = target(0, -4), behind = target(0, 1);
  const ammo = JSON.stringify(p.ammo);
  game.action(p, { kind: 'equip', index: 3 });
  const swing = () => {
    game.receive({ type: 'input', id: p.id, data: { seq: p.seq + 1, mask: 0, yaw: 0, pitch: 0 } });
    game.action(p, { kind: 'fire' });
  };
  game.time += .5;
  const ray = game.world.rayHit;
  game.world.rayHit = () => .5;
  swing();
  assert.equal(near.hp, 100);
  game.world.rayHit = ray;
  swing();
  assert.equal(p.shots, 1);
  game.time += .53;
  swing();
  assert.equal(near.dead, true);
  assert.equal(far.hp, 100);
  assert.equal(behind.hp, 100);
  assert.equal(p.kills, 1);
  game.action(p, { kind: 'reload' });
  assert.equal(p.reload, 0);
  assert.equal(JSON.stringify(p.ammo), ammo);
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
for (const kind of ['singularity', 'repulsion']) {
  test(kind + ' interrupts, moves and kills desert spellcasters in the active server camp', () => {
    const game = new Simulation({ seed: 1337, level: 'Standard' }, () => {});
    game.receive({ type: 'enter', id: 'caster', name: 'Caster', slot: 0 });
    const caster = game.players.get('caster');
    const cp = DESERT_PLAN.camps[0];
    const z = cp.z + (kind === 'singularity' ? 8 : 0);
    caster.body.pos.set(cp.x, game.world.hgt(cp.x, z), z);
    game.step(.05);
    caster.body.yaw = 0;
    const npcs = game.encounters.groups.get(cp.id).system;
    const { cultists } = npcs.camps.get(cp.id);
    const distance = c => Math.hypot(c.x - cp.x, c.z - cp.z);
    const before = cultists.map(distance);
    cultists[0].spellAt = game.time + .1;
    game.receive({ id: caster.id, type: 'action', data: { kind } });
    assert.ok(npcs.hostile.has(cp.id));
    assert.equal(cultists[0].spellAt, undefined);
    for (let i = 0; i < 90; i++) game.step(.05);
    assert.ok(cultists.some((c,i) => kind === 'singularity' ? distance(c) < before[i] - 1 : distance(c) > before[i] + 1));
    assert.ok(cultists.every(c => c.dead && npcs.killed.has(c.id)));
    assert.equal(npcs.spells.length, 0);
    assert.equal(caster.kills, cultists.length);
  });
}

test('SQLite checkpoint restores world and inventory only to the matching identity', async () => {
  const { snapshot, restore, openStore } = await import('../server/checkpoints.mjs');
  const { mkdtemp, rm } = await import('node:fs/promises');
  const dir = await mkdtemp('dist/checkpoint-');
  const file = dir + '/world.db';
  a.identity = 'owner';
  a.inv.add('coin', 7);
  sim.stones.active.add('camp');
  const expected = a.body.pos.toArray();
  sim.ambientAt = sim.time + 31;
  sim.encounters.nextNest = sim.time + 9;
  let store = await openStore(file, 'world');
  try {
    store.write(snapshot(sim));
    store.close();
    store = await openStore(file, 'world');
    const fresh = new Simulation({ seed: 1337, level: 'Standard' }, () => {});
    restore(fresh, store.read());
    assert.equal(fresh.ambientAt, sim.ambientAt);
    assert.equal(fresh.encounters.nextNest, sim.encounters.nextNest);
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
