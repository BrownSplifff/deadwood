import { Matrix4, Vector3 } from '../lib/three.module.min.js';

// A solo run owns its scars. Keep chunk generation and the server seed untouched.
export function createVoidField() {
  const scars = [];
  let field, age = 0;
  const originals = new Map();
  const point = new Vector3(), scale = new Vector3(), matrix = new Matrix4();
  const inside = (s,x,z) => (x-s.x)**2 + (z-s.z)**2 < s.radius**2;
  const gone = (x,z) => {
    for (const scar of scars) if (inside(scar,x,z)) return true;
    return false;
  };

  function restore() {
    for (const [mesh,values] of originals) {
      mesh.instanceMatrix.array.set(values);
      mesh.instanceMatrix.needsUpdate = true;
    }
    originals.clear();
  }

  function fold(mesh,t) {
    if (!mesh?.count) return;
    const a = mesh.instanceMatrix.array;
    for(let i=0;i<mesh.count;i++){
      const j=i*16, x=a[j+12], z=a[j+14];
      if(!inside(field,x,z)) continue;
      if(!originals.has(mesh)) originals.set(mesh,a.slice());
      const dx=x-field.x, dz=z-field.z;
      const delay=.26*Math.hypot(dx,dz)/field.radius;
      const u=Math.min(1,Math.max(0,(t-delay)/(.91-delay)));
      const f=u*u*(3-2*u), angle=f*2.65;
      const c=Math.cos(angle)*(1-f), s=Math.sin(angle)*(1-f);
      point.set(field.x+dx*c-dz*s, a[j+13]*(1-f)+(field.y+2.2)*f+Math.sin(u*Math.PI)*3,
        field.z+dz*c+dx*s);
      matrix.fromArray(a,j).scale(scale.set((1-f)**2,1-f,(1-f)**2)).setPosition(point);
      matrix.toArray(a,j);
    }
    if(originals.has(mesh)) mesh.instanceMatrix.needsUpdate=true;
  }
  return {
    gone, restore,
    open(cast) { field=cast; age=0; },
    reset() {
      restore();
      field=null;
      return scars.splice(0).length;
    },
    update(dt,world,x,z) {
      if(!field)return;
      age+=dt;
      const t=age/field.duration;
      if(t>=1){
        scars.push(field);
        field=null;
        world.refreshScenery(x,z);
        return;
      }
      for(const {g} of world.loaded.values()){
        for(const mesh of g.children) if(mesh.userData.loose) fold(mesh,t);
      }
      fold(world.grass.mesh,t);
    }
  };
}
