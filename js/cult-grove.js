import { WornMaterial } from './paint.js';
import * as THREE from '../lib/three.module.min.js';
import { mulberry32 } from './util.js';

// Keep the paths between the tents and the cultist patrol clear. This same
// layout supplies both the server's collisions and the client tree instances.
export function planGrove(cp, hgt, addCircle) {
  const random = mulberry32(cp.seed ^ 4087);
  const trees = [];
  for (const [radius,count] of [[14.7,12],[20,17],[27,24]]) {
    for (let i=0; i<count; i++) {
      const a = (i+random()*.62)*Math.PI*2/count;
      const r = radius+random()*2;
      const x = Math.cos(a)*r, z = Math.sin(a)*r;
      if (Math.abs(x)<2.7 && z>0) continue;
      const size = .74+random()*.61;
      trees.push({x,z,y:hgt(cp.x+x,cp.z+z)-cp.F,size,yaw:a+Math.PI+random()*1.3-.65});
      addCircle(cp.x+x,cp.z+z,.53*size,4*size,'wood');
    }
  }
  for (const s of [-1,1]) {
    addCircle(cp.x+1.94*s,cp.z-7.38,.29,4.6,'wood');
    // Arch two trunks over the banner behind the altar.
    trees.push({x:s*3.7,z:-7.96,y:0,size:1.17,yaw:s>0 ? Math.PI : 0});
    addCircle(cp.x+s*3.7,cp.z-7.96,.62,4.7,'wood');
  }
  return trees;
}

// Build tapered limbs with ridged bark, crooked forks and exposed roots.
function thornTree(seed) {
  const rand = mulberry32(seed), pos = [], colors = [], idx = [];
  const v = (x,y,z)=>new THREE.Vector3(x,y,z);
  const color = new THREE.Color(0x35232a);
  function limb(points,radii,n=6) {
    const curve = new THREE.CatmullRomCurve3(points);
    const steps = (points.length-1)*2;
    const frames = curve.computeFrenetFrames(steps,false);
    const start = pos.length/3;
    for (let i=0;i<=steps;i++) {
      const p = curve.getPointAt(i/steps);
      const r = i%2 ? (radii[(i-1)/2]+radii[(i+1)/2])*.5 : radii[i/2];
      for (let j=0;j<n;j++) {
        const a = 2*Math.PI*j/n+i*.057, k = r*(.83+rand()*.28);
        const q = p.clone().addScaledVector(frames.normals[i],k*Math.cos(a))
          .addScaledVector(frames.binormals[i],k*Math.sin(a));
        const shade = (j%2?.62:1.17)*(.76+.48*rand());
        pos.push(q.x,q.y,q.z);
        colors.push(color.r*shade,color.g*shade,color.b*shade);
        if (i) {
          const a = start+i*n+j, b = start+i*n+(j+1)%n;
          idx.push(a-n,b-n,a,b-n,b,a);
        }
      }
    }
  }
  function bough(origin, angle, len, radius, depth) {
    const points = [origin];
    let a = angle;
    for (let j=1;j<=4;j++) {
      a += (rand()-.5)*1.7;
      const rise = j===4 ? .27 : rand()*.38-.12;
      points.push(points[j-1].clone().addScaledVector(v(Math.cos(a)*.24,rise,Math.sin(a)*.24),len));
    }
    limb(points,[radius,radius*.8,radius*.55,radius*.26,.005],depth?6:4);
    if (depth) for (const side of [-1,1]) {
      bough(points[side<0?1:3],a+side*(.68+rand()),len*(.4+rand()*.24),radius*.46,depth-1);
    }
  }
  const trunk = [v(0,-.7,0),v(0,.65,0),v(-.36,2,.16),v(.32,3.24,-.24),
    v(.24,4.17,.28),v(1.26,4.94,.11),v(1.75,6.1,-.7),v(3.2,6.65,-.28)];
  limb(trunk,[.88,.57,.46,.4,.33,.22,.12,.005],12);
  for (let j=0;j<6;j++) {
    const a=j*1.047+rand()*.38, x=Math.cos(a), z=Math.sin(a);
    limb([trunk[1],v(x*.83,.16,z*.83),v(x*1.62,.12,z*1.62+.34),v(x*2.8,-.2,z*2.8)],
      [.36,.26,.13,.01]);
    bough(trunk[2+j%5],a,3+rand()*2.2,.18+rand()*.12,2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function ritualBanner() {
  const canvas = document.createElement('canvas');
  canvas.width=512; canvas.height=512;
  const ctx=canvas.getContext('2d'), rand=mulberry32(631);
  const wash=ctx.createLinearGradient(0,0,0,512);
  wash.addColorStop(0,'#591b14'); wash.addColorStop(.56,'#ad4e2c'); wash.addColorStop(1,'#ed9554');
  ctx.fillStyle=wash; ctx.fillRect(0,0,512,512);
  ctx.strokeStyle='#2b1012';
  function stroke(x,y,dx,dy,width) {
    ctx.lineWidth=width;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(dx,dy);ctx.stroke();
  }
  for(const r of [162,174,216]) {
    ctx.lineWidth=r===162?9:3;ctx.beginPath();ctx.arc(256,251,r,0,2*Math.PI);ctx.stroke();
  }
  for(let j=0;j<48;j++) {
    const a=j*Math.PI/24;
    stroke(256+183*Math.cos(a),251+183*Math.sin(a),256+207*Math.cos(a),251+207*Math.sin(a),j%3?3:9);
  }
  stroke(256,371,256,117,16);
  for(const s of [-1,1]) for(let j=0;j<3;j++) {
    const y=345-j*68,x=256+s*(116-21*j);
    stroke(256,y,x,y-78,12);
    stroke(x-s*38,y-53,x-s*38,y-103,7);
    stroke(256,348,256+s*(32+j*26),398-j*10,7);
  }
  for(let j=0;j<22000;j++) {
    ctx.fillStyle=j%2?'#290b0933':'#f8ad7122';
    ctx.fillRect(rand()*512,rand()*512,rand()*3,rand()*7);
  }
  const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;
  const geo=new THREE.PlaneGeometry(3.74,3.45,56,20), p=geo.attributes.position;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i),y=p.getY(i);
    p.setZ(i,.09*Math.sin(x*7+y*.43)+.036*Math.cos(16*x));
    p.setY(i,y-.21*(1-x*x/3.5)+(y < -1.7 ? rand()*.22 : 0));
  }
  geo.computeVertexNormals();
  const mat=new WornMaterial({map:tex,emissiveMap:tex,emissive:0x8d4930,side:THREE.DoubleSide});
  return {geo,mat};
}

let trees, banner;
export function dressCamp(cp,group,wood,box,add,hgt) {
  trees ??= [127,811,221].map(thornTree);
  banner ??= ritualBanner();
  const matrix = new THREE.Matrix4();
  for (let j=0;j<trees.length;j++) {
    const batch=cp.grove.filter((_,i)=>i%trees.length===j);
    const mesh=new THREE.InstancedMesh(trees[j],wood,batch.length);
    batch.forEach(({x,y,z,size,yaw},i)=>{
      matrix.makeRotationY(-yaw).scale(new THREE.Vector3(size,size,size)).setPosition(x,y,z);
      mesh.setMatrixAt(i,matrix);
    });
    mesh.castShadow=true;mesh.receiveShadow=true;group.add(mesh);
  }
  const cloth=new THREE.Mesh(banner.geo,banner.mat);
  cloth.position.set(0,2.93,-7.38); group.add(cloth);
  for(const s of [-1,1]) {
    box(.36,4.86,.36,1.94*s,2.43,-7.38,0x321516);
    for(const y of [.24,.5,4.27,4.54]) box(.49,.13,.49,1.94*s,y,-7.38,0x986039);
  }
  box(4.57,.15,.15,0,4.63,-7.38,0x502824);
  // Scattered charcoal, broken shale and deadfall outside the prayer mats.
  const rand=mulberry32(cp.seed ^ 302);
  for (let i=0;i<96;i++) {
    const a=rand()*Math.PI*2, radius=5.9+rand()*14;
    const x=radius*Math.cos(a), z=radius*Math.sin(a);
    for (let j=0;j<5;j++) {
      const dx=x+rand()*1.9-.95,dz=z+rand()*1.9-.95;
      const y=hgt(cp.x+dx,cp.z+dz)-cp.F;
      const r=.04+.23*rand()**2;
      add(new THREE.IcosahedronGeometry(r,0).scale(1.4,.58,1).rotateY(a+j).translate(dx,y,dz),
        [0x2c1918,0x603c32,0x473333][j%3]);
    }
    if (i%3===0) {
      const y=hgt(cp.x+x,cp.z+z)-cp.F;
      for (let j=0;j<3;j++) {
        add(new THREE.CylinderGeometry(.03,.078,.79,5).rotateZ(1.5+j*.09)
          .rotateY(a+.53*Math.sin(j*2)).translate(x+j*.63*Math.cos(a),y+.047,z-j*.63*Math.sin(a)),0x281816);
      }
    }
  }
}
