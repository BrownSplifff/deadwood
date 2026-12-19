// Only game data crosses the storage boundary. Never serialize scene objects or raw login tokens.
const fields = (obj, list) => Object.fromEntries(list.split(' ').map((k) => [k, obj[k]]));
export function savePlayer(p) {
  const b = p.body;
  return {
    ...fields(p, 'ammo gun kills infection battery down fatal'),
    slots: p.inv.slots,
    spawn: p.spawn?.id,
    pos: b.pos.toArray(),
    ...fields(b, 'health stamina yaw pitch'),
  };
}
export function restorePlayer(sim, p, row) {
  if (!row) return;
  Object.assign(p, fields(row, 'gun kills infection battery down fatal'));
  p.ammo = p.ammo.map((slot, i) => row.ammo[i] ?? slot);
  p.spawn = sim.stones.nodes.find((n) => n.id === row.spawn);
  p.inv.slots = row.slots;
  p.body.pos.fromArray(row.pos);
  Object.assign(p.body, fields(row, 'health stamina yaw pitch'));
}
export function snapshot(sim) {
  const players = new Map(sim.saved);
  for (const p of sim.players.values()) if (p.identity) players.set(p.identity, savePlayer(p));
  const regions = new Map(sim.encounters.saved);
  for (const [id, { system, kind }] of sim.encounters.groups) {
    if (kind === 'camp' || kind === 'hanger') regions.set(id, [...system.killed]);
    if (kind === 'worm')
      regions.set(
        id,
        system.zones[0].inhabitants.map((i) => i.hp),
      );
  }
  return {
    version: 1,
    seed: sim.options.seed,
    ...fields(sim, 'time nextWave wave serial'),
    ambientAt: sim.ambientAt,
    nextNest: sim.encounters.nextNest,
    nextPack: sim.encounters.nextPack,
    players: [...players],
    loot: [...sim.loot],
    loaded: [...sim.loaded],
    rail: [...sim.rail.taken],
    defeated: sim.mummy.defeated,
    stones: [...sim.stones.active],
    regions: [...regions],
    skyDeaths: [...sim.skyDeaths],
    visited: [...sim.visited],
    hostile: [...sim.npcs.hostile],
    animals: sim.animals
      .snapshot()
      .records.map((a) => ({
        ...a,
        rider: null,
        owner: null,
        keeper: sim.players.get(a.owner)?.identity ?? a.keeper,
      })),
    enemies: sim.zombies.list
      .filter((e) => !e.dead && !e.railId)
      .map((e) => fields(e, 'type x z hp tag netId state trigger')),
    nests: [...sim.encounters.nests],
  };
}
export function restore(sim, row) {
  if (row.version !== 1 || row.seed !== sim.options.seed) throw Error('Incompatible multiplayer checkpoint');
  Object.assign(sim, fields(row, 'time nextWave wave serial'));
  sim.ambientAt = row.ambientAt ?? sim.time + 20;
  sim.encounters.nextPack = row.nextPack ?? sim.time + sim.encounters.nextPack;
  sim.encounters.nextNest = row.nextNest ?? sim.time + 12;
  sim.saved = new Map(row.players);
  sim.loot = new Map(row.loot);
  sim.loaded = new Set(row.loaded);
  sim.visited = new Set(row.visited);
  sim.skyDeaths = new Map(row.skyDeaths);
  sim.stones.active = new Set(row.stones);
  sim.npcs.hostile = new Set(row.hostile);
  for (const key of row.rail) sim.rail.taken.add(key);
  if (row.defeated) {
    sim.mummy.defeated = true;
    for (const actor of sim.mummy.actors) actor.m.state = 'gone';
  }
  sim.animals.restore({ records: row.animals });
  sim.encounters.saved = new Map(row.regions);
  for (const ci of row.loaded) sim.encounters.load(ci, sim.world.getChunkData(ci % 40, Math.floor(ci / 40)));
  sim.encounters.nests = new Map(row.nests);
  for (const e of row.enemies) {
    const z =
      e.state === 'buried'
        ? sim.zombies.spawnBuried(e.type, e.x, e.z, e.tag, e.trigger)
        : sim.zombies.spawn(e.type, e.x, e.z, e.tag);
    z.hp = e.hp;
    z.netId = e.netId;
  }
}
export async function openStore(file, key) {
  if (!file || !key) return null;
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file);
  db.exec(
    'PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS worlds (id TEXT PRIMARY KEY, data TEXT NOT NULL)',
  );
  const write = db.prepare('INSERT OR REPLACE INTO worlds VALUES (?, ?)');
  return {
    read: () => JSON.parse(db.prepare('SELECT data FROM worlds WHERE id=?').get(key)?.data ?? 'null'),
    write: (data) => write.run(key, JSON.stringify(data)),
    close: () => db.close(),
  };
}
