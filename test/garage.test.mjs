import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';
import { collisionFromSpec, VEHICLES } from '../src/vehicles.js';

const hook = registerHooks({
  resolve(id, context, next) {
    return id === 'three'
      ? { url: new URL('../vendor/three.module.js', import.meta.url).href, shortCircuit: true }
      : next(id, context);
  }
});
const { GLTFLoader } = await import('../vendor/examples/jsm/loaders/GLTFLoader.js');
const { buildGarage, GARAGE_X, GARAGE_Z, GARAGE_PAD_HALF_W, GARAGE_PAD_HALF_D } =
  await import('../src/showcase.js');
const { mountGarageModel } = await import('../src/garage-model.js');
hook.deregister();

const bytes = readFileSync(new URL('../assets/environment/codepark-garage.glb', import.meta.url));
const { scene: model } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
const boxes = [];
const scene = new THREE.Scene();
const ctx = {
  scene, garageModel: { scene: model, texture: null },
  registerStaticBox(x0,z0,x1,z1,kind) { boxes.push({ x0, z0, x1, z1, kind }); },
  makeStaticContactShadow() {}
};
const garage = buildGarage(ctx);
scene.updateMatrixWorld(true);
const get = key => scene.getObjectByName('Garage_' + key);

test('garage floor and painted bay fit the existing site without a texture', () => {
  assert.equal(scene.getObjectByName('CodePark_Garage'), model);
  const b = new THREE.Box3().setFromObject(get('Floor'), true);
  assert.ok(Math.abs(b.min.x - GARAGE_X + GARAGE_PAD_HALF_W) < .0001);
  assert.ok(Math.abs(b.max.z - GARAGE_Z - GARAGE_PAD_HALF_D) < .0001);
  assert.ok(get('Floor').geometry.attributes.uv);
  const paint = new THREE.Box3().setFromObject(get('Paint'), true);
  assert.ok(paint.min.y >= b.max.y && paint.max.y > b.max.y);
  assert.ok(get('Canopy').castShadow);
  assert.ok(new THREE.Box3().setFromObject(get('Canopy'), true).min.y > 3.8);
});

test('garage collision footprints leave a clear path through both entrances for all vehicles', () => {
  assert.equal(boxes.length, 10);
  for (const { x0, z0, x1, z1, kind } of boxes) {
    assert.equal(kind, 'garage');
    assert.ok(x0 < x1 && z0 < z1);
    assert.ok(x1 < GARAGE_X - 3.2 || x0 > GARAGE_X + 3.2);
    assert.ok(Math.max(Math.abs(z0 - GARAGE_Z), Math.abs(z1 - GARAGE_Z)) <= GARAGE_PAD_HALF_D);
    for (const spec of VEHICLES) {
      const { radius, circleOffset } = collisionFromSpec(spec);
      // Either sign of circleOffset also covers a reverse approach.
      for (let dz = -9; dz <= 9; dz += .25) {
        for (const offset of [-circleOffset, circleOffset]) {
          const x = GARAGE_X, z = GARAGE_Z + dz + offset;
          const distance = Math.hypot(Math.max(x0-x, x-x1, 0), Math.max(z0-z, z-z1, 0));
          assert.ok(distance > radius, spec.id + ' cannot pass');
        }
      }
    }
  }
});

test('the cottage has two-sided vines and overhead fixtures clear the tallest car', () => {
  assert.equal(get('Garden').material.side, THREE.DoubleSide);
  assert.equal(get('Garden').material.userData.driverFocus, get('Canopy').material.userData.driverFocus);
  for (const key of ['Tower', 'Wrench', 'Garden', 'Lamps', 'Vane', 'Mast', 'Loft',
    'LoftGlass', 'Gutters', 'Portico', 'Lenses', 'Awning', 'Forecourt', 'Bicycle',
    'Plaque', 'Patina', 'Ridge']) {
    const mesh = get(key);
    assert.equal(mesh.material.userData.driverFocus, get('Canopy').material.userData.driverFocus, key);
    const points = mesh.geometry.attributes.position;
    for (let i = 0; i < points.count; i++) {
      if (Math.abs(points.getX(i)) <= 3.2) assert.ok(points.getY(i) > 3.8, key);
    }
  }
});

test('summer garage uses the illustrated ivy and baked wood grain without the preview scenery', () => {
  const copy = model.clone();
  const ivy = new THREE.Texture();
  const paint = new THREE.Texture();
  mountGarageModel({ ...ctx, scene: new THREE.Scene(), garageModel: { scene: copy, ivy, paint },
    registerStaticBox() {} }, 0, 0);
  const part = name => copy.getObjectByName('Garage_' + name);
  assert.ok(copy.children.every(o => o.isMesh && o.name.startsWith('Garage_')));
  for (const key of ['Garden', 'Booth', 'Columns', 'Canopy', 'Portico']) {
    const { geometry, material } = part(key);
    assert.equal(geometry.attributes.uv.count, geometry.attributes.position.count);
    assert.equal(material.map, key === 'Garden' ? ivy : paint);
    assert.equal(material.color.r, 2);
    assert.equal(get(key).material.map, null);
    assert.equal(get(key).material.color.r, 1);
  }
  assert.equal(part('Patina').castShadow, false);
  assert.ok(part('Patina').material.polygonOffset);
  assert.equal(part('Vane').material.side, THREE.DoubleSide);
  assert.equal(part('Lenses').material, part('Lamps').material);
  assert.equal(part('LoftGlass').material, part('Amber').material);
});

test('canopy fixtures light the bay and changing the mood reuses the sign materials', () => {
  assert.equal(garage.lights.length, 2);
  for (const p of garage.lights) {
    assert.ok(Math.abs(p.x - GARAGE_X) < 3.2 && Math.abs(p.z - GARAGE_Z) < 4.8 && p.y > 3.8);
  }
  const mat = get('Letters').material;
  garage.setLighting(0);
  const day = mat.emissiveIntensity;
  garage.setLighting(1);
  assert.ok(mat.emissiveIntensity > day && mat === get('Letters').material);
  garage.trackCar({ x: GARAGE_X, y: 0, z: GARAGE_Z }, 1);
  assert.equal(get('Canopy').material.userData.driverFocus.w, 1);
  assert.equal(get('Paint').material.defines.GARAGE_SIGHTLINE, undefined);
});

test('incomplete models fall back without leaving objects or colliders in the scene', () => {
  const empty = new THREE.Scene();
  const incomplete = model.clone();
  incomplete.remove(incomplete.getObjectByName('Garage_Equipment'));
  assert.equal(mountGarageModel({ scene: empty, garageModel: { scene: incomplete } }, 0, 0), null);
  assert.equal(empty.children.length, 0);
});
