import { replicas } from './replicas.js';
import { SWORD, buildSword, swordPose } from './sword.js';
import { bbModels } from './model-pack.js';
import { expAlpha, lerpAngle, smoothPos, updateRttStats } from './net-smooth.js';
import { isConsoleOpen } from './dev-console.js';
import * as THREE from '../lib/three.module.min.js';

export const SURVIVORS = {
  mara: { label: 'Mara · Woman', coat: 0x852f39, skin: 0xa76f50, hair: 0x261e1b, style: 'braid' },
  lena: { label: 'Lena · Woman', coat: 0x365577, skin: 0xe0b08a, hair: 0x613622, style: 'bob' },
  eli: { label: 'Eli · Man', coat: 0x48746c, skin: 0xc48e71, hair: 0x493b38, style: 'cap' },
  jonah: { label: 'Jonah · Man', coat: 0xa47842, skin: 0x704831, hair: 0x221b19, style: 'beard' },
};

function avatar(name, id) {
  const survivor = SURVIVORS[id] ?? SURVIVORS.eli;
  const group = new THREE.Group();
  group.name = 'Teammate ' + name;
  function box(x, y, z, w, h, d, color, parent = group) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }
  const bodyAsset = bbModels.survivor;
  let legs;
  if (bodyAsset?.group && bodyAsset.materials?.[0] && bodyAsset.parts?.torso && bodyAsset.parts?.head && bodyAsset.parts?.arm_l && bodyAsset.parts?.arm_r && bodyAsset.parts?.leg_l && bodyAsset.parts?.leg_r) {
    const baseMat = bodyAsset.materials[0];
    // Clone material only for the coat tint; geometry and 128x128 atlas stay shared.
    const coatMat = baseMat.clone();
    coatMat.color.setHex(survivor.coat);
    const torsoGroup = bodyAsset.parts.torso;
    let torsoSrc = null;
    torsoGroup.traverse((o) => { if (!torsoSrc && o.isMesh) torsoSrc = o; });
    if (torsoSrc) {
      const torsoMesh = new THREE.Mesh(torsoSrc.geometry, coatMat);
      torsoMesh.name = torsoSrc.name || 'torso_mesh';
      torsoGroup.updateMatrixWorld(true);
      torsoSrc.matrixWorld.decompose(torsoMesh.position, torsoMesh.quaternion, torsoMesh.scale);
      torsoMesh.castShadow = false;
      torsoMesh.receiveShadow = false;
      torsoMesh.userData.sharedGeo = true;
      torsoMesh.userData.sharedTex = true;
      // Keep torsoMesh at group.children[0] so tests/browser.mjs coat tint check stays exact.
      group.add(torsoMesh);
    }
    const attach = (name, mat, sharedMat) => {
      const part = bodyAsset.parts[name].clone(true);
      part.traverse((o) => {
        if (!o.isMesh) return;
        o.material = mat;
        o.castShadow = false;
        o.receiveShadow = false;
        if (sharedMat) o.userData.shared = true;
        else {
          o.userData.sharedGeo = true;
          o.userData.sharedTex = true;
        }
      });
      group.add(part);
      return part;
    };
    const head = attach('head', baseMat, true);
    if (survivor.style === 'braid') box(0.09, 0.07, 0.19, 0.10, 0.44, 0.12, survivor.hair, head);
    if (survivor.style === 'bob') {
      box(0, 0.18, 0.165, 0.36, 0.36, 0.10, survivor.hair, head);
      for (const side of [-1, 1]) box(side * 0.175, 0.18, 0.025, 0.07, 0.33, 0.25, survivor.hair, head);
    }
    if (survivor.style === 'cap') box(0, 0.32, -0.215, 0.34, 0.045, 0.19, survivor.hair, head);
    if (survivor.style === 'beard') box(0, 0.05, -0.145, 0.29, 0.14, 0.12, survivor.hair, head);
    attach('arm_l', coatMat, false);
    attach('arm_r', coatMat, false);
    legs = [attach('leg_r', baseMat, true), attach('leg_l', baseMat, true)];
  } else {
    box(0, 1.1, 0, 0.48, 0.68, 0.32, survivor.coat);
    box(0, 1.61, 0, 0.32, 0.34, 0.32, survivor.skin);
    box(0, 1.78, 0, 0.34, 0.13, 0.34, survivor.hair);
    if (survivor.style === 'braid') box(0.09, 1.51, 0.175, 0.10, 0.44, 0.12, survivor.hair);
    if (survivor.style === 'bob') {
      box(0, 1.62, 0.155, 0.36, 0.36, 0.10, survivor.hair);
      for (const side of [-1, 1]) box(side * 0.158, 1.62, 0.025, 0.07, 0.33, 0.25, survivor.hair);
    }
    if (survivor.style === 'cap') box(0, 1.76, -0.20, 0.34, 0.045, 0.19, survivor.hair);
    if (survivor.style === 'beard') box(0, 1.49, -0.13, 0.29, 0.14, 0.12, survivor.hair);
    box(0, 0.85, 0, 0.49, 0.075, 0.34, 0x292624);
    box(0, 1.15, 0.21, 0.39, 0.49, 0.19, 0x685037);
    legs = [-1, 1].map((side) => {
      box(0.32 * side, 1.09, 0, 0.14, 0.64, 0.2, survivor.coat);
      return box(0.13 * side, 0.4, 0, 0.21, 0.8, 0.23, 0x344257);
    });
  }
  const prop = new THREE.Group();
  prop.position.set(0.26, 1.15, -0.36);
  const propBox = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.12, 0.68), new THREE.MeshLambertMaterial({ color: 0x20242a }));
  prop.add(propBox);
  const gunSpecs = [
    ['rifle', 0.85, 0.02, 0.14],
    ['glock', 1.0, 0.05, 0.05],
    ['sniper', 0.9, 0.02, 0.18],
  ];
  const heldGuns = gunSpecs.map(([name, sc, py, pz]) => {
    const asset = bbModels[name];
    if (!asset?.group) return null;
    // Clone hierarchy only so geometry, MeshLambertMaterial, and textures stay shared.
    const model = asset.group.clone(true);
    model.scale.setScalar(sc);
    model.position.set(0, py, pz);
    model.visible = false;
    model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
        o.userData.shared = true;
      }
    });
    prop.add(model);
    return model;
  });
  group.add(prop);
  const sword = buildSword().group;
  if (bbModels.ember_blade?.group) {
    sword.traverse((o) => { if (o.isMesh) o.userData.shared = true; });
  }
  sword.visible = false;
  group.add(sword);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas) }));
  let lastHp;
  function setHealth(health) {
    const hp = Math.ceil(health);
    if (hp === lastHp) return;
    lastHp = hp;
    ctx.clearRect(0, 0, 512, 72);
    ctx.fillStyle = '#101820dd';
    ctx.fillRect(0, 0, 512, 72);
    ctx.fillStyle = hp ? 'white' : '#ff9283';
    ctx.font = 'bold 38px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(name + ' · ' + (hp ? hp + ' HP' : 'DOWN'), 256, 46, 490);
    ctx.fillStyle = hp > 30 ? '#73efbb' : '#ff9283';
    ctx.fillRect(0, 62, 512 * hp / 100, 10);
    label.material.map.needsUpdate = true;
  }
  label.scale.set(2, 0.28, 1);
  label.position.y = 2.12;
  group.add(label);
  return { group, legs, prop, propBox, heldGuns, sword, setHealth, swing: 1, target: new THREE.Vector3(), yaw: 0 };
}

export function setupMultiplayer(context) {
  const {
    scene,
    G,
    world,
    minimap,
    player,
    startGame,
    showScreen,
    toMenu,
    SEED,
    keys,
    weapon,
    inventory,
    settings,
    applyQuality,
  } = context;
  let survivor = 'eli';
  try {
    const saved = localStorage.getItem('deadwood-survivor');
    if (Object.hasOwn(SURVIVORS, saved)) survivor = saved;
  } catch {}
  const selectors = ['survivor', 'mp-survivor'].map(id => document.getElementById(id));
  function selectSurvivor(id) {
    survivor = id;
    for (const select of selectors) for (const card of select.children)
      card.setAttribute('aria-pressed', String(card.dataset.survivor === id));
    weapon.setSleeveColor(SURVIVORS[id].coat);
    try { localStorage.setItem('deadwood-survivor', id); } catch {}
  }
  for (const select of selectors) {
    for (const [id, preset] of Object.entries(SURVIVORS)) {
      const card = document.createElement('button');
      card.type = 'button';
      card.dataset.survivor = id;
      card.setAttribute('aria-label', preset.label);
      const portrait = document.createElement('span');
      portrait.className = 'survivor-portrait ' + preset.style;
      portrait.setAttribute('aria-hidden', 'true');
      for (const key of ['coat','skin','hair']) portrait.style.setProperty('--'+key, '#'+preset[key].toString(16).padStart(6,'0'));
      for (const layer of ['jacket','head','hair']) {
        const part = document.createElement('i');
        part.className = layer;
        portrait.append(part);
      }
      const name = document.createElement('span');
      name.textContent = preset.label.split(' · ')[0];
      card.append(portrait,name);
      card.addEventListener('click', () => selectSurvivor(id));
      select.append(card);
    }
  }
  selectSurvivor(survivor);
  const state = replicas(context);
  const team = document.getElementById('team'),
    log = document.getElementById('team-log');
  const info = document.getElementById('team-info'),
    chat = document.getElementById('team-chat');
  let client,
    nextPing = 0,
    lastHud = 0,
    marker,
    connected = false;
  const lines = [];
  function showLog() {
    log.textContent = (G.chat ? lines : lines.slice(-4)).join('\n');
    log.scrollTop = log.scrollHeight;
  }
  function notice(text) {
    const reading = G.chat && log.scrollTop + log.clientHeight < log.scrollHeight - 2;
    const offset = log.scrollTop;
    lines.push(text);
    if (lines.length > 40) lines.shift();
    showLog();
    if (reading) log.scrollTop = offset;
  }
  function sendDelayed(targetRoom, type, payload) {
    const lag = Math.max(0, Math.round(G.simLag || 0));
    if (!lag) {
      targetRoom.send(type, payload);
      return;
    }
    setTimeout(() => {
      if (connected && room === targetRoom) targetRoom.send(type, payload);
    }, lag);
  }
  function action(kind, extra = {}) {
    if (connected && G.online && !G.waiting) sendDelayed(room, 'action', { kind, ...extra });
  }
  const reviveNear = () => [...peers.values()].some((p) => p.down && player.pos.distanceTo(p.target) < 3);
  addEventListener(
    'keydown',
    (e) => {
      if (!G.online || G.mode !== 'playing' || isConsoleOpen()) return;
      if (G.chat || e.code === 'Enter' || e.code === 'KeyY') {
        e.stopImmediatePropagation();
        if (!G.chat) {
          e.preventDefault();
          if (e.repeat) return;
          G.chat = true;
          chat.hidden = false;
          showLog();
          chat.focus();
          for (const k in keys) keys[k] = false;
          G.mouseDown = G.adsHeld = false;
        } else if (e.code === 'PageUp' || e.code === 'PageDown') {
          e.preventDefault();
          log.scrollTop += log.clientHeight * (e.code === 'PageUp' ? -1 : 1);
        } else if (!e.isComposing && (e.code === 'Enter' || e.code === 'Escape')) {
          e.preventDefault();
          if (e.repeat) return;
          if (e.code === 'Enter' && chat.value.trim() && connected) room.send('chat', chat.value);
          chat.value = '';
          chat.hidden = true;
          chat.blur();
          G.chat = false;
          showLog();
        }
        return;
      }
      if (minimap.big && /^(Digit|Numpad)[123]$/.test(e.code)) {
        e.stopImmediatePropagation();
        e.preventDefault();
        const target = minimap.team[Number(e.code.at(-1)) - 1];
        if (!e.repeat && target && connected && !G.waiting && !G.down) {
          action('teleport', { id: target.id });
          minimap.toggle();
        }
        return;
      }
      const id = { KeyZ: 'Enemy', KeyL: 'Loot', KeyP: 'Destination', KeyV: 'Danger', KeyN: 'Help' }[e.code];
      if (id && !e.repeat) action('ping', { id });
    },
    true,
  );
  const el = (id) => document.getElementById('mp-' + id);
  const status = (text) => (el('status').textContent = text);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const configured = window.DEADWOOD_SERVER_URL || (local ? 'ws://127.0.0.1:2567' : '');
  const peers = new Map();
  let hosting,
    room,
    roster,
    attempt = 0,
    seq = 0,
    last = 0, lastMask = 0;

  function remove(id) {
    if (!peers.has(id)) return;
    const { group } = peers.get(id);
    scene.remove(group);
    const disposedMats = new Set();
    group.traverse(part => {
      if (!part.material || part.userData?.shared) return;
      if (!part.isSprite && !part.userData?.sharedGeo) part.geometry.dispose();
      if (!part.userData?.sharedTex) part.material.map?.dispose();
      if (!disposedMats.has(part.material)) {
        disposedMats.add(part.material);
        part.material.dispose();
      }
    });
    peers.delete(id);
  }

  function leave() {
    attempt++;
    const previous = room;
    room = roster = null;
    G.waiting = G.online = G.chat = connected = false;
    chat.hidden = team.hidden = true;
    chat.value = '';
    minimap.team = [];
    info.textContent = '';
    document.getElementById('btn-restart').hidden = false;
    weapon.network = inventory.network = null;
    state.clear();
    castTimes.clear();
    lines.length = 0;
    log.textContent = '';
    marker = null;
    if (SEED !== 1337) {
      sessionStorage.removeItem('deadwood-entry');
      location.reload();
    }
    previous?.leave();
    for (const k in keys) keys[k] = false;
    for (const id of peers.keys()) remove(id);
  }

  function open(host) {
    hosting = host;
    el('endpoint').parentElement.hidden = !!configured;
    el('endpoint').required = !configured;
    if (!configured) {
      try {
        el('endpoint').value = localStorage.getItem('deadwood-server') || '';
      } catch {}
    }
    el('heading').textContent = host ? 'Host Multiplayer' : 'Join Multiplayer';
    for (const key of ['title', 'cap', 'seed', 'level', 'ff', 'late', 'loss', 'save', 'key']) {
      const disabled = key === 'key' ? host : !host;
      el(key).disabled = el(key).parentElement.hidden = disabled;
    }
    el('form').hidden = el('connect').disabled = false;
    el('lobby').hidden = true;
    el('options').textContent = '';
    status(configured ? '' : 'Enter the secure WebSocket address of your group’s co-op server.');
    showScreen('online');
  }

  function render(state) {
    roster = state;
    const { players, started, host, capacity, title } = state;
    const me = players.find((p) => p.id === room.sessionId);
    if (!me) return;
    for (const id of peers.keys()) if (!players.some((p) => p.id === id)) remove(id);
    el('form').hidden = true;
    el('lobby').hidden = false;
    el('options').textContent =
      'Seed ' +
      state.seed +
      ' · ' +
      state.level +
      ' · Friendly fire ' +
      (state.ff ? 'on' : 'off') +
      ' · Late joins ' +
      (state.late ? 'on' : 'off') +
      ' · ' +
      (state.loss ? 'Drop' : 'Keep') +
      ' inventory';
    el('heading').textContent = title;
    el('list').textContent = players
      .map(
        (p) =>
          p.name +
          (p === me ? ' (you)' : '') +
          (p.id === host ? ' · Host' : '') +
          (p.ready ? ' · Ready' : ' · Waiting'),
      )
      .join('\n');
    el('ready').hidden = started;
    el('ready').textContent = me.ready ? 'Unready' : 'Ready';
    el('start').hidden = started || host !== me.id;
    el('start').disabled = players.length < 2 || !players.every((p) => p.ready);
    el('enter').hidden = !started || !state.initialized;
    status(
      'Connected · ' +
        players.length +
        '/' +
        capacity +
        (started
          ? state.initialized
            ? ' · In session'
            : ' · Generating world…'
          : ' · Everyone must ready up'),
    );
  }

  const castTimes = new Map();
  function receive({ updates }) {
    for (const p of updates) {
      const member = roster?.players.find((m) => m.id === p.id);
      if (!member || p.id === room.sessionId) continue;
      if (!peers.has(p.id)) {
        const peer = avatar(member.name, member.survivor);
        peer.group.position.set(p.x, p.y, p.z);
        peer.group.rotation.y = p.yaw;
        peer.group.visible = false;
        peers.set(p.id, peer);
        scene.add(peer.group);
      }
      const peer = peers.get(p.id);
      peer.setHealth(p.health);
      peer.target.set(p.x, p.y, p.z);
      peer.vx = p.vx;
      peer.vz = p.vz;
      peer.lead = 0;
      peer.yaw = p.yaw;
      peer.down = p.down;
      peer.sword.visible = p.gun === 3;
      peer.prop.visible = !peer.sword.visible;
      if (!peer.sword.visible) {
        const activeGun = peer.heldGuns[p.gun] ?? null;
        for (const m of peer.heldGuns) if (m) m.visible = m === activeGun;
        peer.propBox.visible = !activeGun;
        peer.propBox.scale.z = [1, 0.42, 1.35][p.gun] ?? 1;
      }
      if (peer.shots !== undefined && peer.shots !== p.shots) {
        if (peer.sword.visible) peer.swing = 0;
        else peer.prop.rotation.x = 0.28;
      }
      peer.shots = p.shots;
      peer.group.rotation.z = p.down ? 1.3 : 0;
      peer.group.scale.y = p.crouching ? 0.72 : 1;
    }
  }

  document.getElementById('btn-host').onclick = () => open(true);
  document.getElementById('btn-join').onclick = () => open(false);
  el('back').onclick = () => {
    leave();
    showScreen('menu');
  };
  el('copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(room.roomId);
      status('Room code copied');
    } catch {
      status('Select the room code to copy it manually.');
    }
  };
  el('ready').onclick = () => room.send('ready', !roster.players.find((p) => p.id === room.sessionId).ready);
  el('start').onclick = () => room.send('start');
  el('enter').onclick = () => {
    G.waiting = G.online = true;
    team.hidden = false;
    document.getElementById('btn-restart').hidden = true;
    weapon.network = inventory.network = action;
    applyQuality(settings.quality);
    startGame();
    room.send('enter');
    const { slot } = roster.players.find((p) => p.id === room.sessionId);
    player.pos.x -= slot * 1.3;
    player.pos.z += slot;
    player.pos.y = world.hgt(player.pos.x, player.pos.z);
  };
  el('form').onsubmit = async (event) => {
    event.preventDefault();
    const token = ++attempt;
    const name = el('name').value.trim(),
      code = el('key').value.trim().toUpperCase();
    if (!name || (hosting && !el('title').value.trim())) return status('Enter a non-empty name.');
    if (!hosting && !/^[A-F0-9]{14}$/.test(code)) return status('Invalid room code.');
    const seed = hosting ? Number(el('seed').value) : parseInt(code.slice(0, 4), 16);
    let endpoint = configured;
    if (!endpoint) {
      let url;
      try {
        url = new URL(el('endpoint').value);
      } catch {
        return status('Enter a valid wss:// address.');
      }
      if (
        url.protocol !== 'wss:' ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== '/'
      )
        return status('Use a wss:// hostname without a path or credentials.');
      endpoint = url.origin;
      try {
        localStorage.setItem('deadwood-server', endpoint);
      } catch {}
    }
    const options = {
      name,
      survivor,
      seed,
      title: el('title').value.trim(),
      capacity: +el('cap').value,
      level: el('level').value,
      ff: el('ff').checked,
      late: el('late').checked,
      loss: el('loss').checked,
      save: el('save').checked,
    };
    if (seed !== SEED) {
      sessionStorage.setItem('deadwood-entry', JSON.stringify({ ...options, hosting, code }));
      location.reload();
      return;
    }
    el('connect').disabled = true;
    status('Connecting…');
    try {
      const { Client } = await import('../lib/colyseus-client.js');
      if (token !== attempt) return;
      client = new Client(endpoint);
      const secret = (label) => {
        const key = endpoint + '|' + label;
        let value = localStorage.getItem(key);
        if (!value) {
          value = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
            n.toString(16).padStart(2, '0'),
          ).join('');
          localStorage.setItem(key, value);
        }
        return value;
      };
      try {
        options.identity = secret('deadwood-player-' + name);
        if (options.save && hosting) options.save = secret('deadwood-world-' + options.title + '-' + seed);
      } catch {
        if (options.save && hosting) throw Error('Storage unavailable');
      }
      const joined = hosting
        ? await client.create('expedition', options)
        : await client.joinById(code, { name, survivor, identity: options.identity });
      if (token !== attempt) return joined.leave();
      bind(joined);
    } catch (error) {
      if (token !== attempt) return;
      el('connect').disabled = false;
      status(
        /Persistence disabled|already active|already connected|Storage unavailable/i.test(error.message)
          ? error.message
          : /locked|full/i.test(error.message)
            ? 'Room full.'
            : /not found|not exist/i.test(error.message)
              ? 'Invalid or expired room code.'
              : 'Multiplayer unavailable. Check the client build and server.',
      );
    }
  };

  function restore() {
    let pending;
    try {
      pending = JSON.parse(sessionStorage.getItem('deadwood-entry'));
      sessionStorage.removeItem('deadwood-entry');
    } catch {}
    if (!pending) return;
    open(pending.hosting);
    for (const key of ['name', 'seed', 'level', 'title']) el(key).value = pending[key];
    for (const key of ['ff', 'late', 'loss', 'save']) el(key).checked = pending[key];
    el('cap').value = pending.capacity;
    el('key').value = pending.code;
    el('form').requestSubmit();
  }

  function bind(joined) {
    room = joined;
    connected = true;
    el('code').textContent = joined.roomId;
    joined.onMessage('roster', (data) => {
      if (room === joined) {
        G.serverDev = !!data.dev;
        render(data);
      }
    });
    joined.onMessage('frame', (data) => {
      const applyFrame = () => {
        if (G.online && room === joined) {
          for (const { kind, id, cast } of data.entities) {
            if (kind !== 'player' || !cast || castTimes.get(id) === cast.start) continue;
            castTimes.set(id, cast.start);
            context.ultimates.play(cast, Math.max(0, data.seconds - cast.start));
          }
          state.frame(data, joined.sessionId, (p) => receive({ updates: [p] }), remove);
          minimap.team = (roster?.players ?? [])
            .filter(m => m.online && m.id !== joined.sessionId)
            .sort((a, b) => a.slot - b.slot)
            .flatMap(m => {
              const member = state.team.find(p => p.id === m.id);
              return member ? [{ ...member, name: m.name }] : [];
            });
        }
      };
      const lag = Math.max(0, Math.round(G.simLag || 0));
      if (lag) setTimeout(applyFrame, lag);
      else applyFrame();
    });
    joined.onMessage('hit', (data) => weapon.hooks.onHit(data, data.zone));
    joined.onMessage('notice', notice);
    joined.onMessage('marker', (data) => {
      marker = { ...data, until: performance.now() + 8000 };
    });
    joined.onMessage('srvping', (pid) => {
      if (room === joined && Number.isInteger(pid)) joined.send('srvpong', pid);
    });
    joined.onMessage('pong', (start) => {
      const rtt = Math.max(0, performance.now() - start);
      const st = updateRttStats({ pingMs: G.pingSmooth ?? null, jitterMs: G.jitter ?? null }, rtt);
      G.pingSmooth = st.pingMs;
      G.ping = Math.round(st.pingMs);
      G.jitter = Math.round(st.jitterMs);
    });
    joined.reconnection.enabled = false;
    joined.onLeave(async () => {
      if (room !== joined) return;
      connected = false;
      G.waiting = G.online;
      if (G.online) {
        for (let i = 0; i < 20 && room === joined; i++) {
          await new Promise((resolve) => setTimeout(resolve, 1500));
          if (room !== joined) return;
          try {
            const next = await client.reconnect(joined.reconnectionToken);
            if (room !== joined) return next.leave();
            bind(next);
            next.send('sync');
            notice('Reconnected');
            return;
          } catch {}
        }
      }
      if (room !== joined) return;
      room = null;
      if (G.online) toMenu();
      else leave();
      open(false);
      status('Disconnected. Join again using the room code.');
    });
  }

  function direction(p) {
    const x = p.x - player.pos.x,
      z = p.z - player.pos.z;
    const angle = Math.atan2(x, -z) + player.yaw;
    return (
      ['↑', '↗', '→', '↘', '↓', '↙', '←', '↖'][((Math.round((angle * 4) / Math.PI) % 8) + 8) % 8] +
      ' ' +
      Math.round(Math.hypot(x, z)) +
      'm'
    );
  }
  function update(dt) {
    const now = performance.now();
    if (G.chat && G.mode !== 'playing') {
      chat.blur();
      chat.hidden = true;
      G.chat = false;
      showLog();
    }
    if (connected) {
      const active = G.mode === 'playing' && !G.chat && !G.waiting && !G.down && !isConsoleOpen();
      const flags = [
        keys.KeyW,
        keys.KeyA,
        keys.KeyS,
        keys.KeyD,
        keys.ShiftLeft || keys.ShiftRight,
        keys.ControlLeft || keys.ControlRight || keys.KeyC,
        keys.Space,
        keys.KeyE,
      ];
      const mask = active ? flags.reduce((n, v, i) => (v ? n | (1 << i) : n), 0) : 0;
      if (now - last >= 50 || (mask !== lastMask && now - last >= 20)) {
        const dtSend = last > 0 ? Math.max(1, now - last) : 50;
        G.sendHz = Math.round(1000 / dtSend);
        last = now;
        lastMask = mask;
        sendDelayed(room, 'input', {
          mask,
          yaw: player.yaw,
          pitch: player.pitch,
          seq: ++seq,
          ads: G.adsHeld,
          sit: player.sitting,
          flash: G.flashOn,
        });
        state.predict(seq);
      }
      if (now > nextPing) {
        nextPing = now + 2000;
        room.send('ping', now);
      }
    }
    if (now - lastHud > 250) {
      lastHud = now;
      const rows = [
        room.roomId +
          ' · ' +
          roster.players.filter((p) => p.online).length +
          '/' +
          roster.capacity +
          ' · ' +
          (connected ? (G.ping ?? '…') + ' ms' : 'Reconnecting…'),
      ];
      minimap.team.forEach((p, i) => {
        const health = p.hp ? p.hp + ' HP' : 'DOWN';
        rows.push('[' + (i + 1) + '] ' + p.name + ' · ' + health + ' · ' + direction(peers.get(p.id)?.target ?? p));
      });
      if (marker?.until > now) rows.push(marker.name + ' · ' + marker.label + ' ' + direction(marker));
      if (G.waiting) rows.push('Synchronizing world…');
      rows.push(minimap.big ? '1–3 Teleport to teammate · M Close map' : 'Enter Chat · M Map & teleport');
      if (!minimap.big && !G.chat) rows.push('Z Enemy · L Loot · P Route · V Danger · N Help');
      const text = rows.join('\n');
      if (info.textContent !== text) info.textContent = text;
    }
    const alpha = expAlpha(15, dt);
    for (const peer of peers.values()) {
      const { group, legs, target, yaw, prop, sword } = peer;
      if (sword.visible) {
        peer.swing = Math.min(1, peer.swing + dt / SWORD.rate);
        sword.position.set(.31, .94, -.23);
        swordPose(sword, peer.swing);
      }
      prop.rotation.x *= 1 - alpha;
      group.visible = G.mode !== 'menu' && player.pos.distanceTo(target) > 0.55;
      const stride = Math.min(0.55, group.position.distanceTo(target)) * Math.sin(now * 0.012);
      legs[0].rotation.x = stride;
      legs[1].rotation.x = -stride;
      const step = Math.min(dt, 0.1 - peer.lead);
      peer.lead += step;
      target.x += peer.vx * step;
      target.z += peer.vz * step;
      smoothPos(group.position, target, 15, dt, 8);
      group.rotation.y = lerpAngle(group.rotation.y, yaw, alpha);
    }
    state.animate(dt, peers);
  }
  return { leave, update, action, restore, reviveNear };
}
