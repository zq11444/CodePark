import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BRIDGES, TUNNEL, deckProfile, driveHeight, passDistance, passLine, roadbed } from '../src/pass.js';
import { PLAY_LIMIT } from '../src/terrain.js';
import { districtRoad } from '../src/regions.js';
import { trailDistance } from '../src/forest-floor.js';

test('deck follows plank segments and lands on both banks without filling the channel',()=>{
  for(const {x,z} of BRIDGES) {
    const floor=(u,v)=>roadbed(u,v,-.95);
    assert.equal(floor(x,z),-.95);
    for(const side of [-1,1]) {
      assert.equal(floor(x,z+side*16),deckProfile(16));
      for(let i=0;i<16;i++) {
        const h=driveHeight(x+side*3,z+side*(i+.5),floor);
        assert.ok(Math.abs(h-(deckProfile(i)+deckProfile(i+1))/2)<1e-6);
      }
      assert.equal(driveHeight(x+side*5,z,floor),floor(x+side*5,z));
    }
  }
});

test('tunnel carriageway remains level across the cut and the approach climbs gradually',()=>{
  const {x,z,half,level}=TUNNEL;
  for(let i=-half;i<=half;i++) {
    for(const k of [-4,0,4]) assert.equal(roadbed(x+k,z+i,6),level);
    assert.ok(roadbed(x+15,z+i,6)>level+1);
  }
  const floor=(u,v)=>roadbed(u,v,8);
  for(let t=-61;t>z+half;t--) assert.ok(Math.abs(floor(x,t)-floor(x,t-1))<.22);
});

test('switchbacks remain inside the world, keep a clear roadbed and rejoin the lake circuit',()=>{
  assert.ok(passLine.at(-1).s>800);
  const end=passLine.at(-1);
  assert.ok(districtRoad(end.x,end.z)<1);
  for(const [i,p] of passLine.entries()) {
    assert.ok(Math.max(Math.abs(p.x),Math.abs(p.z))<PLAY_LIMIT-8);
    assert.ok(trailDistance(p.x,p.z)<1e-6);
    if(!i) continue;
    const a=passLine[i-1],ds=p.s-a.s;
    assert.ok(Math.abs(p.y-a.y)<.23*ds);
    for(const side of [-1,0,1]) {
      const x=(a.x+p.x)/2+side*3*(p.z-a.z)/ds;
      const z=(a.z+p.z)/2-side*3*(p.x-a.x)/ds;
      assert.ok(Math.abs(passDistance(x,z)-Math.abs(side)*3)<1e-6);
      assert.ok(Math.abs(roadbed(x,z,0)-(a.y+p.y)/2)<1e-6);
    }
  }
});
