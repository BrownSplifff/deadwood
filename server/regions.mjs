import { Dogs, DOG_INTERVAL, findDogPack } from '../js/dogs.js';
import { HangingDead } from '../js/hazards.js';
import { NPCs } from '../js/npcs.js';
import { SandWorms } from '../js/worms.js';
import { DESERT_PLAN } from '../js/world.js';
import { nearby } from '../js/regions.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const transform = (m) => [
  ...m.position.toArray(),
  ...m.quaternion.toArray(),
  ...m.scale.toArray(),
  m.visible,
];
const select = (o, fields) => Object.fromEntries(fields.split(' ').map((k) => [k, o[k]]));

// Keep each camp, forest chunk, worm territory and dog pack on its own target.
export class Encounters {
  constructor(sim, scene, silent) {
    this.sim = sim;
    this.args = [scene, sim.world, silent, silent];
    this.groups = new Map();
    this.saved = new Map();
    this.nests = new Map();
    this.nextNest = 12;
    this.nextPack = DOG_INTERVAL;
    this.active = [];
  }
  load(ci, cd) {
    if (cd.hangers.length) {
      const system = new HangingDead(...this.args);
      system.killed = new Set(this.saved.get('h' + ci));
      system.onChunkLoad(ci, cd);
      system.onKill = (e) => this.sim.drop('ammo', e, 1);
      this.groups.set('h' + ci, { system, point: cd.hangers[0], kind: 'hanger' });
    }
    cd.nests.forEach((n, i) => this.nests.set(ci + ':n' + i, n));
  }
  update(dt, players, limit) {
    const sim = this.sim;
    const nearest = (point) =>
      players.reduce((best, p) => (distance(p.body.pos, point) < distance(best.body.pos, point) ? p : best));
    for (const coach of sim.rail.coaches) {
      const pos = nearest(coach).body.pos;
      if (distance(pos, coach) < 103 && !sim.rail.active.has(coach.id)) sim.rail.load(coach);
      if (sim.rail.inside(pos.x, pos.z) === coach) sim.rail.wake(coach);
    }
    for (const [id, n] of this.nests) {
      if (sim.time < this.nextNest || sim.zombies.count() >= limit || sim.zombies.count('sand') >= 2) break;
      if (distance(nearest(n).body.pos, n) < 50) {
        sim.zombies.spawnBuried('walker', n.x, n.z, 'sand', 13);
        this.nests.delete(id);
        this.nextNest = sim.time + 12;
        break;
      }
    }
    for (const cp of DESERT_PLAN.camps)
      if (!this.groups.has(cp.id) && distance(nearest(cp).body.pos, cp) < 125) {
        const system = new NPCs(...this.args);
        system.hostile = sim.npcs.hostile;
        system.killed = new Set(this.saved.get(cp.id));
        system.loadCamp(cp);
        this.groups.set(cp.id, { kind: 'camp', system, point: cp });
      }
    for (const zone of DESERT_PLAN.zones)
      if (!this.groups.has(zone.id) && distance(nearest(zone).body.pos, zone) < zone.r + 30) {
        const system = new SandWorms(...this.args, [zone]);
        const hp = this.saved.get(zone.id);
        if (hp) {
          system.zones[0].inhabitants.forEach((e, i) => (e.hp = hp[i]));
          system.zones[0].dead = hp.every((n) => n <= 0);
        }
        system.onKill = (_, point) => {
          sim.drop('relic', point, 2);
          sim.drop('ammo', point, 2);
          sim.drop('coin', point, 15);
        };
        this.groups.set(zone.id, { kind: 'worm', system, point: zone });
      }
    if (sim.time >= this.nextPack) {
      this.nextPack = sim.time + DOG_INTERVAL;
      const spot = !this.groups.has('dogs') &&
        findDogPack(sim.world, DESERT_PLAN.camps, players.map(p => p.body));
      if (spot) {
        const system = new Dogs(...this.args);
        system.spawnPack(spot.x, spot.z, spot.size, spot.zone);
        system.onKill = (d) => sim.drop('flesh', d, 1);
        this.groups.set('dogs', { kind: 'dog', point: spot, system });
      }
    }
    this.active = [];
    for (const [id, group] of this.groups) {
      const { system, kind, point } = group;
      const focus = kind === 'dog' ? (system.list[0] ?? point) : point;
      const p = nearest(focus),
        pos = p.body.pos;
      if (kind !== 'dog' && distance(pos, point) > (point.r || 0) + 205) continue;
      system.onPlayerHit = (n) => sim.hurt(p, n);
      const sheltered =
        kind === 'worm' &&
        !!(
          sim.world.inBuilding(pos.x, pos.z) ||
          sim.world.desert.insideOf(pos.x, pos.z) ||
          sim.villages.villageAt(pos)
        );
      system.update(dt, sim.time, p.body, true, sheltered);
      if (kind === 'dog' && !system.list.length) this.groups.delete(id);
      else this.active.push(group);
    }
  }
  frame(pos, push, radius) {
    const projectile = (p, style) => {
      const mesh = p.mesh ?? p.m;
      if (!nearby(pos, mesh.position, radius)) return;
      p.netId ??= 'p' + ++this.sim.serial;
      push('projectile', p.netId, { style, transform: transform(mesh) });
    };
    for (const { kind, system: s, point } of this.active) {
      if (kind === 'dog')
        for (const d of s.list) {
          if (!nearby(pos, d, radius)) continue;
          d.netId ??= 'd' + ++this.sim.serial;
          push('dog', d.netId, select(d, 'x y z yaw hp dead speed lunge state'));
        }
      if (kind === 'camp' && nearby(pos, point, radius)) {
        for (const c of s.camps.get(point.id).cultists)
          push('cultist', c.id, { camp: point.id, ...select(c, 'x z yaw dead animation headYaw attackT') });
        for (const p of s.spells) projectile(p, 'spell');
      }
      if (kind === 'hanger') {
        for (const e of s.ents.values())
          if (nearby(pos, e, radius))
            push('hanger', e.id, {
              dead: e.dead,
              head: e.headYaw,
              tilt: e.headPitch,
              swing: e.swing.rotation.z,
            });
        for (const a of s.acid) projectile(a, 'acid');
      }
      if (kind === 'worm' && distance(pos, point) < point.r + 70) {
        const zone = s.zones[0];
        push('worm', point.id, {
          state: zone.state,
          meter: zone.meter,
          dead: zone.dead,
          hp: zone.inhabitants.map((i) => i.hp),
          mound: transform(s.mound),
          vortex: transform(s.vortex),
          body: s.group.visible ? [s.head, ...s.segs].map(transform) : [],
        });
      }
    }
    for (const actor of this.sim.mummy.actors) for (const p of actor.projs) projectile(p, p.magic ? 'orb' : 'strip');
    for (const p of this.sim.mummy.m?.slams ?? []) projectile(p, 'ring');
  }
}
