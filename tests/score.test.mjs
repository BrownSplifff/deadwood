import test from 'node:test';
import assert from 'node:assert/strict';
import { GameScore } from '../js/score.js';
import { replicas } from '../js/replicas.js';

function mockTrack(src) {
  return {
    src,
    paused: true,
    async play() { this.paused = false; },
    pause() { this.paused = true; },
  };
}

test('only the home theme loops, and leaving either screen stops playback', () => {
  const score = new GameScore(() => {}, mockTrack);
  score.setVolume(.8, .5);
  score.show('menu');
  const home = score.track;
  assert.match(home.src, /last-light\.mp3$/);
  assert.equal(home.loop, true);
  assert.equal(home.volume, .4);
  score.setHidden(true);
  assert.ok(home.paused);
  score.setHidden(false);
  assert.ok(!home.paused);
  for (const screen of ['settings', 'controls', 'online', null, 'playing', 'pause', 'death']) {
    score.show(screen);
    assert.ok(home.paused);
    assert.equal(score.track, null);
  }
  score.show('credits');
  const end = score.track;
  assert.match(end.src, /relic\.mp3$/);
  assert.equal(end.loop, false);
  score.show(null);
  assert.ok(end.paused);
  score.setHidden(false);
  assert.equal(score.track, null);
});

test('mute and stale autoplay errors cannot restart the theme in gameplay', async () => {
  let rejectPlay, blocked;
  const score = new GameScore(value => blocked = value, src => ({
    ...mockTrack(src),
    play: () => new Promise((_, reject) => rejectPlay = reject),
  }));
  score.setVolume(1, 0);
  score.show('menu');
  assert.equal(score.track, null);
  score.setVolume(1, 1);
  rejectPlay({ name: 'NotAllowedError' });
  await Promise.resolve();
  assert.equal(blocked, true);
  const retry = score.play();
  score.show(null);
  rejectPlay({ name: 'NotAllowedError' });
  await retry;
  assert.equal(blocked, false);
  assert.equal(score.track, null);
});

test('co-op credits trigger on earning the Eye, never on an initial or repeated snapshot', () => {
  let victories = 0;
  const state = replicas({
    G: {}, player: {}, weather: {}, mummy: {}, inventory: { changed() {} },
    campaign: { stones: {} }, onPharaohDefeated: () => victories++,
  });
  const frame = eye => state.frame({
    seconds: 1, removed: [], entities: [{ kind: 'bag', id: 'p', eye, ammo: [], rail: [] }],
  });
  frame(false);
  frame(false);
  assert.equal(victories, 0);
  frame(true);
  frame(true);
  assert.equal(victories, 1);
  state.clear();
  frame(true);
  assert.equal(victories, 1);
});
