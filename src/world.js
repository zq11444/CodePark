import * as THREE from 'three';
import { pavedDistance } from './pass.js';
import { CROSSINGS, cropAt, deepWoods } from './regions.js';
import { EXTENT, TILE, trailDistance } from './forest-floor.js';
import { TERRAIN_HALF, smoothstep } from './terrain.js';

// Painted timber markers make the two dry crossings legible in the headlights.
export function markCrossings(scene,floor,samples,register) {
  const causeways=CROSSINGS.filter(x=>Math.abs(x)===160);
  const posts=new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial(),24*causeways.length);
  const dummy=new THREE.Object3D(), color=new THREE.Color();
  let index=0;
  for (const center of causeways) {
    const row=samples.reduce((a,b)=>Math.abs(a.x-center)<Math.abs(b.x-center)?a:b);
    for (const dx of [-3.1,3.1]) for (const dz of [-6,-2,2,6]) {
      const x=center+dx,z=row.z+dz,y=floor.heightAt(x,z);
      register(x,z,.13,'guidepost');
      for (const [h,w,mid,tint] of [[.78,.19,.31,0x784830],[.16,.2,.78,0xffe2a6],[.12,.21,.92,0xb6492a]]) {
        dummy.position.set(x,y+mid,z);
        dummy.scale.set(w,h,w);
        dummy.updateMatrix();
        posts.setMatrixAt(index,dummy.matrix);
        posts.setColorAt(index++,color.setHex(tint));
      }
    }
  }
  posts.name='Crossing_Timber';
  posts.castShadow=posts.receiveShadow=true;
  scene.add(posts);
}

// Pre-bin immobile circles and boxes by their full footprint. Queries smaller than a
// cell normally reuse the same bucket throughout a physics substep.
export function obstacleIndex(obstacles, margin=4) {
  const buckets = new Map(), empty = [];
  const bin = x => Math.floor(x / 12);
  const key = (i,j) => i + 1024*j;
  for (const c of obstacles) {
    const left=(c.minX ?? c.x-c.radius)-margin,right=(c.maxX ?? c.x+c.radius)+margin;
    const back=(c.minZ ?? c.z-c.radius)-margin,front=(c.maxZ ?? c.z+c.radius)+margin;
    for (let j=bin(back); j<=bin(front); j++) {
      for (let i=bin(left); i<=bin(right); i++) {
        const k=key(i,j);
        if (!buckets.has(k)) buckets.set(k,[]);
        buckets.get(k).push(c);
      }
    }
  }
  return (x,z) => buckets.get(key(bin(x),bin(z))) || empty;
}

// The coarse surface keeps every metre along its perimeter. Fans in the
// outermost cells meet the fine neighbour without skirts or T-junctions.
export function tileGeometry(floor,x0,z0,fine,shade) {
  const step=fine ? 1 : 3, n=TILE/step;
  const positions=[], normals=[], uv=[], colors=[], indices=[];
  const normal=new THREE.Vector3();
  function point(i,j) {
    const x=x0+i,z=z0+j, id=positions.length/3;
    const h=floor.vertex(x,z);
    positions.push(x,h,z);
    floor.normalAt(x,z,normal);
    normals.push(normal.x,normal.y,normal.z);
    uv.push(x/(2*TERRAIN_HALF)+.5,z/(2*TERRAIN_HALF)+.5);
    const path=1-smoothstep(1.85,3.35,trailDistance(x,z));
    const edge=Math.max(Math.abs(x),Math.abs(z))-TERRAIN_HALF;
    const green=edge===0 ? shade(x,z) : (.80+.17*smoothstep(0,16,edge)) * (.91+.09*Math.cos(x*.17+z*.08))*floor.lightAt(x,z);
    // Blue carries the crop type in the field. Ground colour remains
    // continuous beyond the range where individual ears are visible.
    const crop=cropAt(x,z);
    const woods=deepWoods(x,z);
    // Negative blue carries distance to asphalt including the graded shoulder.
    const lane=pavedDistance(x,z);
    colors.push(1+path,green*(1-.42*woods),lane<6.84?lane-6:crop===1?2:crop===2?3:crop===3?4:.84);
    return id;
  }
  for (let j=0;j<=n;j++) for (let i=0;i<=n;i++) point(i*step,j*step);
  for (let j=0;j<n;j++) for (let i=0;i<n;i++) {
    const a=j*(n+1)+i,b=a+1,c=a+n+1,d=c+1;
    if (fine || (i && j && i<n-1 && j<n-1)) {
      indices.push(a,c,b,b,c,d);
      continue;
    }
    const x=i*step,z=j*step;
    const ring=[a];
    if (!i) ring.push(point(x,z+1),point(x,z+2));
    ring.push(c);
    if (j===n-1) ring.push(point(x+1,z+3),point(x+2,z+3));
    ring.push(d);
    if (i===n-1) ring.push(point(x+3,z+2),point(x+3,z+1));
    ring.push(b);
    if (!j) ring.push(point(x+2,z),point(x+1,z));
    const center=point(x+1,z+1);
    for (let k=0;k<ring.length;k++) indices.push(center,ring[k],ring[(k+1)%ring.length]);
  }
  const geo=new THREE.BufferGeometry();
  for (const [name,values,count] of [['position',positions,3],['normal',normals,3],['color',colors,3],['uv',uv,2]]) {
    geo.setAttribute(name,new THREE.Float32BufferAttribute(values,count));
  }
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export function streamTerrain(scene,core,floor) {
  const tiles=[];
  const shade=(x,z)=>core.geometry.attributes.color.getY((z+TERRAIN_HALF)*(2*TERRAIN_HALF+1)+x+TERRAIN_HALF);
  for (let x=-EXTENT;x<EXTENT;x+=TILE) for (let z=-EXTENT;z<EXTENT;z+=TILE) {
    if (Math.max(Math.abs(x+TILE/2),Math.abs(z+TILE/2))<TERRAIN_HALF) continue;
    tiles.push({x,z,mesh:null,base:null});
  }
  // One speculative upgrade per frame. Even after a teleport, the car
  // and chase camera must immediately have metre-accurate terrain.
  const distance=(a,b)=>Math.hypot(Math.max(0,Math.abs(a)-TILE/2),Math.max(0,Math.abs(b)-TILE/2));
  return (position,velocityX=0,velocityZ=0) => {
    let next=null, best=76;
    for (const tile of tiles) {
      const {x,z}=tile;
      const dx=position.x-x-TILE/2, dz=position.z-z-TILE/2;
      const d=distance(dx,dz);
      // Only the neighbourhood of the car owns GPU buffers. Retain a
      // safety band for rapid turns and for the chase camera behind it.
      if (d>354 && tile.mesh) {
        scene.remove(tile.mesh);
        if (tile.mesh.geometry!==tile.base) tile.mesh.geometry.dispose();
        tile.base.dispose();
        tile.mesh=tile.base=null;
      }
      if (!tile.mesh) {
        if (d>318) continue;
        tile.base=tileGeometry(floor,x,z,false,shade);
        tile.mesh=new THREE.Mesh(tile.base,core.material);
        tile.mesh.name='Hills_'+x+'_'+z;
        tile.mesh.receiveShadow=true;
        scene.add(tile.mesh);
      }
      const {mesh,base}=tile;
      mesh.visible=d<(scene.fog?.far ?? 280)+24;
      if (mesh.geometry!==base) {
        if (d>102) {
          mesh.geometry.dispose();
          mesh.geometry=base;
        }
      } else if (d<22) {
        mesh.geometry=tileGeometry(floor,x,z,true,shade);
      } else {
        const predicted=Math.min(d,distance(dx+.75*velocityX,dz+.75*velocityZ));
        if (d<100 && predicted<best) { best=predicted; next=tile; }
      }
    }
    if (next) next.mesh.geometry=tileGeometry(floor,next.x,next.z,true,shade);
  };
}
