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
