import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from '../lib/three.module.min.js';
import { decodeModel, detailTerrain, modelNames, models } from '../js/model-pack.js';
import { Zombies } from '../js/zombies.js';

for (const name of modelNames) {
  const file = await readFile(new URL('../lib/models/' + name + '.glb', import.meta.url));
  models[name] = decodeModel(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength), name);
}

test('pack geometry has finite bounds, normals and vertex colours', () => {
  for (const model of Object.values(models)) {
    for (const g of model.isBufferGeometry ? [model] : Object.values(model)) {
      g.computeBoundingSphere();
      assert.ok(g.boundingSphere.radius > 0 && Number.isFinite(g.boundingSphere.radius), g.name);
      assert.equal(g.attributes.normal.count, g.attributes.position.count);
      assert.equal(g.attributes.color.count, g.attributes.position.count);
    }
  }
});

test('infected use shared pack meshes and independent damage pivots', () => {
  const zombies = new Zombies(new THREE.Scene(), { hgt: () => 0, addBlood() {} }, { zHurt() {} }, { emit() {} });
  for (const [type, name] of Object.entries({ walker: 'walker', runner: 'feral', sprinter: 'feral', brute: 'brute' })) {
    const e = zombies.spawn(type, 0, 0);
    const rig = models['zombie_' + name];
    assert.equal(e.parts.headP.children[0].geometry, rig.Head);
    assert.equal(e.parts.armL.el.children[0].geometry, rig.Forearm_L);
    if (e.brute) continue;
    zombies.damage(e, 1, 'armL');
    assert.equal(e.parts.armL.el.visible, false);
    assert.equal(zombies.spawn(type, 0, 0).parts.armL.el.visible, true);
  }
});

test('ground tile edges follow the original slope in each biome', () => {
  for (const tile of [models.forest_ground, models.desert_ground, models.wasteland_ground]) {
    const g = new THREE.PlaneGeometry(10, 10, 4, 4).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getX(i) + p.getZ(i));
    g.setAttribute('color', p.clone());
    detailTerrain(g, 4, 10, -5, -5, () => tile);
    assert.equal(g.index.count, tile.attributes.position.count);
    const positions = g.attributes.position;
    for (const i of g.index.array) {
      const x = positions.getX(i), z = positions.getZ(i);
      if (Math.max(Math.abs(x), Math.abs(z)) === 5)
        assert.ok(Math.abs(positions.getY(i) - x - z) < 1e-5);
    }
  }
});
