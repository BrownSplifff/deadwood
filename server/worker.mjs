import { parentPort, workerData } from 'node:worker_threads';
import { createCanvas } from '@napi-rs/canvas';
import { openStore, restore, snapshot } from './checkpoints.mjs';

globalThis.deadwoodSeed = workerData.seed;
// Existing collider factories also create textures. No renderer or WebGL context runs here.
globalThis.document = { createElement: () => createCanvas(1, 1) };
const { Simulation } = await import('./simulation.mjs');
const sim = new Simulation(workerData, (event, payload, to) =>
  parentPort.postMessage({ event, payload, to }),
);
const store = await openStore(process.env.WORLD_DB, workerData.worldKey);
const saved = store?.read();
if (saved) restore(sim, saved);
parentPort.postMessage({ event: 'initialized' });
let dirty = false;
function checkpoint() {
  if (!store || !dirty) return;
  store.write(snapshot(sim));
  dirty = false;
}
const hz = Math.min(40, Math.max(10, Number(process.env.TICK_HZ) || 20));
const timer = setInterval(() => {
  sim.step(1 / hz);
  if (sim.players.size) dirty = true;
}, 1000 / hz);
const autosave = store && setInterval(checkpoint, 30000);
parentPort.on('message', (message) => {
  if (message.type === 'shutdown') {
    clearInterval(timer);
    clearInterval(autosave);
    checkpoint();
    store?.close();
    parentPort.close();
    return;
  }
  sim.receive(message);
  if (message.type === 'leave') {
    dirty = true;
    checkpoint();
  }
});
