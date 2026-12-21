import test from 'node:test';
import assert from 'node:assert/strict';
import { Player, PCFG } from '../js/player.js';
import { Mummy } from '../js/mummy.js';

function createPlayer() {
  const world = { hgt: () => 0, resolve() {}, isWater: () => false, isToxicWater: () => false };
  return new Player(null, world, { step() {}, jump() {}, land() {} });
}

const run = { KeyW: true, ShiftLeft: true };
const move = { canMove: true };

test('solo stamina stays full through sprint, jump, infection, breath holding and poison', () => {
  const p = createPlayer();
  p.reset({ solo: true });
  p.stamina = 0;
  p.exhausted = true;
  for (let i=0; i<200; i++) p.update(.05, run, { ...move, passiveDrain: 22, drainMul: 3 });
  assert.ok(p.sprinting && !p.exhausted);
  assert.equal(p.stamina, PCFG.maxStamina);
  Mummy.prototype.poison.call({ party:[p] }, p);
  assert.equal(p.stamina, PCFG.maxStamina);
  assert.ok(p.poison > 0);
  p.update(.05, { ShiftLeft: true }, { ...move, scoped:true, aiming:true });
  assert.ok(p.holdingBreath);
  p.update(.05, { Space:true }, move);
  assert.ok(p.vy > 0);
  assert.equal(p.stamina, PCFG.maxStamina);
});

test('solo multipliers scale horizontal movement, including mounts, and reset between sessions', () => {
  const p = createPlayer();
  p.reset({ solo: true });
  for (const speed of [1,2,4,8]) {
    p.speedMultiplier = speed;
    for (let i=0; i<50; i++) p.update(.05, run, move);
    assert.ok(Math.abs(p.hspeed - PCFG.sprint*speed)<.001);
  }
  const mount = { run:10, walk:5, bonus:1, radius:.5, eye:2 };
  for (let i=0; i<50; i++) p.update(.05, run, { ...move, mount });
  assert.ok(Math.abs(p.hspeed-80)<.001);
  p.reset();
  assert.equal(p.speedMultiplier, 1);
  assert.equal(p.solo, false);
  p.speedMultiplier = 8;
  for (let i=0; i<50; i++) p.update(.05, run, move);
  assert.ok(Math.abs(p.hspeed-PCFG.sprint)<.001);
  assert.equal(p.stamina, 50);
});

test('a solo speed boost cannot skip a thin barrier in one frame', () => {
  const p = createPlayer();
  p.reset({ solo: true });
  p.speedMultiplier = 64;
  p.yaw = 0;
  p.pos.z = 0;
  p.world.resolve = (pos, r) => {
    if (Math.abs(pos.z+2)<r) pos.z = -2+r;
  };
  p.update(.05, run, move);
  assert.equal(p.pos.z, -2+PCFG.radius);
});
