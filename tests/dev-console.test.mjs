import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../lib/three.module.min.js';
import { createConsoleState, executeDevCommand, isDevFlagActive } from '../js/dev-console.js';
import { clampDt, expAlpha, lerpAngle, smoothPos, updateRttStats } from '../js/net-smooth.js';
import { Player, PCFG } from '../js/player.js';

function makeHarness(overrides = {}) {
  const state = createConsoleState();
  const log = [];
  const ctx = {
    state,
    isOnline: () => false,
    isDevAllowed: () => true,
    onFlagsChange: () => log.push('flags'),
    onTimeChange: (v) => log.push(['time', v]),
    heal: () => log.push('heal'),
    giveItem: (k, n) => { log.push(['giveItem', k, n]); return 'Added ' + n + ' ' + k; },
    giveWeapon: (i, k) => { log.push(['giveWeapon', i, k]); return 'Equipped ' + k; },
    giveAll: (n) => { log.push(['giveAll', n]); return 'All ' + n; },
    teleportNamed: (d) => {
      if (!['spawn', 'forest', 'desert', 'pyramid', 'wasteland', 'cult'].includes(d)) return null;
      log.push(['tp', d]);
      return 'Teleported to ' + d;
    },
    teleportCoords: (x, z) => { log.push(['tpc', x, z]); return 'Teleported to ' + x + ', ' + z; },
    spawnEntity: (k, n) => { log.push(['spawn', k, n]); return 'Spawned ' + n + ' ' + k; },
    killAll: () => { log.push(['killall']); return 'Cleared 2'; },
    getNetInfo: () => ({ pingMs: 42.4, jitterMs: 6.2, sendHz: 20 }),
    ...overrides,
  };
  return { state, log, ctx };
}

test('dev console parses toggles, speed, time, simlag, and aliases offline', () => {
  const { state, log, ctx } = makeHarness();
  assert.equal(isDevFlagActive(state), false);
  assert.equal(executeDevCommand('god', ctx).ok, true);
  assert.equal(state.god, true);
  assert.equal(isDevFlagActive(state), true);
  assert.equal(executeDevCommand('god off', ctx).ok, true);
  assert.equal(state.god, false);
  assert.equal(executeDevCommand('stamina on', ctx).ok, true);
  assert.equal(state.stamina, true);
  assert.equal(executeDevCommand('ammo on', ctx).ok, true);
  assert.equal(state.ammo, true);
  assert.equal(executeDevCommand('fly on', ctx).ok, true);
  assert.equal(state.fly, true);
  assert.equal(executeDevCommand('speed 2.5', ctx).ok, true);
  assert.equal(state.speed, 2.5);
  assert.equal(executeDevCommand('speed 9', ctx).ok, false);
  assert.equal(executeDevCommand('simlag 120', ctx).ok, true);
  assert.equal(state.simLag, 120);
  assert.equal(executeDevCommand('simlag 900', ctx).ok, false);
  assert.equal(executeDevCommand('time day', ctx).ok, true);
  assert.equal(state.timeOverride, 0);
  assert.equal(executeDevCommand('time night', ctx).ok, true);
  assert.equal(state.timeOverride, 1);
  assert.equal(executeDevCommand('time 12', ctx).ok, true);
  assert.equal(state.timeOverride, 0);
  assert.equal(executeDevCommand('time reset', ctx).ok, true);
  assert.equal(state.timeOverride, null);
  assert.equal(executeDevCommand('give ember_blade', ctx).ok, true);
  assert.equal(executeDevCommand('give ammo 5', ctx).ok, true);
  assert.equal(executeDevCommand('give all 3', ctx).ok, true);
  assert.equal(executeDevCommand('tp pyramid', ctx).ok, true);
  assert.equal(executeDevCommand('tp 120 -45', ctx).ok, true);
  assert.equal(executeDevCommand('tp nowhere', ctx).ok, false);
  assert.equal(executeDevCommand('spawn brute 2', ctx).ok, true);
  assert.equal(executeDevCommand('spawn brute 15', ctx).ok, false);
  assert.equal(executeDevCommand('killall', ctx).ok, true);
  assert.equal(executeDevCommand('heal', ctx).ok, true);
  assert.ok(log.length >= 10);
});

test('dev console blocks cheats online unless server allows dev while keeping read-only commands', () => {
  const { state, ctx } = makeHarness({
    isOnline: () => true,
    isDevAllowed: () => false,
  });
  for (const cmd of ['god on', 'stamina on', 'ammo on', 'fly on', 'speed 3', 'heal', 'give all', 'tp forest', 'time day', 'spawn walker 1', 'killall', 'simlag 100']) {
    const res = executeDevCommand(cmd, ctx);
    assert.equal(res.ok, false, cmd + ' should be blocked online');
    assert.match(res.lines[0], /disabled in online rooms/i);
  }
  assert.equal(state.god, false);
  assert.equal(state.speed, 1);
  assert.equal(executeDevCommand('help', ctx).ok, true);
  assert.equal(executeDevCommand('clear', ctx).clear, true);
  assert.equal(executeDevCommand('stats on', ctx).ok, true);
  assert.equal(state.stats, true);
  const ping = executeDevCommand('ping', ctx);
  assert.equal(ping.ok, true);
  assert.match(ping.lines[0], /42 ms/);
});

test('dev console allows online cheats when server explicitly signals dev mode', () => {
  const { state, ctx } = makeHarness({
    isOnline: () => true,
    isDevAllowed: () => true,
  });
  assert.equal(executeDevCommand('god on', ctx).ok, true);
  assert.equal(state.god, true);
});

test('net-smooth exponential interpolation converges across 30/60/120 FPS and snaps past threshold', () => {
  const stepSim = (fps, rate, dur = 0.5) => {
    const dt = 1 / fps;
    const steps = Math.round(dur * fps);
    const cur = { x: 0, y: 0, z: 0 };
    const tgt = { x: 5, y: 0, z: 0 };
    for (let i = 0; i < steps; i++) smoothPos(cur, tgt, rate, dt, 8);
    return cur.x;
  };
  const x30 = stepSim(30, 12);
  const x60 = stepSim(60, 12);
  const x120 = stepSim(120, 12);
  assert.ok(Math.abs(x30 - x60) < 0.01);
  assert.ok(Math.abs(x60 - x120) < 0.01);

  const far = { x: 0, y: 0, z: 0 };
  assert.equal(smoothPos(far, { x: 10, y: 0, z: 0 }, 12, 1 / 60, 8), true);
  assert.equal(far.x, 10);

  const ang = lerpAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.5);
  assert.ok(Math.abs(Math.abs(ang) - Math.PI) < 0.02);

  assert.equal(expAlpha(10, 0), 0);
  assert.equal(clampDt(2.5, 0.05), 0.05);
  assert.equal(clampDt(-1, 0.05), 0);

  const rtt = { pingMs: null, jitterMs: null };
  updateRttStats(rtt, 40);
  assert.equal(rtt.pingMs, 40);
  assert.equal(rtt.jitterMs, 0);
  updateRttStats(rtt, 60);
  assert.equal(rtt.pingMs, 45);
  assert.equal(rtt.jitterMs, 5);
});

test('player coyote time, jump buffer, sprint hysteresis, and fly mode work deterministically', () => {
  let groundY = 0;
  const world = {
    hgt: () => groundY,
    resolve: () => {},
    isWater: () => false,
    isToxicWater: () => false,
    ceilingAt: () => Infinity,
  };
  const audio = { jump: () => {}, land: () => {}, step: () => {}, splash: () => {} };
  const p = new Player(new THREE.PerspectiveCamera(), world, audio);
  const baseCtx = { canMove: true, aiming: false, firing: false, scoped: false };

  p.pos.set(0, 0, 0);
  p.onGround = true;
  p.update(0.016, {}, baseCtx);
  groundY = -5;
  p.update(0.016, {}, baseCtx);
  assert.equal(p.onGround, false);
  p.update(0.016, { Space: true }, baseCtx);
  assert.ok(p.vy > 0, 'coyote time jump should fire right after stepping off ledge');

  groundY = 0;
  p.reset();
  p.pos.y = 0.25;
  p.vy = -4;
  p.onGround = false;
  p.coyoteT = 0;
  p.update(0.016, { Space: true }, baseCtx);
  p.update(0.05, {}, baseCtx);
  p.update(0.016, {}, baseCtx);
  assert.ok(p.vy > 0, 'buffered jump should fire immediately upon landing');

  p.reset();
  p.stamina = 0;
  p.exhausted = true;
  p.update(0.016, { KeyW: true, ShiftLeft: true }, baseCtx);
  assert.equal(p.exhausted, true);
  p.stamina = 16;
  p.update(0.016, { KeyW: true }, baseCtx);
  assert.equal(p.exhausted, false);

  p.reset();
  p.pos.set(0, 0, 0);
  p.update(0.1, { Space: true }, { ...baseCtx, fly: true, speedMul: 2 });
  assert.ok(p.pos.y > 0.5, 'fly mode ascends when holding Space');
});

test('dev console kit and boss shortcuts respect online gating and trigger expected actions', () => {
  const { log, ctx } = makeHarness();
  assert.equal(executeDevCommand('kit', ctx).ok, true);
  assert.ok(log.includes('heal'));
  assert.ok(log.some((e) => Array.isArray(e) && e[0] === 'giveAll'));
  log.length = 0;
  assert.equal(executeDevCommand('boss', ctx).ok, true);
  assert.ok(log.includes('heal'));
  assert.ok(log.some((e) => Array.isArray(e) && e[0] === 'giveAll'));
  assert.ok(log.some((e) => Array.isArray(e) && e[0] === 'tp' && e[1] === 'pyramid'));

  const locked = makeHarness({ isOnline: () => true, isDevAllowed: () => false });
  assert.equal(executeDevCommand('kit', locked.ctx).ok, false);
  assert.equal(executeDevCommand('boss', locked.ctx).ok, false);
  assert.equal(locked.state.perfHud, false);
  locked.state.perfHud = true;
  assert.equal(locked.state.perfHud, true);
});
