import { pigment, objectBrush } from './paint.js';
import * as THREE from '../lib/three.module.min.js';

// Model space: nose toward -Z, wing joints along X. All parts share one
// indexed mesh so the membrane, ribs and claws deform together in flight.
function dragonGeometry() {
  const positions = [], colors = [], indices = [], traits = [];
  const hide = 0x38283f, armor = 0x605179, horn = 0xb58462, belly = 0x985547;
  const v = (x, y, z) => new THREE.Vector3(x,y,z);
  const color = new THREE.Color();
  function vertex(p, tint, shade = 1, wing = 0, heat = 0) {
    positions.push(p.x,p.y,p.z);
    color.setHex(tint).multiplyScalar(shade);
    colors.push(color.r,color.g,color.b);
    traits.push(wing,heat);
  }
  function grid(rows, cols, sample) {
    const start = positions.length/3;
    for (let i=0; i<=rows; i++) for (let j=0; j<=cols; j++) {
      sample(i/rows,j/cols,i);
      if (i && j) {
        const d = start+i*(cols+1)+j, a = d-cols-2;
        indices.push(a,a+1,d, a,d,d-1);
      }
    }
  }
  // Sweep a tapering profile along the centerline, parallel transporting
  // the frame so horns, knuckles and curved claws have smooth junctions.
  function tube(points, tint, wing = 0, sides = 7, heat = 0) {
    const curve = new THREE.CatmullRomCurve3(points.map(([x,y,z])=>v(x,y,z)));
    const n = (points.length-1)*3;
    const frames = curve.computeFrenetFrames(n,false);
    const centers = curve.getSpacedPoints(n);
    grid(n,sides,(u,w,i)=>{
      const f = curve.getUtoTmapping(u)*(points.length-1);
      const k = Math.min(points.length-2,Math.floor(f));
      const r = THREE.MathUtils.lerp(points[k][3],points[k+1][3],f-k);
      const angle = w*Math.PI*2;
      const p = centers[i].clone().addScaledVector(frames.normals[i],r*Math.cos(angle))
        .addScaledVector(frames.binormals[i],r*Math.sin(angle));
      vertex(p,tint,1-.33*u,wing,heat);
    });
  }
  function oval(x,y,z,rx,ry,rz,tint,heat=0) {
    grid(7,12,(u,w)=>{
      const a = w*Math.PI*2, r = Math.sin(Math.PI*u);
      vertex(v(x+rx*r*Math.cos(a),y+ry*Math.cos(Math.PI*u),z+rz*r*Math.sin(a)),tint,1,0,heat);
    });
  }
  const spine = [
    [-8.9,1.28,.34],[-7.8,1.3,.61],[-6.3,1.1,.6],[-5,.68,.67],
    [-3.5,.24,.91],[-2,.05,1.38],[-.7,0,1.53],[1,0,1.22],[2.7,.12,1.04],
    [4,.1,.8],[6,.05,.59],[9,-.42,.42],[12,-.7,.28],[16,-.32,.14],[18,.28,.01]
  ];
  const body = new THREE.CatmullRomCurve3(spine.map(([z,y,r])=>v(r,y,z)));
  grid(84,24,(u,w)=>{
    const {x:r,y,z} = body.getPoint(u), a = 2*Math.PI*w;
    vertex(v(.89*r*Math.sin(a),y+1.06*r*Math.cos(a),z),Math.cos(a)<-.68?belly:hide);
  });
  // Paired chevrons on the flanks, ventral plates and a serrated dorsal crest.
  for (let i=0; i<39; i++) {
    const {x:r,y,z} = body.getPoint(.04+.91*i/39);
    const h = Math.min(1.2,r*1.2)*(.81+.26*Math.cos(i*2.5));
    tube([[0,y+r*.89,z,r*.24],[0,y+r+h*.54,z+.26,r*.125],[0,y+r+h,z+.82,0]],i%3?armor:horn);
    if (i<28) {
      for (const s of [-1,1]) {
        tube([[s*.56*r,y+.53*r,z,.29*r],[s*.85*r,y+.24*r,z+.28,.18*r],
          [s*1.12*r,y+.28*r,z+.92,0]],armor);
      }
      oval(0,y-.79*r,z,.64*r,.34*r,.32, i%2?0x824a42:belly);
    }
  }
  oval(0,1.31,-8.48,.88,.76,1.35,armor);
  oval(0,1.14,-9.64,.61,.43,1.12,hide);
  oval(0,.66,-9.46,.53,.19,1.15,armor);
  oval(0,.87,-9.58,.49,.1,1.02,0xff4e0d,1.8);
  for (const s of [-1,1]) {
    const limb = (pts,mat,wing=0) => tube(pts.map(([x,y,z,r])=>[s*x,y,z,r]),mat,wing);
    oval(s*.715,1.49,-9.02,.17,.14,.31,0xff970e,6);
    oval(s*.4,1.32,-10.31,.1,.12,.17,0xe84b13,1);
    limb([[.44,1.53,-9.66,.16],[.77,1.76,-8.9,.26],[1.08,1.99,-7.9,0]],armor);
    limb([[.44,1.79,-8.64,.36],[.94,2.21,-7.54,.24],[1.27,2.45,-6.44,.12],[1.42,3.18,-5.99,0]],horn);
    limb([[.62,1.61,-8.78,.23],[1.22,1.76,-7.62,.13],[1.91,2.12,-7.18,0]],armor);
    limb([[.24,1.41,-10.39,.13],[.39,1.62,-10.51,.08],[.41,1.9,-10.45,0]],horn);
    for (let j=0; j<4; j++) {
      limb([[.61,1.33-j*.14,-8.65,.25],[1.16,1.32-j*.24,-7.87,.15],
        [1.67-j*.1,1.49-j*.41,-6.91,0]],j?armor:horn);
    }
    for (let j=0; j<7; j++) {
      const x=.36+.025*j, z=-10.27+.21*j;
      limb([[x,1,z,.069],[x,.69+.06*(j%2),z+.045,0]],0xffdfaf);
    }
    // Folded hind legs and shorter forelegs with three separate hooked talons.
    for (const hind of [true,false]) {
      const z = hind?2.4:-2, h=hind?1:.75;
      limb([[.64,-.08,z,.56*h],[1.44,-1.08*h,z-.36,.5*h],
        [1.57,-1.57*h,z+1.18,.26*h],[1.31,-2.05*h,z+1.93,.2*h]],hide);
      oval(s*1.42,-1.04*h,z-.32,.52*h,.57*h,.58*h,armor);
      for (let i=0;i<3;i++) {
        limb([[1.68,-1.14*h,z+.38*i,.17*h],[1.91,-1.12*h,z+.49+.38*i,0]],horn);
      }
      limb([[1.48,-1.4*h,z+1.1,.22],[1.67,-1.28*h,z+2.23,0]],horn);
      for(let k=-1;k<=1;k++) {
        limb([[1.32,-2*h,z+1.82,.135],[1.37+k*.22,-2.43*h,z+2.25,.088],
          [1.31+k*.31,-2.51*h,z+2.64,0]],horn);
      }
    }
    limb([[.12,-.33,15,.15],[.74,-.14,16.35,.2],[1.24,.25,17.81,0]],armor);
    // Each wing has an upper arm, an elbow and a wrist carrying six fingers.
    const wrist = v(7.9,2.22,-3.24);
    limb([[.61,.37,-1.75,.72],[4.03,1.18,.03,.47],[7.9,2.22,-3.24,.32]],hide,1);
    for (let i=0;i<5;i++) {
      const x=4.45+.65*i, y=1.28+.18*i, z=-.14-.55*i;
      limb([[x,y,z,.32],[x+.24,y+.2,z-.41,.16],[x+.46,y+.44,z-.58,0]],armor,1);
    }
    limb([[7.5,2.16,-2.91,.31],[8.17,2.41,-3.91,.18],[8.1,2.57,-4.65,0]],horn,1);
    const tips = [v(17.4,.38,1.45),v(15.26,-.34,4.84),v(12.24,-.58,6.45),
      v(8.97,-.39,7.14),v(5.56,-.18,6.68),v(2.67,.11,5.72),v(.38,.11,4.65)];
    const elbow = v(4.03,1.18,.03), root = v(.61,.37,-1.75);
    function panel(a,b,c,scallop) {
      grid(16,12,(u,w)=>{
        const p = b.clone().lerp(c,w).lerp(a,1-u);
        const bow = Math.sin(Math.PI*w);
        p.z -= scallop*bow*u**4;
        p.y += .52*Math.sin(Math.PI*u) + .21*bow*u;
        p.x *= s;
        const shade = (.45+.65*bow)*(.78+.22*Math.sin(w*19+u*3));
        vertex(p,0x9d3d52,shade,1,.07+.2*u*u);
      });
    }
    for (let j=0;j<tips.length-1;j++) {
      const b=tips[j],c=tips[j+1];
      panel(wrist,b,c,1.06);
      const mid=wrist.clone().lerp(b,.52);
      limb([[7.9,2.22,-3.24,j?.135:.29],[mid.x,mid.y+.52,mid.z,.104],
        [b.x,b.y,b.z,.064],[b.x+.18,b.y-.08,b.z+.59,0]],j?hide:armor,1);
    }
    panel(wrist,tips[6],elbow,0);
    panel(root,elbow,tips[6],0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.setAttribute('traits',new THREE.Float32BufferAttribute(traits,2));
  geo.setIndex(indices);
  return geo;
}

// Delay the wrist and fingertips behind the shoulder. The flexible tail
// follows the bank with a traveling wave instead of rotating as a rigid rod.
function skin(tint, weight, phase) {
  return new THREE.ShaderMaterial({
    vertexColors:true, side:THREE.DoubleSide, transparent:true, forceSinglePass:true,
    uniforms:{ pigment, flight:{value:0}, phase:{value:phase}, skyTint:{value:tint}, weight },
    vertexShader:`
      uniform float flight, phase;
      attribute vec2 traits;
      varying vec3 shade, local, viewPos;
      varying vec2 detail;
      void main() {
        vec3 p = position;
        float t = flight;
        float beat = t*1.97 + phase;
        float strength = .65+.35*sin(t*.48+phase);
        float span = max(abs(p.x)-.75,0.);
        if (traits.x > .5) {
          float shoulder = .16 + strength*.62*sin(beat);
          float wrist = shoulder - .18 + strength*.48*sin(beat-1.31);
          float inner = min(span,7.15);
          float outer = span-inner;
          p.x = sign(p.x)*(abs(p.x)-span + inner*cos(shoulder) + outer*cos(wrist));
          p.y += inner*sin(shoulder)+outer*sin(wrist);
          p.z += outer*.15*cos(beat-.9);
          p.y += .38*sin(beat-.55-p.z*.36)*smoothstep(0.,4.,p.z)*smoothstep(1.,6.,span);
        } else {
          float skull = smoothstep(6.1,8.,-p.z);
          p += skull*(p-vec3(0.,1.25,-7.1))*vec3(.32,.31,.17);
          float tail = smoothstep(3.6,18.,p.z);
          p.x += tail*3.4*sin(t*1.21-p.z*.35);
          p.y += tail*1.48*sin(t*1.47-p.z*.48);
          float head = smoothstep(2.,8.,-p.z);
          p.y += head*.31*sin(t*1.1);
          p.x += head*.59*sin(t*.76+phase);
        }
        vec4 mv = modelViewMatrix*vec4(p,1.);
        viewPos = mv.xyz;
        local = position;
        shade = color;
        detail = traits;
        gl_Position = projectionMatrix*mv;
      }`,
    fragmentShader: objectBrush + `
      uniform float phase;
      uniform vec3 skyTint;
      uniform float weight;
      varying vec3 shade, local, viewPos;
      varying vec2 detail;
      void main() {
        vec3 n = normalize(cross(dFdx(viewPos),dFdy(viewPos)));
        vec3 viewDir = normalize(-viewPos);
        float rim = pow(1.-clamp(dot(n,viewDir),0.,1.),3.);
        vec3 light = mat3(viewMatrix)*normalize(vec3(-.45,.75,.55));
        float diffuse = max(dot(n,light),0.);
        vec3 lit = oilFinish(shade,local*.42)*(vec3(.25,.24,.45) + vec3(1.3,.81,.51)*diffuse);
        lit += rim*vec3(.15,.087,.23);
        if (detail.x>.5 && detail.y>.0) {
          vec2 fan = vec2(abs(local.x)-7.9,local.z+3.24);
          float a = atan(fan.y,fan.x);
          float dist = length(fan);
          float vein = abs(sin(a*37. + .33*sin(2.6*dist+12.*a)));
          float grain = sin(7.*dist+sin(a*26.))*sin(43.*a+dist);
          lit *= .93+.08*grain-.25*(1.-smoothstep(.0,.24,vein));
        }
        lit += shade*detail.y;
        if (phase > 0. && detail.y < 1.) lit = mix(lit,lit.bgr,.64);
        float mist = smoothstep(110.,340.,length(viewPos));
        lit = mix(lit,vec3(.073,.039,.13),mist*.62);
        gl_FragColor = vec4(lit*skyTint,weight);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function createDragons(sky, weight, tint) {
  const geo = dragonGeometry();
  const flights = [
    {radius:113, height:251, scale:4.05, speed:.121, phase:-.56},
    {radius:201, height:80, scale:3.42*.6, speed:-.083, phase:1.54},
    {radius:269, height:119, scale:3.65*.6, speed:.073, phase:3.66},
  ];
  for (const f of flights) {
    const dragon = new THREE.Mesh(geo,skin(tint,weight,f.phase));
    dragon.scale.setScalar(f.scale);
    dragon.name = 'Wasteland dragon';
    dragon.renderOrder = -1;
    sky.add(dragon);
    f.dragon = dragon;
  }
  const target = new THREE.Vector3();
  return (time, enabled = true) => {
    for (const {dragon,radius,height,speed,phase} of flights) {
      dragon.visible = enabled && weight.value > 0;
      if (!dragon.visible) continue;
      const a = time*speed+phase;
      const t = time*(1+phase*.049);
      const beat = 1.97*t+phase;
      const y = height+8*Math.sin(2*a)-1.25*Math.sin(beat-.57);
      const orbit = .97+.13*Math.sin(3*a+phase);
      const approach = .39*Math.cos(3*a+phase);
      const x = radius*orbit*Math.sin(a), z = radius*.94*orbit*Math.cos(a);
      const side = Math.sign(speed);
      dragon.position.set(.663*z-.749*x,y,.749*z+.663*x);
      const dx = side*(orbit*Math.cos(a)+approach*Math.sin(a));
      const dz = side*.94*(-orbit*Math.sin(a)+approach*Math.cos(a));
      target.set(.663*dz-.749*dx,side*.11*Math.cos(2*a),.749*dz+.663*dx);
      // Object3D.lookAt points +Z toward its target. The snout is at -Z.
      dragon.lookAt(target.negate().add(dragon.position).add(sky.position));
      dragon.rotateZ(side*(.29+.18*Math.sin(2*a))+.044*Math.sin(beat));
      dragon.material.uniforms.flight.value = t;
    }
  };
}
