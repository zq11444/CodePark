import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { project, distance, bearing, viewOrigin, cardPosition, CAMP_CENTER } from '../src/atlas.js';
import { VILLAGE, LAKE } from '../src/regions.js';
import { WORLD_SIZE, PLAY_LIMIT } from '../src/terrain.js';
import { TIMELINE_NODES } from '../src/projects.js';

const start = {x:0,z:0};

test('the driving HUD leaves the map shortcut in the guide and M does not mute audio', () => {
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
  const mini=html.match(/id="openMap"[^>]*>([\s\S]*?)<\/button>/)[1];
  const guide=html.match(/id="guide"[^>]*>([\s\S]*?)<\/section>/)[1];
  assert.doesNotMatch(mini, /<kbd|map-tab/);
  assert.match(guide,/地图\s*<kbd>M<\/kbd>/);
  assert.match(main,/e\.code === 'KeyM'[^{}]*\{\s*if \(!e\.repeat\) atlas\.toggle\(\)/);
  assert.match(main,/e\.code === 'KeyV'[^{}]*\{\s*audio\.toggleMute\(\)/);
});

test('map follows the starting camera, with the village ahead and lake behind', () => {
  assert.deepEqual(project(start), [.5,.5]);
  assert.ok(project(VILLAGE)[1]<.5);
  assert.ok(project(LAKE)[1]>.5);
  for (const x of [-PLAY_LIMIT,PLAY_LIMIT]) {
    for (const z of [-PLAY_LIMIT,PLAY_LIMIT]) {
      const coords = project({x,z});
      for (const [i,n] of viewOrigin(coords,8).entries()) {
        assert.ok(n<=0 && n+8>=1);
        assert.ok(n+coords[i]*8>=0 && n+coords[i]*8<=1);
      }
    }
  }
});

test('the destination arrow accounts for steering, and distances are in metres', () => {
  assert.equal(distance(start,{x:30,z:40}),50);
  assert.equal(bearing(start,{x:0,z:50},0),0);
  assert.equal(bearing(start,{x:-10,z:0},0),Math.PI/2);
  assert.equal(bearing(start,{x:10,z:0},Math.PI/2),0);
  assert.equal(distance(start,{x:WORLD_SIZE/2,z:0}),500);
});

test('camp view keeps all three stops in bounds and the field guide has a baked base map', () => {
  const offset=viewOrigin(project(CAMP_CENTER),8);
  for(const p of [...TIMELINE_NODES,start]) {
    assert.ok(project(p).every((v,i)=>v*8+offset[i]>.08 && v*8+offset[i]<.92));
  }
  const atlas = readFileSync(new URL('../assets/atlas.webp',import.meta.url));
  assert.equal(atlas.toString('ascii',8,12),'WEBP');
});

test('a wide sheet centers the square artwork and clamps both edges when enlarged', () => {
  assert.deepEqual(viewOrigin([0.5,0.5],1,1.5),[0.25,0]);
  assert.deepEqual(viewOrigin([0,0],4,1.5),[0,0]);
  assert.deepEqual(viewOrigin([1,1],4,1.5),[-2.5,-3]);
  const point = project(CAMP_CENTER);
  const origin = viewOrigin(point,8,1.5);
  assert.deepEqual(origin.map((n,i) => n+8*point[i]),[.75,.5]);
});

test('place cards favor the largest usable side and stay inside the paper', () => {
  const card = {width:194,height:140};
  for (const [width,height,x,y,side] of [
    [980,650,100,340,'right'], [980,650,900,315,'left'],
    [350,445,180,50,'bottom'], [350,445,25,400,'top'],
    [350,445,320,400,'top'], [350,445,177,220,'bottom']
  ]) {
    const rect = {left:x-33,right:x+33,top:y-16,bottom:y+16};
    const pos = cardPosition(rect,card,{width,height});
    assert.equal(pos.side,side);
    assert.ok(pos.x>=8 && pos.x+card.width<=width-8);
    assert.ok(pos.y>=8 && pos.y+card.height<=height-8);
    assert.ok(pos.x>rect.right || pos.x+card.width<rect.left ||
      pos.y>rect.bottom || pos.y+card.height<rect.top);
  }
});
