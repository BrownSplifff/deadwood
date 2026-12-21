import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from '../lib/three.module.min.js';
import {
  decodeModel, decodeBlockbenchModel, disposeModelAsset, detailTerrain, modelNames, bbModelNames, models, bbModels,
} from '../js/model-pack.js';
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

test('infected use shared pack meshes and independent damage pivots', async () => {
  const loadBB = async (name, preserveGroups = true) => {
    const file = await readFile(new URL(`../lib/models/${name}.glb`, import.meta.url));
    return decodeBlockbenchModel(
      file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength),
      { name, preserveGroups, pixelArt: true },
    );
  };
  bbModels.zombie_walker = await loadBB('zombie_walker');
  bbModels.zombie_feral = await loadBB('zombie_feral');
  bbModels.zombie_brute = await loadBB('zombie_brute');
  bbModels.machete = await loadBB('machete', false);
  const firstMesh = (node) => { let hit = null; node.traverse((o) => { if (!hit && o.isMesh) hit = o; }); return hit; };
  try {
    const zombies = new Zombies(new THREE.Scene(), { hgt: () => 0, addBlood() {} }, { zHurt() {} }, { emit() {} });
    for (const [type, key] of Object.entries({ walker: 'zombie_walker', runner: 'zombie_feral', sprinter: 'zombie_feral', brute: 'zombie_brute' })) {
      const e = zombies.spawn(type, 0, 0);
      const asset = bbModels[key];
      assert.equal(e.parts.headP.children[0].geometry, firstMesh(asset.parts.head).geometry);
      assert.equal(e.parts.armL.el.children[0].geometry, firstMesh(asset.parts.el_l).geometry);
      assert.equal(e.parts.headP.children[0].userData.shared, true);
      zombies.setShadows(true);
      assert.equal(e.parts.headP.children[0].castShadow, true);
      if (e.brute) {
        const macheteMesh = e.parts.armR.el.children.find((c) => !c.isMesh && firstMesh(c)?.userData?.noShadow);
        assert.ok(macheteMesh, 'brute missing noShadow machete.glb');
        assert.equal(firstMesh(macheteMesh).castShadow, false);
        assert.equal(firstMesh(macheteMesh).userData.shared, true);
      }
      zombies.setShadows(false);
      assert.equal(e.parts.headP.children[0].castShadow, false);
      if (e.brute) continue;
      zombies.damage(e, 1, 'armL');
      assert.equal(e.parts.armL.el.visible, false);
      assert.equal(zombies.spawn(type, 0, 0).parts.armL.el.visible, true);
    }
  } finally {
    for (const k of ['zombie_walker', 'zombie_feral', 'zombie_brute', 'machete']) {
      disposeModelAsset(bbModels[k]);
      delete bbModels[k];
    }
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

// Minimal 1x1 transparent PNG embedded in an in-memory Blockbench-style GLB fixture.
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

function buildFixtureGLB() {
  const parts = [];
  const bufferViews = [];
  const accessors = [];
  let offset = 0;
  const pushBytes = (raw, extra = {}) => {
    const pad = (4 - (raw.byteLength % 4)) % 4;
    const buf = pad ? Buffer.concat([raw, Buffer.alloc(pad)]) : raw;
    const idx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: raw.byteLength, ...extra });
    parts.push(buf);
    offset += buf.byteLength;
    return idx;
  };
  const pushAcc = (typed, type, componentType, count) => {
    const raw = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const bv = pushBytes(raw);
    const idx = accessors.length;
    accessors.push({ bufferView: bv, componentType, count, type });
    return idx;
  };

  // Mesh 0: indexed quad with Uint32 (5125) indices, TEXCOORD_0, NO NORMAL
  const p0 = pushAcc(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 'VEC3', 5126, 4);
  const uv0 = pushAcc(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 'VEC2', 5126, 4);
  const i0 = pushAcc(new Uint32Array([0, 1, 2, 0, 2, 3]), 'SCALAR', 5125, 6);

  // Mesh 1: non-indexed triangle (indices omitted), TEXCOORD_0, NO NORMAL
  const p1 = pushAcc(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 'VEC3', 5126, 3);
  const uv1 = pushAcc(new Float32Array([0, 0, 1, 0, 0, 1]), 'VEC2', 5126, 3);

  const imgView = pushBytes(TINY_PNG);
  const bin = Buffer.concat(parts);
  const rot90Y = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
  const doc = {
    asset: { version: '2.0', generator: 'blockbench-test-fixture' },
    scene: 0,
    scenes: [{ name: 'fixture', nodes: [0] }],
    nodes: [
      { name: 'Root', children: [1, 3], translation: [0, 0, 0] },
      { name: 'Pivot', children: [2], translation: [0, 0.5, 0], rotation: rot90Y, scale: [1, 2, 1] },
      { name: 'ChildMesh', mesh: 0 },
      { name: 'NonIndexed', mesh: 1, translation: [0, 0, 0.5] },
    ],
    meshes: [
      { name: 'quad_u32', primitives: [{ attributes: { POSITION: p0, TEXCOORD_0: uv0 }, indices: i0, material: 0 }] },
      { name: 'tri_raw', primitives: [{ attributes: { POSITION: p1, TEXCOORD_0: uv1 }, material: 1 }] },
    ],
    materials: [
      {
        name: 'cutout_tex',
        doubleSided: true,
        alphaMode: 'MASK',
        alphaCutoff: 0.4,
        emissiveFactor: [0.2, 0.5, 0.1],
        pbrMetallicRoughness: { baseColorTexture: { index: 0 } },
      },
      { name: 'plain_mat', pbrMetallicRoughness: { baseColorFactor: [0.8, 0.2, 0.1, 1] } },
    ],
    textures: [{ source: 0, sampler: 0 }],
    images: [{ name: 'atlas', bufferView: imgView, mimeType: 'image/png' }],
    samplers: [{ wrapS: 33071, wrapT: 33071 }],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews,
    accessors,
  };

  let json = Buffer.from(JSON.stringify(doc), 'utf8');
  const jpad = (4 - (json.byteLength % 4)) % 4;
  if (jpad) json = Buffer.concat([json, Buffer.alloc(jpad, 0x20)]);

  const total = 12 + 8 + json.byteLength + 8 + bin.byteLength;
  const out = Buffer.alloc(total);
  out.writeUInt32LE(0x46546c67, 0);
  out.writeUInt32LE(2, 4);
  out.writeUInt32LE(total, 8);
  out.writeUInt32LE(json.byteLength, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  json.copy(out, 20);
  out.writeUInt32LE(bin.byteLength, 20 + json.byteLength);
  out.writeUInt32LE(0x004e4942, 24 + json.byteLength);
  bin.copy(out, 28 + json.byteLength);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

test('decodeBlockbenchModel handles nested TRS, uint32, non-indexed, UVs, missing normals, and textures', () => {
  const bytes = buildFixtureGLB();
  const merged = decodeBlockbenchModel(bytes, { name: 'fixture' });
  assert.equal(merged.stats.triangles, 3);
  assert.equal(merged.stats.drawCalls, 2);
  assert.equal(merged.stats.textures, 1);
  assert.ok(Math.abs(merged.stats.minY - 0) < 1e-5);
  assert.ok(Math.abs(merged.stats.maxY - 2.5) < 1e-5);
  assert.ok(Math.abs(merged.stats.size[0] - 1) < 1e-5);
  assert.ok(Math.abs(merged.stats.size[1] - 2.5) < 1e-5);
  assert.ok(Math.abs(merged.stats.size[2] - 1) < 1e-5);

  const cutout = merged.materials.find((m) => m.name === 'cutout_tex');
  assert.ok(cutout.isMeshLambertMaterial);
  assert.equal(cutout.side, THREE.DoubleSide);
  assert.equal(cutout.alphaTest, 0.4);
  assert.ok(Math.abs(cutout.emissive.g - 0.5) < 1e-5);
  assert.equal(cutout.map.magFilter, THREE.NearestFilter);
  assert.equal(cutout.map.flipY, false);

  merged.group.traverse((o) => {
    if (!o.isMesh) return;
    assert.ok(o.geometry.attributes.uv, 'missing UV');
    const n = o.geometry.attributes.normal;
    assert.ok(n && n.count === o.geometry.attributes.position.count);
    for (let i = 0; i < n.array.length; i++) assert.ok(Number.isFinite(n.array[i]));
  });
  disposeModelAsset(merged);

  const grouped = decodeBlockbenchModel(bytes, { name: 'fixture', preserveGroups: true, pixelArt: false });
  assert.ok(grouped.parts.Root && grouped.parts.Pivot && grouped.parts.ChildMesh && grouped.parts.NonIndexed);
  assert.ok(Math.abs(grouped.parts.Pivot.position.y - 0.5) < 1e-5);
  assert.ok(Math.abs(grouped.parts.Pivot.scale.y - 2) < 1e-5);
  assert.equal(grouped.materials[0].map.magFilter, THREE.LinearFilter);
  assert.equal(grouped.stats.triangles, 3);
  disposeModelAsset(grouped);
});

test('ember_blade.glb decodes with hilt/blade pivots within low-end budget', async () => {
  const file = await readFile(new URL('../lib/models/ember_blade.glb', import.meta.url));
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'ember_blade', preserveGroups: true, pixelArt: true });
  assert.ok(asset.parts.hilt, 'missing hilt group');
  assert.ok(asset.parts.blade, 'missing blade group');
  assert.ok(asset.stats.triangles <= 350, `too many tris: ${asset.stats.triangles}`);
  assert.ok(asset.stats.drawCalls <= 2, `too many draw calls: ${asset.stats.drawCalls}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  assert.ok(asset.parts.blade.position.y > 0.1 && asset.parts.blade.position.y < 0.25);
  assert.ok(asset.stats.maxY > 0.8 && asset.stats.maxY < 1.0);
  disposeModelAsset(asset);
});

test('glock.glb decodes with body/slide pivots within low-end budget', async () => {
  const file = await readFile(new URL('../lib/models/glock.glb', import.meta.url));
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'glock', preserveGroups: true, pixelArt: true });
  assert.ok(asset.parts.body, 'missing body group');
  assert.ok(asset.parts.slide, 'missing slide group');
  assert.ok(asset.stats.triangles <= 400, `too many tris: ${asset.stats.triangles}`);
  assert.ok(asset.stats.drawCalls <= 2, `too many draw calls: ${asset.stats.drawCalls}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  const slideBox = new THREE.Box3().setFromObject(asset.parts.slide);
  assert.ok(slideBox.min.z < -0.13, `barrel/slide should point -Z, got minZ=${slideBox.min.z}`);
  assert.ok(asset.stats.size[2] > 0.2 && asset.stats.size[2] < 0.3, `unexpected length ${asset.stats.size[2]}`);
  disposeModelAsset(asset);
});

test('rifle.glb decodes with body/bolt pivots within low-end budget', async () => {
  const file = await readFile(new URL('../lib/models/rifle.glb', import.meta.url));
  assert.ok(file.byteLength <= 51200, `rifle.glb too large: ${file.byteLength} bytes`);
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'rifle', preserveGroups: true, pixelArt: true });
  assert.ok(asset.parts.body, 'missing body group');
  assert.ok(asset.parts.bolt, 'missing bolt group');
  assert.ok(asset.stats.triangles <= 550, `too many tris: ${asset.stats.triangles}`);
  assert.ok(asset.stats.drawCalls <= 2, `too many draw calls: ${asset.stats.drawCalls}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  const bodyBox = new THREE.Box3().setFromObject(asset.parts.body);
  assert.ok(bodyBox.min.z < -0.75, `barrel should point -Z, got minZ=${bodyBox.min.z}`);
  assert.ok(asset.stats.size[2] > 1.1 && asset.stats.size[2] < 1.5, `unexpected length ${asset.stats.size[2]}`);
  disposeModelAsset(asset);
});

test('sniper.glb decodes with body/bolt pivots within low-end budget', async () => {
  const file = await readFile(new URL('../lib/models/sniper.glb', import.meta.url));
  assert.ok(file.byteLength <= 56320, `sniper.glb too large: ${file.byteLength} bytes`);
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'sniper', preserveGroups: true, pixelArt: true });
  assert.ok(asset.parts.body, 'missing body group');
  assert.ok(asset.parts.bolt, 'missing bolt group');
  assert.ok(asset.stats.triangles <= 600, `too many tris: ${asset.stats.triangles}`);
  assert.ok(asset.stats.drawCalls <= 2, `too many draw calls: ${asset.stats.drawCalls}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  const bodyBox = new THREE.Box3().setFromObject(asset.parts.body);
  assert.ok(bodyBox.min.z < -0.75, `barrel should point -Z, got minZ=${bodyBox.min.z}`);
  assert.ok(asset.stats.size[2] > 1.1 && asset.stats.size[2] < 1.5, `unexpected length ${asset.stats.size[2]}`);
  disposeModelAsset(asset);
});

test('dog.glb decodes with articulated pivots within low-end budget', async () => {
  const file = await readFile(new URL('../lib/models/dog.glb', import.meta.url));
  assert.ok(file.byteLength <= 56320, `dog.glb too large: ${file.byteLength} bytes`);
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'dog', preserveGroups: true, pixelArt: true });
  for (const part of ['body', 'head', 'leg_fl', 'leg_fr', 'leg_bl', 'leg_br', 'tail']) {
    assert.ok(asset.parts[part], `missing ${part} group`);
  }
  assert.ok(asset.stats.triangles <= 550, `too many tris: ${asset.stats.triangles}`);
  assert.ok(asset.materials.length <= 2, `too many materials: ${asset.materials.length}`);
  assert.ok(asset.stats.drawCalls <= 7, `too many draw calls: ${asset.stats.drawCalls}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  assert.ok(Math.abs(asset.stats.minY) < 0.08, `feet should rest near Y=0, got minY=${asset.stats.minY}`);
  const headBox = new THREE.Box3().setFromObject(asset.parts.head);
  assert.ok(headBox.max.z > 0.5, `head should face +Z, got maxZ=${headBox.max.z}`);
  disposeModelAsset(asset);
});

test('horse.glb decodes with articulated mount pivots within low-end budget', async () => {
  const file = await readFile(new URL('../lib/models/horse.glb', import.meta.url));
  assert.ok(file.byteLength <= 61440, `horse.glb too large: ${file.byteLength} bytes`);
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'horse', preserveGroups: true, pixelArt: true });
  for (const part of ['body', 'neck', 'head', 'leg_fl', 'leg_fr', 'leg_bl', 'leg_br', 'tail']) {
    assert.ok(asset.parts[part], `missing ${part} group`);
  }
  assert.ok(asset.stats.triangles <= 650, `too many tris: ${asset.stats.triangles}`);
  assert.equal(asset.materials.length, 1, `expected 1 shared material, got ${asset.materials.length}`);
  assert.ok(asset.stats.drawCalls <= 8, `too many draw calls: ${asset.stats.drawCalls}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  assert.ok(Math.abs(asset.stats.minY) < 0.08, `hooves should rest near Y=0, got minY=${asset.stats.minY}`);
  const headBox = new THREE.Box3().setFromObject(asset.parts.head);
  assert.ok(headBox.max.z > 1.1, `head should face +Z, got maxZ=${headBox.max.z}`);
  disposeModelAsset(asset);
});

test('survivor.glb decodes with articulated pivots within low-end budget', async () => {
  const file = await readFile(new URL('../lib/models/survivor.glb', import.meta.url));
  assert.ok(file.byteLength <= 61440, `survivor.glb too large: ${file.byteLength} bytes`);
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'survivor', preserveGroups: true, pixelArt: true });
  for (const part of ['torso', 'head', 'arm_l', 'arm_r', 'leg_l', 'leg_r']) {
    assert.ok(asset.parts[part], `missing ${part} group`);
  }
  assert.ok(asset.stats.triangles <= 650, `too many tris: ${asset.stats.triangles}`);
  assert.equal(asset.materials.length, 1, `expected 1 shared material, got ${asset.materials.length}`);
  assert.ok(asset.stats.drawCalls <= 6, `too many draw calls: ${asset.stats.drawCalls}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  assert.ok(Math.abs(asset.stats.minY) < 0.05, `boots should rest near Y=0, got minY=${asset.stats.minY}`);
  assert.ok(asset.stats.size[1] >= 1.7 && asset.stats.size[1] <= 1.95, `unexpected height ${asset.stats.size[1]}`);
  const torsoBox = new THREE.Box3().setFromObject(asset.parts.torso);
  assert.ok(torsoBox.max.z > 0.3, `backpack should sit on +Z, got maxZ=${torsoBox.max.z}`);
  disposeModelAsset(asset);
});

test('camel.glb decodes with articulated mount pivots within low-end budget', async () => {
  const file = await readFile(new URL('../lib/models/camel.glb', import.meta.url));
  assert.ok(file.byteLength <= 61440, `camel.glb too large: ${file.byteLength} bytes`);
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'camel', preserveGroups: true, pixelArt: true });
  for (const part of ['body', 'neck', 'head', 'leg_fl', 'leg_fr', 'leg_bl', 'leg_br', 'tail']) {
    assert.ok(asset.parts[part], `missing ${part} group`);
  }
  assert.ok(asset.stats.triangles <= 650, `too many tris: ${asset.stats.triangles}`);
  assert.equal(asset.materials.length, 1, `expected 1 shared material, got ${asset.materials.length}`);
  assert.equal(asset.textures.length, 1, `expected 1 shared texture, got ${asset.textures.length}`);
  assert.ok(asset.stats.drawCalls <= 8, `too many draw calls: ${asset.stats.drawCalls}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  assert.ok(Math.abs(asset.stats.minY) < 0.05, `feet should rest near Y=0, got minY=${asset.stats.minY}`);
  const headBox = new THREE.Box3().setFromObject(asset.parts.head);
  assert.ok(headBox.max.z > 1.1, `head should face +Z, got maxZ=${headBox.max.z}`);
  disposeModelAsset(asset);
});

test('cultist.glb decodes with articulated ritual pivots within low-end budget', async () => {
  const file = await readFile(new URL('../lib/models/cultist.glb', import.meta.url));
  assert.ok(file.byteLength <= 61440, `cultist.glb too large: ${file.byteLength} bytes`);
  const dv = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const jsonLen = dv.getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + jsonLen)));
  assert.ok(doc.images?.length >= 1, 'missing embedded images');
  for (const img of doc.images) {
    const bv = doc.bufferViews?.[img.bufferView];
    assert.ok(bv && bv.byteLength > 512, `embedded PNG too small (${bv?.byteLength} B); possible blank export`);
  }
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'cultist', preserveGroups: true, pixelArt: true });
  for (const part of ['body', 'skirt', 'torso', 'head', 'arm_l', 'arm_r']) {
    assert.ok(asset.parts[part], `missing ${part} group`);
  }
  assert.ok(asset.stats.triangles <= 650, `too many tris: ${asset.stats.triangles}`);
  assert.ok(asset.materials.length <= 2, `too many materials: ${asset.materials.length}`);
  assert.ok(asset.textures.length <= 2, `too many textures: ${asset.textures.length}`);
  assert.ok(asset.stats.drawCalls <= 5, `too many draw calls: ${asset.stats.drawCalls}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  assert.ok(Math.abs(asset.stats.minY) < 0.05, `robe hem should rest near Y=0, got minY=${asset.stats.minY}`);
  assert.ok(asset.stats.size[1] >= 1.95 && asset.stats.size[1] <= 2.35, `unexpected height ${asset.stats.size[1]}`);
  disposeModelAsset(asset);
});

test('worm.glb decodes with modular head, segment, and tail parts within low-end budget', async () => {
  const file = await readFile(new URL('../lib/models/worm.glb', import.meta.url));
  assert.ok(file.byteLength <= 56320, `worm.glb too large: ${file.byteLength} bytes`);
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'worm', preserveGroups: true, pixelArt: true });
  for (const part of ['head', 'segment', 'tail']) {
    assert.ok(asset.parts[part], `missing ${part} group`);
  }
  const countTris = (obj) => {
    let tris = 0;
    obj.traverse((o) => {
      if (o.isMesh && o.geometry) tris += o.geometry.index ? o.geometry.index.count / 3 : o.geometry.attributes.position.count / 3;
    });
    return Math.round(tris);
  };
  assert.ok(countTris(asset.parts.segment) <= 120, `segment too heavy: ${countTris(asset.parts.segment)} tris`);
  assert.ok(countTris(asset.parts.tail) <= 100, `tail too heavy: ${countTris(asset.parts.tail)} tris`);
  assert.ok(asset.stats.triangles <= 550, `too many total tris: ${asset.stats.triangles}`);
  assert.ok(asset.materials.length <= 2, `too many materials: ${asset.materials.length}`);
  assert.ok(asset.textures.length <= 2, `too many textures: ${asset.textures.length}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  disposeModelAsset(asset);
});

test('pharaoh.glb decodes with Guardian boss pivots within low-end boss budget', async () => {
  const file = await readFile(new URL('../lib/models/pharaoh.glb', import.meta.url));
  assert.ok(file.byteLength <= 71680, `pharaoh.glb too large: ${file.byteLength} bytes`);
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'pharaoh', preserveGroups: true, pixelArt: true });
  for (const part of ['hips', 'torso', 'head', 'arm_l', 'el_l', 'arm_r', 'el_r', 'leg_l', 'kn_l', 'leg_r', 'kn_r']) {
    assert.ok(asset.parts[part], `missing ${part} group`);
  }
  assert.ok(asset.stats.triangles <= 900, `too many tris: ${asset.stats.triangles}`);
  assert.ok(asset.materials.length <= 2, `too many materials: ${asset.materials.length}`);
  assert.ok(asset.textures.length <= 2, `too many textures: ${asset.textures.length}`);
  assert.ok(asset.stats.drawCalls <= 11, `too many draw calls: ${asset.stats.drawCalls}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  assert.ok(Math.abs(asset.stats.minY) < 0.05, `feet should rest near Y=0, got minY=${asset.stats.minY}`);
  assert.ok(asset.stats.size[1] >= 2.0 && asset.stats.size[1] <= 2.4, `unexpected height ${asset.stats.size[1]}`);
  disposeModelAsset(asset);
});

test('sentinel.glb decodes with Guardian pivots within multi-spawn low-end budget', async () => {
  const file = await readFile(new URL('../lib/models/sentinel.glb', import.meta.url));
  assert.ok(file.byteLength <= 56320, `sentinel.glb too large: ${file.byteLength} bytes`);
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'sentinel', preserveGroups: true, pixelArt: true });
  for (const part of ['hips', 'torso', 'head', 'arm_l', 'el_l', 'arm_r', 'el_r', 'leg_l', 'kn_l', 'leg_r', 'kn_r']) {
    assert.ok(asset.parts[part], `missing ${part} group`);
  }
  assert.ok(asset.stats.triangles <= 450, `too many tris: ${asset.stats.triangles}`);
  assert.ok(asset.materials.length <= 2, `too many materials: ${asset.materials.length}`);
  assert.ok(asset.textures.length <= 2, `too many textures: ${asset.textures.length}`);
  assert.ok(asset.stats.drawCalls <= 11, `too many draw calls: ${asset.stats.drawCalls}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  assert.ok(Math.abs(asset.stats.minY) < 0.05, `feet should rest near Y=0, got minY=${asset.stats.minY}`);
  assert.ok(asset.stats.size[1] >= 2.0 && asset.stats.size[1] <= 2.4, `unexpected height ${asset.stats.size[1]}`);
  disposeModelAsset(asset);
});

test('waystone.glb decodes with monolith and crystal groups within prop budget', async () => {
  const file = await readFile(new URL('../lib/models/waystone.glb', import.meta.url));
  assert.ok(file.byteLength <= 46080, `waystone.glb too large: ${file.byteLength} bytes`);
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'waystone', preserveGroups: true, pixelArt: true });
  for (const part of ['monolith', 'crystal']) {
    assert.ok(asset.parts[part], `missing ${part} group`);
  }
  assert.ok(asset.stats.triangles <= 350, `too many tris: ${asset.stats.triangles}`);
  assert.ok(asset.materials.length <= 2, `too many materials: ${asset.materials.length}`);
  assert.ok(asset.textures.length <= 2, `too many textures: ${asset.textures.length}`);
  assert.ok(asset.stats.drawCalls <= 3, `too many draw calls: ${asset.stats.drawCalls}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  assert.ok(Math.abs(asset.stats.minY) < 0.05, `plinth should rest near Y=0, got minY=${asset.stats.minY}`);
  assert.ok(asset.stats.size[1] >= 3.6 && asset.stats.size[1] <= 4.8, `unexpected height ${asset.stats.size[1]}`);
  disposeModelAsset(asset);
});

for (const [name, maxBytes, maxDraws, maxW] of [
  ['ammo_box', 25600, 1, 0.55],
  ['medkit', 28672, 2, 0.5],
  ['battery', 28672, 2, 0.35],
]) {
  test(`${name}.glb decodes within low-end survival pickup budget`, async () => {
    const file = await readFile(new URL(`../lib/models/${name}.glb`, import.meta.url));
    assert.ok(file.byteLength <= maxBytes, `${name}.glb too large: ${file.byteLength} bytes`);
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const asset = decodeBlockbenchModel(bytes, { name, preserveGroups: false, pixelArt: true });
    assert.ok(asset.stats.triangles <= 180, `${name} too many tris: ${asset.stats.triangles}`);
    assert.ok(asset.stats.drawCalls <= maxDraws, `${name} too many draw calls: ${asset.stats.drawCalls}`);
    assert.ok(asset.materials.length <= maxDraws, `${name} too many materials: ${asset.materials.length}`);
    for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
      assert.ok(Number.isFinite(v), 'non-finite bound');
    }
    assert.ok(Math.abs(asset.stats.minY) < 0.05, `${name} should rest near Y=0, got minY=${asset.stats.minY}`);
    assert.ok(asset.stats.size[0] <= maxW && asset.stats.size[2] <= maxW, `${name} unexpected footprint ${asset.stats.size}`);
    disposeModelAsset(asset);
  });
}

test('machete.glb decodes within low-end Brute weapon budget', async () => {
  const file = await readFile(new URL('../lib/models/machete.glb', import.meta.url));
  assert.ok(file.byteLength <= 25600, `machete.glb too large: ${file.byteLength} bytes`);
  const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  const asset = decodeBlockbenchModel(bytes, { name: 'machete', preserveGroups: false, pixelArt: true });
  assert.ok(asset.stats.triangles <= 180, `machete too many tris: ${asset.stats.triangles}`);
  assert.equal(asset.stats.drawCalls, 1, `machete expected 1 draw call, got ${asset.stats.drawCalls}`);
  assert.equal(asset.materials.length, 1, `machete expected 1 material, got ${asset.materials.length}`);
  for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
    assert.ok(Number.isFinite(v), 'non-finite bound');
  }
  disposeModelAsset(asset);
});

for (const [name, maxBytes, maxTris, maxW] of [
  ['canned', 20480, 120, 0.3],
  ['water', 22528, 140, 0.35],
  ['grain', 22528, 140, 0.45],
]) {
  test(`${name}.glb decodes within low-end ration pickup budget`, async () => {
    const file = await readFile(new URL(`../lib/models/${name}.glb`, import.meta.url));
    assert.ok(file.byteLength <= maxBytes, `${name}.glb too large: ${file.byteLength} bytes`);
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const asset = decodeBlockbenchModel(bytes, { name, preserveGroups: false, pixelArt: true });
    assert.ok(asset.stats.triangles <= maxTris, `${name} too many tris: ${asset.stats.triangles}`);
    assert.equal(asset.stats.drawCalls, 1, `${name} expected 1 draw call, got ${asset.stats.drawCalls}`);
    assert.equal(asset.materials.length, 1, `${name} expected 1 material, got ${asset.materials.length}`);
    for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
      assert.ok(Number.isFinite(v), 'non-finite bound');
    }
    assert.ok(Math.abs(asset.stats.minY) < 0.05, `${name} should rest near Y=0, got minY=${asset.stats.minY}`);
    assert.ok(asset.stats.size[0] <= maxW && asset.stats.size[2] <= maxW, `${name} unexpected footprint ${asset.stats.size}`);
    disposeModelAsset(asset);
  });
}

for (const [name, maxBytes, maxTris] of [
  ['zombie_walker', 56320, 500],
  ['zombie_feral', 56320, 500],
  ['zombie_brute', 61440, 550],
]) {
  test(`${name}.glb decodes with dismemberment pivots within horde budget`, async () => {
    const file = await readFile(new URL(`../lib/models/${name}.glb`, import.meta.url));
    assert.ok(file.byteLength <= maxBytes, `${name}.glb too large: ${file.byteLength} bytes`);
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const asset = decodeBlockbenchModel(bytes, { name, preserveGroups: true, pixelArt: true });
    for (const part of ['hips', 'torso', 'head', 'arm_l', 'el_l', 'arm_r', 'el_r', 'leg_l', 'kn_l', 'leg_r', 'kn_r']) {
      assert.ok(asset.parts[part], `missing ${part} group`);
    }
    assert.ok(asset.stats.triangles <= maxTris, `too many tris: ${asset.stats.triangles}`);
    assert.equal(asset.materials.length, 1, `expected 1 shared material, got ${asset.materials.length}`);
    assert.equal(asset.textures.length, 1, `expected 1 shared texture, got ${asset.textures.length}`);
    assert.equal(asset.stats.drawCalls, 11, `expected 11 limb draw calls, got ${asset.stats.drawCalls}`);
    for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
      assert.ok(Number.isFinite(v), 'non-finite bound');
    }
    assert.ok(Math.abs(asset.stats.minY) < 0.05, `feet should rest near Y=0, got minY=${asset.stats.minY}`);
    assert.ok(asset.stats.size[1] >= 1.75 && asset.stats.size[1] <= 2.05, `unexpected height ${asset.stats.size[1]}`);
    disposeModelAsset(asset);
  });
}

for (const [name, maxBytes, maxTris, minH, maxH] of [
  ['pine', 46080, 420, 10.5, 11.5],
  ['dead_tree', 40960, 380, 7.0, 8.2],
  ['twisted_tree', 46080, 450, 7.0, 8.2],
  ['thorn_bush', 25600, 220, 0.7, 1.1],
  ['fern', 22528, 160, 0.45, 0.9],
  ['fungal_cluster', 25600, 220, 0.3, 0.65],
  ['dry_grass', 16384, 96, 0.45, 0.85],
]) {
  test(`${name}.glb decodes as single-mesh instancing-safe foliage within forest budget`, async () => {
    const file = await readFile(new URL(`../lib/models/${name}.glb`, import.meta.url));
    assert.ok(file.byteLength <= maxBytes, `${name}.glb too large: ${file.byteLength} bytes`);
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const asset = decodeBlockbenchModel(bytes, { name, preserveGroups: false, pixelArt: true });
    assert.ok(asset.stats.triangles <= maxTris, `${name} too many tris: ${asset.stats.triangles}`);
    assert.equal(asset.stats.drawCalls, 1, `${name} expected 1 draw call, got ${asset.stats.drawCalls}`);
    assert.equal(asset.materials.length, 1, `${name} expected 1 material, got ${asset.materials.length}`);
    assert.equal(asset.textures.length, 1, `${name} expected 1 texture, got ${asset.textures.length}`);
    for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
      assert.ok(Number.isFinite(v), 'non-finite bound');
    }
    assert.ok(Math.abs(asset.stats.minY) < 0.05, `${name} trunk base should rest near Y=0, got minY=${asset.stats.minY}`);
    assert.ok(asset.stats.size[1] >= minH && asset.stats.size[1] <= maxH, `${name} unexpected height ${asset.stats.size[1]}`);
    disposeModelAsset(asset);
  });
}

for (const [name, maxBytes, maxTris, minH, maxH] of [
  ['ritual_altar', 46080, 350, 0.9, 1.3],
  ['sarcophagus', 43008, 320, 1.1, 1.45],
  ['pyramid_statue', 43008, 320, 3.8, 4.4],
  ['standing_stone', 32768, 220, 2.8, 3.2],
  ['lantern_post', 35840, 260, 1.9, 2.15],
]) {
  test(`${name}.glb decodes within low-end landmark budget`, async () => {
    const file = await readFile(new URL(`../lib/models/${name}.glb`, import.meta.url));
    assert.ok(file.byteLength <= maxBytes, `${name}.glb too large: ${file.byteLength} bytes`);
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
    const asset = decodeBlockbenchModel(bytes, { name, preserveGroups: false, pixelArt: true });
    assert.ok(asset.stats.triangles <= maxTris, `${name} too many tris: ${asset.stats.triangles}`);
    assert.ok(asset.stats.drawCalls <= 2, `${name} too many draw calls: ${asset.stats.drawCalls}`);
    assert.ok(asset.materials.length <= 2, `${name} too many materials: ${asset.materials.length}`);
    assert.equal(asset.textures.length, 2, `${name} expected 2 textures (base + emissive), got ${asset.textures.length}`);
    for (const v of [...asset.stats.size, asset.stats.minY, asset.stats.maxY]) {
      assert.ok(Number.isFinite(v), 'non-finite bound');
    }
    assert.ok(Math.abs(asset.stats.minY) < 0.05, `${name} base should rest near Y=0, got minY=${asset.stats.minY}`);
    assert.ok(asset.stats.size[1] >= minH && asset.stats.size[1] <= maxH, `${name} unexpected height ${asset.stats.size[1]}`);
    if (name === 'lantern_post') {
      assert.ok(asset.parts.lantern_body && asset.parts.lantern_glass, 'lantern_post missing lantern_body/lantern_glass parts for lit/unlit instancing');
      const gBox = new THREE.Box3().setFromObject(asset.parts.lantern_glass);
      const center = gBox.getCenter(new THREE.Vector3());
      assert.ok(Math.abs(center.x - 0.38) < 0.02 && Math.abs(center.y - 1.6) < 0.02 && Math.abs(center.z) < 0.02,
        `lantern_glass center ${center.toArray()} drifted from (0.38, 1.60, 0)`);
    }
    disposeModelAsset(asset);
  });
}

test('all Blockbench GLB models embed non-blank PNG textures', async () => {
  for (const name of bbModelNames) {
    const file = await readFile(new URL(`../lib/models/${name}.glb`, import.meta.url));
    const dv = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const jsonLen = dv.getUint32(12, true);
    const binOff = 20 + jsonLen + 8;
    const doc = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + jsonLen)));
    assert.ok(doc.images?.length >= 1, `${name}.glb missing embedded images`);
    doc.images.forEach((img, idx) => {
      const bv = doc.bufferViews?.[img.bufferView];
      const minBytes = idx === 0 ? 512 : 200;
      assert.ok(bv && bv.byteLength > minBytes, `${name}.glb image[${idx}] bufferView too small (${bv?.byteLength} B); possible blank export`);
      const png = file.subarray(binOff + (bv.byteOffset || 0), binOff + (bv.byteOffset || 0) + bv.byteLength);
      const w = png.readUInt32BE(16);
      const h = png.readUInt32BE(20);
      assert.ok(w >= 64 && h >= 64, `${name}.glb image[${idx}] too small (${w}x${h}); possible placeholder export`);
    });
  }
});
