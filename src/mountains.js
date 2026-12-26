import * as THREE from 'three';

// Radius and crest elevation (rise / radius). Keep a saddle below each
// celestial disc and alternate broad shoulders with narrower summits.
const ridges = [
  [320, .081, .029], [450, .105, .042], [620, .132, .054]
];
const tau = 2 * Math.PI;

function crest(angle, layer) {
  const [, base, relief] = ridges[layer];
  const a = angle + layer * 1.71;
  let h = base + relief * (.48*Math.cos(7*a) + .32*Math.sin(13*a+.3)
    + .21*Math.cos(23*a+1.3) + .12*Math.sin(48*a) + .055*Math.sin(91*a+1));
  // Offset the main summits from each other in the starting vista.
  const peak = angle - [.31, -.16, .042][layer];
  h += relief * .73 * Math.max(0, 1 - Math.abs(peak) / (peak < 0 ? .11 : .18));
  const gap = THREE.MathUtils.smoothstep(Math.abs(Math.abs(angle)-.38), .03, .17);
  h -= (1-gap) * Math.max(0, h - .068 - layer*.013) * .89;
  if (h > .159) h = .159 + .036*Math.tanh((h-.159)/.036);
  if (layer === 2) h -= .015 * Math.exp(-180*(angle-.119)**2);
  return h + .0027*Math.sin(107*a+.7) + .0019*Math.sin(173*a) + .0012*Math.cos(287*a+.4) + .0007*Math.sin(463*a);
}

// One indexed mesh, ordered near to far. Vertices at both ends of the
// azimuth seam share their position and lighting, but not their UV.
function ridgeGeometry(steps) {
  const positions = [], profiles = [], crests = [], indices = [];
  ridges.forEach(([radius], layer) => {
    const first = positions.length / 3;
    for (let i=0; i<=steps; i++) {
      const a = (i % steps / steps - .5) * tau;
      const top = crest(a, layer);
      const slope = (crest(a+.022,layer) - crest(a-.022,layer)) / .044;
      for (const y of [-.055, top]) {
        positions.push(radius*Math.sin(a), radius*y, radius*Math.cos(a));
        profiles.push(i/steps, y, slope, layer*.5);
        crests.push(top);
      }
      if (i === steps) continue;
      const k = first + 2*i;
      indices.push(k,k+2,k+1,k+1,k+2,k+3);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions,3));
  geometry.setAttribute('profile', new THREE.Float32BufferAttribute(profiles,4));
  geometry.setAttribute('summit', new THREE.Float32BufferAttribute(crests,1));
  geometry.setIndex(indices);
  return geometry;
}

// Reuse one small mipmapped noise tile for rock strokes and valley vapour.
function grain() {
  let seed = 9884;
  const data = Uint8Array.from({length:128*128}, () => {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    return seed >>> 24;
  });
  const texture = new THREE.DataTexture(data,128,128,THREE.RedFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const vertexShader = /* glsl */`
attribute vec4 profile;
attribute float summit;
varying vec4 vProfile;
varying vec3 vAir;
void main() {
  vProfile = profile;
  // Compress the kilometre-scale view into the camera's 800 m far plane.
  vec3 p = position;
  p.xz -= cameraPosition.xz * .42;
  p.y -= cameraPosition.y;
  float radius = length(position.xz);
  vAir = vec3(length(p.xz) / radius, summit - profile.y, position.x / radius);
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * p, 1.);
}
`;

const fragmentShader = /* glsl */`
varying vec4 vProfile;
varying vec3 vAir;
uniform vec3 uWeights;
uniform float uClock;
uniform sampler2D uGrain;
vec3 palette(vec3 noon, vec3 dusk, vec3 moon) {
  return noon*uWeights.x + dusk*uWeights.y + moon*uWeights.z;
}
void main() {
  float u = vProfile.x;
  float h = vProfile.y;
  float band = vProfile.w;
  vec3 air = palette(vec3(.58,.81,.93),vec3(.98,.51,.345),vec3(.058,.097,.225));
  vec3 deep = palette(vec3(.023,.153,.185),vec3(.073,.065,.142),vec3(.007,.016,.055));
  vec3 high = palette(vec3(.068,.242,.49),vec3(.219,.091,.204),vec3(.023,.042,.12));
  vec3 rock = mix(deep, high, band);
  vec3 light = palette(vec3(.275,.515,.305),vec3(.67,.321,.25),vec3(.04,.083,.147));
  light = mix(light, palette(vec3(.56,.745,.85),vec3(1.,.6,.405),vec3(.11,.186,.344)),band);

  // Two stepped washes of colour pick out sunward folds. Integer repeats
  // keep strokes continuous at the back of the panorama.
  vec2 uv = vec2(u*2.+h*.23, h*.36+band);
  float fold = texture2D(uGrain,uv).r - .5;
  float fleck = texture2D(uGrain,uv*4. + h*.7).r - .5;
  float face = vProfile.z * (.70*vAir.z - .62 + 1.24*uWeights.z) + fold*.49 + fleck*.23;
  float sun = .24*smoothstep(.05,.16,face) + .34*smoothstep(.32,.46,face);
  float rim = 1.-smoothstep(.0,.009,vAir.y - .009*fold);
  rock = mix(rock,light,sun + rim*.43*smoothstep(.05,.36,face));
  float haze = .05 + .20*band + .38*(vAir.x-1.);
  float foot = 1.-smoothstep(.048,.103+.031*band,h+.007*fold);
  float fog = texture2D(uGrain,vec2(u-uClock*.00014,h*2.8+band+.009*fold)).r;
  float mist = smoothstep(.54,.85,fog+fleck*.16) * foot;
  vec3 result = mix(rock,air,clamp(haze+.34*foot+.22*mist,0.,.84));
  gl_FragColor = vec4(result,1.);
  #include <colorspace_fragment>
}
`;

export function mountainRange(weights, clock, coarse) {
  const mesh = new THREE.Mesh(ridgeGeometry(coarse ? 768 : 1536), new THREE.ShaderMaterial({
    vertexShader, fragmentShader, side: THREE.BackSide, toneMapped: false,
    uniforms: { uWeights: {value: weights}, uClock: clock, uGrain: {value: grain()} }
  }));
  mesh.name = 'PaintedMountains';
  mesh.frustumCulled = false;
  // Let the depth buffer reject the parts hidden by the opaque forest.
  mesh.renderOrder = 6;
  return mesh;
}
