import * as THREE from 'three';
import { INNER_BRIDGES, bridgeX } from './inner-bridges.js';

// Static quadratic centreline approx x(t) = c0 + c1*t + c2*t^2 (t = worldZ - b.z)
// from three samples at 0 and ±7 via central difference. Computed once; never updated.
const INNER_BRIDGE_FIT = INNER_BRIDGES.slice(0, 2).map(b => {
  const h = 7, x0 = bridgeX(b, 0), xm = bridgeX(b, -h), xp = bridgeX(b, h);
  const c0 = x0, c1 = (xp - xm) / (2 * h), c2 = (xp - 2 * x0 + xm) / (2 * h * h);
  return new THREE.Vector4(b.z, c0, c1, c2);
});

// Only bake the strip spanned by the river. The animated surface samples this
// height field to follow the terrain triangles, including irregular banks.
function bankMap(heightAt, size, samples, radius, level=0, center=0) {
  const zs = samples.map(p => p.z);
  const low = Math.max(center-size / 2, Math.min(...zs) - radius);
  const high = Math.min(center+size / 2, Math.max(...zs) + radius);
  const width = level ? 384 : 1536, height = level ? 256 : 128;
  const data = new Uint8Array(width * height);
  for (let j = 0; j < height; j++) {
    const z = low + (j + .5) / height * (high - low);
    for (let i = 0; i < width; i++) {
      const x = ((i + .5) / width - .5) * size;
      const y = heightAt(x, z)-level;
      data[j * width + i] = Math.round(255 * THREE.MathUtils.clamp((y + 1) / 1.5, 0, 1));
    }
  }
  const map = new THREE.DataTexture(data, width, height, THREE.RedFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return { map, bounds: new THREE.Vector4(-size / 2, low, size, high - low) };
}

const riverShader = /* glsl */`
uniform sampler2D uBanks;
uniform vec4 uBankBounds;
uniform float uWaterLevel;
#ifndef MOUNTAIN_LAKE
  uniform vec4 uWheelRipples[12];
  uniform vec4 uInnerBridgeFit[2];

  // Soft cool ambient shadow cast by the two inner timber bridges onto water.
  float innerBridgeWaterShade(vec2 xz, float curl) {
    float shade = 0.0;
    for (int i = 0; i < 2; i++) {
      vec4 f = uInnerBridgeFit[i];
      float t = xz.y - f.x;
      if (abs(t) > 11.2) continue;
      float cx = f.y + f.z * t + f.w * t * t;
      // Lateral half-width cannot exceed 4.95 + max|wave|(0.48); outside this
      // narrow strip lat == 0, so skip the wave sin() evaluation entirely.
      float dx = abs(xz.x - cx);
      if (dx > 5.5) continue;
      float wave = 0.30 * sin(xz.y * 2.6 + xz.x * 1.7 + curl * 2.0)
                 + 0.18 * sin(xz.y * 5.7 - xz.x * 3.1);
      float lat = 1.0 - smoothstep(3.05, 4.95, dx + wave);
      float lon = 1.0 - smoothstep(8.7, 10.9, abs(t) + 0.4 * wave);
      shade = max(shade, lat * lon);
    }
    return shade;
  }
#endif

float riverHash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(.1031,.103,.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// Staggered, tapered brush strokes. Let small details fade before they alias.
float ripples(vec2 p, float time) {
  float pixel = max(.035, .55 * max(fwidth(p.x), fwidth(p.y)));
  p.x += floor(p.y) * .61;
  vec2 id = floor(p);
  float r = riverHash(id);
  vec2 d = fract(p) - .5;
  d.y += .16 * sin(d.x * 5. + r * 31. + time * .72) + (r - .5) * .32;
  float fade = smoothstep(.18,.78,sin(time * 1.35 + r * 48.));
  float taper = 1. - smoothstep(.22,.42,abs(d.x));
  float line = abs(d.y) + d.x*d.x * (.95 - .5*r);
  return fade * taper * (1. - smoothstep(.088-pixel,.088+pixel,line)) * min(1.,.088/pixel);
}

vec3 riverColor(vec3 lit, vec3 world, vec2 uv, vec3 mood, float t, float cloud, inout float opacity) {
  vec2 bankUV = (world.xz - uBankBounds.xy) / uBankBounds.zw;
  float ground = texture2D(uBanks, bankUV).r * 1.5 - 1. + uWaterLevel;
  float depth = max(0., world.y - ground);
  // Fade the last tapered metres into the distant forest.
  depth = mix(depth, clamp((4.75 - abs(uv.y)) * .75, 0., 1.),
              smoothstep(.493, .5, abs(bankUV.x - .5)));
  vec3 view = normalize(world - cameraPosition);
  float grazing = pow(1. - clamp(abs(view.y),0.,1.), 3.);
  vec2 p = uv - vec2(t * .57, 0.);
  float a = sin(p.x * 1.83 + p.y * 3.3 + t * .31);
  float b = sin(p.x * 3.1 - p.y * 4.6 + a * 1.7);
  float curl = a * .6 + b * .4;
  float band = smoothstep(.10,.26, curl + .22 * sin(p.y * 6. + t));
  float shallow = 1. - smoothstep(.04,.88,depth + curl * .075);
  vec3 shallows = vec3(.095,.73,.53)*mood.x + vec3(.12,.44,.38)*mood.y + vec3(.012,.089,.126)*mood.z;
  vec3 sky = vec3(.21,.67,1.)*mood.x + vec3(.672,.319,.270)*mood.y + vec3(.074,.105,.29)*mood.z;
  vec3 light = vec3(.88,1.,1.)*mood.x + vec3(1.,.79,.48)*mood.y + vec3(.46,.67,1.)*mood.z;
  vec3 deep = lit * vec3(.65,.75,.96);
  deep = mix(deep,vec3(.072,.058,.176) + .24*lit, .88*mood.y);
  vec3 water = mix(deep, shallows * (1.-cloud), .84 * shallow);
  water = mix(water, sky, (.045 + .46 * grazing + .145 * band + .04 * curl) * (1. - cloud));
  // A broken band of reflected foliage along each bank.
  float border = abs(uv.y) + curl * .35 + .26 * sin(uv.x*2. + b*.38);
  float trees = smoothstep(2.24,2.42,border) * (.35 + .45*grazing);
  water *= mix(vec3(1.),vec3(.38,.68,.55),trees);
  #ifdef MOUNTAIN_LAKE
    // Filter distant wavelets before they collapse into parallel scan lines.
    float nearWave=1.-smoothstep(.24,1.15,fwidth(uv.y)+fwidth(uv.x));
    float sweep=sin(p.x*.23+p.y*.39+sin(p.y*.37+t*.41)*1.3);
    curl=mix(sweep*.52,curl,nearWave);
    band=smoothstep(.08,.31,curl);
    float azimuth=atan(view.x,view.z+.00001);
    float slope=.105+.017*sin(azimuth*12.)+.009*sin(azimuth*39.+.5)+curl*.012;
    slope+=.006*sin(uv.y*2.1+sweep+t*.47)*(1.-smoothstep(.35,1.2,fwidth(uv.y)));
    float mountain=1.-smoothstep(slope,slope+.009,abs(view.y));
    vec3 shade=vec3(.044,.246,.24)*mood.x+vec3(.176,.094,.153)*mood.y+vec3(.012,.032,.065)*mood.z;
    vec3 mirror=mix(sky,shade,mountain);
    vec3 pool=vec3(.024,.328,.385)*mood.x+vec3(.203,.126,.245)*mood.y+vec3(.012,.045,.098)*mood.z;
    water=mix(pool,mirror,.19+.5*grazing);
    water=mix(water,shallows,.64*shallow);
    water=mix(water,light,.054*band+.127*ripples(p*vec2(.29,.73),t*.64));
    water*=1.-.47*cloud;
    // Fade the short waves and soften the far shore into the reflected sky.
    water=mix(water,sky,.14*smoothstep(54.,104.,distance(world,cameraPosition)));
  #endif
  float detail = 1. - smoothstep(14.,39.,distance(world,cameraPosition));
  float foamWidth = .045 + .034 * curl + .022 * sin(p.x * 10. + b);
  float edge = 1. - smoothstep(foamWidth,foamWidth+.03,depth);
  float lace = 1. - smoothstep(.009,.036,abs(depth - foamWidth * 2.8 - .045));
  float foam = edge * (.58 + .42 * band) + lace * smoothstep(-.28,.46,b) * .8;
  vec2 flow = p + vec2(.12*b, .06*a);
  float marks = ripples(flow * vec2(.94,2.3), t) * (.68 + .32*shallow)
              + .38 * ripples(flow * vec2(1.82,4.6), t*.8) * (.3 + .7*shallow);
  // Same azimuths as the sky discs. Break the reflection into short strokes.
  vec2 dir = normalize(view.xz + .0001);
  float sun = max(0.,dot(dir,normalize(vec2(.42,1.))));
  float moon = max(0.,dot(dir,normalize(vec2(-.38,1.))));
  float path = pow(sun,24.)*(1.-mood.z) + pow(moon,24.)*mood.z;
  float reflection = path * (.18 + .52*band + .33*curl);
  water = mix(water, light, clamp(reflection * (.32 + grazing), 0., .85));
  float shine = marks * (.47 + .82*path) + foam * .74;
  #ifndef MOUNTAIN_LAKE
    float bridgeShade = innerBridgeWaterShade(world.xz, curl);
    if (bridgeShade > 0.002) {
      // ~45-50% linear brightness drop at span heart, cool sky-bounce tint;
      // edges stay transparent and a little water glint survives underneath.
      water *= mix(vec3(1.0), vec3(0.50, 0.57, 0.67), bridgeShade);
      shine *= 1.0 - 0.62 * bridgeShade;
    }
  #endif
  #ifndef MOUNTAIN_LAKE
    // Expanding rings travel with the surface, so there are no floating decals.
    if(detail > .01 && depth > .01) {
      for(int i=0;i<12;i++) {
        vec4 ring=uWheelRipples[i];
        if(ring.z>=1.) continue;
        vec2 delta=world.xz-ring.xy-vec2(.42*ring.z,0.);
        float radius=length(delta);
        float crest=abs(radius-(.17+ring.z*1.92+.066*curl));
        float gap=sin(dot(delta,vec2(7.,4.))+b*1.2)+curl;
        float flecks=smoothstep(-.8,.55,gap);
        shine+=(1.-smoothstep(.018,.095,crest))*ring.w*(1.-ring.z)*(.18+.84*flecks);
      }
    }
  #endif
  water = mix(water, light, clamp(shine * detail * (1. - .48*mood.z),0.,1.));
  opacity = mix(opacity + .135, .72, shallow) + .22 * min(1., foam + marks) * detail;
  opacity = min(1.,opacity);
  return water;
}
`;

export function paintRiver(material, heightAt, size, samples, radius, level=0, center=0) {
  const { map, bounds } = bankMap(heightAt, size, samples, radius, level, center);
  material.defines.PAINT_RIVER = 1;
  if(!level) material.userData.ripples=Array.from({length:12},()=>new THREE.Vector4(0,0,1,0));
  if(level) material.defines.MOUNTAIN_LAKE = 1;
  material.defines.USE_UV = 1;
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = shader => {
    compile(shader);
    shader.uniforms.uWaterLevel = { value: level };
    if(!level) {
      shader.uniforms.uWheelRipples = { value: material.userData.ripples };
      shader.uniforms.uInnerBridgeFit = { value: INNER_BRIDGE_FIT };
    }
    shader.uniforms.uBanks = { value: map };
    shader.uniforms.uBankBounds = { value: bounds };
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + riverShader);
  };
  material.customProgramCacheKey = () => key + ':river-v3';
  material.addEventListener('dispose', () => map.dispose());
}
