import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';
import { VEHICLES, buildFleetVehicle } from '../src/vehicles.js';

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
