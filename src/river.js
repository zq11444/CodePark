import * as THREE from 'three';

// Only bake the strip spanned by the river. The animated surface samples this
// height field to follow the terrain triangles, including irregular banks.
function bankMap(heightAt, size, samples, radius) {
  const zs = samples.map(p => p.z);
  const low = Math.max(-size / 2, Math.min(...zs) - radius);
  const high = Math.min(size / 2, Math.max(...zs) + radius);
  const width = 1024, height = 128;
  const data = new Uint8Array(width * height);
  for (let j = 0; j < height; j++) {
    const z = low + (j + .5) / height * (high - low);
    for (let i = 0; i < width; i++) {
      const x = ((i + .5) / width - .5) * size;
      const y = heightAt(x, z);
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

float riverHash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(.1031,.103,.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

// Staggered, tapered brush strokes. Let small details fade before they alias.
float ripples(vec2 p, float time) {
  float pixel = max(.035, .55 * fwidth(p.y));
  p.x += floor(p.y) * .61;
  vec2 id = floor(p);
  float r = riverHash(id);
  vec2 d = fract(p) - .5;
  d.y += .13 * sin(d.x * 5. + r * 31. + time) + (r - .5) * .32;
  float fade = smoothstep(.25,.85,sin(time * 1.7 + r * 48.));
  float line = abs(d.y) + d.x*d.x * (1.15 - .65*r);
  return fade * (1. - smoothstep(.096-pixel,.096+pixel,line)) * min(1.,.096/pixel);
}

vec3 riverColor(vec3 lit, vec3 world, vec2 uv, vec3 mood, float t, float cloud, inout float opacity) {
  vec2 bankUV = (world.xz - uBankBounds.xy) / uBankBounds.zw;
  float ground = texture2D(uBanks, bankUV).r * 1.5 - 1.;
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
  float band = smoothstep(.12,.22, curl + .25 * sin(p.y * 6. + t));
  float shallow = 1. - smoothstep(.05,.95,depth + curl * .09);
  vec3 shallows = vec3(.095,.73,.53)*mood.x + vec3(.12,.44,.38)*mood.y + vec3(.012,.089,.126)*mood.z;
  vec3 sky = vec3(.21,.67,1.)*mood.x + vec3(.91,.258,.274)*mood.y + vec3(.074,.105,.29)*mood.z;
  vec3 light = vec3(.88,1.,1.)*mood.x + vec3(1.,.79,.48)*mood.y + vec3(.46,.67,1.)*mood.z;
  vec3 deep = lit * vec3(.65,.75,.96);
  deep = mix(deep,vec3(.045,.075,.235) + .23*lit, .88*mood.y);
  vec3 water = mix(deep, shallows * (1.-cloud), .84 * shallow);
  water = mix(water, sky, (.045 + .46 * grazing + .145 * band + .04 * curl) * (1. - cloud));
  // A broken band of reflected foliage along each bank.
  float border = abs(uv.y) + curl * .35 + .26 * sin(uv.x*2. + b*.38);
  float trees = smoothstep(2.24,2.42,border) * (.35 + .45*grazing);
  water *= mix(vec3(1.),vec3(.38,.68,.55),trees);
  float detail = 1. - smoothstep(14.,39.,distance(world,cameraPosition));
  float foamWidth = .045 + .034 * curl + .022 * sin(p.x * 10. + b);
  float edge = 1. - smoothstep(foamWidth,foamWidth+.03,depth);
  float lace = 1. - smoothstep(.009,.036,abs(depth - foamWidth * 2.8 - .045));
  float foam = edge + lace * smoothstep(-.28,.46,b) * .8;
  vec2 flow = p + vec2(.12*b, .06*a);
  float marks = ripples(flow * vec2(.94,2.3), t) + .43 * ripples(flow * vec2(1.82,4.6), t*.8);
  // Same azimuths as the sky discs. Break the reflection into short strokes.
  vec2 dir = normalize(view.xz + .0001);
  float sun = max(0.,dot(dir,normalize(vec2(.42,1.))));
  float moon = max(0.,dot(dir,normalize(vec2(-.38,1.))));
  float path = pow(sun,24.)*(1.-mood.z) + pow(moon,24.)*mood.z;
  float reflection = path * (.18 + .52*band + .33*curl);
  water = mix(water, light, clamp(reflection * (.32 + grazing), 0., .85));
  float shine = marks * (.47 + .82*path) + foam * .74;
  water = mix(water, light, clamp(shine * detail * (1. - .48*mood.z),0.,1.));
  opacity = mix(opacity + .135, .72, shallow) + .22 * min(1., foam + marks) * detail;
  opacity = min(1.,opacity);
  return water;
}
`;

export function paintRiver(material, heightAt, size, samples, radius) {
  const { map, bounds } = bankMap(heightAt, size, samples, radius);
  material.defines.PAINT_RIVER = 1;
  material.defines.USE_UV = 1;
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = shader => {
    compile(shader);
    shader.uniforms.uBanks = { value: map };
    shader.uniforms.uBankBounds = { value: bounds };
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\n' + riverShader);
  };
  material.customProgramCacheKey = () => key + ':river-v2';
  material.addEventListener('dispose', () => map.dispose());
}
