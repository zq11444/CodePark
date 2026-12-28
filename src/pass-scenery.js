import * as THREE from 'three';
import { BRIDGES, TUNNEL, passLine, deckProfile } from './pass.js';
import { brushMap } from './orchard.js';
import { shrubGeometry } from './woodland.js';
import { skyWeights } from './stylize.js';

// Bake each landmark in local space. A second batch holds only the lantern panes.
const ink=0x334544, pine=0x416961, red=0xb9442b, gold=0xe7b35d, chalk=0xeee5c9;
const stone=[0x939589,0xa7a797,0x888f87,0xbab29e,0x9ca79b];
const leaves=[0x769637,0x508452,0x9bac39,0x406c46];
const sides=[-1,1];
function batch(parent,material) {
  const pos=[],colors=[],indices=[],tint=new THREE.Color();
  function quad(a,b,c,d,color) {
    const n=pos.length/3;
    tint.set(color);
    for(const p of [a,b,c,d]) {
      pos.push(...p);
      colors.push(tint.r,tint.g,tint.b);
    }
    indices.push(n,n+1,n+2,n,n+2,n+3);
  }
  function beam(a,b,w,h,color) {
    const u=new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).normalize();
    const v=new THREE.Vector3(0,1,0);
    if(Math.abs(u.y)>.999) v.set(0,0,1);
    v.cross(u).normalize();
    const t=u.cross(v);
    const ring=p=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>
      new THREE.Vector3(...p).addScaledVector(v,w*i/2).addScaledVector(t,h*j/2).toArray());
    const l=ring(a),r=ring(b);
    quad(l[3],l[2],l[1],l[0],color);
    quad(...r,color);
    for(let i=0;i<4;i++) {
      const j=(i+1)%4;
      quad(l[i],l[j],r[j],r[i],color);
    }
  }
  function box(x,y,z,w,h,d,c) {
    beam([x,y-h/2,z],[x,y+h/2,z],w,d,c);
  }
  function flush() {
    if(!pos.length) return;
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    g.setIndex(indices);
    g.computeVertexNormals();
    const mesh=new THREE.Mesh(g,material);
    mesh.receiveShadow=mesh.castShadow=!material.isMeshBasicMaterial;
    parent.add(mesh);
  }
  return {quad,beam,box,flush};
}

function lantern(b,light,x,y,z) {
  b.box(x,y,z,.47,.12,.47,ink);
  light.box(x,y+.33,z,.35,.58,.35,0xffdf91);
  for(const i of sides) for(const j of sides)
    b.box(x+.17*i,y+.33,z+.17*j,.04,.6,.04,ink);
  b.box(x,y+.64,z,.62,.1,.62,pine);
  b.box(x,y+.74,z,.42,.12,.42,ink);
  b.box(x,y+.86,z,.13,.15,.13,gold);
}
function bridge(b,light,block) {
  const y=deckProfile;
  for(let t=-16;t<16;t++) {
    for(const offset of [0,.5]) {
      const s=t+offset,a=y(t)+(y(t+1)-y(t))*offset,h=a+(y(t+1)-y(t))*.5;
      b.quad([-4.18,a,s],[-4.18,h,s+.5],[4.18,h,s+.5],[4.18,a,s],
        [0xb47648,0xbb8056,0xc2895b,0xb77a50][(s*2+32)%4]);
      b.box(0,a+.008,s,8.35,.012,.019,0x845738);
    }
    for(const k of sides) {
      const x=3.79*k;
      b.beam([x,y(t)-.31,t],[x,y(t+1)-.31,t+1],.81,.6,red);
      for(const h of [.33,1.04])
        b.beam([x,y(t)+h,t],[x,y(t+1)+h,t+1],.18,.13,red);
      b.beam([x,y(t)+1.13,t],[x,y(t+1)+1.13,t+1],.2,.06,0x663f32);
      b.box(x,y(t)+.64,t,.095,1.28,.095,red);
      block(x,t,.24);
    }
  }
  for(const k of sides) {
    b.box(0,.25,k*14,8.3,3.55,3.7,stone[2]);
    for(const i of sides) {
      b.beam([i*3.73,.25,k*12],[i*3.73,2.85,0],.5,.45,0x754337);
      b.box(i*3.73,1.1,k*10,.52,3.35,.52,red);
    }
    for(let t=-16;t<=16;t+=2) {
      const x=k*3.79,h=y(t);
      b.box(x,h+.55,t,.27,1.62,.27,red);
      b.box(x,h+.1,t,.39,.26,.39,ink);
      b.box(x,h+1.32,t,.32,.09,.32,gold);
      b.box(x,h+1.41,t,.36,.12,.36,pine);
      if(t%16===0) lantern(b,light,x,h+1.49,t);
    }
  }
}

function plaque(group,k) {
  const canvas=document.createElement('canvas');
  canvas.width=512; canvas.height=128;
  const c=canvas.getContext('2d');
  c.fillStyle='#253d3e'; c.fillRect(0,0,512,128);
  c.strokeStyle=c.fillStyle='#fce0a1'; c.lineWidth=4; c.strokeRect(7,7,498,114);
  c.font='bold 83px KaiTi, serif'; c.textAlign='center';
  c.fillText('青 岚 隧 道',256,93);
  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(4,1),new THREE.MeshStandardMaterial({map}));
  mesh.rotation.y=k>0?0:Math.PI;
  mesh.position.set(0,10.16,k*36.53);
  group.add(mesh);
}


function tunnel(b,light,block,group,ground,terrain) {
  const plants=[];
  function thicket(x,y,z,r,seed) {
    const dummy=new THREE.Object3D();
    dummy.position.set(x,y-.2*r,z);
    dummy.rotation.y=seed*2.4;
    dummy.scale.setScalar(r);
    dummy.updateMatrix();
    plants.push(dummy.matrix);
  }
  const arch=(i,r,z)=>[r*Math.cos(i*Math.PI/24),3.5+r*Math.sin(i*Math.PI/24),z];
  function vault(z,end,r,c) {
    for(let i=0;i<24;i++)
      b.quad(arch(i,r,z),arch(i+1,r,z),arch(i+1,r,end),arch(i,r,end),c);
  }
  function band(z,r,h) {
    for(let i=0;i<24;i++)
      b.quad(arch(i,r,z),arch(i,h,z),arch(i+1,h,z),arch(i+1,r,z),stone[(i*3)%5]);
  }
  vault(-36,36,5.35,0x777e78);
  for(let z=-30;z<=30;z+=12) {
    vault(z-.22,z+.22,5.11,stone[3]);
    for(const k of sides) band(z+.22*k,5.11,5.36);
  }
  for(const k of sides) {
    b.box(5.55*k,1.62,0,.4,3.76,72,stone[0]);
    b.box(5.34*k,1.2,0,.08,.64,72,pine);
    b.box(5.32*k,1.62,0,.08,.09,72,chalk);
    b.box(4.88*k,.07,0,1.12,.29,72,stone[2]);
    for(let z=-36;z<=36;z++) {
      block(4.68*k,z,.45);
      // Keep off-road vehicles out of the space between the cut and its cap.
      block(k*(11+5*Math.min(1,(36-Math.abs(z))/8)),z,.64);
    }
    for(let z=-30;z<=30;z+=12) b.box(5.29*k,1.7,z,.36,3.6,.44,stone[3]);
    for(let z=-24;z<=24;z+=12) {
      b.box(5.14*k,3.28,z,.5,.63,2,ink);
      light.box(4.89*k,3.28,z,.1,.27,1.76,0xffcf7a);
    }
    const face=36*k;
    band(face+.42*k,5.1,6.39);
    vault(face-.01*k,face+.42*k,5.1,stone[1]);
    vault(face,face+.42*k,6.39,stone[2]);
    for(let i=0;i<24;i++) {
      const a=arch(i,5.35,face),d=arch(i+1,5.35,face);
      b.quad(a,[a[0],11,face],[d[0],11,face],d,0x626f69);
    }
    for(const s of sides) {
      for(let i=0;i<12;i++) {
        b.box(s*8.18,i-.5,face-.55*k,5.68,1,1.13,stone[(i*2+3)%5]);
        b.box(s*8.18,i-.04,face+.025*k,5.69,.06,.05,ink);
      }
      for(let i=0;i<5;i++) b.box(s*5.76,3.07-i*.85,face,1.31,.84,.86,stone[i]);
      b.box(s*5.76,3.48,face,1.7,.24,1.23,chalk);
      lantern(b,light,s*5.76,3.6,face+.48*k);
      for(let i=5;i<=11;i++) block(s*i,face,.68);
    }
    b.box(0,11,face,22.6,.39,1.68,stone[2]);
    b.box(0,10.27,face,4.47,1.47,1.04,ink);
    plaque(group,k);
    for(let i=0;i<15;i++) {
      const x=(i-7)*1.46;
      thicket(x,11.16,face-.26*k,1.55+.63*Math.cos(i*1.5),i);
    }
    for(const side of sides) {
      for(let i=0;i<6;i++) {
        const x=side*(7.7+i*.91),z=face+k*(1.76+.91*Math.cos(i*4));
        thicket(x,ground(360+x,-174+z)-11,z,1.73+i*.32,i);
      }
    }
    for(let i=0;i<99;i++) {
      const x=11*Math.sin(i*37.5),len=.44+1.66*Math.pow(Math.sin(x*.61),4)*(.5+.5*Math.sin(i));
      if(Math.abs(x)<2.35) continue;
      const tip=[x+.12,11.16-len,face+.96*k];
      b.beam([x,11.31,face+.64*k],tip,.035,.035,leaves[3]);
      for(let j=0;j<7;j++) {
        const u=x+j*.018,y=11.25-len*j/7,z=face+k*(.86+j*.024);
        const side=(j%2 ? 1 : -1)*(.22-.017*j);
        b.quad([u,y,z],[u+side,y+.035,z],[u+side*.78,y-.19,z+k*.05],[u,y-.1,z],leaves[(i+j)%4]);
      }
    }
  }
  // Bridge over the cut, stitching the crown back into the two hillsides.
  const peak=(x,z)=>{
    const edge=ground(360+x,-174+z)-11;
    const h=11+Math.min(1,(36-Math.abs(z))/14)*(15+2*Math.sin(x*.41+z*.17)+2*Math.cos(z*.4));
    const apron=Math.max(0,1-(36-Math.abs(z))/8);
    const weight=Math.min(1,Math.max(0,(Math.abs(x)-11)/(6-5.9*apron)));
    return [x,h+(edge-h)*weight,z];
  };
  for(const k of sides) for(const s of sides) {
    for(let i=11;i<17;i+=2) {
      const a=peak(s*i,36*k),d=peak(s*(i+2),36*k);
      b.quad(a,d,[d[0],-3,d[2]],[a[0],-3,a[2]],leaves[3]);
    }
  }
  const hill=new THREE.PlaneGeometry(34,72,34,72);
  const pos=hill.attributes.position;
  const colors=[];
  for(let i=0;i<pos.count;i++) {
    const x=pos.getX(i),z=-pos.getY(i);
    const [,h]=peak(x,z);
    pos.setXYZ(i,x,h,z);
    colors.push(1,.94,.84);
    if(Math.abs(x)<10 && Math.abs(z)>19 && Math.abs(z)<34 && (i*37)%53===0)
      thicket(x,h,z,2.45+1.2*Math.sin(i),i);
  }
  hill.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
  hill.computeVertexNormals();
  const cap=new THREE.Mesh(hill,terrain);
  cap.castShadow=cap.receiveShadow=true;
  group.add(cap);
  const foliage=new THREE.MeshStandardMaterial({vertexColors:true,map:brushMap(false),alphaTest:.48});
  foliage.defines.LEAF_BRUSH=1;
  const bushes=new THREE.InstancedMesh(shrubGeometry(false),foliage,plants.length);
  plants.forEach((matrix,i)=>bushes.setMatrixAt(i,matrix));
  bushes.receiveShadow=true;
  group.add(bushes);
}

function rails(b,light,block,group,ground) {
  for(const k of sides) {
    let prev=null,last=-8;
    for(let i=1;i<passLine.length-1;i++) {
      const {x,z,y,s}=passLine[i],a=passLine[i-1],c=passLine[i+1];
      const len=Math.hypot(c.x-a.x,c.z-a.z);
      const dx=k*(c.z-a.z)/len,dz=k*(a.x-c.x)/len;
      if(s<23 || s>passLine.at(-1).s-24 || ground(x+dx*11,z+dz*11)>y-1.1) {
        prev=null;
        continue;
      }
      const u=x+dx*4.21,v=z+dz*4.21,p=[u,y+.76,v];
      if(prev) {
        b.beam(prev,p,.15,.26,0xd4d6c1);
        block((prev[0]+u)/2,(prev[2]+v)/2,.21);
      }
      if(!prev || s-last>3.8) {
        b.box(u,y+.32,v,.19,1.37,.19,0x797968);
        b.box(u,y+.98,v,.22,.15,.22,gold);
        last=s;
      }
      block(u,v,.21);
      prev=p;
    }
  }
}

export function buildPass(ctx,ground,terrain) {
  const surface=new THREE.MeshStandardMaterial({vertexColors:true,flatShading:true,side:THREE.DoubleSide,roughness:1});
  surface.defines.PAINTED_TIMBER=1;
  const glow=new THREE.MeshBasicMaterial({vertexColors:true});
  const parts=[];
  function place(name,x,y,z,draw,radius) {
    const group=new THREE.Group();
    group.name=name;
    group.position.set(x,y,z);
    const b=batch(group,surface),l=batch(group,glow);
    draw(b,l,(u,v,r)=>ctx.registerStaticPedestal(x+u,z+v,r,name),group,ground,terrain);
    b.flush(); l.flush();
    ctx.scene.add(group);
    parts.push({group,x,z,radius});
  }
  for(const {x,z} of BRIDGES) place('bridge',x,0,z,bridge,204);
  place('tunnel',TUNNEL.x,TUNNEL.level,TUNNEL.z,tunnel,260);
  place('passRails',0,0,0,rails,0);
  return p=>{
    for(const {group,x,z,radius} of parts)
      group.visible=radius ? (x-p.x)**2+(z-p.z)**2<radius**2 : p.x>0 && p.z< -52;
    glow.color.setScalar(.8+skyWeights.y*.62+skyWeights.z*1.34);
  };
}
