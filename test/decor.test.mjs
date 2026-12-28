import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as THREE from '../vendor/three.module.js';

const hook = registerHooks({
  resolve(id, context, next) {
    return id === 'three'
      ? { url: new URL('../vendor/three.module.js', import.meta.url).href, shortCircuit: true }
      : next(id, context);
  }
});
const { GLTFLoader } = await import('../vendor/examples/jsm/loaders/GLTFLoader.js');
const { placeDecor, inClearing } = await import('../src/decor.js');
hook.deregister();

const bytes = readFileSync(new URL('../assets/environment/meadow-decor.glb', import.meta.url));
const model = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
const decor = Object.fromEntries(model.scene.children.map(part => [part.name, part]));

test('movable supplies fit the centered unit collision box before scaling', () => {
  for (const name of ['Crate', 'Barrel', 'Bale']) {
    const geometry = decor[name].geometry;
    assert.ok(geometry.attributes.color);
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox;
    for (const axis of ['x', 'y', 'z']) {
      assert.ok(Math.abs(min[axis] + .5) < .02 && Math.abs(max[axis] - .5) < .02, name + axis);
    }
  }
});

test('landmarks reserve space, turn the sails and light up after sunset', () => {
  const scene = new THREE.Scene();
  const clock = { value: 0 };
  const mood = new THREE.Vector3(1, 0, 0);
  const obstacles = [];
  const register = (...args) => obstacles.push(args.at(-1));
  const update = placeDecor({ scene, decor, registerStaticBox: register, registerStaticPedestal: register },
    () => 0, clock, mood);
  assert.deepEqual(obstacles.sort(), ['fence', 'picnic', 'tent', 'windmill']);
  const sails = scene.getObjectByName('Sails');
  const lamps = ['MillGlass', 'CampGlass'].map(name => scene.getObjectByName(name));
  update();
  const day = lamps.map(lamp => lamp.material.emissiveIntensity);
  const start = sails.rotation.z;
  clock.value += 1;
  mood.set(0, 0, 1);
  update();
  assert.notEqual(sails.rotation.z, start);
  lamps.forEach((lamp, i) => {
    assert.ok(inClearing(lamp.position.x, lamp.position.z));
    assert.ok(lamp.material.emissiveIntensity > day[i]);
  });
});
