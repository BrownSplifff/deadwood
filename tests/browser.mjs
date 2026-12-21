import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const full = process.argv.includes('--four');
const processes = [];
async function run(...args) {
  const child = spawn(process.execPath, args, {
    env: {
      ...process.env,
      NO_OPEN: '1',
      ALLOWED_ORIGINS: 'http://127.0.0.1:32568',
      COLYSEUS_LATENCY: full ? '100' : '0',
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  processes.push(child);
  await Promise.race([
    once(child.stdout, 'data'),
    once(child, 'exit').then(() => {
      throw Error('Startup failed');
    }),
  ]);
}
let browser;
try {
  await run('serve.mjs', '32568');
  browser = await chromium.launch({
    channel: 'chrome',
    args: [
      '--enable-unsafe-swiftshader',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  });
  const errors = [];
  async function page() {
    const p = await browser.newPage({ viewport: { width: 880, height: 640 } });
    p.on('pageerror', (e) => {
      console.error(e);
      errors.push(e);
    });
    p.setDefaultTimeout(60000);
    await p.addInitScript(() => {
      localStorage.setItem('deadwood-settings', '{"quality":"low"}');
      window.WebSocket = class extends WebSocket {
        send(packet) {
          // Discard every seventh movement message. TCP itself retransmits lost packets.
          if (
            window.omitInputs &&
            (ArrayBuffer.isView(packet) || packet instanceof ArrayBuffer) &&
            new TextDecoder().decode(packet).includes('input') &&
            ++window.inputs % 7 === 0
          )
            return;
          super.send(packet);
        }
        constructor(...args) {
          super(...args);
          window.testSocket = this;
          window.bytes = 0;
          this.addEventListener('message', (e) => (window.bytes += e.data.byteLength || 0));
        }
      };
    });
    await p.goto('http://127.0.0.1:32568/?debug');
    await p.waitForFunction(() => window.__dw);
    return p;
  }
  const a = await page();
  await a.waitForFunction(() => !document.querySelector('#btn-theme').hidden || __dw.score.track?.currentTime > 0);
  if (await a.isVisible('#btn-theme')) await a.click('#btn-theme');
  await a.waitForFunction(() => __dw.score.cue === 'last-light' && __dw.score.track.currentTime > 0);
  await a.click('#btn-settings');
  assert.equal(await a.evaluate(() => __dw.score.cue), null);
  await a.click('#settings .back');
  await a.click('#btn-play');
  await a.waitForFunction(() => __dw.G.mode === 'playing');
  assert.equal(await a.evaluate(() => __dw.score.track), null);
  await a.keyboard.down('/');
  await a.keyboard.down('/'); // ignore keyboard repeat
  await a.keyboard.up('/');
  assert.equal(await a.evaluate(() => __dw.player.speedMultiplier), undefined);
  await a.keyboard.press('/');
  assert.equal(await a.evaluate(() => __dw.player.speedMultiplier), undefined);
  assert.equal(await a.evaluate(() => __dw.player.solo), true);
  await a.keyboard.down('Tab');
  await a.keyboard.down('Tab');
  await a.keyboard.up('Tab');
  assert.equal(await a.isVisible('#inventory'), true);
  assert.equal(await a.isVisible('#pause'), false);
  await a.keyboard.press('Tab');
  await a.waitForFunction(() => __dw.G.mode === 'playing');
  await a.evaluate(() => {
    const boss = __dw.mummy;
    boss.build(__dw.world.desert.great);
    for (const sentinel of boss.actors) sentinel.damage(100000);
    boss.advancePhase();
  });
  await a.waitForFunction(() => __dw.mummy.m.phase === 2);
  assert.equal(await a.evaluate(() => __dw.score.cue), null);
  await a.evaluate(() => __dw.mummy.damage(100000));
  await a.waitForFunction(() => __dw.G.mode === 'credits' && __dw.score.track?.currentTime > 0);
  assert.equal(await a.evaluate(() => __dw.score.cue), 'relic');
  assert.equal(await a.isVisible('#end-credits'), true);
  await a.keyboard.press('Enter');
  await a.waitForFunction(() => __dw.G.mode === 'playing' && !__dw.score.track);
  assert.equal(await a.evaluate(() => __dw.inventory.eye), true);
  assert.equal(await a.isVisible('#end-credits'), false);
  await a.evaluate(async () => {
    await __dw.campaign.save();
    __dw.toMenu();
  });
  await a.click('#btn-continue');
  await a.click('#world-panel button');
  await a.waitForFunction(() => __dw.G.mode === 'playing');
  await a.evaluate(() => __dw.startWave());
  await a.waitForFunction(() => __dw.zombies.aliveCount() > 0);
  assert.equal(await a.evaluate(() => __dw.G.waveState), 'active');
  assert.equal(await a.evaluate(() => __dw.inventory.eye && !__dw.score.track), true);
  await a.evaluate(() => __dw.toMenu());
  assert.equal(await a.evaluate(() => __dw.score.cue), 'last-light');
  await a.click('#btn-host');
  assert.equal(await a.evaluate(() => __dw.score.cue), null);
  await a.fill('#mp-name', 'Ada');
  await a.click('#mp-connect');
  await a.waitForFunction(() => document.querySelector('#mp-status').textContent.includes('unavailable'));
  await a.click('#mp-back');
  console.log('Offline start OK');
  await run('dist/server.js');
  const b = await page();
  async function connect(p, host, name, code) {
    await p.click(host ? '#btn-host' : '#btn-join');
    await p.fill('#mp-name', name);
    await p.click(host ? '#mp-survivor [data-survivor=mara]' : '#mp-survivor [data-survivor=jonah]');
    if (host && full) await p.fill('#mp-seed', '712');
    if (!host) await p.fill('#mp-key', code);
    await p.click('#mp-connect');
    await p.waitForFunction(
      () =>
        !document.querySelector('#mp-lobby').hidden ||
        document.querySelector('#mp-status').textContent.includes('unavailable'),
    );
    assert.match(await p.textContent('#mp-status'), /Connected/);
    await p.click('#mp-ready');
  }
  await connect(a, true, 'Ada');
  await connect(b, false, 'Bea', await a.textContent('#mp-code'));
  const pages = [a, b];
  if (full) {
    const code = await a.textContent('#mp-code');
    for (const name of ['Cal', 'Dan']) {
      const p = await page();
      await connect(p, false, name, code);
      pages.push(p);
    }
  }
  await a.click('#mp-start');
  await Promise.all(pages.map((p) => p.click('#mp-enter')));
  console.log('Lobby OK');
  await b.waitForFunction(() => __dw.scene.getObjectByName('Teammate Ada')?.visible);
  assert.equal(await b.evaluate(() => __dw.scene.getObjectByName('Teammate Ada').children[0].material.color.getHex()), 0x852f39);
  if (full)
    await a.evaluate(() => {
      window.omitInputs = true;
      window.inputs = 0;
    });
  await a.keyboard.press('/');
  assert.deepEqual(await a.evaluate(() => [__dw.player.solo, __dw.player.speedMultiplier]), [false, undefined]);
  const startX = await a.evaluate(() => __dw.player.pos.x);
  await a.keyboard.down('w');
  await a.waitForFunction(x => __dw.player.pos.x > x + 1.2, startX);
  await a.keyboard.up('w');
  await b.waitForFunction(x => __dw.scene.getObjectByName('Teammate Ada')?.position.x > x + 1, startX);
  await a.waitForFunction(() => __dw.scene.getObjectByName('Teammate Bea')?.visible);
  await b.evaluate(() => {
    __dw.player.yaw = 1.2;
  });
  // The shortest turn from the desert spawn crosses -π, so compare directions.
  await a.waitForFunction(() => Math.cos(__dw.scene.getObjectByName('Teammate Bea').rotation.y - 1.2) > .99);
  await a.keyboard.press('4');
  await a.waitForFunction(() => __dw.weapon.cur === 3 && !__dw.weapon.switchT);
  await b.waitForFunction(() => __dw.scene.getObjectByName('Teammate Ada').getObjectByName('EMBER BLADE').visible);
  await a.mouse.down();
  await b.waitForFunction(() => __dw.scene.getObjectByName('Teammate Ada').getObjectByName('EMBER BLADE').rotation.y > .4);
  await a.mouse.up();
  await a.keyboard.press('1');
  await b.waitForFunction(() => !__dw.scene.getObjectByName('Teammate Ada').getObjectByName('EMBER BLADE').visible);
  console.log('Melee equip, swing and switch OK');
  await a.waitForFunction(n => __dw.minimap.team.length === n, pages.length - 1);
  assert.deepEqual(await a.evaluate(() => __dw.minimap.team.map(p => p.name)), full ? ['Bea', 'Cal', 'Dan'] : ['Bea']);
  await a.keyboard.press('m');
  await a.waitForFunction(() => __dw.minimap.big && document.querySelector('#team-info').textContent.includes('Teleport'));
  await a.keyboard.press('1');
  await a.waitForFunction(() => !__dw.minimap.big && document.querySelector('#team-log').textContent.includes('Teleported to Bea'));
  await a.waitForFunction(() => __dw.player.pos.distanceTo(__dw.scene.getObjectByName('Teammate Bea').position) < 4.6);
  console.log('Team map and teleport OK');
  if (full) {
    await Promise.all(pages.map((p) => p.waitForFunction(() => __dw.G.sky && __dw.campaign.seed === 712)));
    await a.keyboard.press('Enter');
    await a.keyboard.type('meet here');
    await a.keyboard.press('Enter');
    await b.waitForFunction(() => document.querySelector('#team-log').textContent.includes('meet here'));
    await a.evaluate(() => __dw.invUI.h.drop(0, true));
    await b.waitForFunction(() =>
      __dw.supplies.some((s) => s.type === 'battery' && Math.hypot(s.x - __dw.player.pos.x, s.z - __dw.player.pos.z) < 6),
    );
    await a.waitForFunction(() => __dw.inventory.count('battery') === 0);
    await a.waitForFunction(() => window.inputs >= 7);
    await a.evaluate(() => testSocket.close());
    await a.waitForFunction(() => document.querySelector('#team-log').textContent.includes('Reconnected'));
    await a.waitForFunction(() => !__dw.G.waiting && __dw.inventory.count('battery') === 0);
    await Promise.all(pages.map((p) => p.waitForFunction(
      () => __dw.zombies.count('wave') === 4, undefined, { timeout: 45000 },
    )));
    console.log('Custom world, chat, drop, reconnect and horde OK');
    console.log(
      await b.evaluate(async () => {
        const start = performance.now(),
          initial = bytes;
        let frames = 0;
        function count() {
          frames++;
          if (performance.now() - start < 3000) requestAnimationFrame(count);
        }
        requestAnimationFrame(count);
        await new Promise((resolve) => setTimeout(resolve, 3000));
        const seconds = (performance.now() - start) / 1000;
        return { fps: frames / seconds, bytesPerSecond: (bytes - initial) / seconds, ping: __dw.G.ping };
      }),
    );
  }
  await a.evaluate(() => __dw.toMenu());
  await b.waitForFunction(() => !__dw.scene.getObjectByName('Teammate Ada'));
  assert.deepEqual(errors, []);
  console.log('Two-way pose sync and cleanup OK');
} finally {
  await browser?.close();
  for (const p of processes) p.kill();
}
