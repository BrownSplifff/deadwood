import { SPECIES } from './animals.js';
import { encounters } from './encounters.js';
import { climate } from './regions.js';

export function replicas(context) {
  const {
    scene,
    G,
    world,
    player,
    weapon,
    inventory,
    zombies,
    animals,
    mummy,
    supplies,
    addSupply,
    weather,
    campaign,
    SEED,
    railway,
  } = context;
  const regional = encounters(context);
  let previousEye;
  const enemies = new Map(),
    items = new Map();
  let boss,
    self,
    team = [];
  const known = new Set(),
    history = new Map();
  let correctionX = 0, correctionZ = 0;
  function predict(seq) {
    history.set(seq, player.pos.clone());
    if (history.size > 60) history.delete(history.keys().next().value);
  }
  function discard(key) {
    const i = key.indexOf(':'),
      kind = key.slice(0, i),
      id = key.slice(i + 1);
    regional.remove(kind, id);
    if (kind === 'enemy' && enemies.has(id)) {
      zombies.remove(enemies.get(id));
      enemies.delete(id);
    }
    if (kind === 'loot' && items.has(id)) {
      const item = items.get(id);
      scene.remove(item.mesh);
      const index = supplies.indexOf(item);
      if (index >= 0) supplies.splice(index, 1);
      items.delete(id);
    }
    if (kind === 'animal' && animals.records.has(id)) {
      const a = animals.records.get(id);
      animals.detach(a);
      animals.records.delete(id);
      if (animals.mount === a) animals.mount = null;
    }
    if (kind === 'boss') boss = null;
  }
  function frame(data, local, peer, remove) {
    G.waiting = false;
    G.skyDeaths = new Map(data.skyDeaths);
    G.sky = weather.shared = climate(data.seconds, SEED);
    Object.assign(G, {
      survive: data.seconds,
      wave: data.wave || 1,
      waveState: data.wave ? 'active' : 'prep',
      prepT: (data.nextWave ?? 10) - data.seconds,
      infection: data.infection,
      kills: data.kills,
      battery: data.battery,
      grabbed: data.grabbed,
      down: data.down,
      revive: data.revive,
    });
    player.poison = data.poison ?? 0;
    player.stamina = data.stamina;
    player.exhausted = data.exhausted;
    team = data.team;
    if (data.full) {
      const current = new Set(data.entities.map((e) => e.kind + ':' + e.id));
      for (const key of known) if (!current.has(key)) data.removed.push(key);
    }
    for (const key of data.removed) {
      known.delete(key);
      if (key.startsWith('player:')) remove(key.slice(7));
      else discard(key);
    }
    for (const entity of data.entities) {
      const { kind, id, ...value } = entity;
      known.add(kind + ':' + id);
      if (kind === 'player') {
        if (id === local) {
          if (!self && value.gun !== weapon.cur) {
            weapon.cur = weapon.next = value.gun;
            weapon.guns.forEach((g, i) => (g.group.visible = i === value.gun));
          }
          self = value;
          if (value.health < player.health) {
            G.dmgFlash = 0.65;
            G.lastDamage = data.seconds;
          }
          player.health = value.health;
        } else peer(entity);
      } else if (kind === 'bag') {
        // The first snapshot may already include the reward in a completed world.
        if (previousEye === false && value.eye) context.onPharaohDefeated();
        previousEye = !!value.eye;
        inventory.eye = mummy.defeated = !!value.eye;
        inventory.slots = value.slots;
        inventory.changed();
        value.ammo.forEach((a, i) => Object.assign(weapon.guns[i], a));
        campaign.stones.active = new Set(value.stones);
        for (const key of value.rail) railway.taken.add(key);
      } else if (kind === 'enemy') {
        if (!enemies.has(id))
          enemies.set(
            id,
            zombies.spawn(
              value.type,
              value.x,
              value.z,
              value.tag,
              world.desertWeight(value.x, value.z) > 0.5,
            ),
          );
        const e = enemies.get(id);
        const { x, y, z, yaw, ...state } = value;
        e.parts.root.scale.fromArray(value.scale);
        for (const k of value.broken) {
          const limb = e.parts[k];
          if (limb) {
            (limb.el ?? limb.kn).visible = false;
            limb.stump.visible = true;
          }
        }
        Object.assign(e, state, { target: { x, y, z, yaw } });
      } else if (kind === 'loot') {
        if (!items.has(id)) {
          addSupply(value.type, value.x, value.z, value.y, { id, persist: true });
          items.set(id, supplies.at(-1));
        }
        items.get(id).count = value.n;
      } else if (kind === 'animal') {
        if (!animals.records.has(id)) {
          animals.spawn({ ...value, id });
          animals.attach(animals.records.get(id));
        }
        const a = animals.records.get(id);
        const { x, y, z, yaw, ...attributes } = value;
        if (!a.target || Math.hypot(a.x - x, a.z - z) > 6) Object.assign(a, { x, y, z, yaw });
        Object.assign(a, attributes, { target: { x, y, z, yaw } });
        if (a.owner === local) animals.activeId = id;
        if (a.rider === local) animals.mount = a;
        else if (animals.mount === a) animals.mount = null;
      } else if (kind === 'boss') boss = value;
      else regional.apply(entity);
    }
    if (self) {
      // A galloping mount can travel more than two metres in a single packet interval.
      const snapDistance = animals.mount ? Math.max(2, player.hspeed * .18) : 2;
      // Keep the displacement predicted since the acknowledged input was sent.
      const then = history.get(data.seq);
      for (const key of history.keys()) if (key <= data.seq) history.delete(key);
      // A repeated acknowledgement has no new prediction to reconcile.
      if (!then && !data.full && !data.teleported && !G.down && G.mode === 'playing' &&
          Math.hypot(self.x - player.pos.x, self.z - player.pos.z) <= snapDistance) return;
      const lag = then ? 0.05 : Math.min(0.12, (G.ping || 0) / 2000 + 0.04);
      const dx = self.x + self.vx * lag - (then ?? player.pos).x,
        dz = self.z + self.vz * lag - (then ?? player.pos).z;
      const error = Math.hypot(dx, dz);
      if (data.teleported || error > snapDistance || G.down || G.mode !== 'playing') {
        history.clear();
        correctionX = correctionZ = 0;
        player.pos.set(self.x, self.y, self.z);
        player.vx = self.vx;
        player.vy = self.vy;
        player.vz = self.vz;
      } else {
        correctionX = dx;
        correctionZ = dz;
        if (Math.abs(self.y - player.pos.y) > 1.5) player.pos.y = self.y;
      }
    }
  }
  function animate(dt, peers) {
    if (Math.abs(correctionX) + Math.abs(correctionZ) > 0.001) {
      const blend = 1 - Math.exp(-6 * dt);
      const oldX = player.pos.x, oldZ = player.pos.z;
      const dx = correctionX * blend, dz = correctionZ * blend;
      correctionX -= dx;
      correctionZ -= dz;
      player.pos.x += dx;
      player.pos.z += dz;
      for (const predicted of history.values()) {
        predicted.x += dx;
        predicted.z += dz;
      }
      world.resolve(player.pos, animals.mount ? SPECIES[animals.mount.species].radius : 0.4, player.pos.y);
      // The camera was posed earlier this frame. Keep it aligned with the saddle.
      if (animals.mount && player.camera) {
        player.camera.position.x += player.pos.x - oldX;
        player.camera.position.z += player.pos.z - oldZ;
      }
    }
    regional.animate(dt, G.T);
    const k = 1 - Math.exp(-16 * dt);
    for (const e of enemies.values()) {
      for (const axis of ['x', 'y', 'z']) e[axis] += (e.target[axis] - e[axis]) * k;
      const angle = e.target.yaw - e.yaw;
      e.yaw += Math.atan2(Math.sin(angle), Math.cos(angle)) * k;
      e.dist = Math.hypot(e.x - player.pos.x, e.z - player.pos.z);
      e.parts.root.visible = e.state !== 'buried' && e.dist < world.viewDist + 10;
      if (e.parts.root.visible) zombies.renderRemote(e, dt, G.T);
    }
    for (const a of animals.records.values()) {
      const rider = a === animals.mount ? player.pos : peers?.get(a.rider)?.group.position;
      if (rider || a.target) {
        const point = rider || a.target;
        for (const axis of ['x', 'y', 'z']) a[axis] += (point[axis] - a[axis]) * (rider ? 1 : k);
        if (a === animals.mount) a.speed = player.hspeed;
        const yaw = a === animals.mount && a.speed > .5 ? Math.atan2(player.vx, player.vz) : a.target?.yaw ?? a.yaw;
        a.yaw += Math.atan2(Math.sin(yaw - a.yaw), Math.cos(yaw - a.yaw)) * k;
      }
      const d = Math.hypot(a.x - player.pos.x, a.z - player.pos.z);
      a.model.root.visible = d < world.viewDist + 12 && a.deadT < 14;
      animals.pose(a, dt, G.T, player.pos, d);
      if (a.dead) a.model.root.rotation.z = 1.45;
    }
    if (boss?.actors && mummy.m) mummy.replay(boss, dt, G.T);
  }
  function clear() {
    previousEye = undefined;
    correctionX = correctionZ = 0;
    regional.clear();
    history.clear();
    known.clear();
    enemies.clear();
    items.clear();
    self = boss = null;
    team = [];
    weather.shared = G.sky = null;
    G.grabbed = null;
    G.down = G.revive = 0;
  }
  return {
    clear,
    frame,
    animate,
    predict,
    get team() {
      return team;
    },
  };
}
