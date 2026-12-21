import { randomBytes, createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { Worker } from 'node:worker_threads';
import { Room, Server, ServerError, type Client } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';

const codes = new Set<string>();
const savedWorlds = new Set<string>();
function digest(key: unknown, domain: string) {
  if (typeof key !== 'string' || !/^([a-f0-9]{32}|[a-f0-9]{64})$/.test(key)) return '';
  return createHash('sha256')
    .update(domain + '|' + key)
    .digest('hex');
}
const origins = (
  process.env.ALLOWED_ORIGINS || 'http://localhost:8080,http://127.0.0.1:8080,https://deadwood-dun.vercel.app'
)
  .split(',')
  .map((v) => v.trim());
function label(value: unknown, max: number) {
  if (typeof value !== 'string' || !/^[\p{L}\p{N} _-]+$/u.test(value) || !value.trim() || value.length > max)
    throw new ServerError(400, 'Invalid name');
  return value.trim();
}
type Member = {
  lastSync?: number;
  identity: string;
  name: string;
  survivor: string;
  ready: boolean;
  online: boolean;
  slot: number;
  budget: number;
  refill: number;
  chat: number;
  rttMs?: number;
  pingId?: number;
  pingAt?: number;
};
class Expedition extends Room {
  members = new Map<string, Member>();
  host = '';
  title = '';
  started = false;
  initialized = false;
  worker?: Worker;
  worldKey = '';
  pingTimer?: ReturnType<typeof setInterval>;
  settings = { seed: 1337, level: 'Standard', ff: false, late: true, loss: false };

  async onCreate(options: any) {
    this.maxMessagesPerSecond = 90;
    if (codes.size >= (Number(process.env.MAX_ROOMS) || 4)) throw new ServerError(503, 'Server busy');
    this.title = label(options.title, 32);
    if (![2, 3, 4].includes(options.capacity)) throw new ServerError(400, 'Invalid capacity');
    this.maxClients = options.capacity;
    const { seed = 1337, level = 'Standard', ff = false, late = true, loss = false } = options;
    if (
      !Number.isInteger(seed) ||
      seed < 0 ||
      seed > 65535 ||
      !['Easy', 'Standard', 'Hard'].includes(level) ||
      ![ff, late, loss].every((v) => typeof v === 'boolean')
    )
      throw new ServerError(400, 'Invalid settings');
    this.settings = { seed, level, ff, late, loss };
    if (options.save) {
      if (!process.env.WORLD_DB) throw new ServerError(400, 'Persistence disabled');
      this.worldKey = digest(options.save, JSON.stringify([this.title, seed, level, ff, loss]));
      if (!this.worldKey || savedWorlds.has(this.worldKey))
        throw new ServerError(409, 'World already active');
      savedWorlds.add(this.worldKey);
    }
    do {
      this.roomId =
        seed.toString(16).padStart(4, '0').toUpperCase() + randomBytes(5).toString('hex').toUpperCase();
    } while (codes.has(this.roomId));
    codes.add(this.roomId);
    await this.setPrivate(true);
    this.pingTimer = setInterval(() => {
      if (!this.started) return;
      const now = performance.now();
      for (const client of this.clients) {
        const m = this.members.get(client.sessionId);
        if (!m?.online) continue;
        const pid = ((m.pingId || 0) + 1) | 0;
        m.pingId = pid;
        m.pingAt = now;
        client.send('srvping', pid);
      }
    }, 2000);
    this.pingTimer.unref?.();
    this.onMessage('*', (client, type, data) => {
      const id = client.sessionId,
        member = this.members.get(id);
      if (!member?.online) return;
      const now = performance.now();
      member.budget = Math.min(50, member.budget + (now - member.refill) * 0.04);
      member.refill = now;
      if (member.budget < 1) return;
      member.budget--;
      if (!this.started) {
        if (type === 'ready' && typeof data === 'boolean') member.ready = data;
        else if (
          type === 'start' &&
          this.host === id &&
          this.members.size >= 2 &&
          [...this.members.values()].every((p) => p.ready && p.online)
        ) {
          this.started = true;
          if (!late) void this.lock();
          this.worker = new Worker(new URL('../server/worker.mjs', import.meta.url), {
            workerData: { ...this.settings, worldKey: this.worldKey },
          });
          this.worker.on('message', ({ to, event, payload }) => {
            if (event === 'initialized') {
              this.initialized = true;
              this.roster();
              return;
            }
            if (to) this.clients.find((c) => c.sessionId === to)?.send(event, payload);
            else this.broadcast(event, payload);
          });
          this.worker.on('error', (error) => {
            console.error(error);
            void this.disconnect();
          });
        } else return;
        this.roster();
      } else if (type === 'ping' && Number.isFinite(data)) client.send('pong', data);
      else if (type === 'srvpong' && Number.isInteger(data) && member.pingAt && data === member.pingId) {
        const sample = now - member.pingAt;
        member.pingAt = 0;
        if (sample >= 0 && sample < 5000) {
          member.rttMs = member.rttMs === undefined ? sample : member.rttMs + (sample - member.rttMs) * 0.3;
          this.worker?.postMessage({ id, type: 'rtt', data: { rttMs: member.rttMs } });
        }
      }
      else if (type === 'chat' && typeof data === 'string' && now - member.chat > 700) {
        const line = data
          .replace(/[<>\p{C}]/gu, '')
          .trim()
          .slice(0, 140);
        if (line) this.broadcast('notice', member.name + ' · ' + line);
        member.chat = now;
      } else if (['enter', 'input', 'action', 'sync'].includes(String(type))) {
        if (type === 'enter' || type === 'sync') {
          if (member.lastSync && now - member.lastSync < 500) return;
          member.lastSync = now;
        }
        this.worker?.postMessage({
          id,
          type,
          data,
          slot: member.slot,
          name: member.name,
          identity: member.identity,
        });
      }
    });
  }
  roster() {
    const players = [...this.members].map(([id, { name, survivor, ready, slot, online }]) => ({
      id,
      name,
      survivor,
      ready,
      slot,
      online,
    }));
    this.broadcast('roster', {
      players,
      host: this.host,
      title: this.title,
      capacity: this.maxClients,
      started: this.started,
      initialized: this.initialized,
      dev: process.env.DEADWOOD_DEV === '1',
      ...this.settings,
    });
  }
  onJoin(client: Client, options: any) {
    const name = label(options.name, 18);
    const identity = this.worldKey ? digest(options.identity, 'player:' + this.worldKey) : '';
    if (this.worldKey && (!identity || [...this.members.values()].some((m) => m.identity === identity)))
      throw new ServerError(403, 'Player already connected');
    if (this.started && !this.settings.late) throw new ServerError(403, 'Session closed');
    const slot = [0, 1, 2, 3].find((i) => ![...this.members.values()].some((p) => p.slot === i))!;
    this.members.set(client.sessionId, {
      name,
      survivor: ['mara', 'lena', 'eli', 'jonah'].includes(options.survivor) ? options.survivor : 'eli',
      identity,
      slot,
      online: true,
      ready: this.started,
      budget: 50,
      refill: performance.now(),
      chat: -Infinity,
    });
    this.host ||= client.sessionId;
    this.roster();
    if (this.started) this.broadcast('notice', name + ' joined');
  }
  onDrop(client: Client) {
    const member = this.members.get(client.sessionId);
    if (!member || !this.started) return;
    member.online = false;
    if (this.host === client.sessionId) this.host = [...this.members].find(([, p]) => p.online)?.[0] ?? '';
    this.worker?.postMessage({ id: client.sessionId, type: 'pause' });
    this.roster();
    this.allowReconnection(client, Number(process.env.RECONNECT_SECONDS || 45));
  }
  onReconnect(client: Client) {
    const member = this.members.get(client.sessionId);
    if (!member) return;
    member.online = true;
    this.host ||= client.sessionId;
    this.roster();
    this.worker?.postMessage({ id: client.sessionId, type: 'sync' });
  }
  onLeave(client: Client) {
    const id = client.sessionId,
      member = this.members.get(id);
    if (!member) return;
    member.online = false;
    if (this.host === id) this.host = [...this.members].find(([, p]) => p.online)?.[0] ?? '';
    this.members.delete(id);
    this.worker?.postMessage({ id, type: 'leave' });
    if (this.started) this.broadcast('notice', member.name + ' left');
    this.roster();
  }
  async onDispose() {
    if (this.pingTimer) clearInterval(this.pingTimer);
    codes.delete(this.roomId);
    if (this.worker && this.worldKey) {
      const worker = this.worker;
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          void worker.terminate();
          resolve();
        }, 5000);
        worker.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
        worker.postMessage({ type: 'shutdown' });
      });
    } else void this.worker?.terminate();
    savedWorlds.delete(this.worldKey);
  }
}

if (process.env.NODE_ENV === 'production' && !process.env.ALLOWED_ORIGINS)
  throw Error('Set ALLOWED_ORIGINS to the exact frontend origin');
const http = createServer();
const server = new Server({
  transport: new WebSocketTransport({
    server: http,
    maxPayload: 4096,
    verifyClient: ({ origin }: { origin: string }) => !origin || origins.includes(origin),
  }),
});
server.define('expedition', Expedition);
await server.listen(Number(process.env.PORT || 2567), process.env.HOST || '127.0.0.1');
// Guard both the HTTP seat reservation and the WebSocket upgrade.
const handlers = http.listeners('request');
http.removeAllListeners('request');
const requests = new Map<string, number>();
setInterval(() => requests.clear(), 60000).unref();
http.on('request', (req, res) => {
  if (req.url === '/health') return res.end('ok');
  if (req.headers.origin && !origins.includes(req.headers.origin)) return res.writeHead(403).end();
  if (!req.url?.startsWith('/matchmake/')) return res.writeHead(404).end();
  const ip = req.socket.remoteAddress ?? '';
  const count = (requests.get(ip) || 0) + 1;
  requests.set(ip, count);
  if (count > 180) return res.writeHead(429).end();
  if (Number(req.headers['content-length']) > 4096 || req.headers['transfer-encoding'])
    return res.writeHead(413).end();
  for (const handle of handlers) handle.call(http, req, res);
});
console.log('Expedition service ready');
