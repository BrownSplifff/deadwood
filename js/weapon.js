import { PaintedBasic, pigment } from './paint.js';
import * as THREE from '../lib/three.module.min.js';
import { clamp, lerp, damp } from './util.js';
import { SWORD, buildSword, swordHit, swordPose } from './sword.js';

// Weapon slots. Keep the original firearms first for saved games.
export const GUNS = [
  { id: 'rifle', name: 'AK RIFLE', key: '1', mag: 30, reserve: 120, dmg: 35, rate: 0.1, auto: true, reload: 2.0, spreadHip: 0.014, spreadAds: 0.0025,
    recoil: 0.012, adsFov: 52, loud: 70, hip: [0.15, -0.17, -0.5], ads: [0, -0.074, -0.42], scale: 0.85, muzzle: -0.86, ammoBox: 30 },
  { id: 'glock', name: 'GLOCK 17', key: '2', mag: 17, reserve: 51, dmg: 26, rate: 0.12, auto: false, reload: 1.5, spreadHip: 0.011, spreadAds: 0.003,
    recoil: 0.02, adsFov: 60, loud: 40, hip: [0.13, -0.15, -0.36], ads: [0, -0.037, -0.3], scale: 1, muzzle: -0.16, ammoBox: 17 },
  { id: 'sniper', name: 'SNIPER', key: '3', mag: 5, reserve: 15, dmg: 140, rate: 1.25, auto: false, reload: 3.0, spreadHip: 0.05, spreadAds: 0,
    recoil: 0.05, adsFov: 13, loud: 120, hip: [0.16, -0.18, -0.48], ads: [0, -0.06, -0.22], scale: 0.9, muzzle: -0.86, scope: true, ammoBox: 5 },
  SWORD,
  { id:'emberGun', name:'EMBER', key:'5', mag:8, reserve:32, dmg:85, rate:.46, auto:false, reload:2.3,
    spreadHip:.018, spreadAds:.004, recoil:.031, adsFov:49, loud:76, hip:[.16,-.18,-.5],
    ads:[0,-.069,-.423], scale:.84, muzzle:-.85, ammoBox:8 },
];
export const RANGE = 220;

function flashTex() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 2, 64, 64, 60);
  gr.addColorStop(0, 'rgba(255,255,230,1)'); gr.addColorStop(0.25, 'rgba(255,210,110,0.9)'); gr.addColorStop(1, 'rgba(255,120,20,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  g.translate(64, 64); g.fillStyle = 'rgba(255,230,160,0.85)';
  for (let i = 0; i < 6; i++) { g.rotate(Math.PI / 3); g.beginPath(); g.moveTo(0, -3); g.lineTo(62, 0); g.lineTo(0, 3); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Work in part UVs so worn edges stay on the gun during recoil and reloads.
const wasteTint = {value:0};
class WeaponFinish extends THREE.MeshLambertMaterial {
  onBeforeCompile(shader) {
    shader.uniforms.paintAtlas = pigment;
    shader.vertexShader = 'varying vec2 partUV; varying vec3 gunPos;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\npartUV = uv; gunPos = position;');
    shader.uniforms.wasteTint = wasteTint;
    shader.fragmentShader = 'uniform float wasteTint; varying vec2 partUV; varying vec3 gunPos; uniform sampler2D paintAtlas;\n' +
      shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec2 edge = min(partUV,1.-partUV);
        float grain = texture2D(paintAtlas, partUV*vec2(.54,.37)).r;
        float grit = texture2D(paintAtlas, partUV*vec2(1.25,1.8)).r;
        float wear = 1.-smoothstep(.0,.034*grain+.004,min(edge.x,edge.y));
        float glint = smoothstep(.62,.96,grain*.67+grit*.33);
        // Broad dragged strokes along the stock, finer chips across them.
        vec2 plane = vec2(gunPos.z+.42*gunPos.x,gunPos.y+.76*gunPos.x);
        float load = texture2D(paintAtlas,plane*vec2(1.18,3.1)).r;
        float cut = texture2D(paintAtlas,mat2(.81,.59,-.59,.81)*plane*3.8).r;
        float stroke = smoothstep(.32,.64,load*.62+cut*.38);
        float chips = smoothstep(.60,.78,cut)*smoothstep(.44,.63,load);
        float top = max(0.,normal.y);
        float cloth = smoothstep(.03,.13,diffuseColor.g-diffuseColor.r);
        outgoingLight += mix(vec3(.43,.125,.023),vec3(.77,.21,.008),wasteTint)*cloth*top*grain;
        vec3 copper = mix(vec3(.91,.075,.015),vec3(1.,.64,.22),grain);
        outgoingLight *= (.29 + grain*.94 + grit*.54)*mix(vec3(.44,.37,.53),vec3(1.56,1.45,1.27),stroke);
        float slope = 1.-max(max(abs(normal.x),abs(normal.z)),abs(normal.y));
        float ridge = smoothstep(.09,.25,slope)*(.14+.86*stroke);
        outgoingLight += copper*(chips*.54 + ridge*.47 + wear*.18*stroke);
        outgoingLight += (.012+glint*.09)*vec3(.7,.64,1.);
        outgoingLight += copper*(.04+.62*top+.12*abs(normal.x))*(wear*grit*1.65+glint*.54);
        float bevel = smoothstep(.12,.55,abs(normal.x * normal.y)*1.45);
        outgoingLight += vec3(.42,.074,.01)*bevel*grain*top;
        #include <opaque_fragment>
      `);
  }
}
const M = (c) => new WeaponFinish({ color:c, flatShading:true });
const MAT = { dark: M(0x393546), darker: M(0x1c1e21), wood: M(0xb96227), glove: M(0x1f1f20), sleeve: M(0x4a5238), poly: M(0x222427), olive: M(0x625838), glass: new PaintedBasic({ color: 0x0a1a2a }) };
// Keep the original part bounds and sight line. A narrow bevel catches the rim light.
function B(w,h,d) {
  const radius = Math.min(.004, Math.min(w,h,d)*.18);
  const geo = new THREE.BoxGeometry(w,h,d,3,3,3);
  const pos = geo.attributes.position;
  const half = [w/2,h/2,d/2];
  for (let i=0; i<pos.count; i++) {
    const point = [pos.getX(i),pos.getY(i),pos.getZ(i)];
    const outer = point.map((v,j)=>Math.abs(v)>half[j]*.8);
    const bevel = radius / Math.sqrt(outer.filter(Boolean).length);
    const xyz = point.map((v,j)=>Math.sign(v)*(half[j]-radius+(outer[j]?bevel:0)));
    pos.setXYZ(i,...xyz);
  }
  geo.computeVertexNormals();
  return geo;
}
const C = (r, l, s = 8, r2 = r) => new THREE.CylinderGeometry(r, r2, l, s);
// Profiles are drawn in millimetres along the barrel (z) and height (y).
// Bake rigid details together, leaving moving assemblies on their own pivots.
function profile(points,width,bevel=2) {
  const shape = new THREE.Shape(points.map(([z,y])=>new THREE.Vector2(z,y)));
  const geo = new THREE.ExtrudeGeometry(shape,{depth:width-2*bevel,bevelSize:bevel,bevelThickness:bevel,bevelSegments:1});
  geo.translate(0,0,bevel-width/2).rotateY(-Math.PI/2).scale(.001,.001,.001);
  geo.computeBoundingBox();
  const {min,max}=geo.boundingBox, {uv,position:p}=geo.attributes;
  for(let i=0;i<p.count;i++) uv.setXY(i,(p.getZ(i)-min.z)/(max.z-min.z),(p.getY(i)-min.y)/(max.y-min.y));
  return geo;
}

function batch(root) {
  const parts=new Map();
  for(const mesh of [...root.children]){
    if(mesh.isLight) continue;
    if(mesh.isGroup){ batch(mesh); continue; }
    if(!parts.has(mesh.material)) parts.set(mesh.material,[]);
    mesh.updateMatrix();
    parts.get(mesh.material).push(mesh);
  }
  for(const [mat,list] of parts){
    if(list.length<2) continue;
    const arrays={position:[],normal:[],uv:[]};
    for(const mesh of list){
      const geo=mesh.geometry.index?mesh.geometry.toNonIndexed():mesh.geometry;
      geo.applyMatrix4(mesh.matrix);
      for(const key in arrays) arrays[key].push(...geo.attributes[key].array);
      root.remove(mesh);
    }
    const geo=new THREE.BufferGeometry();
    for(const key in arrays) geo.setAttribute(key,new THREE.Float32BufferAttribute(arrays[key],key==='uv'?2:3));
    root.add(new THREE.Mesh(geo,mat));
  }
}

const brass=M(0xb87338), strap=M(0x592c22), steel=M(0x484151), black=M(0x100e19);
const ember=new THREE.MeshBasicMaterial({color:0xff5109});
const fire=new THREE.MeshBasicMaterial({color:0xffdf73});
const obsidian=M(0x35243c);
function buildGun(id, hands=true) {
  const group=new THREE.Group(), magMesh=new THREE.Group();
  group.add(magMesh);
  let parent=group, bolt, slide, crystal;
  const {dark,darker,wood,glove,sleeve,olive,glass,poly}=MAT;
  function put(geo,mat,z,y=0,x=0,rx=0,rz=0){
    const obj=new THREE.Mesh(geo,mat);
    obj.position.set(x/1000,y/1000,z/1000);
    obj.rotation.set(rx,0,rz);
    parent.add(obj);
    return obj;
  }
  const panel=(mat,width,pts,x=0,b=2)=>put(profile(pts,width,b),mat,0,0,x);
  const box=(mat,z,y,d,h,w,x=0,a=0)=>put(B(w/1000,h/1000,d/1000),mat,z,y,x,a);
  const tube=(mat,z,y,len,r,r2=r,x=0)=>put(C(r/1000,len/1000,12,r2/1000),mat,z,y,x,Math.PI/2);
  function line(mat,path,r,x=0){
    for(let i=1;i<path.length;i++){
      const [a,b]=path[i-1],[z,y]=path[i];
      put(C(r/1000,Math.hypot(z-a,y-b)/1000),mat,(a+z)/2,(b+y)/2,x,Math.atan2(z-a,y-b));
    }
  }
  function pin(mat,z,y,r,w){put(C(r/1000,w/1000,10),mat,z,y,0,0,Math.PI/2);}
  function guard(z,y,s=1){
    const path=pts=>pts.map(([a,b])=>[z+a*s,y+b*s]);
    line(darker,path([[-42,2],[-39,-43],[-31,-50],[29,-50],[42,-32],[42,2]]),4*s);
    line(brass,path([[9,1],[11,-18],[6,-30],[-5,-37]]),3*s);
  }
  function insignia(z,y,x,r){
    for(const side of [-x,x]){
      line(brass,[[z-r,y],[z,y+r*.58],[z+r,y],[z,y-r*.58],[z-r,y]],1.35,side);
      line(brass,[[z,y-r],[z,y+r]],1.4,side);
      put(new THREE.TorusGeometry(r*.00035,.0015,5,12).rotateY(Math.PI/2),brass,z,y,side);
    }
  }
  if(id==='rifle'){
    panel(dark,53,[[-206,34],[-164,45],[114,42],[151,23],[151,-37],[-206,-37]]);
    panel(darker,47,[[-191,35],[-175,53],[101,54],[133,35]]);
    box(steel,-106,31,105,14,56);
    box(darker,-204,0,17,84,60);
    panel(wood,61,[[-436,15],[-217,15],[-217,-40],[-255,-41],[-289,-31],[-430,-29]]);
    box(wood,-338,36,172,36,52);
    tube(darker,-630,0,420,13);
    tube(dark,-488,34,135,13);
    for(const z of [-443,-465,-530,-552,-724,-773]) tube(steel,z,0,14,17);
    for(const z of [-438,-464,-530]) tube(steel,z,34,13,16);
    tube(darker,-810,0,62,18);
    panel(dark,27,[[-568,6],[-541,43],[-521,43],[-521,6]]);
    box(dark,-720,29,25,56,22);
    for(const s of [-1,1]){
      box(darker,-720,69,19,40,5,12*s);
      box(darker,-130,78,5,20,4,8*s);
      panel(steel,4,[[-34,7],[23,16],[99,5],[96,-2],[24,6],[-32,0]],27*s,1);
    }
    box(darker,-720,76,5,32,4);
    box(darker,-130,62,52,16,30);
    for(const z of [-176,-152,-25,102,137]) pin(steel,z,-12,5,59);
    panel(wood,50,[[148,25],[224,7],[266,25],[441,19],[441,-111],[150,-35]]);
    box(darker,452,-47,21,137,57,0,.05);
    box(darker,155,-5,18,73,55);
    panel(strap,43,[[62,-34],[123,-34],[153,-149],[112,-159]]);
    guard(20,-35);
    parent=magMesh;
    const curve=(offset)=>Array.from({length:9},(_,i)=>[-90+offset-79*(i/8)**2,-34-23*i-offset*i*.068]);
    panel(darker,43,[...curve(-46),...curve(46).reverse()]);
    for(const x of [-22,22]) for(const n of [-35,-13,10,33]) line(steel,curve(n),2.6,x);
    box(dark,-170,-218,98,13,48,0,.51);
  } else if(id==='glock'){
    slide=new THREE.Group();group.add(slide);parent=slide;
    box(steel,-55,16,185,30,29);
    box(darker,38,15,3,22,22);
    for(let i=0;i<6;i++) box(darker,30-i*6,15,3,24,31);
    box(dark,-58,30,38,3,19);
    box(darker,-135,35,5,9,4);
    for(const x of [-6,6]) box(darker,25,35,6,9,4,x);
    parent=group;
    tube(darker,-149,16,15,7);
    tube(black,-157,16,1,5);
    panel(poly,28,[[-144,0],[38,0],[34,-9],[22,-18],[55,-107],[14,-117],[-12,-24],[-29,-17],[-144,-16]],0,1.5);
    for(const x of [-14,14]){
      panel(dark,2,[[2,-40],[22,-34],[46,-101],[20,-108]],x,.5);
      for(let k=0;k<10;k++) box(darker,15+2*k,-44-6*k,19,1.7,1.8,x*1.1,-.29);
    }
    pin(steel,-32,-9,2,31);box(dark,-8,-4,14,4,32);
    guard(-36,-16,.53);
    parent=magMesh;
    box(darker,35,-114,48,8,32,0,-.25);
    box(black,33,-78,30,67,21,0,-.3);
  } else if(id==='sniper'){
    panel(olive,54,[[-465,0],[-442,14],[153,15],[188,-9],[218,-10],[249,19],[454,18],[454,-111],[274,-76],[225,-88],[191,-101],[170,-65],[137,-38],[-81,-43],[-119,-32],[-450,-23]]);
    box(darker,466,-46,22,137,58);
    tube(darker,-474,13,648,11);
    tube(dark,-812,13,74,19);
    for(const z of [-831,-811,-791]) box(black,z,13,10,23,37);
    tube(steel,-48,21,318,16);
    tube(darker,-82,78,392,18);
    tube(dark,-221,78,102,19,33);
    tube(darker,-284,78,45,34);
    tube(dark,105,78,60,25,20);
    for(const z of [-303,-265,86,132]) tube(steel,z,78,8,z<0?36:27);
    tube(glass,136,78,2,21);
    tube(glass,-307,78,2,30);
    for(const z of [-136,12]){
      box(darker,z,51,24,39,31);
      tube(steel,z,78,21,23);
      pin(brass,z,50,4,35);
    }
    put(C(.017,.029,14),steel,-55,104);
    put(C(.019,.005,14),brass,-55,118);
    pin(dark,-55,78,16,64);pin(brass,-55,78,7,66);
    box(strap,365,-39,19,132,60,0,.18);
    box(strap,398,-40,17,135,60,0,-.16);
    insignia(301,-27,28,29);
    guard(75,-37,.85);
    bolt=new THREE.Group();bolt.position.set(.029,.018,.08);group.add(bolt);parent=bolt;
    line(steel,[[0,0],[22,-43]],6,6);
    put(new THREE.IcosahedronGeometry(.014,1),dark,22,-43,9);
    parent=magMesh;
    box(darker,-38,-64,94,62,39);
    for(const z of [-68,-40,-12])box(steel,z,-66,4,41,41);
    box(dark,-38,-94,99,6,43);
  } else {
    // Volcanic plates surround a removable crystal and a narrow sight channel.
    tube(darker,-538,0,590,25);
    tube(brass,-820,0,51,33);
    tube(black,-846,0,2,24);
    tube(ember,-496,0,382,32);
    for(let i=0;i<5;i++){
      const z=-646+i*84, split=[-12,9,-7,5,13][i];
      panel(obsidian,89,[[z-95,33],[z+6,54+split],[z+55,28],[z+28,3],[z+48,-39],[z-34,-53],[z-20,-20],[z-61,1]],0,4);
      for(const x of [-45,45]){
        line(ember,[[z-49,22],[z-9,8+split],[z+4,-12],[z+23,-20+split],[z+38,-36]],1.35,x);
        line(ember,[[z-9,8+split],[z-2,24+split],[z+16,36]],.85,x);
      }
      line(ember,[[z-44,43],[z+6,54+split],[z+39,37]],2.2,0);
    }
    panel(brass,48,[[-844,19],[-820,59],[-786,71],[-806,52],[-811,19]]);
    tube(strap,-392,-39,173,24);
    for(let i=0;i<5;i++)tube(i===2?brass:strap,-465+30*i,-39,14,27);
    panel(obsidian,71,[[-304,22],[-204,5],[-184,-25],[-32,-33],[33,8],[112,11],[146,-21],[49,-40],[-97,-49],[-81,-101],[-168,-62],[-295,-45]]);
    panel(obsidian,62,[[59,42],[138,21],[182,-39],[224,-28],[258,10],[419,26],[396,-18],[402,-110],[299,-66],[225,-54],[190,-109],[149,-117],[122,-57],[74,-31]]);
    guard(61,-28,.88);
    for(const z of [-218,-195,-14,9]) tube(brass,z,9,13,56);
    for(const x of [-40,40]){
      line(brass,[[-354,39],[-267,21],[-236,-39],[-193,58],[-132,76]],7,x);
      line(brass,[[-199,-23],[-148,-37],[-48,-37],[2,6],[38,40],[78,30]],6,x);
      line(ember,[[243,-29],[283,-21],[316,7]],2,x*.8);
      line(ember,[[328,-57],[366,-63],[394,-99]],2,x*.8);
    }
    for(let i=0;i<5;i++)box(strap,124+i*11,-31-i*17,55,12,68,0,-.55);
    insignia(341,-21,32,31);
    tube(brass,-107,57,190,7);
    box(brass,25,56,17,21,23);
    parent=magMesh;
    const ruby=new THREE.MeshLambertMaterial({color:0xff6700,emissive:0xfb2701,flatShading:true});
    crystal=put(new THREE.OctahedronGeometry(.043),ruby,-104,9);
    for(const z of [-168,-40]) tube(strap,z,7,32,27);
    for(const z of [-151,-57]) tube(brass,z,7,5,31);
    for(const x of [-24,24]) line(brass,[[-104,56],[-80,9],[-104,-35],[-128,9],[-104,56]],2,x);
    crystal.scale.y=1.1;
    put(new THREE.OctahedronGeometry(.014),fire,-104,9,-41);
    put(new THREE.OctahedronGeometry(.014),fire,-104,9,41);
    if(hands){ const glow=new THREE.PointLight(0xff530c,.012,.28); glow.position.set(-.045,.047,-.103); parent.add(glow); }
  }
  parent=group;
  if(hands){
    const pistol=id==='glock';
    box(glove,pistol?33:117,pistol?-68:-100,pistol?65:87,70,56,4,-.25);
    box(sleeve,pistol?201:282,-147,320,58,58,54,.20).rotation.y=.21;
    const grip=pistol?33:id==='emberGun'?-379:-314;
    const y=pistol?-63:id==='emberGun'?-91:-64;
    box(glove,grip,y,pistol?68:104,56,pistol?40:72,pistol?-17:0,-.13);
    box(sleeve,grip+191,y-47,402,62,62,pistol?-66:-78,.17).rotation.y=-.3;
  }
  batch(group);
  return {group,magMesh,magY:0,bolt,slide,crystal};
}

// Peers share the baked geometry. Their props have no first-person arms.
const props=new Map();
export function gunProp(id){
  if(!props.has(id)) props.set(id,buildGun(id,false).group);
  return props.get(id).clone();
}

export class Weapon {
  constructor(o) {
    Object.assign(this, o); // camera, world, zombies, fx, audio, player, muzzleLight, hooks
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(58, 1, 0.01, 5);
    this.scene.add(new THREE.AmbientLight(0x9aa8d0, 2.6));
    const dl = new THREE.DirectionalLight(0xffbb76, 2.85); dl.position.set(-1, 2, -.8); this.scene.add(dl);
    this.keyLight = dl;
    this.wasteLight = new THREE.Color(0xffa034);
    this.flashLight = new THREE.PointLight(0xffa850, 0, 3, 2); this.scene.add(this.flashLight);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.group = this.root; // visibility toggle used by main
    this.swordGlow = true;
    this.swordArm = new THREE.Mesh(C(.046, 1, 10, .068), MAT.sleeve);
    this.swordArm.visible = false;
    this.root.add(this.swordArm);
    this.elbow = new THREE.Vector3(.27, -.4, -.12);
    this.wrist = new THREE.Vector3();
    this.armAxis = new THREE.Vector3(0, 1, 0);
    const tex = flashTex();
    this.guns = GUNS.map((def) => {
      const m = def.melee ? buildSword(true) : buildGun(def.id);
      m.group.scale.setScalar(def.scale);
      const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      flash.position.set(0, def.id === 'glock' ? 0.016 : 0, def.muzzle ?? 0); flash.visible = false; m.group.add(flash);
      m.group.visible = false; this.root.add(m.group);
      return { def, ...m, flash, mag: def.mag, reserve: def.reserve };
    });
    this.dir = new THREE.Vector3(); this.right = new THREE.Vector3(); this.up = new THREE.Vector3(); this.org = new THREE.Vector3(); this.hp = new THREE.Vector3();
    this.reset();
  }

  get gun() { return this.guns[this.cur]; }
  get mag() { return this.gun.mag; }
  get reserve() { return this.gun.reserve; }
  get scoped() { return !!this.gun.def.scope && this.ads > 0.82 && !this.switchT; }

  reset() {
    this.swordArm.visible = false;
    this.swing = 1;
    this.muzzleT = 0;
    for (const g of this.guns) { g.mag = g.def.mag; g.reserve = g.def.reserve; }
    this.cur = 0; this.next = 0; this.switchT = 0;
    this.reloading = false; this.reloadT = 0; this.cool = 0; this.ads = 0; this.kick = 0; this.recoil = 0;
    this.flashT = 0; this.dry = false; this.sprintB = 0; this.swayX = 0; this.swayY = 0; this.shots = 0; this.boltT = 0; this.trigger = false; this.queued = false;
    this.guns.forEach((g, i) => (g.group.visible = i === 0));
  }
  setSleeveColor(color) { MAT.sleeve.color.setHex(color); }
  addAmmoAll() { for (const g of this.guns) g.reserve += g.def.ammoBox; }

  switchTo(i) {
    if (i === this.cur || i < 0 || i >= this.guns.length || this.switchT) return;
    this.network?.('equip',{index:i});
    this.next = i; this.switchT = 0.0001; this.reloading = false; this.boltT = 0;
    this.swing = 1;
    if (GUNS[i].melee) this.audio.blade(true);
    else this.audio.switchGun();
  }
  cycle(dir) { this.switchTo((this.cur + dir + this.guns.length) % this.guns.length); }

  resize(aspect) { this.cam.aspect = aspect; this.cam.updateProjectionMatrix(); }
  startReload() {
    const g = this.gun;
    if (this.reloading || this.switchT || g.mag >= g.def.mag || g.reserve <= 0) return;
    this.reloading = true; this.reloadT = 0; this.audio.reload(g.def.id);
  }

  fire() {
    const cam = this.camera, P = this.player, gun = this.gun, def = gun.def;
    if (def.melee) {
      this.swing = 0;
      this.cool = def.rate;
      this.audio.blade(false);
      if (this.network) return this.network('fire');
      this.zombies.alert(P.pos.x, P.pos.z, def.loud);
      const contact = swordHit(P, this.world, (o, d, max) => {
        const z = this.zombies.rayHit(o,d,max);
        return this.hooks.extraRay?.(o,d,z?.t ?? max) ?? z;
      });
      if (!contact) return;
      const { hit, point } = contact;
      const damage = def.dmg * (this.hooks.dmgMul?.() ?? 1);
      const result = hit.z ? this.zombies.damage(hit.z, damage, hit.zone) : hit.apply(damage, point);
      this.fx.emit(point, 18, 0xff4924, 4, .28, null, 9);
      this.audio.impact(point, 'flesh');
      this.hooks.onHit(result, hit.zone, hit.z);
      return;
    }
    if (!this.network && !this.unlimitedAmmo) gun.mag--;
    this.shots++;
    this.cool = def.rate;
    this.kick = Math.min(1, this.kick + (def.id === 'sniper' ? 1 : 0.6));
    this.flashT = 0.05; gun.flash.visible = true;
    gun.flash.material.rotation = Math.random() * 6.28;
    const fs = (def.id === 'glock' ? 0.16 : 0.3) + Math.random() * 0.12; gun.flash.scale.set(fs, fs, 1);
    this.flashLight.intensity = 6;
    this.audio.gun(def.id);
    if (def.id === 'sniper') this.boltT = 0.0001;
    const adsK = 1 - this.ads * 0.45;
    this.recoil += (def.recoil + Math.random() * def.recoil * 0.5) * adsK;
    P.yaw += (Math.random() - 0.5) * def.recoil * 0.35 * adsK;
    P.pitch += def.recoil * 0.12 * adsK;
    cam.updateMatrixWorld();
    cam.getWorldDirection(this.dir);
    this.right.setFromMatrixColumn(cam.matrixWorld, 0); this.up.setFromMatrixColumn(cam.matrixWorld, 1);
    const moveK = def.id === 'sniper' ? 0.04 : 0.012;
    let spread = lerp(def.spreadHip, def.spreadAds, this.ads) + clamp(P.hspeed / 8, 0, 1) * moveK + (P.onGround ? 0 : 0.02);
    if (P.crouching || P.sitting) spread *= 0.6;
    const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * spread;
    this.dir.addScaledVector(this.right, Math.cos(a) * r).addScaledVector(this.up, Math.sin(a) * r).normalize();
    const o = this.org.copy(cam.position), d = this.dir;
    this.muzzleLight.position.copy(o).addScaledVector(d, 0.9); this.muzzleLight.intensity = def.id === 'glock' ? 4 : 7; this.muzzleT = 0.05;
    if(this.network) { this.network('fire'); return; }
    this.zombies.alert(o.x, o.z, def.loud * (this.hooks.hearing?.() ?? 1));
    this.hooks.onShot && this.hooks.onShot(def, o);
    const tw = this.world.rayHit(o.x, o.y, o.z, d.x, d.y, d.z, RANGE);
    const maxT = Math.min(tw, RANGE);
    let zh = this.zombies.rayHit(o, d, maxT);
    const dmgMul = this.hooks.dmgMul ? this.hooks.dmgMul() : 1;
    const ex = this.hooks.extraRay ? this.hooks.extraRay(o, d, zh ? zh.t : maxT) : null;
    if (ex) {
      zh = null;
      const hp = this.hp.copy(o).addScaledVector(d, ex.t);
      this.fx.emit(hp, 8, ex.color || 0x7a0c0c, 3, 0.5, { x: -d.x, y: -d.y, z: -d.z }, 8);
      this.audio.impact(hp, 'flesh');
      const res = ex.apply(def.dmg * dmgMul, hp);
      this.hooks.onHit(res, ex.zone);
    }
    if (zh) {
      const hp = this.hp.copy(o).addScaledVector(d, zh.t);
      this.fx.emit(hp, zh.zone === 'head' ? 18 : 8, 0x7a0c0c, 3.2, 0.5, { x: -d.x, y: -d.y, z: -d.z }, 8);
      this.audio.impact(hp, 'flesh');
      const res = this.zombies.damage(zh.z, def.dmg * dmgMul, zh.zone);
      this.hooks.onHit(res, zh.zone, zh.z);
    } else if (!ex && tw !== Infinity) {
      const hp = this.hp.copy(o).addScaledVector(d, tw);
      const k = this.world.hitKind;
      if (k === 'water') this.fx.emit(hp, 14, 0x8aa8c0, 2.4, 0.6, { x: 0, y: 2, z: 0 }, 9);
      else {
        const n = k === 'dirt' ? { x: 0, y: 1, z: 0 } : { x: -d.x, y: -d.y * 0.3 + 0.2, z: -d.z };
        this.fx.emit(hp, 9, k === 'dirt' ? 0x5a4630 : k === 'wood' ? 0x7a5a3a : 0x9a9a9a, 2.6, 0.45, n, 9);
      }
      this.audio.impact(hp, k);
    }
  }

  update(dt, inp) {
    const P = this.player, gun = this.gun, def = gun.def;
    this.cool -= dt;
    // weapon switching: lower, swap, raise
    let swapLower = 0;
    if (this.switchT) {
      this.switchT += dt;
      if (this.switchT >= 0.22 && this.cur !== this.next) {
        gun.group.visible = false; this.cur = this.next; this.gun.group.visible = true; gun.flash.visible = false;
      }
      swapLower = this.switchT < 0.22 ? this.switchT / 0.22 : 1 - (this.switchT - 0.22) / 0.25;
      if (this.switchT >= 0.47) { this.switchT = 0; swapLower = 0; }
    }
    const busy = !!this.switchT;
    const wantAds = !def.melee && inp.adsHeld && !this.reloading && !inp.sprinting && inp.canAct && !busy;
    this.ads = damp(this.ads, wantAds ? 1 : 0, def.scope ? 10 : 14, dt);
    this.sprintB = damp(this.sprintB, inp.sprinting ? 1 : 0, 9, dt);
    if (this.reloading) {
      this.reloadT += dt;
      if (this.reloadT >= def.reload) {
        this.reloading = false;
        const take = Math.min(def.mag - gun.mag, gun.reserve);
        if (!this.network) {
          gun.mag += this.unlimitedAmmo ? (def.mag - gun.mag) : take;
          if (!this.unlimitedAmmo) gun.reserve -= take;
        }
      }
    }
    if (this.boltT) { this.boltT += dt; if (this.boltT > def.rate) this.boltT = 0; else if (this.boltT > 0.25 && !this.boltSnd) { this.boltSnd = true; this.audio.bolt(); } }
    if (!this.boltT) this.boltSnd = false;
    // shooting
    const blocked = !!this.hooks.isBlocked?.();
    const canAct = inp.canAct && !blocked;
    const firing = inp.firing && !blocked;
    const pressed = firing && !this.trigger;
    this.trigger = firing;
    if (pressed && this.cool < 0.35) this.queued = true;
    if (!canAct || busy || this.reloading) this.queued = false;
    if ((firing || this.queued) && canAct && !busy) {
      if (def.melee || this.unlimitedAmmo || gun.mag > 0) {
        if (this.cool <= 0 && !this.reloading && !inp.sprinting && (def.auto ? firing : this.queued)) { this.queued = false; this.fire(); }
      } else if (!this.dry && !this.reloading && pressed) { this.audio.empty(); this.dry = true; this.cool = 0.25; this.queued = false; }
    }
    if (!firing) this.dry = false;
    if (this.flashT > 0) { this.flashT -= dt; if (this.flashT <= 0) { for (const g of this.guns) g.flash.visible = false; this.flashLight.intensity = 0; } }
    if (this.muzzleT > 0) { this.muzzleT -= dt; if (this.muzzleT <= 0) this.muzzleLight.intensity = 0; }
    this.kick = damp(this.kick, 0, def.id === 'sniper' ? 8 : 16, dt);
    this.recoil = damp(this.recoil, 0, def.id === 'sniper' ? 4 : 7, dt);

    // pose
    const g = this.gun.group, dd = this.gun.def, ads = this.ads, sb = this.sprintB;
    const lookX = clamp(inp.lookDX, -60, 60), lookY = clamp(inp.lookDY, -60, 60);
    this.swayX = damp(this.swayX, -lookX * 0.0009, 9, dt);
    this.swayY = damp(this.swayY, lookY * 0.0009, 9, dt);
    const move = clamp(P.hspeed / 6, 0, 1) * (P.onGround ? 1 : 0.2);
    const bx = Math.cos(P.bobPhase) * 0.008 * move * (1 - ads * 0.85), by = Math.sin(P.bobPhase * 2) * 0.006 * move * (1 - ads * 0.85);
    const idle = Math.sin(inp.time * 1.4) * 0.0015 * (1 - ads);
    let px = lerp(dd.hip[0], dd.ads[0], ads) + bx + this.swayX * (1 - ads * 0.7) - sb * 0.06;
    let py = lerp(dd.hip[1], dd.ads[1], ads) + by + idle + this.swayY * (1 - ads * 0.7) - sb * 0.07 - swapLower * 0.25;
    let pz = lerp(dd.hip[2], dd.ads[2], ads) + this.kick * (dd.id === 'glock' ? 0.03 : 0.045);
    let rx = this.kick * (dd.id === 'glock' ? 0.25 : 0.06) - sb * 0.25 + this.swayY * 2 - swapLower * 0.6, ry = this.swayX * 2 + sb * 0.7, rz = -this.swayX * 1.5 + sb * 0.1;
    const gun2 = this.gun;
    if(gun2.slide) gun2.slide.position.z = this.kick*.035;
    if(gun2.crystal) gun2.crystal.rotation.y = inp.time*1.3;
    ry += (dd.id === 'emberGun' ? .165 : .055)*(1-ads)*(1-sb);
    if (this.reloading) {
      const p = this.reloadT / dd.reload;
      const env = clamp(Math.min(p / 0.18, (1 - p) / 0.18), 0, 1), e = env * env * (3 - 2 * env);
      py -= e * 0.09; px -= e * 0.03; rz += e * 0.55; rx += e * 0.3; ry += e * 0.2;
      if (gun2.magMesh) {
        let my = gun2.magY;
        if (p > 0.2 && p < 0.42) my -= ((p - 0.2) / 0.22) * 0.3;
        else if (p >= 0.42 && p < 0.58) my -= 0.3;
        else if (p >= 0.58 && p < 0.78) my -= 0.3 * (1 - (p - 0.58) / 0.2);
        gun2.magMesh.position.y = my; gun2.magMesh.visible = my > gun2.magY - 0.26;
      }
      if (p > 0.84 && p < 0.92) pz += Math.sin((p - 0.84) / 0.08 * Math.PI) * 0.03;
    } else if (gun2.magMesh) { gun2.magMesh.position.y = gun2.magY; gun2.magMesh.visible = true; }
    if (gun2.slide) gun2.slide.position.z = gun2.slideZ + clamp(this.kick, 0, 1) * 0.032;
    if (gun2.boltKick) gun2.boltKick.position.z = gun2.boltKickZ + clamp(this.kick, 0, 1) * 0.06;
    if (this.boltT && gun2.bolt) { // bolt action cycle
      const p = this.boltT / dd.rate;
      const k = p > 0.2 && p < 0.75 ? Math.sin((p - 0.2) / 0.55 * Math.PI) : 0;
      gun2.bolt.rotation.z = k * 1.2; gun2.bolt.position.z = 0.08 + k * 0.06;
      rz += k * 0.12 * (1 - ads); py -= k * 0.01;
    }
    g.position.set(px, py, pz);
    g.rotation.set(rx, ry, rz);
    this.swordArm.visible = !!dd.melee;
    if (dd.melee) {
      this.swing = Math.min(1, this.swing + dt / dd.rate);
      swordPose(g, this.swing);
      this.wrist.set(.044, -.028, -.012).applyQuaternion(g.quaternion).add(g.position);
      this.swordArm.position.lerpVectors(this.elbow, this.wrist, .5);
      this.swordArm.scale.y = this.wrist.distanceTo(this.elbow);
      this.swordArm.quaternion.setFromUnitVectors(this.armAxis, this.wrist.sub(this.elbow).normalize());
      gun2.blade.scale.y = Math.max(.001, 1 - swapLower);
      if (gun2.swordLight) gun2.swordLight.intensity = this.swordGlow ? .065 * gun2.blade.scale.y : 0;
      this.muzzleLight.position.set(g.position.x, 0, -.72).applyQuaternion(this.camera.quaternion).add(this.camera.position);
      this.muzzleLight.color.setHex(0xff0614);
      this.muzzleLight.intensity = this.swordGlow ? (1.8 + 2 * Math.sin(Math.PI * this.swing)) * gun2.blade.scale.y : 0;
    } else {
      this.muzzleLight.color.setHex(0xffa24a);
      if (!(this.muzzleT > 0)) this.muzzleLight.intensity = 0;
    }
    g.visible = !this.scoped;
  }

  render(renderer) {
    if (this.scoped) return;
    wasteTint.value = this.world.wasteSky.value;
    this.keyLight.color.setHex(0xffbb76).lerp(this.wasteLight,wasteTint.value);
    this.keyLight.intensity = 2.85 + .85*wasteTint.value;
    renderer.clearDepth();
    renderer.render(this.scene, this.cam);
  }
}
