import * as THREE from 'three';

// Paint a seamless belt of cumulus once. Alpha controls coverage, luminance
// selects the underside, body and sunlit rim from the active sky palette.
function cloudBelt() {
  let seed = 3417;
  const rand = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  const canvas = document.createElement('canvas');
  const scale = matchMedia('(pointer: coarse)').matches ? .5 : 1;
  const width = canvas.width = 4096 * scale;
  const height = canvas.height = 384 * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);
  function oval(x,y,w,h,value) {
    ctx.fillStyle = 'rgb(' + [value,value,value].join(',') + ')';
    ctx.beginPath();
    ctx.ellipse(x,y,w,h,0,0,Math.PI*2);
    ctx.fill();
  }
  function bank(x,base,w,h) {
    const puffs = [];
    const peak = rand()*.65 - .33;
    for (let i=0; i<24; i++) {
      const t = rand()*2-1;
      const r = (.13 + .24*rand()) * (1-.54*Math.abs(t));
      const rise = Math.max(0, 1 - Math.abs(t-peak)*1.13);
      puffs.push([x+t*w,base-h*rise*(.34+rand()*.34),w*r,h*r*1.22]);
    }
    puffs.push([x+peak*w,base-h*.64,w*.24,h*.36]);
    oval(x,base,w*1.18,h*.08,104);
    for (const [cx,cy,rx,ry] of puffs) {
      oval(cx,(cy+base)/2,rx,Math.abs(cy-base)/2+ry*.4,170);
      oval(cx,cy,rx,ry,255);
      for (let j=0;j<6;j++) {
        const a = Math.PI*(1+rand());
        oval(cx+rx*.89*Math.cos(a),cy+ry*.89*Math.sin(a),rx*.22,ry*.21,255);
      }
    }
    ctx.save();
    ctx.globalCompositeOperation = 'source-atop';
    for (const [cx,cy,rx,ry] of puffs) {
      oval(cx+rx*.16,cy+ry*.42,rx*.93,ry*.88,211);
    }
    for (let i=0;i<36;i++) {
      const t=rand()*2-1;
      const r=.12+rand()*.21;
      oval(x+w*t,base-h*rand()*.13,w*r,h*r*.7*(1-Math.abs(t)*.65),118+rand()*38);
    }
    for (let i=0;i<24;i++) {
      oval(x+w*(rand()*2-1),base+h*(rand()*.10-.05),w*(.04+rand()*.31),.7+rand()*2.2,94+rand()*40);
    }
    ctx.restore();
    for (let i=0;i<9;i++) {
      oval(x+(rand()*2-1)*w*1.28, base+rand()*h*.15, w*(.04+rand()*.21), .7+rand()*1.7, 206);
    }
  }
  // Repeat just the banks crossing the azimuth seam.
  function wrapped(x,y,w,h) {
    const saved = seed;
    bank(x,y,w,h);
    if (x-w*1.6<0 || x+w*1.6>4096) {
      seed = saved;
      bank(x+(x<2048 ? 4096 : -4096),y,w,h);
    }
  }
  for (let i=0;i<27;i++) wrapped(i*4096/27,360-rand()*17,65+rand()*86,18+rand()*35);
  for (let i=0;i<11;i++) wrapped(i*4096/11+60,344-rand()*25,97+rand()*99,54+rand()*112);
  for (let i=0;i<19;i++) wrapped(i*4096/19+rand()*91,210-rand()*137,60+rand()*120,6+rand()*18);
  // Break up the round silhouettes with three scales of
  // seamless distortion. Bake once so the skyline stays stable in motion.
  const pixels = ctx.getImageData(0,0,canvas.width,canvas.height);
  const src = new Uint32Array(pixels.data.buffer);
  const dst = new Uint32Array(src.length);
  const noise = Float32Array.from({length: 256*64}, () => rand()-.5);
  function sample(x,y) {
    const i=x|0, j=y|0, u=x-i, v=y-j;
    const a=(j&63)*256, b=((j+1)&63)*256;
    const l=i&255, r=(i+1)&255;
    return (noise[a+l]*(1-u)+noise[a+r]*u)*(1-v) + (noise[b+l]*(1-u)+noise[b+r]*u)*v;
  }
  for (let y=0;y<height;y++) {
    for (let x=0;x<width;x++) {
      const u=x/scale, v=y/scale;
      const a = sample(u/16,v/10), b = sample(u/4,v/3);
      const dx = Math.round(scale*(6*a+2*b));
      const dy = Math.round(scale*(8*sample(u/32,v/16)+4*a+1.7*b));
      dst[y*width+x] = src[Math.max(0,Math.min(height-1,y+dy))*width+((x+dx+width)%width)];
    }
  }
  src.set(dst);
  ctx.putImageData(pixels,0,0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

const vertexShader = /* glsl */`
varying vec3 vRay;
void main() {
  vRay = position;
  // Ignore camera translation. The sphere stays centred even at the map edge.
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
}
`;

const fragmentShader = /* glsl */`
varying vec3 vRay;
uniform sampler2D uBelt;
uniform sampler2D uGradient;
uniform vec3 uWeights;
uniform float uClock;
vec3 palette(vec3 day, vec3 dusk, vec3 night) {
  return day*uWeights.x + dusk*uWeights.y + night*uWeights.z;
}
float hash(vec2 p) {
  vec3 v = fract(p.xyx * vec3(.1031,.1030,.0973));
  v += dot(v, v.yzx+33.33);
  return fract((v.x+v.y)*v.z);
}
void main() {
  vec3 ray = normalize(vRay);
  float altitude = max(ray.y, 0.0);
  float u = .5 + atan(ray.x,ray.z) * .15915494;
  float v = .38 + .62 * (1.0 - exp(-altitude * 5.4));
  vec3 sky = palette(texture2D(uGradient,vec2(.16667,v)).rgb,
                    texture2D(uGradient,vec2(.5,v)).rgb,
                    texture2D(uGradient,vec2(.83333,v)).rgb);
  if (ray.y > 0.0) {
    // Luminous discs have separate bearings so night can fade in over dusk.
    float sun = length(ray-normalize(vec3(.42,.147,1.0)));
    float moon = length(ray-normalize(vec3(-.38,.151,1.0)));
    sky += vec3(1.,.51,.16)*uWeights.y*(.38*exp(-sun*6.)+.62*exp(-sun*34.));
    sky = mix(sky,vec3(1.65,1.21,.65),uWeights.y*(1.-smoothstep(.024,.026,sun)));
    if (uWeights.z > .001) {
      vec2 st = vec2(u*350.,altitude*56.);
      vec2 cell = floor(st);
      float n = hash(cell);
      vec2 point = fract(st) - vec2(hash(cell+13.),hash(cell-7.))*.76-.12;
      float star = (1.-smoothstep(.012,.106,length(point)))*step(.76,n);
      sky += vec3(.72,.86,1.) * uWeights.z * star * smoothstep(.03,.18,altitude)
             * (.78 + .22*sin(n*712.+uClock*1.4));
      sky += vec3(.22,.36,.58)*uWeights.z*.54*exp(-moon*17.);
      sky = mix(sky,vec3(1.08,1.23,1.36),uWeights.z*(1.-smoothstep(.019,.021,moon)));
    }
    float drift = uClock*.00068;
    // atan wraps at due south. Keep the mip derivatives local at the seam.
    vec2 beltUV = vec2(u+.026-drift,altitude*1.88);
    vec2 dx = dFdx(beltUV), dy = dFdy(beltUV);
    dx.x -= round(dx.x);
    dy.x -= round(dy.x);
    vec4 cloud = textureGrad(uBelt,beltUV,dx,dy);
    float level = cloud.r / max(cloud.a,.01);
    vec3 shadow = palette(vec3(.301,.440,.546),vec3(.202,.147,.216),vec3(.021,.04,.102));
    vec3 body = palette(vec3(.679,.723,.784),vec3(.783,.474,.356),vec3(.061,.109,.235));
    vec3 rim = palette(vec3(1.34,1.28,1.12),vec3(1.30,.78,.62),vec3(.17,.257,.416));
    vec3 paint = mix(shadow,body,smoothstep(.52,.88,level));
    paint = mix(paint,rim,smoothstep(.86,.99,level));
    float coverage = cloud.a * smoothstep(.008,.07,altitude) * (1.-smoothstep(.46,.58,altitude));
    float silver = exp(-sun*8.) * uWeights.y;
    paint += vec3(.95,.44,.12) * silver;
    sky = mix(sky,paint,coverage*(.95-.18*uWeights.z-.40*silver));
  }
  gl_FragColor = vec4(sky,1.);
  #include <colorspace_fragment>
}
`;

export function skyMaterial(gradient, weights, clock) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uGradient: { value: gradient }, uBelt: { value: cloudBelt() },
      uWeights: { value: weights }, uClock: clock
    },
    vertexShader, fragmentShader, side: THREE.BackSide, depthWrite: false, toneMapped: false
  });
}
