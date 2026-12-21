import { WornMaterial } from './paint.js';
import * as THREE from '../lib/three.module.min.js';
import { clamp, lerp, damp, rand, rayCapsuleT, raySphereT } from './util.js';
import { bbModels } from './model-pack.js';

// =====================================================================================
//  THE ANCIENT MUMMY - desert boss, in the heart of the Great Pyramid.
// Three armoured sentinels guard the Pharaoh.
export const MCFG = { guardHp: 650, hp: 2400, scale: 4.1, headMul: 3 };
const S = MCFG.scale / 1.65;   // distance scale relative to the original design
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();

function clothTex() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#b4a482'; g.fillRect(0, 0, 64, 128);
  for (let y = 0; y < 128; y += 6 + Math.random() * 5) { g.fillStyle = `rgba(60,45,25,${0.25 + Math.random() * 0.35})`; g.save(); g.translate(0, y); g.rotate((Math.random() - 0.5) * 0.25); g.fillRect(-10, 0, 90, 1.5 + Math.random() * 1.5); g.restore(); }
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(90,70,40,${Math.random() * 0.3})`; g.fillRect(Math.random() * 64, Math.random() * 128, 4 + Math.random() * 10, 2); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

class Guardian {
  constructor(scene, world, audio, fx, zombies) {
    this.scene = scene; this.world = world; this.audio = audio; this.fx = fx; this.zombies = zombies;
    this.defeated = false;
    this.m = null;
    this.projs = [];
    this.onPlayerHit = null; this.onDefeat = null; this.onGrab = null;
    this.clothMat = new WornMaterial({ map: clothTex(), color: 0xd8c8a4 });
    this.stripMat = new WornMaterial({ map: this.clothMat.map, color: 0xe0d0aa, side: THREE.DoubleSide });
    this.goldMat = new WornMaterial({ color: 0xd8a030, emissive: 0x2a1800 });
    this.blueMat = new WornMaterial({ color: 0x1a2a6a });
    this.eyeMat = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false });
    this.stripGeo = new THREE.BoxGeometry(0.16, 0.025, 1).translate(0, 0, 0.5);
    this.ringGeo = new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xd8b878, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false });
  }

  // ---------------------------------------------------------------- model
  build(G) {
    const s = MCFG.scale, root = new THREE.Group();
    const asset = this.isPharaoh ? bbModels.pharaoh : bbModels.sentinel;
    if (asset?.group && asset.materials?.length >= 2) {
      // Share cached geometry and 128x128 atlases; clone only the emissive material for phase/hit tint.
      const model = asset.group.clone(true);
      const emisMat = asset.materials[1].clone();
      model.traverse((o) => {
        if (!o.isMesh) return;
        if (o.material === asset.materials[1]) o.material = emisMat;
        o.castShadow = o.name === 'torso_mesh';
        o.receiveShadow = false;
        o.userData.shared = true;
      });
      const hips = model.getObjectByName('hips');
      const torso = model.getObjectByName('torso');
      const head = model.getObjectByName('head');
      const armLSh = model.getObjectByName('arm_l'), armLEl = model.getObjectByName('el_l');
      const armRSh = model.getObjectByName('arm_r'), armREl = model.getObjectByName('el_r');
      const legLHp = model.getObjectByName('leg_l'), legLKn = model.getObjectByName('kn_l');
      const legRHp = model.getObjectByName('leg_r'), legRKn = model.getObjectByName('kn_r');
      if (hips && torso && head && armLSh && armLEl && armRSh && armREl && legLHp && legLKn && legRHp && legRKn) {
        const glowColor = this.isPharaoh ? 0x40ffd0 : 0xffa040;
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ color: glowColor, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
        glow.position.set(0, 0.17, 0.16); glow.scale.set(0.35, 0.18, 1); head.add(glow);
        root.add(model);
        root.scale.setScalar(s);
        this.scene.add(root);
        this.G = G;
        this.m = {
          root, model, hips, torso, head,
          armL: { sh: armLSh, el: armLEl, strip: null },
          armR: { sh: armRSh, el: armREl, strip: null },
          legL: { hp: legLHp, kn: legLKn },
          legR: { hp: legRHp, kn: legRKn },
          eyes: [], glow, waist: [], emisMat,
          x: G.x, z: G.z, y: G.F, yaw: -Math.PI / 2,
          state: this.defeated ? 'gone' : 'dormant', t: 0, hp: MCFG.guardHp, phase: 1, cool: 3, act: null, actT: 0, eye: 0, speed: 0, walk: 0,
          summonCool: 6, hurtT: 0, deadT: 0, grab: null, slams: [],
        };
        if (this.defeated) root.visible = false;
        this.pose(0);
        this.place();
        return;
      }
      emisMat.dispose();
    }
    const model = new THREE.Group(); root.add(model);
    const C = this.clothMat, cyl = (rt, rb, h, seg = 8) => new THREE.CylinderGeometry(rt, rb, h, seg);
    const hips = new THREE.Group(); hips.position.y = 0.95; model.add(hips);
    hips.add(new THREE.Mesh(cyl(0.2, 0.19, 0.25), C));
    const torso = new THREE.Group(); torso.position.y = 0.1; hips.add(torso);
    const tm = new THREE.Mesh(cyl(0.27, 0.2, 0.62).translate(0, 0.31, 0), C); tm.scale.z = 0.72; torso.add(tm);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.06, 6, 16).rotateX(Math.PI / 2), this.goldMat); collar.position.y = 0.6; collar.scale.z = 0.8; torso.add(collar);
    const scarab = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.04), this.blueMat); scarab.position.set(0, 0.48, 0.16); torso.add(scarab);
    const head = new THREE.Group(); head.position.y = 0.66; torso.add(head);
    head.add(new THREE.Mesh(cyl(0.14, 0.12, 0.3).translate(0, 0.15, 0), C));
    // nemes headdress (blue and gold stripes) and a cobra on the brow
    const nemes = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.36).translate(0, 0.2, -0.04), this.blueMat); head.add(nemes);
    for (let k = 0; k < 3; k++) { const st = new THREE.Mesh(new THREE.BoxGeometry(0.43, 0.035, 0.37), this.goldMat); st.position.set(0, 0.1 + k * 0.1, -0.04); head.add(st); }
    for (const sd of [-1, 1]) { const lap = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.4, 0.12).translate(0, -0.1, 0), this.blueMat); lap.position.set(sd * 0.2, 0.05, 0.08); head.add(lap); }
    const cobra = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.12, 5), this.goldMat); cobra.position.set(0, 0.36, 0.15); head.add(cobra);
    const eyes = [];
    for (const sd of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 5), this.eyeMat); e.position.set(sd * 0.055, 0.17, 0.13); head.add(e); eyes.push(e); }
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x40ffd0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    glow.position.set(0, 0.17, 0.16); glow.scale.set(0.35, 0.18, 1); head.add(glow);
    const arm = (side) => {
      const sh = new THREE.Group(); sh.position.set(side * 0.33, 0.52, 0); torso.add(sh);
      sh.add(new THREE.Mesh(cyl(0.08, 0.07, 0.36).translate(0, -0.18, 0), C));
      const el = new THREE.Group(); el.position.y = -0.36; sh.add(el);
      el.add(new THREE.Mesh(cyl(0.07, 0.055, 0.34).translate(0, -0.17, 0), C));
      el.add(new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.14, 0.06).translate(0, -0.41, 0), C));
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.02, 4, 10).rotateX(Math.PI / 2), this.goldMat); band.position.y = -0.25; el.add(band);
      // loose bandages dangling from the arm
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.6).translate(0, -0.3, 0), this.stripMat); strip.position.set(side * 0.04, -0.2, 0.03); el.add(strip);
      return { sh, el, strip };
    };
    const leg = (side) => {
      const hp = new THREE.Group(); hp.position.set(side * 0.12, -0.06, 0); hips.add(hp);
      hp.add(new THREE.Mesh(cyl(0.1, 0.08, 0.47).translate(0, -0.235, 0), C));
      const kn = new THREE.Group(); kn.position.y = -0.47; hp.add(kn);
      kn.add(new THREE.Mesh(cyl(0.075, 0.06, 0.45).translate(0, -0.225, 0), C));
      kn.add(new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.22).translate(0, -0.47, 0.05), C));
      return { hp, kn };
    };
    const armL = arm(-1), armR = arm(1), legL = leg(-1), legR = leg(1);
    const waist = [];
    for (let k = 0; k < 5; k++) { const st = new THREE.Mesh(new THREE.PlaneGeometry(0.07, 0.5 + k * 0.08).translate(0, -0.25 - k * 0.04, 0), this.stripMat); const a = (k / 5) * Math.PI * 2; st.position.set(Math.cos(a) * 0.2, 0, Math.sin(a) * 0.15); st.rotation.y = -a; hips.add(st); waist.push(st); }
    root.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    root.scale.setScalar(s);
    this.scene.add(root);
    this.G = G;
    this.m = {
      root, model, hips, torso, head, armL, armR, legL, legR, eyes, glow, waist,
      x: G.x, z: G.z, y: G.F, yaw: -Math.PI / 2,
      state: this.defeated ? 'gone' : 'dormant', t: 0, hp: MCFG.guardHp, phase: 1, cool: 3, act: null, actT: 0, eye: 0, speed: 0, walk: 0,
      summonCool: 6, hurtT: 0, deadT: 0, grab: null, slams: [],
    };
    if (this.defeated) root.visible = false;
    this.pose(0);
    this.place();
  }
  unload() {
    if (!this.m) return;
    this.scene.remove(this.m.root);
    this.m.root.traverse(node => {
      if (node.isMesh && node.geometry !== this.stripGeo && !node.userData?.shared) node.geometry.dispose();
      if (node.isSprite) node.material.dispose();
    });
    this.m.emisMat?.dispose();
    this.clearProjectiles();
    this.m = null;
  }
  reset() { // new game: the guards reset again unless defeated this session
    if (this.m && this.G) { const G = this.G; this.unload(); this.build(G); }
  }

  get active() { return this.m && this.m.state === 'fight'; }

  // ---------------------------------------------------------------- damage
  rayHit(o, d, maxT) {
    const m = this.m;
    if (!m || m.state === 'gone' || m.state === 'dying' || m.state === 'dead') return null;
    const S = MCFG.scale;
    m.head.localToWorld(_a.set(0, 0.15, 0.02));
    let t = raySphereT(o.x, o.y, o.z, d.x, d.y, d.z, _a.x, _a.y, _a.z, 0.24 * S), zone = 'head';
    m.root.localToWorld(_b.set(0, 0.15, 0)); m.torso.localToWorld(_c.set(0, 0.6, 0));
    const tb = rayCapsuleT(o, d, _b, _c, 0.36 * S);
    if (tb >= 0 && (t < 0 || tb < t - 0.05)) { t = tb; zone = 'body'; }
    if (t < 0 || t > maxT) return null;
    return { t, zone, mummy: true, apply: (dmg) => this.damage(zone === 'head' ? dmg * MCFG.headMul : dmg) };
  }
  damage(dmg) {
    const m = this.m;
    if (!m || m.hp <= 0 || m.state === 'gone') return { killed: false };
    if (m.state === 'dormant') this.encounter.awaken();
    m.hp = Math.max(0, m.hp - dmg * (m.phase === 1 ? .55 : 1)); m.hurtT = 0.12;
    m.head.getWorldPosition(_a); this.fx.emit(_a, 8, 0xc8b890, 2.2, 0.6, null, 6);
    if (m.hp <= 0) { this.die(); return { killed: true }; }

    return { killed: false };
  }
  wake() {
    const m = this.m;
    if (!m || m.state !== 'dormant') return;
    m.state = 'fight'; m.eye = 1;
    m.head.getWorldPosition(_a); this.audio.mummyRoar(_a, true);
  }
  die() {
    const m = this.m;
    m.state = 'dying'; m.deadT = 0; m.act = null;
    this.clearProjectiles();
    if (m.grab && this.onGrab) this.onGrab(null);
    m.grab = null;
    m.head.getWorldPosition(_a); this.audio.mummyRoar(_a, false, true);
    if (m.phase === 1) { m.root.visible = false; m.state = 'dead'; return; }
    this.defeated = true;
    if (this.onDefeat) this.onDefeat(m.x, m.z, m.y);
  }
  clearProjectiles() {
    for (const p of this.projs) this.scene.remove(p.mesh);
    this.projs.length = 0;
    if (this.m) {
      for (const s of this.m.slams) { this.scene.remove(s.mesh); s.mesh.material.dispose(); }
      this.m.slams.length = 0;
    }
  }

  // ---------------------------------------------------------------- update
  strike(player, damage, kind) {
    const fight = this.encounter;
    if (this.m.phase === 1) {
      if (fight.field?.sentinel) return;
      if (fight.time - fight.entryTimes.get(player) < 5 || fight.time - fight.lastStrike < 1.25) return;
      fight.lastStrike = fight.time;
    }
    this.onPlayerHit?.(damage, kind);
  }
  canSee(player) {
    const m = this.m, p = player.pos;
    const dx = p.x - m.x, dz = p.z - m.z, dy = p.y + player.eyeH - m.y - 4;
    const dist = Math.hypot(dx, dy, dz);
    return dist < .01 || this.world.rayHit(m.x, m.y + 4, m.z, dx/dist, dy/dist, dz/dist, dist) === Infinity;
  }
  update(dt, t, player, alive) {
    const m = this.m;
    if (!m || m.state === 'gone') return;
    const G = this.G;
    const px = player.pos.x, pz = player.pos.z;
    const d = Math.hypot(px - m.x, pz - m.z);
    m.hurtT = Math.max(0, m.hurtT - dt);
    if (m.state === 'dormant') return;
    if (m.state === 'dying') {
      m.deadT += dt;
      const k = clamp(m.deadT / 3, 0, 1);
      m.eye = 1 - k;
      // drops to its knees, then topples forward
      m.model.position.y = -0.45 * clamp(k * 2, 0, 1);
      m.model.rotation.x = k > 0.5 ? (k - 0.5) * 2 * 1.45 : 0;
      m.armL.sh.rotation.x = lerp(m.armL.sh.rotation.x, 0.3, dt * 2); m.armR.sh.rotation.x = lerp(m.armR.sh.rotation.x, 0.3, dt * 2);
      m.legL.hp.rotation.x = lerp(0, -1.5, clamp(k * 2, 0, 1)); m.legL.kn.rotation.x = lerp(0, 1.5, clamp(k * 2, 0, 1));
      m.legR.hp.rotation.x = m.legL.hp.rotation.x; m.legR.kn.rotation.x = m.legL.kn.rotation.x;
      if (k > 0.5 && !m.dustDone) { m.dustDone = true; _a.set(m.x, m.y + 0.3, m.z); this.fx.emit(_a, 40, 0xb8a070, 4, 1.2, { x: 0, y: 1, z: 0 }, 5); this.audio.slam(_a); }
      this.applyEyes();
      if (k >= 1) m.state = 'dead';
      return;
    }
    if (m.state === 'dead') return;

    // ---------------- fight
    const speedLimit = m.phase === 1 ? 2.4 : 9.5;
    const toYaw = Math.atan2(px - m.x, pz - m.z);
    m.eye = 1;
    m.summonCool -= dt;
    if (!alive) { m.act = null; this.pose(dt, t); this.place(); this.updateProjectiles(dt, player, false); return; }
    if (m.act) this.runAction(dt, t, player, d, toYaw);
    else {
      m.cool -= dt;
      // Approach in separate lanes, then strafe while facing the player.
      const lane = this.lane || 0;
      const approach = Math.atan2(px - G.x, pz - G.z);
      const offset = lane * 5 + 1.8 * Math.sin(t * .95 + lane);
      const reach = 4;
      const tx = px - Math.sin(approach) * reach + Math.cos(approach) * offset;
      const tz = pz - Math.cos(approach) * reach - Math.sin(approach) * offset;
      const travel = Math.hypot(tx - m.x, tz - m.z);
      let speed = this.encounter.field?.sentinel ? 0 : Math.min(speedLimit, travel / dt);
      if (m.hurtT > 0) speed *= 0.4;
      m.yaw = turn(m.yaw, toYaw, 3.2 * dt);
      if (speed > 0) {
        m.x += (tx - m.x) / travel * speed * dt;
        m.z += (tz - m.z) / travel * speed * dt;
        const limit = m.phase === 1 ? 24 : 25;
        const radius = Math.hypot(m.x - G.x, m.z - G.z);
        if (radius > limit) {
          m.x = G.x + (m.x - G.x) * limit / radius;
          m.z = G.z + (m.z - G.z) * limit / radius;
        }
        this.world.resolve(m, 1.5, m.y);
      }
      m.speed = damp(m.speed, speed, 6, dt);
      if (m.cool <= 0 && (m.phase === 2 || this.caster || d < 3.4 * S) && this.canSee(player)) this.choose(d);
    }
    this.pose(dt, t);
    this.place();
    this.updateProjectiles(dt, player, alive);
    this.updateSlams(dt, player);
  }

  choose(d) {
    const m = this.m, ph = m.phase, r = Math.random();
    const cooldown = ph === 1 ? 2.6 : .85;
    let type;
    if (ph === 1 && this.caster) type = 'bandage';
    else if (ph === 2 && d < 7 * S && r < .28) type = 'slam';
    else if (d < 3.4 * S) type = 'melee';
    else if (ph === 2 && m.summonCool <= 0 && r < .25 && this.zombies.count('summon') < 5) type = 'summon';
    else if (ph === 2 && r < .6 && d < 40) type = 'grab';
    else type = 'bandage';
    const dur = { bandage: 0.5, grab: 0.7, summon: 1.1, slam: 0.8, melee: 0.42 }[type];
    m.act = { type, dur, done: false, volley: ph === 2 && type === 'bandage' ? 2 : 1 };
    m.actT = 0;
    m.cool = cooldown * rand(0.8, 1.2);
    m.head.getWorldPosition(_a);
    if (type === 'summon') { m.summonCool = 14; this.audio.mummyChant(_a); }
    else if (type === 'slam') this.audio.mummyRoar(_a);
  }

  runAction(dt, t, player, d, toYaw) {
    const m = this.m, a = m.act;
    m.actT += dt;
    m.speed = damp(m.speed, 0, 8, dt);
    if (a.type !== 'roar' && a.type !== 'grabhold') m.yaw = turn(m.yaw, toYaw, 3 * dt);
    if (a.type === 'roar') { if (m.actT > a.dur) m.act = null; return; }
    if (!a.done && m.actT >= a.dur) {
      a.done = true;
      if (a.type === 'bandage' || a.type === 'grab') this.launch(a.type, player);
      else if (a.type === 'summon') this.summon(player);
      else if (a.type === 'slam') this.slam();
      else if (a.type === 'melee' && d < 3.8 * S && this.onPlayerHit && this.canSee(player)) { this.strike(player, m.phase === 1 ? 7.2 : 16, 'mummy'); m.head.getWorldPosition(_a); this.audio.zAttack(_a); }
    }
    if (a.done && a.type === 'bandage' && a.volley > 1 && m.actT > a.dur + 0.25) { a.volley--; this.launch('bandage', player); m.actT = a.dur; }
    const wait = a.type === 'grab' ? 0.15 : 0.3;
    if (a.done && m.actT > a.dur + wait && !(a.type === 'grab' && m.grab)) m.act = null;
  }

  handPos(out, side = 1) { (side > 0 ? this.m.armR : this.m.armL).el.localToWorld(out.set(0, -0.42, 0.05)); return out; }

  launch(type, player) {
    const m = this.m, hand = this.handPos(new THREE.Vector3(), 1);
    const tgt = _b.set(player.pos.x, player.pos.y + player.eyeH - 0.5, player.pos.z);
    const dist = hand.distanceTo(tgt), speed = type === 'grab' ? 34 : 30;
    tgt.x += player.vx * (dist / speed) * 0.6; tgt.z += player.vz * (dist / speed) * 0.6;
    const dir = new THREE.Vector3().subVectors(tgt, hand).normalize();
    const magic = this.caster && m.phase === 1;
    const mesh = magic ? new THREE.Mesh(this.encounter.orbGeo, this.encounter.orbMat)
      : new THREE.Mesh(this.stripGeo, this.stripMat);
    if (!magic) mesh.scale.set(type === 'grab' ? 3.6 : 2.4, type === 'grab' ? 3.6 : 2.4, 0.1);
    this.scene.add(mesh);
    this.projs.push({ type, magic, start: hand, dir, len: 0, speed, max: type === 'grab' ? 45 : 60, state: 'fly', mesh, t: 0 });
    this.audio.bandageWhip(hand);
  }
  summon(player) {
    const G = this.G, ch = G.chamber, n = 2;
    for (let k = 0; k < n; k++) {
      for (let att = 0; att < 12; att++) {
        const a = Math.random() * 6.28, r = rand(6, 14), x = clamp(player.pos.x + Math.cos(a) * r, ch.x0 + 3, ch.x1 - 3), z = clamp(player.pos.z + Math.sin(a) * r, ch.z0 + 3, ch.z1 - 3);
        if (Math.hypot(x - player.pos.x, z - player.pos.z) < 4 || this.world.blocked(x, z, 0.8)) continue;
        const e = this.zombies.spawnBuried(Math.random() < 0.3 ? 'runner' : 'walker', x, z, 'summon', 99);
        this.zombies.emerge(e);
        break;
      }
    }
  }
  slam() {
    const m = this.m;
    const mesh = new THREE.Mesh(this.ringGeo, this.ringMat.clone()); mesh.position.set(m.x, m.y + 0.15, m.z); this.scene.add(mesh);
    m.slams.push({ mesh, r: 0.5, hit: false });
    _a.set(m.x, m.y + 0.2, m.z); this.fx.emit(_a, 50, 0xc8a870, 9, 1.0, { x: 0, y: 0.8, z: 0 }, 6); this.audio.slam(_a);
  }

  updateSlams(dt, player) {
    const m = this.m;
    for (let i = m.slams.length - 1; i >= 0; i--) {
      const s = m.slams[i];
      s.r += 20 * dt;
      s.mesh.scale.set(s.r, 1, s.r); s.mesh.material.opacity = clamp(1 - s.r / 24, 0, 0.8);
      const d = Math.hypot(player.pos.x - m.x, player.pos.z - m.z);
      const airborne = player.pos.y - this.world.hgt(player.pos.x, player.pos.z) > 0.45;
      if (!s.hit && Math.abs(d - s.r) < 1.3 && !airborne && this.canSee(player)) { s.hit = true; if (this.onPlayerHit) this.onPlayerHit(30, 'slam'); }
      if (s.r > 24) { this.scene.remove(s.mesh); s.mesh.material.dispose(); m.slams.splice(i, 1); }
    }
  }

  updateProjectiles(dt, player, alive) {
    const m = this.m;
    for (let i = this.projs.length - 1; i >= 0; i--) {
      const p = this.projs[i];
      p.t += dt;
      if (p.state === 'fly') {
        const step = p.speed * dt;
        const tip = _a.copy(p.start).addScaledVector(p.dir, p.len);
        const wallT = this.world.rayHit(tip.x, tip.y, tip.z, p.dir.x, p.dir.y, p.dir.z, step);
        let hit = false;
        if (alive) {
          _b.set(player.pos.x, player.pos.y + 0.2, player.pos.z); _c.set(player.pos.x, player.pos.y + player.eyeH, player.pos.z);
          const tp = rayCapsuleT(tip, p.dir, _b, _c, p.type === 'grab' ? 0.75 : 0.55);
          if (tp >= 0 && tp <= step && tp < wallT) hit = true;
        }
        if (hit) {
          p.len += step; p.state = p.type === 'grab' ? 'hold' : 'retract';
          if (p.type === 'grab') { m.grab = p; p.holdT = 1.7; if (this.onGrab) this.onGrab(p); if (this.onPlayerHit) this.onPlayerHit(18, 'grab'); m.act = { type: 'grabhold', dur: 99, done: true }; }
          else if (this.onPlayerHit) this.strike(player, m.phase === 1 ? 6.3 : 14, 'bandage');
          this.audio.impact(tip, 'flesh');
        } else if (wallT !== Infinity || p.len > p.max) { p.len += Math.min(step, wallT === Infinity ? step : wallT); p.state = 'retract'; this.fx.emit(_a.copy(p.start).addScaledVector(p.dir, p.len), 6, 0xc8b890, 1.5, 0.4, null, 5); }
        else p.len += step;
      } else if (p.state === 'hold') {
        // the bandage stays wrapped round the player, dragging them in
        this.handPos(p.start, 1);
        const tgt = _b.set(player.pos.x, player.pos.y + 1.1, player.pos.z);
        p.dir.subVectors(tgt, p.start); p.len = p.dir.length(); p.dir.normalize();
        p.holdT -= dt;
        if (p.holdT <= 0 || !alive) { p.state = 'retract'; m.grab = null; if (this.onGrab) this.onGrab(null); if (m.act && m.act.type === 'grabhold') m.act = null; }
      } else {
        p.len -= 40 * dt;
        if (p.len <= 0) { this.scene.remove(p.mesh); this.projs.splice(i, 1); continue; }
      }
      if (p.magic) {
        if (p.state !== 'fly') {
          this.scene.remove(p.mesh);
          this.projs.splice(i, 1);
        } else {
          p.mesh.position.copy(p.start).addScaledVector(p.dir,p.len);
          this.fx.emit(p.mesh.position, 2, 0x45eedd, 1, .23, null, 3);
        }
        continue;
      }
      // keep the strip stretched from its start to the tip
      p.mesh.position.copy(p.start);
      p.mesh.lookAt(_d.copy(p.start).add(p.dir));
      p.mesh.scale.z = Math.max(0.05, p.len);
    }
  }

  // ---------------------------------------------------------------- animation
  place() {
    const m = this.m;
    m.root.position.set(m.x, m.y, m.z);
    m.root.rotation.y = m.yaw;
  }
  applyEyes() {
    const m = this.m;
    m.eyes.forEach((e) => e.material.color.setRGB(m.eye * 0.3, m.eye * 1.0, m.eye * 0.85));
    if (m.emisMat) {
      if (m.hurtT > 0) {
        m.emisMat.emissive.setHex(0xfff2cc);
        m.emisMat.emissiveIntensity = 1.8;
      } else if (m.phase === 2) {
        m.emisMat.emissive.setHex(0x65ffe3);
        m.emisMat.emissiveIntensity = 0.2 + m.eye * 1.35;
      } else {
        m.emisMat.emissive.setHex(this.isPharaoh ? 0x70ffd0 : 0xff9c38);
        m.emisMat.emissiveIntensity = 0.15 + m.eye * 0.7;
      }
    }
    m.glow.material.opacity = m.eye * 0.9;
  }
  pose(dt, t = 0) {
    const m = this.m;
    this.applyEyes();
    m.model.position.y = damp(m.model.position.y, 0, 4, dt);
    m.walk += dt * (1 + m.speed * 2.2);
    const A = clamp(m.speed / 1.6, 0, 1), ph = m.walk;
    // a slow, unsettling stagger
    m.legL.hp.rotation.set(Math.sin(ph) * 0.45 * A, 0, 0.04); m.legR.hp.rotation.set(-Math.sin(ph) * 0.45 * A, 0, -0.04);
    m.legL.kn.rotation.x = Math.max(0, -Math.cos(ph)) * 0.5 * A + 0.05; m.legR.kn.rotation.x = Math.max(0, Math.cos(ph)) * 0.5 * A + 0.05;
    let aL = -0.25 + Math.sin(ph) * 0.15 * A, aR = -0.25 - Math.sin(ph) * 0.15 * A, eL = -0.3, eR = -0.3, lean = 0.12, zL = 0.12, zR = -0.12;
    let headX = -0.05 + Math.sin(t * 0.9) * 0.05, headZ = Math.sin(t * 0.6) * 0.12;
    const a = m.act;
    if (a) {
      const k = clamp(m.actT / a.dur, 0, 1);
      if (a.type === 'bandage' || a.type === 'grab') { aR = lerp(-0.3, -2.0, k); eR = lerp(-0.3, -1.6, k); if (a.done) { aR = -1.4; eR = 0; } if (a.type === 'grab') { aL = aR; eL = eR; } }
      if (a.type === 'grabhold') { aR = -1.3; eR = -0.6; lean = -0.1; }
      if (a.type === 'summon') { aL = aR = lerp(-0.3, -2.9, k); zL = 0.4; zR = -0.4; headX = -0.4; }
      if (a.type === 'slam') { aL = aR = a.done ? -0.3 : lerp(-0.3, -3.0, k); lean = a.done ? 0.7 : -0.15; eL = eR = 0; }
      if (a.type === 'melee') { aR = a.done ? -0.6 : lerp(-0.4, -2.6, k); lean = a.done ? 0.4 : 0; }
      if (a.type === 'roar') { aL = aR = -1.0; zL = 0.8; zR = -0.8; headX = -0.45; lean = -0.2; }
    }
    if (m.hurtT > 0) lean -= 0.15;
    m.armL.sh.rotation.set(aL, 0, zL); m.armR.sh.rotation.set(aR, 0, zR);
    m.armL.el.rotation.x = eL; m.armR.el.rotation.x = eR;
    m.torso.rotation.set(lean, Math.sin(ph * 0.5) * 0.08 * A, 0);
    m.head.rotation.set(headX, 0, headZ);
    if (m.armL.strip) m.armL.strip.rotation.x = Math.sin(t * 3) * 0.3;
    if (m.armR.strip) m.armR.strip.rotation.x = Math.sin(t * 3 + 1) * 0.3;
    m.waist.forEach((s, i) => { s.rotation.x = Math.sin(t * 2.4 + i) * 0.25 * (0.4 + A); });
  }
}
function turn(a, b, max) { let d = Math.atan2(Math.sin(b - a), Math.cos(b - a)); return a + clamp(d, -max, max); }

// The party and solo game use the same encounter. Clients replay only poses
// and spell effects, never rolling a second attack or awarding a second Eye.
export class Mummy extends Guardian {
  constructor(...args) {
    super(...args);
    this.isPharaoh = true;
    this.wings = [new Guardian(...args), new Guardian(...args)];
    this.actors = [this, ...this.wings];
    this.wings[0].caster = true;
    this.orbGeo = new THREE.IcosahedronGeometry(.44, 2);
    this.orbMat = new THREE.MeshBasicMaterial({color: 0x71ffef});
    this.party = [];
    for (const actor of this.actors) actor.encounter = this;
    this.halo = new THREE.Mesh(new THREE.RingGeometry(.98, 1, 96).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff9852, transparent: true, opacity: .8 }));
    this.light = new THREE.PointLight(0xffcd82, 0, 56);
    this.halo.visible = false;
  }
  build(G) {
    if (this.m) this.unload();
    super.build(G);
    this.field = null;
    this.nextMagic = 3;
    this.nextPull = 6;
    this.paused = false;
    this.entryTimes = new WeakMap();
    this.lastStrike = -Infinity;
    this.illusions = false;
    this.wings.forEach((actor, i) => {
      actor.build(G);
      actor.lane = i ? 1 : -1;
      Object.assign(actor.m, { x: G.x - 4, y: G.F, z: G.z + actor.lane * 6, yaw: -Math.PI / 2 });
      actor.m.root.visible = !this.defeated;
      actor.pose(0);
      actor.place();
    });
    this.halo.position.set(G.x, G.F + .13, G.z);
    this.light.position.set(G.x, G.F + 10, G.z);
    this.scene.add(this.halo, this.light);
    this.refreshArena();
  }
  unload() {
    for (const actor of this.wings) actor.unload();
    this.scene.remove(this.halo, this.light);
    this.field = null;
    super.unload();
  }
  get active() { return !this.paused && !this.defeated && this.actors.some(a => a.m?.state === 'fight'); }
  inChamber(body) {
    if (!this.m) return false;
    const { x, y, z } = body.pos, c = this.G.chamber;
    return x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1 && Math.abs(y - this.G.F) < 8;
  }
  get hpFrac() {
    if (!this.m) return 0;
    return this.m.phase === 2 ? this.m.hp / MCFG.hp :
      this.actors.reduce((sum, a) => sum + a.m.hp, 0) / (3 * MCFG.guardHp);
  }
  awaken() {
    super.wake();
    for (const [i, a] of this.wings.entries()) {
      if (a.m.state === 'dormant') Object.assign(a.m, { state: 'fight', cool: 5 + i * 2, eye: 1 });
    }
  }
  rayHit(o, d, maxT) {
    if (!this.m || this.defeated) return null;
    let hit = super.rayHit(o, d, maxT);
    if (this.m.phase === 1) for (const a of this.wings)
      hit = a.rayHit(o, d, hit?.t ?? maxT) || hit;
    if (!hit) return null;
    const apply = hit.apply;
    hit.apply = amount => {
      if (this.m.phase === 1) this.awaken();
      const result = apply(amount);
      this.advancePhase();
      return result;
    };
    return hit;
  }
  advancePhase() {
    if (this.defeated || this.m.phase !== 1 || this.actors.some(a => a.m.hp > 0)) return;
    const m = this.m;
    this.field = null;
    Object.assign(m, { phase: 2, state: 'fight', hp: MCFG.hp, eye: 1, x: this.G.x - 6,
      y: this.G.F, z: this.G.z, act: { type: 'roar', dur: 1.5 }, actT: 0, cool: .5 });
    m.root.visible = true;
    this.place();
    this.audio.mummyRoar(m.root.position, true);
    this.refreshArena();
    this.onPhase?.();
  }
  refreshArena() {
    this.halo.visible = this.active;
    const final = this.m.phase === 2;
    this.halo.scale.setScalar(final ? 27 : 19);
    this.halo.material.color.setHex(final ? 0x65ffe3 : 0xff9852);
    this.light.intensity = this.active ? (final ? 760 : 340) : 0;
  }
  // Apply to each player, including non-targeted teammates inside the vortex.
  influence(body, dt, predictOnly = false) {
    if (!this.inChamber(body)) {
      this.entryTimes?.delete(body);
      return;
    }
    if (!this.active || !this.field) return;
    const p = body.pos;
    const f = this.field;
    const dx = f.x - p.x, dz = f.z - p.z, r = Math.hypot(dx, dz);
    if (r >= f.radius) return;
    if (f.sentinel) {
      // Bound the whole step by the nearest living body, even on a slow frame.
      let step = Math.min(16 * dt, r - 5);
      for (const a of this.actors) if (a.m.hp > 0)
        step = Math.min(step, Math.hypot(p.x-a.m.x,p.z-a.m.z) - 5);
      if (step <= 0) return;
      const x = p.x, z = p.z;
      p.x += dx * step/r; p.z += dz * step/r;
      this.world.resolve(p,.4,p.y);
      if (this.actors.some(a => a.m.hp > 0 && Math.hypot(p.x-a.m.x,p.z-a.m.z)<5)) {
        p.x = x; p.z = z;
      }
      return;
    }
    const k = Math.min(1, dt * (3 + 8 * f.age / f.duration) / Math.max(.01, r));
    p.x += dx * k; p.z += dz * k;
    if (!predictOnly && r < 5 && f.age >= f.duration - .5) this.poison(body);
    this.world.resolve(p, .4, p.y);
  }
  poison(body) {
    if (!body.poison && this.party.length > 1 &&
        this.party.filter(b => b.poison > 0).length >= this.party.length - 1) return;
    body.poison = 6;
    body.stamina = 0;
    body.sprinting = false;
  }
  update(dt, t, player, alive) {
    if (!this.m) return;
    if (!this.defeated && (!alive || !this.inChamber(player))) {
      this.entryTimes.delete(player);
      if (this.active) {
        this.paused = true;
        this.refreshArena();
        this.field = null;
        if (this.m.grab) this.onGrab?.(null);
        for (const actor of this.actors) {
          actor.clearProjectiles();
          actor.m.grab = actor.m.act = null;
          actor.m.cool = Math.max(actor.m.cool, 2);
        }
      }
      return;
    }
    this.paused = false;
    this.time = t;
    if (!this.entryTimes.has(player)) this.entryTimes.set(player, t);
    if (this.m.phase === 1 && !this.defeated) {
      if (this.wings[0].m.state === 'dormant' && player.pos.x > this.G.x) {
        // Swap attack lanes at the east door so the guards do not cross.
        this.wings[0].lane = 1;
        this.wings[1].lane = -1;
      }
      this.awaken();
      if (this.field && (this.field.age += dt) >= this.field.duration) this.field = null;
      if ((this.nextPull -= dt) <= 0) {
        const source = this.actors.find(a => a.active && a.canSee(player));
        if (source) {
          const {x,y,z} = source.m;
          this.field = {x,y,z,age:0,start:t,pull:true,sentinel:true,radius:34,duration:1.5};
          this.nextPull = 11;
          this.onMagic?.(this.field);
        }
      }
      const opening = t - this.entryTimes.get(player) < 5;
      if (opening) for (const actor of this.actors) actor.m.cool = Math.max(actor.m.cool, dt + .1);
      super.update(dt, t, player, alive);
      for (const a of this.wings) {
        a.onPlayerHit = this.onPlayerHit;
        if (a.m.state !== 'dormant') a.update(dt, t, player, alive);
      }
      // Keep three distinct silhouettes even when crossing paths.
      for (let i = 0; i < this.actors.length; i++) {
        const a = this.actors[i], m = a.m;
        if (m.state !== 'fight') continue;
        for (let j = 0; j < i; j++) {
          const other = this.actors[j].m;
          if (other.state !== 'fight') continue;
          const dx = m.x - other.x, dz = m.z - other.z, d = Math.hypot(dx, dz);
          if (d >= 4) continue;
          m.x += (d ? dx / d : a.lane) * (4 - d);
          m.z += (d ? dz / d : 0) * (4 - d);
          this.world.resolve(m, 1.5, m.y);
          a.place();
        }
      }
      this.advancePhase();
    } else {
      if (this.field && (this.field.age += dt) >= this.field.duration) this.field = null;
      if (this.active && alive && (this.nextMagic -= dt) <= 0 &&
          Math.hypot(player.pos.x - this.G.x, player.pos.z - this.G.z) < 30) {
        this.nextMagic = 13;
        this.field = { x: player.pos.x, y: this.G.F, z: player.pos.z, age: 0,
          start: t, pull: true, radius: 16, duration: 4.2 };
        this.onMagic?.(this.field);
      }
      super.update(dt, t, player, alive);
    }
    this.refreshArena();
  }
  die() {
    super.die();
    if (this.m.phase === 2) this.field = null;
    this.refreshArena();
  }
  // The two fallen sentinels return only in the poisoned player's view.
  // Their combat states stay dead, so they cannot attack or absorb a shot.
  visions(player, t, dt) {
    const show = this.active && this.m.phase === 2 && player.poison > 0;
    if (!show && !this.illusions) return;
    this.illusions = show;
    for (const [i, a] of this.wings.entries()) {
      const m = a.m;
      m.root.visible = show;
      if (!show) continue;
      const angle = player.yaw + (i ? 1 : -1) * (.53 + .2 * Math.sin(t * 2.4));
      m.x = player.pos.x - Math.sin(angle) * 12;
      m.z = player.pos.z - Math.cos(angle) * 12;
      m.y = this.G.F + .5 + .5 * Math.sin(t * 4 + i);
      m.yaw = angle;
      m.eye = 1;
      m.speed = 2;
      a.pose(dt, t);
      a.place();
    }
  }
  // A time-stamped snapshot lets late arrivals see an ongoing spell.
  replay(data, dt, t) {
    if (!this.m) return;
    this.defeated = data.defeated;
    this.paused = data.paused;
    if (data.field && data.field.start !== this.field?.start) this.onMagic?.(data.field);
    this.field = data.field;
    data.actors.forEach((state, i) => {
      const a = this.actors[i];
      const { x, y, z, yaw, ...pose } = state;
      const snap = a.m.phase !== state.phase || Math.hypot(a.m.x - x, a.m.z - z) > 4;
      const k = snap ? 1 : 1 - Math.exp(-20 * dt);
      a.m.x = lerp(a.m.x, x, k);
      a.m.y = lerp(a.m.y, y, k);
      a.m.z = lerp(a.m.z, z, k);
      const angle = yaw - a.m.yaw;
      a.m.yaw += Math.atan2(Math.sin(angle), Math.cos(angle)) * k;
      Object.assign(a.m, pose);
      a.m.root.visible = !this.defeated && !['gone','dead'].includes(state.state);
      if (!a.m.root.visible) return;
      a.pose(dt, t);
      a.place();
    });
    this.refreshArena();
  }
}
