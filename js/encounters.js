import * as THREE from '../lib/three.module.min.js';
import { DESERT_PLAN } from './world.js';

function place(mesh, v) {
  mesh.position.fromArray(v);
  mesh.quaternion.fromArray(v, 3);
  mesh.scale.fromArray(v, 7);
  mesh.visible = v[10];
}
export function encounters({ scene, world, dogs, npcs, hanging, worms, mummy }) {
  const packs = new Map(),
    bolts = new Map(),
    swing = new Map();
  const magic = new THREE.MeshBasicMaterial({ color: 0xb676ff });
  function apply({ kind, id, ...v }) {
    if (kind === 'dog') {
      if (!packs.has(id)) {
        dogs.spawnPack(v.x, v.z, 1);
        packs.set(id, dogs.list.at(-1));
      }
      const d = packs.get(id);
      Object.assign(d, v);
      d.P.root.position.set(v.x, v.y, v.z);
      d.P.root.rotation.set(0, v.yaw, v.dead ? 1.45 : 0);
    } else if (kind === 'cultist') {
      const cp = DESERT_PLAN.camps.find((c) => c.id === v.camp);
      if (!cp) return;
      npcs.loadCamp(cp);
      const c = npcs.camps.get(cp.id).cultists.find((c) => c.id === id);
      if (!c) return;
      Object.assign(c, v);
      c.P.root.visible = true;
      c.P.root.position.set(v.x, world.hgt(v.x, v.z), v.z);
      c.P.root.rotation.set(v.dead ? -1.45 : 0, v.yaw, 0, 'YXZ');
      c.P.dagger.visible = ['cast', 'run', 'stab'].includes(v.animation);
    } else if (kind === 'hanger') swing.set(id, v);
    else if (kind === 'projectile') {
      if (!bolts.has(id)) {
        const m =
          v.style === 'orb' ? new THREE.Mesh(mummy.orbGeo, mummy.orbMat) :
          v.style === 'ring'
            ? new THREE.Mesh(mummy.ringGeo, mummy.ringMat)
            : v.style === 'strip'
              ? new THREE.Mesh(mummy.stripGeo, mummy.stripMat)
              : new THREE.Mesh(hanging.acidGeo, v.style === 'acid' ? hanging.acidMat : magic);
        scene.add(m);
        bolts.set(id, m);
      }
      place(bolts.get(id), v.transform);
    } else if (kind === 'worm') {
      const zone = worms.zones.find((z) => z.id === id);
      if (!zone) return;
      zone.state = v.state;
      zone.meter = v.meter;
      zone.dead = v.dead;
      zone.inhabitants.forEach((i, k) => (i.hp = v.hp[k]));
      place(worms.mound, v.mound);
      place(worms.vortex, v.vortex);
      worms.group.visible = !!v.body.length;
      v.body.forEach((row, i) => place(i ? worms.segs[i - 1] : worms.head, row));
    }
  }
  function remove(kind, id) {
    if (kind === 'dog' && packs.has(id)) {
      const d = packs.get(id);
      scene.remove(d.P.root);
      dogs.list = dogs.list.filter((q) => q !== d);
      packs.delete(id);
    }
    if (kind === 'cultist')
      for (const rec of npcs.camps.values()) {
        const c = rec.cultists.find((c) => c.id === id);
        if (c) c.P.root.visible = false;
      }
    if (kind === 'hanger') swing.delete(id);
    if (kind === 'projectile' && bolts.has(id)) {
      scene.remove(bolts.get(id));
      bolts.delete(id);
    }
    if (kind === 'worm') worms.group.visible = worms.mound.visible = worms.vortex.visible = false;
  }
  function animate(dt, time) {
    for (const d of packs.values()) if (!d.dead) dogs.animate(d, dt, time);
    for (const rec of npcs.camps.values())
      for (const c of rec.cultists) if (c.P.root.visible && !c.dead) npcs.pose(c, c.animation, dt, time);
    for (const [id, v] of swing) {
      const e = hanging.ents.get(id);
      if (!e) continue;
      e.swing.rotation.z = v.swing;
      e.P.headP.rotation.set(v.tilt, v.head, 0);
      if (v.dead) {
        e.rope.visible = false;
        e.P.root.position.y = -4.85;
        e.P.root.rotation.x = -1.49;
      }
    }
  }
  function clear() {
    for (const m of bolts.values()) scene.remove(m);
    bolts.clear();
    packs.clear();
    swing.clear();
  }
  return { apply, remove, animate, clear };
}
