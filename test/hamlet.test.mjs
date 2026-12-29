import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const file = readFileSync(new URL('../assets/environment/hamlet.glb', import.meta.url));
const jsonLength = file.readUInt32LE(12);
const gltf = JSON.parse(file.toString('utf8',20,20+jsonLength));
const binStart = 20 + jsonLength + 8;

function accessorReader(index) {
  const accessor = gltf.accessors[index];
  const view = gltf.bufferViews[accessor.bufferView];
  const size = {5121:1,5123:2,5125:4,5126:4}[accessor.componentType];
  const readAt = {5121:'readUInt8',5123:'readUInt16LE',5125:'readUInt32LE',5126:'readFloatLE'}[accessor.componentType];
  assert.ok(size && readAt, `unsupported componentType ${accessor.componentType}`);
  const stride = view.byteStride || size * (accessor.type === 'VEC4' ? 4 : accessor.type === 'VEC3' ? 3 : 1);
  const base = binStart + (view.byteOffset || 0) + (accessor.byteOffset || 0);
  return (i, component = 0) => file[readAt](base + i * stride + component * size);
}
const houses = ['Bakery','Inn','Lodge'];
const expected = [...houses.flatMap(name => [name,name+'Far',name+'Light']),'Belfry','BelfryLight'];

const partCache = new Map();
function part(name) {
  if (partCache.has(name)) return partCache.get(name);
  const node = gltf.nodes.find(node => node.name === name);
  assert.ok(node, name);
  assert.ok(!node.rotation && !node.scale, `${name} has no rotation/scale`);
  const mesh = gltf.meshes[node.mesh];
  assert.equal(mesh.primitives.length,1,name);
  const [{attributes,indices}] = mesh.primitives;
  assert.ok(indices !== undefined, `${name} indices`);
  const position = gltf.accessors[attributes.POSITION];
  assert.ok(attributes.COLOR_0 !== undefined,name);
  assert.equal(gltf.accessors[attributes.COLOR_0].count,position.count,name);
  const indexAccessor = gltf.accessors[indices];
  assert.ok([5121,5123,5125].includes(indexAccessor.componentType) && !indexAccessor.normalized, `${name} unsigned index type`);
  const indexCount = indexAccessor.count;
  assert.equal(indexCount % 3,0,name);
  assert.ok(indexCount > 0,`${name} non-empty indices`);
  const readIndex = accessorReader(indices);
  for (let i = 0; i < indexCount; i++) {
    assert.ok(readIndex(i) < position.count,`${name} index in range`);
  }
  let colorSpread = 0;
  if (name.endsWith('Light')) {
    const colorAccessor = gltf.accessors[attributes.COLOR_0];
    assert.ok([5121,5123,5126].includes(colorAccessor.componentType), `${name} color componentType`);
    const scale = colorAccessor.componentType === 5126 ? 1 : colorAccessor.componentType === 5123 ? 1/65535 : 1/255;
    const readColor = accessorReader(attributes.COLOR_0);
    let minLum = Infinity, maxLum = -Infinity;
    for (let i = 0; i < position.count; i++) {
      const lum = (readColor(i,0) * .2126 + readColor(i,1) * .7152 + readColor(i,2) * .0722) * scale;
      minLum = Math.min(minLum,lum);
      maxLum = Math.max(maxLum,lum);
    }
    colorSpread = maxLum - minLum;
  }
  const result = {min:position.min,max:position.max,triangles:indexCount/3,colorSpread};
  partCache.set(name,result);
  return result;
}

test('hamlet exports 11 unique, clean mesh nodes with vertex colors and indices',()=>{
  const names = gltf.nodes.map(node => node.name);
  assert.equal(names.length,11);
  assert.equal(new Set(names).size,11);
  assert.deepEqual([...names].sort(),[...expected].sort());
  for (const name of expected) part(name);
});

test('hamlet meshes share local ground and keep glowing panes inside the roofline',()=>{
  for (const name of [...houses,'Belfry']) {
    const building = part(name), glass = part(name+'Light');
    assert.ok(building.min[1] <= 0 && building.min[1] > -.6,name);
    assert.ok(glass.min[1] > 0 && glass.max[1] < building.max[1],name);
    for (const i of [0,2]) {
      assert.ok(glass.min[i] >= building.min[i] && glass.max[i] <= building.max[i],name);
    }
    if (houses.includes(name)) assert.ok(building.max[2] > -building.min[2],`${name} faces +Z`);
    assert.ok(glass.colorSpread > .2,`${name} window light keeps varied vertex colors`);
  }
});

test('distant houses preserve eaves, ridge height and reduce opaque triangle counts',()=>{
  for (const name of houses) {
    const near = part(name), far = part(name+'Far');
    assert.ok(far.triangles < near.triangles*.2,name);
    assert.ok(far.min[1] <= 0 && far.min[1] > -.6,`${name}Far ground foundation`);
    assert.ok(Math.abs(near.max[1]-far.max[1]) < .2,`${name} ridge/chimney height`);
    for (const i of [0,2]) {
      assert.ok(Math.abs(near.min[i]-far.min[i]) < .35,name);
      assert.ok(Math.abs(near.max[i]-far.max[i]) < .35,name);
    }
  }
});
