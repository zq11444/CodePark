import { test } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// Resolve the same Three.js import map used by the browser.
const three = new URL('../vendor/three.module.js',import.meta.url).href;
register('data:text/javascript,' + encodeURIComponent(`
  export function resolve(name, ctx, next) {
    return next(name === 'three' ? '${three}' : name, ctx);
  }
`));
const { woodlandSites } = await import('../src/woodland.js');

const anchors = [{x:14,z:13,kind:'rock'}, {x:-22,z:14,pivot:{},scale:1.3}];
const edge = Array.from({length:40},(_,i)=>({x:89,z:i*4-80}));
const slope = (x,z) => .06*x - .14*z;
function plant(allowed) {
  let seed = 0xb10b5;
  const rand = () => (seed = (Math.imul(seed,1664525)+1013904223) >>> 0) / 4294967296;
  return woodlandSites(anchors,edge,slope,allowed,rand);
}

test('woodland sites are deterministic, grounded and clear of reserved spaces', () => {
  const allowed = (x,z,r) => Math.abs(z) > 12+r;
  const sites = plant(allowed);
  assert.deepEqual(sites,plant(allowed));
  assert.deepEqual(plant(()=>false),{shrubs:[],ferns:[],mushrooms:[]});
  for (const [kind,group] of Object.entries(sites)) {
    assert.ok(group.length);
    for (const {x,y,z,scale} of group) {
      const r = scale*(kind === 'shrubs' ? 1.05 : .78);
      assert.ok(allowed(x,z,r));
      assert.ok(Math.max(Math.abs(x),Math.abs(z))+r < 90);
      assert.equal(y,slope(x,z));
    }
  }
});

test('plants cluster by foliage and rocks and skip other collision markers', () => {
  const sites = plant(()=>true);
  for (const t of anchors) {
    assert.ok(sites.shrubs.some(s=>Math.hypot(s.x-t.x,s.z-t.z)<3));
  }
  for (const m of sites.mushrooms) {
    assert.ok(sites.ferns.some(f=>Math.hypot(m.x-f.x,m.z-f.z)<.52));
  }
  const empty = woodlandSites([{kind:'river',x:4,z:12}],[],slope,()=>true,Math.random);
  assert.deepEqual(empty,{shrubs:[],ferns:[],mushrooms:[]});
});
