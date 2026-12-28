import { brushMap, cards } from './orchard.js';
import { addForestPlants, shrubGeometry } from './woodland.js';
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/examples/jsm/loaders/GLTFLoader.js';
import { skyWeights, skyClock, stylizeMaterial } from './stylize.js';
import { paintRiver } from './river.js';
import { SIGNS, LAKE, lakeRadius, cropAt, VILLAGE } from './regions.js';
import { trailDistance } from './forest-floor.js';
import { addVillageProps } from './village-props.js';
import { createVillagePlan } from './village-layout.js';

const tau=Math.PI*2;
export async function loadHamlet() {
  try {
    const {scene}=await new GLTFLoader().loadAsync(new URL('../assets/environment/hamlet.glb',import.meta.url).href);
    const kit={};
    for(const name of ['Lodge','Inn','Bakery','Belfry']) for(const suffix of ['','Light','Far']) {
      if(suffix==='Far' && name==='Belfry') continue;
      const geo=scene.getObjectByName(name+suffix).geometry;
      geo.computeVertexNormals();
      kit[name+suffix]=geo;
    }
    return kit;
  } catch(error) {
    console.warn('[CodePark] Village model unavailable',error);
    return null;
  }
}

// Static batches share geometry and have one bounding volume per landmark.
function instances(parent,name,geometry,material,items,shadow=true) {
  const mesh=new THREE.InstancedMesh(geometry,material,items.length);
  const dummy=new THREE.Object3D(), color=new THREE.Color();
  items.forEach(([x,y,z,yaw,w,h,d,tint],i)=>{
    dummy.position.set(x,y,z);
    dummy.rotation.y=yaw;
    dummy.scale.set(w,h,d);
    dummy.updateMatrix();
    mesh.setMatrixAt(i,dummy.matrix);
    if(tint!=null) mesh.setColorAt(i,color.set(tint));
  });
  mesh.name=name;
  mesh.castShadow=shadow;
  mesh.receiveShadow=true;
  parent.add(mesh);
  return mesh;
}

// Layered cutouts use the same brush and light response as the tree crowns.
// Keep the planting deterministic without changing the existing lot sequence.
function garden(parent,coarse,driver) {
  const shrubs=[],flowers=[];
  const material=new THREE.MeshStandardMaterial({vertexColors:true,map:brushMap(false),alphaTest:.47});
  material.defines.LEAF_BRUSH=1;
  if(driver) {
    // Village-only camera cutaway; the lake-bank garden passes no driver.
    stylizeMaterial(material);
    material.customProgramCacheKey=()=>'village-garden-fade-v1';
    material.defines.GARAGE_SIGHTLINE=1;
    material.userData.driverFocus=driver;
  }
  return {
    grow(x,y,z,r,seed,bloom=false,h=1) {
      const angle=seed*2.39996;
      shrubs.push([x,y-r*.11*h,z,angle,r,r*h,r,seed%3?0xc4dbbd:0xffecb7]);
      if(!bloom) return;
      for(let j=0;j<5;j++) {
        const u=angle+j*2.4,s=r*(.21+.07*Math.cos(3*u));
        flowers.push([x+r*.52*Math.sin(u),y+r*(.71+.15*Math.sin(u*4))*h,z+r*.53*Math.cos(u),
          u,s,s,s,[0xffad96,0xffe9c5,0xbac2ff,0xff9aa2][Math.abs(seed)%4]]);
      }
    },
    finish() {
      if(shrubs.length) instances(parent,'Hedges',shrubGeometry(coarse),material,shrubs,false);
      if(!flowers.length) return;
      const heads=cards();
      for(let i=0;i<4;i++) {
        const a=i*2.4;
        heads.add([.37*Math.cos(a),i*.11,.37*Math.sin(a)],[Math.cos(a),.9,Math.sin(a)],
          [.85,.8,.78],1.21,.97,a);
      }
      instances(parent,'Garden_blossom',heads.finish(),material,flowers,false);
    }
  };
}

// Keep the park's toon lighting, shadow maps, headlights and camera cutaway.
// The glass mesh carries a painted brightness gradient per room in COLOR_0.
function finishHamletMaterial(material, panes) {
  stylizeMaterial(material);
  const compile=material.onBeforeCompile;
  material.customProgramCacheKey=()=>panes?'hamlet-glass-v2':'hamlet-wash-v2';
  material.onBeforeCompile=shader=>{
    compile(shader);
    // Keep the sign, wood and plaster intact. Repaint only the blue-green
    // enamel (shutters, canvas, porch door and slate) by street address.
    if(!panes) shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>',`
      #include <color_vertex>
      float lot=floor((instanceMatrix[3].x-(${VILLAGE.x.toFixed(1)}))/13.+.5);
      float scheme=mod(lot+step(${VILLAGE.z.toFixed(1)},instanceMatrix[3].z)*2.+1.,3.);
      if(abs(lot)>.5 && color.g>color.r*1.45 && color.b>color.r*1.25){
        if(scheme<.5) vColor.rgb=vColor.grb*vec3(1.48,1.15,.42);
        else if(scheme<1.5) vColor.rgb*=vec3(.83,.77,1.46);
      }
    `);
    const finish=panes?`
      float skyWash=texture2D(uCoverage,vStylWorldPos.xy*.17+vStylWorldPos.zy*.09).r;
      float room=diffuseColor.r;
      float dial=step(.35,diffuseColor.b);
      vec3 reflection=mix(vec3(.035,.074,.099),vec3(.24,.41,.43),
                          clamp(.66*skyWash+.53*(1.-room),0.,1.));
      baseColor=mix(reflection,diffuseColor.rgb,dial);
      totalEmissiveRadiance*=mix(vec3(.98,.71,.48),vec3(1.,1.13,1.25),room)
                            *room*(.86+.23*skyWash);
    `:`
      vec2 wallUV=abs(N.x)>abs(N.z)?w.zy:w.xy;
      float plaster=smoothstep(.36,.67,value)*(1.-abs(N.y));
      float stain=texture2D(uCoverage,wallUV*vec2(.46,.185)).r;
      float chalk=smoothstep(.52,.64,stain*.64+dry*.36);
      baseColor*=mix(vec3(.89,.82,.78),vec3(1.08,1.055,1.),pigment);
      baseColor+=plaster*mix(vec3(-.063,-.055,-.036),vec3(.038,.035,.026),chalk);
      baseColor*=1.+(1.-plaster)*.19*(dry-.5);
    `;
    const hook=panes?'#ifdef COTTAGE_GLASS':'#ifdef COTTAGE_WALL';
    shader.fragmentShader=shader.fragmentShader.replace(hook,finish+'\n'+hook);
  };
}

// One vertex-coloured mesh for post, brackets, four slim lantern mullions and
// the two-tier pagoda cap. Only the glass lens is a second instanced batch.
function lampFrameGeometry() {
  const pos=[],norm=[],col=[],color=new THREE.Color();
  const m=new THREE.Matrix4(),q=new THREE.Quaternion();
  const add=(geometry,x,y,z,tint,ry=0,rz=0)=>{
    const g=geometry.index?geometry.toNonIndexed():geometry.clone();
    q.setFromEuler(new THREE.Euler(0,ry,rz));
    m.compose(new THREE.Vector3(x,y,z),q,new THREE.Vector3(1,1,1));
    g.applyMatrix4(m);
    const p=g.attributes.position,no=g.attributes.normal;
    color.set(tint);
    for(let i=0;i<p.count;i++) {
      pos.push(p.getX(i),p.getY(i),p.getZ(i));
      norm.push(no.getX(i),no.getY(i),no.getZ(i));
      col.push(color.r,color.g,color.b);
    }
    g.dispose();
  };
  const iron=0x2f4742, timber=0x5c3b2b, cap=0x355b52, brass=0xb8863e;
  add(new THREE.CylinderGeometry(.15,.22,.24,8),0,.12,0,timber);
  add(new THREE.CylinderGeometry(.055,.085,2.58,8),0,1.47,0,timber);
  add(new THREE.BoxGeometry(.62,.065,.075),0,2.76,0,iron);
  add(new THREE.BoxGeometry(.09,.32,.065),-.22,2.62,0,iron,0,.55);
  add(new THREE.BoxGeometry(.09,.32,.065),.22,2.62,0,iron,0,-.55);
  add(new THREE.BoxGeometry(.46,.06,.46),0,2.8,0,iron);
  for(const x of [-.185,.185]) for(const z of [-.185,.185]) {
    add(new THREE.BoxGeometry(.034,.5,.034),x,3.06,z,iron);
  }
  add(new THREE.BoxGeometry(.5,.055,.5),0,3.33,0,cap);
  add(new THREE.ConeGeometry(.43,.24,4),0,3.46,0,cap,Math.PI/4);
  add(new THREE.ConeGeometry(.25,.15,4),0,3.61,0,cap,Math.PI/4);
  add(new THREE.SphereGeometry(.055,6,4),0,3.71,0,brass);
  const out=new THREE.BufferGeometry();
  out.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  out.setAttribute('normal',new THREE.Float32BufferAttribute(norm,3));
  out.setAttribute('color',new THREE.Float32BufferAttribute(col,3));
  out.computeBoundingSphere();
  return out;
}

export function village(ctx,random,coarse) {
  const {scene,hamlet,registerStaticBox,registerStaticPedestal}=ctx;
  const town=new THREE.Group();
  town.name='Sundial_Village';
  scene.add(town);
  const walls=new THREE.MeshStandardMaterial({vertexColors:true,flatShading:true});
  const driver=new THREE.Vector4();
  const yard=garden(town,coarse,driver);
  walls.defines.PAINTED_TIMBER=1;
  walls.defines.COTTAGE_WALL=1;
  const glass=new THREE.MeshStandardMaterial({vertexColors:true,emissive:0xffac54});
  const wood=new THREE.MeshStandardMaterial();
  wood.defines.PAINTED_TIMBER=1;
  finishHamletMaterial(walls,false);
  finishHamletMaterial(glass,true);
  const frameMaterial=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.86,metalness:.05});
  const lanterns=new THREE.MeshStandardMaterial({color:0xffe0a6,emissive:0xffab48,roughness:.6});
  for (const material of [walls,glass,wood,frameMaterial,lanterns]) {
    stylizeMaterial(material);
    material.defines.GARAGE_SIGHTLINE=1;
    material.userData.driverFocus=driver;
  }

  const plan=createVillagePlan(random);
  const {cx,cz,y}=plan;
  const lots={Bakery:[],Inn:[],Lodge:[],Belfry:[]};
  const beams=[],lampItems=[];
  const box=(x,h,z,w,b,d,tint,yaw=0)=>beams.push([x,y+h,z,yaw,w,b,d,tint]);
  for (const lot of plan.lots) {
    const {x,z,scale:s,name,side,i,yaw}=lot;
    lots[name].push([x,y,z,yaw,s,s,s,[0xfff6ea,0xffe4c8,0xf2f8f3,0xfff7dd][(i+5+side)%4]]);
  }
  const postKeys=new Set();
  for (const f of plan.fences) {
    const alongX=f.axis==='x', count=Math.max(2,Math.floor(f.length/.62));
    for (let k=0;k<=count;k++) {
      const t=k/count-.5, offset=t*f.length;
      const px=f.x+(alongX?offset:0), pz=f.z+(alongX?0:offset);
      const key=`${px.toFixed(3)},${pz.toFixed(3)}`;
      if(postKeys.has(key)) continue; // one shared post at a fence corner
      postKeys.add(key);
      const h=1.01+.055*Math.cos(k*2.7+f.x);
      box(px,h*.5,pz,alongX?.29:.12,h,alongX?.12:.29,k%4?0xe5d7b2:0xd7c59c);
    }
    for (const h of [.33,.82]) box(f.x,h,f.z,alongX?f.length:.13,.12,alongX?.13:f.length,0xbe8854);
  }
  for (const [x,z,w,d,yaw] of plan.stones) box(x,.035,z,w,.07,d,0xb9b19e,yaw);

  for (const plant of plan.plants) yard.grow(plant.x,y,plant.z,plant.r,plant.seed,plant.bloom,plant.h||1);
  for (const vine of plan.vines) yard.grow(vine.x,vine.y,vine.z,vine.r,vine.seed,vine.bloom);

  for (const lamp of plan.lamps) {
    lampItems.push([lamp.x,y,lamp.z,lamp.yaw,lamp.scale,lamp.scale,lamp.scale,0xffffff]);
    ctx.villageLights?.push({x:lamp.x,y:y+3.06*lamp.scale,z:lamp.z,w:0});
  }
  for (const c of plan.colliders) registerStaticBox(c.minX,c.minZ,c.maxX,c.maxZ,c.kind);
  for (const p of plan.pedestals) registerStaticPedestal(p.x,p.z,p.radius,p.kind);

  const roofs=[];
  for (const [name,items] of Object.entries(lots)) {
    if(hamlet) {
      const block=instances(town,name,hamlet[name],walls,items);
      if(hamlet[name+'Far']) roofs.push(block);
      instances(town,name+'Light',hamlet[name+'Light'],glass,items,false);
    } else {
      for (const [x,,z] of items) {
        box(x,1.7,z,6.9,3.4,6,0xffe1ad);
        box(x,3.6,z,7.4,.6,6.5,0xb24d32);
      }
    }
  }
  instances(town,'Pickets',new THREE.BoxGeometry(),wood,beams);
  yard.finish();
  instances(town,'VillageLampFrames',lampFrameGeometry(),frameMaterial,lampItems,false);
  instances(town,'VillageLanterns',new THREE.BoxGeometry(.31,.44,.31),lanterns,
    lampItems.map(([x,,z,yaw,w])=>[x,y+3.06*w,z,yaw,w,w,w,0xffffff]),false);

  const props=plan.props.map(({kind,x,y,z,yaw,seed})=>({kind,x,y,z,yaw,seed}));
  addVillageProps(town,props,driver);

  // Limit cutaway to camera->car sightlines on town batches only (including
  // VillageProps); garage/garage-model batches keep the original GARAGE rule.
  const sightlineMaterials=new Set();
  town.traverse(object=>{
    const materials=Array.isArray(object.material)?object.material:[object.material];
    for(const material of materials) {
      if(!material?.defines?.GARAGE_SIGHTLINE || sightlineMaterials.has(material)) continue;
      material.defines.VILLAGE_SIGHTLINE=1;
      material.userData.driverFocus=driver;
      sightlineMaterials.add(material);
    }
  });

  // Switch whole batches beyond the last lot. Keep the original lit panes
  // and clock at every distance. Hysteresis prevents oscillation at the seam.
  let distant=false;
  return p=>{
    driver.set(p.x,p.y+.8,p.z,1);
    const distance=Math.hypot(p.x-cx,p.z-cz);
    town.visible=distance<340;
    const useFar=distance>(coarse?106:142)-(distant?12:0);
    if(distant!==useFar) {
      distant=useFar;
      for(const block of roofs) {
        block.geometry=hamlet[block.name+(distant?'Far':'')];
        block.computeBoundingSphere();
      }
    }
    const glow=.012+.55*skyWeights.y+1.82*skyWeights.z;
    glass.emissiveIntensity=glow;
    lanterns.emissiveIntensity=(.017+.39*skyWeights.y+1.16*skyWeights.z)*1.6;
  };
}

// Ears and petals are small coloured facets. A patch uses a single
// instanced mesh and the same vertex wind and lighting as the meadow.
function plantGeometry(kind) {
  const points=[],colors=[],color=new THREE.Color();
  function tri(a,b,c,tint) {
    points.push(...a,...b,...c);
    color.set(tint);
    for(let i=0;i<3;i++) colors.push(color.r,color.g,color.b);
  }
  if(kind===1) {
    for(const t of [-1,0,1]) {
      const x=t*.21,y=.89-.11*Math.abs(t),z=t===0?-.17:.11;
      // Bent stems and a tapered pair of glumes catch the moving sunlight.
      const left=[x-.029,y,z],right=[x+.062,y-.03,z],tip=[x+.128,y+.31,z+.025];
      tri([x-.051,0,z],[x+.047,0,z],[x+.024,y+.07,z],0xb88a39);
      tri([x,.22,z],[x+.027,.54,z],[x-.18,.69,z+.09],0xc69b40);
      tri(left,right,[x+.117,y+.116,z+.04],0xe5ae4b);
      tri(left,[x+.117,y+.116,z+.04],tip,0xffda79);
      tri(left,tip,[x-.026,y+.154,z-.02],0xf6c05a);
    }
  } else {
    tri([-.028,0,0],[.033,0,0],[0,.83,0],0x488c42);
    for (const s of [-1,1]) tri([0,.25,0],[s*.245,.62,.07],[0,.5,0],0x66ac49);
    const segments=kind===2?10:7;
    const point=(a,r,h)=>[r*Math.cos(a),.77+r*.46*Math.sin(a)+h,r*.88*Math.sin(a)];
    for(let j=0;j<segments;j++) {
      const a=j*tau/segments,b=(j+1)*tau/segments;
      tri(point(a,.057,0),point(b,.057,0),point(0,0,.018),kind===2?0x79330d:0xffdf72);
      tri(point(a,.042,0),point(b,.042,0),point((a+b)/2,.235,.055),0xffffff);
      tri(point(a,.165,.04),point(b,.165,.04),point((a+b)/2,.045,0),0xffffff);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  geo.computeVertexNormals();
  return geo;
}

function fields(scene,ground,coarse) {
  const material=stylizeMaterial(new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide}),{wind:true});
  material.defines.CULTIVATED=1;
  const shapes=[null,...[1,2,3].map(plantGeometry)];
  const patches=[];
  for(let x=275;x<442;x+=21) for(let z=113;z<245;z+=22) {
    patches.push({x,z,meshes:[]});
  }
  function grow(patch) {
    let seed=patch.x*8011+patch.z;
    const rand=()=> (seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296;
    const batches=[[],[],[],[]];
    const step=coarse ? .83 : .59;
    for(let i=0;i<21;i+=step) for(let j=0;j<22;j+=step) {
      const x=patch.x+i+rand()*step,z=patch.z+j+rand()*step;
      const k=cropAt(x,z);
      if (!k || (k!==1 && rand()<.42)) continue;
      const patchTone=Math.sin(x*.21+Math.cos(z*.26))+Math.sin(z*.51+x*.12);
      const scale=.85+rand()*.31+patchTone*.076;
      const variety=Math.sin(x*.43+Math.cos(z*.31))+Math.sin(z*.45)+rand()*.46;
      const tint=k===1?(patchTone<-.53?0xe8cb86:patchTone>.6?0xfffada:0xffeeb9):k===2?0xffce49:variety<-.52?0xfe876b:variety<.38?0xffadba:variety<1?0xfff3dd:0xbfa6ee;
      batches[k].push([x,ground(x,z)-.06,z,rand()*tau,scale,scale*(k===3 ? .81 : 1),scale,tint]);
    }
    for(let k=1;k<4;k++) if(batches[k].length) {
      const items=batches[k];
      for(let i=items.length-1;i>0;i--) {
        const j=Math.floor(rand()*(i+1));
        [items[i],items[j]]=[items[j],items[i]];
      }
      const mesh=instances(scene,'Field_'+k,shapes[k],material,batches[k],false);
      mesh.computeBoundingSphere();
      patch.meshes.push(mesh);
    }
  }
  return p=>{
    let next=null, nearest=coarse?67:88;
    for(const patch of patches) {
      const d=Math.hypot(p.x-patch.x-10,p.z-patch.z-11);
      if (!patch.meshes.length) {
        if (d<nearest) {next=patch;nearest=d;}
      } else if(d>113) {
        for(const mesh of patch.meshes) {mesh.removeFromParent();mesh.dispose();}
        patch.meshes.length=0;
      } else {
        for(const mesh of patch.meshes) {
          mesh.count=Math.ceil(mesh.instanceMatrix.count*THREE.MathUtils.clamp((95-d)/50,.08,1));
        }
      }
    }
    if(next) grow(next);
  };
}


// Continuous curved strakes, gunwales and three seats, all in one draw.
function rowboat() {
  const points=[],paint=[],tint=new THREE.Color();
  function face(a,b,c,d,color) {
    tint.set(color);
    for(const v of [a,b,c,a,c,d]) {
      points.push(...v);
      paint.push(tint.r,tint.g,tint.b);
    }
  }
  const hull=(t,side)=>{
    const w=.93*(1-t*t)*side;
    const rise=.19*t*t+.09*t;
    return [[0,.06,t*2.34],[w*.68,.07,t*2.34],[w*.85,.33+rise,t*2.34],
      [w,.57+rise,t*2.34],[w,.66+rise,t*2.34],[w*.86,.66+rise,t*2.34]];
  };
  const colors=[0x725441,0x346264,0xae4934,0xf5d195,0xffe3ab];
  for(const s of [-1,1]) for(let i=-12;i<12;i++) {
    const a=hull(i/12,s),b=hull((i+1)/12,s);
    colors.forEach((c,j)=>face(a[j],b[j],b[j+1],a[j+1],c));
  }
  for(const z of [-1.18,0,1.18]) {
    const w=.86*(1-(z/2.34)**2);
    face([-w,.45,z-.15],[w,.45,z-.15],[w,.45,z+.15],[-w,.45,z+.15],0xca8c51);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(paint,3));
  geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide}));
  mesh.name='Dinghy';
  mesh.castShadow=mesh.receiveShadow=true;
  return mesh;
}

function mountainLake(ctx,ground,random,sparks) {
  const {scene,registerStaticPedestal}=ctx;
  const {x:cx,z:cz,level,rx,rz}=LAKE;
  const bank=new THREE.Group();
  bank.name='Mirror_Lake';
  scene.add(bank);
  const hedge=garden(bank,true);
  for(const side of [-1,1]) for(let i=0;i<26;i++) {
    const x=side*(5.6+i*1.43),z=-344+.005*x*x+1.7*Math.sin(i*2.46);
    if(trailDistance(x,z)<3.6) continue;
    hedge.grow(x,ground(x,z),z,1.1+.6*Math.cos(i*3.63)+.8*Math.sin(i*.82)**2,i,i%3!==0);
  }
  const mat=new THREE.MeshStandardMaterial({color:0x277fad,side:THREE.DoubleSide,transparent:true,opacity:.89,depthWrite:false});
  paintRiver(stylizeMaterial(mat),ground,236,[{z:cz}],78,level,cz);
  // The shore is the intersection with the actual lake bed. Extend the
  // polygon a few metres under the dry bank to allow for the coarse LOD.
  const points=[cx,level,cz], uv=[0,0], faces=[], boulders=[], reeds=[];
  for(let i=0;i<384;i++) {
    const a=i*tau/384,r=lakeRadius(a),x=Math.cos(a)*rx,z=Math.sin(a)*rz;
    const px=x*r+cx,pz=z*r+cz;
    points.push(cx+x*(r+.12),level,cz+z*(r+.12));
    uv.push(x*(r+.12),z*(r+.12));
    faces.push(0,1+(i+1)%384,i+1);
    registerStaticPedestal(px,pz,1.33,'lake');
    if(i%4===0 && Math.abs(px)>5) {
      const u=px*1.04,v=cz+(pz-cz)*1.04;
      if(trailDistance(u,v)>4) hedge.grow(u,ground(u,v),v,1.6+1.2*Math.sin(i*1.33),i);
    }
    if(i%4===0) sparks.push(px,level+.6+random(),pz);
    if (random()<.18) {
      const scale=.5+random()*1.34;
      boulders.push([px,ground(px,pz)-.22,pz,a,scale,.83*scale,scale*1.5,0x829179]);
    } else if (Math.sin(a*15)>0) {
      for(let k=0;k<7;k++) {
        const u=px+random()*2-1,v=pz+random()*2-1;
        reeds.push([u,ground(u,v),v,a,.045,.58+.67*random(),.045,random()<.5?0x7da53b:0xabb83f]);
      }
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(points,3));
  geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  hedge.finish();
  const water=new THREE.Mesh(geo,mat);
  water.renderOrder=3;
  water.receiveShadow=true;
  bank.add(water);
  // Timber landing and a moored, clinker-coloured dinghy beyond the guard.
  const timber=[];
  const deck=level+.97;
  for(let i=0;i<40;i++) timber.push([0,deck,-341-i*.47,0,3.08,.16,.45,i%3===1?0x865d43:0x9e7955]);
  for (const x of [-1.38,1.38]) for(let j=0;j<6;j++) {
    timber.push([x,level-.16,-342-j*3.31,0,.21,3.53,.21,0x5b3c26]);
    timber.push([x,deck+.45,-342-j*3.31,0,.23,.085,.23,0xffe6a8]);
  }
  ctx.registerStaticBox(-1.5,-344,1.5,-341,'landing');
  const solid=new THREE.MeshStandardMaterial({flatShading:true});
  solid.defines.PAINTED_TIMBER=1;
  instances(bank,'Landing',new THREE.BoxGeometry(),solid,timber);
  const boat=rowboat();
  bank.add(boat);
  boat.position.set(-3.23,level,-356);
  boat.rotation.y=.33;
  instances(bank,'ShoreStones',new THREE.DodecahedronGeometry(1),solid,boulders);
  instances(bank,'Rushes',new THREE.ConeGeometry(1,1,4).translate(0,.5,0),solid,reeds,false);
  return p=>{
    bank.visible=Math.hypot(p.x-cx,p.z-cz)<370;
    boat.position.y=level+.041*Math.sin(skyClock.value*1.7);
    boat.rotation.z=.036*Math.sin(skyClock.value*1.3);
  };
}

function forestFloorPlants(scene,ground,random,sparks,coarse) {
  const glen=new THREE.Group();
  glen.name='Mosswood';
  scene.add(glen);
  const mushrooms=[],stones=[],ferns=[];
  for(let i=0;i<1250;i++) {
    const z=-6+random()*265;
    const x=-355+(random()-.5)*149;
    const y=ground(x,z);
    if(trailDistance(x,z)<4.1) continue;
    if(i%3===0) sparks.push(x,y+.6+random()*1.7,z);
    if(i%4===0) stones.push([x,y-.21,z,random()*tau,.85,.62,1.15,0x61764c]);
    if(i%5===0) mushrooms.push({x,y,z,yaw:random()*tau,shade:random(),scale:.5+random()*.56});
    ferns.push({x,y,z,yaw:random()*tau,shade:random(),scale:.77+random()*.66});
  }
  addForestPlants(glen,ferns,mushrooms,coarse);
  const moss=new THREE.MeshStandardMaterial({flatShading:true});
  moss.defines.MOSS_ROCK=1;
  const rock=new THREE.IcosahedronGeometry(1,1);
  const pos=rock.attributes.position;
  rock.setAttribute('stoneHeight',new THREE.Float32BufferAttribute(
    Array.from({length:pos.count},(_,i)=>.5+.5*pos.getY(i)),1));
  instances(glen,'Moss',rock,moss,stones,false);
  return p=>{glen.visible=Math.abs(p.x+355)<185 && Math.abs(p.z-126)<225;};
}

export function buildCountryside(ctx,ground,random,sparks,coarse) {
  const updates=[wayfinding(ctx,ground),village(ctx,random,coarse),mountainLake(ctx,ground,random,sparks),
    forestFloorPlants(ctx.scene,ground,random,sparks,coarse),fields(ctx.scene,ground,coarse)];
  return position=>{for (const update of updates) update(position);};
}

// Face each sign towards approaching traffic on the branch. The layout
// keeps the driving view free of permanent navigation overlays.
function wayfinding(ctx,ground) {
  const signs=[];
  const post=new THREE.BoxGeometry(.16,2.52,.16);
  const oak=new THREE.MeshStandardMaterial({color:0x89522e});
  const panel=new THREE.BoxGeometry(3.88,.94,.15);
  const face=new THREE.PlaneGeometry(3.72,.82);
  for(const [x,z,yaw,label] of SIGNS) {
    const cv=document.createElement('canvas');
    cv.width=768;cv.height=168;
    const ink=cv.getContext('2d');
    ink.fillStyle='#25463c'; ink.fillRect(0,0,768,168);
    ink.fillStyle='#ffedbb';
    ink.textAlign='center'; ink.textBaseline='middle';
    ink.font='bold 82px "Microsoft YaHei",sans-serif';
    ink.fillText(label,384,84,706);
    const texture=new THREE.CanvasTexture(cv);
    texture.colorSpace=THREE.SRGBColorSpace;
    const group=new THREE.Group();
    group.name='Wayfinder_'+label;
    group.position.set(x,ground(x,z),z);
    group.rotation.y=yaw;
    const slab=new THREE.Mesh(panel,oak), pillar=new THREE.Mesh(post,oak);
    slab.position.y=2.07;
    pillar.position.y=1.23;
    const type=new THREE.Mesh(face,new THREE.MeshBasicMaterial({map:texture}));
    type.position.set(0,2.07,.081);
    group.add(slab,pillar,type);
    ctx.scene.add(group);
    ctx.registerStaticPedestal(x,z,.15,'sign');
    signs.push({group,type});
  }
  return p=>{
    for (const {group,type} of signs) {
      group.visible=group.position.distanceToSquared(p)<110*110;
      type.material.color.setScalar(1-.2*skyWeights.y-.5*skyWeights.z);
    }
  };
}

