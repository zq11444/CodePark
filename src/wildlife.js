import * as THREE from 'three';

const TAU = 2*Math.PI;

// Build habitats once. All flight paths and wing beats use the sky clock.
// A flower cluster provides one landing site even when it contains many petals.
export function habitats(flowers, {trees, edge, shrubs, bank, ground, allowed, random, coarse}) {
  const butterflies = [], birds = [], leaves = [], lights = [];
  const seed = () => random()*100;
  const cells = new Set();
  function meadow(x,z) {
    const span = coarse ? 10 : 8;
    const key = Math.floor((x+90)/span)*32 + Math.floor((z+90)/span);
    if (cells.has(key) || !allowed(x,z,2)) return;
    cells.add(key);
    const y = ground(x,z);
    butterflies.push(x,y,z,seed());
    for (let i=0; i<(coarse?2:3); i++) {
      const px=x+random()*3-1.5, pz=z+random()*3-1.5;
      lights.push(px,ground(px,pz)+.55+random()*1.35,pz);
    }
  }
  if (flowers?.count) {
    const m = flowers.instanceMatrix.array;
    for (let i=0; i<flowers.count; i+=3) meadow(m[16*i+12],m[16*i+14]);
  } else {
    for (let i=0;i<560;i++) meadow(random()*168-84,random()*168-84);
  }
  function canopy({x,z,scale}, count) {
    for (let j=0;j<count;j++) {
      const a=random()*TAU, r=(.42+random()*.89)*scale;
      const px=x+Math.cos(a)*r, pz=z+Math.sin(a)*r;
      leaves.push(px,ground(px,pz),pz,seed());
    }
  }
  for (const tree of trees) if (tree.pivot) canopy(tree,coarse?5:9);
  for (const tree of edge) canopy(tree,coarse?2:4);
  for (const {x,z} of shrubs) {
    for (let i=0;i<(coarse?2:4);i++) {
      const px=x+random()*2.6-1.3, pz=z+random()*2.6-1.3;
      lights.push(px,ground(px,pz)+.65+random()*1.53,pz);
    }
  }
  for (let i=0;i<bank.length;i+=coarse?6:3) lights.push(bank[i],bank[i+1],bank[i+2]);

  // A loose chevron per flock. Offset wing beats even between neighbours.
  for (let f=0;f<5;f++) {
    for (let i=0;i<5+f%3;i++) {
      const rank = Math.ceil(i/2);
      birds.push(f,rank*(i%2?1:-1)*(2.7+random()),rank*3.4+random(),seed());
    }
  }
  return { butterflies, birds, leaves, lights };
}

// Local X is the wing span, +Z the direction of travel. Mark separates
// the wing pigment from its ink outline, or the two faces of a leaf.
function silhouette(kind) {
  const positions=[], marks=[], indices=[];
  function face(points, mark=0, side=1) {
    const first=marks.length;
    for (const [x,y,z] of points) {
      positions.push(x*side,y,z);
      marks.push(mark);
    }
    for (let j=2;j<points.length;j++) indices.push(first,first+j-1,first+j);
  }
  if (kind==='Butterflies') {
    face([[0,0,.094],[.016,0,.03],[0,0,-.105],[-.016,0,.03]]);
    for (const s of [-1,1]) {
      face([[0,0,.035],[.16,0,.164],[.225,0,.15],[.197,0,.035],[.11,0,-.028],[0,0,-.03]],1,s);
      face([[0,0,0],[.12,0,.008],[.168,0,-.076],[.115,0,-.148],[.045,0,-.126],[0,0,-.046]],1,s);
      face([[.225,0,.15],[.16,0,.164],[.218,0,.185],[.246,0,.16],[.23,0,.073],[.197,0,.035]],0,s);
    }
  } else if (kind==='Birds') {
    face([[0,0,.54],[.104,0,.15],[0,.02,-.45],[-.104,0,.15]]);
    for (const s of [-1,1]) {
      face([[0,0,.23],[.54,.08,.28],[.54,.08,.015],[0,0,-.16]],0,s);
      face([[.54,.08,.28],[1.24,0,-.22],[.54,.08,.015]],0,s);
      face([[0,0,-.16],[.15,0,-.64],[0,0,-.48]],0,s);
    }
  } else {
    for (const s of [-1,1]) {
      face([[0,.026,.16],[.076,0,.042],[.055,0,-.064],[0,.016,-.117]],s>0?1:0,s);
    }
  }
  const geo=new THREE.InstancedBufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setAttribute('mark',new THREE.Float32BufferAttribute(marks,1));
  return geo;
}

const flight = /* glsl */`
uniform float clock;
uniform vec3 mood;
uniform vec3 car;
attribute vec4 site;
attribute float mark;
varying vec3 paint;
#ifdef BUTTERFLIES
  varying vec2 wingUV;
#endif
mat2 rotate2(float a) {
  float c=cos(a), s=sin(a);
  return mat2(c,s,-s,c);
}
void main() {
  float seed=site.w;
  vec3 p=site.xyz, q=position;
  float size=1.;
  #ifdef BUTTERFLIES
    wingUV=vec2(abs(q.x),q.z);
  #endif
  #ifndef BIRDS
    // Skip all motion and colour calculations outside the fade plus travel.
    vec2 delta=p.xz-cameraPosition.xz;
    if (dot(delta,delta)>54.*54.) {
      gl_Position=vec4(2.,2.,2.,1.);
      paint=vec3(0.);
      return;
    }
  #endif
  #ifdef BUTTERFLIES
    float t=clock*(.78+.26*sin(seed))+seed;
    float hover=.5+.5*sin(t*.86);
    vec2 drift=vec2(1.32*sin(t),.94*sin(t*1.61))*(.37+.63*hover);
    p.xz+=drift;
    p.y+=.78+hover*1.04+.18*sin(t*3.4);
    vec2 away=p.xz-car.xz;
    float startle=1.-smoothstep(.6,4.8,length(away));
    p.xz+=away/max(.1,length(away))*startle*1.25;
    p.y+=startle*1.28;
    float flap=.42+.91*sin(clock*(26.+4.*sin(seed*7.))+seed);
    q.y+=abs(q.x)*sin(flap);
    q.x*=cos(flap);
    q.xy=rotate2(.43*sin(t*1.7))*q.xy;
    q.yz=rotate2(-.38-.23*sin(t*2.))*q.yz;
    q.xz=rotate2(-atan(1.32*cos(t),1.51*cos(t*1.61)))*q.xz;
    float variant=fract(seed);
    vec3 wing=variant<.46 ? vec3(1.,.42,.035) : (variant<.74 ? vec3(.19,.74,1.) : vec3(1.,.95,.63));
    paint=mark<.5 ? vec3(.041,.018,.039) : wing*(.72+.28*cos(flap));
    paint*=mix(vec3(1.),vec3(1.,.69,.54),mood.y);
    size=(1.19+.19*sin(seed))*(1.-smoothstep(.12,.94,mood.z));
  #elif defined(BIRDS)
    float f=site.x;
    float direction=mod(f,2.)<.5?1.:-1.;
    float t=clock*(.056+.006*sin(f))*direction;
    float a=f*1.256637+.17+t;
    vec2 radial=vec2(sin(a),cos(a));
    // Follow the derivative of the undulating orbit so each chevron banks
    // into its turn, rather than always showing an edge-on silhouette.
    float bend=3.*a+f-.72;
    float radius=116.+25.*sin(bend);
    vec2 tangent=direction*normalize(vec2(radial.y,-radial.x)*radius+radial*75.*cos(bend));
    vec2 across=vec2(-tangent.y,tangent.x);
    p.xz=radial*radius+across*site.y-tangent*site.z;
    p.y=7.+.133*radius+1.7*sin(a*3.+f)+site.y*.31+.78*sin(seed+clock*.9);
    float glide=smoothstep(-.55,.18,sin(clock*1.17+f+seed*.012));
    float beat=sin(clock*(8.1+.45*sin(seed))+seed)*glide;
    float outer=max(0.,abs(q.x)-.54);
    q.y+=abs(q.x)*(.22+.49*beat)+outer*(.27*sin(clock*8.+seed-.7)*glide-.26);
    q.x*=1.-.16*abs(beat);
    q.xy=rotate2(.19*sin(bend))*q.xy;
    q.xz=tangent*q.z+across*q.x;
    float d=distance(cameraPosition,p);
    size=1.32*(1.-smoothstep(.05,.86,mood.z))*smoothstep(27.,65.,d);
    paint=mix(vec3(.012,.028,.055),vec3(.084,.032,.068),mood.y);
    paint=mix(paint,vec3(.44,.51,.63),.26*smoothstep(90.,215.,d));
  #else
    float age=fract(clock*(.118+.062*fract(seed))+seed);
    float t=age*6.283185+seed;
    p.y+=(1.-age)*(3.6+1.4*fract(seed*7.))+.17*sin(t*2.)+.24;
    p.xz+=vec2(1.76,1.07)*age+vec2(.65*sin(1.7*t),.47*cos(t*1.4));
    q.xy=rotate2(.96*sin(t*3.))*q.xy;
    q.yz=rotate2(.55+t*1.81)*q.yz;
    q.xz=rotate2(t*2.1)*q.xz;
    size=smoothstep(.04,.15,age)*(1.-smoothstep(.81,.98,age))*(.95+.42*fract(seed*4.));
    vec3 leaf=mix(vec3(.20,.49,.046),vec3(.96,.49,.052),smoothstep(.55,.91,fract(seed*2.)));
    paint=leaf*(.68+.32*mark)*(.88+.12*sin(t*3.));
    paint*=mood.x+vec3(.92,.67,.41)*mood.y+vec3(.083,.16,.32)*mood.z;
  #endif
  #ifndef BIRDS
    float d=distance(p,cameraPosition);
    size*=smoothstep(2.,6.,d)*(1.-smoothstep(27.,49.,d));
  #endif
  gl_Position=projectionMatrix*viewMatrix*vec4(p+q*size,1.);
}
`;

function flyers(scene, name, sites, uniforms) {
  const geo=silhouette(name);
  geo.setAttribute('site',new THREE.InstancedBufferAttribute(new Float32Array(sites),4));
  geo.instanceCount=sites.length/4;
  const material=new THREE.ShaderMaterial({
    uniforms, defines:{[name.toUpperCase()]:1}, side:THREE.DoubleSide,
    vertexShader:flight,
    fragmentShader:`
      varying vec3 paint;
      #ifdef BUTTERFLIES
        varying vec2 wingUV;
      #endif
      void main() {
        vec3 col=paint;
        #ifdef BUTTERFLIES
          // Paint in wing space so the same markings show on both sides.
          float span=length(wingUV*vec2(1.,1.14));
          float tip=smoothstep(.194,.227,span);
          float vein=abs(wingUV.y-.33*wingUV.x);
          col*=.58+.42*smoothstep(.002,.014,vein);
          col=mix(col,vec3(.038,.019,.051),max(tip,1.-smoothstep(.007,.021,wingUV.x)));
          float spot=min(length(wingUV-vec2(.182,.121)),length(wingUV-vec2(.196,.082)));
          col=mix(col,vec3(1.,.91,.61),1.-smoothstep(.009,.015,spot));
        #endif
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`
  });
  const mesh=new THREE.Mesh(geo,material);
  mesh.name='Wildlife_'+name;
  mesh.frustumCulled=false;
  scene.add(mesh);
  return mesh;
}


function fireflies(scene, sites, uniforms) {
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(sites,3));
  const mat=new THREE.ShaderMaterial({
    uniforms, transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    vertexShader:`
      uniform float clock, viewportHeight;
      uniform vec3 mood, car;
      varying float power;
      void main() {
        float seed=position.x*12.7+position.z*7.1;
        float t=clock*(.74+.19*sin(seed))+seed;
        vec3 p=position+vec3(.43*cos(t),.24*sin(t*1.3),.38*sin(t));
        float clearance=distance(p.xz,car.xz);
        p.y+=.46*(1.-smoothstep(.5,4.,clearance));
        vec4 mv=viewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*mv;
        float d=length(mv.xyz);
        gl_PointSize=clamp(viewportHeight*.57/max(d,1.),3.,64.);
        float pulse=.5+.5*sin(t*2.6);
        power=(mood.z+.22*mood.y)*smoothstep(2.,6.,d)*(1.-smoothstep(21.,42.,d))
             * (.083+.917*pulse*pulse)*smoothstep(.9,2.7,clearance);
      }`,
    fragmentShader:`
      varying float power;
      void main() {
        float r=length(gl_PointCoord-.5)*2.;
        float core=1.-smoothstep(.038,.18,r);
        float glow=.46*max(0.,1.-r)*exp(-3.*r);
        gl_FragColor=vec4(mix(vec3(.57,1.,.065),vec3(1.6,1.48,.38),core),(core+glow)*power);
        #include <colorspace_fragment>
      }`
  });
  const points=new THREE.Points(geo,mat);
  points.name='Wildlife_Fireflies';
  points.renderOrder=4;
  scene.add(points);
  return points;
}

export function buildWildlife(scene, options) {
  const { clock, mood }=options;
  const sites=habitats(scene.getObjectByName('Meadow_Flowers'),options);
  const uniforms={ clock, mood:{value:mood}, car:{value:new THREE.Vector3()}, viewportHeight:{value:1} };
  const butterflies=flyers(scene,'Butterflies',sites.butterflies,uniforms);
  const birds=flyers(scene,'Birds',sites.birds,uniforms);
  flyers(scene,'Leaves',sites.leaves,uniforms);
  const lights=fireflies(scene,sites.lights,uniforms);
  return (position,height)=>{
    uniforms.car.value.copy(position);
    uniforms.viewportHeight.value=height;
    butterflies.visible=mood.z<.94;
    birds.visible=mood.z<.86;
    lights.visible=mood.z+.22*mood.y>.001;
  };
}
