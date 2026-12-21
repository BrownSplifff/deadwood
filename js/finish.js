import * as T from '../lib/three.module.min.js';

// A single HDR resolve before the gravity lens and first-person weapon passes.
export function createFinish(renderer){
  const size=new T.Vector2();
  let target;
  const u={
    frame:{value:null}, depthMap:{value:null}, pixel:{value:new T.Vector2()},
    clip:{value:new T.Vector2()},
    ao:{value:0}, bloom:{value:0}, vignette:{value:0}, heat:{value:0}, time:{value:0}
  };
  const quad=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    depthTest:false,depthWrite:false,uniforms:u,
    vertexShader:`varying vec2 st;
      void main(){st=uv; gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`
      varying vec2 st;
      uniform sampler2D frame,depthMap;
      uniform vec2 pixel,clip;

      uniform float ao,bloom,vignette,heat,time;
      float depthAt(vec2 p){
        return clip.x*clip.y/mix(clip.y,clip.x,texture2D(depthMap,p).r);
      }
      void main(){
        float z=depthAt(st);
        vec2 p=st;
        p.x+=pixel.x*heat*smoothstep(28.,120.,z)*sin(st.y*134.+time*2.4);
        vec3 rgb=texture2D(frame,p).rgb;
        vec3 glow=vec3(0.);
        float shadow=0.;
        for(int i=0;i<8;i++){
          float a=float(i)*2.4;
          vec2 dir=vec2(cos(a),sin(a))*pixel;
          vec3 tap=texture2D(frame,p+dir*(2.+float(i))).rgb;
          glow+=max(tap-vec3(1.),vec3(0.));
          float gap=z-depthAt(p+dir*clamp(32./z,2.,10.));
          shadow+=smoothstep(.04,.22,gap)*(1.-smoothstep(.3,1.5,gap));
        }
        rgb=rgb*(1.-ao*shadow*.125)+min(glow*.125,vec3(2.))*bloom;
        gl_FragColor=vec4(rgb*(1.-vignette*dot(st-.5,st-.5)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  quad.frustumCulled=false;
  const supported=renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float');
  return (scene,camera,q,G)=>{
    if(!supported || !q.finish){
      target?.dispose();
      target=null;
      u.frame.value=u.depthMap.value=null;
      renderer.clear();
      renderer.render(scene,camera);
      return;
    }
    renderer.getDrawingBufferSize(size);
    if(!target){
      target=new T.WebGLRenderTarget(size.x,size.y,{type:T.HalfFloatType,samples:4,
        depthTexture:new T.DepthTexture(size.x,size.y)});
      u.frame.value=target.texture;
      u.depthMap.value=target.depthTexture;
    }
    target.setSize(size.x,size.y);
    u.pixel.value.set(1/size.x,1/size.y);
    u.clip.value.set(camera.near,camera.far);
    for(const key of ['ao','bloom','vignette'])u[key].value=q.finish[key];
    const sand=G.desertW||0, ring=G.ringW||0;
    u.heat.value=sand*(1-(G.indoor||0))*.82;
    u.time.value=G.T;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene,camera);
    renderer.setRenderTarget(null);
    renderer.clear();
    renderer.render(quad,camera);
  };
}
