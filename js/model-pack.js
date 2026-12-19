import * as THREE from '../lib/three.module.min.js';
import { mergeGeos } from './util.js';

export const models = {};
export const modelNames = [
  'zombie_walker', 'zombie_feral', 'zombie_brute', 'dead_tree', 'twisted_tree', 'pine',
  'thorn_bush', 'fern', 'fungal_cluster', 'dry_grass', 'forest_ground', 'desert_ground', 'wasteland_ground',
];

// This Blender export uses tightly packed float vectors, ushort indices and
// flat material factors. Bake the primitives to one vertex-coloured mesh per
// moving part so material changes don't multiply draw calls.
export function decodeModel(bytes, name) {
  const header = new DataView(bytes);
  const length = header.getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, length)));
  const attribute = id => {
    const a = doc.accessors[id], view = doc.bufferViews[a.bufferView];
    const offset = 28 + length + (view.byteOffset || 0) + (a.byteOffset || 0);
    if (view.byteStride || ![5123, 5126].includes(a.componentType)) throw Error('Unsupported GLB layout');
    return a.componentType === 5123
      ? new THREE.BufferAttribute(new Uint16Array(bytes, offset, a.count), 1)
      : new THREE.BufferAttribute(new Float32Array(bytes, offset, a.count * 3), 3);
  };
  const parts = {};
  for (const parent of doc.nodes) {
    for (const child of parent.children || []) {
      const node = doc.nodes[child];
      if (node.mesh === undefined) continue;
      const matrix = new THREE.Matrix4().makeTranslation(...(node.translation || [0, 0, 0]));
      const geometry = mergeGeos(doc.meshes[node.mesh].primitives.map(p => ({
        geo: new THREE.BufferGeometry().setAttribute('position', attribute(p.attributes.POSITION))
          .setAttribute('normal', attribute(p.attributes.NORMAL)).setIndex(attribute(p.indices)),
        color: new THREE.Color().fromArray(doc.materials[p.material].pbrMetallicRoughness.baseColorFactor),
        matrix,
      })));
      geometry.name = name + '/' + parent.name;
      parts[parent.name] = geometry;
    }
  }
  if (!name.startsWith('zombie_')) {
    const geo = parts[name];
    const height = { pine: 11, dead_tree: 7.5, twisted_tree: 7.5 }[name];
    if (height) {
      geo.computeBoundingBox();
      const scale = height / geo.boundingBox.max.y;
      geo.scale(scale, scale, scale);
    }
    return geo;
  }
  // Retarget to Deadwood's existing hit-tested pivots, including the
  // detachable elbow/knee joints. Keep server and client poses identical.
  const offset = key => new THREE.Vector3().fromArray(doc.nodes.find(n => n.name === key).translation);
  const brute = name === 'zombie_brute';
  parts.Torso.scale((brute ? .4 : .285) / offset('Arm_R').x, (brute ? .62 : .6) / offset('Head').y, 1.1);
  for (const side of ['L', 'R']) {
    for (const [upper, lower, length] of [['Arm_', 'Forearm_', .32], ['Thigh_', 'Shin_', .47]]) {
      const axis = offset(lower + side);
      const geo = parts[upper + side];
      const scale = length / axis.length();
      geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(axis.normalize(), new THREE.Vector3(0,-1,0)));
      geo.scale(1, scale, 1);
    }
    const shin = parts['Shin_' + side];
    shin.computeBoundingBox();
    shin.scale(1, -.45 / shin.boundingBox.min.y, 1);
  }
  return parts;
}

export async function loadModels() {
  await Promise.all(modelNames.map(async name => {
    try {
      const response = await fetch(new URL('../lib/models/' + name + '.glb', import.meta.url));
      if (!response.ok) throw Error(response.statusText);
      models[name] = decodeModel(await response.arrayBuffer(), name);
    } catch (error) {
      console.warn('Using procedural fallback for ' + name, error);
    }
  }));
}

// Replace selected 10 m squares in the chunk mesh. Interpolate the same
// two triangles as PlaneGeometry so tile borders meet the original slopes.
export function detailTerrain(ground, segments, size, x0, z0, select) {
  const step = size / segments, span = 10 / step, stride = segments + 1;
  if (!Number.isInteger(span) || segments % span) return;
  const tiles = [], replaced = new Uint8Array(segments * segments);
  const base = ground.attributes;
  let count = base.position.count;
  for (let j = 0; j < segments; j += span) {
    for (let i = 0; i < segments; i += span) {
      const x = x0 + step * i + 5, z = z0 + step * j + 5;
      const tile = select(x, z);
      if (!tile) continue;
      tiles.push({ x, z, tile });
      count += tile.attributes.position.count;
      for (let row = j; row < j + span; row++) replaced.fill(1, row * segments + i, row * segments + i + span);
    }
  }
  if (!tiles.length) return;
  const indices = [];
  for (let i = 0; i < ground.index.count; i++) {
    if (!replaced[Math.floor(i / 6)]) indices.push(ground.index.getX(i));
  }
  const output = {};
  for (const [key, attr] of Object.entries(base)) {
    const array = new Float32Array(count * attr.itemSize);
    array.set(attr.array);
    output[key] = new THREE.BufferAttribute(array, attr.itemSize);
  }
  let next = base.position.count;
  for (const { x, z, tile } of tiles) {
    const { position, color, normal } = tile.attributes;
    for (let v = 0; v < position.count; v++, next++) {
      const px = x + position.getX(v), pz = z + position.getZ(v);
      const u = (px - x0) / step, w = (pz - z0) / step;
      const i = Math.min(segments - 1, Math.floor(u)), j = Math.min(segments - 1, Math.floor(w));
      const a = j * stride + i, b = a + stride, c = b + 1, d = a + 1;
      const du = u - i, dw = w - j, heights = base.position;
      const y = du + dw <= 1
        ? heights.getY(a) * (1 - du - dw) + heights.getY(d) * du + heights.getY(b) * dw
        : heights.getY(c) * (du + dw - 1) + heights.getY(d) * (1 - dw) + heights.getY(b) * (1 - du);
      output.position.setXYZ(next, px, y + position.getY(v), pz);
      output.uv.setXY(next, px * .8, pz * .8);
      output.normal.copyAt(next, normal, v);
      output.color.copyAt(next, color, v);
      indices.push(next);
    }
  }
  ground.setIndex(indices);
  for (const [key, attr] of Object.entries(output)) ground.setAttribute(key, attr);
}
