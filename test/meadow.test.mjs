import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { terrainMeshSampler } from '../src/terrain.js';
import * as THREE from '../vendor/three.module.js';

test('meadow roots follow both terrain triangles and the outer boundary', () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -1, 0, -1,  1, 2, -1,
    -1, 4,  1,  1, 8,  1
  ], 3));
  const y = terrainMeshSampler(geometry, 2);
  assert.equal(y(-.5, -.5), 1.5);
  assert.equal(y(0, 0), 3);
  assert.equal(y(.5, .5), 5.5);
  assert.equal(y(1, 1), 8);
});

test('grass lighting follows the interpolated ground normals across the mesh diagonal', () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    -1, 0, -1,  1, 2, -1,
    -1, 4,  1,  1, 8,  1
  ], 3));
  geometry.setIndex([0, 2, 1, 1, 2, 3]);
  geometry.computeVertexNormals();
  const sample = terrainMeshSampler(geometry, 2);
  const n = new THREE.Vector3();
  const vertex = i => new THREE.Vector3().fromBufferAttribute(geometry.attributes.normal, i);
  for (const [x, z, weights] of [
    [-1, -1, [1,0,0,0]], [-.5, -.75, [.625,.25,.125,0]],
    [0, 0, [0,.5,.5,0]], [.75, .5, [0,.25,.125,.625]], [1, 1, [0,0,0,1]]
  ]) {
    const expected = new THREE.Vector3();
    weights.forEach((weight, i) => expected.addScaledVector(vertex(i), weight));
    assert.equal(sample(x, z, n), sample(x, z));
    assert.ok(n.distanceTo(expected.normalize()) < 1e-6);
    // The instance buffer only stores XZ, recovering positive Y in the shader.
    assert.ok(Math.abs(Math.sqrt(1 - n.x*n.x - n.z*n.z) - n.y) < 1e-6);
  }
});

test('Blender meadow export contains a rooted Y-up tuft and two PNG masks', () => {
  const load = file => readFileSync(new URL('../assets/environment/meadow/' + file, import.meta.url));
  const glb = load('blade.glb');
  assert.equal(glb.toString('ascii', 0, 4), 'glTF');
  const model = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  const node = model.nodes.find(obj => obj.name === 'MeadowBlade');
  const primitive = model.meshes[node.mesh].primitives[0];
  const pos = model.accessors[primitive.attributes.POSITION];
  assert.ok(Math.abs(pos.min[1]) < .05 && pos.max[1] > .3 && pos.max[1] < .8);
  assert.ok(pos.count < 128);
  for (const file of ['height.png', 'flower.png']) {
    assert.equal(load(file).subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  }
});

test('meadow field and profile provide the Blender lighting and wind inputs', () => {
  const load = file => readFileSync(new URL('../assets/environment/meadow/' + file, import.meta.url));
  const field = load('field.png');
  assert.equal(field.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(field.readUInt32BE(16), 256);
  assert.equal(field.readUInt32BE(20), 256);
  const profile = JSON.parse(load('profile.json'));
  assert.ok(profile.period > 0);
  for (const key of ['low', 'high', 'shade', 'gust']) {
    assert.equal(profile[key].length, 3);
    assert.ok(profile[key].every(Number.isFinite));
  }
  for (const key of ['speed', 'strength', 'flutter', 'flutterSpeed', 'amplitude']) {
    assert.ok(Number.isFinite(profile[key]));
  }
});
