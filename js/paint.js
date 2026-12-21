import * as T from '../lib/three.module.min.js';
import { mulberry32 } from './util.js';

// Periodic brush atlas. Red carries value, green dry brush streaks, blue leaf litter.
export function strokes(ctx, size) {
  const r = mulberry32(776);
  ctx.fillStyle = '#807000';
  ctx.fillRect(0,0,size,size);
  for(let i=0;i<8800;i++){
    const x=r()*size, y=r()*size, a=.45*Math.sin(y*.05)+r()-.5;
    const litter=i>8100, length=litter?6:3+r()*19;
    ctx.fillStyle='rgb('+Math.floor(35+r()*190)+','+Math.floor(35+r()*190)+','+(litter?235:0)+')';
    for(const dx of [0,x<size/2?size:-size]) for(const dy of [0,y<size/2?size:-size]){
      if(Math.abs(x+dx-size/2)>size/2+24 || Math.abs(y+dy-size/2)>size/2+24) continue;
      ctx.beginPath();
      ctx.ellipse(x+dx,y+dy,length,1+rWidth(i),a,0,Math.PI*2);
      ctx.fill();
    }
  }
}
function rWidth(i){return 1.6+1.35*Math.sin(i*17);}

// Keep procedural maps available during streaming and in the headless simulation.
export function loadPaint(name, ready) {
  if (typeof window === 'undefined') return;
  new T.TextureLoader().load(new URL('../lib/paint/' + name + '.webp', import.meta.url).href, texture => {
    texture.wrapS = T.MirroredRepeatWrapping;
    if (name === 'impasto') {
      texture.wrapT = T.MirroredRepeatWrapping;
      texture.anisotropy = 4;
    }
    ready(texture);
  });
}

// Modulate the existing material values so every biome keeps its own palette.
const surfaces = {
  terrain: `
    vec2 groundP = mat2(-.866,.5,.5,.866) * paintPos.xz;
    float wash = texture2D(brush, groundP*.036).r;
    vec2 flow = vec2(sin(groundP.y*.85 + sin(groundP.x*.4)), cos(groundP.x*.79));
    vec2 uv = groundP*vec2(.085,.124) + .076*flow + .026*wash;
    float first = texture2D(brush,uv).r;
    float second = texture2D(brush,mat2(.76,.65,-.65,.76)*uv*1.34).r;
    float dab = mix(first, second, smoothstep(.32,.61,wash));
    float grit = texture2D(brush,mat2(.86,.5,-.5,.86)*groundP*.41).r;
    float ink = wash*.38 + dab*.40 + grit*.22;
    float mark = smoothstep(.315,.635,ink);
    float crest = smoothstep(.57,.84,dab) * (.22+.78*mark);
    vec3 soil = diffuseColor.rgb * (.52+1.12*mark+.35*crest) + wasteWeight*(vec3(.045,.024,.082)*(.38+mark)+vec3(.28,.11,.018)*crest);
    vec3 sand = mix(vec3(.081,.042,.063),vec3(.49,.168,.085),mark);
    sand = mix(sand, vec3(1.2,.59,.125),crest);
    diffuseColor.rgb = mix(soil, sand*(.53+2.*diffuseColor.r), sandWeight);
  `,
  straw: `
    float fibre = texture2D(brush, vec2(paintPos.y,paintPos.x+paintPos.z)*.45).r;
    diffuseColor.rgb = mix(vec3(.22,.068,.014),vec3(1.1,.48,.071),fibre);
  `,
  stone: `
    vec2 rockUV = vec2(paintPos.x+paintPos.z*.82, paintPos.y+paintPos.z*.64);
    float flakes = texture2D(brush,rockUV*.46).r;
    float light = smoothstep(.09,.87,normalP.y*.5+flakes*.73);
    diffuseColor.rgb *= mix(vec3(.145,.11,.21),vec3(.96,.57,.33),light);
  `,
  tree: `
    vec2 grainUV = vec2(paintPos.y, paintPos.x*.61 + paintPos.z*.79);
    vec3 grain = texture2D(brush, grainUV*vec2(.178,.56)).rgb;
    float leaves = step(diffuseColor.r, diffuseColor.g);
    float stroke = mix(grain.r, texture2D(brush, (paintPos.xz + paintPos.y*.6)*.19).g, leaves);
    diffuseColor.rgb *= .35 + 1.56*stroke;
    float gilding = smoothstep(.49,.79,stroke)*(.42+.58*normalP.y);
    diffuseColor.rgb += vec3(.48,.216,.036)*max(0.,gilding);
  `,
  water: `
    vec2 current = paintPos.xz*vec2(.069,.23);
    float crest = texture2D(brush,current+vec2(clockP*.025,0.)).r;
    float crossWave = texture2D(brush,current*.51-vec2(.0,clockP*.017)).g;
    diffuseColor.rgb *= .56 + .52*crest + .4*crossWave;
    diffuseColor.rgb += vec3(.018,.032,.045)*smoothstep(.68,.83,crest*.54+crossWave*.46);
  `,
  grass: `
    diffuseColor.rgb *= .73 + .56*texture2D(brush,paintPos.xz*.12).r;
  `,
};

export function paint(material, kind, clock) {
  material.customProgramCacheKey = () => kind;
  material.onBeforeCompile = shader => {
    shader.uniforms.brush = pigment;
    shader.uniforms.clockP = clock;
    const terrain = kind === 'terrain', straw = kind === 'straw';
    const shared = 'varying vec3 paintPos, normalP; uniform float clockP;\n'
      + (terrain ? 'varying float sandWeight, wasteWeight;\n' : '')
      + (straw ? 'varying float grassHeight;\n' : '');

    shader.vertexShader = shared + (terrain ? "attribute vec2 biomeBlend;\n" : "") + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      normalP = normal;
      ${straw ? 'grassHeight = position.y;' : ''}
      ${terrain ? 'sandWeight = biomeBlend.x; wasteWeight = biomeBlend.y;' : ''}
      vec4 rootP = vec4(position,1.);
      #ifdef USE_INSTANCING
        rootP = instanceMatrix * rootP;
      #endif
      paintPos = (modelMatrix * rootP).xyz;
      ${kind === 'grass' ? 'transformed.x += position.y*.13*sin(clockP*1.8+dot(paintPos.xz,vec2(.56,.37)));' : ''}
    `);
    shader.fragmentShader = shared + 'uniform sampler2D brush;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', '#include <color_fragment>\n' + surfaces[kind]);
    if (kind === 'terrain') {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        float ridges = smoothstep(.49,.75,ink);
        outgoingLight = mix(outgoingLight, outgoingLight * vec3(1.05,.80,.65)
          + vec3(.15,.041,.008)*ridges + vec3(.21,.094,.015)*crest, sandWeight);
        #include <opaque_fragment>`);
    }
    if (kind === 'straw') {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        outgoingLight += vec3(.83,.26,.027)*fibre*fibre*smoothstep(.0,.7,grassHeight);
        #include <opaque_fragment>`);
    }
    if (kind === 'tree') {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
        vec3 n = inverseTransformDirection(normal, viewMatrix);
        float lightEdge = pow(max(0.,1.-abs(dot(normal,normalize(vViewPosition)))),2.);
        float facing = max(0.,dot(n,normalize(vec3(.62,.34,.7))));
        float fleck = smoothstep(.48,.74,stroke);
        float rim = smoothstep(.15,.88,lightEdge) * (.18+.82*fleck);
        outgoingLight += rim*vec3(.32,.095,.015)*smoothstep(.0,.15,length(outgoingLight));
        outgoingLight += (lightEdge*.17 + facing*.026)*vec3(1.,.24,.049)*(.16+stroke)*(.8+.2*n.y)*smoothstep(.01,.24,length(outgoingLight)+.036);
        #include <opaque_fragment>`);
    }
  };
  return material;
}

// Local coordinates keep the paint attached to skinned and articulated parts.
// Share one atlas with the world without creating canvases in simulation imports.
export const pigment = {value:null};
// Two oblique projections keep the strokes visible on tops and sides, even
// on merged models without UVs. Mipmaps soften the fine ridges at distance.
export const objectBrush = `
  uniform sampler2D pigment;
  vec3 oilFinish(vec3 base, vec3 p) {
    vec2 broad = vec2(p.x+.68*p.z, p.y+.43*p.z);
    vec2 fine = vec2(p.z-.51*p.y, p.x+.73*p.y);
    float bed = texture2D(pigment, broad*vec2(.095,.16)).r;
    float tip = texture2D(pigment, fine*.39).r;
    float stroke = smoothstep(.27,.71,bed*.67+tip*.33);
    float ridge = smoothstep(.59,.81,tip)*stroke;
    vec3 tone = mix(vec3(.46,.48,.61),vec3(1.56,1.43,1.31),stroke);
    return base*tone + (base+.055)*vec3(.85,.52,.23)*ridge;
  }
`;

const painted = Base => class extends Base {
  onBeforeCompile(shader){
    shader.uniforms.pigment=pigment;
    shader.vertexShader='varying vec3 surfaceP;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      surfaceP=position;
      #ifdef USE_INSTANCING
        surfaceP *= vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
      #endif
    `);
    shader.fragmentShader=objectBrush+'varying vec3 surfaceP;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      diffuseColor.rgb = oilFinish(diffuseColor.rgb,surfaceP);
    `);
  }
};
export class WornMaterial extends painted(T.MeshLambertMaterial) {}
export class PaintedStandard extends painted(T.MeshStandardMaterial) {}
export class PaintedBasic extends painted(T.MeshBasicMaterial) {}
