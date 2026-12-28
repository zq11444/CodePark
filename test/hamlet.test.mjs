import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const file = readFileSync(new URL('../assets/environment/hamlet.glb', import.meta.url));
const gltf = JSON.parse(file.toString('utf8',20,20+file.readUInt32LE(12)));
function part(name) {
  const node = gltf.nodes.find(node => node.name === name);
  assert.ok(node, name);
  const mesh = gltf.meshes[node.mesh];
  assert.equal(mesh.primitives.length,1,name);
  const [{attributes,indices}] = mesh.primitives;
  const position = gltf.accessors[attributes.POSITION];
  assert.equal(gltf.accessors[attributes.COLOR_0].count,position.count,name);
  return {min:position.min,max:position.max,triangles:gltf.accessors[indices].count/3};
}

test('hamlet meshes share local ground and keep glowing panes inside the roofline',()=>{
  for (const name of ['Bakery','Inn','Lodge','Belfry']) {
    const building = part(name), glass = part(name+'Light');
    assert.ok(building.min[1] <= 0 && building.min[1] > -.6,name);
    assert.ok(glass.min[1] > 0 && glass.max[1] < building.max[1],name);
    for (const i of [0,2]) {
      assert.ok(glass.min[i] >= building.min[i] && glass.max[i] <= building.max[i],name);
    }
  }
});

test('distant houses preserve eaves and reduce opaque triangle counts',()=>{
  for (const name of ['Bakery','Inn','Lodge']) {
    const near = part(name), far = part(name+'Far');
    assert.ok(far.triangles < near.triangles*.2,name);
    for (const i of [0,2]) {
      assert.ok(Math.abs(near.min[i]-far.min[i]) < .35,name);
      assert.ok(Math.abs(near.max[i]-far.max[i]) < .35,name);
    }
  }
});
