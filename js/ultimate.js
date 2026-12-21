import * as THREE from '../lib/three.module.min.js';
import { gravityLens } from './gravity-lens.js';

export const COST = 10;
export function castUltimate(body, inv, zombies, kind, npcSystems = [], onCultistKill) {
  const pull = kind === 'singularity';
  if ((!pull && kind !== 'repulsion') || inv.count('flesh') < COST) return;
  inv.remove('flesh', COST);
  const x = body.pos.x - (pull ? 8 * Math.sin(body.yaw) : 0);
  const z = body.pos.z - (pull ? 8 * Math.cos(body.yaw) : 0);
  const y = pull ? zombies.world.hgt(x, z) : body.pos.y;
  const radius = pull ? 32 : 13;
  const duration = pull ? 4.2 : 0.5;
  const cast = { x, y, z, radius, duration, pull };
  if (pull && body.solo) cast.consume = true;
  capture(cast, zombies, npcSystems, onCultistKill, duration);
  if (pull) {
    zombies.singularities ??= [];
    zombies.singularities.push({ cast, remaining: duration, onCultistKill });
  }
  return cast;
}

// Recheck the field before movement so late arrivals share the same collapse.
export function updateSingularities(dt, zombies, npcSystems = []) {
  const fields = zombies.singularities;
  if (!fields?.length) return;
  for (let i = fields.length - 1; i >= 0; i--) {
    const field = fields[i];
    // Stop acquiring when the horizon implodes. Avoid dragging newly arrived
    // enemies across the map in the final few frames.
    if (field.remaining > .4) capture(field.cast, zombies, npcSystems, field.onCultistKill, field.remaining);
    field.remaining -= dt;
    if (field.remaining < 1e-8) fields.splice(i, 1);
  }
}

function capture(cast, zombies, npcSystems, onCultistKill, duration) {
  const { x, y, z, radius, pull } = cast;
  function applyForce(e, height) {
    const dx = e.x - x, dz = e.z - z, d = Math.hypot(dx, dz);
    if (Math.hypot(d, height - y) > radius || e.force) return false;
    const travel = pull ? -Math.max(0, d - 0.12) : e.heavy ? 5 : 11;
    e.force = { dx: d ? travel * dx / d : travel, dz: d ? travel * dz / d : 0,
      duration, elapsed: 0, pull, consume: cast.consume, damage: pull ? Math.max(1250, cast.consume ? e.hp || 0 : 0) : 120 };
    return true;
  }
  for (const e of zombies.list) {
    if (e.dead || e.railLocked || ['buried','emerging','dormant','rising'].includes(e.state)) continue;
    applyForce(e, e.y);
  }
  for (const npcs of npcSystems) {
    for (const rec of npcs.camps.values()) {
      for (const c of rec.cultists) {
        if (c.dead || !applyForce(c, npcs.world.hgt(c.x, c.z))) continue;
        c.spellAt = undefined;
        c.attackT = 0;
        c.force.onKill = onCultistKill;
        npcs.alertCamp(rec, c);
      }
    }
  }
}

export function advanceForce(zombies, e, dt) {
  const force = e.force;
  const damage = moveForce(zombies.world, e, dt, e.giant ? 0.8 : e.brute ? 0.6 : 0.38);
  e.parts.root.position.set(e.x, e.y, e.z);
  if (damage) {
    zombies.damage(e, damage);
    if (force.consume && e.dead) e.removeAfter = 0;
    else if (force.scale) e.parts.root.scale.copy(force.scale);
  }
}

export function moveForce(world, e, dt, radius) {
  const f = e.force;
  const from = f.elapsed / f.duration;
  f.elapsed += dt;
  if (f.duration - f.elapsed < 1e-8) f.elapsed = f.duration;
  const to = f.elapsed / f.duration;
  const step = f.pull ? to ** 2 - from ** 2 : (1 - from) ** 2 - (1 - to) ** 2;
  // Bow the path sideways before folding back into the core.
  const swirl = f.pull ? .16 * (Math.sin(Math.PI * to) - Math.sin(Math.PI * from)) : 0;
  const dx = f.dx * step - f.dz * swirl, dz = f.dz * step + f.dx * swirl;
  // Subdivide fast pushes so a single frame cannot skip thin obstacles.
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.25));
  for (let i = 0; i < n; i++) {
    e.x += dx / n;
    e.z += dz / n;
    if (!f.consume) world.resolve(e, radius);
  }
  e.y = world.hgt(e.x, e.z);
  const root = e.parts?.root ?? e.P?.root;
  if (f.consume && root) {
    f.scale ??= root.scale.clone();
    const squeeze = THREE.MathUtils.smoothstep(to,.46,1);
    root.scale.copy(f.scale).multiplyScalar(1-squeeze);
    e.y += 2.2*squeeze;
  }
  if (f.elapsed === f.duration) {
    e.force = null;
    return f.damage;
  }
  return 0;
}

export function ultimateEffects(scene, audio) {
  const active = new Set();
  const lens = gravityLens();
  const ring = new THREE.TorusGeometry(1, 0.009, 6, 96);
  const particles = new THREE.BufferGeometry();
  const seeds = Float32Array.from({ length: 900 * 3 }, () => Math.random());
  particles.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const dustMaterial = new THREE.ShaderMaterial({
    uniforms: { phase: { value: 0 } },
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    vertexShader: `
      uniform float phase;
      varying float alpha;
      void main() {
        float u = fract(position.x - phase * (1.1 + position.y));
        float a = position.z * 6.283 + phase*4. - u*5.;
        float r = .7 + 19.*u*u;
        vec3 p = vec3(cos(a)*r, (position.y-.5)*(1.+r*.47) - .1*r, sin(a)*r);
        vec4 v = modelViewMatrix * vec4(p,1.);
        alpha = (1.-u)*smoothstep(0.,.08,phase)*(1.-smoothstep(.86,1.,phase));
        gl_Position = projectionMatrix * v;
        gl_PointSize = clamp(23./max(1., -v.z), 1., 5.);
      }
    `,
    fragmentShader: `
      varying float alpha;
      uniform float phase;
      void main() {
        vec2 uv=gl_PointCoord-.5;
        float shard=abs(uv.x+.47*uv.y)*1.52+abs(uv.y);
        gl_FragColor=vec4(mix(vec3(.37,.68,1.),vec3(1.,.83,.52),phase),alpha*(1.-smoothstep(.12,.54,shard)));
      }
    `,
  });
  function warmup(renderer, camera) {
    const group = new THREE.Group();
    group.add(new THREE.Points(particles, dustMaterial), lens.plane);
    return renderer.compileAsync(group, camera);
  }
  function play({ x, y, z, pull, radius, duration }, age = 0) {
    if (age >= duration) return;
    audio?.ultimate(pull, duration - age);
    const group = new THREE.Group();
    group.position.set(x, y + (pull ? 2.2 : 0.45), z);
    scene.add(group);
    if (pull) {
      const glow = dustMaterial.clone();
      const dust = new THREE.Points(particles, glow);
      dust.frustumCulled = false;
      // Keep the scene light count stable. Changing it recompiles every
      // lit material mid-combat. The lens shader supplies the violet halo.
      group.add(dust);
      active.add({ group, glow, pull, duration, age });
      return;
    }
    const glow = new THREE.MeshBasicMaterial({ color: 0xffc06e,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 7; i++) {
      const orbit = new THREE.Mesh(ring, glow);
      orbit.rotation.x = Math.PI / 2;
      orbit.position.y = i * 0.24;
      group.add(orbit);
    }
    active.add({ group, glow, pull, radius, duration, age });
  }
  function update(dt) {
    for (const effect of active) {
      const { group, glow, pull, radius, duration } = effect;
      const t = (effect.age += dt) / duration;
      if (t >= 1) {
        scene.remove(group);
        glow.dispose();
        active.delete(effect);
        continue;
      }
      if (pull) {
        glow.uniforms.phase.value = t;
        continue;
      }
      glow.opacity = Math.min(0.85, 4 * (1 - t));
      group.children.forEach((mesh, i) => {
        mesh.scale.setScalar(radius * (2 * t - t * t) * (1 - i * 0.06));
      });
    }
  }
  return { warmup, play, update, render: (renderer, camera) => lens.render(renderer, camera, active) };
}
