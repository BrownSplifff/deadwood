import { PaintedStandard } from './paint.js';
import * as THREE from '../lib/three.module.min.js';
import { desertWeight } from './biomes.js';
import { raySphereT } from './util.js';

const flights = Array.from({length:6}, (_,i)=>({x:0,z:0,r:74+i*16,phase:i*1.9}));
for(let x=450;x<1900;x+=260) for(let z=-1300;z<1400;z+=260) {
  if(desertWeight(x,z)<.85) continue;
  for(let i=0;i<3;i++) flights.push({x,z,r:50+i*9,phase:i*2.09,desert:true});
}

function position(f,t,world) {
  const a=f.phase+t*(f.desert ? .14 : .21);
  return {x:f.x+Math.sin(a)*f.r,y:world.hgt(f.x,f.z)+(f.desert?76:48)+8*Math.sin(a*2),
    z:f.z+Math.cos(f.desert?a:2*a)*f.r*.8};
}

export function hitFlight(o,d,max,time,world,deaths) {
  let best;
  flights.forEach((f,id)=>{
    if(deaths.has(id)||Math.hypot(o.x-f.x,o.z-f.z)>max+f.r) return;
    const p=position(f,time,world);
    const t=raySphereT(o.x,o.y,o.z,d.x,d.y,d.z,p.x,p.y,p.z,f.desert?3:2);
    if(t>=0&&t<max) {
      max=t;
      best={t,zone:'body',color:0x6f2823,apply:()=>{deaths.set(id,time);return {killed:true};}};
    }
  });
  return best;
}

function model(desert) {
  const root=new THREE.Group(), wings=[];
  const hide=new PaintedStandard({color:desert?0x544035:0x60535a,side:THREE.DoubleSide,roughness:.94});
  const bone=new PaintedStandard({color:0xae9679,roughness:.9});
  function part(x,y,z,sx,sy,sz,mat=hide) {
    const m=new THREE.Mesh(new THREE.SphereGeometry(1,10,7),mat);
    m.position.set(x,y,z);m.scale.set(sx,sy,sz);root.add(m);
  }
  part(0,0,0,.52,.52,1.3); part(0,.31,-1.23,.29,.31,.65);
  part(0,.23,-1.82,.16,.15,.55,bone); part(0,.5,-.8,.09,.28,.64);
  for(const side of [-1,1]) {
    part(side*.26,-.29,.38,.11,.24,.52,bone);
    const wing=new THREE.Group();
    root.add(wing);wings.push(wing);
    const span=desert?5.8:4.1, outline=new THREE.Shape();
    outline.moveTo(0,-.63);outline.quadraticCurveTo(span*.57,-1.4,span,0);
    if(desert) for(let i=0;i<7;i++) {
      outline.lineTo(span*(1-i*.13),.65+i*.15);
      outline.lineTo(span*(.95-i*.13),.36+i*.15);
    }
    else outline.quadraticCurveTo(span*.51,.06,span*.35,.8);
    outline.quadraticCurveTo(.55,1.45,0,.84);outline.closePath();
    const surface=new THREE.Mesh(new THREE.ShapeGeometry(outline,12),hide);
    surface.rotation.x=Math.PI/2;wing.add(surface);wing.scale.x=side;
    const spar=new THREE.Mesh(new THREE.CapsuleGeometry(.08,span*.69,3,5),bone);
    spar.rotation.z=Math.PI/2;spar.position.set(span*.4,.02,-.52);wing.add(spar);
  }
  return {root,wings};
}

export class SkyWildlife {
  constructor(scene,world,audio) {
    Object.assign(this,{scene,world,audio,models:new Map(),deaths:new Map(),nextCall:5});
  }
  reset() { this.deaths.clear(); this.nextCall=5; }
  update(time,camera,deaths=this.deaths) {
    let nearest;
    flights.forEach((f,id)=>{
      let bird=this.models.get(id);
      if(Math.hypot(camera.x-f.x,camera.z-f.z)>f.r+165) { if(bird) bird.root.visible=false; return; }
      if(!bird) { bird=model(f.desert);this.models.set(id,bird);this.scene.add(bird.root); }
      const died=deaths.get(id), fall=died===undefined?0:Math.max(0,time-died);
      const p=position(f,died??time,this.world), q=position(f,(died??time)+.1,this.world);
      bird.root.position.set(p.x+(q.x-p.x)*fall*5,p.y-6*fall*fall,p.z+(q.z-p.z)*fall*5);
      bird.root.visible=fall<5&&bird.root.position.y>this.world.hgt(p.x,p.z);
      bird.root.rotation.set(fall*1.8,Math.atan2(p.x-q.x,p.z-q.z),fall*3);
      const flap=fall?-.3:Math.sin(time*(f.desert?3.1:5.2)+f.phase)*(.18+.44*Math.max(0,Math.sin(time*.8+f.phase)));
      bird.wings.forEach((wing,i)=>wing.rotation.z=(i===0?-1:1)*flap);
      const distance=bird.root.position.distanceTo(camera);
      if(died===undefined&&distance<135&&(!nearest||distance<nearest.distance)) nearest={bird,f,distance};
    });
    if(nearest&&time>this.nextCall&&this.audio.ctx?.state==='running') {
      this.audio.skyCall(nearest.bird.root.position,nearest.f.desert);
      this.nextCall=time+9;
    }
  }
}
