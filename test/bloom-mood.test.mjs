import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three.module.js';

const threeURL = new URL('../vendor/three.module.js', import.meta.url).href;
async function importSource(path) {
  const source = readFileSync(new URL(path, import.meta.url), 'utf8')
    .replace("'three'", JSON.stringify(threeURL));
  return import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
}

const { createPostProcessor } = await importSource('../src/postprocess.js');
const { changeAtmosphere, updateAtmosphere, setStylizeMood, MOODS } =
  await importSource('../src/stylize.js');

function rendererStub() {
  return {
    domElement: { width: 640, height: 360 },
    capabilities: { isWebGL2: false }
  };
}

function atmosphereContext(postfx) {
  return {
    sun: new THREE.DirectionalLight(), sunOffset: new THREE.Vector3(),
    ambientLight: new THREE.AmbientLight(), hemiLight: new THREE.HemisphereLight(),
    scene: { fog: new THREE.Fog(0), background: new THREE.Color() },
    lens: { emissiveIntensity: 0 }, renderer: { toneMappingExposure: 1 }, postfx,
    applySky() {}
  };
}

test('bloom keeps its default and is isolated per postprocessor', () => {
  const first = createPostProcessor(rendererStub(), 640, 360);
  const second = createPostProcessor(rendererStub(), 640, 360);
  assert.equal(first.bloomStrength, 0.18);
  first.bloomStrength = MOODS.night.bloom;
  assert.equal(first.bloomStrength, 0.32);
  assert.equal(second.bloomStrength, 0.18);
  first.dispose();
  second.dispose();
});

test('bloom follows interrupted atmosphere transitions from the live value', () => {
  const postfx = createPostProcessor(rendererStub(), 640, 360);
  const ctx = atmosphereContext(postfx);
  const select = (mood, immediate = false) => changeAtmosphere(ctx, () => {
    setStylizeMood(mood, ctx);
  }, immediate);

  select('day', true);
  assert.equal(postfx.bloomStrength, MOODS.day.bloom);
  select('night');
  updateAtmosphere(.425, false);
  const interrupted = postfx.bloomStrength;
  assert.ok(Math.abs(interrupted - 0.24) < 1e-12);

  select('sunset');
  assert.equal(postfx.bloomStrength, interrupted);
  updateAtmosphere(.9, false);
  assert.equal(postfx.bloomStrength, MOODS.sunset.bloom);
  postfx.dispose();
});
