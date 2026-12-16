import { createCanvas } from '@napi-rs/canvas';
import { DESERT_PLAN } from '../js/world.js';
globalThis.document = { createElement: () => createCanvas(1, 1) };
const { Simulation } = await import('../server/simulation.mjs');
const samples = [];
let bytes = 0,
  frames = 0;
const sim = new Simulation({ seed: 1337, level: 'Standard' }, (event, data) => {
  if (event === 'frame') {
    bytes += Buffer.byteLength(JSON.stringify(data));
    frames++;
  }
});
const regions = [{ x: 9, z: 14 }, DESERT_PLAN.camps[0], sim.mummy.m, DESERT_PLAN.zones[0]];
for (let slot = 0; slot < 4; slot++) {
  const id = String(slot);
  sim.receive({ id, slot, name: id, type: 'enter' });
  const { x, z } = regions[slot];
  sim.players.get(id).body.pos.set(x, sim.world.hgt(x, z), z);
}
for (let tick = 0; tick < 2400; tick++) {
  const start = performance.now();
  for (const p of sim.players.values()) {
    sim.receive({
      id: p.id,
      type: 'input',
      data: { seq: tick + 1, yaw: tick * 0.02, pitch: 0, mask: tick % 120 < 60 ? 1 : 4 },
    });
  }
  sim.step(0.05);
  samples.push(performance.now() - start);
}
samples.sort((a, b) => a - b);
console.log({
  frames,
  simulatedSeconds: sim.time,
  medianMs: samples[1200],
  p95Ms: samples[2280],
  p99Ms: samples[2376],
  maxMs: samples.at(-1),
  over50ms: samples.filter((x) => x > 50).length,
  rssMiB: process.memoryUsage().rss / 1048576,
  averageJsonBytesPerClientSecond: bytes / 4 / sim.time,
});
