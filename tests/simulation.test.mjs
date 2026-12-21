import test from 'node:test';
import assert from 'node:assert/strict';
import { createCanvas } from '@napi-rs/canvas';
import { Dogs, findDogPack } from '../js/dogs.js';
import { DESERT_PLAN } from '../js/world.js';
import { SPAWN, biomeWeights } from '../js/biomes.js';
import { nearby, climate } from '../js/regions.js';
globalThis.document = { createElement: () => createCanvas(1, 1) };
const { Simulation, computeRewindMs, recordZombieHistory, getRewoundPos } = await import('../server/simulation.mjs');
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

test('Ember gun uses its own fifth slot and ammunition in co-op', () => {
  const game = new Simulation({ seed: 1337, level: 'Standard' }, () => {});
  game.receive({ type: 'enter', id: 'ember', name: 'Ember', slot: 0 });
  const p = game.players.get('ember');
  game.action(p, { kind: 'equip', index: 4 });
  assert.equal(p.gun, 4);
  game.time += .5;
  game.receive({ type: 'input', id: p.id, data: { seq: 1, mask: 0, yaw: 0, pitch: 0 } });
  game.action(p, { kind: 'fire' });
  assert.equal(p.ammo[4].mag, 7);
  assert.equal(p.ammo[0].mag, 30);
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
    game.mummy.defeated = true;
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

test('sandstorms never switch on daylight, and all three biomes cover equal areas', () => {
  for (let seconds = 0; seconds < 2400; seconds += 5)
    assert.equal(climate(seconds, 1337).daylight, 0);
  const areas = { desert: 0, forest: 0, wasteland: 0 };
  for (let x = -1980; x < 2000; x += 40) for (let z = -1980; z < 2000; z += 40) {
    const weights = biomeWeights(x, z);
    for (const name in areas) areas[name] += weights[name] / 10000;
  }
  for (const fraction of Object.values(areas)) assert.ok(Math.abs(fraction - 1 / 3) < .002);
});

test('city wrecks, high rises, loot and decayed enemies share a playable street grid', () => {
  const { world, zombies } = sim;
  assert.equal(world.cityBlocks.size, 108);
  for (const city of world.cities) {
    assert.equal(world.dominantBiome(city.x, city.z).id, 'wasteland');
    assert.equal(world.hgt(city.x, city.z), 6);
    assert.ok(sim.stones.nodes.some(n => n.name === city.name));
  }
  for (const block of world.cityBlocks.values()) {
    for (const obj of [...block.towers, ...block.cars]) assert.ok(world.blocked(obj.x, obj.z, .4));
    for (const item of block.loot) assert.ok(!world.blocked(item.x, item.z, .3));
  }
  const enemy = zombies.spawn('decayed', -600, -600, 'ambient');
  assert.equal(enemy.hp, 78 * zombies.hpMul);
  zombies.remove(enemy);
});

test('three guards, expanding arena, poison reflection and shared Eye unlock', () => {
  const game = new Simulation({ seed: 1337, level: 'Hard', ff: false }, () => {});
  const join = slot => {
    const id = String(slot);
    game.receive({ type: 'enter', slot, id, name: 'Ally' + slot });
    return game.players.get(id);
  };
  const [p, a, b] = [0, 1, 2].map(join);
  const cast = () => game.receive({ id: p.id, type: 'action', data: { kind: 'singularity' } });
  cast();
  assert.ok(!p.cast);
  game.action(p, { kind:'repulsion' });
  assert.ok(!p.cast);
  const boss = game.mummy, g = boss.G;
  p.body.pos.set(g.x - 12, g.F, g.z);
  boss.update(.05, 0, p.body, true);
  assert.equal(boss.actors.length, 3);
  assert.ok(boss.actors.every(a => a.active));
  assert.equal(boss.halo.scale.x, 19);
  const first = boss.m.hp;
  boss.damage(100);
  assert.equal(boss.m.hp, first - 55);
  for (const guard of boss.wings) guard.damage(10000);
  boss.advancePhase();
  assert.equal(boss.m.phase, 1);
  boss.damage(10000);
  boss.update(.05, 1, p.body, true);
  assert.equal(boss.m.phase, 2);
  assert.equal(boss.halo.scale.x, 27);
  assert.ok(boss.light.intensity > 500);
  assert.ok(boss.m.hp > first);
  boss.nextMagic = 0;
  boss.update(.05, 2, p.body, true);
  assert.ok(boss.field.pull);
  boss.field.age = 4;
  boss.influence(p.body, .05);
  assert.equal(p.body.stamina, 0);
  game.step(.05);
  assert.equal(p.body.stamina, 0);
  const hp = boss.m.hp;
  game.applyHit(p, { mummy: true, apply: n => boss.damage(n) }, 80);
  assert.equal(boss.m.hp, hp);
  assert.deepEqual([a.body.health, b.body.health], [80, 80]);
  b.inv.add('coin', 999);
  assert.equal(b.inv.canAdd('eye'), false);
  boss.damage(10000);
  assert.ok(boss.defeated);
  for (const ally of [p, a, b, join(3)]) assert.equal(ally.inv.count('eye'), 1);
  cast();
  assert.ok(p.cast.pull);
});

test('horse and camel replicas follow local prediction between network snapshots', async () => {
  const { replicas } = await import('../js/replicas.js');
  const player = { pos: { x: 0, y: 1, z: 0 }, vx: 18, vz: 0, hspeed: 18 };
  const animals = { records: new Map(), pose() {} };
  const state = replicas({ player, animals, G: { T: 0 }, world: { viewDist: 90 },
    npcs: { camps: new Map() }, weather: {}, SEED: 1337 });
  for (const species of ['horse', 'camel']) {
    const mount = { species, x: 0, y: 1, z: 0, yaw: 0, model: { root: {} }, deadT: 0 };
    animals.records.set('pet', mount);
    state.frame({ entities: [{ kind: 'animal', id: 'pet', species, rider: 'me',
      x: 0, y: 1, z: 0, yaw: 0, speed: 0 }], removed: [], seconds: 0 }, 'me');
    for (let i = 0; i < 6; i++) {
      player.pos.x += .3;
      state.animate(1/60);
      assert.equal(mount.x, player.pos.x);
      assert.equal(mount.speed, 18);
    }
    animals.mount = null;
    mount.target.x = 5;
    const old = mount.x;
    state.animate(1/60);
    assert.ok(mount.x > old && mount.x < 5);
  }
});

test('all four pyramid entrances reveal moving guards before any damage', () => {
  const game = new Simulation({ seed: 1337, level: 'Standard' }, () => {});
  game.receive({ type: 'enter', slot: 0, id: 'p', name: 'Scout' });
  const p = game.players.get('p'), boss = game.mummy, g = boss.G;
  for (const [dx, dz] of [[1,0], [-1,0], [0,1], [0,-1]]) {
    boss.reset();
    p.body.pos.set(g.x + dx * 27, g.F, g.z + dz * 27);
    const start = p.body.pos.clone();
    const initial = boss.actors.map(a => a.m.root.position.clone());
    game.step(.05);
    assert.ok(boss.actors.every(a => a.m.state === 'fight' && a.m.y === g.F));
    for (let i = 1; i < 100; i++) game.step(.05);
    assert.equal(p.body.health, 100);
    assert.ok(p.body.pos.distanceTo(start) < .1);
    for (const [i, a] of boss.actors.entries()) {
      assert.equal(a.m.state, 'fight');
      assert.ok(a.m.root.visible && a.canSee(p.body));
      assert.ok(a.m.root.position.distanceTo(initial[i]) > 1);
    }
    for (let i = 0; i < 100; i++) {
      game.step(.05);
      for (const a of boss.actors) {
        if (a.caster) assert.ok(a.projs.every(p => p.magic) && (!a.m.act || a.m.act.type === 'bandage'));
        else assert.ok(!a.projs.length && (!a.m.act || a.m.act.type === 'melee'));
      }
    }
    for (const [i, a] of boss.actors.entries())
      for (const b of boss.actors.slice(i + 1))
        assert.ok(a.m.root.position.distanceTo(b.m.root.position) > 3.5);
    p.body.pos.set(g.x + dx * 31, g.F, g.z + dz * 31);
    game.step(.05);
    assert.ok(!boss.active);
    assert.ok(boss.actors.every(a => !a.projs.length && !a.m.act));
    p.body.health = 100;
  }
});

test('shooting the visible sentinels triggers the Pharaoh on the final hit', () => {
  const game = new Simulation({ seed: 1337, level: 'Standard' }, () => {});
  game.receive({ type: 'enter', slot: 0, id: 'p', name: 'Scout' });
  const p = game.players.get('p'), boss = game.mummy, g = boss.G;
  p.body.pos.set(g.x + 26, g.F, g.z);
  for (let i = 0; i < 50; i++) game.step(.05);
  const origin = p.body.pos.clone();
  origin.y += p.body.eyeH;
  for (const [i, actor] of boss.actors.entries()) {
    const dir = actor.m.head.getWorldPosition(origin.clone()).sub(origin).normalize();
    const max = game.world.rayHit(origin.x, origin.y, origin.z, dir.x, dir.y, dir.z, 80);
    for (let shot = 0; shot < 30 && actor.m.hp > 0 && boss.m.phase === 1; shot++) {
      const hit = game.traceHit(p, origin, dir, Math.min(80, max));
      assert.ok(hit?.mummy);
      game.applyHit(p, hit, 40);
    }
    assert.equal(boss.m.phase, i === 2 ? 2 : 1);
    if (i < 2) assert.equal(actor.m.hp, 0);
  }
  assert.equal(boss.actors.filter(a => a.m.root.visible).length, 1);
  assert.ok(boss.m.root.visible && boss.active);
});

test('only submerged wasteland players take toxic water damage', () => {
  const game = new Simulation({ seed: 1337, level: 'Standard' }, () => {});
  game.receive({ id: 'wader', slot: 0, type: 'enter', name: 'Wader' });
  game.step(0.05);
  const p = game.players.get('wader');
  const stand = (x, z) => {
    p.body.pos.set(x, game.world.hgt(x, z), z);
    for (let i = 0; i < 20; i++) game.move(p, 0.05, [p]);
  };
  assert.equal(game.world.isToxicWater(781, 1, -1610), false);
  stand(781, -1610);
  assert.equal(p.body.health, 92);
  stand(-900, -1200);
  assert.equal(p.body.inWater, false);
  assert.equal(p.body.health, 92);
  stand(95, -70);
  assert.equal(p.body.inWater, true);
  assert.equal(p.body.health, 92);
});

test('sentinel pull stops short without poisoning or hurting the player and one guard casts', () => {
  const game = new Simulation({ seed: 1337, level: 'Standard' }, () => {});
  game.receive({ id: 'p', slot: 0, type: 'enter', name: 'Scout' });
  const body = game.players.get('p').body, boss = game.mummy, g = boss.G;
  body.pos.set(g.x + 20, g.F, g.z);
  boss.nextPull = 0;
  boss.update(.05, 0, body, true);
  assert.ok(boss.field?.sentinel);
  const hp = body.health;
  for (let i = 0; i < 30; i++) boss.influence(body, .05);
  assert.ok(body.pos.x < g.x + 12);
  for (const {m} of boss.actors) assert.ok(Math.hypot(m.x-body.pos.x,m.z-body.pos.z) >= 4.999);
  assert.equal(body.health, hp);
  assert.equal(body.poison, 0);
  assert.equal(boss.actors.filter(a => a.caster).length, 1);
  const caster = boss.wings[0];
  caster.choose(12);
  caster.runAction(.6, 7, body, 12, 0);
  assert.equal(caster.projs[0].magic, true);
  let hits = 0;
  caster.onPlayerHit = () => hits++;
  boss.field = null;
  boss.time = 7;
  for (let i = 0; i < 40; i++) caster.updateProjectiles(.05, body, true);
  assert.equal(hits, 1);
});

test('hallucinations spare one teammate while solo remains vulnerable', () => {
  const game = new Simulation({ seed: 1337, level: 'Standard' }, () => {});
  for (let slot = 0; slot < 4; slot++) {
    game.receive({ id: String(slot), slot, type: 'enter', name: 'Scout' });
    game.step(.05);
    const party = game.mummy.party;
    assert.equal(party.length, slot+1);
    for (const b of party) game.mummy.poison(b);
    assert.equal(party.filter(b => b.poison > 0).length, Math.max(1,slot));
  }
});

test('server lag compensation rewinds shots within 150ms clamp and ignores dead zombies', () => {
  assert.equal(computeRewindMs(undefined), 0);
  assert.equal(computeRewindMs(120), 60);
  assert.equal(computeRewindMs(600), 150);

  const hist = new Map();
  const z = { x: 0, y: 0, z: 0, dead: false };
  recordZombieHistory(hist, [z], 1.0);
  z.x = 1.0;
  recordZombieHistory(hist, [z], 1.1);
  z.x = 3.0;
  recordZombieHistory(hist, [z], 1.3);
  const p60 = getRewoundPos(hist.get(z), 1.24);
  assert.ok(Math.abs(p60.x - 2.4) < 1e-6);
  const pClamp = getRewoundPos(hist.get(z), 1.15);
  assert.ok(Math.abs(pClamp.x - 1.5) < 1e-6);

  z.dead = true;
  recordZombieHistory(hist, [z], 1.35);
  assert.equal(hist.has(z), false);

  const game = new Simulation({ seed: 1337, level: 'Standard' }, () => {});
  game.receive({ id: 's', slot: 0, type: 'enter', name: 'Shooter' });
  const p = game.players.get('s');
  const px = SPAWN.x, pz = SPAWN.z, py = game.world.hgt(px, pz);
  p.body.pos.set(px, py, pz);
  p.rttMs = 120;
  const e = game.zombies.spawn('walker', px, pz - 10, 'lag');
  e.y = py;
  e.parts.root.position.set(e.x, e.y, e.z);
  e.parts.root.visible = true;
  e.parts.root.updateMatrixWorld(true);
  game.zombieHistory = new Map();
  game.time = 10.0;
  e.x = px - 2.0;
  recordZombieHistory(game.zombieHistory, game.zombies.list, 9.70);
  e.x = px;
  recordZombieHistory(game.zombieHistory, game.zombies.list, 9.94);
  e.x = px + 2.0;
  e.parts.root.position.set(e.x, e.y, e.z);
  e.parts.root.updateMatrixWorld(true);
  recordZombieHistory(game.zombieHistory, game.zombies.list, 10.0);

  const origin = { x: px, y: py + 1.2, z: pz };
  const dirAt60 = { x: 0, y: 0, z: -1 };
  const hit60 = game.traceHit(p, origin, dirAt60, 40);
  assert.ok(hit60 && hit60.z === e);

  p.rttMs = 600;
  const originOld = { x: px - 2.0, y: py + 1.2, z: pz };
  const miss300 = game.traceHit(p, originOld, dirAt60, 40);
  assert.equal(miss300, null);

  e.dead = true;
  const missDead = game.traceHit(p, origin, dirAt60, 40);
  assert.equal(missDead, null);
});
