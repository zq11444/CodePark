import { brushMap, cards } from './orchard.js';
import { addForestPlants, shrubGeometry } from './woodland.js';
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/examples/jsm/loaders/GLTFLoader.js';
import { skyWeights, skyClock, stylizeMaterial } from './stylize.js';
import { paintRiver } from './river.js';
import { SIGNS, LAKE, lakeRadius, cropAt, VILLAGE } from './regions.js';
import { trailDistance } from './forest-floor.js';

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
function garden(parent,coarse) {
  const shrubs=[],flowers=[];
  const material=new THREE.MeshStandardMaterial({vertexColors:true,map:brushMap(false),alphaTest:.47});
  material.defines.LEAF_BRUSH=1;
  return {
    grow(x,y,z,r,seed,bloom=false) {
      const angle=seed*2.39996;
      shrubs.push([x,y-r*.11,z,angle,r,r,r,seed%3?0xc4dbbd:0xffecb7]);
      if(!bloom) return;
      for(let j=0;j<5;j++) {
        const u=angle+j*2.4,s=r*(.21+.07*Math.cos(3*u));
        flowers.push([x+r*.52*Math.sin(u),y+r*(.71+.15*Math.sin(u*4)),z+r*.53*Math.cos(u),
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

function village(ctx,random,coarse) {
  const {scene,hamlet,registerStaticBox,registerStaticPedestal}=ctx;
  const town=new THREE.Group();
  town.name='Sundial_Village';
  scene.add(town);
  const walls=new THREE.MeshStandardMaterial({vertexColors:true,flatShading:true});
  const yard=garden(town,coarse);
  walls.defines.PAINTED_TIMBER=1;
  walls.defines.COTTAGE_WALL=1;
  const glass=new THREE.MeshStandardMaterial({vertexColors:true,emissive:0xffac54});
  const wood=new THREE.MeshStandardMaterial();
  wood.defines.PAINTED_TIMBER=1;
  finishHamletMaterial(walls,false);
  finishHamletMaterial(glass,true);
  const driver=new THREE.Vector4();
  for (const material of [walls,glass,wood]) {
    material.defines.GARAGE_SIGHTLINE=1;
    material.userData.driverFocus=driver;
  }
  const lots={Bakery:[],Inn:[],Lodge:[],Belfry:[]};
  const beams=[],lamps=[];
  const {x:cx,z:cz,level:y}=VILLAGE;
  const box=(x,h,z,w,b,d,tint)=>beams.push([x,y+h,z,0,w,b,d,tint]);
  for (const side of [-1,1]) for (let i=-4;i<=4;i++) {
    if (!i && side<0) continue;
    const x=cx+13*i,z=cz+side*(10+2*random());
    const name=!i?'Belfry':['Bakery','Lodge','Inn','Lodge','Bakery'][(i+5+side)%5];
    const s=!i?1:.88+random()*.19;
    lots[name].push([x,y,z,side>0?Math.PI:0,s,s,s,[0xfff6ea,0xffe4c8,0xf2f8f3,0xfff7dd][(i+5+side)%4]]);
    const w=!i?2.24:3.54*s, d=!i?2.24:3.35*s;
    registerStaticBox(x-w,z-d,x+w,z+d,'hamlet');
    if (!i) {
      for(const dir of [-1,1]) {
        yard.grow(x+dir*3.86,y,z+1,3.1,dir+2);
        yard.grow(x+dir*2.93,y,z-1.92,1.36,dir+4,true);
      }
      continue;
    }
    // Rambling roses climb alternate corners and trail under the gables.
    const edge=i%2?1:-1;
    const seed=12+i+side*5;
    for(let j=0;j<(name==='Lodge'?5:8);j++) {
      const u=edge*(3.39-.19*Math.sin(j*1.4)-Math.max(0,j-4)*.24);
      yard.grow(x+u*s,y+j*.51*s,z-side*3.06*s,(.85+.18*Math.sin(seed+j))*s,seed+j,j%3===1);
    }
    for(let j=0;j<4;j++) {
      const size=.8+.39*Math.cos(seed+j*3.1);
      yard.grow(x+edge*(4.3+.31*j),y,z+side*(j-1.7),size+1.1,seed+j);
    }
    for(const dir of [-1,1]) {
      const xf=x+dir*4.22;
      for (let j=-2;j<=2;j++) {
        const h=1.04+.07*Math.cos(j*2.6+i);
        box(xf+j*.63,h*.5,cz+side*5.5,.32,h,.12,0xe2d4ac);
        if(j%2===0) yard.grow(xf+j*.59,y,cz+side*5.94,.85+.36*Math.sin(i*4+j+dir),seed+j,true);
      }
      for (const h of [.33,.82]) box(xf,h,cz+side*5.5,3.2,.14,.17,0xc38a52);
      registerStaticBox(xf-1.58,cz+side*5.5-.1,xf+1.58,cz+side*5.5+.1,'pickets');
    }
    if (i%2) {
      const lx=x+side*2.2,lz=cz+side*4.45;
      box(lx,1.59,lz,.14,3.24,.14,0x59372b);
      for (const h of [3.2,3.87]) box(lx,h,lz,.56,.13,.56,0x274643);
      lamps.push([lx,y+3.52,lz,0,.41,.61,.41,0xffce78]);
      registerStaticPedestal(lx,lz,.12,'villageLamp');
      ctx.villageLights?.push({x:lx,y:y+3.52,z:lz,w:0});
    }
  }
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
  const lanterns=new THREE.MeshStandardMaterial({emissive:0xffab48});
  instances(town,'VillageLanterns',new THREE.BoxGeometry(),lanterns,lamps,false);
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
    glass.emissiveIntensity=.012+.55*skyWeights.y+1.82*skyWeights.z;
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

