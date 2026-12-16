import * as THREE from '../lib/three.module.min.js';
import { buildModel } from './zombies.js';
import { hash2 } from './util.js';

const hullMat = new THREE.MeshLambertMaterial({ color: 0x5a3828, side: THREE.DoubleSide, flatShading: true });
const woodMat = new THREE.MeshLambertMaterial({ color: 0x38291e });
const sailMat = new THREE.MeshLambertMaterial({ color: 0x978067, side: THREE.DoubleSide });
const sandMat = new THREE.MeshLambertMaterial({ color: 0x8e7554, flatShading: true });
const cube = new THREE.BoxGeometry();
const mastGeometry = new THREE.CylinderGeometry(0.19, 0.28, 1, 7);
const moundGeometry = new THREE.IcosahedronGeometry(1, 0);
const hoodGeometry = new THREE.SphereGeometry(0.19, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.52);
const scarfGeometry = new THREE.CylinderGeometry(0.14, 0.19, 0.14, 8);
const wrapMat = new THREE.MeshLambertMaterial({ color: 0x716049 });
const elderMat = new THREE.MeshLambertMaterial({ color: 0x9a9387 });

const DIALOGUE = [
  ['Nahla', false, 'My throat tastes of sand. The last storm buried the well before we could draw water.',
    'They call the worms holy. I heard one take my brother. Nothing holy answered when I called his name.'],
  ['Idris', true, 'I watched the priests seal the small pyramids. They said the mummies were sleeping, and that we should let them sleep.',
    'The Great Pyramid was built around an older tomb. If you hear stone scraping underground, stay still and listen for the second sound.'],
  ['Safa', false, 'When the horizon goes copper, get inside. I held the door shut with both hands and still felt the sand coming through.',
    'The holy worms feel every footfall. When the ground starts to shiver, stop running.'],
  ['Bahir', true, 'We used to bring water to the pyramids. Now we bring names for the dead.',
    'I saw cloth moving in a sealed chamber once. I left my lantern and ran. I can still hear it dragging across the floor.'],
];

function piece(root, geometry, material, x, y, z, dx, dy, dz) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z); mesh.scale.set(dx, dy, dz); root.add(mesh);
  return mesh;
}

function buildShip(wreck) {
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body); body.rotation.z = wreck ? -0.29 : 0;
  const verts = [], indices = [];
  const ribs = wreck ? 6 : 11;
  for (let i = 0; i < ribs; i++) {
    const t = i / 10, z = -15 + t * 30;
    const width = 0.35 + Math.sin(Math.PI * t) ** 0.66 * 3.8;
    for (let k = 0; k <= 8; k++) {
      const a = Math.PI * k / 8;
      verts.push(Math.cos(a) * width, -Math.sin(a) * 3.05 + (i < 2 ? 0.56 : 0), z);
      if (i && k) {
        const n = i * 9 + k;
        indices.push(n - 10, n - 9, n, n - 10, n, n - 1);
      }
    }
    if (i > 0 && i < ribs - 1) {
      piece(body, cube, woodMat, 0, -0.08, z, width * 1.92, 0.23, 3.15);
      for (const side of [-1, 1]) piece(body, cube, woodMat, side * width, 0.65, z, 0.14, 1.3, 0.13);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  const hull = piece(body, geometry, hullMat, 0, 0, 0, 1, 1, 1);
  hull.userData.disposeGeometry = true;
  piece(body, cube, woodMat, 0, 1, -10.5, 3.3, 2, 3.7);
  for (const z of wreck ? [-8] : [-8, 2, 10]) {
    const height = z === 2 ? 11.4 : 8.8, mast = new THREE.Group();
    mast.position.z = z;
    if (wreck) mast.rotation.z = 0.73;
    body.add(mast);
    piece(mast, mastGeometry, woodMat, 0, height / 2, 0, 1, height, 1);
    piece(mast, cube, woodMat, 0, height * 0.83, 0, 7.8, 0.19, 0.19);
    const sailGeo = new THREE.PlaneGeometry(7.6, 5.2, 8, 7);
    const p = sailGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      p.setZ(i, Math.sin((x + 3.8) * Math.PI / 7.6) * (0.8 + 0.23 * Math.cos(y)));
    }
    const triangles = sailGeo.index.array;
    const kept = [];
    for (let i = 0; i < triangles.length; i += 3) {
      const vertex = triangles[i];
      if (vertex > (wreck ? 35 : 52) && hash2(vertex, z) > (wreck ? 0.43 : 0.79)) continue;
      kept.push(triangles[i], triangles[i + 1], triangles[i + 2]);
    }
    sailGeo.setIndex(kept); sailGeo.computeVertexNormals();
    const sail = piece(mast, sailGeo, sailMat, 0, height * 0.83 - 2.4, 0.12, 1, 1, 1);
    sail.userData.disposeGeometry = true;
  }
  if (wreck) for (let i = 0; i < 5; i++) {
    piece(root, moundGeometry, sandMat, (hash2(i, 1) - 0.5) * 9, 0.2, i * 2.5 - 3, 3.1, 0.8, 3.7);
    const spar = piece(root, cube, woodMat, (hash2(i, 5) - 0.5) * 10, 0.28, i * 2.1, 0.24, 0.42, 4.6);
    spar.rotation.y = hash2(i, 23) * 6.28; spar.rotation.x = 0.18;
  }
  return root;
}

export class DesertLife {
  constructor(scene, world, plan, markers) {
    Object.assign(this, { scene, world });
    this.villages = plan.settlements.filter((v) => v.inhabited).map((v) => ({
      ...v, people: DIALOGUE.map(([name, elder, ...lines], i) => {
        const angle = i * Math.PI / 2 + hash2(v.x, v.z, 16);
        return { name, elder, lines, x: v.x + Math.cos(angle) * 5.5, z: v.z + Math.sin(angle) * 5.5, yaw: angle };
      }),
    }));
    this.ships = [];
    const sites = [...plan.nodes, ...markers];
    for (const wreck of [false, true]) {
      for (let i = 0, count = 0; i < 2400 && count < 5; i++) {
        const x = 510 + hash2(i, 35, +wreck) * 1360, z = (hash2(i, 67, +wreck) * 2 - 1) * 1460;
        const heading = hash2(i, 81, +wreck) * Math.PI * 2;
        const length = wreck ? 0 : 110 + hash2(i, 97) * 90;
        if (this.ships.some((ship) => Math.hypot(ship.x - x, ship.z - z) < 158)) continue;
        const valid = [-1, -0.5, 0, 0.5, 1].every((t) => {
          const px = x + Math.sin(heading) * length * t, pz = z + Math.cos(heading) * length * t;
          return Math.abs(px) < 1880 && Math.abs(pz) < 1880 && world.desertWeight(px, pz) > 0.99 &&
            sites.every((p) => Math.hypot(px - p.x, pz - p.z) > (p === plan.great ? 285 : 90));
        });
        if (!valid) continue;
        const ship = { x, z, heading, length, wreck, phase: hash2(i, 103) * 6.28 };
        this.ships.push(ship); count++;
        if (wreck) {
          world.desert.mapMarks.push({ x, z, w: 3, d: 3, color: '#a38469', label: 'BURIED SHIP', dot: true });
          const sx = x - Math.sin(heading) * 9, sz = z - Math.cos(heading) * 9, y = world.hgt(sx, sz);
          world.addStaticBox(sx - 1.35, sx + 1.35, sz - 1.35, sz + 1.35, y - 1, y + 2.7, 'wood');
        }
      }
    }
  }
  villageAt(pos, radius = 32) {
    return this.villages.find((v) => Math.hypot(v.x - pos.x, v.z - pos.z) < radius);
  }
  nearby(pos) {
    const village = this.villageAt(pos, 12);
    return village?.people.find((p) => p.model && Math.hypot(p.x - pos.x, p.z - pos.z) < 2.6 &&
      Math.abs(this.world.hgt(p.x, p.z) - pos.y) < 1.8);
  }
  update(pos, time, storm) {
    for (const village of this.villages) {
      const distance = Math.hypot(village.x - pos.x, village.z - pos.z);
      for (const p of village.people) {
        if (distance > 113) {
          if (p.model) { this.scene.remove(p.model.root); p.model = null; }
          continue;
        }
        if (!p.model) {
          p.model = buildModel('civil', false, true);
          piece(p.model.headP, hoodGeometry, p.elder ? elderMat : wrapMat, 0, 0.21, -0.025, 1, 1, 1);
          piece(p.model.headP, scarfGeometry, wrapMat, 0, 0.015, 0.015, 1, 1, 1);
          this.scene.add(p.model.root);
        }
        const m = p.model, near = Math.hypot(p.x - pos.x, p.z - pos.z) < 8;
        m.root.position.set(p.x, this.world.hgt(p.x, p.z), p.z);
        m.root.rotation.y = near ? Math.atan2(pos.x - p.x, pos.z - p.z) : p.yaw;
        const cough = Math.max(0, Math.sin(time * 0.6 + p.yaw)) ** 14;
        m.torso.rotation.x = (p.elder ? 0.31 : 0.18) + cough * 0.21;
        m.headP.rotation.x = 0.14 + cough * 0.31;
        m.armR.sh.rotation.x = -0.76 - Math.max(storm * 0.85, cough);
      }
    }
    for (const s of this.ships) {
      const phase = time * 0.037 + s.phase;
      const slide = s.length * Math.sin(phase);
      const cross = s.wreck ? 0 : 18 * Math.cos(phase);
      const x = s.x + Math.sin(s.heading) * slide + Math.cos(s.heading) * cross;
      const z = s.z + Math.cos(s.heading) * slide - Math.sin(s.heading) * cross;
      const d = Math.hypot(x - pos.x, z - pos.z);
      if (d > 385) {
        if (s.model) {
          this.scene.remove(s.model);
          s.model.traverse((o) => { if (o.userData.disposeGeometry) o.geometry.dispose(); });
          s.model = null;
        }
        continue;
      }
      if (!s.model) { s.model = buildShip(s.wreck); this.scene.add(s.model); }
      s.model.position.set(x, this.world.hgt(x, z) + (s.wreck ? 0.35 : 3.25 + Math.sin(time * 1.2 + s.phase) * 0.28), z);
      s.model.rotation.y = s.heading + (s.wreck ? 0 : Math.atan2(-18 * Math.sin(phase), s.length * Math.cos(phase)));
      s.model.rotation.z = s.wreck ? 0.08 : Math.sin(time * 0.47 + s.phase) * 0.065;
    }
  }
}
