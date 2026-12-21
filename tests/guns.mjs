// node tests/guns.mjs
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const preset=process.argv[2] || 'medium';
const server=spawn(process.execPath,['serve.mjs','32765'],{env:{...process.env,NO_OPEN:'1'}});
let browser;
try {
  await once(server.stdout,'data');
  browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:960,height:540}});
  const errors=[];

  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{
    if(m.type()==='error' && !m.text().includes('404'))errors.push(m.text().slice(-1300));
  });
  await page.addInitScript(quality=>localStorage.setItem('deadwood-settings',JSON.stringify({quality})),preset);
  await page.goto('http://127.0.0.1:32765/?debug&autostart');
  await page.waitForFunction(()=>window.__dw);
  await page.waitForFunction(()=>window.__dw.G.survive>1);
  await page.keyboard.press('/');
  await page.keyboard.press('KeyQ');
  await page.keyboard.press('KeyT');
  assert.deepEqual(await page.evaluate(()=>[
    document.querySelector('#ultimate').hidden, __dw.player.speedMultiplier===undefined,
    __dw.devConsole.state.speed, __dw.devConsole.state.stamina,
    __dw.zombies.singularities?.length || 0
  ]),[true,true,1,false,0]);
  const sheet=await page.evaluate(async()=>{
    const T=await import('/lib/three.module.min.js');
    const {gunProp,GUNS}=await import('/js/weapon.js');
    const r=new T.WebGLRenderer({antialias:true});
    r.setSize(1440,1024);
    r.setClearColor(0x302a30);
    r.setScissorTest(true);
    const scene=new T.Scene();
    scene.add(new T.AmbientLight(0xccc2ff,2.2));
    for(const [x,y,z,c,k] of [[-2,3,-2,0xffbc75,4.4],[1,2,1,0xff862c,4]]){
      const l=new T.DirectionalLight(c,k);l.position.set(x,y,z);scene.add(l);
    }
    const out=document.createElement('canvas');out.width=1440;out.height=1024;
    const ctx=out.getContext('2d');
    const guns=GUNS.filter(g=>!g.melee);
    for(const [i,g] of guns.entries()){
      const model=gunProp(g.id);
      scene.add(model);
      const bounds=new T.Box3().setFromObject(model);
      model.position.sub(bounds.getCenter(new T.Vector3()));
      const size=bounds.getSize(new T.Vector3());
      const h=Math.max(size.y*.58,size.z*.12),w=h*1440/256;
      model.position.z+=w*.12;
      const camera=new T.OrthographicCamera(-w,w,h,-h,.01,10);
      camera.position.set(-2,.14,-.17);camera.lookAt(0,0,0);
      r.setViewport(0,768-i*256,1440,256);
      r.setScissor(0,768-i*256,1440,256);
      r.render(scene,camera);
      scene.remove(model);
    }
    ctx.drawImage(r.domElement,0,0);
    ctx.fillStyle='#efaa64';ctx.font='30px Georgia';
    guns.forEach((g,i)=>ctx.fillText(g.name.split(' ')[0],24,132+i*256));
    r.dispose();
    return out.toDataURL('image/jpeg',.95).split(',')[1];
  });
  await writeFile(join(tmpdir(),'dw-guns.jpg'),Buffer.from(sheet,'base64'));
  for(const index of [1,2,3,0,4]){
    await page.keyboard.press('Digit'+(index+1));
    await page.waitForFunction(i=>__dw.weapon.cur===i&&!__dw.weapon.switchT,index,{timeout:6000});
    if(index===3) continue;
    await page.screenshot({path:join(tmpdir(),'dw-gun'+index+'.jpg')});
    await page.mouse.down({button:'right'});
    await page.waitForFunction(()=>__dw.weapon.ads>.95,null,{timeout:3500});
    await page.screenshot({path:join(tmpdir(),'dw-sight'+index+'.jpg')});
    await page.mouse.up({button:'right'});
    await page.mouse.down();
    await page.waitForFunction(()=>__dw.weapon.mag<__dw.weapon.gun.def.mag,null,{timeout:3500});
    await page.mouse.up();
    await page.keyboard.press('KeyR');
    await page.waitForFunction(()=>__dw.weapon.mag===__dw.weapon.gun.def.mag,null,{timeout:8500});
    console.log('passed slot',index+1);
  }
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  server.kill();
}
