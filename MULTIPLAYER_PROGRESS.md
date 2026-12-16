# DEADWOOD multiplayer progress

## What works locally

- **Rooms and lobby** — Private 2–4 player rooms, copyable codes, ready checks, host transfer, configurable late entry and an independent Colyseus server. Each player clicks Enter World to grant pointer lock.
- **Shared world** — A seed in the room code selects the same procedural plans in the browser and isolated room worker. The worker uses the game's terrain, 100 m chunks, waystones, railway, desert settlement colliders and Player.update. Online tree density is fixed across graphics settings. Shared time drives lighting, storm phases and red moon events. Individual rain particles and ambient wildlife remain cosmetic.
- **Movement** — Sequenced movement flags, server-side position and collision resolution, predicted local motion, reconciliation, interpolation, name labels, nearby entity deltas and team indicators. New and reconnecting players receive a fresh interest set. Each room defaults to 20 simulation steps and about 10 updates per second.
- **Encounters** — Shared zombie types, targeting, village brutes, hordes, railway ambushes, hanging dead, desert packs, ritual camps, worms, mummy, projectiles, and enemy loot. Server checks equipped slot, action timing, ammo, movement, target collisions and damage. Friendly fire defaults off.
- **Survival** — Individual server inventories, shared pickups, drops, consumables, infection, horse and camel trust, ownership, riding and feeding. Downed players can be revived or respawn. Waystone activations and travel are validated online. Offline campaign saves stay separate.
- **Communication and recovery** — Team health, approximate locations, direction, latency, chat, notices, markers, temporary disconnection reservations and token-based rejoin. Optional SQLite checkpoints use hashed per-browser identities. Cached assets, chat, live projectiles and ongoing attack animations are excluded.
- **Deployment** — Static Vercel build, environment injection, separate Dockerfile, origin and request checks, room limits, health endpoint and setup guide in README.md.

## File map

- `server/server.ts` handles rooms, networking, admission, reconnection and worker lifetime.
- `server/worker.mjs`, `simulation.mjs`, `regions.mjs` and `checkpoints.mjs` own room state, gameplay ticks, regional encounters and storage.
- `js/multiplayer.js`, `replicas.js`, `encounters.js` and `regions.js` handle network UI, remote scene objects, region math and time.
- `index.html`, `style.css`, `js/main.js`, `campaign.js`, `inventory.js`, `weapon.js`, `weather.js`, `world.js`, `animals.js`, `dogs.js`, `npcs.js`, `railway.js` and `zombies.js` integrate online mode with the existing game.
- `serve.mjs` serves browser assets only and supports headless testing. `scripts/frontend.mjs`, package files, tsconfig, ignore rules, .env.example, Dockerfile and vercel.json define the build.
- `tests/room.test.mjs`, `simulation.test.mjs`, `browser.mjs` and `profile.mjs` exercise network, game state, Chrome and performance.

## Verification and limitations

- Tested on Windows with Node 24 and Chrome. The four-page Chrome test uses seed 712, low graphics and the existing debug mode to avoid pointer-lock contention. It saves and resumes an offline game, checks unavailable service handling, moves and turns, sends chat, drops an item, interrupts a socket, verifies rejoin and waits for the first horde. It injects 100 ms round-trip latency and suppresses every seventh movement message. This simulates missing input updates, not physical network packet loss.
- Automated tests cover invalid and full rooms, origin rejection, readiness, host departure, active joining, reconnect, deterministic chunk regeneration, shared kills, ammo and timing, item races, mounts, revival, infection death, interest transitions, simultaneous regions and SQLite recovery. SQLite is experimental in the tested Node release. The repository had no lint configuration.
- `npm run profile` measures an accelerated 120-second four-region simulation in one Node process. Its JSON byte estimate differs from actual binary WebSocket traffic. Local runs are not internet benchmarks.
- **Still to verify** — Remote play on separate physical devices, sustained GPU performance and long-session memory under real hosting load. Railway built and ran the Docker image. Its public health endpoint returned HTTP 200. Two Chrome clients on the deployed Vercel site joined a private room over public WSS and verified movement and the first horde. The production default points to Railway. Sessions use memory without a persistent volume.
- **Known differences** — Multiplayer uses a timed horde schedule and shared regional targeting. Ambient effects are local. Aggro and animations can differ from solo play. Checkpoints restore progression, surviving enemies, player resources and companion records, but resume transient fights from fresh AI states. The worker currently creates Three.js scene objects and native canvases for existing collision and encounter code, adding CPU and memory per room. Only one server replica is supported. The co-op client has no voice chat or public matchmaking.

### Release check

A clean npm ci, TypeScript check, production build, all nine Node tests, two- and four-page Chrome tests, npm audit and Git whitespace checks passed. The four-page sample measured 59.9 browser frames/s, 103 ms ping and about 5.7 kB/s received on one low-quality client. The four-region profile measured 1.24 ms p95, 37.93 ms maximum, 117.6 MiB process RSS and zero steps over 50 ms in 2,400 steps. These are short local samples. No production performance guarantee is implied.
