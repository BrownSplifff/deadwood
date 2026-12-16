# DEADWOOD multiplayer plan

The current client is static HTML and ES modules served by serve.mjs or start.bat. No Next.js app, package manifest or test runner exists in this checkout. Keep the vendored Three.js renderer and offline entry intact.

1. Add an independent TypeScript Colyseus service and lazy browser client. Use private room IDs as codes, a ready gate, host transfer and bounded pose updates. Hook main.js menu, frame and exit paths. Keep Player.update, camera, audio, weapon and world.resolve local for this movement prototype. Disable campaign writes while connected. Test room lifecycle and two rendered browser clients before advancing.
2. Extract data generation from world.js (4000 m square, 100 m chunks, seed 1337, 10 m collision cells), biomes.js, structures.js and railway.js. Module-level plans currently preclude arbitrary room seeds. Audit mulberry32/hash2 and random calls, compare chunk fixtures across loads, separate colliders from mesh creation, then implement input replay, authoritative movement and region subscriptions. Synchronize weather.js and main.js atmosphere.
3. Separate Zombies, NPCs, hazards, mummy and worms updates from scene, audio and particles. Move wave scheduling, targeting and hit validation from main.js and weapon.js into server ticks. Test simultaneous attacks and shared deaths.
4. Move inventory.js transactions and main.js taken/partialLoot and supply IDs to server ownership. Separate animals, dogs, companions, fauna and desert-life rendering from simulation. Test pickup races, mount conflicts and revives. Adapt campaign.js, waystones.js and save.js snapshots behind room storage without writing offline saves.
5. Add authenticated reconnect, origin restrictions, persistence, deployment and profiling. Exercise four browsers, split regions, latency and loss. Verify offline saves, minimap, chunk eviction and rendering budgets at each gate.

Phase 1 is a presence prototype. Local survival outcomes diverge and position validation cannot enforce terrain until phase 2.
