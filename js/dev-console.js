const READ_ONLY_CMDS = new Set(['help', 'clear', 'stats', 'ping']);

export const DEV_COMMANDS = {
  help: 'help [cmd]',
  clear: 'clear',
  god: 'god [on|off]',
  stamina: 'stamina [on|off]',
  ammo: 'ammo [on|off]',
  heal: 'heal',
  kit: 'kit',
  boss: 'boss',
  give: 'give <item|all> [count]',
  tp: 'tp <forest|desert|pyramid|wasteland|cult|spawn> | tp <x> <z>',
  time: 'time <day|night|dawn|dusk|0..24|reset>',
  speed: 'speed <0.5..6>',
  fly: 'fly [on|off]',
  spawn: 'spawn <walker|feral|brute|cultist|dog|horse|camel> [count]',
  killall: 'killall',
  stats: 'stats [on|off]',
  ping: 'ping',
  simlag: 'simlag <0..500>',
};

const COMMAND_LIST = Object.keys(DEV_COMMANDS);

const WEAPON_ALIASES = {
  rifle: 0,
  ak: 0,
  glock: 1,
  pistol: 1,
  sniper: 2,
  sword: 3,
  ember_blade: 3,
  blade: 3,
};

const ITEM_KEYS = ['ammo', 'med', 'battery', 'canned', 'water', 'grain', 'flesh', 'coin', 'bandage', 'relic', 'cloth'];
const SPAWN_KEYS = ['walker', 'feral', 'brute', 'cultist', 'dog', 'horse', 'camel'];

export function createConsoleState() {
  return {
    open: false,
    god: false,
    stamina: false,
    ammo: false,
    fly: false,
    speed: 1,
    timeOverride: null,
    perfHud: false,
    stats: false,
    simLag: 0,
    history: [],
    historyIdx: -1,
  };
}

export function isDevFlagActive(state) {
  return !!(
    state.god ||
    state.stamina ||
    state.ammo ||
    state.fly ||
    state.speed !== 1 ||
    state.timeOverride !== null ||
    state.simLag > 0
  );
}

function parseToggle(arg, current) {
  if (!arg) return !current;
  const v = arg.toLowerCase();
  if (v === 'on' || v === '1' || v === 'true') return true;
  if (v === 'off' || v === '0' || v === 'false') return false;
  return null;
}

function timeDarknessFromArg(arg) {
  const v = arg.toLowerCase();
  if (v === 'reset' || v === 'auto' || v === 'default') return { ok: true, value: null, label: 'auto' };
  if (v === 'day' || v === 'noon') return { ok: true, value: 0, label: 'day' };
  if (v === 'dawn') return { ok: true, value: 0.25, label: 'dawn' };
  if (v === 'dusk') return { ok: true, value: 0.6, label: 'dusk' };
  if (v === 'night' || v === 'midnight') return { ok: true, value: 1, label: 'night' };
  const h = Number(v);
  if (!Number.isFinite(h) || h < 0 || h > 24) return { ok: false };
  const norm = Math.abs(h - 12) / 12;
  const darkness = Math.max(0, Math.min(1, Math.pow(norm, 1.4)));
  return { ok: true, value: +darkness.toFixed(3), label: h + ':00' };
}

export function executeDevCommand(rawLine, ctx) {
  const line = String(rawLine || '').trim();
  if (!line) return { ok: true, lines: [] };
  const parts = line.split(/\s+/);
  const cmd = parts[0].toLowerCase();
  const args = parts.slice(1);
  const { state } = ctx;
  const isOnline = !!ctx.isOnline?.();
  const devAllowed = !isOnline || !!ctx.isDevAllowed?.();

  if (!Object.hasOwn(DEV_COMMANDS, cmd)) {
    return { ok: false, lines: ['Unknown command: ' + cmd + '. Type help.'] };
  }
  if (!READ_ONLY_CMDS.has(cmd) && !devAllowed) {
    return { ok: false, lines: ['Cheats disabled in online rooms'] };
  }

  switch (cmd) {
    case 'help': {
      if (args[0]) {
        const key = args[0].toLowerCase();
        if (!Object.hasOwn(DEV_COMMANDS, key)) return { ok: false, lines: ['No help for: ' + key] };
        return { ok: true, lines: [DEV_COMMANDS[key]] };
      }
      return { ok: true, lines: COMMAND_LIST.map((k) => DEV_COMMANDS[k]) };
    }
    case 'clear':
      return { ok: true, clear: true, lines: [] };
    case 'god': {
      const next = parseToggle(args[0], state.god);
      if (next === null) return { ok: false, lines: ['Usage: ' + DEV_COMMANDS.god] };
      state.god = next;
      ctx.onFlagsChange?.();
      return { ok: true, lines: ['God mode: ' + (next ? 'ON' : 'OFF')] };
    }
    case 'stamina': {
      const next = parseToggle(args[0], state.stamina);
      if (next === null) return { ok: false, lines: ['Usage: ' + DEV_COMMANDS.stamina] };
      state.stamina = next;
      ctx.onFlagsChange?.();
      return { ok: true, lines: ['Unlimited stamina: ' + (next ? 'ON' : 'OFF')] };
    }
    case 'ammo': {
      const next = parseToggle(args[0], state.ammo);
      if (next === null) return { ok: false, lines: ['Usage: ' + DEV_COMMANDS.ammo] };
      state.ammo = next;
      ctx.onFlagsChange?.();
      return { ok: true, lines: ['Unlimited ammo and battery: ' + (next ? 'ON' : 'OFF')] };
    }
    case 'fly': {
      const next = parseToggle(args[0], state.fly);
      if (next === null) return { ok: false, lines: ['Usage: ' + DEV_COMMANDS.fly] };
      state.fly = next;
      ctx.onFlagsChange?.();
      return { ok: true, lines: ['Fly mode: ' + (next ? 'ON' : 'OFF')] };
    }
    case 'stats': {
      const next = parseToggle(args[0], state.stats);
      if (next === null) return { ok: false, lines: ['Usage: ' + DEV_COMMANDS.stats] };
      state.stats = next;
      ctx.onFlagsChange?.();
      return { ok: true, lines: ['Telemetry overlay: ' + (next ? 'ON' : 'OFF')] };
    }
    case 'speed': {
      const v = Number(args[0]);
      if (!args[0] || !Number.isFinite(v) || v < 0.5 || v > 6) {
        return { ok: false, lines: ['Usage: ' + DEV_COMMANDS.speed] };
      }
      state.speed = v;
      ctx.onFlagsChange?.();
      return { ok: true, lines: ['Speed multiplier: ' + v.toFixed(2) + 'x'] };
    }
    case 'simlag': {
      const ms = Number(args[0]);
      if (!args[0] || !Number.isFinite(ms) || ms < 0 || ms > 500) {
        return { ok: false, lines: ['Usage: ' + DEV_COMMANDS.simlag] };
      }
      state.simLag = Math.round(ms);
      ctx.onFlagsChange?.();
      return { ok: true, lines: ['Simulated lag: ' + state.simLag + ' ms'] };
    }
    case 'time': {
      if (!args[0]) return { ok: false, lines: ['Usage: ' + DEV_COMMANDS.time] };
      const parsed = timeDarknessFromArg(args[0]);
      if (!parsed.ok) return { ok: false, lines: ['Usage: ' + DEV_COMMANDS.time] };
      state.timeOverride = parsed.value;
      ctx.onTimeChange?.(parsed.value);
      ctx.onFlagsChange?.();
      return { ok: true, lines: ['Time override: ' + parsed.label] };
    }
    case 'heal': {
      ctx.heal?.();
      return { ok: true, lines: ['Restored HP, stamina, and battery to 100%'] };
    }
    case 'kit': {
      ctx.heal?.();
      ctx.giveAll?.(10);
      return { ok: true, lines: ['Loaded full test kit'] };
    }
    case 'boss': {
      ctx.heal?.();
      ctx.giveAll?.(10);
      const tp = ctx.teleportNamed?.('pyramid');
      return { ok: true, lines: ['Loaded full test kit', tp || 'Teleported to pyramid'] };
    }
    case 'give': {
      if (!args[0]) return { ok: false, lines: ['Usage: ' + DEV_COMMANDS.give] };
      const key = args[0].toLowerCase();
      const count = args[1] !== undefined ? Math.floor(Number(args[1])) : 1;
      if (!Number.isFinite(count) || count < 1 || count > 99) {
        return { ok: false, lines: ['Count must be between 1 and 99'] };
      }
      if (key === 'all') {
        const res = ctx.giveAll?.(count);
        return { ok: true, lines: [res || 'Granted supplies and refilled weapons'] };
      }
      if (Object.hasOwn(WEAPON_ALIASES, key)) {
        const res = ctx.giveWeapon?.(WEAPON_ALIASES[key], key);
        return { ok: true, lines: [res || ('Equipped ' + key)] };
      }
      if (!ITEM_KEYS.includes(key)) {
        return { ok: false, lines: ['Unknown item: ' + key] };
      }
      const res = ctx.giveItem?.(key, count);
      return { ok: true, lines: [res || ('Granted ' + key + ' x' + count)] };
    }
    case 'tp': {
      if (args.length === 1) {
        const dest = args[0].toLowerCase();
        const res = ctx.teleportNamed?.(dest);
        if (!res) return { ok: false, lines: ['Unknown location: ' + dest] };
        return { ok: true, lines: [res] };
      }
      if (args.length >= 2) {
        const x = Number(args[0]);
        const z = Number(args[1]);
        if (!Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, lines: ['Usage: ' + DEV_COMMANDS.tp] };
        const res = ctx.teleportCoords?.(x, z);
        return { ok: true, lines: [res || ('Teleported to ' + x.toFixed(1) + ', ' + z.toFixed(1))] };
      }
      return { ok: false, lines: ['Usage: ' + DEV_COMMANDS.tp] };
    }
    case 'spawn': {
      const kind = (args[0] || '').toLowerCase();
      if (!SPAWN_KEYS.includes(kind)) return { ok: false, lines: ['Usage: ' + DEV_COMMANDS.spawn] };
      const count = args[1] !== undefined ? Math.floor(Number(args[1])) : 1;
      if (!Number.isFinite(count) || count < 1 || count > 10) {
        return { ok: false, lines: ['Spawn count must be between 1 and 10'] };
      }
      const res = ctx.spawnEntity?.(kind, count);
      return { ok: true, lines: [res || ('Spawned ' + count + ' ' + kind)] };
    }
    case 'killall': {
      const res = ctx.killAll?.();
      return { ok: true, lines: [res || 'Cleared active hostiles'] };
    }
    case 'ping': {
      const info = ctx.getNetInfo?.() || { pingMs: null, jitterMs: null, sendHz: 0 };
      const pText = info.pingMs === null || info.pingMs === undefined ? 'n/a' : Math.round(info.pingMs) + ' ms';
      const jText = info.jitterMs === null || info.jitterMs === undefined ? 'n/a' : Math.round(info.jitterMs) + ' ms';
      return { ok: true, lines: ['Ping: ' + pText + '  Jitter: ' + jText + '  Send: ' + (info.sendHz || 0) + ' Hz  SimLag: ' + state.simLag + ' ms'] };
    }
    default:
      return { ok: false, lines: ['Unhandled command: ' + cmd] };
  }
}

let activeConsole = null;

export function isConsoleOpen() {
  return !!activeConsole?.state.open;
}

export function createDevConsole(runtime) {
  const state = createConsoleState();
  const root = document.getElementById('dev-console');
  const logEl = document.getElementById('dev-log');
  const inputEl = document.getElementById('dev-input');
  const badgeEl = document.getElementById('dev-badge');
  const statsEl = document.getElementById('dev-stats');
  let fpsSmooth = 60;
  let msSmooth = 16.7;
  let statsAccum = 0;

  function appendLine(text, cls = '') {
    if (!logEl) return;
    const div = document.createElement('div');
    if (cls) div.className = cls;
    div.textContent = text;
    logEl.appendChild(div);
    while (logEl.children.length > 80) logEl.removeChild(logEl.firstChild);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function syncIndicators() {
    if (badgeEl) {
      const on = isDevFlagActive(state);
      badgeEl.hidden = !on;
      if (on) {
        const flags = [];
        if (state.god) flags.push('GOD');
        if (state.stamina) flags.push('STAM');
        if (state.ammo) flags.push('AMMO');
        if (state.fly) flags.push('FLY');
        if (state.speed !== 1) flags.push(state.speed.toFixed(1) + 'X');
        if (state.timeOverride !== null) flags.push('TIME');
        if (state.simLag > 0) flags.push('LAG ' + state.simLag);
        badgeEl.textContent = 'DEV ' + flags.join(' ');
      }
    }
    if (statsEl) {
      statsEl.hidden = !(state.stats || state.perfHud);
      statsEl.classList.toggle('expanded', !!state.stats);
    }
  }

  const ctx = {
    state,
    ...runtime,
    onFlagsChange: () => {
      runtime.onFlagsChange?.(state);
      syncIndicators();
    },
    onTimeChange: (v) => {
      runtime.onTimeChange?.(v);
      syncIndicators();
    },
  };

  function run(line) {
    const trimmed = String(line || '').trim();
    if (!trimmed) return;
    appendLine('> ' + trimmed, 'dev-cmd');
    state.history.push(trimmed);
    if (state.history.length > 50) state.history.shift();
    state.historyIdx = state.history.length;
    const res = executeDevCommand(trimmed, ctx);
    if (res.clear && logEl) logEl.textContent = '';
    for (const msg of res.lines) appendLine(msg, res.ok ? 'dev-ok' : 'dev-err');
    return res;
  }

  function setOpen(next) {
    state.open = !!next;
    if (root) root.hidden = !state.open;
    if (state.open) {
      runtime.onOpen?.();
      if (document.pointerLockElement) document.exitPointerLock();
      if (inputEl) {
        inputEl.value = '';
        inputEl.focus();
      }
    } else if (inputEl) {
      inputEl.blur();
    }
  }

  function toggle() {
    setOpen(!state.open);
  }

  function handleKeyDown(e) {
    if (e.code === 'Backquote' || e.code === 'F2') {
      e.preventDefault();
      e.stopPropagation();
      toggle();
      return true;
    }
    if (!state.open) return false;
    e.stopPropagation();
    if (e.code === 'Escape') {
      e.preventDefault();
      setOpen(false);
      return true;
    }
    if (e.code === 'Enter') {
      e.preventDefault();
      const val = inputEl ? inputEl.value : '';
      if (inputEl) inputEl.value = '';
      run(val);
      return true;
    }
    if (e.code === 'ArrowUp') {
      e.preventDefault();
      if (state.history.length && state.historyIdx > 0) {
        state.historyIdx--;
        if (inputEl) inputEl.value = state.history[state.historyIdx];
      }
      return true;
    }
    if (e.code === 'ArrowDown') {
      e.preventDefault();
      if (state.historyIdx < state.history.length - 1) {
        state.historyIdx++;
        if (inputEl) inputEl.value = state.history[state.historyIdx];
      } else {
        state.historyIdx = state.history.length;
        if (inputEl) inputEl.value = '';
      }
      return true;
    }
    if (e.code === 'Tab' && inputEl) {
      e.preventDefault();
      const cur = inputEl.value.trim().toLowerCase();
      if (!cur) return true;
      const hit = COMMAND_LIST.find((c) => c.startsWith(cur));
      if (hit) inputEl.value = hit + ' ';
      return true;
    }
    return true;
  }

  function setPerfHud(on) {
    state.perfHud = !!on;
    syncIndicators();
  }

  function updateStats(rawDt) {
    if (!(state.stats || state.perfHud) || !statsEl) return;
    const ms = Math.max(0.1, rawDt * 1000);
    const fps = 1000 / ms;
    msSmooth = msSmooth * 0.9 + ms * 0.1;
    fpsSmooth = fpsSmooth * 0.9 + fps * 0.1;
    statsAccum += rawDt;
    if (statsAccum < 0.15) return;
    statsAccum = 0;
    const net = runtime.getNetInfo?.() || {};
    if (!state.stats) {
      statsEl.textContent = net.pingMs != null
        ? Math.round(fpsSmooth) + ' FPS  ' + Math.round(net.pingMs) + ' ms'
        : Math.round(fpsSmooth) + ' FPS';
      return;
    }
    const info = runtime.getTelemetry?.() || {};
    const p = info.pos || { x: 0, y: 0, z: 0 };
    const flags = [];
    if (state.god) flags.push('god');
    if (state.stamina) flags.push('stam');
    if (state.ammo) flags.push('ammo');
    if (state.fly) flags.push('fly');
    if (state.speed !== 1) flags.push('spd:' + state.speed);
    if (state.timeOverride !== null) flags.push('time');
    if (state.simLag > 0) flags.push('lag:' + state.simLag);
    statsEl.textContent = [
      'FPS ' + Math.round(fpsSmooth) + ' (' + msSmooth.toFixed(1) + ' ms)',
      'PING ' + (net.pingMs != null ? Math.round(net.pingMs) : '-') + ' ms  JIT ' + (net.jitterMs != null ? Math.round(net.jitterMs) : '-') + ' ms',
      'POS ' + p.x.toFixed(1) + ', ' + p.y.toFixed(1) + ', ' + p.z.toFixed(1),
      'BIOME ' + (info.biome || 'unknown'),
      'CHEATS ' + (flags.length ? flags.join(' ') : 'none'),
    ].join('\n');
  }

  const api = { state, run, toggle, setOpen, setPerfHud, handleKeyDown, updateStats, syncIndicators, isOpen: () => state.open };
  activeConsole = api;
  if (logEl) appendLine('DEADWOOD dev console ready. Type help for commands.', 'dev-ok');
  syncIndicators();
  return api;
}
