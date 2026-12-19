import * as THREE from '../lib/three.module.min.js';
import { smoothstep } from './util.js';

export const cities = [
  { x: -600, z: -600, name: 'Cinder Junction' },
  { x: -1400, z: -1400, name: 'Blackglass' },
  { x: 300, z: -1500, name: 'Saltworks' },
];

// A 600 m grid with a graded shoulder where asphalt meets the ash plains.
export function cityWeight(x, z) {
  for (const c of cities) {
    const r = Math.max(Math.abs(c.x - x), Math.abs(c.z - z));
    if (r < 350) return 1 - smoothstep(300, 350, r);
  }
  return 0;
}

// Buildings and wrecks have the same footprints in the server's collision
// grid and the client's streamed meshes. Register them once, not per reload.
export function planCities(seeded, addBox, villageDist, chunkIdx) {
  const blocks = new Map();
  for (const city of cities) for (let i = -3; i < 3; i++) for (let j = -3; j < 3; j++) {
    const x = city.x + i * 100, z = city.z + j * 100;
    const random = seeded(x, z, 833);
    const block = { x, z, towers: [], cars: [], loot: [] };
    blocks.set(chunkIdx(x + 50, z + 50), block);
    for (const dx of [25, 75]) for (const dz of [25, 75]) {
      const bx = x + dx, bz = z + dz;
      if (villageDist(bx, bz) < 62 || random() < .16) continue;
      const w = 19 + random() * 12, d = 17 + random() * 14;
      const floors = 2 + Math.floor(random() * (Math.hypot(i, j) < 2 ? 14 : 7));
      block.towers.push({ x: bx, z: bz, w, d, floors });
      addBox(bx - w / 2, bx + w / 2, bz - d / 2, bz + d / 2, 4, 6 + floors * 3.6, 'rock');
    }
    for (const [dx, dz, across] of [[17, 47, true], [53, 76, false], [82, 4, true], [4, 25, false]]) {
      const ax = x + dx, az = z + dz;
      if (villageDist(ax, az) < 43 || random() < .2) continue;
      const w = across ? 2.35 : 1, d = across ? 1 : 2.35;
      block.cars.push({ x: ax, z: az, across });
      addBox(ax - w, ax + w, az - d, az + d, 5, 7.35, 'rock');
      if (!block.loot.length) block.loot.push({ x: ax + (across ? 0 : 2), z: az + (across ? 2 : 0),
        y: 6, type: ['ammo','med','water','battery'][Math.floor(random() * 4)] });
    }
  }
  return blocks;
}

const cube = new THREE.BoxGeometry();
const wheel = new THREE.CylinderGeometry(.37, .37, .24, 10).rotateZ(Math.PI / 2);
const concrete = [0x6c635c, 0x746b62, 0x535359, 0x654d40];
const paint = [0x933c27, 0x706e5e, 0x34525c, 0x976332];
const metal = 0x302b2c, glass = 0x15202a;

// Two instanced batches per block, including facade damage and street debris.
export function buildBlock(block, random, group, material) {
  const boxes = [], wheels = [];
  const dummy = new THREE.Object3D();
  function part(x, y, z, w, h, d, color, yaw = 0, tilt = 0, batch = boxes) {
    dummy.position.set(x, 6 + y, z);
    dummy.scale.set(w, h, d);
    dummy.rotation.set(tilt, yaw, 0, 'YXZ');
    dummy.updateMatrix();
    batch.push([dummy.matrix.clone(), color]);
  }
  const { x, z } = block;
  for (const offset of [0, 50]) {
    part(x + 50, .018, z + offset, 100, .03, 13, 0x343236);
    part(x + offset, .025, z + 50, 13, .035, 100, 0x343236);
    for (let i = 10; i < 100; i += 10) {
      if (i === 50) continue;
      part(x + i, .06, z + offset, 4.6, .02, .18, 0xa38851);
      part(x + offset, .06, z + i, .18, .02, 4.6, 0xa38851);
    }
    // Tar splits and loose asphalt run across the faded lane markings.
    for (let i = 0; i < 6; i++) {
      const sx = x + 6 + random() * 88, sz = z + offset + random() * 9 - 4.5;
      const angle = random() * 2.8;
      part(sx, .083, sz, 3 + random() * 2, .019, .13, 0x191a1c, angle);
      part(sx, .085, sz, .12, .024, 1.6, 0x191a1c, angle + .55);
    }
  }
  for (const { x, z, w, d, floors } of block.towers) {
    const h = floors * 3.6, col = concrete[Math.floor(random() * concrete.length)];
    part(x, h / 2, z, w, h, d, col);
    for (const sign of [-1, 1]) {
      for (let f = 0; f < floors; f++) {
        const y = 1.9 + f * 3.6;
        part(x, y, z + sign * d / 2, w - 1, 2.1, .18, glass);
        part(x + sign * w / 2, y, z, .18, 2.1, d - 1, glass);
        if (random() < .5) part(x + (random() - .5) * (w - 5), y, z + sign * d / 2, 2, 1.8, .21, 0xbd7543);
        if (random() < .45) part(x + sign * w / 2, y, z, .25, 2.4, d * .5, metal);
      }
      for (let a = -2; a <= 2; a++) {
        part(x + w * a / 5, h / 2, z + sign * d / 2, .68, h, .42, col);
        part(x + sign * w / 2, h / 2, z + d * a / 5, .42, h, .68, col);
      }
      part(x, 1.45, z + sign * d / 2, 4.3, 2.9, .52, metal);
      part(x, 3.2, z + sign * (d / 2 + 1), 6, .28, 2.7, 0x994529, 0, sign * .16);
      // Rusted fire escapes hanging off one side of the tower.
      for (let floor = 1; floor < Math.min(floors, 6); floor++) {
        const ex = x + sign * (w / 2 + 1.1), y = floor * 3.6;
        part(ex, y, z, 2.2, .19, 5.8, 0x482e24);
        part(ex + sign, y + .92, z, .1, .1, 5.8, 0x79412a);
        for (const dz of [-2.7, 0, 2.7])
          part(ex + sign, y + .5, z + dz, .1, 1, .1, metal);
        if (floor > 1) part(ex, y - 1.8, z, 1.2, .16, 5.7, metal, 0, floor % 2 ? .69 : -.69);
      }
    }
    for (let k = 0; k < 8; k++) {
      const bx = x + (random() - .5) * (w - 2), bz = z + (random() - .5) * (d - 2);
      const stump = .4 + random() * 5;
      part(bx, h + stump / 2, bz, 1.6, stump, 1.6, col);
      part(bx, h + stump, bz, .12, 3, .12, metal, 0, random() * .5);
    }
    part(x - w / 5, h + 1.1, z, w * .48, .55, d * .94, col, 0, .16);
    // Torn upper storeys: broken floor plates, exposed columns and rebar.
    const corner = random() < .5 ? -1 : 1;
    const levels = 1 + Math.floor(random() * 4);
    for (let level = 0; level < levels; level++) {
      const width = w * (.8 - level * .15);
      const bx = x + corner * (w - width) / 2;
      const y = h + level * 3.6;
      part(bx, y + 3.4, z, width, .42, d, col, 0, level === levels - 1 ? .055 : 0);
      part(bx, y + 1.7, z, width * .65, 3.4, d * .58, metal);
      for (const side of [-1, 1]) for (const end of [-1, 1])
        part(bx + side * (width / 2 - .5), y + 1.75, z + end * (d / 2 - .5), .75, 3.65, .75, col);
    }
    for (let k = 0; k < 26; k++) {
      const r = random() * .75 + .12;
      part(x + (random() - .5) * w, r * .25, z + (k % 2 ? 1 : -1) * (d / 2 + random() * 3),
        r * 1.6, r, r, col, random() * 6, random());
    }
  }
  for (const car of block.cars) {
    const yaw = car.across ? Math.PI / 2 : 0;
    const body = paint[Math.floor(random() * paint.length)];
    const piece = (x, y, z, w, h, d, color, tilt, batch) => part(
      car.x + (car.across ? z : x), y, car.z + (car.across ? -x : z), w, h, d, color, yaw, tilt, batch);
    piece(0, .58, 0, 2, .68, 4.6, body);
    piece(0, 1.14, -.18, 1.78, .57, 2.4, glass);
    piece(0, 1.45, -.18, 1.88, .13, 2.5, body, .07);
    piece(0, 1.29, 1.6, 1.95, .09, 1.42, body, -.56);
    piece(0, .94, 1.63, 1.64, .12, 1.12, metal);
    piece(0, 1.06, 1.54, .85, .22, .58, 0x53433b);
    piece(0, .47, 2.3, 2.05, .23, .18, metal);
    for (const s of [-1, 1]) {
      piece(s * .75, .78, 2.32, .36, .18, .08, 0xd1b47c);
      piece(s * .9, 1.14, -.21, .085, .59, .11, metal);
      piece(s * 1.01, .79, -.54, .04, .06, .31, metal);
      piece(s * 1.01, .57, -.18, .025, .65, .024, metal);
      for (let i = 0; i < 9; i++)
        piece(s * 1.02, .34 + random() * .42, random() * 4 - 2,
          .022, .05 + random() * .15, .12 + random() * .53, 0x663422, random() * .4);
      piece(s * .84, .72, -2.32, .32, .19, .08, 0x7d2019);
      for (const dz of [-1.43, 1.43]) {
        piece(s, .36, dz, 1, 1, 1, 0x151414, 0, wheels);
        piece(s * 1.13, .36, dz, .54, .16, .54, 0x55453e, 0, wheels);
      }
    }
    for (let i = 0; i < 10; i++)
      piece(random() * 4 - 2, .1, 2.5 + random() * 2, .22, .09, .41, i % 2 ? metal : body, random());
  }
  for (const [geo, parts] of [[cube, boxes], [wheel, wheels]]) {
    if (!parts.length) continue;
    const mesh = new THREE.InstancedMesh(geo, material, parts.length);
    parts.forEach(([matrix, color], i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, new THREE.Color(color));
    });
    mesh.receiveShadow = true;
    group.add(mesh);
  }
}
