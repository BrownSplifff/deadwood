import * as THREE from '../lib/three.module.min.js';
import { bbModels } from './model-pack.js';

export const SWORD = {
  id: 'ember', name: 'EMBER BLADE', key: '4', melee: true, reach: 2.7,
  dmg: 175, rate: .52, auto: true, loud: 9, mag: 0, reserve: 0, ammoBox: 0,
  hip: [.285, -.22, -.55], ads: [.285, -.22, -.55], adsFov: 72, scale: 1,
};

// Trace the centre first, then alternating sides of a chest-height cut.
// Each sample has its own obstruction distance. Only one target takes damage.
export function swordHit(body, world, trace) {
  const origin = new THREE.Vector3().copy(body.pos);
  origin.y += body.eyeH * .78;
  const direction = new THREE.Vector3(), rotation = new THREE.Euler(0, 0, 0, 'YXZ');
  for (let i = 0; i <= 14; i++) {
    const angle = Math.ceil(i / 2) * .1 * (i % 2 ? -1 : 1);
    rotation.set(body.pitch - .05, body.yaw + angle, 0);
    direction.set(0, 0, -1).applyEuler(rotation);
    const limit = Math.min(SWORD.reach, world.rayHit(origin.x, origin.y, origin.z,
      direction.x, direction.y, direction.z, SWORD.reach));
    const hit = trace(origin, direction, limit);
    if (hit && hit.t >= 0 && hit.t < limit)
      return { hit, point: origin.addScaledVector(direction, hit.t) };
  }
}

function addFirstPersonHand(group, grip) {
  const add = (geometry, material, x, y, z) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };
  const glove = new THREE.MeshLambertMaterial({ color: 0x322b2a });
  add(new THREE.BoxGeometry(.086, .113, .076), glove, .018, -.013, -.016);
  for (let i = 0; i < 4; i++)
    add(new THREE.BoxGeometry(.068, .021, .038), glove, -.006, .021 - i * .024, .026);
  add(new THREE.BoxGeometry(.036, .075, .044), grip, .036, .01, .042).rotation.z = -.5;
  const light = new THREE.PointLight(0xff0812, .065, .55);
  light.position.y = .245;
  group.add(light);
  return light;
}

export function buildSword(firstPerson = false) {
  const group = new THREE.Group();
  group.name = SWORD.name;
  const asset = bbModels.ember_blade;
  if (asset?.group) {
    // Clone hierarchy only so geometry, MeshLambertMaterial, and textures stay shared.
    const model = asset.group.clone(true);
    model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = false;
        o.receiveShadow = false;
      }
    });
    group.add(model);
    const fallbackBlade = new THREE.Group();
    fallbackBlade.position.y = .14;
    const bladePart = model.getObjectByName('blade') || model.getObjectByName('Blade');
    if (!bladePart) group.add(fallbackBlade);
    const swordLight = firstPerson ? addFirstPersonHand(group, new THREE.MeshLambertMaterial({ color: 0x161821 })) : null;
    return { group, blade: bladePart || fallbackBlade, swordLight };
  }
  const steel = new THREE.MeshStandardMaterial({ color: 0x9da7ac, metalness: .42, roughness: .4 });
  const grip = new THREE.MeshLambertMaterial({ color: 0x161821 });
  const brass = new THREE.MeshLambertMaterial({ color: 0xc17c41 });
  const red = new THREE.MeshBasicMaterial({ color: 0xff1022, toneMapped: false });
  const add = (geometry, material, x, y, z) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    group.add(m);
    return m;
  };
  const band = (r, h, y, mat) => add(new THREE.CylinderGeometry(r, r, h, 16), mat, 0, y, 0);
  band(.021, .235, -.006, grip);
  band(.024, .016, -.12, steel);
  for (const y of [-.103, .058, .096]) band(.023, .004, y, brass);
  band(.025, .014, .109, steel);
  band(.021, .022, .125, grip);
  band(.018, .005, .138, red);
  add(new THREE.BoxGeometry(.009,.024,.004), red, 0,.076,.022);
  // A swept, tapered guard leaves the emitter and the cutting edge exposed.
  for (const s of [-1,1]) {
    const guard = add(new THREE.CylinderGeometry(.006,.016,.098,6), steel, s*.057,.11,0);
    guard.rotation.z = -s*1.36;
    guard.scale.z = 1.35;
    const tip = add(new THREE.CylinderGeometry(.002,.008,.033,6), brass, s*.115,.132,0);
    tip.rotation.z = -s*.72;
  }
  const blade = new THREE.Group();
  blade.position.y = .14;
  group.add(blade);
  const length = .74;
  const shell = (radius, material) => {
    const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(radius, length, 6, 16), material);
    mesh.position.y = length / 2;
    blade.add(mesh);
  };
  shell(.011, new THREE.MeshBasicMaterial({ color: 0xffeeea, toneMapped: false }));
  // Distance from the view ray to the blade segment gives a smooth halo
  // even when the tip points towards the camera during a cut.
  shell(.085, new THREE.ShaderMaterial({
    uniforms: { halfLength: { value: length / 2 } },
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    vertexShader: `
      uniform float halfLength;
      varying vec3 viewPos, start, endPoint;
      void main() {
        start = (modelViewMatrix * vec4(0.,-halfLength,0.,1.)).xyz;
        endPoint = (modelViewMatrix * vec4(0.,halfLength,0.,1.)).xyz;
        viewPos = (modelViewMatrix * vec4(position,1.)).xyz;
        gl_Position = projectionMatrix * vec4(viewPos,1.);
      }
    `,
    fragmentShader: `
      varying vec3 viewPos, start, endPoint;
      void main() {
        vec3 ray = normalize(viewPos);
        vec3 a = start - ray * dot(start,ray);
        vec3 axis = endPoint - start;
        vec3 b = axis - ray * dot(axis,ray);
        float t = clamp(-dot(a,b) / max(dot(b,b),.000001),0.,1.);
        float r = max(0., length(a + b*t) - .011);
        float glow = (.98*exp(-r*122.) + .44*exp(-r*42.)) * (1.-smoothstep(.045,.07,r));
        gl_FragColor = vec4(1.,.005,.055,glow);
      }
    `,
  }));
  const swordLight = firstPerson ? addFirstPersonHand(group, grip) : null;
  return { group, blade, swordLight };
}

export function swordPose(group, progress) {
  const arc = Math.sin(Math.PI * Math.min(progress, 1) ** .65);
  group.rotation.set(-1.06 - arc*.26, .13 + arc*1.16, .10 + arc*.68, 'YXZ');
  group.position.x -= arc*.38;
  group.position.y += arc*.055;
  group.position.z -= arc*.14;
}
