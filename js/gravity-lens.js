import * as THREE from '../lib/three.module.min.js';

// Sample the completed world frame before the weapon pass. A camera-facing
// plane retains the world's depth test, so foreground cover hides the lens.
export function gravityLens() {
  const size = new THREE.Vector2(), origin = new THREE.Vector2();
  const view = new THREE.Vector3();
  const uniforms = {
    frame: { value: null }, resolution: { value: size }, phase: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, depthWrite: false, toneMapped: false,
    vertexShader: `
      varying vec2 local;
      varying vec2 center;
      void main() {
        vec4 eye = modelViewMatrix * vec4(0., 0., 0., 1.);
        vec4 clip = projectionMatrix * eye;
        center = clip.xy / clip.w * .5 + .5;
        local = position.xy;
        eye.xy += local * min(7.5, -eye.z * 1.22);
        gl_Position = projectionMatrix * eye;
      }
    `,
    fragmentShader: `
      uniform sampler2D frame;
      uniform vec2 resolution;
      uniform float phase;
      varying vec2 local;
      varying vec2 center;
      mat2 turn(float a) {
        float c = cos(a), s = sin(a);
        return mat2(c,s,-s,c);
      }
      float band(float d, float w) {
        return exp(-abs(d) / w);
      }
      void main() {
        float r = length(local);
        if (r > 1.) discard;
        float t = phase;
        float power = smoothstep(0., .24, t) * (1. - smoothstep(.86, 1., t));
        float horizon = (.125 + .125 * t) * power;
        float edge = r - horizon;
        float falloff = 1. - smoothstep(.0, 1., max(0.,edge) / (1. - horizon));
        float bend = power * falloff * falloff;
        float wave = band(r - .96 * smoothstep(.89, 1., t), .043)
                   * smoothstep(.87,.92,t) * (1. - smoothstep(.965,1.,t));
        vec2 uv = gl_FragCoord.xy / resolution;
        vec2 delta = (uv - center) * resolution;
        float twist = bend * (.72 + 2.6*t + .13*sin(29.*r - 17.*t));
        vec2 bent = turn(twist) * delta * (1. + bend * 1.4 - wave * .26);
        vec2 sampleUV = center + bent / resolution;
        vec2 split = bent / resolution * (.044*bend + .017*wave);
        // Ease the displacement back at the viewport boundary.
        vec2 margin = min(sampleUV, 1. - sampleUV) - abs(split);
        float inside = smoothstep(.0, .08, min(margin.x,margin.y));
        sampleUV = mix(uv,sampleUV,inside);
        split *= inside;
        vec3 color = vec3(texture2D(frame, sampleUV + split).r,
                          texture2D(frame, sampleUV).g,
                          texture2D(frame, sampleUV - split).b);

        // Tilted accretion disc. The far half arcs up behind the horizon.
        vec2 p = turn(.21 + .08*sin(t*6.)) * local;
        float angle = atan(p.y,p.x);
        float arc = sqrt(max(0., horizon*horizon*1.6 - p.x*p.x));
        float track = p.y - arc * (p.y > 0. ? .95 : -.7);
        float disc = length(vec2(p.x, track*5.));
        float flow = 32.*disc - t*32. + 1.6*sin(angle*3. + 11.*t);
        float streams = .55 + .25*sin(flow) + .2*sin(2.7*flow + 7.*angle);
        float dust = band(track,.022) * (1. - smoothstep(.26,.87,disc)) * streams;
        float halo = band(edge,.064);
        float rim = band(edge,.005) + .28*band(edge-.023,.003);
        vec3 violet = vec3(.42,.18,.95), ice = vec3(.58,.86,1.);
        color *= 1. - .38*bend;
        color += violet * (.45*halo + .18*falloff) * power;
        color *= mix(1., smoothstep(-.006,.004,edge)*.99+.01, smoothstep(.0,.08,power));
        color += power * (ice*rim + mix(violet,ice,streams)*dust*1.55);
        color += ice * wave * .55;
        gl_FragColor = vec4(color,1.);
      }
    `,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  plane.frustumCulled = false;
  function render(renderer, camera, active) {
    let copied = false;
    for (const effect of active) {
      if (!effect.pull) continue;
      const pos = effect.group.position;
      view.copy(pos).applyMatrix4(camera.matrixWorldInverse);
      if (view.z >= -.2 || view.z < -100) continue;
      // Match the vertex shader's billboard bounds before copying the frame.
      const radius = Math.min(7.5, -view.z * 1.22);
      const projection = camera.projectionMatrix.elements;
      if (Math.abs(view.x) > radius - view.z / projection[0] ||
          Math.abs(view.y) > radius - view.z / projection[5]) continue;
      if (!copied) {
        renderer.getDrawingBufferSize(size);
        const old = uniforms.frame.value;
        if (!old || old.image.width !== size.x || old.image.height !== size.y) {
          old?.dispose();
          const texture = new THREE.FramebufferTexture(size.x, size.y);
          texture.minFilter = texture.magFilter = THREE.LinearFilter;
          uniforms.frame.value = texture;
        }
        renderer.copyFramebufferToTexture(origin, uniforms.frame.value);
        copied = true;
      }
      plane.position.copy(pos);
      uniforms.phase.value = effect.age / effect.duration;
      renderer.render(plane, camera);
    }
  }
  return { plane, render };
}
