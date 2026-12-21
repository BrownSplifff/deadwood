// node tests/forest.mjs [medium|low|high|ultra] [--tour]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const preset=process.argv[2] || 'medium';
const server=spawn(process.execPath,['serve.mjs','32759'],{env:{...process.env,NO_OPEN:'1'}});
let browser;
try {
  await once(server.stdout,'data');
  browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:960,height:540}});
  const errors=[];
  const art=new Set();
  page.on('response', response=>{
    const path=new URL(response.url()).pathname;
    if(path.startsWith('/lib/paint/') && response.ok())art.add(path);
  });
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{
    if(m.type()==='error' && !m.text().includes('404'))errors.push(m.text().slice(-1300));
  });
  await page.addInitScript(quality=>localStorage.setItem('deadwood-settings',JSON.stringify({quality})),preset);
  await page.goto('http://127.0.0.1:32759/?debug&autostart');
  await page.waitForFunction(()=>window.__dw);
  async function sample(x,z,quality,name,seconds=0){
    const result=await page.evaluate(async({x,z,quality,seconds,checkSky})=>{
      const {player,renderer:r,world:w,camera:c,scene,G,applyQuality,drawWorld,QUALITY}=window.__dw;
      player.pos.set(x,w.hgt(x,z),z);
      G.survive=seconds;
      const start=performance.now();
      if(window.lastQuality && window.lastQuality!==quality)applyQuality(quality);
      else w.rebuildChunks(x,z);
      window.lastQuality=quality;
      const rebuild=performance.now()-start;
      const gl=r.getContext();
      const ext=gl.getExtension('WEBGL_debug_renderer_info');
      const gpu=ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      const streamingStart=performance.now();
      let stable=0, loaded=w.loaded.size;
      while(stable<5){
        await new Promise(requestAnimationFrame);
        stable=w.loaded.size===loaded?stable+1:0;
        loaded=w.loaded.size;
        if(performance.now()-streamingStart>12000)break;
      }
      const settle=performance.now()-streamingStart;
      const a=[];
      let t=performance.now();
      for(let i=0;i<35;i++){
        await new Promise(requestAnimationFrame);
        const u=performance.now();
        if(i>=5)a.push(u-t);
        t=u;
      }
      a.sort((a,b)=>a-b);
      c.position.set(x,w.hgt(x,z)+1.7,z);
      c.rotation.set(0,-.7,0,'YXZ');
      r.info.autoReset=false; r.info.reset();
      drawWorld(scene,c,QUALITY[quality],G);
      window.pic=r.domElement.toDataURL('image/jpeg',.94);
      r.info.autoReset=true;
      const result={waste:w.wasteSky.value,bloodMoon:w.redMoonMat.opacity,gpu,quality,loaded,settle,rebuild,median:a[15],p95:a[28],...r.info.render,...r.info.memory};
      if(checkSky){
        // Hold the camera and simulation still and advance just the sky clock.
        const skyRow=()=>{
          const pixels=new Uint8Array(gl.drawingBufferWidth*4);
          gl.readPixels(0,Math.floor(gl.drawingBufferHeight*.84),pixels.length/4,1,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
          return pixels;
        };
        const before=skyRow(), time=w.skyTime.value;
        w.skyTime.value=time+4;
        drawWorld(scene,c,QUALITY[quality],G);
        w.skyTime.value=time;
        const after=skyRow();
        result.changed=before.filter((v,i)=>Math.abs(v-after[i])>2).length;
      }
      return {...result,error:gl.getError()};
    },{x,z,quality,seconds,checkSky:name==='sand'||name==='ash'});
    console.log(name,result);
    assert.deepEqual(errors,[]);
    assert.equal(result.error,0);
    if(result.changed!==undefined) assert.ok(result.changed>20,'Sky should move in '+name);
    if(name==='sand') assert.ok(result.bloodMoon>0 && result.waste===0);
    if(name==='ash') assert.ok(result.waste>.99 && result.bloodMoon<.01);
    await writeFile(join(tmpdir(),'dw-'+name+'.jpg'),Buffer.from(await page.evaluate(()=>pic.split(',')[1]),'base64'));
    return result;
  }
  // Capture the HUD and weapon in a reproducible near-spawn view.
  if(process.argv.includes('--crossing')){
    await page.setViewportSize({width:1672,height:941});
    await page.evaluate(()=>{
      const {player,world}=window.__dw;
      player.pos.set(340,world.hgt(340,-59),-59);
      player.yaw=-2.24;
      player.pitch=.158;
    });
    await page.waitForFunction(()=>window.__dw.G.survive>5);
    await page.screenshot({path:join(tmpdir(),'dw-crossing.jpg'),quality:94});
    await page.setViewportSize({width:960,height:540});
  }
  await sample(38,36,preset,preset);
  assert.deepEqual([...art].sort(),['/lib/paint/impasto.webp','/lib/paint/moon.webp','/lib/paint/sky.webp','/lib/paint/wasteland.webp']);
  if(process.argv.includes('--tour')){
    for(let lap=0;lap<3;lap++){
      await sample(672,111,'high','sand');
      await sample(-800,-736,'low','ash');
      await sample(140,94,'ultra','deep');
      await sample(38,36,'medium','night',830);
    }
  }
} finally {
  await browser?.close();
  server.kill();
}
