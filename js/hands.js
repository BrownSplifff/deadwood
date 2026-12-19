// LifeTrace's single-hand pose sequences. Keep the starting palm size
// while fingers are transitioning so the forward push can be measured.
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export function gestureReader(cast) {
  let previous, pose, since, seen, cooldown = 0;
  return (raw, now) => {
    if (now - seen > 200) previous = pose = null;
    if (!raw) return 'SHOW ONE HAND';
    seen = now;
    const hand = raw.map((p, i) => {
      const q = previous?.[i] || p;
      return { x: q.x * .32 + p.x * .68, y: q.y * .32 + p.y * .68, z: q.z * .32 + p.z * .68 };
    });
    previous = hand;
    const sign = [8, 12, 16, 20].map(i =>
      distance(hand[i], hand[0]) > distance(hand[i - 2], hand[0]) * 1.22 ? '1' : '0').join('');
    const size = distance(hand[0], hand[9]);
    if (pose?.sign !== sign) {
      pose = { sign, start: pose?.start };
      since = now;
    }
    if (now < cooldown) return 'RESET HAND';
    if (pose.start && now - pose.start.time >= 1800) pose.start = null;
    if (now - since >= 300 && (sign === '1111' || sign === '0000')) {
      if (!pose.start || pose.start.sign === sign) pose.start = { sign, size, time: now };
      else if (sign === '0000' || size > pose.start.size * 1.08) {
        cast(sign === '0000' ? 'singularity' : 'repulsion');
        pose = null;
        cooldown = now + 1200;
        return 'RESET HAND';
      }
    }
    if (!pose.start) return 'HOLD PALM OR FIST';
    return pose.start.sign === '1111' ? 'CLOSE FIST · SINGULARITY' : 'OPEN & PUSH · ALMIGHTY PUSH';
  };
}

// Relative, mirrored motion lets players lift their hand and recenter.
export function handLook(look) {
  let anchor, last;
  return (hand, now) => {
    const point = hand?.[9];
    if (!point || !anchor || now - last > 250 || Math.hypot(point.x - anchor.x, point.y - anchor.y) > 0.25) {
      anchor = point;
      last = now;
      return;
    }
    last = now;
    const dx = point.x - anchor.x, dy = point.y - anchor.y;
    const gain = Math.max(0, 1 - 0.004 / Math.hypot(dx, dy));
    if (!gain) return;
    anchor = { x: anchor.x + dx * gain, y: anchor.y + dy * gain };
    look(-dx * gain * 1500, dy * gain * 1100);
  };
}

// Consume relative motion on render frames, independently of inference speed.
export function smoothLook(look) {
  let x = 0, y = 0;
  return {
    add(dx, dy) { x += dx; y += dy; },
    reset() { x = y = 0; },
    update(dt) {
      if (!x && !y) return;
      const k = 1 - Math.exp(-dt / 0.038);
      look(x * k, y * k);
      x *= 1 - k;
      y *= 1 - k;
      if (Math.abs(x) + Math.abs(y) < 0.01) x = y = 0;
    },
  };
}

const bones = [[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]];
export function handControls(cast, playing, look) {
  const label = document.getElementById('hand-status');
  const canvas = document.getElementById('hand-trace');
  const ctx = canvas.getContext('2d');
  const motion = smoothLook(look);
  function draw(hand) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!hand) return;
    const x = i => (1 - hand[i].x) * canvas.width, y = i => hand[i].y * canvas.height;
    ctx.strokeStyle = '#94d7ff';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (const chain of bones) {
      ctx.moveTo(x(chain[0]), y(chain[0]));
      for (const i of chain) ctx.lineTo(x(i), y(i));
    }
    ctx.stroke();
    for (let i = 0; i < hand.length; i++) {
      const tip = i > 0 && i % 4 === 0;
      ctx.fillStyle = tip ? '#ffc06e' : '#e5f7ff';
      ctx.beginPath();
      ctx.arc(x(i), y(i), tip ? 6 : 3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const video = document.createElement('video');
  video.muted = video.playsInline = true;
  let session;
  function stop() {
    motion.reset();
    canvas.hidden = true;
    draw();
    session?.worker?.terminate();
    session?.reader?.cancel().catch(() => {});
    session?.track?.stop();
    session = null;
    video.srcObject = null;
    label.textContent = '[K] ENABLE HAND CAMERA';
  }
  window.addEventListener('pagehide', stop);
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
  async function toggle() {
    if (session) return stop();
    const current = session = {};
    const read = gestureReader(cast);
    const steer = handLook(motion.add);
    const fail = error => {
      if (session !== current) return;
      stop();
      console.warn('Hand tracking unavailable', error);
      label.textContent = '[K] RETRY · CAMERA UNAVAILABLE';
    };
    label.textContent = '[K] CANCEL · STARTING CAMERA';
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 480, height: 360, frameRate: { ideal: 60 } }, audio: false });
      if (session !== current) return stream.getTracks().forEach(track => track.stop());
      const track = current.track = stream.getVideoTracks()[0];
      track.onended = fail;
      // Read camera frames directly without starting a media player.
      if (window.MediaStreamTrackProcessor) {
        current.reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader();
      } else {
        video.srcObject = stream;
        await video.play();
      }
      if (session !== current) return;
      const worker = current.worker = new Worker(new URL('./tracking.worker.js', import.meta.url), { type: 'module' });
      worker.onerror = fail;
      let lastFrame = -1;
      async function capture() {
        if (session !== current) return;
        if (!playing()) return requestAnimationFrame(capture);
        try {
          let frame;
          if (current.reader) {
            const { value, done } = await current.reader.read();
            if (done) return fail('Camera stream ended');
            frame = value;
          } else {
            const frameId = video.getVideoPlaybackQuality?.().totalVideoFrames || video.currentTime;
            if (frameId === lastFrame) return requestAnimationFrame(capture);
            lastFrame = frameId;
            frame = await createImageBitmap(video);
          }
          if (session !== current) return frame.close();
          worker.postMessage({ frame, time: performance.now() }, [frame]);
        } catch (error) { fail(error); }
      }
      worker.onmessage = ({ data }) => {
        if (session !== current) return;
        if (data.error) return fail(data.error);
        if (data.ready) {
          label.textContent = '[K] HAND CAMERA ON';
          canvas.hidden = false;
        }
        const hand = data.hands?.[0];
        const now = performance.now();
        if (playing()) {
          draw(hand);
          if (!hand) motion.reset();
          steer(hand, now);
          read(hand, now);
        } else steer(null, now);
        capture();
      };
      worker.postMessage({});
    } catch (error) { fail(error); }
  }
  return { toggle, stop, update: motion.update, reset: motion.reset };
}
