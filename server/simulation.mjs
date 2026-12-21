import { savePlayer, restorePlayer } from './checkpoints.mjs';
import { Encounters } from './regions.mjs';
import * as THREE from '../lib/three.module.min.js';
import { createWorld, CAMP, CABIN, DESERT_PLAN, VILLAGES } from '../js/world.js';
import { Player, INFECTION_STAMINA } from '../js/player.js';
import { hitFlight } from '../js/sky-wildlife.js';
import { Waystones, safeBeside } from '../js/waystones.js';
import { Railway } from '../js/railway.js';
import { DesertLife } from '../js/desert-life.js';
import { castUltimate, updateSingularities } from '../js/ultimate.js';
import { Zombies } from '../js/zombies.js';
import { Animals, SPECIES, stats, FEED_TRUST } from '../js/animals.js';
import { NPCs } from '../js/npcs.js';
import { Mummy } from '../js/mummy.js';
import { Inventory } from '../js/inventory.js';
import { GUNS, RANGE } from '../js/weapon.js';
import { swordHit } from '../js/sword.js';
import { raySphereT } from '../js/util.js';
import { chunk, nearby, climate } from '../js/regions.js';

const silent = new Proxy({}, { get: () => () => {} });
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const closest = (items, point) =>
  items.reduce(
    (best, p) => (!best || distance(p.body.pos, point) < distance(best.body.pos, point) ? p : best),
    null,
  );
const pick = (obj, keys) => Object.fromEntries(keys.split(' ').map((k) => [k, obj[k]]));
const keys = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ControlLeft', 'Space', 'KeyE'];
const radius = Math.min(3, Math.max(1, Number(process.env.INTEREST_RADIUS) || 1));
const limit = Math.min(150, Math.max(5, Number(process.env.ENEMY_LIMIT) || 12));

const HISTORY_LIMIT = 16;

export function computeRewindMs(serverRttMs) {
  if (!Number.isFinite(serverRttMs) || serverRttMs <= 0) return 0;
  return Math.min(150, serverRttMs * 0.5);
}

export function recordZombieHistory(historyMap, list, time) {
  const alive = new Set();
  for (const e of list) {
    if (e.dead) continue;
    alive.add(e);
    let buf = historyMap.get(e);
    if (!buf) {
      buf = [];
      historyMap.set(e, buf);
    }
    const last = buf[buf.length - 1];
    if (last && last.t === time) {
      last.x = e.x;
      last.y = e.y;
      last.z = e.z;
    } else {
      buf.push({ t: time, x: e.x, y: e.y, z: e.z });
      if (buf.length > HISTORY_LIMIT) buf.shift();
    }
  }
  for (const e of historyMap.keys()) {
    if (!alive.has(e)) historyMap.delete(e);
  }
}

export function getRewoundPos(buf, targetTime) {
  if (!buf || !buf.length) return null;
  if (targetTime <= buf[0].t || buf.length === 1) return buf[0];
  const last = buf[buf.length - 1];
  if (targetTime >= last.t) return last;
  for (let i = buf.length - 1; i > 0; i--) {
    const a = buf[i - 1], b = buf[i];
    if (targetTime >= a.t && targetTime <= b.t) {
      const span = b.t - a.t;
      const t = span > 1e-6 ? (targetTime - a.t) / span : 0;
      return {
        t: targetTime,
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
      };
    }
  }
  return last;
}

export class Simulation {
  constructor(options, send) {
    this.options = options;
    this.saved = new Map();
    this.send = send;
    this.time = 0;
    this.skyDeaths = new Map();
    this.ambientAt = 20;
    this.nextWave = 30;
    this.wave = 0;
    this.serial = 0;
    this.nextFrame = 0;
    this.players = new Map();
    this.loot = new Map();
    this.loaded = new Set();
    this.visited = new Set();
    this.factor = options.level === 'Hard' ? 1.4 : options.level === 'Easy' ? 0.65 : 1;
    const scene = new THREE.Scene(),
      w = (this.world = createWorld(scene));
    const z = (this.zombies = new Zombies(scene, w, silent, silent));
    this.npcs = new NPCs(scene, w, silent, silent);
    this.animals = new Animals(scene, w, silent, this.npcs, DESERT_PLAN, CAMP);
    this.stones = new Waystones(scene, w, silent, CAMP, DESERT_PLAN);
    this.rail = new Railway(
      w,
      scene,
      z,
      silent,
      new Set(),
      (coach, rewards) => {
        rewards?.forEach(([type, x, z, n], i) =>
          this.drop(type, { x: coach.x + x, z: coach.z + z }, n, coach.y, 'rail:' + coach.id + ':' + i),
        );
      },
      this.stones.nodes,
    );
    this.encounters = new Encounters(this, scene, silent);
    w.invalidateChunkData();
    this.villages = new DesertLife(scene, w, DESERT_PLAN, this.stones.nodes);
    this.mummy = new Mummy(scene, w, silent, silent, z);
    this.mummy.build(w.desert.great);
    this.mummy.onPhase = () => this.send('notice', 'The arena expands. Evade the vortex!');
    this.mummy.onDefeat = (x, z) => {
      this.send('notice', 'Everyone received the Eye of the Pharaoh. Q casts Singularity.');
      for (const p of this.players.values()) {
        p.inv.grantEye();
        p.body.poison = 0;
      }
      for (const [type, n] of [
        ['seal', 1],
        ['bandage', 5],
        ['relic', 2],
        ['coin', 12],
        ['ammo', 2],
        ['med', 1],
      ])
        this.drop(type, { x, z }, n);
    };
    this.zombies.onKill = (e) => {
      if (e.railId) this.rail.taken.add(e.railId);
      for (const type of e.brute ? ['ammo', 'ammo', 'med', 'battery'] : ['flesh']) this.drop(type, e, 1);
    };
    for (const s of w.campSpots) this.drop(s.type, s, 1, w.hgt(CAMP.x, CAMP.z));
    for (const s of w.cabinSpots) this.drop(s.type, s, 1, w.hgt(CABIN.x, CABIN.z) + s.y);
    for (const st of w.desert.list) {
      for (const [i, n] of (st.nests || []).entries()) {
        const [x, z] = st.kind === 'small' ? w.desert.worldPos(st, n.lx, n.lz) : [st.x + n.lx, st.z + n.lz];
        if (Number.isFinite(x) && Number.isFinite(z)) this.encounters.nests.set(st.id + ':' + i, { x, z });
      }
    }
    for (const st of w.desert.list)
      for (const [i, l] of (st.loot || []).entries()) {
        const [x, z] =
          st.kind === 'great'
            ? [st.x + l.lx, st.z + l.lz]
            : st.kind === 'small'
              ? w.desert.worldPos(st, l.lx, l.lz)
              : [l.wx, l.wz];
        this.drop(l.type, { x, z }, l.count || 1, st.F, 's:' + st.id + ':' + i);
      }
  }

  drop(type, { x, z }, n, y = this.world.hgt(x, z), id = 'drop-' + ++this.serial) {
    this.loot.set(id, { id, type, x, y, z, n });
  }

  load(pos) {
    for (let i = chunk(pos.x) - 1; i <= chunk(pos.x) + 1; i++)
      for (let j = chunk(pos.z) - 1; j <= chunk(pos.z) + 1; j++) {
        const ci = j * 40 + i;
        if (i < 0 || j < 0 || i >= 40 || j >= 40 || this.loaded.has(ci)) continue;
        this.loaded.add(ci);
        const cd = this.world.getChunkData(i, j);
        this.encounters.load(ci, cd);
        cd.loot.forEach((s, k) => this.drop(s.type, s, s.count || 1, s.y, ci + ':' + k));
        const cabin = cd.props.find((p) => p.type === 'house' && p.h.cabin)?.h;
        if (cabin) this.drop('grain', cabin, 4, cabin.y, ci + ':cabin-grain');
        const s = cd.loot[0];
        if (ci % 3 === 0 && s) this.drop('grain', { x: s.x + 1, z: s.z }, 4, s.y, ci + ':grain');
      }
  }

  receive({ id, type, data, slot, name, identity }) {
    let p = this.players.get(id);
    if (type === 'enter' && !p) {
      const body = new Player(null, this.world, silent);
      body.pos.x -= slot * 1.3;
      body.pos.z += slot;
      body.pos.y = this.world.hgt(body.pos.x, body.pos.z);
      const inv = new Inventory();
      for (const item of ['battery', 'ammo', 'canned', 'water']) inv.add(item);
      p = {
        id,
        name,
        body,
        inv,
        seq: 0,
        keys: {},
        inputAt: -1,
        shots: 0,
        gun: 0,
        ammo: GUNS.map((g) => ({ mag: g.mag, reserve: g.reserve })),
        reload: 0,
        cool: 0,
        infection: 0,
        kills: 0,
        down: 0,
        revive: 0,
        cache: new Map(),
        battery: 100,
        flash: true,
      };
      p.identity = identity;
      if (identity) {
        restorePlayer(this, p, this.saved.get(identity));
        for (const a of this.animals.records.values()) if (a.keeper === identity) a.owner = id;
      }
      if (this.mummy.defeated) inv.grantEye();
      this.players.set(id, p);
      this.load(body.pos);
    }
    if (!p) return;
    if (type === 'rtt' && Number.isFinite(data?.rttMs)) {
      p.rttMs = Math.max(0, Math.min(5000, data.rttMs));
      return;
    }
    if (type === 'leave') {
      if (p.identity) this.saved.set(p.identity, savePlayer(p));
      for (const a of this.animals.records.values())
        if (a.owner === id) {
          a.keeper = p.identity;
          a.owner = null;
          a.rider = null;
          a.follow = false;
        }
      this.players.delete(id);
    } else if (type === 'pause') {
      p.keys = {};
      p.offline = true;
    } else if (type === 'sync' || type === 'enter') {
      p.cache.clear();
      p.full = true;
      p.offline = false;
    } else if (type === 'input' && data) {
      const { seq, mask, yaw, pitch } = data;
      if (
        !Number.isSafeInteger(seq) ||
        seq <= p.seq ||
        !Number.isInteger(mask) ||
        mask < 0 ||
        mask > 255 ||
        !Number.isFinite(yaw) ||
        Math.abs(yaw) > 1e5 ||
        !Number.isFinite(pitch) ||
        Math.abs(pitch) > 1.6
      )
        return;
      p.seq = seq;
      p.body.yaw = yaw;
      p.body.pitch = pitch;
      p.inputAt = this.time;
      p.keys = Object.fromEntries(keys.map((key, i) => [key, !!(mask & (1 << i))]));
      p.body.sitting = data.sit === true;
      p.ads = data.ads === true;
      p.flash = data.flash === true;
    } else if (type === 'action' && data && !p.down && !p.offline) this.action(p, data);
  }

  action(p, { kind, index, to, id, all }) {
    const { body, inv } = p,
      pos = body.pos;
    const valid = (i) => Number.isInteger(i) && i >= 0 && i < inv.size;
    if (kind === 'singularity' || kind === 'repulsion') {
      if (!this.mummy.defeated) return;
      if (p.cast && this.time < p.cast.start + p.cast.duration) return;
      const camps = this.encounters.active.filter(g => g.kind === 'camp').map(g => g.system);
      const cast = castUltimate(body, inv, this.zombies, kind, camps, c => {
        p.kills++;
        if (Math.random() < 0.6) this.drop(Math.random() < 0.5 ? 'cloth' : 'coin', c, 1 + Math.floor(Math.random() * 2));
      });
      if (cast) p.cast = { ...cast, start: this.time };
    } else if (kind === 'pickup') {
      const item = this.loot.get(id);
      if (!item || distance(item, pos) > 2.6 || Math.abs(item.y - pos.y) > 2.3) return;
      if (item.id.startsWith('rail:') && this.rail.inside(pos.x, pos.z) !== this.rail.inside(item.x, item.z))
        return;
      item.n = inv.add(item.type, item.n);
      if (!item.n) this.loot.delete(id);
    } else if (kind === 'drop' && valid(index) && inv.slots[index]) {
      const type = inv.slots[index].type;
      if (type === 'eye' && inv.eye) return;
      this.drop(type, pos, inv.removeAt(index, all === true ? inv.slots[index].n : 1));
    } else if (kind === 'move' && valid(index) && valid(to)) inv.move(index, to);
    else if (kind === 'eatFlesh' || (kind === 'use' && valid(index) && inv.slots[index]?.type === 'flesh')) {
      if (++p.infection >= 6) this.hurt(p, 100, true);
    } else if (kind === 'use' && valid(index) && inv.slots[index]) {
      const { type } = inv.slots[index];
      if (type === 'med' && body.health < 100) body.health = Math.min(100, body.health + 50);
      else if (type === 'canned') {
        body.health = Math.min(100, body.health + 10);
        body.stamina = Math.min(100, body.stamina + 25);
      } else if (type === 'water') body.stamina = 100;
      else if (type === 'ammo') this.refill(p);
      else if (type === 'battery' && p.battery < 100) p.battery = 100;
      else return;
      inv.removeAt(index);
    } else if (
      kind === 'equip' &&
      Number.isInteger(index) &&
      index >= 0 &&
      index < GUNS.length &&
      index !== p.gun
    ) {
      p.gun = index;
      p.reload = 0;
      p.cool = Math.max(p.cool, this.time + 0.47);
    } else if (kind === 'reload' && !p.reload && p.ammo[p.gun].mag < GUNS[p.gun].mag) {
      if (!p.ammo[p.gun].reserve && inv.remove('ammo')) this.refill(p);
      if (p.ammo[p.gun].reserve) p.reload = this.time + GUNS[p.gun].reload;
    } else if (kind === 'fire') this.fire(p);
    else if (kind === 'animal') this.animal(p, id, all === true);
    else if (kind === 'door') {
      const coach = this.rail.doorNear(pos);
      if (coach) this.rail.wake(coach);
    } else if (kind === 'teleport') {
      const target = this.players.get(id);
      const tell = text => this.send('notice', text, p.id);
      if (!target || target === p || target.offline) return tell('Teammate unavailable.');
      if (p.mount || p.grabbed) return tell('Dismount or break free before teleporting.');
      const { x, z } = target.body.pos;
      const spot = safeBeside(this.world, x, z, 0.4);
      if (!spot) return tell('No clear ground beside ' + target.name + '.');
      body.pos.set(spot.x, spot.y, spot.z);
      body.vx = body.vy = body.vz = 0;
      body.onGround = true;
      this.load(body.pos);
      p.teleported = true;
      tell('Teleported to ' + target.name + '.');
    } else if (kind === 'travel') {
      const origin = this.stones.near(body),
        dest = this.stones.nodes.find((s) => s.id === id);
      if (
        !origin ||
        !dest ||
        dest === origin ||
        !this.stones.active.has(origin.id) ||
        !this.stones.active.has(id) ||
        p.grabbed ||
        p.mount ||
        !body.onGround ||
        this.time - p.lastHit < 5 ||
        this.world.isWater(pos.x, pos.z) ||
        this.zombies.list.some(
          (e) => !e.dead && distance(pos, e) < 12 && ['attack', 'chase'].includes(e.state),
        )
      )
        return;
      const spot = safeBeside(this.world, dest.x, dest.z, 0.4);
      if (!spot) return;
      body.pos.set(spot.x, spot.y, spot.z);
      body.vx = body.vy = body.vz = 0;
      p.spawn = dest;
      for (const a of this.animals.records.values())
        if (a.owner === p.id && !a.dead && a.follow) {
          const s = SPECIES[a.species],
            point = safeBeside(this.world, dest.x, dest.z, s.radius, 4.5, s.eye + 0.4);
          if (point) Object.assign(a, point, { speed: 0 });
        }
    } else if (kind === 'stone') {
      const stone = this.stones.near(body);
      if (stone && body.onGround && !p.grabbed && !(this.time - p.lastHit < 5)) {
        if (!this.stones.active.has(stone.id)) this.send('notice', stone.name + ' activated');
        this.stones.active.add(stone.id);
        p.spawn = stone;
      }
    } else if (
      kind === 'ping' &&
      ['Enemy', 'Loot', 'Destination', 'Danger', 'Help'].includes(id) &&
      !(p.pingAt > this.time)
    ) {
      p.pingAt = this.time + 1;
      const d = id === 'Help' ? 0 : 20;
      this.send('marker', {
        name: p.name,
        label: id,
        x: pos.x - Math.sin(body.yaw) * d,
        z: pos.z - Math.cos(body.yaw) * d,
      });
    }
  }
  refill(p) {
    p.ammo.forEach((a, i) => (a.reserve += GUNS[i].ammoBox));
  }

  animal(p, id, flesh) {
    const a = this.animals.records.get(id);
    if (
      !a ||
      a.dead ||
      (a.keeper && a.keeper !== p.identity) ||
      distance(p.body.pos, a) > 3.5 ||
      Math.abs(p.body.pos.y - a.y) > 2.5 ||
      (a.owner && a.owner !== p.id)
    )
      return;
    if (p.mount) {
      if (p.mount !== a) return;
      this.animals.mount = a;
      this.animals.dismount(p.body);
      p.mount = null;
      a.rider = null;
    } else if (flesh) {
      if (!p.inv.remove('flesh')) return;
      const previous = stats(a).max;
      if (++a.flesh >= 10) this.animals.kill(a);
      else a.hp *= stats(a).max / previous;
    } else if (a.trust < 100 || a.hp < stats(a).max) {
      a.trust = Math.min(100, a.trust + FEED_TRUST);
      a.hp = Math.min(stats(a).max, a.hp + 24);
      a.fed = 2;
      if (a.trust === 100) {
        for (const old of this.animals.records.values())
          if (old !== a && old.owner === p.id) {
            old.follow = false;
            old.owner = old.keeper = null;
          }
        a.owner = p.id;
        a.follow = true;
      }
    } else {
      this.animals.activeId = a.id;
      this.animals.mount = p.mount ?? null;
      if (this.animals.ride(a, p.body)) {
        a.owner = a.rider = p.id;
        p.mount = a;
      }
    }
  }

  hurt(p, n, fatal = false) {
    if (p.down || p.offline) return;
    p.lastHit = this.time;
    p.body.health = Math.max(0, p.body.health - (fatal ? 100 : n * this.factor));
    if (!p.body.health) {
      if (p.mount) {
        p.mount.rider = null;
        p.mount = null;
      }
      p.body.vx = p.body.vy = p.body.vz = 0;
      p.down = fatal ? 4.5 : 25;
      p.fatal = fatal;
      p.keys = {};
      p.reload = 0;
      this.send('notice', p.name + (fatal ? ' succumbed to infection' : ' is down'));
    }
  }

  fire(p) {
    const b = p.body,
      g = GUNS[p.gun],
      a = p.ammo[p.gun];
    if (p.cool > this.time + 0.00001 || p.reload || (!g.melee && !a.mag) || b.sprinting || this.time - p.inputAt > 0.5)
      return;
    p.cool = this.time + g.rate;
    p.shots++;
    if (g.melee) {
      this.zombies.alert(b.pos.x, b.pos.z, g.loud);
      const contact = swordHit(b, this.world, (o,d,max) => this.traceHit(p,o,d,max));
      if (contact) this.applyHit(p, contact.hit, g.dmg);
      return;
    }
    a.mag--;
    const o = b.pos.clone();
    o.y += b.eyeH;
    const spread = (p.ads ? g.spreadAds : g.spreadHip) + Math.min(1, b.hspeed / 8) * 0.012;
    const d = new THREE.Vector3(0, 0, -1).applyEuler(
      new THREE.Euler(
        b.pitch + (Math.random() - 0.5) * spread,
        b.yaw + (Math.random() - 0.5) * spread,
        0,
        'YXZ',
      ),
    );
    const max = Math.min(RANGE, this.world.rayHit(o.x, o.y, o.z, d.x, d.y, d.z, RANGE));
    this.zombies.alert(o.x, o.z, g.loud);
    this.rail.shot(o);
    this.animals.noise(o.x, o.z, g.loud);
    for (const { system, kind } of this.encounters.active) {
      if (kind === 'worm') system.noise(o.x, o.z, g.loud / 4.5);
      if (kind === 'dog') system.alert(o.x, o.z, g.loud);
    }
    const hit = this.traceHit(p, o, d, max);
    this.applyHit(p, hitFlight(o,d,hit?.t ?? max,this.time,this.world,this.skyDeaths) ?? hit, g.dmg);
  }

  traceHit(p, o, d, max) {
    const rewindMs = computeRewindMs(p.rttMs);
    const targetTime = this.time - rewindMs / 1000;
    const lookup = rewindMs > 0 ? (e) => getRewoundPos(this.zombieHistory?.get(e), targetTime) : null;
    let hit = this.zombies.rayHit(o, d, max, lookup);
    for (const system of [this.mummy, this.animals, ...this.encounters.active.map((g) => g.system)]) {
      const target = system.rayHit(o, d, hit?.t ?? max);
      if (target) hit = target;
    }
    if (this.options.ff)
      for (const other of this.players.values())
        if (other !== p && !other.down) {
          const v = other.body.pos,
            t = raySphereT(o.x, o.y, o.z, d.x, d.y, d.z, v.x, v.y + 1, v.z, 0.6);
          if (t >= 0 && t < (hit?.t ?? max))
            hit = {
              t,
              apply: (n) => {
                this.hurt(other, n);
                return { killed: !!other.down };
              },
            };
        }
    return hit;
  }

  applyHit(p, hit, baseDamage) {
    if (!hit) return;
    const damage = baseDamage * (1 + 0.3 * p.infection);
    if (hit.mummy && p.body.poison > 0) {
      const allies = [...this.players.values()].filter(q => q !== p && !q.offline && !q.down);
      // Curse damage is shared once and ignores the friendly-fire setting.
      for (const ally of allies) this.hurt(ally, damage * .5 / allies.length / this.factor);
      this.send('notice', 'Hallucinating! Hits on the Pharaoh hurt your team.', p.id);
      return;
    }
    const result = hit.z ? this.zombies.damage(hit.z, damage, hit.zone) : hit.apply(damage);
    if (result?.killed) p.kills++;
    this.send('hit', { killed: !!result?.killed, zone: hit.zone }, p.id);
  }

  move(p, dt, players) {
    const b = p.body;
    if (this.time - p.inputAt > 0.35) p.keys = {};
    if (p.down) {
      const helper = players.find(
        (q) => q !== p && !q.down && q.keys.KeyE && q.body.pos.distanceTo(b.pos) < 3,
      );
      p.revive = helper && !p.fatal ? p.revive + dt : 0;
      p.down -= dt;
      if (p.revive >= 3) {
        b.health = 40;
        p.down = p.revive = 0;
        this.send('notice', p.name + ' revived');
      } else if (p.down <= 0) {
        if (this.options.loss) {
          for (const s of p.inv.slots) if (s && s.type !== 'eye') this.drop(s.type, b.pos, s.n);
          p.inv.clear();
          if (this.mummy.defeated) p.inv.grantEye();
        }
        b.reset();
        p.down = p.revive = p.infection = 0;
        if (p.spawn) {
          b.pos.set(p.spawn.x + 2, p.spawn.y, p.spawn.z);
          this.world.resolve(b.pos, 0.4);
        }
        this.send('notice', p.name + ' respawned');
      }
      return;
    }
    if (p.reload && p.reload <= this.time) {
      const a = p.ammo[p.gun],
        n = Math.min(a.reserve, GUNS[p.gun].mag - a.mag);
      a.mag += n;
      a.reserve -= n;
      p.reload = 0;
    }
    if (p.flash) p.battery = Math.max(0, p.battery - dt * 0.32);
    if (p.mount?.dead) { p.mount.rider = null; p.mount = null; }
    if (p.grabbed && this.mummy.m) {
      const m = this.mummy.m,
        d = distance(b.pos, m);
      if (d > 7) {
        b.pos.x += ((m.x - b.pos.x) / d) * 6 * dt;
        b.pos.z += ((m.z - b.pos.z) / d) * 4 * dt;
      }
    }
    const mount = p.mount ? { ...SPECIES[p.mount.species], bonus: stats(p.mount).speed } : null;
    b.update(dt, p.keys, {
      onToxicDamage: n => this.hurt(p, n),
      mount,
      canMove: !p.grabbed,
      aiming: p.ads && !GUNS[p.gun].melee,
      scoped: p.ads && !!GUNS[p.gun].scope && !p.reload,
      drainMul: 1 + 0.35 * p.infection,
      passiveDrain: INFECTION_STAMINA.drain[p.infection] ?? 0,
      regenMul: INFECTION_STAMINA.regen[p.infection] ?? 1,
      firing: p.cool > this.time,
      speedMul: 1 + 0.3 * p.infection,
      weatherSpeed:
        this.sky.sandState === 'active' ? 1 - 0.15 * this.world.desertWeight(b.pos.x, b.pos.z) : 1,
    });
    this.mummy.influence(b, dt);
    this.load(b.pos);
  }

  step(dt) {
    const players = [...this.players.values()].filter((p) => !p.offline);
    if (!players.length) return;
    this.time += dt;
    this.sky = climate(this.time, this.options.seed);
    const party = this.mummy.party = players.filter(p => !p.down).map(p => p.body);
    // Preserve one clear-headed teammate when party membership changes.
    if (party.length > 1 && party.every(b => b.poison > 0)) party.at(-1).poison = 0;
    for (const p of players) this.move(p, dt, players);
    const alive = players.filter((p) => !p.down);
    if (alive.length) this.enemies(dt, alive);
    if (!this.zombieHistory) this.zombieHistory = new Map();
    recordZombieHistory(this.zombieHistory, this.zombies.list, this.time);
    if (this.time >= this.nextFrame) {
      this.nextFrame = this.time + 0.099;
      for (const p of players) this.frame(p, players);
    }
  }

  enemies(dt, alive) {
    const z = this.zombies,
      w = this.world;
    if (z.singularities?.length)
      updateSingularities(dt, z, this.encounters.active.filter(g => g.kind === 'camp').map(g => g.system));
    this.encounters.update(dt, alive, limit);
    const active = (e) => alive.some((p) => nearby(p.body.pos, e, radius));
    let count = z.list.filter((e) => !e.dead && active(e)).length;
    if (this.time >= this.ambientAt) {
      this.ambientAt = this.time + 35;
      for (const { body: b } of alive) {
        const { x, z: cz } = b.pos;
        if (count >= limit || z.list.some((e) => e.tag === 'ambient' && !e.dead && distance(e, b.pos) < 85))
          continue;
        const spot = w.findSpot(x, cz, 55, 80, b.yaw);
        if (spot) {
          const desert = w.desertWeight(x, cz) > 0.5;
          const e = z.spawn(
            w.dominantBiome(spot.x, spot.z).id === 'wasteland' ? 'decayed' : !desert && distance(b.pos, CAMP) > 100 ? 'twisted' : 'walker',
            spot.x,
            spot.z,
            'ambient',
            desert,
          );
          e.state = 'wander';
          z.pickWander(e);
          count++;
        }
      }
    }
    if (this.time >= this.nextWave) {
      this.wave++;
      this.nextWave = this.time + (this.sky.red ? 60 : 110);
      this.send('notice', 'Horde ' + this.wave);
      z.hpMul = 1 + Math.max(0, this.wave - 5) * 0.06;
      z.spdMul = 1 + Math.min(0.25, Math.max(0, this.wave - 5) * 0.03);
      // Rotate priority when the remaining slots cannot cover the whole party.
      for (let i = 0; i < alive.length && count < limit; i++) {
        const pos = alive[(this.wave - 1 + i) % alive.length].body.pos;
        const spot = w.findSpot(pos.x, pos.z, 28, 55);
        if (!spot) continue;
        const desert = w.desertWeight(spot.x, spot.z) > 0.5;
        let type = 'walker';
        if (i === 0 && this.wave % 5 === 0) type = 'giant';
        else if (w.dominantBiome(spot.x, spot.z).id === 'wasteland') type = 'decayed';
        else if (this.wave >= 4 && (this.wave + i) % 4 === 0) type = 'sprinter';
        else if (this.wave >= 2 && (this.wave + i) % 2 === 0) type = 'runner';
        else if (!desert && this.wave >= 3) type = 'twisted';
        z.spawn(type, spot.x, spot.z, 'wave', desert).state = 'chase';
        count++;
      }
    }
    for (const p of alive) {
      const pos = p.body.pos;
      for (const v of VILLAGES)
        if (!this.visited.has(v.idx) && distance(pos, v) < 95 && count + 2 + Number(!!v.boss) <= limit) {
          this.visited.add(v.idx);
          for (const s of v.corpses.slice(0, 1)) {
            z.spawnDormant(s.x, s.z, 'village');
            count++;
          }
          {
            const e = z.spawn('runner', v.x, v.z + 4, 'village');
            e.home = v;
            e.homeR = 30;
            count++;
          }
          if (v.boss) {
            const e = z.spawn('brute', v.x + 6, v.z + 4, 'boss');
            e.home = v;
            e.homeR = 32;
            count++;
          }
        }
      for (const h of this.animals.homes)
        if (distance(pos, h) < 100 && !this.animals.records.has(h.id)) this.animals.spawn(h);
    }
    this.animals.update(dt, this.time, alive[0].body, z.list, (a) => {
      const owner = this.players.get(a.owner),
        p = owner ?? closest(alive, a);
      this.animals.activeId = owner ? a.id : null;
      this.animals.mount = p.mount;
      return p.body;
    });
    z.update(
      dt,
      {
        targetFor: (e) => {
          const p = closest(alive, e),
            b = p.body;
          if (!nearby(e, b.pos, radius)) return null;
          return {
            px: b.pos.x,
            pz: b.pos.z,
            playerAlive: true,
            playerYaw: b.yaw,
            detectMul: b.crouching ? 0.6 : 1,
            companion: p.mount ?? [...this.animals.records.values()].find((a) => a.owner === p.id && !a.dead),
            onAnimalHit: (n) => {
              const a =
                p.mount ?? [...this.animals.records.values()].find((a) => a.owner === p.id && !a.dead);
              if (a) this.animals.damage(a, n);
            },
            onHit: (n) => this.hurt(p, n),
          };
        },
      },
      this.time,
    );
    const m = this.mummy.m;
    if (m) {
      const entrants = alive.filter(q => this.mummy.inChamber(q.body));
      const p = entrants.find(q => q.grabbed) ?? closest(entrants, m) ?? closest(alive, m);
      if (this.mummy.active || nearby(p.body.pos, m, radius)) {
        this.mummy.onPlayerHit = (n, kind) => {
          if (m.phase === 2 && kind === 'bandage') this.mummy.poison(p.body);
          this.hurt(p, n);
        };
        this.mummy.onGrab = (projectile) => {
          p.grabbed = !!projectile;
        };
        this.mummy.update(dt, this.time, p.body, true);
      }
    }
  }

  frame(p, players) {
    const pos = p.body.pos,
      entities = [],
      seen = new Set();
    const push = (kind, id, obj) => {
      const key = kind + ':' + id;
      seen.add(key);
      const value = JSON.stringify(obj);
      if (p.cache.get(key) !== value) {
        p.cache.set(key, value);
        entities.push({ kind, id, ...obj });
      }
    };
    for (const q of players) {
      const b = q.body;
      if (nearby(pos, b.pos, radius))
        push('player', q.id, {
          ...pick(b.pos, 'x y z'),
          ...pick(b, 'yaw vx vz vy health sprinting onGround crouching'),
          ...pick(q, 'gun shots down'),
          cast: q.cast && this.time < q.cast.start + q.cast.duration ? q.cast : undefined,
        });
    }
    for (const e of this.zombies.list)
      if (nearby(pos, e, radius)) {
        e.netId ??= 'z' + ++this.serial;
        push('enemy', e.netId, {
          ...pick(e, 'type tag x y z yaw hp maxHp state curSpeed attackT crawl dead deadT riseT emergeT'),
          scale: e.parts.root.scale.toArray(),
          broken: ['armL', 'armR', 'legL', 'legR'].filter((k) => e.parts[k]?.stump?.visible),
        });
      }
    for (const a of this.animals.records.values())
      if (nearby(pos, a, radius))
        push(
          'animal',
          a.id,
          pick(
            a,
            'x y z yaw hp trust flesh species color speed behavior fed hurt dead deadT owner rider name follow',
          ),
        );
    for (const item of this.loot.values()) if (nearby(pos, item, radius)) push('loot', item.id, item);
    const m = this.mummy.m;
    if (m && nearby(pos, m, radius))
      push('boss', 'mummy', {
        defeated: this.mummy.defeated,
        paused: this.mummy.paused,
        field: this.mummy.field,
        actors: this.mummy.actors.map(({ m }) => ({
          ...pick(m, 'x y z yaw hp phase state actT t eye speed walk deadT'),
          act: m.act ? pick(m.act, 'type dur done') : null,
        })),
      });
    this.encounters.frame(pos, push, radius);
    push('bag', p.id, {
      eye: this.mummy.defeated,
      slots: p.inv.slots,
      ammo: p.ammo,
      stones: [...this.stones.active],
      rail: [...this.rail.taken],
    });
    const removed = [];
    for (const key of p.cache.keys())
      if (!seen.has(key)) {
        removed.push(key);
        p.cache.delete(key);
      }
    const team = players.map((q) => ({
      id: q.id,
      hp: Math.ceil(q.body.health),
      x: Math.round(q.body.pos.x),
      z: Math.round(q.body.pos.z),
    }));
    this.send(
      'frame',
      {
        entities,
        removed,
        team,
        seconds: this.time,
        wave: this.wave,
        nextWave: this.nextWave,
        seq: p.seq,
        full: !!p.full,
        teleported: !!p.teleported,
        serverTime: Date.now(),
        ...pick(p, 'infection kills down revive battery grabbed'),
        poison: p.body.poison,
        stamina: p.body.stamina,
        skyDeaths: [...this.skyDeaths],
        exhausted: p.body.exhausted,
      },
      p.id,
    );
    p.full = false;
    p.teleported = false;
  }
}
