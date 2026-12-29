import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
import * as THREE from '../vendor/three.module.js';
import { forestFloor, trailDistance, TILE } from '../src/forest-floor.js';
import { driveHeight } from '../src/pass.js';
import { INNER_BRIDGES, bridgeX, deckY } from '../src/inner-bridges.js';
import { WORLD_SIZE, PLAY_LIMIT } from '../src/terrain.js';

const hook = registerHooks({
  resolve(id, context, next) {
    return id === 'three'
      ? { url: new URL('../vendor/three.module.js',import.meta.url).href, shortCircuit: true }
      : next(id, context);
  }
});
const { obstacleIndex, streamTerrain, tileGeometry } = await import('../src/world.js');
hook.deregister();

const grid = new THREE.PlaneGeometry(180,180,180,180);
grid.rotateX(-Math.PI/2);
const pos = grid.attributes.position;
for (let i=0; i<pos.count; i++) pos.setY(i, 2+Math.sin(pos.getX(i)*.12)+Math.cos(pos.getZ(i)*.1));
grid.computeVertexNormals();
grid.setAttribute('color',new THREE.BufferAttribute(new Float32Array(pos.count*3).fill(1),3));
const floor = forestFloor(grid,180,[{x:-270,z:-78},{x:270,z:-78}]);
const at = (attribute,i)=>new THREE.Vector3().fromBufferAttribute(attribute,i);

test('all four centre seams retain height and smooth normals at both resolutions',()=>{
  for (const fine of [true,false]) {
    const seam = new Set();
    for (let x=-150;x<=90;x+=TILE) for (let z=-150;z<=90;z+=TILE) {
      if (Math.max(Math.abs(x+30),Math.abs(z+30))!==120) continue;
      const geo=tileGeometry(floor,x,z,fine,()=>1);
      const {position,normal}=geo.attributes;
      for(let i=0;i<position.count;i++) {
        const p=at(position,i);
        if(Math.max(Math.abs(p.x),Math.abs(p.z))!==90) continue;
        const index=(p.z+90)*181+p.x+90;
        seam.add(index);
        assert.ok(Math.abs(p.y-pos.getY(index))<1e-6);
        assert.ok(at(normal,i).distanceTo(at(grid.attributes.normal,index))<1e-6);
      }
      for(let i=0;i<geo.index.count;i+=3) {
        const [a,b,c]=[0,1,2].map(k=>at(position,geo.index.getX(i+k)));
        const p=a.clone().add(b).add(c).divideScalar(3);
        assert.ok(b.sub(a).cross(c.sub(a)).y>0);
        if(fine) assert.ok(Math.abs(floor.heightAt(p.x,p.z)-p.y)<1e-5);
      }
    }
    assert.equal(seam.size,720);
  }
});

test('riverbed stays underwater, driveHeight follows timber decks and approaches connect',()=>{
  // Synthetic straight channel at z=-78. Riverbed well clear of the bridge
  // corridors stays underwater and dry banks remain above wave peaks.
  for (const sign of [-1,1]) {
    for (const x of [97,105,115,125,135,145,175,190,195,220,253]) {
      assert.ok(floor.heightAt(sign*x,-78)<-.2);
      for (const z of [-72,-84]) assert.ok(floor.heightAt(sign*x,z)>.28);
    }
  }
  // On the bridge spans driveHeight returns the deck profile above wave height.
  for (const b of INNER_BRIDGES) {
    for (const t of [-8,-4,0,4,8]) for (const dx of [-1.5,0,1.5]) {
      const x=bridgeX(b,t)+dx, z=b.z+t;
      assert.equal(driveHeight(x,z,floor.heightAt),deckY(t));
      assert.ok(deckY(t)>1.1);
    }
    // A driven line over the approaches and bridge has no gaps or height jumps.
    let prev=driveHeight(bridgeX(b,-16),b.z-16,floor.heightAt);
    assert.ok(Number.isFinite(prev) && prev>0.2);
    for (let t=-16;t<=16.01;t+=0.25) {
      const x=bridgeX(b,t), z=b.z+t, h=driveHeight(x,z,floor.heightAt);
      assert.ok(Math.abs(h-prev)<0.12);
      assert.ok(trailDistance(x,z)<2.65);
      prev=h;
    }
  }
});

test('high-resolution tiles follow the driver and dispose on return',()=>{
  assert.equal(WORLD_SIZE,1000);
  assert.equal(PLAY_LIMIT,497.5);
  const scene=new THREE.Scene();
  const update=streamTerrain(scene,new THREE.Mesh(grid),floor);
  assert.equal(scene.children.length,0);
  update({x:0,z:0});
  assert.ok(scene.children.length>72 && scene.children.length<280);
  const fine=()=>scene.children.filter(m=>m.geometry.attributes.position.count===61*61);
  for (const x of [-497,497]) for (const z of [-497,497]) {
    update({x,z});
    assert.ok(fine().some(m=>m.geometry.boundingSphere.center.distanceTo(new THREE.Vector3(x,0,z))<45));
    let disposed=0;
    const count=fine().length;
    for (const m of fine()) m.geometry.addEventListener('dispose',()=>disposed++);
    update({x:0,z:0});
    assert.equal(disposed,count);
    assert.equal(fine().length,0);
    assert.ok(scene.children.length<200);
  }
});

test('collision index covers bucket boundaries, negative coordinates and oversized river circles',()=>{
  const items=[{x:-12,z:-13,radius:.4},{x:24,z:12,radius:5.4}];
  const query=obstacleIndex(items);
  for (const c of items) for (const sign of [-1,1]) {
    assert.ok(query(c.x+sign*(4+c.radius),c.z).includes(c));
  }
  assert.deepEqual(query(253,-253),[]);
});

test('continuous dirt route connects the old terminus, four districts and all four crossings',()=>{
  // Flood only the driveable centre strip, so touching shoulders do not count.
  const queue=[[-74,90]], seen=new Set();
  const key=(x,z)=>x+z*1024;
  seen.add(key(-74,90));
  for(let i=0;i<queue.length;i++) {
    const [x,z]=queue[i];
    for (const [a,b] of [[x-1,z],[x+1,z],[x,z-1],[x,z+1]]) {
      if(seen.has(key(a,b)) || trailDistance(a,b)>1.3) continue;
      queue.push([a,b]);
      seen.add(key(a,b));
    }
  }
  for (const [x,z] of [[-60,350],[360,160],[-360,160],[0,-330],
    [-360,-78],[360,-78],[-160,-78],[160,-78]]) {
    assert.ok(seen.has(key(x,z)), 'unreachable trail at '+[x,z]);
  }
});

test('houses sit level, farmland keeps a lane free, and the lake bed rises above the water at shore',async()=>{
  const {LAKE,lakeRadius,cropAt,VILLAGE}=await import('../src/regions.js');
  for(let x=-116;x<=-4;x+=4) for(let z=336;z<365;z+=3) {
    assert.equal(floor.heightAt(x,z),VILLAGE.level);
  }
  for(let z=113;z<=245;z++) {
    assert.equal(cropAt(360,z),0);
    assert.ok(trailDistance(360,z)<1.6);
  }
  assert.deepEqual([cropAt(400,140),cropAt(310,146),cropAt(400,210)],[1,2,3]);
  for(let i=0;i<384;i++) {
    const a=i*Math.PI/192;
    const h=r=>floor.heightAt(LAKE.x+LAKE.rx*Math.cos(a)*r,LAKE.z+LAKE.rz*Math.sin(a)*r);
    assert.ok(h(lakeRadius(a)-.07)<LAKE.level);
    assert.ok(h(lakeRadius(a)+.07)>LAKE.level);
  }
});

test('spatial index covers both ends of a long village fence',()=>{
  const box={minX:-85,maxX:-62,minZ:355,maxZ:356};
  const query=obstacleIndex([box]);
  for (const x of [-88,-60]) assert.deepEqual(query(x,354),[box]);
  assert.deepEqual(query(0,0),[]);
});

test('trail signs stay clear of the carriageway including both board ends',async()=>{
  const {SIGNS}=await import('../src/regions.js');
  for(const [x,z,yaw,label] of SIGNS) for(const offset of [-1.94,0,1.94]) {
    assert.ok(trailDistance(x+offset*Math.cos(yaw),z-offset*Math.sin(yaw))>3.35,label);
  }
});
