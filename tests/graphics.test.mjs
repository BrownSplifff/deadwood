import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../lib/three.module.min.js';
import { QUALITY } from '../js/graphics.js';
import { paint } from '../js/paint.js';

test('graphics presets retain original tree, grass and visibility settings', () => {
  const values = Object.values(QUALITY).map(q =>
    [q.treeFrac, q.lodNear, q.grassDensity, q.grassRadius, q.fog, q.maxZ, q.ambient]);
  assert.deepEqual(values, [
    [.5, 22, 1, 22, 62, 4, 1],
    [.75, 38, 2, 34, 78, 5, 2],
    [1, 54, 3, 46, 102, 7, 2],
    [1, 54, 3, 46, 102, 7, 2],
  ]);
});

test('surface shaders leave tree silhouettes, elevation and lighting inputs intact', () => {
  for (const kind of ['terrain', 'tree', 'water', 'stone', 'straw']) {
    const mat = paint(new THREE.MeshLambertMaterial(), kind, {value: 0});
    const shader = { ...THREE.ShaderLib.lambert, uniforms: {} };
    mat.onBeforeCompile(shader);
    assert.ok(shader.fragmentShader.includes('texture2D(brush'));
    assert.ok(shader.fragmentShader.includes('#include <lights_fragment_begin>'));
    assert.ok(shader.fragmentShader.includes('#include <fog_fragment>'));
    assert.doesNotMatch(shader.vertexShader, /transformed(?:\.\w+)?\s*[+*/-]?=/);
    assert.doesNotMatch(shader.fragmentShader, /\bdiscard\b/);
  }
});
