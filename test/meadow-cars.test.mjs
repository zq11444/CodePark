import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';
import { VEHICLES, buildFleetVehicle, buildRedSUVGLTF, buildVehicle } from '../src/vehicles.js';

const hook = registerHooks({
  resolve(id, context, next) {
    return id === 'three'
      ? { url: new URL('../vendor/three.module.js', import.meta.url).href, shortCircuit: true }
      : next(id, context);
  }
});
const { GLTFLoader } = await import('../vendor/examples/jsm/loaders/GLTFLoader.js');
hook.deregister();
const bytes = readFileSync(new URL('../assets/vehicles/meadow-cars.glb', import.meta.url));
const { scene } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');

for (const spec of VEHICLES.filter(s => s.id !== 'redSUV')) {
  test(spec.id + ' uses the original axles, independent suspension and paired lamps', () => {
    const v = buildFleetVehicle(scene, spec, THREE);
    assert.equal(v.root.userData.assetType, 'glb');
    assert.equal(v.wheels.length, 4);
    assert.equal(v.frontPivots.length, 2);
    v.bodyGroup.rotation.x = .12;
    v.wheels.forEach((pivot, i) => {
      const [x, z] = spec.wheelOffsets[i];
      assert.deepEqual(pivot.position.toArray(), [x, spec.wheelRadius, z]);
      assert.equal(v.frontPivots.includes(pivot), z > 0);
      assert.equal(pivot.parent, v.root);
      assert.equal(v.spinners[i].parent, pivot);
      assert.equal(v.spinners[i].geometry, v.spinners[0].geometry);
      assert.ok(Math.abs(new THREE.Box3().setFromObject(pivot).min.y) < 1e-6);
    });
    for (const [pair, mat, direction] of [[v.headlights, v.headMat, 1], [v.taillights, v.tailMat, -1]]) {
      assert.equal(pair.length, 2);
      assert.equal(pair[0].position.x, -pair[1].position.x);
      for (const lamp of pair) {
        assert.equal(lamp.parent, v.bodyGroup);
        assert.equal(lamp.material, mat);
        assert.ok(Math.abs(direction * lamp.position.z - spec.length / 2) < .1);
      }
    }
    const copy = buildFleetVehicle(scene, spec, THREE);
    assert.notEqual(v.headMat, copy.headMat);
    assert.notEqual(v.tailMat, copy.tailMat);
    assert.equal(v.spinners[0].geometry, copy.spinners[0].geometry);
    v.dispose();
    copy.dispose();
  });
}

test('incomplete vehicle kit allows procedural fallback', () => {
  assert.equal(buildFleetVehicle(new THREE.Group(), VEHICLES[0], THREE), null);
});

function watchDisposal(root) {
  const counts = new Map();
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    for (const resource of [mesh.geometry, mesh.material].flat()) {
      if (counts.has(resource)) continue;
      counts.set(resource, 0);
      resource.addEventListener('dispose', () => counts.set(resource, counts.get(resource) + 1));
    }
  });
  return counts;
}

test('switching out the red SUV releases cloned materials but keeps template geometry', async () => {
  const bytes = readFileSync(new URL('../assets/vehicles/car_red_suv.glb', import.meta.url));
  // Node has no browser image decoder. Keep a shared texture to test its lifetime.
  const paint = new THREE.Texture();
  const loader = new GLTFLoader();
  loader.register(() => ({ name: 'testTexture', loadTexture: async () => paint }));
  const glb = await loader.parseAsync(Uint8Array.from(bytes).buffer, '');
  const template = glb.scene.getObjectByName('Car_Root');
  const shared = watchDisposal(template);
  const car = buildRedSUVGLTF(template, VEHICLES.find(v => v.id === 'redSUV'));
  const instance = watchDisposal(car.root);
  paint.addEventListener('dispose', () => assert.fail('released shared paint'));
  car.dispose();
  for (const [resource, count] of instance) {
    assert.equal(count, resource.isMaterial ? 1 : 0);
  }
  for (const count of shared.values()) assert.equal(count, 0);
});

test('procedural fallback releases its geometry and materials once, excluding later attachments', () => {
  const car = buildVehicle(VEHICLES[0], THREE);
  const owned = watchDisposal(car.root);
  const shadow = new THREE.Mesh();
  const external = watchDisposal(shadow);
  car.root.add(shadow);
  car.dispose();
  for (const count of owned.values()) assert.equal(count, 1);
  for (const count of external.values()) assert.equal(count, 0);
});
