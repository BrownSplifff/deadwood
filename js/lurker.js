import { pigment, objectBrush } from './paint.js';
import * as THREE from '../lib/three.module.min.js';
import { clamp, lerp, mergeGeos, rand } from './util.js';

// A local apparition. Only the scene knows about it, so it has no hitbox,
// minimap marker, damage target, shadow or multiplayer entity.
function silhouette() {
  const pieces = [];
  const oval = (x,y,z,w,h,d,tilt=0) => pieces.push({
    geo: new THREE.SphereGeometry(1, 10, 8).scale(w,h,d).rotateZ(tilt).translate(x,y,z),
  });
  oval(0,1.53,0,.24,.6,.16);
  oval(0,1.92,.03,.4,.19,.2);
  oval(0,2.11,.08,.1,.23,.09);
  oval(.04,2.29,.17,.15,.22,.15,-.23);
  for (const side of [-1, 1]) {
    oval(side*.13,.63,0,.098,.7,.1,side*.08);
    oval(side*.38,1.62,0,.092,.45,.1,side*.16);
    oval(side*.43,1.03,.05,.055,.38,.075,-side*.09);
    for (let i=-1; i<=1; i++) oval(side*.39+i*.034,.63,.1,.012,.15,.02,-i*.12);
  }
  const body = new THREE.Mesh(mergeGeos(pieces), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { pigment, fade: { value: 0 } },
    vertexShader: `
      varying float rim; varying vec3 local;
      void main() {
        local = position;
        vec4 p = modelViewMatrix * vec4(position,1.);
        rim = pow(1. - max(0., dot(normalize(normalMatrix * normal), normalize(-p.xyz))), 3.);
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: objectBrush + `
      varying float rim; varying vec3 local;
      uniform float fade;
      void main() {
        gl_FragColor = vec4(oilFinish(vec3(.004,.003,.012) + rim * vec3(.26,.072,.10),local),fade);
      }
    `,
  }));
  body.scale.set(1.22, 1.14, 1.14);
  body.name = 'Lurker';
  const eye = new THREE.SphereGeometry(1, 8, 6).scale(.046,.032,.023);
  const red = new THREE.MeshBasicMaterial({ color: 0xff1010, toneMapped: false, fog: false, transparent: true });
  for (const side of [-1,1]) {
    const mesh = new THREE.Mesh(eye, red);
    mesh.position.set(.04 + side*.065, 2.32 - side*.015, .305);
    mesh.rotation.z = side*.16;
    mesh.renderOrder = 1;
    body.add(mesh);
  }
  return body;
}

export class Lurker {
  constructor(scene, world, audio) {
    this.world = world;
    this.audio = audio;
    this.body = silhouette();
    this.point = new THREE.Vector3();
    this.direction = new THREE.Vector3();
    scene.add(this.body);
    this.reset();
  }
  reset() {
    this.body.visible = false;
    this.wait = rand(3.5, 6);
  }
  peripheral(camera, pos, threshold) {
    const p = this.point.copy(pos);
    p.y += 2.32 * this.body.scale.y;
    p.project(camera);
    return p.z > -1 && p.z < 1 && Math.abs(p.x) > threshold && Math.abs(p.x) < .94 && Math.abs(p.y) < .82;
  }
  clear(camera, pos) {
    const eye = camera.position, ray = this.direction.subVectors(pos, eye);
    ray.y += 2.32 * this.body.scale.y;
    const length = ray.length();
    ray.normalize();
    return this.world.rayHit(eye.x,eye.y,eye.z,ray.x,ray.y,ray.z,length) === Infinity;
  }
  appear(camera, darkness, fogFar) {
    const eye = camera.position, world = this.world;
    const far = Math.min(fogFar * .76, lerp(23, 11, darkness));
    const near = Math.max(5.6, Math.min(far - 4, lerp(10, 5.6, darkness)));
    const candidates = [];
    // Test rendered cover too: low pine branches extend beyond trunk colliders.
    const cover = [];
    for (const chunk of world.loaded?.values() ?? []) {
      for (const lod of chunk.lods) if (lod.near.count) cover.push(lod.near);
    }
    // Look for the exposed edge of cover on either side of the current view.
    world.forEachLoaded((_, chunk) => {
      for (const list of [chunk.trees, chunk.deadTrees, chunk.rocks, chunk.drocks, chunk.pillars, chunk.bushes]) {
        for (const t of list) {
          if (t.q >= world.treeFrac) continue;
          const dx = t.x-eye.x, dz = t.z-eye.z;
          if (Math.abs(dx) > far || Math.abs(dz) > far) continue;
          const d = Math.hypot(dx,dz);
          if (d < near || d > far) continue;
          const radius = t.radius ?? t.r ?? t.sx ?? t.s*.38;
          for (const side of [-1,1]) {
            const offset = side * (radius + .35);
            const x = t.x + (dx*.35 - dz*offset)/d, z = t.z + (dz*.35 + dx*offset)/d;
            const pos = new THREE.Vector3(x, world.hgt(x,z), z);
            if (pos.y > .3 && this.peripheral(camera, pos, .56)) candidates.push(pos);
          }
        }
      }
    });
    while (candidates.length) {
      const [pos] = candidates.splice(Math.floor(Math.random()*candidates.length), 1);
      if (world.blocked(pos.x,pos.z,.1) || world.inBuilding(pos.x,pos.z) || !this.clear(camera,pos)) continue;
      const ray = new THREE.Raycaster(eye, this.direction, 0, eye.distanceTo(pos)-.3);
      if (ray.intersectObjects(cover, false).length) continue;
      this.body.position.copy(pos);
      this.body.rotation.y = Math.atan2(eye.x-pos.x,eye.z-pos.z);
      this.body.visible = true;
      this.age = 0;
      this.duration = rand(2.1, 3.3);
      this.audio.horror('lurker', this.point.copy(pos).setY(pos.y+1.9));
      return true;
    }
    return false;
  }
  update(dt, camera, darkness, fogFar, hidden) {
    const body = this.body, p = body.position, eye = camera.position;
    if (hidden) {
      if (body.visible) this.reset();
      return;
    }
    if (!body.visible) {
      this.wait -= dt;
      if (this.wait > 0) return;
      if (!this.appear(camera, darkness, fogFar)) { this.wait = 1.5; return; }
    }
    this.age += dt;
    const distance = Math.hypot(eye.x-p.x,eye.z-p.z);
    // Never fade through the crosshair, even on a fast turn or a teleport.
    if (this.age >= this.duration || distance < 5 || distance > fogFar*.85 ||
        !this.peripheral(camera,p,.48) || !this.clear(camera,p)) {
      body.visible = false;
      this.wait = rand(11, 21) * (1 - .38*darkness);
      return;
    }
    const fade = clamp(Math.min(this.age/.18, (this.duration-this.age)/.34),0,1);
    body.rotation.z = Math.sin(this.age*2.1)*.033;
    body.material.uniforms.fade.value = .98*fade;
    body.children[0].material.opacity = fade;
  }
}
