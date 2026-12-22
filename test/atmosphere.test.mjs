import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';

// Resolve the browser import map locally without a WebGL context.
const source = readFileSync(new URL('../src/stylize.js', import.meta.url), 'utf8')
  .replace("'three'", JSON.stringify(new URL('../vendor/three.module.js', import.meta.url).href));
const { changeAtmosphere, updateAtmosphere, setStylizeMood, MOODS, skyClock, skyWeights } =
  await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));

const ctx = {
  sun: new THREE.DirectionalLight(), sunOffset: new THREE.Vector3(),
  ambientLight: new THREE.AmbientLight(), hemiLight: new THREE.HemisphereLight(),
  scene: { fog: new THREE.Fog(0), background: new THREE.Color() },
  lens: { emissiveIntensity: 0 }, renderer: { toneMappingExposure: 1 },
  applySky(sky) {
    const index = [MOODS.day.sky, MOODS.sunset.sky, MOODS.night.sky].indexOf(sky);
    skyWeights.set(0,0,0).setComponent(index,1);
  }
};
function select(mood, immediate = false) {
  changeAtmosphere(ctx, () => {
    setStylizeMood(mood, ctx);
    ctx.lens.emissiveIntensity = mood === 'night' ? 2.2 : 0;
  }, immediate);
}

test('interrupted sky changes resume at current fog, key light and lamp values', () => {
  select('day', true);
  select('night');
  updateAtmosphere(.425, false);
  assert.deepEqual(skyWeights.toArray(), [.5,0,.5]);
  assert.equal(ctx.lens.emissiveIntensity, 1.1);
  const fog = ctx.scene.fog.color.clone();
  const sun = ctx.sunOffset.clone();
  select('sunset');
  assert.ok(ctx.scene.fog.color.equals(fog));
  assert.ok(ctx.sunOffset.equals(sun));
  assert.equal(ctx.lens.emissiveIntensity, 1.1);
  updateAtmosphere(.9, false);
  assert.deepEqual(skyWeights.toArray(), [0,1,0]);
  assert.deepEqual(ctx.sunOffset.toArray(), MOODS.sunset.sunOffset);
  assert.equal(ctx.scene.fog.color.getHex(), MOODS.sunset.fog);
  assert.equal(ctx.lens.emissiveIntensity, 0);
});

test('reduced motion freezes cloud drift and completes a pending change', () => {
  select('sunset', true);
  const now = skyClock.value;
  select('night');
  updateAtmosphere(.1, true);
  assert.equal(skyClock.value, now);
  assert.deepEqual(skyWeights.toArray(), [0,0,1]);
  assert.equal(ctx.sun.intensity, MOODS.night.sunIntensity);
  select('day', true);
  updateAtmosphere(.5, false);
  assert.deepEqual(skyWeights.toArray(), [1,0,0]);
  assert.equal(skyClock.value, now+.5);
});
