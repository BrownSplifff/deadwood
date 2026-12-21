import { WornMaterial, PaintedBasic } from './paint.js';
import {createFinish} from './finish.js';
import * as THREE from '../lib/three.module.min.js';
import { clamp, lerp, damp, rand, pick, fmtTime } from './util.js';
import { createWorld, CAMP, CABIN, SPAWN, VILLAGES, DESERT_PLAN, SEED, riverDist } from './world.js';
import { GameAudio } from './audio.js';
import { GameScore } from './score.js';
import { Particles } from './fx.js';
import { Player, PCFG, INFECTION_STAMINA as INF } from './player.js';
import { Weapon, GUNS } from './weapon.js';
import { Animals, SPECIES, stats } from './animals.js';
import { Companions } from './companions.js';
import { Campaign } from './campaign.js';
import { Zombies, ZCFG } from './zombies.js';
import { Fauna } from './fauna.js';
import { SkyWildlife, hitFlight } from './sky-wildlife.js';
import { Minimap } from './minimap.js';
import { HangingDead } from './hazards.js';
import { NPCs } from './npcs.js';
import { Mummy } from './mummy.js';
import { Inventory, InventoryUI, ITEMS } from './inventory.js';
import { Dogs, DOG_INTERVAL, findDogPack } from './dogs.js';
import { SandWorms } from './worms.js';
import { DesertLife } from './desert-life.js';
import { Railway } from './railway.js';
import { Weather } from './weather.js';
import { Suspense } from './suspense.js';
import { Lurker } from './lurker.js';
import { createDevConsole, isConsoleOpen } from './dev-console.js';
import { clampDt } from './net-smooth.js';

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const DEBUG = params.has('debug');

// ------------------------------------------------------------------ settings
import { QUALITY } from './graphics.js';
const settings = { sens: 1, vol: 0.8, music: .55, quality: 'medium', showPerf: false };
try { Object.assign(settings, JSON.parse(localStorage.getItem('deadwood-settings') || '{}')); } catch (e) { /* ignore */ }
settings.music = Number.isFinite(settings.music) ? clamp(settings.music,0,1) : .55;
if (!QUALITY[settings.quality]) settings.quality = 'medium';
const saveSettings = () => { try { localStorage.setItem('deadwood-settings', JSON.stringify(settings)); } catch (e) { /* ignore */ } };

const CFG = { prepTime: 40, firstPrep: 30, supplyEvery: 22, maxSupplies: 14, pickupRange: 2.4, medHeal: 50, batteryLife: 300, maxSpares: 5 };

// ------------------------------------------------------------------ renderer / scene
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: settings.quality !== 'low', powerPreference: 'high-performance' });
renderer.autoClear = false;
const drawWorld=createFinish(renderer);
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.35;
import { COST, castUltimate, ultimateEffects, updateSingularities } from './ultimate.js';
const scene = new THREE.Scene();
import { handControls } from './hands.js';
const camera = new THREE.PerspectiveCamera(72, 1, 0.05, 2600);
camera.rotation.order = 'YXZ';
scene.add(camera);

const audio = new GameAudio();
const ultimates = ultimateEffects(scene, audio);
audio.setVolume(settings.vol);
const score = new GameScore(blocked => $('btn-theme').hidden = !blocked);
score.setHidden(document.hidden);
$('btn-theme').onclick = () => score.play();
import { loadModels, cloneBbModel } from './model-pack.js';
await Promise.all([loadModels(), ultimates.warmup(renderer, camera)]);
const world = createWorld(scene);
audio.setFire(world.firePos);
const fx = new Particles(scene, 320);
const weather = new Weather(scene, world, audio, fx);
const suspense = new Suspense(audio, world, CAMP);
const lurker = new Lurker(scene, world, audio);
let railway;
let desertLife;
const player = new Player(camera, world, audio);
const zombies = new Zombies(scene, world, audio, fx);
const fauna = new Fauna(scene, world, audio);
const skyWildlife = new SkyWildlife(scene, world, audio);
const minimap = new Minimap($('minimap'), world);
const hanging = new HangingDead(scene, world, audio, fx);
const npcs = new NPCs(scene, world, audio, fx);
const mummy = new Mummy(scene, world, audio, fx, zombies);
const dogs = new Dogs(scene, world, audio, fx);
const worms = new SandWorms(scene, world, audio, fx, DESERT_PLAN.zones);
const inventory = new Inventory(12);

const animals = new Animals(scene, world, audio, npcs, DESERT_PLAN, CAMP);
const panel = document.createElement('div');
panel.id = 'world-panel'; panel.hidden = true; document.body.append(panel);
const companionHud = document.createElement('div');
companionHud.id = 'companion-hud'; companionHud.hidden = true;
companionHud.innerHTML = '<strong></strong><progress max="1"></progress><small></small>';
$('hud').append(companionHud);
const companions = new Companions(animals, inventory, panel, companionHud);
const PROGRESS = { desertBossDefeated: false, biome3Unlocked: false };   // session progression flags

const flashlight = new THREE.SpotLight(0xfff1d2, 140, 50, 0.4, 0.55, 1.5);
flashlight.position.set(0.14, -0.12, 0.05);
flashlight.target.position.set(0.14, -0.12, -6);
camera.add(flashlight, flashlight.target);
const muzzleLight = new THREE.PointLight(0xffa24a, 0, 16, 2);
scene.add(muzzleLight);

const G = {
  mode: 'menu', noLock: false,
  survive: 0, kills: 0, wave: 1, wavesCleared: 0, waveState: 'prep', prepT: CFG.firstPrep, toSpawn: 0, spawnT: 0,
  flashOn: true, battery: 100, flickT: 0, dmgFlash: 0, hbT: 0, hitT: 0, deadT: 0, supplyT: CFG.supplyEvery, T: 0, bannerT: 0, areaT: 0,
  lookDX: 0, lookDY: 0, mouseDown: false, adsHeld: false, dark: 0, eventT: 20, ambientT: 20, lastArea: null, darkMsgT: 0,
  infection: 0, shake: 0, dogT: DOG_INTERVAL, giantT: 60, wormZone: null, transformT: 0, grabbed: null, cause: '', biome: 'forest', indoor: 0, nestT: 0, ringT: 0, breathT: 10, toastT: 0, infHbT: 5,
};
const keys = {};
const supplies = [];
const vstate = VILLAGES.map((v) => ({ v, populated: false }));

const weapon = new Weapon({
  camera, world, zombies, fx, audio, player, muzzleLight,
  hooks: {
    isBlocked: () => isConsoleOpen(),
    dmgMul: () => 1 + 0.3 * G.infection,
    hearing: () => weather.hearing,
    extraRay: (o, d, maxT) => extraRay(o, d, maxT),
    onHit(res, zone) {
      G.hitT = 0.16;
      $('hitmarker').className = 'show' + (res.killed ? ' kill' : zone === 'head' ? ' head' : res.broke ? ' limb' : '');
      audio.hitmarker();
    },
    onShot(def, o) {
      railway.shot(o);
      worms.noise(o.x, o.z, def.loud / 4.5);
      animals.noise(o.x, o.z, def.loud * weather.hearing);
      dogs.alert(o.x, o.z, def.loud * 0.8 * weather.hearing);
      // sound-sensitive zombies out in the dark come for the noise
      if (!G.online && def.loud >= 60 && Math.random() < def.loud * weather.hearing / 1500 && zombies.count('ambient') < QUALITY[settings.quality].ambient + 1) {
        const sp = world.findSpot(o.x, o.z, 55, 85, player.yaw);
        if (sp) { const e = zombies.spawn(forestType(rollType(0.2), sp), sp.x, sp.z, 'ambient'); e.state = 'investigate'; e.tx = o.x + rand(-5, 5); e.tz = o.z + rand(-5, 5); e.invT = 20; }
      }
    },
  },
});

zombies.onKill = (e) => {
  G.kills++;
  if (e.railId) taken.add(e.railId);
  if (e.nestId) { clearedNests.add(e.nestId); nests.delete(e.nestId); }
  // every ordinary zombie drops one piece of infected flesh (exactly once)
  if (!e.brute && !e.dropped) { e.dropped = true; dropItem('flesh', 1, e.x + rand(-0.6, 0.6), e.z + rand(-0.6, 0.6)); }
  if (e.brute) {
    const v = e.village; if (v) v.bossDead = true;
    showBanner('THE BUTCHER IS DEAD', 'he dropped his supplies');
    for (const t of ['ammo', 'ammo', 'med', 'battery']) addSupply(t, e.x + rand(-2, 2), e.z + rand(-2, 2));
  }
};

function forestType(type, p) {
  if (world.dominantBiome(p.x, p.z).id === 'wasteland') return 'decayed';
  return Math.hypot(p.x - CAMP.x, p.z - CAMP.z) > 100 && world.desertWeight(p.x, p.z) < 0.15 &&
    world.ringWeight(p.x, p.z) < 0.25 && Math.random() < 0.7 ? 'twisted' : type;
}
function rollType(extraSprint = 0) {
  const w = G.wave, r = Math.random();
  const sprint = (w >= 4 ? Math.min(0.25, 0.08 + 0.03 * (w - 4)) : 0) + extraSprint + G.dark * 0.15;
  const run = w >= 3 ? Math.min(0.5, 0.2 + 0.05 * (w - 3)) : 0.05;
  if (r < sprint) return 'sprinter';
  if (r < sprint + run) return 'runner';
  return 'walker';
}

// ------------------------------------------------------------------ quality / resize
function applyQuality(name) {
  settings.quality = name;
  const q = G.online ? {...QUALITY[name],treeFrac:1} : QUALITY[name];
  renderer.setPixelRatio(q.pr);
  renderer.setSize(innerWidth, innerHeight, false);
  world.setQuality(q, renderer, player.pos.x, player.pos.z);
  zombies.setShadows(q.zShadow);
  zombies.farDist = q.fog;
  fx.limit = q.particles;
  weapon.swordGlow = name !== 'low';
  document.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.q === name));
  saveSettings();
}
function resize() {
  renderer.setPixelRatio(QUALITY[settings.quality].pr);
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  weapon.resize(camera.aspect);
}
addEventListener('resize', resize);

// ------------------------------------------------------------------ UI plumbing
const screens = ['menu', 'controls', 'settings', 'pause', 'death', 'online'];
function showScreen(id) {
  score.show(id);
  for (const s of screens) $(s).classList.toggle('hidden', s !== id);
  $('screens').style.display = id ? '' : 'none';
}
function showHud(on) { $('hud').classList.toggle('hidden', !on); }
document.querySelectorAll('.settings-block').forEach((blk) => blk.appendChild(document.getElementById('tpl-settings').content.cloneNode(true)));
function syncSettingsUI() {
  score.setVolume(settings.vol, settings.music);
  document.querySelectorAll('.set-sens').forEach((i) => { i.value = settings.sens; i.nextElementSibling.textContent = (+settings.sens).toFixed(2); });
  document.querySelectorAll('.set-vol').forEach((i) => { i.value = settings.vol; i.nextElementSibling.textContent = Math.round(settings.vol * 100) + '%'; });
  document.querySelectorAll('.set-music').forEach((i) => { i.value = settings.music; i.nextElementSibling.textContent = Math.round(settings.music * 100) + '%'; });
  document.querySelectorAll('.seg button').forEach((b) => b.classList.toggle('on', b.dataset.q === settings.quality));
  document.querySelectorAll('.set-perf').forEach((c) => { c.checked = !!settings.showPerf; });
}
document.addEventListener('input', (e) => {
  if (e.target.classList.contains('set-sens')) { settings.sens = +e.target.value; syncSettingsUI(); saveSettings(); }
  if (e.target.classList.contains('set-vol')) { settings.vol = +e.target.value; audio.setVolume(settings.vol); syncSettingsUI(); saveSettings(); }
  if (e.target.classList.contains('set-music')) { settings.music = +e.target.value; syncSettingsUI(); saveSettings(); }
});
document.addEventListener('change', (e) => {
  if (e.target.classList.contains('set-perf')) {
    settings.showPerf = !!e.target.checked;
    devConsole?.setPerfHud(settings.showPerf);
    syncSettingsUI();
    saveSettings();
  }
});
document.addEventListener('click', (e) => {
  const test = e.target.closest('.test-audio');
  if (test) {
    const status = test.nextElementSibling;
    clearTimeout(test.statusTimer);
    if (!settings.vol) { status.textContent = 'Volume is at zero'; return; }
    try {
      status.textContent = audio.restartAndTest() ? 'Playing two tones' : 'Audio unavailable';
      if (audio.ctx) test.statusTimer = setTimeout(() => {
        status.textContent = audio.ctx.currentTime > 0.1 ? '' : 'Playback blocked';
      }, 1000);
    } catch (err) {
      console.warn('Audio restart failed', err);
      status.textContent = 'Audio unavailable';
    }
  }
  const q = e.target.closest('.seg button');
  if (q) { applyQuality(q.dataset.q); syncSettingsUI(); }
  if (e.target.closest('.back')) showScreen(G.mode === 'paused' ? 'pause' : 'menu');
});
$('btn-controls').onclick = () => showScreen('controls');
$('btn-settings').onclick = () => showScreen('settings');
$('btn-pause-controls').onclick = () => showScreen('controls');
$('btn-pause-settings').onclick = () => showScreen('settings');
$('slots').innerHTML = GUNS.map((g, i) => `<span data-i="${i}">${g.key} ${g.melee ? 'BLADE' : g.name.split(' ')[0]}</span>`).join('');

// ------------------------------------------------------------------ game flow
let creditsPending = false, creditsShown = false, creditsTimer = null;
function queueCredits() {
  if (!creditsShown) creditsPending = true;
}
function updateCredits() {
  // A co-op world keeps running. Clear its small credit strip on leaving play.
  if (creditsTimer !== null && G.online && (G.mode !== 'playing' || G.down || G.waiting)) finishCredits();
  if (!creditsPending || G.mode !== 'playing' || G.down || G.waiting || document.hidden) return;
  creditsPending = false;
  creditsShown = true;
  if (!G.online) {
    G.mode = 'credits';
    G.mouseDown = G.adsHeld = false;
    for (const k in keys) keys[k] = false;
    hands.reset();
    showHud(false);
  }
  $('end-credits').classList.toggle('compact', !!G.online);
  $('end-credits').classList.remove('hidden');
  score.show('credits');
  creditsTimer = setTimeout(finishCredits, 16000);
}
function finishCredits() {
  if (creditsTimer === null) return;
  clearTimeout(creditsTimer);
  creditsTimer = null;
  $('end-credits').classList.add('hidden');
  score.show(null);
  if (G.mode === 'credits') {
    G.mode = 'playing';
    showHud(true);
    if (!G.noLock && document.pointerLockElement !== canvas) pauseGame();
  }
}
function lockPointer() {
  if (G.noLock) { enterPlaying(); return; }
  const p = canvas.requestPointerLock && canvas.requestPointerLock();
  if (p && p.catch) p.catch(() => { /* handled by pointerlockerror */ });
}
function enterPlaying() {
  G.mode = 'playing';
  showScreen(null); showHud(true);
  audio.init();
  weapon.group.visible = true;
}
function startGame() { audio.init(); resetGame(); G.mode = 'starting'; lockPointer(); }
function pauseGame() {
  if (G.mode !== 'playing') return;
  hands.reset();
  G.mode = 'paused';
  G.mouseDown = false; G.adsHeld = false;
  for (const k in keys) keys[k] = false;
  showScreen('pause');
  audio.suspend();
}
function resumeGame() { audio.resume(); G.mode = 'paused'; lockPointer(); }
function toMenu() {
  audio.resetPanic();
  hands.stop();
  const online = G.online;
  multiplayer.leave();
  if (online) applyQuality(settings.quality);
  G.mode = 'menu';
  if (document.pointerLockElement) document.exitPointerLock();
  resetGame();
  weapon.group.visible = false;
  showHud(false); showScreen('menu');
  audio.suspend();
}
$('btn-play').onclick = () => {
  if (campaign.hasRecord && !confirm('Start a new game? The next waystone save will replace your previous progress.')) return;
  Object.assign(PROGRESS, { desertBossDefeated: false, biome3Unlocked: false });
  mummy.defeated = false;
  worms.restorePopulation();
  startGame();
};
$('btn-resume').onclick = resumeGame;
$('btn-restart').onclick = () => { if(G.online) return; resetGame(); G.mode = 'starting'; lockPointer(); };
$('btn-quit').onclick = toMenu;
$('btn-retry').onclick = () => { resetGame(); G.mode = 'starting'; lockPointer(); };
$('btn-death-menu').onclick = toMenu;

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (locked) { if (G.mode === 'starting' || G.mode === 'paused' || G.mode === 'inventory-return') enterPlaying(); }
  else if (G.mode === 'playing') pauseGame();
  else if (G.mode === 'starting') { G.mode = G.online ? 'paused' : 'menu'; showScreen(G.online ? 'pause' : 'menu'); }
});
document.addEventListener('pointerlockerror', () => {
  if (G.mode === 'starting') { G.mode = G.online ? 'paused' : 'menu'; showScreen(G.online ? 'pause' : 'menu'); }
  else if (G.mode === 'inventory-return') { G.mode = 'inventory'; invUI.open(); }
  else if (G.mode === 'paused') showScreen('pause');
});
addEventListener('blur', () => { if (G.mode === 'playing' && !G.noLock) pauseGame(); });
document.addEventListener('visibilitychange', () => {
  score.setHidden(document.hidden);
  if (document.hidden) {
    finishCredits();
    if (G.mode === 'playing' && !G.noLock) pauseGame();
    else audio.suspend();
  } else if (G.mode === 'playing') audio.resume();
});
// Browsers can interrupt playback on device changes or block async starts.
function recoverAudio() {
  if (G.mode === 'playing' && audio.ctx?.state !== 'running') audio.resume();
}
addEventListener('pointerdown', recoverAudio, true);
addEventListener('keydown', recoverAudio, true);

function resetGame() {
  finishCredits();
  creditsPending = creditsShown = false;
  score.show(null);
  skyWildlife.reset();
  G.desertVillage = undefined;
  nearSupply = null;
  railway.reset(); railway.replica=!!G.online; weather.reset(); suspense.reset();
  lurker.reset();
  campaign.reset(); animals.reset(); G.lastDamage = -Infinity;
  hands.stop();
  ultimates.update(Infinity);
  world.resetVoids();
  audio.resetPanic();
  player.reset({ solo: !G.online }); weapon.reset(); zombies.clear(); fx.clear(); fauna.clear(); world.clearBlood();
  zombies.hpMul = 1; zombies.spdMul = 1;
  Object.assign(G, { survive: 0, kills: 0, wave: 1, wavesCleared: 0, waveState: 'prep', prepT: CFG.firstPrep, toSpawn: 0, spawnT: 0,
    flashOn: true, battery: 100, flickT: 0, dmgFlash: 0, hbT: 0, hitT: 0, deadT: 0, supplyT: CFG.supplyEvery, mouseDown: false, adsHeld: false,
    dark: 0, eventT: 25, dogT: DOG_INTERVAL, nestT: 12, giantT: 60, ambientT: 20, lastArea: null, darkMsgT: 0 });
  for (const s of vstate) { s.populated = false; s.v.bossDead = false; }
  G.infection = 0; G.transformT = 0; G.grabbed = null; G.cause = ''; G.biome = ''; G.indoor = 0; G.acidFlash = 0;
  $('curse').hidden = true;
  $('game').style.filter = '';
  inventory.clear(); inventory.add('battery', 1);
  if (G.online) mummy.defeated = false;
  else if (mummy.defeated) inventory.grantEye();
  inventory.add('ammo', 1); inventory.add('canned', 1); inventory.add('water', 1);
  if (invUI.isOpen) invUI.close();
  hanging.clear(); npcs.clear(); mummy.unload(); dogs.clear(); worms.clear();
  nests.clear(); clearedNests.clear();

  flashlight.visible = true;
  muzzleLight.intensity = 0;
  for (const s of supplies) scene.remove(s.mesh);
  supplies.length = 0; taken.clear();
  if (!G.online) seedSupplies();
  minimap.reset();
  world.forEachLoaded((ci, cd) => { addChunkLoot(ci, cd); minimap.reveal(ci); hanging.onChunkLoad(ci, cd); registerChunkNests(ci, cd); });
  for (const st of world.desert.list) if (world.desert.built.has(st.id)) onStructLoad(st);
  if (minimap.big) minimap.toggle();
  $('banner').style.opacity = 0; $('area').style.opacity = 0;
  world.updateChunks(player.pos.x, player.pos.z, true);
}

// ------------------------------------------------------------------ input
function tryUltimate(kind) {
  if (G.mode !== 'playing' || G.transformT || (G.online && (G.down || G.waiting))) return;
  if (!mummy.defeated) return showPromptFlash('Defeat the Pharaoh to unlock spells');
  if (!G.online && kind === 'singularity' && zombies.singularities?.length) return;
  if (inventory.count('flesh') < COST) showPromptFlash('Ultimate requires 10 infected flesh');
  else if (G.online) multiplayer.action(kind);
  else {
    const cast = castUltimate(player, inventory, zombies, kind, [npcs], cultistKill);
    if (cast?.pull) world.openVoid(cast);
    if (cast) ultimates.play(cast);
  }
}
const hands = handControls(tryUltimate, () => G.mode === 'playing' && !document.hidden, lookAround);
let devConsole = null;
addEventListener('keydown', (e) => {
  if (G.mode === 'credits') {
    if (['Enter', 'Space', 'Escape'].includes(e.code)) {
      e.preventDefault();
      if (!e.repeat) finishCredits();
    }
    return;
  }
  if (devConsole?.handleKeyDown(e)) return;
  if (e.code === 'Escape' && (!$('controls').classList.contains('hidden') || !$('settings').classList.contains('hidden'))) {
    e.preventDefault();
    showScreen(G.mode === 'paused' ? 'pause' : 'menu');
    return;
  }
  if (G.mode === 'inventory') {
    if (e.code === 'Tab' || e.code === 'Escape' || e.code === 'KeyI') { e.preventDefault(); if (!e.repeat) closeInventory(); }
    else if (e.code === 'KeyG' && invUI.sel >= 0) dropFromInventory(invUI.sel, false);
    return;
  }
  if (G.mode === 'world-panel' && e.code === 'Escape' && !campaign.busy) { closeWorldPanel(); return; }
  if (G.mode !== 'playing') return;
  if (G.online && (G.down || G.waiting)) return;
  if (e.code === 'Tab' || e.code === 'KeyI') { e.preventDefault(); if (!e.repeat && !G.transformT) openInventory(); return; }
  if (e.code === 'Space' || e.code.startsWith('Control') || e.code.startsWith('Arrow')) e.preventDefault();
  if (e.repeat) { keys[e.code] = true; return; }
  keys[e.code] = true;
  switch (e.code) {
    case 'KeyK': hands.toggle(); break;
    case 'KeyQ': tryUltimate('singularity'); break;
    case 'KeyT': tryUltimate('repulsion'); break;
    case 'KeyR':
      if (weapon.gun.def.melee) break;
      if (G.online) { multiplayer.action('reload'); weapon.startReload(); break; }
      if (weapon.reserve === 0 && weapon.mag < weapon.gun.def.mag && inventory.remove('ammo', 1)) { weapon.addAmmoAll(); toast('Opened an ammo box'); }
      weapon.startReload(); break;
    case 'KeyH': useType('med'); break;
    case 'KeyF':
      if (G.battery <= 0) { audio.flashlight(); showPromptFlash('Battery dead — press B to replace'); break; }
      G.flashOn = !G.flashOn; audio.flashlight(); break;
    case 'KeyB': replaceBattery(); break;
    case 'KeyX': if (!animals.mount) player.toggleSit(); break;
    case 'KeyE': interact(); break;
    case 'KeyJ': {
      if (G.online) {
        const a=animals.near(player);
        if(a && (a.flesh!==9 || confirm('The tenth feeding will permanently kill this animal. Proceed?')))
          multiplayer.action('animal',{id:a.id,all:true});
        break;
      }
      const a = animals.near(player);
      if (a && !animals.mount && !G.transformT) inspectAnimal(a);
      break;
    }
    case 'KeyM': minimap.toggle(); break;
    case 'Digit1': weapon.switchTo(0); break;
    case 'Digit2': weapon.switchTo(1); break;
    case 'Digit3': weapon.switchTo(2); break;
    case 'Digit4': weapon.switchTo(3); break;
    case 'Digit5': weapon.switchTo(4); break;
  }
});
addEventListener('keyup', (e) => { keys[e.code] = false; });
addEventListener('mousedown', (e) => {
  if (G.mode !== 'playing' || isConsoleOpen()) return;
  if (G.chat || G.down || G.waiting) return;
  if (e.button === 0) G.mouseDown = true;
  if (e.button === 2) G.adsHeld = true;
});
addEventListener('mouseup', (e) => {
  if (e.button === 0) G.mouseDown = false;
  if (e.button === 2) G.adsHeld = false;
});
addEventListener('wheel', (e) => { if (G.mode === 'playing' && !isConsoleOpen()) weapon.cycle(e.deltaY > 0 ? 1 : -1); }, { passive: true });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('mousemove', (e) => {
  if (G.mode !== 'playing' || isConsoleOpen()) return;
  if (!G.noLock && document.pointerLockElement !== canvas) return;
  const dx = e.movementX || 0, dy = e.movementY || 0;
  if (Math.abs(dx) > 300 || Math.abs(dy) > 300) return;
  lookAround(dx, dy);
});
function lookAround(dx, dy) {
  const zoom = camera.fov / 72;
  const s = 0.0022 * settings.sens * (weapon.scoped ? zoom * 1.2 : 1 - weapon.ads * 0.45);
  player.yaw -= dx * s;
  player.pitch = clamp(player.pitch - dy * s, -1.5, 1.5);
  G.lookDX += dx; G.lookDY += dy;
}

// ------------------------------------------------------------------ flashlight battery
let promptFlash = '', promptFlashT = 0;
function showPromptFlash(t) { promptFlash = t; promptFlashT = 2; }
function replaceBattery() {
  if(G.online) return multiplayer.action('use',{index:inventory.indexOf('battery')});
  if (inventory.count('battery') <= 0) { showPromptFlash('No spare batteries — search houses and camps'); return false; }
  if (G.battery >= 99) { showPromptFlash('Battery is full'); return false; }
  inventory.remove('battery', 1); G.battery = 100; G.flashOn = true; audio.battery();
  return true;
}
const fd = new THREE.Vector3();
function updateFlashlight(dt) {
  if (devConsole?.state.ammo) G.battery = 100;
  else if (G.flashOn && G.battery > 0) G.battery = Math.max(0, G.battery - (100 / CFG.batteryLife) * dt);
  if (G.battery <= 0 && G.flashOn) { G.flashOn = false; showPromptFlash('Battery dead — press B to replace'); }
  flashlight.visible = G.flashOn;
  if (!G.flashOn) return;
  camera.getWorldDirection(fd);
  const p = camera.position;
  let d = world.rayHit(p.x, p.y, p.z, fd.x, fd.y, fd.z, 30);
  const zh = zombies.rayHit(p, fd, Math.min(d, 30));
  if (zh) d = Math.min(d, zh.t);
  if (d === Infinity) d = 30;
  const k = clamp((d - 1.5) / 12.5, 0, 1);
  let target = 34 + 125 * k * k * (3 - 2 * k);
  // a dying battery dims and flickers
  if (G.battery < 20) {
    target *= 0.35 + 0.65 * G.battery / 20;
    if (G.flickT <= 0 && Math.random() < dt * (2 + (20 - G.battery) * 0.4)) G.flickT = rand(0.04, 0.35);
  }
  if (G.flickT > 0) { G.flickT -= dt; target *= Math.random() < 0.5 ? 0.05 : 0.3; flashlight.intensity = target; return; }
  flashlight.intensity = damp(flashlight.intensity, target, 10, dt);
}

// ------------------------------------------------------------------ supplies
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
const SUP = {
  ammo: { body: new WornMaterial({ color: 0x4c5a2c, flatShading: true }), trim: new WornMaterial({ color: 0xd8b230 }), glow: 0xcfe36a },
  med: { body: new WornMaterial({ color: 0xe6e6e0, flatShading: true }), trim: new PaintedBasic({ color: 0xd32020 }), glow: 0xff5a5a },
  battery: { body: new WornMaterial({ color: 0x1a1a1a }), trim: new WornMaterial({ color: 0xe0b020 }), glow: 0x5ad8ff },
};
const glowTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const glowMats = Object.fromEntries(Object.entries(SUP).map(([k, s]) => [k, new THREE.SpriteMaterial({ map: glowTex, color: s.glow, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending })]));
// meshes for the inventory item types that do not have a hand-built model above
const itemGeo = {
  flesh: new THREE.IcosahedronGeometry(0.13, 0), canned: new THREE.CylinderGeometry(0.06, 0.06, 0.14, 10), water: new THREE.CylinderGeometry(0.05, 0.05, 0.25, 8),
  coin: new THREE.CylinderGeometry(0.06, 0.06, 0.016, 12), relic: new THREE.ConeGeometry(0.07, 0.26, 4), cloth: new THREE.BoxGeometry(0.3, 0.06, 0.22),
  bandage: new THREE.CylinderGeometry(0.07, 0.07, 0.12, 10), eye: new THREE.OctahedronGeometry(0.12), seal: new THREE.CylinderGeometry(0.12, 0.12, 0.04, 6),
};
const itemMats = {};
function itemMesh(type, g) {
  const col = type === 'flesh' ? new THREE.Color(0x7a3028) : new THREE.Color(ITEMS[type].color);
  const m = itemMats[type] || (itemMats[type] = type === 'eye' ? new PaintedBasic({ color: col }) : new WornMaterial({ color: col, flatShading: true, emissive: type === 'flesh' ? 0x1a3a08 : col.clone().multiplyScalar(0.06) }));
  if (type === 'coin') { for (let k = 0; k < 3; k++) { const c = new THREE.Mesh(itemGeo.coin, m); c.position.set(k * 0.03, k * 0.017, k * 0.02); g.add(c); } return; }
  if (type === 'flesh') { const a = new THREE.Mesh(itemGeo.flesh, m); a.scale.set(1.3, 0.7, 1); const b = new THREE.Mesh(itemGeo.flesh, m); b.scale.set(0.7, 0.6, 0.8); b.position.set(0.1, 0.02, 0.05); g.add(a, b); return; }
  const mesh = new THREE.Mesh(itemGeo[type] || itemGeo.relic, m);
  if (type === 'water' || type === 'canned') mesh.position.y = 0.04;
  if (type === 'bandage') mesh.rotation.z = Math.PI / 2;
  g.add(mesh);
}
const glowCache = {};
function glowFor(type) { return glowCache[type] || (glowCache[type] = new THREE.SpriteMaterial({ map: glowTex, color: ITEMS[type].color, transparent: true, opacity: type === 'eye' || type === 'seal' ? 0.7 : 0.35, depthWrite: false, blending: THREE.AdditiveBlending })); }
const SUP_MODEL = { ammo: 'ammo_box', med: 'medkit', battery: 'battery', canned: 'canned', water: 'water', grain: 'grain' };
function addSupply(type, x, z, y, meta) {
  const S = SUP[type] || SUP.ammo, g = new THREE.Group();
  const model = cloneBbModel(SUP_MODEL[type]);
  if (model) {
    // Share cached geometry, materials, and 64x64 atlases; skip shadow cost on ground pickups.
    model.position.y = -0.11;
    g.add(model);
  } else if (!SUP[type]) itemMesh(type, g);
  else if (type === 'battery') {
    const b = new THREE.Mesh(cylGeo, S.body); b.scale.set(0.07, 0.2, 0.07); b.rotation.z = Math.PI / 2; g.add(b);
    const t = new THREE.Mesh(cylGeo, S.trim); t.scale.set(0.071, 0.08, 0.071); t.rotation.z = Math.PI / 2; t.position.x = 0.07; g.add(t);
    const b2 = b.clone(); b2.position.z = 0.09; g.add(b2); const t2 = t.clone(); t2.position.z = 0.09; g.add(t2);
  } else {
    const body = new THREE.Mesh(boxGeo, S.body), trim = new THREE.Mesh(boxGeo, S.trim);
    if (type === 'ammo') {
      body.scale.set(0.4, 0.22, 0.26); trim.scale.set(0.41, 0.05, 0.1); trim.position.y = 0.04;
      const t2 = trim.clone(); t2.scale.set(0.08, 0.05, 0.27); t2.position.set(0.1, 0.04, 0); g.add(t2);
    } else {
      body.scale.set(0.36, 0.24, 0.2); trim.scale.set(0.06, 0.02, 0.16); trim.position.set(0, 0.12, 0);
      const t2 = trim.clone(); t2.scale.set(0.2, 0.02, 0.06); g.add(t2);
    }
    body.castShadow = true; g.add(body, trim);
  }
  const spr = new THREE.Sprite(glowMats[type] || glowFor(type)); spr.scale.set(1, 1, 1); spr.position.y = 0.25; g.add(spr);
  const base = (y ?? world.hgt(x, z)) + 0.13;
  g.position.set(x, base, z); g.rotation.y = Math.random() * 6.28;
  scene.add(g);
  supplies.push({ type, mesh: g, x, z, base, ph: Math.random() * 6, count: 1, ...meta });
}
const randType = () => { const r = Math.random(); return r < 0.5 ? 'ammo' : r < 0.78 ? 'med' : 'battery'; };
// Loot is owned by world chunks: it exists while its chunk is streamed in, and picked-up
// items stay gone (remembered by id) until the periodic respawn puts one back.
const taken = new Set(), partialLoot = new Map();
function addChunkLoot(ci, cd) {
  railway?.loadChunk(ci);
  if (G.online) return;
  const cabin = cd.props.find((p) => p.type === 'house' && p.h.cabin)?.h;
  const grainId = ci + ':cabin-grain';
  if (cabin && !taken.has(grainId)) {
    addSupply('grain', cabin.x, cabin.z, cabin.y, { id: grainId, ci, count: partialLoot.get(grainId) ?? 4 });
  }
  cd.loot.forEach((s, k) => { const id = ci + ':' + k; if (!taken.has(id)) addSupply(s.type, s.x, s.z, s.y, { id, ci, k, count: partialLoot.get(id) ?? s.count ?? 1 }); });
  if (ci % 3 === 0 && cd.loot[0]) {
    const s = cd.loot[0], id = ci + ':grain';
    if (!taken.has(id)) addSupply('grain', s.x + 1, s.z, s.y, { id, ci, count: partialLoot.get(id) ?? 4 });
  }
}
world.onChunkLoad = (ci, cd) => { addChunkLoot(ci, cd); minimap.reveal(ci); hanging.onChunkLoad(ci, cd); registerChunkNests(ci, cd); };
world.onChunkUnload = (ci) => {
  railway?.unloadChunk(ci);
  hanging.onChunkUnload(ci); unregisterNests(ci);
  for (let i = supplies.length - 1; i >= 0; i--) if (supplies[i].ci === ci) { scene.remove(supplies[i].mesh); supplies.splice(i, 1); }
};
function seedSupplies() {
  const hC = world.hgt(CABIN.x, CABIN.z), hP = world.hgt(CAMP.x, CAMP.z);
  for (const s of world.cabinSpots) addSupply(s.type, s.x, s.z, hC + s.y, { fixed: true });
  for (const s of world.campSpots) addSupply(s.type, s.x, s.z, hP, { fixed: true });
}
function spawnSupplyRespawn() {
  const r = Math.random();
  if (taken.size && r < 0.5) { // put a looted chunk item back
    const id = pick([...taken]); taken.delete(id);
    const [ci, k] = id.split(':').map(Number);
    if (!Number.isInteger(ci) || !Number.isInteger(k)) { taken.add(id); return; }
    const rec = world.loaded.get(ci), sp = rec && rec.cd.loot[k];
    if (isNaN(ci) || (sp && !['ammo', 'med', 'battery', 'canned', 'water'].includes(sp.type))) { taken.add(id); return; } // rare loot never respawns
    if (sp && Math.hypot(sp.x - player.pos.x, sp.z - player.pos.z) > 25) addSupply(sp.type, sp.x, sp.z, sp.y, { id, ci, k });
    else if (sp) taken.add(id);
    return;
  }
  if (r < 0.65) { // restock cabin / camp
    const hC = world.hgt(CABIN.x, CABIN.z), spots = [...world.cabinSpots, ...world.campSpots].filter((s) => Math.hypot(s.x - player.pos.x, s.z - player.pos.z) > 25 && !supplies.some((u) => Math.hypot(u.x - s.x, u.z - s.z) < 1));
    if (spots.length) { const s = pick(spots); addSupply(s.type, s.x, s.z, s.y !== undefined ? hC + s.y : undefined, { fixed: true }); return; }
  }
  if (supplies.filter((u) => !u.ci && !u.fixed).length >= CFG.maxSupplies) return;
  const sp = world.findSpot(player.pos.x, player.pos.z, 25, 85, player.yaw);
  if (sp) addSupply(randType(), sp.x, sp.z);
}
function openWorldPanel() {
  G.mode = 'world-panel'; G.mouseDown = G.adsHeld = false;
  for (const key in keys) keys[key] = false;
  panel.hidden = false;
  if (document.pointerLockElement) document.exitPointerLock();
}
function closeWorldPanel() {
  panel.hidden = true;
  G.mode = 'paused'; showScreen('pause'); lockPointer();
}
function mountAnimal(animal) {
  if (animals.ride(animal, player)) return true;
  toast('There is no room to mount here');
  return false;
}
function inspectAnimal(animal) {
  openWorldPanel();
  companions.show(animal, closeWorldPanel, (a) => {
    mountAnimal(a);
    closeWorldPanel();
  });
}
let nearSupply = null;
function interact() {
  if(G.online) {
    if(multiplayer.reviveNear()) return;
    if(animals.mount) return multiplayer.action('animal',{id:animals.mount.id});
    if(nearSupply) return multiplayer.action('pickup',{id:nearSupply.id});
    if(railway.doorNear(player.pos)) return multiplayer.action('door');
    const stone=campaign.stones.near(player);
    if(stone) {
      multiplayer.action('stone');
      if(campaign.stones.active.has(stone.id)) {
        openWorldPanel();
        campaign.travelMenu(stone);
      }
      return;
    }
    const a=animals.near(player);
    if(a) return multiplayer.action('animal',{id:a.id});
    const person=desertLife.nearby(player.pos);
    if(person) talkToVillager(person);
    return;
  }
  if (G.transformT) return;
  if (animals.mount) { animals.dismount(player); return; }
  if (!nearSupply) {
    const coach = railway.doorNear(player.pos);
    if (coach) { railway.wake(coach); return; }
    const stone = campaign.stones.near(player);
    if (stone) { campaign.interact(stone); return; }
    const person = desertLife.nearby(player.pos);
    if (person) { talkToVillager(person); return; }
    const a = animals.near(player);
    if (a && a === animals.companion) mountAnimal(a);
    else if (a) inspectAnimal(a);
    return;
  }
  const s = nearSupply, n = s.count || 1;
  const left = inventory.add(s.type, n);
  if (left === n) { toast('Inventory full'); audio.empty(); return; }
  audio.pickup();
  toast(`+${n - left} ${ITEMS[s.type].name}`);
  if (left > 0) { s.count = left; if (s.id) partialLoot.set(s.id, left); return; }
  if (s.id) { taken.add(s.id); partialLoot.delete(s.id); }
  scene.remove(s.mesh);
  supplies.splice(supplies.indexOf(s), 1);
  nearSupply = null;
}

function talkToVillager(person) {
  openWorldPanel();
  const name = document.createElement('h2');
  name.textContent = person.name;
  const dialog = person.lines.map((line) => {
    const p = document.createElement('p'); p.textContent = line; return p;
  });
  const close = document.createElement('button'); close.textContent = 'Return'; close.onclick = closeWorldPanel;
  panel.replaceChildren(name, ...dialog, close);
}

// ------------------------------------------------------------------ waves
const waveCount = (n) => Math.min(8, 1 + Math.floor(n / 2));
function showBanner(text, sub = '', ms = 2800) {
  const b = $('banner');
  b.innerHTML = text + (sub ? `<small>${sub}</small>` : '');
  b.style.opacity = 1; G.bannerT = ms / 1000;
}
function showArea(text, sub = '') {
  const a = $('area');
  a.innerHTML = text + (sub ? `<small>${sub}</small>` : '');
  a.style.opacity = 1; G.areaT = 3.5;
}
function startWave() {
  G.waveState = 'active';
  G.toSpawn = waveCount(G.wave);
  G.spawnT = 0;
  zombies.hpMul = 1 + Math.max(0, G.wave - 5) * 0.06;
  zombies.spdMul = 1 + Math.min(0.25, Math.max(0, G.wave - 5) * 0.03);
  showBanner('WAVE ' + G.wave, G.wave >= 4 ? 'sprinters among them' : G.wave >= 3 ? 'runners incoming' : 'they are coming');
  audio.waveStart();
}
function spawnOne() {
  const sp = world.findSpot(player.pos.x, player.pos.z, 45, 78, player.yaw);
  if (!sp) return false;
  if (world.desertWeight(sp.x, sp.z) > 0.5) { const e = zombies.spawnBuried(rollType(), sp.x, sp.z, 'wave', 999); zombies.emerge(e); }
  else zombies.spawn(forestType(rollType(), sp), sp.x, sp.z, 'wave');
  return true;
}
function updateWaves(dt) {
  if (G.waveState === 'prep') { G.prepT -= dt; if (G.prepT <= 0) startWave(); return; }
  const max = QUALITY[settings.quality].maxZ, alive = zombies.aliveCount();
  G.spawnT -= dt;
  if (G.toSpawn > 0 && alive < max && G.spawnT <= 0 && G.indoor < 0.5) { if (spawnOne()) { G.toSpawn--; G.spawnT = 4; } }
  // The last spawn can change the count in this same frame.
  if (G.toSpawn === 0 && zombies.aliveCount() === 0) {
    G.wavesCleared++; G.wave++;
    G.waveState = 'prep'; G.prepT = CFG.prepTime;
    showBanner('WAVE CLEARED', 'catch your breath');
    const sp = world.findSpot(player.pos.x, player.pos.z, 8, 22);
    if (sp) { addSupply('ammo', sp.x, sp.z); const s2 = world.findSpot(player.pos.x, player.pos.z, 8, 22); if (s2) addSupply(Math.random() < 0.5 ? 'med' : 'battery', s2.x, s2.z); }
  }
}

// ------------------------------------------------------------------ villages, roamers, suspense
function updateVillages() {
  const px = player.pos.x, pz = player.pos.z;
  let inArea = null;
  for (const s of vstate) {
    const v = s.v, d = Math.hypot(px - v.x, pz - v.z);
    if (d < 45) inArea = v;
    if (!s.populated && d < 170) {
      s.populated = true;
      const spot = v.corpses[Math.floor(Math.random() * v.corpses.length)];
      if (spot) zombies.spawnDormant(spot.x + rand(-1.5, 1.5), spot.z + rand(-1.5, 1.5), 'village').village = v;
      {
        const a = Math.random() * 6.28, r = rand(4, 24), e = zombies.spawn(Math.random() < 0.3 ? 'runner' : 'walker', v.x + Math.cos(a) * r, v.z + Math.sin(a) * r, 'village');
        e.village = v; e.home = v; e.homeR = 30;
      }
      if (v.boss && !v.bossDead) { const e = zombies.spawn('brute', v.x + 6, v.z + 4, 'boss'); e.village = v; e.home = v; e.homeR = 32; e.state = 'wander'; zombies.pickWander(e); }
    } else if (s.populated && d > 330) {
      s.populated = false;
      for (const e of zombies.list.slice()) if (e.village === v && !e.dead) zombies.remove(e);
    }
  }
  if (inArea && G.lastArea !== inArea) { showArea(inArea.name, inArea.boss && !inArea.bossDead ? 'something heavy is walking here' : 'abandoned village'); audio.scream({ x: inArea.x + 40, y: 5, z: inArea.z - 30 }); }
  G.lastArea = inArea;
}
function updateAmbient(dt) {
  G.ambientT -= dt;
  if (G.ambientT > 0) return;
  G.ambientT = 25;
  const px = player.pos.x, pz = player.pos.z;
  for (const e of zombies.list.slice()) if (e.tag === 'ambient' && !e.dead && e.dist > 180) zombies.remove(e);
  const want = Math.min(QUALITY[settings.quality].ambient, Math.round(1 + G.dark * 6 + Math.min(1, Math.hypot(px - SPAWN.x, pz - SPAWN.z) / 200) * 2));
  if (zombies.count('ambient') < want) {
    const sp = world.findSpot(px, pz, 60, 120, player.yaw);
    if (sp && G.indoor < 0.5) { const e = zombies.spawn(forestType(rollType(G.dark * 0.15), sp), sp.x, sp.z, 'ambient', world.desertWeight(sp.x, sp.z) > 0.5); e.state = 'wander'; zombies.pickWander(e); }
  }
}
const DARKC = new THREE.Color(0x020306);
const ritualFog = new THREE.Color(0x661c18);
const ritualHemi = new THREE.Color(0xe06a52);
const ritualMoon = new THREE.Color(0xff6643);
const ATM = {};
let bigStars = null, sandFx = null;
function initDesertSky() {
  // a dense, cheap star field for the clear desert night (one Points draw call)
  const n = 1500, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = Math.random() * Math.PI * 2, v = Math.acos(Math.random() * 0.96 + 0.04), r = 350;
    pos[i * 3] = r * Math.sin(v) * Math.cos(u); pos[i * 3 + 1] = r * Math.cos(v); pos[i * 3 + 2] = r * Math.sin(v) * Math.sin(u);
    const b = 0.18 + Math.random() * 0.58, w = Math.random();
    col[i * 3] = b * (w > 0.9 ? 1 : 0.85); col[i * 3 + 1] = b * 0.9; col[i * 3 + 2] = b * (w < 0.2 ? 0.75 : 1);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  bigStars = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.15, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  bigStars.renderOrder = -3;
  world.sky.add(bigStars);
  // sand drifting on the wind
  const m = 860, sp = new Float32Array(m * 3);
  const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  sandFx = new THREE.Points(g2, new THREE.PointsMaterial({ color: 0xd8c098, size: 0.05, transparent: true, opacity: 0, depthWrite: false }));
  sandFx.material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec2 dab = gl_PointCoord - .5;
      dab.y += dab.x*.4;
      diffuseColor.a *= 1. - smoothstep(.11,.5,length(dab*vec2(1.,1.7)));
      #include <opaque_fragment>
    `);
  };
  sandFx.frustumCulled = false; sandFx.userData.n = m; sandFx.userData.init = false; scene.add(sandFx);
}
function updateSand(dt, k) {
  const storm = weather.sand;
  sandFx.material.opacity = Math.min(0.9, k * 0.22 + storm * 0.78);
  sandFx.material.size = 0.05 + storm * 0.13;
  sandFx.visible = k > 0.03;
  if (!sandFx.visible) return;
  const a = sandFx.geometry.attributes.position, p = player.pos;
  const limit = settings.quality === 'low' ? 410 : settings.quality === 'medium' ? 620 : sandFx.userData.n;
  const n = Math.round(210 + (limit - 210) * storm);
  const terrainSlice = (sandFx.userData.terrainSlice = ((sandFx.userData.terrainSlice ?? 0) + 1) % 4);
  sandFx.geometry.setDrawRange(0, n);
  for (let i = 0; i < n; i++) {
    let x = a.array[i * 3], y = a.array[i * 3 + 1], z = a.array[i * 3 + 2];
    if (!sandFx.userData.init || i >= (sandFx.userData.lastCount || 0) || Math.abs(x - p.x) > 22 || Math.abs(z - p.z) > 22) {
      x = p.x + rand(-22, 22); z = p.z + rand(-22, 22); y = world.hgt(x, z) + rand(0, 2.5 + 3 * storm);
    }
    x += (5 + storm * 17 + Math.sin(i) * 1.5) * dt; z += (1.5 - storm * 5 + Math.cos(i * 1.3)) * dt;
    y += Math.sin(G.T * 2 + i) * (0.3 + storm) * dt;
    if (i % 4 === terrainSlice) {
      const gy = world.hgt(x, z);
      if (y < gy + 0.05) y = gy + 0.05;
      else if (y > gy + 3.2 + storm * 3.5) y = gy + 2.8;
    }
    a.array[i * 3] = x; a.array[i * 3 + 1] = y; a.array[i * 3 + 2] = z;
  }
  sandFx.userData.init = true;
  sandFx.userData.lastCount = n;
  a.needsUpdate = true;
}
const duskHaze = new THREE.Color(0x755668);
const wasteHaze = new THREE.Color(0x694688);
const wasteAmbient = new THREE.Color(0xb094ee);
const wasteLight = new THREE.Color(0xffbd6c);
function updateAtmosphere(dt) {
  if (!bigStars) initDesertSky();
  const q = QUALITY[settings.quality], px = player.pos.x, pz = player.pos.z;
  const inside = world.desert.inside;
  G.indoor = damp(G.indoor, inside ? inside.k : 0, 3, dt);
  const A = world.atmosphereAt(px, pz, G.indoor, ATM);   // blended biome atmosphere config
  let campDistance = Infinity;
  for (const cp of DESERT_PLAN.camps) campDistance = Math.min(campDistance, Math.hypot(cp.x-px,cp.z-pz));
  const cult = 1-THREE.MathUtils.smoothstep(campDistance,17,46);
  world.cultSky.value = cult;
  const ritual = 1-THREE.MathUtils.smoothstep(campDistance,6,18);
  world.ritual.value = ritual;
  const waste = A.weights.wasteland;
  world.hemi.color.setHex(0x7a9ae0).lerp(wasteAmbient,waste).lerp(ritualHemi,cult);
  world.moon.color.setHex(0xb4caff).lerp(wasteLight,waste).lerp(ritualMoon,cult);
  G.ringW = A.weights.hanging; G.desertW = A.weights.desert;
  const timeOv = devConsole?.state.timeOverride;
  const target = timeOv !== null && timeOv !== undefined ? timeOv : world.darkness(px, pz) * A.darkSectors;
  G.dark = timeOv !== null && timeOv !== undefined ? timeOv : damp(G.dark, target, 0.7, dt);
  const k = G.dark;
  world.hemi.intensity = A.hemi * lerp(1, 0.045, k);
  world.moon.intensity = A.moon * lerp(1, 0.02, k) * (1 - 0.38 * world.canopyCover(player.pos.x, player.pos.z));
  const far = Math.min(330, q.fog * A.fogFarMul);
  scene.fog.far = lerp(far, 22, k);
  scene.fog.near = lerp(A.fogNear, 0.5, k);
  scene.fog.color.set(A.fogColor).lerp(DARKC, k);
  scene.fog.color.lerp(duskHaze, G.desertW*(1-G.indoor)*(1-k)*.84);
  scene.fog.color.lerp(wasteHaze, .38*waste*(1-G.indoor)*(1-k)*(1-G.ringW));
  scene.background.copy(scene.fog.color);
  world.domeMat.color.setScalar((1 - 0.92 * k) * (1 - G.indoor));
  world.starMat.opacity = A.stars * (1 - k) * (1 - G.indoor);
  bigStars.material.opacity = A.bigStars * (1 - k) * (1 - G.indoor);
  world.moonMat.opacity = (1 - k) * (1 - G.indoor);
  world.wasteSky.value = A.weights.wasteland;
  world.redMoonMat.opacity = world.moonMat.opacity * (1 - waste);
  if (cult > 0) {
    scene.fog.color.lerp(ritualFog,cult);
    scene.fog.near = lerp(scene.fog.near,2,cult);
    scene.fog.far = lerp(scene.fog.far,39-10*ritual,cult);
    world.hemi.intensity *= 1-.46*cult-.35*ritual;
    world.moon.intensity *= 1-.58*cult-.31*ritual;
    for (const mat of [world.starMat,bigStars.material,world.moonMat,world.redMoonMat]) mat.opacity *= 1-cult;
  }
  world.redMoon.intensity = 0.4 * (A.moon / 2) * (1 - k) * (1 - G.indoor);
  world.sky.children[2].scale.set(70 * A.moonScale, 70 * A.moonScale, 1);
  renderer.toneMappingExposure = A.exposure;
  weather.applyAtmosphere(scene, world, bigStars.material);
  if (G.online && G.sky?.red) world.redMoon.intensity *= 3;
  if (mummy.inChamber(player)) {
    const final = mummy.m.phase === 2;
    world.hemi.intensity += final ? 2.6 : 1.35;
    scene.fog.far = Math.max(scene.fog.far, 75);
  }
  if (railway.shelter(px, pz)) {
    world.hemi.intensity *= 0.53;
    world.moon.intensity *= 0.22;
    world.redMoon.intensity *= 0.28;
  }
  world.setRainTint(weather.rain);
  world.viewDist = clamp(Math.round(scene.fog.far / 20) * 20, 40, 330);
  zombies.farDist = Math.max(40, scene.fog.far);
  world.mistCount = Math.min(30, Math.round(q.mist * A.mist * (1 + weather.rain * 0.55) + 28*cult));
  const desert = A.weights.desert;
  const river = clamp((32 - riverDist(px, pz)) / 23, 0, 1) * (1 - desert) * (G.weatherShelter ? 0.18 : 1);
  audio.setDark(k);
  audio.setOutdoorAmbience(A.wind * (G.weatherShelter ? 0.23 : 1), river, desert * (G.weatherShelter ? 0 : 1));
  updateSand(dt, G.weatherShelter ? 0 : Math.max(A.sand*(1-cult), weather.sand));
  // announce biome changes
  const b = world.dominantBiome(px, pz);
  if (b.id !== G.biome) {
    if (G.biome) showArea(b.name, b.id === 'desert' ? 'the sand remembers every step' : b.id === 'hanging' ? 'do not look up' : b.id === 'wasteland' ? 'the cities are still occupied' : 'the forest remembers');
    G.biome = b.id;
  }
  G.darkMsgT -= dt;
  if (k > 0.45 && G.darkMsgT <= 0 && !G.lastArea) { showArea('', 'it is too dark here… stay close to your light'); G.darkMsgT = 90; }
}

// ------------------------------------------------------------------ player damage / death
function damagePlayer(dmg, kind = 'zombie') {
  if (G.online) return;
  if (G.mode !== 'playing' || G.transformT) return;
  if (devConsole?.state.god) { player.health = PCFG.maxHealth; return; }
  G.cause = { toxic: 'Poisoned by toxic water', worm: 'Devoured by a sand worm', dog: 'Mauled by infected dogs', acid: 'Dissolved by acid', mummy: 'Torn apart by the Ancient Mummy', slam: 'Crushed by the Ancient Mummy', grab: 'Strangled by bandages', bandage: 'Lashed by the Ancient Mummy', cultist: 'Sacrificed by cultists', cultistMagic: 'Struck down by cultist magic' }[kind] || 'Killed by the dead';
  G.lastDamage = G.survive;
  if (animals.mount && ['worm', 'dog', 'acid'].includes(kind)) damageCompanion(dmg * 0.75);
  if (kind === 'acid' || kind === 'toxic') G.acidFlash = 1;
  player.health -= dmg;
  G.dmgFlash = Math.min(1.4, dmg / 14);
  audio.hurt();
  player.pitch += (Math.random() - 0.3) * 0.03 * (dmg / 14); player.yaw += (Math.random() - 0.5) * 0.04 * (dmg / 14);
  if (player.health <= 0) { player.health = 0; die(); }
}
function die(cause) {
  muzzleLight.intensity = 0;
  lurker.reset();
  audio.resetPanic();
  hands.stop();
  if (cause) G.cause = cause;
  G.mode = 'dead'; G.deadT = 0; G.grabbed = null;
  if (invUI.isOpen) invUI.close();
  G.mouseDown = false; G.adsHeld = false;
  audio.playerDie();
  if (document.pointerLockElement) document.exitPointerLock();
}

// ------------------------------------------------------------------ HUD
const hudCache = {};
function setText(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; $(id).textContent = v; } }
function updateHud(dt) {
  setText('h-wave', String(G.wave));
  setText('h-left', String(G.waveState === 'active' ? G.toSpawn + zombies.aliveCount() : 0));
  setText('h-kills', String(G.kills));
  setText('h-time', fmtTime(G.survive));
  $('b-health').style.width = player.health + '%';
  setText('t-health', String(Math.ceil(player.health)));
  $('b-stam').style.width = player.stamina + '%';
  $('b-stam').style.opacity = player.exhausted ? 0.45 : 1;
  $('b-batt').style.width = G.battery + '%';
  $('b-batt').classList.toggle('low', G.battery < 20);
  setText('t-batt', String(Math.ceil(G.battery)));
  setText('t-spares', String(inventory.count('battery'))); setText('t-meds', String(inventory.count('med')));
  const flesh = inventory.count('flesh');
  $('ultimate').hidden = !mummy.defeated;
  setText('eye-power', '[Q] SINGULARITY');
  setText('ult-charge', flesh === Infinity ? '∞ READY' : flesh >= COST ? 'READY' : flesh + '/' + COST);
  $('ultimate').classList.toggle('ready', flesh >= COST);
  {
    const inf = G.infection;
    if (hudCache.inf !== inf) {
      hudCache.inf = inf;
      document.querySelectorAll('#infect .seg').forEach((el, i) => { el.className = 'seg' + (i < inf ? ' on s' + inf : ''); });
      $('infect').classList.toggle('show', inf > 0);
      $('infect-tip').textContent = inf ? `+${inf * 30}% speed · +${inf * 30}% damage` + (` · stamina drain x${(1 + 0.35 * inf).toFixed(2)}${inf >= 2 ? ' · passive drain' : ''}`) + (inf >= 5 ? ' · CRITICAL: one more piece is fatal' : '') : '';
    }
    $('infectvig').style.opacity = G.transformT ? $('infectvig').style.opacity : inf >= 4 ? (inf === 4 ? 0.35 : 0.6) + Math.sin(G.T * 2) * 0.1 : 0;
    if (G.toastT > 0) { G.toastT -= dt; if (G.toastT <= 0) $('toast').classList.remove('show'); }
    G.acidFlash = Math.max(0, (G.acidFlash || 0) - dt * 1.2);
    $('acidvig').style.opacity = G.acidFlash;
  }

  const melee = weapon.gun.def.melee;
  $('ammo').classList.toggle('melee', !!melee);
  setText('a-mag', melee ? 'MELEE' : String(weapon.mag)); setText('a-res', String(weapon.reserve));
  setText('wname', weapon.gun.def.name);
  if (hudCache.slot !== weapon.cur) { hudCache.slot = weapon.cur; document.querySelectorAll('#slots span').forEach((s) => s.classList.toggle('on', +s.dataset.i === weapon.cur)); }
  $('ammo').classList.toggle('low', !melee && weapon.mag <= Math.ceil(weapon.gun.def.mag / 6));
  let h = '';
  if (weapon.reloading) h = 'RELOADING'; else if (weapon.mag === 0 && weapon.reserve === 0) h = 'NO AMMO'; else if (weapon.mag <= Math.ceil(weapon.gun.def.mag / 6) && weapon.reserve > 0) h = 'RELOAD [R]';
  if (melee) h = 'LMB · SLASH';
  setText('a-hint', h); $('a-hint').classList.toggle('show', !!h);
  setText('fl-state', G.battery <= 0 ? 'DEAD' : G.flashOn ? 'ON' : 'OFF');
  const wz = worms.zoneAt(player.pos.x, player.pos.z);
  setText('posture', (wz && !wz.dead ? 'TREMOR ' + Math.min(100, Math.round((wz.meter / 30) * 100)) + '% · WORMS ' + worms.remaining(wz) + '  ' : '') + (player.inToxicWater ? 'TOXIC WATER' : player.sitting ? 'SITTING' : player.crouching ? 'CROUCHING' : player.inWater ? 'WADING' : ''));
  $('crosshair').classList.toggle('ads', weapon.ads > 0.6);
  $('scope').classList.toggle('on', !!weapon.scoped);
  setText('prepbar', G.waveState === 'prep' ? `WAVE ${G.wave} BEGINS IN ${Math.max(0, Math.ceil(G.prepT))}` : '');
  let p = '';
  const animal = animals.near(player), stone = campaign.stones.near(player);
  const railDoor = railway.doorNear(player.pos);
  const person = desertLife.nearby(player.pos);
  companions.update();
  if (animals.mount) p = '<kbd>E</kbd> Dismount';
  else if (nearSupply) {
    p = `<kbd>E</kbd> Pick up ${ITEMS[nearSupply.type].name}${nearSupply.count > 1 ? ' x' + nearSupply.count : ''}`;
    if (animal) p += ' · <kbd>J</kbd> Inspect animal';
  } else if (railDoor) p = '<kbd>E</kbd> Rattle the coach door';
  else if (stone) p = campaign.stones.active.has(stone.id) ? '<kbd>E</kbd> Use Waystone' : '<kbd>E</kbd> Awaken Waystone';
  else if (person) p = '<kbd>E</kbd> Talk to ' + person.name;
  else if (animal) p = animal === animals.companion ? '<kbd>E</kbd> Mount · <kbd>J</kbd> Manage companion' : '<kbd>E</kbd> Inspect animal';
  else if (promptFlashT > 0) p = promptFlash;
  else if (G.battery <= 0 && inventory.count('battery') > 0) p = '<kbd>B</kbd> Replace dead battery';
  else if (G.grabbed) p = 'GRABBED!';
  if(G.online) {
    if(animal && !nearSupply && !animals.mount) p = '<kbd>E</kbd> Feed / ride · <kbd>J</kbd> Feed flesh · Trust '+animal.trust+'%';
    if(multiplayer.reviveNear()) p = 'Hold <kbd>E</kbd> to revive';
    if(G.down) p = 'Downed · '+Math.ceil(G.down)+'s · Revive '+Math.floor(G.revive/3*100)+'%';
  }
  promptFlashT -= dt;
  const pe = $('prompt');
  if (hudCache.prompt !== p) { hudCache.prompt = p; pe.innerHTML = p; pe.classList.toggle('show', !!p); }
  // boss bar
  const boss = zombies.boss();
  const showBoss = boss && boss.dist < 55 && (boss.state === 'chase' || boss.state === 'attack' || boss.dist < 30);
  const showMummy = mummy.active && Math.hypot(mummy.m.x - player.pos.x, mummy.m.z - player.pos.z) < 70;
  $('bossbar').style.display = showBoss || showMummy ? 'block' : 'none';
  setText('bossname', showMummy ? (mummy.m.phase === 1 ? `I - THE THREE SENTINELS (${mummy.actors.filter(a => a.m.hp > 0).length} LEFT)` : 'II - THE PHARAOH') : 'THE BUTCHER');
  if (showMummy) $('b-boss').style.width = mummy.hpFrac * 100 + '%';
  else if (showBoss) $('b-boss').style.width = (boss.hp / boss.maxHp) * 100 + '%';
  if (G.hitT > 0) { G.hitT -= dt; if (G.hitT <= 0) $('hitmarker').className = ''; }
  if (G.bannerT > 0) { G.bannerT -= dt; if (G.bannerT <= 0) $('banner').style.opacity = 0; }
  if (G.areaT > 0) { G.areaT -= dt; if (G.areaT <= 0) $('area').style.opacity = 0; }
  G.dmgFlash = Math.max(0, G.dmgFlash - dt * 1.5);
  $('vignette').style.opacity = Math.min(1, G.dmgFlash);
  const low = player.health < 35 && G.mode === 'playing' ? (1 - player.health / 35) : 0;
  $('lowhp').style.opacity = low ? (0.35 + 0.35 * Math.sin(G.T * (4 + low * 4))) * low + low * 0.25 : 0;
  if (low > 0) { G.hbT -= dt; if (G.hbT <= 0) { audio.heartbeat(); G.hbT = lerp(0.45, 1.0, 1 - low); } }
  minimap.draw(player.pos, player.yaw, zombies.list, supplies);
}

// ------------------------------------------------------------------ phase 2: loot, targets, nests, structures
function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('show'); G.toastT = 2.2; }
/** persistent world loot (zombie drops, player drops, boss loot): survives chunk unloading */
function dropItem(type, n, x, z, y) {
  addSupply(type, x, z, y, { persist: true, count: n });
  const pers = supplies.filter((s) => s.persist);
  if (pers.length > 150) { const s = pers[0]; scene.remove(s.mesh); supplies.splice(supplies.indexOf(s), 1); }
}
function extraRay(o, d, maxT) {
  let best = hitFlight(o,d,maxT,G.survive,world,skyWildlife.deaths), src = null;
  for (const s of [hanging, npcs, mummy, dogs, worms, animals]) { const h = s.rayHit(o, d, best ? best.t : maxT); if (h && h.t < (best ? best.t : maxT)) { best = h; src = s; } }
  if (!best) return null;
  best.color = src === hanging || src === dogs ? 0x3a5a10 : src === mummy || src === worms ? 0xc8b890 : 0x7a0c0c;
  const apply = best.apply;
  best.apply = (dmg, hp) => {
    if (best.mummy && player.poison > 0) return { killed: false };
    const r = apply(dmg);
    if (r.killed && r.kind === 'cultist') cultistKill(hp);
    return r;
  };
  return best;
}
function cultistKill(pos) {
  G.kills++;
  if (Math.random() < 0.6) dropItem(Math.random() < 0.5 ? 'cloth' : 'coin', 1 + Math.floor(Math.random() * 2), pos.x, pos.z);
}
hanging.onPlayerHit = (dmg, kind) => damagePlayer(dmg, kind);
hanging.onKill = (e) => { G.kills++; if (Math.random() < 0.35) dropItem('ammo', 1, e.x + 2.3 * Math.cos(e.g.rotation.y), e.z - 2.3 * Math.sin(e.g.rotation.y)); };
npcs.onPlayerHit = (dmg, kind) => damagePlayer(dmg, kind);
mummy.onMagic = f => {
  ultimates.play(f, f.age);
  if (Math.hypot(player.pos.x - f.x, player.pos.z - f.z) < f.radius)
    showPromptFlash(f.sentinel ? 'Sentinel pull' : 'Singularity! Move away from the centre');
};
mummy.onPhase = () => showBanner('THE PHARAOH RISES', 'Escape the vortex before it collapses');
mummy.onPlayerHit = (dmg, kind) => {
  if (mummy.m.phase === 2 && kind === 'bandage') mummy.poison(player);
  damagePlayer(dmg, kind);
};
dogs.onPlayerHit = (dmg, kind) => damagePlayer(dmg, kind);
dogs.onKill = (d) => { G.kills++; dropItem('flesh', 1, d.x, d.z); };
worms.onPlayerHit = (dmg, kind) => damagePlayer(dmg, kind);
worms.onShake = (k) => { G.shake = Math.max(G.shake, k); };
worms.onHunt = () => { toast('The ground trembles…'); showArea('', 'something huge is moving under the sand — get out'); };
worms.onKill = (z, p) => {
  G.kills++;
  showBanner('THE WORM IS DEAD', z.dead ? 'the deep sands fall silent' : worms.remaining(z) + ' worms remain in this territory', 5000);
  const gy = world.hgt(p.x, p.z);
  [['relic', 2], ['coin', 15], ['ammo', 2]].forEach(([t, n], k) => dropItem(t, n, p.x + Math.cos(k * 2) * 3, p.z + Math.sin(k * 2) * 3, gy));
};
mummy.onGrab = (p) => { G.grabbed = p; };
mummy.onDefeat = (x, z) => {
  PROGRESS.desertBossDefeated = true; PROGRESS.biome3Unlocked = true;   // progression flag for the next biome
  G.kills++;
  player.poison = 0;
  inventory.grantEye();
  queueCredits();
  const F = world.desert.great.F;
  const items = [['seal', 1], ['bandage', 5], ['relic', 2], ['coin', 12], ['ammo', 2], ['med', 1]];
  items.forEach(([t, n], k) => { const a = (k / items.length) * Math.PI * 2; dropItem(t, n, x + Math.cos(a) * 2.4, z + Math.sin(a) * 2.4, F); });
};

// sand zombie nests: hidden zombies under the sand, cleared ones never come back this session
const nests = new Map(), clearedNests = new Set();
function regNest(id, x, z, owner) { if (!clearedNests.has(id) && !nests.has(id)) nests.set(id, { id, x, z, owner, e: null }); }
function registerChunkNests(ci, cd) { cd.nests.forEach((n, k) => regNest(ci + ':n' + k, n.x, n.z, ci)); }
function unregisterNests(owner) { for (const [id, n] of nests) if (n.owner === owner) { if (n.e && n.e.state === 'buried') zombies.remove(n.e); nests.delete(id); } }
function updateNests(dt) {
  G.nestT -= dt; if (G.nestT > 0) return; G.nestT = 12;
  const px = player.pos.x, pz = player.pos.z;
  for (const e of zombies.list.slice()) if (e.tag === 'sand' && !e.dead && e.dist > 220) { const n = nests.get(e.nestId); if (n) n.e = null; zombies.remove(e); }
  let sand = zombies.count('sand');
  for (const n of nests.values()) {
    if (n.e) { if (!zombies.list.includes(n.e)) n.e = null; continue; }
    if (sand >= 2) break;
    if (Math.hypot(n.x - px, n.z - pz) < 55) { n.e = zombies.spawnBuried(rollType(0.1), n.x, n.z, 'sand', rand(10, 15)); n.e.nestId = n.id; sand++; break; }
  }
}
// desert structures stream their loot / nests / NPCs / boss in and out
function onStructLoad(st) {
  if (G.online) { if(st.kind==='great') mummy.build(st); return; }
  const D = world.desert;
  const add = (list, toW) => list.forEach((l, k) => { const id = 's:' + st.id + ':' + k; if (taken.has(id)) return; const [x, z, y] = toW(l); addSupply(l.type, x, z, y, { id, sid: st.id, count: partialLoot.get(id) ?? l.count ?? 1 }); });
  if (st.kind === 'great') {
    add(st.loot, (l) => [st.x + l.lx, st.z + l.lz, st.F]);
    st.nests.forEach((n, k) => regNest('s:' + st.id + ':n' + k, st.x + n.lx, st.z + n.lz, st.id));
    mummy.build(st);
  } else if (st.kind === 'small') {
    add(st.loot, (l) => { const [x, z] = D.worldPos(st, l.lx, l.lz); return [x, z, st.F]; });
    st.nests.forEach((n, k) => { const [x, z] = D.worldPos(st, n.lx, n.lz); regNest('s:' + st.id + ':n' + k, x, z, st.id); });
  } else if (st.kind === 'camp') {
    add(st.loot, (l) => [l.wx, l.wz, world.hgt(l.wx, l.wz)]);
    const feed = st.loot[0], id = 's:' + st.id + ':grain';
    if (feed && !taken.has(id)) addSupply('grain', feed.wx + 1, feed.wz, undefined, { id, sid: st.id, count: partialLoot.get(id) ?? 5 });
    npcs.loadCamp(st);
  }
}
function onStructUnload(st) {
  for (let i = supplies.length - 1; i >= 0; i--) if (supplies[i].sid === st.id) { scene.remove(supplies[i].mesh); supplies.splice(i, 1); }
  unregisterNests(st.id);
  if (st.kind === 'camp') npcs.unloadCamp(st.id);
  if (st.kind === 'great') mummy.unload();
}
world.desert.onLoad = onStructLoad; world.desert.onUnload = onStructUnload;

// infected dog packs in the desert, giant dead in the forest, worm territory warnings
function updateDesertLife(dt) {
  const px = player.pos.x, pz = player.pos.z;
  G.dogT -= dt;
  if (G.dogT <= 0) {
    G.dogT = DOG_INTERVAL;
    const sp = !dogs.count() && findDogPack(world, DESERT_PLAN.camps, [player]);
    if (sp) dogs.spawnPack(sp.x, sp.z, sp.size, sp.zone);
  }
  G.giantT -= dt;
  if (G.giantT <= 0) {
    G.giantT = 60;
    for (const e of zombies.list.slice()) if (e.tag === 'giant' && !e.dead && e.dist > 260) zombies.remove(e);
    if ((G.desertW || 0) < 0.2 && (G.ringW || 0) < 0.3 && G.indoor < 0.5 && zombies.count('giant') < 1 && Math.random() < 0.6) {
      const sp = world.findSpot(px, pz, 70, 110, player.yaw);
      if (sp) { const e = zombies.spawn('giant', sp.x, sp.z, 'giant'); e.state = 'wander'; zombies.pickWander(e); }
    }
  }
  // the ground shakes under the giants' feet
  for (const e of zombies.list) if (e.giant && !e.dead && e.dist < 30 && e.curSpeed > 0.3) G.shake = Math.max(G.shake, 0.18 * (1 - e.dist / 30));
  const wz = worms.zoneAt(px, pz);
  if (wz !== G.wormZone) { if (wz && !wz.dead) showArea('DEEP SANDS', 'they hunt by vibration — keep low, keep still, keep quiet'); G.wormZone = wz; }
}

// ------------------------------------------------------------------ inventory actions
function useAt(i) { const s = inventory.slots[i]; if (s) useType(s.type, i); }
function useType(type, idx) {
  const i = idx ?? inventory.indexOf(type);
  if (type === 'flesh') {
    if (G.infection >= 5) return confirmFatal(i);
    return consumeFlesh();
  }
  if(G.online) {
    return multiplayer.action('use',{index:i});
  }
  if (i < 0) { toast('No ' + ITEMS[type].name); return; }
  switch (type) {
    case 'med':
      if (player.health >= PCFG.maxHealth) { toast('Health is full'); return; }
      player.health = Math.min(PCFG.maxHealth, player.health + CFG.medHeal); audio.pickup(); toast('+50 health'); break;
    case 'ammo': weapon.addAmmoAll(); audio.switchGun(); toast('Ammunition loaded into all guns'); break;
    case 'battery': replaceBattery(); return;
    case 'canned': player.health = Math.min(PCFG.maxHealth, player.health + 10); player.stamina = Math.min(100, player.stamina + 25); audio.eat(); toast('You ate the canned food'); break;
    case 'water': player.stamina = 100; player.exhausted = false; audio.drink(); toast('Stamina restored'); break;
    default: toast("You can't use that"); return;
  }
  inventory.removeAt(i, 1);
}
// infection balancing (per stage 0..5): passive stamina drain per second and stamina regen multiplier
const INF_MSG = ['', 'Your blood burns. You feel fast.', 'Your heart pounds in your ears.', 'The world swims at the edges.', 'You can hear them breathing… it is you.', 'CRITICAL INFECTION — one more piece will turn you', ''];
function eatFlesh() {
  G.infection = Math.min(6, G.infection + 1);
  audio.eat();
  if (G.infection >= 6) { startTransformation(); return; }
  toast(INF_MSG[G.infection]);
  showArea('INFECTION ' + G.infection + ' / 6', INF_MSG[G.infection]);
}
function startTransformation() {
  // the sixth piece always kills: irreversible transformation
  G.transformT = 0.001; G.mouseDown = false; G.adsHeld = false; G.breathT = 0;
  if (invUI.isOpen) invUI.close();
  $('inv-confirm').classList.add('hidden');
  if (G.mode === 'inventory') { G.mode = 'playing'; showScreen(null); showHud(true); }
  showBanner('YOU ARE TURNING', '', 4500);
}
function updateInfection(dt) {
  const inf = G.infection, cv = $('game');
  if (G.transformT) {
    G.transformT += dt;
    const k = clamp(G.transformT / 4.5, 0, 1);
    cv.style.filter = `blur(${(k * 3).toFixed(2)}px) hue-rotate(${Math.round(60 + k * 90)}deg) saturate(${(1.5 + k * 2).toFixed(2)}) contrast(${(1.2 + k * 0.6).toFixed(2)})`;
    player.roll = Math.sin(G.T * 3) * 0.3 * k;
    $('infectvig').style.opacity = String(0.6 + k * 0.4);
    G.breathT -= dt; if (G.breathT <= 0) { G.breathT = 1.3; audio.zombieBreath(1 + k); }
    if (G.transformT > 4.5) { cv.style.filter = ''; die('Succumbed to Infection'); }
    return;
  }
  if (inf >= 3) {
    const w = inf === 3 ? 0.4 : inf === 4 ? 0.8 : 1.4;
    cv.style.filter = `saturate(${(1 + 0.12 * w).toFixed(2)}) contrast(${(1 + 0.05 * w).toFixed(2)}) hue-rotate(${(Math.sin(G.T * 0.7) * 6 * w).toFixed(1)}deg)` + (inf >= 5 ? ` blur(${(Math.max(0, Math.sin(G.T * 1.3)) * 0.9).toFixed(2)}px)` : '');
    camera.fov += Math.sin(G.T * 1.1) * 0.6 * w; camera.updateProjectionMatrix();
  } else if (cv.style.filter) cv.style.filter = '';
  if (inf >= 2) { G.infHbT -= dt; if (G.infHbT <= 0) { audio.heartbeat(); G.infHbT = inf >= 5 ? 0.9 : inf >= 4 ? 3 : rand(6, 10); } }
  if (inf >= 4) { G.breathT -= dt; if (G.breathT <= 0) { audio.zombieBreath(inf >= 5 ? 1 : 0.6); G.breathT = rand(8, 16) / (inf - 2); } }
}
function openInventory() {
  if (G.mode !== 'playing') return;
  G.mode = 'inventory'; G.mouseDown = false; G.adsHeld = false;
  for (const k in keys) keys[k] = false;
  invUI.open(); audio.invClick();
  if (document.pointerLockElement) document.exitPointerLock();
}
function closeInventory() {
  if (G.mode !== 'inventory') return;
  invUI.close(); $('inv-confirm').classList.add('hidden'); audio.invClick();
  G.mode = 'inventory-return'; lockPointer();
}
function dropFromInventory(i, all) {
  if (inventory.slots[i]?.type === 'eye' && inventory.eye) return toast('The Eye is bound to you');
  if(G.online) return multiplayer.action('drop',{index:i,all});
  const s = inventory.slots[i]; if (!s) return;
  const n = all ? s.n : 1, type = s.type;
  inventory.removeAt(i, n);
  const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw);
  dropItem(type, n, player.pos.x + fx * 1.4 + rand(-0.3, 0.3), player.pos.z + fz * 1.4 + rand(-0.3, 0.3));
  audio.invClick();
}
function updateRingAmbience(dt) {
  const rw = G.ringW || 0;
  if (rw > 0.3) {
    G.ringT -= dt;
    if (G.ringT <= 0) {
      G.ringT = rand(2, 6) / rw;
      const a = Math.random() * 6.28, r = rand(8, 22), pos = { x: player.pos.x + Math.cos(a) * r, y: player.pos.y + 4, z: player.pos.z + Math.sin(a) * r };
      if (Math.random() < 0.65) audio.creak(pos); else audio.whisper(pos);
    }
  }
  // chanting drifts over the dunes from the nearest peaceful camp
  let best = null, bd = 170;
  for (const cp of world.desert.list) if (cp.kind === 'camp') { const d = Math.hypot(cp.x - player.pos.x, cp.z - player.pos.z); if (d < bd && !npcs.hostile.has(cp.id)) { bd = d; best = cp; } }
  audio.setChant(best ? { x: best.x, y: best.F + 1.5, z: best.z } : null, best ? clamp(1 - bd / 170, 0, 1) * (1 - G.indoor) : 0);
}

// ------------------------------------------------------------------ main loop
const clock = new THREE.Clock();
const zctx = { px: 0, pz: 0, playerAlive: true, detectMul: 1, onHit: damagePlayer };
const menuTarget = new THREE.Vector3(CAMP.x, world.hgt(CAMP.x, CAMP.z) + 1.4, CAMP.z);

function damageCompanion(amount) {
  G.lastDamage = G.survive;
  animals.damage(animals.companion, amount);
}
function updateZombies(dt, alive) {
  zctx.companion = animals.companion;
  zctx.onAnimalHit = damageCompanion;
  zctx.px = player.pos.x; zctx.pz = player.pos.z; zctx.playerAlive = alive; zctx.playerYaw = player.yaw;
  zctx.detectMul = (player.sitting ? 0.45 : player.crouching ? 0.6 : 1) * (player.sprinting ? 1.5 : 1) * (G.flashOn ? 1.15 : 0.9) * weather.visibility;
  zombies.update(dt, zctx, G.T);
}

function updatePlaying(dt) {
  hands.update(dt);
  G.survive += dt;
  const p = player.pos;
  const coach = railway.inside(p.x, p.z);
  G.weatherShelter = !!(coach || world.inBuilding(p.x, p.z) || world.desert.insideOf(p.x, p.z));
  weather.update(dt, G.T, player, camera, G.weatherShelter, !!coach,
    settings.quality === 'low' ? 0 : (settings.quality === 'medium' ? 1 : 2), G.flashOn && G.battery > 0);
  railway.update(p.x, p.z, G.T);
  const aiming = G.adsHeld && !weapon.reloading && !weapon.gun.def.melee;
  const inf = G.infection;
  if (animals.fell) {
    animals.fell = false; player.vy = 2; player.onGround = false; G.shake = 1;
    player.pos.x += Math.cos(player.yaw) * 1.3; player.pos.z -= Math.sin(player.yaw) * 1.3;
    world.resolve(player.pos, PCFG.radius);
  }
  const dev = devConsole?.state;
  const mount = animals.mount;
  weapon.unlimitedAmmo = !!dev?.ammo;
  G.simLag = dev?.simLag || 0;
  player.update(dt, keys, {
    onToxicDamage: dmg => damagePlayer(dmg, 'toxic'),
    mount: mount ? { ...SPECIES[mount.species], bonus: stats(mount).speed } : null,
    canMove: !G.down && !G.chat && !G.grabbed && !G.transformT && !isConsoleOpen(), aiming, firing: G.mouseDown && !isConsoleOpen(), scoped: weapon.scoped,
    speedMul: (1 + 0.3 * inf) * (dev?.speed ?? 1), weatherSpeed: weather.movement,
    unlimitedStamina: !!dev?.stamina,
    fly: !!dev?.fly,
    onStep: (sprinting) => {
      if (!G.online && sprinting) zombies.alert(player.pos.x, player.pos.z, 8 * weather.hearing, false);
      if (coach) audio.railStep(player.pos);
    },
    drainMul: 1 + 0.35 * inf, passiveDrain: INF.drain[inf] || 0, regenMul: INF.regen[inf] ?? 1,
  });
  mummy.influence(player, dt, G.online);
  if (G.grabbed && mummy.m) { // a bandage is wrapped round the player: dragged toward the mummy
    const m = mummy.m, dx = m.x - player.pos.x, dz = m.z - player.pos.z, d = Math.hypot(dx, dz);
    if (d > 7) { player.pos.x += dx / d * 6 * dt; player.pos.z += dz / d * 4 * dt; world.resolve(player.pos, 0.4, player.pos.y); }
  }

  // sniper scope sway; hold Shift to steady your breath
  let swP = 0, swY = 0;
  if (weapon.scoped) {
    const hold = player.holdingBreath;
    const amp = hold ? 0.0005 : 0.004 * (1 + clamp(player.hspeed / 3, 0, 1));
    swP = (Math.sin(G.T * 0.9) + Math.sin(G.T * 2.3) * 0.3) * amp;
    swY = Math.cos(G.T * 0.7) * amp * 1.2;
  }
  swY += Math.sin(G.T * 5.2) * weather.sand * 0.006;
  const cursed = player.poison > 0;
  if (cursed) {
    swY += Math.sin(G.T * 3) * .048;
    swP += Math.cos(G.T * 2.3) * .035;
  }
  $('curse').hidden = !cursed;
  if (cursed) setText('curse', 'POISON - ' + Math.ceil(player.poison) + 's - ' +
    (G.online ? 'Shots at the Pharaoh hurt your team' : 'The Pharaoh is immune'));
  player.applyCamera(dt, weapon.recoil + swP, swY);
  if (G.shake > 0.01) {
    camera.position.x += (Math.random() - 0.5) * 0.25 * G.shake; camera.position.y += (Math.random() - 0.5) * 0.2 * G.shake; camera.position.z += (Math.random() - 0.5) * 0.25 * G.shake;
    camera.rotation.z += (Math.random() - 0.5) * 0.03 * G.shake;
  }
  G.shake = Math.max(0, G.shake - dt * 1.5);
  camera.fov = lerp(72, weapon.gun.def.adsFov, weapon.ads);
  camera.updateProjectionMatrix();
  updateFlashlight(dt);
  weapon.update(dt, { firing: G.mouseDown, adsHeld: G.adsHeld, sprinting: player.sprinting, canAct: !G.down && !G.chat && !G.transformT, lookDX: G.lookDX + Math.sin(G.T * 7) * weather.sand * 1.4, lookDY: G.lookDY, time: G.T });
  G.lookDX = G.lookDY = 0;
  updateAtmosphere(dt);
  world.update(dt, G.T, player.pos.x, player.pos.y, player.pos.z, G.dark);
  fauna.update(dt, G.T, player.pos.x, player.pos.y, player.pos.z, G.dark);
  campaign.stones.update(dt, G.T, player);
  if (!G.online) {
    updateSingularities(dt, zombies, [npcs]);
    animals.update(dt, G.T, player, zombies.list);
    updateZombies(dt, true);
    updateWaves(dt);
    updateVillages();
    updateAmbient(dt);
    hanging.update(dt, G.T, player, true);
    npcs.update(dt, G.T, player, true);
    mummy.update(dt, G.T, player, true);
    dogs.farDist = Math.max(60, scene.fog.far + 10);
    dogs.detectMul = weather.visibility;
    dogs.update(dt, G.T, player, true);
  }
  desertLife.update(p, G.T, weather.sand);
  const village = desertLife.villageAt(p);
  if (village && G.desertVillage !== village.id) showArea(village.name.toUpperCase(), 'survivors gather near the well');
  G.desertVillage = village?.id;
  const wormShelter = G.weatherShelter || !!village;
  if (!G.online) worms.update(dt, G.T, player, true, wormShelter);
  let threats = false, close = 0;
  for (const e of zombies.list) {
    if (e.dead || e.dist >= 35 || (e.state !== 'chase' && e.state !== 'attack')) continue;
    threats = true;
    if (e.dist < 5) close++;
  }
  if (G.mode === 'playing' && !G.down && !G.transformT) audio.reactToDanger(player, close, G.grabbed);
  suspense.update(dt, player, weather, railway.near(p.x, p.z, 43), G.weatherShelter,
    G.mouseDown || G.survive - G.lastDamage < 5 || mummy.active || threats, threats);
  if(!G.online) { updateDesertLife(dt); updateNests(dt); }
  updateInfection(dt);
  updateRingAmbience(dt);
  nearSupply = null; let best = CFG.pickupRange;
  const vis = world.viewDist + 5;
  for (let i = supplies.length - 1; i >= 0; i--) {
    const s = supplies[i], d = Math.hypot(s.x - player.pos.x, s.z - player.pos.z);
    if (!s.ci && !s.fixed && !s.persist && !s.sid && d > 260) { scene.remove(s.mesh); supplies.splice(i, 1); continue; }
    s.mesh.visible = d < vis;
    if (!s.mesh.visible) continue;
    s.mesh.rotation.y += dt * 0.8;
    s.mesh.position.y = s.base + Math.sin(G.T * 2 + s.ph) * 0.03;
    if (d < best && Math.abs(s.base - player.pos.y) < 2.2 &&
        (!s.sid?.startsWith('rail-coach-') || railway.inside(player.pos.x, player.pos.z)?.id === s.sid)) {
      best = d; nearSupply = s;
    }
  }
  G.supplyT -= dt;
  if (!G.online && G.supplyT <= 0) { G.supplyT = CFG.supplyEvery; spawnSupplyRespawn(); }
  ultimates.update(dt);
  fx.update(dt);
  camera.updateMatrixWorld();
  audio.setListener(camera); audio.update(dt);
  const darkness = Math.max(G.dark, G.ringW * .9, G.flashOn ? 0 : .55);
  lurker.update(dt, camera, darkness, scene.fog.far,
    G.mode !== 'playing' || G.weatherShelter || G.down || weapon.scoped || G.transformT);
  updateHud(dt);
}

function updateDead(dt) {
  ultimates.update(dt);
  G.deadT += dt;
  player.eyeH = damp(player.eyeH, 0.22, 3.5, dt);
  player.roll = damp(player.roll, 1.1, 2.2, dt);
  player.pitch = damp(player.pitch, -0.2, 2, dt);
  player.applyCamera(dt, 0);
  camera.fov = 72; camera.updateProjectionMatrix();
  $('scope').classList.remove('on');
  weapon.group.visible = G.deadT < 0.4;
  world.update(dt, G.T, player.pos.x, player.pos.y, player.pos.z, G.dark);
  updateZombies(dt, false);
  hanging.update(dt, G.T, player, false); npcs.update(dt, G.T, player, false); mummy.update(dt, G.T, player, false); dogs.update(dt, G.T, player, false); worms.update(dt, G.T, player, false);
  fx.update(dt);
  camera.updateMatrixWorld(); audio.setListener(camera); audio.update(dt);
  G.dmgFlash = Math.max(G.dmgFlash, 0.5);
  updateHud(dt);
  $('lowhp').style.opacity = 0;
  if (G.deadT > 2.2 && $('death').classList.contains('hidden')) {
    $('d-kills').textContent = G.kills; $('d-waves').textContent = G.wavesCleared; $('d-time').textContent = fmtTime(G.survive); $('d-cause').textContent = 'Cause of death: ' + (G.cause || 'Killed by the dead');
    showScreen('death'); showHud(false);
  }
}

function updateMenu(dt) {
  const a = G.T * 0.07 + 1.2, r = 11;
  camera.position.set(CAMP.x + Math.cos(a) * r, world.hgt(CAMP.x, CAMP.z) + 2.6 + Math.sin(G.T * 0.2) * 0.3, CAMP.z + Math.sin(a) * r);
  camera.lookAt(menuTarget);
  camera.fov = 62; camera.updateProjectionMatrix();
  world.update(dt, G.T, camera.position.x, camera.position.y, camera.position.z, 0);
  fauna.update(dt, G.T, camera.position.x, camera.position.y, camera.position.z, 0);
  camera.updateMatrixWorld();
}

function frame() {
  requestAnimationFrame(frame);
  const rawDt = clock.getDelta();
  const dt = clampDt(rawDt, 0.05);
  G.T += dt;
  switch (G.mode) {
    case 'playing': if (!G.waiting) updatePlaying(dt); break;
    // Let the Pharaoh fall and the dust settle while the rest of solo play is paused.
    case 'credits': mummy.update(dt, G.T, player, true); fx.update(dt); break;
    case 'dead': updateDead(dt); break;
    case 'menu': updateMenu(dt); break;
    default: break;
  }
  if (G.online) multiplayer.update(dt);
  updateCredits();
  if (mummy.m) mummy.visions(player, G.T, dt);
  skyWildlife.update(G.mode === 'menu' ? G.T : G.survive, camera.position, G.online ? G.skyDeaths : undefined);
  devConsole?.updateStats(rawDt);
  drawWorld(scene,camera,QUALITY[settings.quality],G);
  ultimates.render(renderer, camera);
  if (G.mode !== 'menu' && G.mode !== 'credits' && weapon.group.visible) weapon.render(renderer);
}

const invUI = new InventoryUI(inventory, $('inventory'), {
  use: (i) => useAt(i),
  drop: (i, all) => dropFromInventory(i, all),
  fatal: () => G.infection >= 5,
  extraInfo: (s) => (s.type === 'flesh' ? `<p class="warn">Infection: ${G.infection} / 6${G.infection >= 5 ? ' — the next piece is FATAL' : ''}</p>` : ''),
});
$('inv-close').onclick = () => closeInventory();
function consumeFlesh() {
  if (G.online) return multiplayer.action('eatFlesh');
  eatFlesh();
}
$('inv-flesh').onclick = () => useType('flesh');
$('inv-yes').onclick = () => { $('inv-confirm').classList.add('hidden'); consumeFlesh(); };
$('inv-no').onclick = () => $('inv-confirm').classList.add('hidden');
function confirmFatal(i) { $('inv-confirm').dataset.i = i; $('inv-confirm').classList.remove('hidden'); }

// ------------------------------------------------------------------ boot
import { setupMultiplayer } from './multiplayer.js';
let multiplayer;
syncSettingsUI();
resize();
weapon.group.visible = false;
const campaign = new Campaign({
  G, scene, world, player, animals, species: SPECIES, inventory, items: ITEMS, weapon, zombies, zombieTypes: ZCFG.types,
  mummy, worms, dogs, hanging, npcs, fx, audio, progress: PROGRESS, taken, partialLoot, clearedNests,
  supplies, minimap, villages: vstate, panel, camp: CAMP, plan: DESERT_PLAN, seed: SEED,
  openWorldPanel, closeWorldPanel, addSupply, onStructLoad, resetGame, toast,
});
railway = new Railway(world, scene, zombies, audio, taken, (coach, rewards) => {
  if (!rewards) {
    for (let i = supplies.length - 1; i >= 0; i--) if (supplies[i].sid === coach.id) {
      scene.remove(supplies[i].mesh); supplies.splice(i, 1);
    }
    return;
  }
  rewards.forEach(([type, x, z, count], i) => {
    const id = 'rail:loot:' + coach.id + ':' + i;
    if (!taken.has(id)) addSupply(type, coach.x + x, coach.z + z, coach.y + 0.02,
      { id, sid: coach.id, count: partialLoot.get(id) ?? count });
  });
}, campaign.stones.nodes);
world.invalidateChunkData();
desertLife = new DesertLife(scene, world, DESERT_PLAN, campaign.stones.nodes);
applyQuality(settings.quality);
$('btn-continue').onclick = () => campaign.continue();
multiplayer = setupMultiplayer({scene,ultimates,G,world,player,minimap,startGame,showScreen,toMenu,keys,weapon,inventory,
  onPharaohDefeated: queueCredits,
  zombies,animals,mummy,railway,hanging,npcs,dogs,worms,supplies,addSupply,weather,campaign,applyQuality,settings,toast,SEED});
const DEV_DESTS = {
  spawn: () => ({ x: SPAWN.x, z: SPAWN.z }),
  forest: () => ({ x: CAMP.x, z: CAMP.z }),
  desert: () => ({ x: 760, z: 0 }),
  pyramid: () => ({ x: DESERT_PLAN.great.x - DESERT_PLAN.great.A - 18, z: DESERT_PLAN.great.z }),
  cult: () => ({ x: DESERT_PLAN.camps[0].x, z: DESERT_PLAN.camps[0].z + 18 }),
  wasteland: () => ({ x: -380, z: -647 }),
};
function devTeleport(x, z, label) {
  const y = world.hgt(x, z);
  player.pos.set(x, y, z);
  player.vx = player.vy = player.vz = 0;
  player.onGround = true;
  world.updateChunks(x, z, true);
  return 'Teleported to ' + label + ' (' + x.toFixed(1) + ', ' + y.toFixed(1) + ', ' + z.toFixed(1) + ')';
}
devConsole = createDevConsole({
  isOnline: () => !!G.online,
  isDevAllowed: () => !G.online || !!G.serverDev,
  onOpen: () => {
    for (const k in keys) keys[k] = false;
    G.mouseDown = G.adsHeld = false;
  },
  onFlagsChange: (st) => {
    weapon.unlimitedAmmo = !!st.ammo;
    G.simLag = st.simLag;
    if (st.god) player.health = PCFG.maxHealth;
    if (st.stamina) { player.stamina = PCFG.maxStamina; player.exhausted = false; }
    if (st.ammo) G.battery = 100;
  },
  heal: () => {
    player.health = PCFG.maxHealth;
    player.stamina = PCFG.maxStamina;
    player.exhausted = false;
    player.poison = 0;
    G.battery = 100;
    G.flashOn = true;
  },
  giveItem: (key, count) => {
    const left = inventory.add(key, count);
    return 'Added ' + (count - left) + ' ' + ITEMS[key].name;
  },
  giveWeapon: (idx, label) => {
    weapon.switchTo(idx);
    const g = weapon.guns[idx];
    if (g && !g.def.melee) {
      g.mag = g.def.mag;
      g.reserve = Math.max(g.reserve, g.def.mag * 4);
    }
    return 'Equipped ' + label;
  },
  giveAll: (count) => {
    for (const k of ['ammo', 'med', 'battery', 'canned', 'water', 'grain']) inventory.add(k, Math.min(count, ITEMS[k].stack));
    for (const g of weapon.guns) {
      if (!g.def.melee) {
        g.mag = g.def.mag;
        g.reserve = Math.max(g.reserve, g.def.mag * 4);
      }
    }
    G.battery = 100;
    return 'Granted core supplies and refilled all weapons';
  },
  teleportNamed: (dest) => {
    const fn = DEV_DESTS[dest];
    if (!fn) return null;
    const p = fn();
    return devTeleport(p.x, p.z, dest);
  },
  teleportCoords: (x, z) => devTeleport(x, z, x.toFixed(1) + ',' + z.toFixed(1)),
  spawnEntity: (kind, count) => {
    const fxDir = -Math.sin(player.yaw), fzDir = -Math.cos(player.yaw);
    const cx = player.pos.x + fxDir * 8;
    const cz = player.pos.z + fzDir * 8;
    if (kind === 'dog') {
      dogs.spawnPack(cx, cz, count, null);
      return 'Spawned ' + count + ' dog';
    }
    if (kind === 'cultist') {
      const seats = [];
      for (let i = 0; i < count; i++) {
        const spread = (i - (count - 1) / 2) * 1.8;
        seats.push({ x: cx - fzDir * spread, z: cz + fxDir * spread, yaw: player.yaw + Math.PI });
      }
      npcs.loadCamp({ id: 'dev-camp-' + Date.now(), x: cx, z: cz, F: world.hgt(cx, cz), seats });
      return 'Spawned ' + count + ' cultist';
    }
    for (let i = 0; i < count; i++) {
      const dist = 7 + (i % 3) * 1.4;
      const spread = (i - (count - 1) / 2) * 1.6;
      const x = player.pos.x + fxDir * dist - fzDir * spread;
      const z = player.pos.z + fzDir * dist + fxDir * spread;
      if (kind === 'walker' || kind === 'feral' || kind === 'brute') {
        const zt = kind === 'feral' ? 'runner' : kind === 'brute' ? 'brute' : 'walker';
        zombies.spawn(zt, x, z, 'dev', world.desertWeight(x, z) > 0.5);
      } else if (kind === 'horse' || kind === 'camel') {
        const id = 'dev-' + Date.now() + '-' + i;
        animals.spawn({ id, species: kind, x, z });
        const rec = animals.records.get(id);
        if (rec) animals.attach(rec);
      }
    }
    return 'Spawned ' + count + ' ' + kind;
  },
  killAll: () => {
    let n = 0;
    for (const e of [...zombies.list]) {
      if (!e.dead && Math.hypot(e.x - player.pos.x, e.z - player.pos.z) < 160) {
        zombies.damage(e, 99999, 'body');
        n++;
      }
    }
    for (const d of [...dogs.list]) {
      if (!d.dead && Math.hypot(d.x - player.pos.x, d.z - player.pos.z) < 160) {
        dogs.damage(d, 99999);
        n++;
      }
    }
    for (const rec of npcs.camps.values()) {
      for (const c of rec.cultists) {
        if (!c.dead && Math.hypot(c.x - player.pos.x, c.z - player.pos.z) < 160) {
          c.hp = 0; c.dead = true; c.deadT = 0; n++;
        }
      }
    }
    return 'Defeated ' + n + ' nearby hostiles';
  },
  getNetInfo: () => ({
    pingMs: G.online ? (G.pingSmooth ?? G.ping ?? null) : null,
    jitterMs: G.online ? (G.jitter ?? null) : null,
    sendHz: G.online ? (G.sendHz || 0) : 0,
  }),
  getTelemetry: () => ({
    pos: player.pos,
    biome: G.biome,
  }),
});
devConsole.setPerfHud(settings.showPerf);
campaign.refresh();
resetGame();
showScreen('menu'); showHud(false);
frame();
multiplayer.restore();

window.__dw = { devConsole, desertLife, railway, weather, suspense, campaign, animals, companions, dogs, worms, hanging, npcs, mummy, inventory, invUI, PROGRESS, nests, eatFlesh, useType, openInventory, closeInventory, dropItem, G, player, weapon, zombies, world, camera, scene, supplies, keys, startGame, damagePlayer, startWave, renderer, pauseGame, resumeGame, toMenu, fauna, minimap, vstate, QUALITY };
if (DEBUG) {
  window.__dw.score = score;
  Object.assign(window.__dw,{applyQuality,drawWorld});
  G.noLock = true;
  if (params.has('autostart')) startGame();
}
