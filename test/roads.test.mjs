import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as THREE from '../vendor/three.module.js';
import { createTerrainField, terrainMeshSampler } from '../src/terrain.js';
import { TIMELINE_NODES } from '../src/projects.js';
import { VEHICLES } from '../src/vehicles.js';

// Match the browser import map. Only the canvas paint operations are stubbed;
// terrain, road planning, geometry, placement and sampling use production code.
const hook = registerHooks({
  resolve(id, context, next) {
    return id === 'three'
      ? { url: new URL('../vendor/three.module.js', import.meta.url).href, shortCircuit: true }
      : next(id, context);
  }
});
const env = await import('../src/env.js');
hook.deregister();
const scene = new THREE.Scene();
const paint = new Proxy({
  getImageData: () => ({ data: [] }),
  createLinearGradient: () => ({ addColorStop() {} }),
  createRadialGradient: () => ({ addColorStop() {} })
}, { get: (target, key) => target[key] ?? (() => {}) });
globalThis.document = { createElement: () => ({ getContext: () => paint }) };
globalThis.matchMedia = () => ({ matches: false });
try {
  env.buildEnvironment({ scene, trees: [], obstacles: [], lampPosts: [],
    registerStaticPedestal() {}, syncObstacleBox() {} });
} finally {
  delete globalThis.document;
  delete globalThis.matchMedia;
}
scene.updateMatrixWorld();
const mesh = name => scene.getObjectByName(name);
const main = mesh('MainRoad_Ribbon'), gravel = mesh('GravelRoad_Ribbon');
const terrain = mesh('Terrain_Heightfield');
const ground = terrainMeshSampler(terrain.geometry, env.GROUND_SIZE);

test('roadbed height and width interpolate between samples', () => {
  const field = createTerrainField({ roads: [{ samples: [
    { x: 0, z: 0, y: 0, halfWidth: 1 }, { x: 6, z: 8, y: 1, halfWidth: 2 }
  ] }] });
  assert.equal(field.heightAt(3, 4), 0.5);
  assert.equal(field.roadInfoAt(3, 4).sample.halfWidth, 1.5);
  assert.ok(Math.abs(field.heightAt(3.001, 4) - field.heightAt(2.999, 4)) < 0.001);
});

test('both roads and markings face up and clear the entire underlying surface', () => {
  for (const object of [main, gravel, mesh('MainRoad_Markings'), mesh('MainRoad_StartMarking')]) {
    const { index, attributes: { position } } = object.geometry;
    const below = object === main || object === gravel ? ground : env.getTerrainHeightAt;
    const vertex = i => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i) : i)
      .applyMatrix4(object.matrixWorld);
    const point = new THREE.Vector3();
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
      const where = object.name + ' triangle ' + i / 3;
      assert.ok(THREE.Triangle.getNormal(a, b, c, point).y > 0, where);
      for (let u = 0; u <= 4; u++) {
        for (let v = 0; v <= 4 - u; v++) {
          point.copy(a).multiplyScalar(1 - (u + v) / 4).addScaledVector(b, u / 4).addScaledVector(c, v / 4);
          assert.ok(point.y > below(point.x, point.z), where);
        }
      }
    }
  }
});

test('the start circle and road have a single continuous driving surface', () => {
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  // Probe the middle and both edges, avoiding rays exactly on a triangle seam.
  for (const x of [-3.01, 0.12, 2.98]) {
    let previous;
    for (let i = -40; i <= 77; i++) {
      const z = i * 0.1037;
      ray.ray.origin.set(x, 6, z);
      const hits = ray.intersectObject(main, false);
      assert.equal(hits.length, 1, 'gap or overlap at ' + [x, z]);
      const y = hits[0].point.y;
      assert.ok(Math.abs(env.getTerrainHeightAt(x, z) - y) < 1e-5);
      if (previous !== undefined) assert.ok(Math.abs(y - previous) < 0.005);
      previous = y;
    }
  }
  assert.ok(env.isOnStartPad(5.3, 0) && env.isOnStartPad(-5.3, 0));
  assert.ok(!env.isOnStartPad(6.9, 0) && !env.isOnStartPad(-6.9, 0));
});

test('the start edge stripe closes behind the car and meets both main road lines', () => {
  const pos = mesh('MainRoad_Markings').geometry.attributes.position;
  const counts = new Map();
  for (let i = 0; i < pos.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(pos, i);
    if (p.z > 7.05 || Math.abs(p.x) > 7) continue;
    const key = p.toArray().map(v => Math.round(v * 1e5)).join(',');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // Each corner is shared by three triangles of two consecutive stripe quads.
  assert.ok(counts.size > 0);
  for (const [key, count] of counts) assert.equal(count, 3, 'broken edge stripe at ' + key);
});

test('gravel entrance shares consecutive main shoulder vertices without an overlapping ribbon', () => {
  const a = main.geometry.attributes.position, b = gravel.geometry.attributes.position;
  const cols = main.userData.columns;
  const vertex = (p, i) => new THREE.Vector3().fromBufferAttribute(p, i);
  let start = cols - 1;
  while (start < a.count && !vertex(a, start).equals(vertex(b, 0))) start += cols;
  assert.ok(start < a.count);
  for (let i = 0; i < gravel.userData.columns; i++) {
    assert.deepEqual(vertex(a, start - i * cols), vertex(b, i));
  }
  for (const [x, z] of env.gravelRoadSamples.slice(1)) {
    assert.equal(env.getRoadInfoAt(x, z).kind, 'gravel');
  }
});

test('wheel heights match independent vertical ray hits on asphalt, gravel and pads', () => {
  const surfaces = [terrain, main, gravel, mesh('MainRoad_EndPad'),
    mesh('ReservedGaragePad')];
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  for (const path of [env.roadSamples, env.gravelRoadSamples]) {
    for (const i of [0, 4, 7, 8, 11, 24, 46, Math.floor(path.length * 0.88), path.length - 1]) {
      const [x, z] = path[i];
      const [ax, az] = path[Math.max(0, i - 1)], [bx, bz] = path[Math.min(path.length - 1, i + 1)];
      const heading = Math.atan2(bx - ax, bz - az);
      for (const [lx, lz] of VEHICLES[0].wheelOffsets) {
        const wx = x + lx * Math.cos(heading) + lz * Math.sin(heading);
        const wz = z - lx * Math.sin(heading) + lz * Math.cos(heading);
        ray.ray.origin.set(wx, 8, wz);
        const hit = ray.intersectObjects(surfaces, false)[0];
        assert.ok(Math.abs(hit.point.y - env.getTerrainHeightAt(wx, wz)) < 1e-5);
      }
    }
  }
});

test('parking bays stay below their markings and the turnaround stays clear of grass', () => {
  for (const node of TIMELINE_NODES) {
    for (let x = -3.6; x <= 3.6; x += 0.1) {
      for (let z = -3; z <= 3; z += 0.1) {
        assert.ok(env.getTerrainHeightAt(node.x + x, node.z + z) < 0.0475);
      }
    }
  }
  const [x, z] = env.roadSamples.at(-1);
  assert.ok(env.isInExcludedArea(x + 5, z));
});
