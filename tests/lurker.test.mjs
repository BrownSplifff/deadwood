import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../lib/three.module.min.js';
import { Lurker } from '../js/lurker.js';

function encounter(darkness, blocked = false) {
  const camera = new THREE.PerspectiveCamera(72, 16 / 9, .05, 2600);
  camera.position.set(0, 3.7, 0);
  camera.updateMatrixWorld();
  const trees = [7, 15].map(d => ({ x: d, z: -d, s: 1 }));
  const world = {
    hgt: () => 2, blocked: () => false, inBuilding: () => false,
    rayHit: () => blocked ? 1 : Infinity,
    forEachLoaded: fn => fn(0, { trees, deadTrees: [], rocks: [], drocks: [], pillars: [], bushes: [] }),
  };
  const sounds = [];
  const lurker = new Lurker(new THREE.Scene(), world, { horror: kind => sounds.push(kind) });
  const step = () => lurker.update(.05, camera, darkness, 80, false);
  lurker.wait = 0;
  step();
  return { camera, step, body: lurker.body, sounds };
}

test('sightings favor closer cover in darkness and disappear on direct gaze', () => {
  const { camera, body, sounds, step } = encounter(1);
  const light = encounter(0);
  assert.ok(body.visible && light.body.visible);
  assert.ok(body.position.distanceTo(camera.position) < light.body.position.distanceTo(camera.position));
  step();
  assert.deepEqual(sounds, ['lurker']);
  camera.lookAt(body.position);
  camera.updateMatrixWorld();
  step();
  assert.equal(body.visible, false);
});

test('no cue through walls, no persistent or reachable apparition', () => {
  const blocked = encounter(1, true);
  assert.ok(!blocked.body.visible && !blocked.sounds.length);
  const close = encounter(1);
  close.camera.position.lerp(close.body.position, .8);
  close.camera.updateMatrixWorld();
  close.step();
  assert.ok(!close.body.visible);
  const still = encounter(1);
  for (let i = 0; i < 70; i++) still.step();
  assert.ok(!still.body.visible);
});
