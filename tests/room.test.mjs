import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { Client } from '@colyseus/sdk';
import { setTimeout as sleep } from 'node:timers/promises';

async function until(check) {
  for (let i = 0; i < 600; i++) {
    if (check()) return;
    await sleep(20);
  }
  assert.fail('Timed out: ' + check);
}

test('private room, readiness, movement, late join, capacity and promotion', async (t) => {
  const child = spawn(process.execPath, ['dist/server.js'], {
    env: { ...process.env, PORT: '32567' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const rooms = [];
  t.after(async () => {
    await Promise.all(rooms.filter((r) => r.connection.isOpen).map((r) => r.leave()));
    child.kill();
  });
  let ready = false;
  child.stdout.on('data', (b) => {
    if (String(b).includes('service ready')) ready = true;
  });
  await until(() => ready);
  assert.equal(await (await fetch('http://127.0.0.1:32567/health')).text(), 'ok');
  const denied = await fetch('http://127.0.0.1:32567/matchmake/create/expedition', {
    method: 'POST',
    headers: { Origin: 'https://untrusted.invalid' },
  });
  assert.equal(denied.status, 403);
  const client = new Client('ws://127.0.0.1:32567');
  function watch(r) {
    r.reconnection.enabled = false;
    rooms.push(r);
    r.onMessage('roster', (s) => (r.list = s));
    r.entities = new Map();
    r.onMessage('frame', (s) => {
      for (const e of s.entities) r.entities.set(e.id, e);
      r.latest = s;
    });
    r.onMessage('notice', (text) => (r.notice = text));
    return r;
  }
  await assert.rejects(client.joinById('BADCODE', { name: 'guest' }), /not found|not exist/i);
  const a = watch(await client.create('expedition', { name: 'Ada', title: 'Pines', capacity: 4 }));
  const join = async (name) => watch(await client.joinById(a.roomId, { name }));
  const b = await join('Bea');
  await until(() => b.list?.players.length === 2);
  a.send('start');
  a.send('ready', true);
  b.send('ready', true);
  await until(() => a.list.players.every((p) => p.ready));
  assert.equal(a.list.started, false);
  b.send('start');
  await sleep(100);
  assert.equal(a.list.started, false);
  a.send('start');
  await until(() => b.list.started);
  a.send('enter');
  b.send('enter');
  await until(() => b.entities.get(a.sessionId)?.kind === 'player');
  const startX = b.entities.get(a.sessionId).x;
  a.send('input', { mask: 1, yaw: -0.9, pitch: 0, seq: 1 });
  await until(() => b.entities.get(a.sessionId)?.x > startX + 0.2);
  a.send('pose', { x: 900, seq: 2 });
  a.send('input', { mask: 0, yaw: 0.45, pitch: 0, seq: 2 });
  await until(() => b.entities.get(a.sessionId)?.yaw === 0.45);
  assert.ok(b.entities.get(a.sessionId).x < startX + 3);
  const c = await join('Cal');
  c.send('enter');
  await until(() => c.entities.get(a.sessionId)?.yaw === 0.45);
  const d = await join('Dan');
  d.send('enter');
  await until(() => d.latest?.team.length === 4);
  const secret = d.reconnectionToken;
  d.connection.close();
  await until(() => b.list.players.some((p) => !p.online));
  const resumed = watch(await client.reconnect(secret));
  resumed.send('sync');
  await until(() => resumed.latest?.team.length === 4);
  assert.equal(resumed.sessionId, d.sessionId);
  await until(() => b.list.players.length === 4);
  await assert.rejects(join('Extra'), /locked|full/i);
  await a.leave();
  await until(() => b.list.host === b.sessionId);
  assert.ok(b.list.started);
});
