import { registerHooks } from 'node:module';
import { detailUpdater, forestDetailRange } from '../src/forest-detail.js';
import { PLAY_LIMIT } from '../src/terrain.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';

const bytes = readFileSync(new URL('../assets/environment/orchard.glb', import.meta.url));
const jsonEnd = 20 + bytes.readUInt32LE(12);
const gltf = JSON.parse(bytes.toString('utf8', 20, jsonEnd));

test('orchard exports rooted tree variants with matching distant crowns', () => {
  assert.equal(bytes.toString('ascii', 0, 4), 'glTF');
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.nodes.length >= 3);
  for (const node of gltf.nodes) {
    assert.match(node.name, /^Orchard_Tree_/);
    const clusters = JSON.parse(node.extras.clusters);
    assert.ok(clusters.length > 0);
    for (const c of clusters) {
      assert.ok(c.length === 8 && c.every(Number.isFinite));
      assert.ok(c[1] > 0 && c[3] > 0 && c[4] > 0);
    }
    const { primitives } = gltf.meshes[node.mesh];
    assert.equal(primitives.length, 1);
    const attrs = primitives[0].attributes;
    const pos = gltf.accessors[attrs.POSITION];
    assert.ok(pos.min[1] <= .01 && pos.max[1] > 2);
    for (const key of ['COLOR_0','NORMAL','_LEAF']) {
      assert.equal(gltf.accessors[attrs[key]].count, pos.count);
    }
    const mask = gltf.accessors[attrs._LEAF];
    const view = gltf.bufferViews[mask.bufferView];
    assert.equal(mask.componentType, 5126);
    const offset = jsonEnd + 8 + (view.byteOffset || 0) + (mask.byteOffset || 0);
    const values = Array.from({length: mask.count}, (_,i) =>
      bytes.readFloatLE(offset + i * (view.byteStride || 4)));
    assert.deepEqual(new Set(values), new Set([0,1]));
  }
});

test('distant orchard uses closed 3D lobes and a trunk with depth, without billboard attributes',async()=>{
  const hook=registerHooks({
    resolve(id,context,next) {
      return id==='three'
        ? {url:new URL('../vendor/three.module.js',import.meta.url).href,shortCircuit:true}
        : next(id,context);
    }
  });
  try {
    const {groveGeometry}=await import('../src/orchard.js');
    for(const node of gltf.nodes) {
      const lobes=JSON.parse(node.extras.clusters);
      const geo=groveGeometry(lobes);
      const {position,normal,color,brushOffset}=geo.attributes;
      assert.equal(brushOffset,undefined);
      assert.equal(position.count,normal.count);
      assert.equal(position.count,color.count);
      const edges=new Map();
      for(let i=0;i<lobes.length*60;i+=3) {
        for(let j=0;j<3;j++) {
          const a=geo.index.getX(i+j),b=geo.index.getX(i+(j+1)%3);
          const key=Math.min(a,b)+','+Math.max(a,b);
          edges.set(key,(edges.get(key)||0)+1);
        }
      }
      for(const count of edges.values()) assert.equal(count,2);
      const trunk=position.count-12;
      assert.ok(position.getY(trunk)<0);
      assert.ok(position.getZ(trunk+2)>0 && position.getZ(trunk+8)<0);
      geo.dispose();
    }
  } finally {
    hook.deregister();
  }
});

for (const coarse of [false, true]) {
  test(`forest detail streams outside the visible blend on ${coarse ? 'touch' : 'desktop'}`, () => {
    const range = forestDetailRange(coarse);
    assert.ok(range.inner > 0 && range.outer > range.inner);
    assert.ok(range.limit > PLAY_LIMIT + range.outer);
    const tree = { x: 90, z: 0, active: false };
    const changes = [];
    let distance;
    const update = detailUpdater([{candidates: [tree]}], range, () => changes.push(distance));
    // Traverse both directions, including sub-stride motion at the old threshold.
    assert.ok(range.inner>=32 && range.outer>=49);
    const approach = Array.from({length: (range.outer+2)*10+1}, (_,i) => range.outer+6-i*.1);
    for (distance of [...approach, ...approach.reverse()]) {
      update({x: tree.x-distance, z: 0});
      if (distance <= range.outer) assert.ok(tree.active);
    }
    assert.equal(changes.length, 2);
    assert.ok(changes.every(d => d > range.outer));
    assert.equal(tree.active, false);
  });
}

test('dense forest detail has no order-based cap and clears on reset', () => {
  const candidates = Array.from({length: 40}, (_,i) => ({x: PLAY_LIMIT+i*.05, z: PLAY_LIMIT, active: false}));
  const sizes = [];
  const update = detailUpdater([{candidates}], forestDetailRange(false), group => {
    sizes.push(group.candidates.filter(tree => tree.active).length);
  });
  update({x: PLAY_LIMIT, z: PLAY_LIMIT});
  update({x: 0, z: 0});
  assert.deepEqual(sizes, [40, 0]);
});
