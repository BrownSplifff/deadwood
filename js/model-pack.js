import { WornMaterial } from './paint.js';
import * as THREE from '../lib/three.module.min.js';
import { mergeGeos } from './util.js';

export const models = {};
export const bbModels = {};
export const modelNames = [
  'forest_ground', 'desert_ground', 'wasteland_ground',
];
export const bbModelNames = ['ember_blade', 'glock', 'rifle', 'sniper', 'dog', 'horse', 'survivor', 'camel', 'cultist', 'worm', 'pharaoh', 'sentinel', 'waystone', 'ammo_box', 'medkit', 'battery', 'machete', 'canned', 'water', 'grain', 'zombie_walker', 'zombie_feral', 'zombie_brute', 'pine', 'dead_tree', 'twisted_tree', 'thorn_bush', 'fern', 'fungal_cluster', 'dry_grass', 'ritual_altar', 'sarcophagus', 'pyramid_statue', 'standing_stone', 'lantern_post'];
export const bbModelOpts = {
  ember_blade: { preserveGroups: true, pixelArt: true },
  glock: { preserveGroups: true, pixelArt: true },
  rifle: { preserveGroups: true, pixelArt: true },
  sniper: { preserveGroups: true, pixelArt: true },
  dog: { preserveGroups: true, pixelArt: true },
  horse: { preserveGroups: true, pixelArt: true },
  survivor: { preserveGroups: true, pixelArt: true },
  camel: { preserveGroups: true, pixelArt: true },
  cultist: { preserveGroups: true, pixelArt: true },
  worm: { preserveGroups: true, pixelArt: true },
  pharaoh: { preserveGroups: true, pixelArt: true },
  sentinel: { preserveGroups: true, pixelArt: true },
  waystone: { preserveGroups: true, pixelArt: true },
  ammo_box: { preserveGroups: false, pixelArt: true },
  medkit: { preserveGroups: false, pixelArt: true },
  battery: { preserveGroups: false, pixelArt: true },
  machete: { preserveGroups: false, pixelArt: true },
  canned: { preserveGroups: false, pixelArt: true },
  water: { preserveGroups: false, pixelArt: true },
  grain: { preserveGroups: false, pixelArt: true },
  zombie_walker: { preserveGroups: true, pixelArt: true },
  zombie_feral: { preserveGroups: true, pixelArt: true },
  zombie_brute: { preserveGroups: true, pixelArt: true },
  pine: { preserveGroups: false, pixelArt: true },
  dead_tree: { preserveGroups: false, pixelArt: true },
  twisted_tree: { preserveGroups: false, pixelArt: true },
  thorn_bush: { preserveGroups: false, pixelArt: true },
  fern: { preserveGroups: false, pixelArt: true },
  fungal_cluster: { preserveGroups: false, pixelArt: true },
  dry_grass: { preserveGroups: false, pixelArt: true },
  ritual_altar: { preserveGroups: false, pixelArt: true },
  sarcophagus: { preserveGroups: false, pixelArt: true },
  pyramid_statue: { preserveGroups: false, pixelArt: true },
  standing_stone: { preserveGroups: false, pixelArt: true },
  lantern_post: { preserveGroups: false, pixelArt: true },
};

const GLB_MAGIC = 0x46546c67; // 'glTF'
const CHUNK_JSON = 0x4e4f534a; // 'JSON'
const CHUNK_BIN = 0x004e4942; // 'BIN\0'

const TYPE_SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const COMP_INFO = {
  5120: { Ctor: Int8Array, size: 1, get: (dv, o) => dv.getInt8(o), norm: 127 },
  5121: { Ctor: Uint8Array, size: 1, get: (dv, o) => dv.getUint8(o), norm: 255 },
  5122: { Ctor: Int16Array, size: 2, get: (dv, o) => dv.getInt16(o, true), norm: 32767 },
  5123: { Ctor: Uint16Array, size: 2, get: (dv, o) => dv.getUint16(o, true), norm: 65535 },
  5125: { Ctor: Uint32Array, size: 4, get: (dv, o) => dv.getUint32(o, true), norm: 4294967295 },
  5126: { Ctor: Float32Array, size: 4, get: (dv, o) => dv.getFloat32(o, true), norm: 1 },
};
const WRAP_MODE = {
  10497: THREE.RepeatWrapping,
  33071: THREE.ClampToEdgeWrapping,
  33648: THREE.MirroredRepeatWrapping,
};

function toArrayBufferView(bytes) {
  if (bytes instanceof ArrayBuffer) return { buffer: bytes, byteOffset: 0, byteLength: bytes.byteLength };
  if (ArrayBuffer.isView(bytes)) return { buffer: bytes.buffer, byteOffset: bytes.byteOffset, byteLength: bytes.byteLength };
  throw new TypeError('Expected ArrayBuffer or TypedArray');
}

function parseGLB(bytes) {
  const { buffer, byteOffset, byteLength } = toArrayBufferView(bytes);
  if (byteLength < 12) throw new Error('Invalid GLB: file too short');
  const dv = new DataView(buffer, byteOffset, byteLength);
  if (dv.getUint32(0, true) !== GLB_MAGIC) throw new Error('Invalid GLB: bad magic header');
  if (dv.getUint32(4, true) !== 2) throw new Error('Unsupported GLB version');
  const totalLen = Math.min(dv.getUint32(8, true), byteLength);
  let doc = null;
  let binOffset = -1;
  let binLength = 0;
  for (let off = 12; off + 8 <= totalLen; ) {
    const chunkLen = dv.getUint32(off, true);
    const chunkType = dv.getUint32(off + 4, true);
    const dataStart = off + 8;
    if (dataStart + chunkLen > totalLen) break;
    if (chunkType === CHUNK_JSON) {
      doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, byteOffset + dataStart, chunkLen)));
    } else if (chunkType === CHUNK_BIN) {
      binOffset = byteOffset + dataStart;
      binLength = chunkLen;
    }
    off = dataStart + chunkLen;
  }
  if (!doc) throw new Error('Invalid GLB: missing JSON chunk');
  return { doc, buffer, binOffset, binLength };
}

function readAccessor(glb, accessorId) {
  const { doc, buffer, binOffset, binLength } = glb;
  const a = doc.accessors?.[accessorId];
  if (!a) throw new Error('Invalid GLB: missing accessor ' + accessorId);
  const view = doc.bufferViews?.[a.bufferView];
  if (!view || binOffset < 0) throw new Error('Invalid GLB: missing bufferView');
  const info = COMP_INFO[a.componentType];
  const itemSize = TYPE_SIZE[a.type];
  if (!info || !itemSize) throw new Error('Unsupported GLB layout');
  const start = (view.byteOffset || 0) + (a.byteOffset || 0);
  const stride = view.byteStride || info.size * itemSize;
  const lastEnd = start + (a.count > 0 ? (a.count - 1) * stride + info.size * itemSize : 0);
  if (lastEnd > binLength) throw new Error('Invalid GLB: accessor out of bounds');

  const packed = stride === info.size * itemSize;
  const aligned = (binOffset + start) % info.size === 0;
  if (packed && aligned && !a.normalized) {
    return { array: new info.Ctor(buffer, binOffset + start, a.count * itemSize), itemSize, count: a.count, componentType: a.componentType };
  }
  const dv = new DataView(buffer, binOffset, binLength);
  const out = a.normalized ? new Float32Array(a.count * itemSize) : new info.Ctor(a.count * itemSize);
  for (let i = 0; i < a.count; i++) {
    const base = start + i * stride;
    for (let c = 0; c < itemSize; c++) {
      let v = info.get(dv, base + c * info.size);
      if (a.normalized) v = Math.max(-1, v / info.norm);
      out[i * itemSize + c] = v;
    }
  }
  return { array: out, itemSize, count: a.count, componentType: a.componentType };
}

function readBufferViewBytes(glb, bufferViewId) {
  const view = glb.doc.bufferViews?.[bufferViewId];
  if (!view || glb.binOffset < 0) return null;
  const start = view.byteOffset || 0;
  if (start + view.byteLength > glb.binLength) return null;
  return new Uint8Array(glb.buffer, glb.binOffset + start, view.byteLength);
}

function decodeDataUri(uri) {
  const m = /^data:([^;,]+)?(;base64)?,(.*)$/.exec(uri);
  if (!m) return null;
  const mime = m[1] || 'image/png';
  const body = m[3] || '';
  if (m[2]) {
    const bin = typeof atob === 'function' ? atob(body) : Buffer.from(body, 'base64').toString('binary');
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return { bytes: out, mime };
  }
  return { bytes: new TextEncoder().encode(decodeURIComponent(body)), mime };
}

function nodeLocalMatrix(node) {
  const m = new THREE.Matrix4();
  if (node?.matrix) return m.fromArray(node.matrix);
  const t = node?.translation ? new THREE.Vector3().fromArray(node.translation) : new THREE.Vector3();
  const q = node?.rotation ? new THREE.Quaternion().fromArray(node.rotation) : new THREE.Quaternion();
  const s = node?.scale ? new THREE.Vector3().fromArray(node.scale) : new THREE.Vector3(1, 1, 1);
  return m.compose(t, q, s);
}

function buildPrimitiveGeometry(glb, p) {
  const g = new THREE.BufferGeometry();
  const pos = readAccessor(glb, p.attributes.POSITION);
  g.setAttribute('position', new THREE.BufferAttribute(pos.array, pos.itemSize));
  if (p.attributes.NORMAL !== undefined) {
    const nor = readAccessor(glb, p.attributes.NORMAL);
    g.setAttribute('normal', new THREE.BufferAttribute(nor.array, nor.itemSize));
  }
  if (p.attributes.TEXCOORD_0 !== undefined) {
    const uv = readAccessor(glb, p.attributes.TEXCOORD_0);
    g.setAttribute('uv', new THREE.BufferAttribute(uv.array, uv.itemSize));
  }
  if (p.indices !== undefined) {
    const idx = readAccessor(glb, p.indices);
    // WebGL index buffers require Uint16 or Uint32; widen Uint8 indices safely.
    const arr = idx.componentType === 5121 ? Uint16Array.from(idx.array) : idx.array;
    g.setIndex(new THREE.BufferAttribute(arr, 1));
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

function mergeNonIndexed(geometries) {
  let totalVerts = 0;
  let hasUv = false;
  const src = geometries.map((geo) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (g.attributes.uv) hasUv = true;
    totalVerts += g.attributes.position.count;
    return g;
  });
  const pos = new Float32Array(totalVerts * 3);
  const nor = new Float32Array(totalVerts * 3);
  const uv = hasUv ? new Float32Array(totalVerts * 2) : null;
  let offset = 0;
  for (let i = 0; i < src.length; i++) {
    const g = src[i];
    const pa = g.attributes.position.array;
    const na = g.attributes.normal.array;
    const n = g.attributes.position.count;
    pos.set(pa, offset * 3);
    nor.set(na, offset * 3);
    if (uv && g.attributes.uv) uv.set(g.attributes.uv.array, offset * 2);
    offset += n;
    if (g !== geometries[i]) g.dispose();
    geometries[i].dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return out;
}

// This Blender export uses tightly packed float vectors, ushort indices and
// flat material factors. Bake the primitives to one vertex-coloured mesh per
// moving part so material changes don't multiply draw calls.
export function decodeModel(bytes, name) {
  const glb = parseGLB(bytes);
  const { doc } = glb;
  const parts = {};
  for (const parent of doc.nodes) {
    for (const child of parent.children || []) {
      const node = doc.nodes[child];
      if (node.mesh === undefined) continue;
      const matrix = nodeLocalMatrix(node);
      const geometry = mergeGeos(doc.meshes[node.mesh].primitives.map((p) => {
        const factor = doc.materials?.[p.material]?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1];
        return {
          geo: buildPrimitiveGeometry(glb, p),
          color: new THREE.Color().fromArray(factor),
          matrix,
        };
      }));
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
  const offset = (key) => new THREE.Vector3().fromArray(doc.nodes.find((n) => n.name === key).translation);
  const brute = name === 'zombie_brute';
  parts.Torso.scale((brute ? .4 : .285) / offset('Arm_R').x, (brute ? .62 : .6) / offset('Head').y, 1.1);
  for (const side of ['L', 'R']) {
    for (const [upper, lower, length] of [['Arm_', 'Forearm_', .32], ['Thigh_', 'Shin_', .47]]) {
      const axis = offset(lower + side);
      const geo = parts[upper + side];
      const scale = length / axis.length();
      geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(axis.normalize(), new THREE.Vector3(0, -1, 0)));
      geo.scale(1, scale, 1);
    }
    const shin = parts['Shin_' + side];
    shin.computeBoundingBox();
    shin.scale(1, -.45 / shin.boundingBox.min.y, 1);
  }
  return parts;
}

function getRootNodes(doc) {
  const sceneIdx = doc.scene ?? 0;
  const sceneNodes = doc.scenes?.[sceneIdx]?.nodes;
  if (sceneNodes?.length) return sceneNodes;
  const hasParent = new Set();
  for (const n of doc.nodes || []) for (const c of n.children || []) hasParent.add(c);
  const roots = [];
  (doc.nodes || []).forEach((_, i) => { if (!hasParent.has(i)) roots.push(i); });
  return roots;
}

/**
 * Decode a Blockbench Generic Model `.glb` with full TRS hierarchy, UVs, uint8/16/32 or
 * non-indexed primitives, auto-generated normals, embedded PNG textures (browser only),
 * and low-end `MeshLambertMaterial` defaults.
 */
export function decodeBlockbenchModel(bytes, opts = {}) {
  const glb = parseGLB(bytes);
  const { doc } = glb;
  const pixelArt = opts.pixelArt !== false;
  const preserveGroups = !!opts.preserveGroups;
  const canDecodeImages = typeof createImageBitmap === 'function' && typeof Blob === 'function';

  const texturePromises = [];
  const textures = [];
  const texCache = new Map();

  function resolveTexture(texIdx) {
    if (texIdx === undefined || !doc.textures?.[texIdx]) return null;
    if (texCache.has(texIdx)) return texCache.get(texIdx);
    const texDef = doc.textures[texIdx];
    const imgDef = doc.images?.[texDef.source];
    const sampler = doc.samplers?.[texDef.sampler] || {};
    const tex = new THREE.Texture();
    tex.name = imgDef?.name || texDef.name || ('texture_' + texIdx);
    tex.flipY = false;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = WRAP_MODE[sampler.wrapS] ?? THREE.RepeatWrapping;
    tex.wrapT = WRAP_MODE[sampler.wrapT] ?? THREE.RepeatWrapping;
    tex.magFilter = pixelArt ? THREE.NearestFilter : THREE.LinearFilter;
    tex.minFilter = pixelArt ? THREE.NearestFilter : THREE.LinearFilter;
    tex.generateMipmaps = !pixelArt;
    textures.push(tex);

    let promise = null;
    let payload = null;
    if (imgDef?.bufferView !== undefined) {
      const raw = readBufferViewBytes(glb, imgDef.bufferView);
      if (raw) payload = { bytes: raw, mime: imgDef.mimeType || 'image/png' };
    } else if (typeof imgDef?.uri === 'string' && imgDef.uri.startsWith('data:')) {
      payload = decodeDataUri(imgDef.uri);
    }
    if (payload && canDecodeImages) {
      const blob = new Blob([payload.bytes], { type: payload.mime });
      promise = createImageBitmap(blob, { imageOrientation: 'none' }).then((bitmap) => {
        tex.image = bitmap;
        tex.needsUpdate = true;
        return tex;
      }).catch((err) => {
        console.warn('Failed to decode embedded GLB texture ' + tex.name, err);
        return null;
      });
      texturePromises.push(promise);
    }
    const entry = { tex, promise };
    texCache.set(texIdx, entry);
    return entry;
  }

  const materials = [];
  const matCache = new Map();
  function attachTexture(mat, prop, entry) {
    if (!entry) return;
    if (entry.promise) {
      entry.promise.then((t) => {
        if (t) {
          mat[prop] = t;
          mat.needsUpdate = true;
        }
      });
    } else {
      // Either already decoded or headless Node (keep texture metadata attached).
      mat[prop] = entry.tex;
    }
  }
  function getMaterial(matIdx) {
    const key = matIdx === undefined ? -1 : matIdx;
    if (matCache.has(key)) return matCache.get(key);
    const def = matIdx !== undefined ? doc.materials?.[matIdx] : null;
    const pbr = def?.pbrMetallicRoughness || {};
    const factor = pbr.baseColorFactor ?? [1, 1, 1, 1];
    const params = {
      color: new THREE.Color(factor[0], factor[1], factor[2]),
      side: def?.doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    };
    if (def?.emissiveFactor) {
      params.emissive = new THREE.Color(def.emissiveFactor[0], def.emissiveFactor[1], def.emissiveFactor[2]);
    }
    if (def?.alphaMode === 'MASK') {
      params.alphaTest = def.alphaCutoff ?? 0.5;
    } else if (def?.alphaMode === 'BLEND') {
      params.transparent = true;
      params.opacity = factor[3] ?? 1;
    }
    const mat = new WornMaterial(params);
    mat.name = def?.name || ('material_' + key);

    attachTexture(mat, 'map', resolveTexture(pbr.baseColorTexture?.index));
    attachTexture(mat, 'emissiveMap', resolveTexture(def?.emissiveTexture?.index));

    matCache.set(key, mat);
    materials.push(mat);
    return mat;
  }

  const group = new THREE.Group();
  group.name = opts.name || doc.scenes?.[doc.scene ?? 0]?.name || 'blockbench_model';
  const parts = {};
  const rootIndices = getRootNodes(doc);

  if (preserveGroups) {
    const buildNode = (idx) => {
      const node = doc.nodes[idx];
      const obj = new THREE.Group();
      obj.name = node.name || ('node_' + idx);
      nodeLocalMatrix(node).decompose(obj.position, obj.quaternion, obj.scale);
      if (node.mesh !== undefined) {
        const meshDef = doc.meshes[node.mesh];
        for (const p of meshDef.primitives) {
          const geo = buildPrimitiveGeometry(glb, p);
          const mesh = new THREE.Mesh(geo, getMaterial(p.material));
          mesh.name = meshDef.name || obj.name;
          obj.add(mesh);
        }
      }
      for (const childIdx of node.children || []) obj.add(buildNode(childIdx));
      if (node.name) parts[node.name] = obj;
      return obj;
    };
    for (const rootIdx of rootIndices) group.add(buildNode(rootIdx));
  } else {
    const buckets = new Map();
    const visit = (idx, parentWorld) => {
      const node = doc.nodes[idx];
      const world = parentWorld.clone().multiply(nodeLocalMatrix(node));
      if (node.mesh !== undefined) {
        const meshDef = doc.meshes[node.mesh];
        for (const p of meshDef.primitives) {
          const key = p.material === undefined ? -1 : p.material;
          const geo = buildPrimitiveGeometry(glb, p);
          geo.applyMatrix4(world);
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key).push(geo);
        }
      }
      for (const childIdx of node.children || []) visit(childIdx, world);
    };
    const identity = new THREE.Matrix4();
    for (const rootIdx of rootIndices) visit(rootIdx, identity);

    for (const [key, list] of buckets) {
      const geo = list.length === 1 ? list[0] : mergeNonIndexed(list);
      const mat = getMaterial(key === -1 ? undefined : key);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = mat.name;
      geo.name = group.name + '/' + mat.name;
      group.add(mesh);
      parts[mat.name] = mesh;
    }
  }

  group.updateMatrixWorld(true);
  let triangles = 0;
  let drawCalls = 0;
  const box = new THREE.Box3();
  group.traverse((o) => {
    if (!o.isMesh) return;
    drawCalls++;
    const g = o.geometry;
    triangles += g.index ? g.index.count / 3 : g.attributes.position.count / 3;
    g.computeBoundingBox();
    if (g.boundingBox) box.union(g.boundingBox.clone().applyMatrix4(o.matrixWorld));
  });
  const empty = box.isEmpty();
  const sizeVec = empty ? new THREE.Vector3() : box.getSize(new THREE.Vector3());
  const stats = {
    triangles: Math.round(triangles),
    drawCalls,
    textures: textures.length,
    size: [sizeVec.x, sizeVec.y, sizeVec.z],
    minY: empty ? 0 : box.min.y,
    maxY: empty ? 0 : box.max.y,
  };

  const ready = Promise.all(texturePromises).then(() => asset);
  const asset = { group, parts, materials, textures, stats, ready };
  return asset;
}

export async function loadBlockbenchModel(name, opts = {}) {
  const key = `${name}:${opts.preserveGroups ? 1 : 0}:${opts.pixelArt === false ? 0 : 1}`;
  if (bbModels[key]) return bbModels[key];
  const response = await fetch(new URL('../lib/models/' + name + '.glb', import.meta.url));
  if (!response.ok) throw new Error('Failed to load model ' + name + ': ' + response.statusText);
  const asset = decodeBlockbenchModel(await response.arrayBuffer(), { name, ...opts });
  await asset.ready;
  bbModels[key] = asset;
  if (!opts.preserveGroups && opts.pixelArt !== false) bbModels[name] = asset;
  return asset;
}

export function cloneBbModel(name, { castShadow = false, receiveShadow = false, noShadow = false } = {}) {
  const asset = name ? bbModels[name] : null;
  if (!asset?.group) return null;
  const model = asset.group.clone(true);
  const castFn = typeof castShadow === 'function' ? castShadow : null;
  model.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = castFn ? !!castFn(o) : !!castShadow;
    o.receiveShadow = !!receiveShadow;
    o.userData.shared = true;
    if (noShadow) o.userData.noShadow = true;
  });
  return model;
}

export function disposeModelAsset(asset) {
  if (!asset) return;
  const geos = new Set();
  asset.group?.traverse((o) => { if (o.isMesh && o.geometry) geos.add(o.geometry); });
  for (const g of geos) g.dispose();
  for (const m of asset.materials || []) m.dispose();
  for (const t of asset.textures || []) {
    t.image?.close?.();
    t.dispose();
  }
}

export async function loadModels() {
  const legacy = modelNames.map(async (name) => {
    try {
      const response = await fetch(new URL('../lib/models/' + name + '.glb', import.meta.url));
      if (!response.ok) throw Error(response.statusText);
      models[name] = decodeModel(await response.arrayBuffer(), name);
    } catch (error) {
      console.warn('Using procedural fallback for ' + name, error);
    }
  });
  const bb = typeof createImageBitmap === 'function' ? bbModelNames.map(async (name) => {
    try {
      bbModels[name] = await loadBlockbenchModel(name, bbModelOpts[name]);
    } catch (error) {
      console.warn('Using procedural fallback for ' + name, error);
    }
  }) : [];
  await Promise.all([...legacy, ...bb]);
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
