import { WornMaterial } from './paint.js';
import * as THREE from '../lib/three.module.min.js';
import { mulberry32 } from './util.js';

// One shared sheet for the three cities. Each square covers a storey.
// Shop fronts span two squares so the lettering stays legible at street level.
function citySheet() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2048;
  const ctx = canvas.getContext('2d'), rand = mulberry32(7345);
  const fill = (c,x,y,w,h) => { ctx.fillStyle=c;ctx.fillRect(x,y,w,h); };
  const line = (c,w,x,y,u,v) => {
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.lineWidth=w;ctx.strokeStyle=c;ctx.stroke();
  };
  function cell(x,y,w,draw) {
    ctx.save();
    ctx.translate(x*256,y*256);ctx.beginPath();ctx.rect(0,0,w,256);ctx.clip();
    draw();ctx.restore();
  }
  function decay(w) {
    for(let i=0;i<110;i++) {
      const x=rand()*w,y=rand()*250;
      fill('rgba(20,17,9,.09)',x,y,rand()*13,rand()*80);
      fill('rgba(15,14,9,.13)',x,y,2,rand()*86);
    }
    const shade=ctx.createLinearGradient(0,0,0,256);
    shade.addColorStop(0,'#110d08a0');shade.addColorStop(.22,'#15170d08');
    shade.addColorStop(.8,'#160e0b00');shade.addColorStop(1,'#13150965');
    fill(shade,0,0,w,256);
    for(let i=0;i<7;i++) {
      let x=rand()*w,y=rand()*225;
      for(let n=0;n<7;n++) {
        const u=x+rand()*18-9,v=y+rand()*9;
        line('#211c1a77',1.3,x,y,u,v);x=u;y=v;
      }
    }
  }
  function panes(x,y,w,h,cols,rows,warm) {
    fill('#201c19',x-5,y-5,w+10,h+10);
    for(let i=0;i<cols;i++) for(let j=0;j<rows;j++) {
      const dx=x+i*w/cols,dy=y+j*h/rows;
      const broken=rand()<.23;
      fill(broken?'#0e1115':warm?'#cf9363':['#394646','#475152','#222f31','#303738'][Math.floor(rand()*4)],
        dx+2,dy+2,w/cols-4,h/rows-4);
      if(!broken && rand()<.45) {
        ctx.beginPath();ctx.moveTo(dx+3,dy+2);ctx.lineTo(dx+w/cols-4,dy+2);
        ctx.lineTo(dx+4,dy+h/rows-4);ctx.fillStyle='#b3c7c322';ctx.fill();
      }
    }
  }
  function boards(x,y,w,count) {
    for(let i=0;i<count;i++){
      ctx.save();ctx.translate(x,y+i*34);ctx.rotate(rand()*.56-.28);
      fill('#19140ea3',-w/2,5,w,19);
      fill(i%2?'#67513b':'#886949',-w/2,0,w,18);
      fill('#bd987b',-w/2,0,w,2);
      for(const s of [-1,1])fill('#282321',s*(w/2-7),8,3,3);
      ctx.restore();
    }
  }
  for(let row=0;row<4;row++) for(let col=0;col<8;col++) cell(col,row,256,()=>{
    const masonry = ['#99563d','#ac9881','#627565','#8e8475'][row];
    fill('#4e4137',0,0,256,256);
    const bh=[10,24,32,16][row], bw=[24,64,64,36][row];
    for(let j=0;j<256/bh;j++) for(let i=-1;i<256/bw;i++) {
      const x=(i+j%2*.5)*bw;
      fill(masonry,x,j*bh,bw-1,bh-1);
      fill('rgba(34,21,15,'+rand()*.32+')',x,j*bh,bw-1,bh-1);
      fill('#ffedc31c',x,j*bh,bw-2,1);
    }
    const arch = row===1 || row===3;
    const trim = ['#b89679','#d0bda0','#92a08b','#b9a48b'][row];
    if(arch) {
      ctx.beginPath();ctx.arc(128,98,65,Math.PI,2*Math.PI);
      ctx.fillStyle='#222526';ctx.fill();ctx.strokeStyle=trim;ctx.lineWidth=14;ctx.stroke();
      for(let j=0;j<=12;j++) {
        const a=j*Math.PI/12, x=Math.cos(a),y=-Math.sin(a);
        line('#463a31',1.5,128+57*x,98+57*y,128+74*x,98+74*y);
        if(j%2===0) line('#131516',3,128,98,128+55*x,98+55*y);
      }
      fill(trim,119,18,18,24);
    } else {
      fill('#36281fad',48,46,160,32); fill(trim,46,37,164,15);fill('#543b32',45,54,166,4);
    }
    const y=arch?98:62;
    for(const x of [58,187])fill(trim,x,y-2,11,208-y);
    panes(74,y,108,201-y,row===2?3:2,3,col===5);
    fill('#20191592',55,211,149,15);fill(trim,48,205,160,11);fill('#c6b799',48,205,160,2);
    if(col===2||col===6) boards(128,112,153,col===2?3:1);
    if(col===4) {
      fill('#201c17',88,185,84,41);fill('#9e9986',85,177,84,39);
      for(let k=0;k<8;k++)fill('#4d4940',91,182+k*4,61,2);
      line('#1d211a',3,161,207,194,245);
    }
    decay(256);
  });
  const stores = ['CINDER HARDWARE','NORTHLINE','ORCHARD PHARMACY','MOTEL   27','RIVERBANK','THE BRASS KEY','MARKET','UNION  ELECTRIC'];
  for(let i=0;i<8;i++) cell(i%4*2,4+(i>>2),512,()=>{
    const paint=['#733f2c','#45554a','#435550','#80372c','#836943','#453530','#596036','#644737'][i];
    fill('#2a241d',0,0,512,256);
    fill(paint,0,0,512,74);fill('#b7a179',5,9,502,4);fill('#c7ae7d',5,61,502,4);
    ctx.font='bold 36px Georgia';ctx.textAlign='center';ctx.fillStyle='#ebd6a1';
    ctx.fillText(stores[i],256,50,476);
    for(const x of [18,305]) {
      fill(paint,x-9,84,207,172);panes(x,91,188,125,4,2,false);
      fill('#98836a',x-4,221,198,5);
      if(rand()<.64)boards(x+94,133,199,2);
    }
    fill('#615044',216,84,80,172);panes(226,98,60,96,2,2,false);
    fill('#362920',223,203,65,46);fill('#e3c78c',282,194,6,7);
    for(const x of [0,205,296,501])fill('#a99270',x,70,11,186);
    decay(512);
  });
  // Cutout foliage, with a separate patch of pale fungal threads.
  for(let k=0;k<8;k++) cell(k,6,256,()=>{
    if(k===7) {
      for(let i=0;i<84;i++) {
        let x=128,y=139;
        const a=i*2.4, reach=4+rand()*8;
        for(let j=0;j<11;j++){
          const u=x+Math.cos(a)*reach+(rand()-.5)*12,v=y+Math.sin(a)*reach+(rand()-.5)*12;
          line(j<4?'#9c622faa':'#dda86f99',4.6-j*.35,x,y,u,v);
          line('#dea36d91',1.2,x,y,u+rand()*22-11,v+rand()*22-11);
          x=u;y=v;
        }
      }
      return;
    }
    for(let j=0;j<(k<4?34:60);j++) {
      const down=k<4, grass=k===6;
      let x=rand()*204+26,y=down?0:256;
      const edge=Math.sin(x*Math.PI/256);
      const len=down ? 2+Math.floor(rand()*31*edge) : 3+Math.floor(rand()*25*edge);
      const lean=(rand()-.5)*(down?2:5);
      for(let i=0;i<len;i++) {
        const u=x+lean+(rand()-.5)*4, v=y+(down?7:-8);
        line(grass?'#767637':'#363d21',grass?2:3,x,y,u,v);
        ctx.save();ctx.translate(x,y);ctx.rotate((i%2?1:-1)*(.38+rand()));
        ctx.fillStyle=['#587330','#879044','#364a21','#a1a553','#586028','#77883a'][Math.floor(rand()*6)];
        ctx.beginPath();ctx.ellipse(0,5,grass?1.7:3+rand()*3,grass?18:6+rand()*6,0,0,Math.PI*2);ctx.fill();ctx.restore();
        x=u;y=v;
      }
    }
  });
  for(let k=0;k<8;k++) cell(k,7,256,()=>{
    fill('#43413d',0,0,256,256);
    for(let i=0;i<95;i++){
      const x=rand()*256,y=rand()*256,r=rand()*64;
      const g=ctx.createRadialGradient(x,y,0,x,y,r);
      g.addColorStop(0,i%2?'#25231f85':'#76705268');g.addColorStop(1,'#49473500');
      fill(g,x-r,y-r,r*2,r*2);
    }
    if (k>=6) {
      for(let j=0;j<256;j+=64) for(let i=0;i<256;i+=64) {
        fill('rgba(172,165,137,'+(.18+rand()*.29)+')',i,j,62,62);
        fill('#28291faa',i,j+62,64,2);
        fill('#28291faa',i+62,j,2,64);
      }
      for(let i=0;i<85;i++) {
        const x=rand()*256,y=rand()*256;
        fill('#2d391d5c',x,y,rand()*21,rand()*8);
      }
    }
    decay(256);
  });
  const pixels=ctx.getImageData(0,0,2048,2048),data=pixels.data;
  for(let j=0;j<data.length;j+=4){
    const n=(rand()-.5)*33;
    data[j]+=n;data[j+1]+=n;data[j+2]+=n;
  }
  ctx.putImageData(pixels,0,0);
  const tex=new THREE.CanvasTexture(canvas);
  tex.colorSpace=THREE.SRGBColorSpace;tex.anisotropy=4;
  return new WornMaterial({map:tex,emissiveMap:tex,emissive:0x432f21,
    side:THREE.DoubleSide,alphaTest:.35});
}

// Lobed bracket fungus with a pale rolled lip and radial gills underneath.
// The flat back attaches to a wall. All colonies share this geometry.
function bracket() {
  const pos=[], colors=[], indices=[];
  const bands=[
    [0,.32,0x552920],[.31,.3,0x77351e],[.55,.23,0xda702d],[.7,.21,0x943218],
    [.86,.13,0xd76022],[.98,.07,0xffbd62],[1,0,0xffdb94],[.91,-.08,0xe7a45a],
    [.44,-.15,0xc4773c],[0,-.32,0x823f23],
  ];
  const color=new THREE.Color(), n=16;
  for(let j=0;j<bands.length;j++) for(let i=0;i<=n;i++){
    const [radius,height,col]=bands[j], a=Math.PI*i/n;
    const r=radius*(1+.095*Math.cos(5*a)+.046*Math.cos(11*a));
    pos.push(Math.cos(a)*r,height+r*.072*Math.sin(5*a),Math.sin(a)*r*.78);
    color.setHex(col).multiplyScalar(j>=7&&i%2 ? .5 : 1);
    colors.push(color.r,color.g,color.b);
    if(i&&j) {
      const b=j*(n+1)+i;
      indices.push(b-n-2,b-1,b,b-n-2,b,b-n-1);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.setIndex(indices);geo.computeVertexNormals();
  return geo;
}

let sheet, fan;
const fungusMaterial=new WornMaterial({
  vertexColors:true,side:THREE.DoubleSide,emissive:0x351303,
});

export function dressBlock(block,group,part) {
  sheet ??= citySheet();
  fan ??= bracket();
  const rand=mulberry32((block.x*7193)^(block.z*33791));
  const pick=n=>Math.floor(rand()*n);
  const pos=[],uv=[],indices=[],caps=[];
  const dummy=new THREE.Object3D();
  function quad(x,y,z,w,h,yaw,col,row,tiles=1,road=false) {
    const dx=Math.cos(yaw)*w*.5,dz=-Math.sin(yaw)*w*.5;
    const b=pos.length/3;
    const v=road?0:h, depth=road?-h:0;
    pos.push(x-dx,6+y,z-dz,x+dx,6+y,z+dz,
      x+dx,6+y+v,z+dz+depth,x-dx,6+y+v,z-dz+depth);
    const u0=(col+.009)/8,u1=(col+tiles-.009)/8,v0=1-(row+.991)/8,v1=1-(row+.009)/8;
    uv.push(u0,v0,u1,v0,u1,v1,u0,v1);
    indices.push(b,b+1,b+2,b,b+2,b+3);
  }
  function bush(x,z,size,grass=false) {
    const a=rand()*Math.PI;
    for(const angle of [a,a+1.57]) quad(x,.04,z,size*1.7,size,angle,grass?6:4+pick(2),6);
  }
  // Sagging service lines between surviving buildings on opposite sidewalks.
  for (const left of block.towers) for(const right of block.towers) {
    if(right.x<=left.x || right.z!==left.z) continue;
    const start=left.x+left.w/2, length=right.x-right.w/2-start;
    const z=left.z+Math.min(left.d,right.d)*.31;
    const height=Math.min(10.38,Math.min(left.floors,right.floors)*3.6-.38);
    for(const x of [start,right.x-right.w/2]) {
      part(x,height,z,.84,.14,1.46,0x48372e);
      part(x,height-.43,z,.27,.91,.21,0x48372e);
    }
    for(let wire=0;wire<3;wire++) {
      const sag=1.25+rand()*1.64;
      const y=t=>height-4*t*(1-t)*sag;
      for(let k=0;k<9;k++){
        const a=y(k/9),b=y((k+1)/9),run=length/9;
        part(start+run*(k+.5),(a+b)*.5,z+(wire-1)*.47,.05,.05,
          Math.hypot(run,b-a)+.04,0x1d1c1a,Math.PI/2,Math.atan2(a-b,run));
      }
    }
  }
  for(const {x,z,w,d,floors} of block.towers) {
    const style=floors<6 && rand()<.72?0:pick(4), h=floors*3.6;
    const trim=[0x917767,0xb8a184,0x566358,0x817770][style];
    const rust=0x463932;
    for(let face=0;face<4;face++) {
      const yaw=face*Math.PI/2, nx=Math.sin(yaw), nz=Math.cos(yaw);
      const width=face%2?d:w, depth=(face%2?w:d)*.5;
      const X=(a,b)=>x+nz*a+nx*(depth+b), Z=(a,b)=>z-nx*a+nz*(depth+b);
      const panel=(a,y,b,w,h,c,r,n=1)=>quad(X(a,b),y,Z(a,b),w,h,yaw,c,r,n);
      const beam=(a,y,b,w,h,d,color,tilt=0)=>part(X(a,b),y,Z(a,b),w,h,d,color,yaw,tilt);
      const bays=Math.max(4,2*Math.round(width/7.4)), pitch=width/bays;
      const shop=pick(8);
      for(let i=0;i<bays;i++) {
        const a=(i+.5)*pitch-width/2;
        if(i%2===0) {
          const sign=(shop+i/2)%8;
          panel(a+pitch/2,0,.055,pitch*2,3.6,2*(sign%4),4+(sign>>2),2);
          if(rand()<.44) {
            beam(a+pitch/2,2.47,.65,pitch*1.87,.13,1.43,rand()<.5?0x525c42:0x793b2b,.23);
            beam(a+pitch/2,2.22,1.31,pitch*1.87,.27,.08,0x46312a);
          }
        }
        // Project selected upper windows forward, with side returns and sills.
        const bay=face%2===0 && (i===1 || i===bays-2) && style!==3;
        if(bay) beam(a,h/2+1.8,.32,pitch*.99,h-3.6,.69,trim);
        for(let f=1;f<floors;f++) {
          const y=3.6*f, b=bay?.71:.047;
          panel(a,y,b,pitch,3.6,pick(8),bay?2:style);
          if(bay||f===1) beam(a,y+.58,b,pitch*.65,.12,.31,trim);
        }
        if(i%2===0) {
          beam(a-pitch/2+.11,h/2,.067,.25,h,.31,trim);
          beam(a-pitch/2+.11,.44,.16,.46,.88,.46,trim);
        }
      }
      for(const y of [3.58,h-.32,h]) beam(0,y,.1,width+.38,.24,.64,trim);
      beam(0,h-.56,.13,width+.1,.12,.46,rust);
      beam(-width*.48,h/2,.27,.14,h,.14,rust);
      // Metal rainwater pipe straps and projecting air-conditioning units.
      for(let y=2;y<h;y+=4.8)beam(-width*.48,y,.28,.26,.08,.23,0x8a765d);
      for(let j=0;j<Math.min(floors-1,3);j++) {
        const a=(pick(bays)+.5)*pitch-width/2, y=4.3+3.6*j;
        beam(a,y,.38,1.17,.55,.87,0x968979);
        for(let k=0;k<4;k++)beam(a-.07,y-.16+.103*k,.82,.84,.058,.046,0x292822);
      }
      // Curtain vines start at parapets, drainpipes and damaged upper floors.
      const trail=(rand()-.5)*(width-5);
      for(let i=0;i<18;i++) {
        const a=i<8?trail+rand()*3-1.5:(rand()-.5)*(width-3);
        const top=i<8?h+.31:3.6*(1+pick(floors-1))+.18;
        const length=Math.min(top,1.7+rand()*(i<8?11:6.4));
        const bay=face%2===0&&style!==3&&Math.abs(Math.abs(a)-(width/2-1.5*pitch))<pitch*.5;
        panel(a,top-length,bay?.91:.33,1.3+rand()*3.4,length,pick(4),6);
      }
      for(let j=0;j<7;j++){
        const a=(rand()-.5)*(width-2);
        const size=.9+rand()*2.8;
        panel(a,h-.16,0,size*1.64,size,4+pick(2),6);
        bush(X(a,.8),Z(a,.8),.54+rand()*1.36);
      }
      // Fans emerge in overlapping tiers along damp wall seams.
      const colonies=1+pick(3), host=(pick(bays-1)+1)*pitch-width/2;
      for(let j=0;j<colonies;j++) {
        const a=j===0 ? host : (rand()-.5)*(width-4);
        const y=j===0 ? 1.78 : 4.7+rand()*(h-5);
        const size=j===0?.65+rand()*.42:.8+rand()*1.14;
        const outer=y>3.6&&face%2===0&&style!==3&&Math.abs(Math.abs(a)-(width/2-1.5*pitch))<pitch*.5;
        const base=outer?.73:.095;
        panel(a,y-1.65*size,base,3.4*size,3.9*size,7,6);
        const count=8+pick(7);
        for(let k=0;k<count;k++) {
          const r=(.22+rand()*.58)*size;
          const offset=a+Math.sin(k*2.39)*r*1.21;
          dummy.position.set(X(offset,base-.05),6+Math.max(.2,y+size*(k-count/2)*.221),Z(offset,base-.05));
          dummy.rotation.set(rand()*.33-.17,yaw+rand()*.64-.32,rand()*.45-.22,'YXZ');
          dummy.scale.set(r,r*.85,r);
          dummy.updateMatrix();caps.push(dummy.matrix.clone());
        }
      }
    }
  }
  // Pave each lot up to the curb, including the short storefront setbacks.
  const slab=37/7;
  const roofRandom=mulberry32(block.x*319+block.z*17);
  for (const tower of block.towers) {
    for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++){
      if((Math.abs(i)+.5)*slab<tower.w*.5 && (Math.abs(j)+.5)*slab<tower.d*.5)continue;
      quad(tower.x+i*slab,.052,tower.z+(j+.5)*slab,slab,slab,0,6+(Math.abs(j+i)%2),7,1,true);
    }
    const h=tower.floors*3.6;
    for(let i=0;i<4;i++)for(let j=0;j<4;j++) {
      const x=tower.x+tower.w*((i+.5)/4-.5),z=tower.z+tower.d*((j+1)/4-.5);
      quad(x,h+.05,z,tower.w/4,tower.d/4,0,Math.floor(roofRandom()*6),7,1,true);
      if (i===1 && j===1) {
        part(x,h+1.48,z,4.1,2.96,3.7,0x65584b);
        part(x,h+3,z,4.38,.18,3.96,0x413f32);
        part(x+.82,h+1.14,z+1.88,1.2,2.28,.12,0x342a22);
        part(x+3.8,h+.34,z,3.68,.61,.87,0x78796e);
      }
    }
  }
  for(const offset of [0,50]) for(let i=0;i<10;i++) {
    const x=block.x,z=block.z;
    quad(x+i*10+5,.039,z+offset+6.5,10,13,0,pick(6),7,1,true);
    quad(x+offset,.049,z+i*10+10,13,10,0,pick(6),7,1,true);
    for(const sign of [-1,1]) {
      const s=6.45*sign;
      if(i%5===0 || i%5===4)continue;
      part(x+i*10+5,.085,z+offset+s,9.96,.15,.34,0x706853);
      part(x+offset+s,.085,z+i*10+5,.34,.15,9.96,0x706853);
      for(let j=0;j<9;j++){
        const d=i*10+rand()*10, e=offset+s+rand()*6-3;
        bush(x+d,z+e,.33+rand()*.96,j%2);
        bush(x+e,z+d,.33+rand()*.96,j%2);
      }
    }
  }
  for(const car of block.cars) for(let i=0;i<15;i++){
    const a=rand()*Math.PI*2;
    bush(car.x+Math.cos(a)*(car.across?2.32:1.04),car.z+Math.sin(a)*(car.across?1.04:2.32),.42+rand()*.68,i%3);
  }
  // Low vegetation leaves the open lots passable and keeps sightlines clear.
  for (const dx of [25,75]) for(const dz of [25,75]) {
    const x=block.x+dx,z=block.z+dz;
    if(block.towers.some(t=>t.x===x && t.z===z))continue;
    for(let i=0;i<18;i++) {
      const u=x+rand()*30-15,v=z+rand()*30-15;
      for(let k=0;k<8;k++)bush(u+rand()*5-2.5,v+rand()*5-2.5,.44+rand()*.96,k%3);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(indices);geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,sheet);
  mesh.userData.own=true;mesh.receiveShadow=true;group.add(mesh);
  if(!caps.length)return;
  const fungus=new THREE.InstancedMesh(fan,fungusMaterial,caps.length);
  caps.forEach((matrix,i)=>fungus.setMatrixAt(i,matrix));
  fungus.computeBoundingSphere();
  const all = fungus.instanceMatrix.array.slice();
  fungus.userData.updateRange = (x,z) => {
    const dst = fungus.instanceMatrix.array;
    let count=0;
    for(let i=0;i<all.length;i+=16) {
      const dx=all[i+12]-x, dz=all[i+14]-z;
      if(dx*dx+dz*dz>46*46) continue;
      for(let k=0;k<16;k++)dst[count*16+k]=all[i+k];
      count++;
    }
    fungus.visible=count>0;
    fungus.count=count;
    if (count) fungus.instanceMatrix.needsUpdate=true;
  };
  fungus.name='Bracket fungi';
  group.add(fungus);
  return fungus;
}
