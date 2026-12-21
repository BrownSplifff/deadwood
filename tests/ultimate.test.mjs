import test from 'node:test';
import assert from 'node:assert/strict';
import { Scene, Group } from '../lib/three.module.min.js';
import { Inventory } from '../js/inventory.js';
import { gestureReader, handLook, smoothLook } from '../js/hands.js';

test('steering distributes motion over frames without changing total turn', () => {
  for (const fps of [30, 60, 144]) {
    let yaw = 0, pitch = 0;
    const motion = smoothLook((x, y) => { yaw += x; pitch += y; });
    motion.add(120, -40);
    motion.update(1 / fps);
    assert.ok(yaw > 0 && yaw < 120);
    for (let i = 1; i < fps; i++) motion.update(1 / fps);
    assert.ok(Math.abs(yaw - 120) < .01 && Math.abs(pitch + 40) < .01);
    motion.add(60, 40);
    motion.reset();
    motion.update(1 / fps);
    assert.ok(Math.abs(yaw - 120) < .01);
  }
});

test('hand look mirrors movement and ignores jitter and reacquisition', () => {
  const moves = [];
  const steer = handLook((x, y) => moves.push([x, y]));
  steer({ 9: { x: .5, y: .5 } }, 0);
  steer({ 9: { x: .502, y: .5 } }, 50);
  steer({ 9: { x: .4, y: .4 } }, 100);
  steer(null, 150);
  steer({ 9: { x: .6, y: .5 } }, 200);
  assert.equal(moves.length, 1);
  assert.ok(moves[0][0] > 0 && moves[0][1] < 0);
});
import { castUltimate, advanceForce, ultimateEffects, updateSingularities } from '../js/ultimate.js';

test('singularity accelerates, catches late arrivals and collapses once', () => {
  const enemy = x => ({ x, y: 0, z: -8, parts: { root: new Group() } });
  const first = enemy(30), late = enemy(34), hits = [];
  const zombies = {
    list: [first, late], world: { hgt: () => 0, resolve() {} },
    damage: (e, amount) => hits.push([e, amount]),
  };
  const cast = castUltimate({ pos: { x: 0, y: 0, z: 0 }, yaw: 0 }, new Inventory(), zombies, 'singularity');
  assert.equal(cast.radius, 32);
  assert.equal(cast.duration, 4.2);
  function tick() {
    updateSingularities(.05, zombies);
    for (const e of zombies.list) if (e.force) advanceForce(zombies, e, .05);
  }
  for (let i = 0; i < 42; i++) tick();
  assert.ok(first.x > 20 && first.x < 25 && first.z !== -8);
  assert.ok(!late.force);
  late.x = 25;
  for (let i = 0; i < 41; i++) tick();
  assert.equal(hits.length, 0);
  tick();
  assert.deepEqual(hits, [[first, 1250], [late, 1250]]);
  assert.equal(zombies.singularities.length, 0);
  for (const e of zombies.list) assert.ok(Math.hypot(e.x, e.z + 8) < .13);
  tick();
  assert.equal(hits.length, 2);
});

for (const kind of ['singularity', 'repulsion']) {
  test(kind + ' uses unlimited flesh and hits nearby zombies once', () => {
    const body = { pos: { x: 0, y: 0, z: 0 }, yaw: 0 };
    const inv = new Inventory();
    const target = { x: 0, y: 0, z: -2, parts: { root: new Group() } };
    const distant = { ...target, x: 40 };
    let damage = 0;
    const zombies = {
      list: [target, distant],
      world: { hgt: () => 0, resolve() {} },
      damage(e, n) { damage += n; },
    };
    assert.equal(inv.count('flesh'), Infinity);
    const cast = castUltimate(body, inv, zombies, kind);
    assert.equal(inv.count('flesh'), Infinity);
    assert.equal(inv.remove('flesh', 10), 10);
    assert.ok(!distant.force);
    const scene = new Scene();
    const sounds = [];
    const fx = ultimateEffects(scene, { ultimate: pull => sounds.push(pull) });
    fx.play(cast);
    assert.deepEqual(sounds, [kind === 'singularity']);
    for (let i = 0; i < 90; i++) {
      if (target.force) advanceForce(zombies, target, 0.05);
      fx.update(0.05);
    }
    assert.equal(scene.children.length, 0);
    assert.equal(damage, cast.pull ? 1250 : 120);
    assert.ok(Math.abs(target.z - (cast.pull ? -7.88 : -13)) < 0.001);
  });
}

test('LifeTrace sequences require stable poses and a forward push', () => {
  const casts = [];
  const read = gestureReader(kind => casts.push(kind));
  function hold(open, size, time) {
    const points = Array.from({ length: 21 }, (_, i) => ({
      x: 0, y: i === 0 ? 0 : open && [8, 12, 16, 20].includes(i) ? size * 2 : size, z: 0,
    }));
    for (let i = 0; i <= 500; i += 50) read(points, time + i);
  }
  hold(true, 1, 0);
  hold(false, 1, 550);
  assert.deepEqual(casts, ['singularity']);
  hold(false, 1, 3000);
  hold(true, 1, 3550);
  assert.equal(casts.length, 1);
  hold(true, 1.2, 4100);
  assert.deepEqual(casts, ['singularity', 'repulsion']);
  hold(true, 1, 6000);
  read(null, 6800);
  hold(false, 1, 7000);
  assert.equal(casts.length, 2);
});

test('solo Singularity squeezes captured enemies and leaves no corpse', () => {
  const e = { x: 6, y: 0, z: -8, hp: 90, parts: { root: new Group() } };
  const zombies = {
    list:[e], world:{hgt:()=>0},
    damage(target,damage){ target.dead = damage >= target.hp; },
  };
  castUltimate({solo:true,pos:{x:0,y:0,z:0},yaw:0}, new Inventory(), zombies, 'singularity');
  advanceForce(zombies,e,3);
  assert.ok(e.parts.root.scale.x < 1 && e.parts.root.scale.x > 0);
  advanceForce(zombies,e,1.2);
  assert.ok(e.dead);
  assert.equal(e.parts.root.scale.x,0);
  assert.equal(e.removeAfter,0);
});
