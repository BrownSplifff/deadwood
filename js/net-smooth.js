export function clampDt(rawDt, maxDt = 0.05) {
  if (!Number.isFinite(rawDt) || rawDt <= 0) return 0;
  return rawDt > maxDt ? maxDt : rawDt;
}

export function expAlpha(rate, dt) {
  if (!Number.isFinite(dt) || dt <= 0) return 0;
  return 1 - Math.exp(-rate * dt);
}

export function lerpAngle(current, target, alpha) {
  const diff = target - current;
  const shortest = Math.atan2(Math.sin(diff), Math.cos(diff));
  return current + shortest * alpha;
}

export function smoothPos(cur, target, rate, dt, snapDist = 8) {
  const dx = target.x - cur.x;
  const dy = (target.y ?? cur.y) - cur.y;
  const dz = target.z - cur.z;
  const dist = Math.hypot(dx, dy, dz);
  if (dist > snapDist) {
    cur.x = target.x;
    if (target.y !== undefined) cur.y = target.y;
    cur.z = target.z;
    return true;
  }
  const a = expAlpha(rate, dt);
  cur.x += dx * a;
  if (target.y !== undefined) cur.y += dy * a;
  cur.z += dz * a;
  return false;
}

export function updateRttStats(state, sampleMs) {
  if (!Number.isFinite(sampleMs) || sampleMs < 0) return state;
  if (state.pingMs === null || state.pingMs === undefined) {
    state.pingMs = sampleMs;
    state.jitterMs = 0;
    return state;
  }
  const delta = Math.abs(sampleMs - state.pingMs);
  state.pingMs = state.pingMs + (sampleMs - state.pingMs) * 0.25;
  state.jitterMs = (state.jitterMs || 0) + (delta - (state.jitterMs || 0)) * 0.25;
  return state;
}
