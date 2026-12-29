import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as THREE from '../vendor/three.module.js';

// Exercise the production heightfield, outer forest and river, not a synthetic
// terrain or saved profile measurements.
const hook = registerHooks({
  resolve(id, context, next) {
    return id === 'three'
      ? { url: new URL('../vendor/three.module.js', import.meta.url).href, shortCircuit: true }
      : next(id, context);
  }
});
const env = await import('../src/env.js');
const { forestFloor, trailDistance } = await import('../src/forest-floor.js');
const { driveHeight } = await import('../src/pass.js');
const { drivingSurfaceSampler, terrainMeshSampler } = await import('../src/terrain.js');
const { surfaceSampler } = await import('../src/river-drive.js');
hook.deregister();

const paint = new Proxy({
  getImageData: () => ({ data: [] }),
  createLinearGradient: () => ({ addColorStop() {} }),
  createRadialGradient: () => ({ addColorStop() {} })
}, { get: (target, key) => target[key] ?? (() => {}) });
const scene = new THREE.Scene();
globalThis.document = { createElement: () => ({ getContext: () => paint }) };
globalThis.matchMedia = () => ({ matches: false });
try {
  env.buildEnvironment({ scene, roadModel: null, registerStaticBox() {}, trees: [], obstacles: [],
    lantern: null, lampPosts: [], registerStaticPedestal() {}, syncObstacleBox() {} });
} finally {
  delete globalThis.document;
  delete globalThis.matchMedia;
}

const terrainMesh = scene.getObjectByName('Terrain_Heightfield');
const riverMesh = scene.getObjectByName('River_LowPoly');
const riverSamples = env.atlasPlan().river;
const floor = forestFloor(terrainMesh.geometry, env.GROUND_SIZE, riverSamples);
const innerHeight = terrainMeshSampler(terrainMesh.geometry, env.GROUND_SIZE);
const waterAt = surfaceSampler(riverMesh.geometry);

const focus = [
  { name: 'west z=-34', at: r => [-r, -34] },
  { name: 'west z=-50', at: r => [-r, -50] }
];
// These profiles are at least 45 m from the river and 12 m from roads throughout
// the near band. The south seam has no such profile and is checked separately.
const drySides = [
  { name: 'west dry z=7', at: r => [-r, 7] },
  { name: 'east dry z=80', at: r => [r, 80] },
  { name: 'north dry x=78', at: r => [78, r] }
];
const corners = [-1, 1].flatMap(x => [-1, 1].map(z => ({
  name: `corner ${x},${z}`, at: r => [x * r, z * r]
})));
const southBank = { name: 'south riverbank x=-37', at: r => [-37, -r] };

function measure(profile, from, to, sampleDistance = 1) {
  const points = [], heights = [];
  for (let r = from; r <= to; r++) {
    const [x, z] = profile.at(r);
    points.push([x, z]);
    heights.push(floor.heightAt(x, z));
  }
  const differences = heights.slice(1).map((h, i) => h - heights[i]);
  const steps = differences.map(Math.abs);
  const jumps = differences.slice(1).map((d, i) =>
    Math.abs(d - differences[i]) / sampleDistance ** 2);
  return { points, heights, steps, jumps };
}

function peak(values) {
  let index = 0;
  for (let i = 1; i < values.length; i++) if (values[i] > values[index]) index = i;
  return { value: values[index], index };
}

function assertBand(profile, from, to, stepLimit, jumpLimit, sampleDistance = 1) {
  const m = measure(profile, from, to, sampleDistance), step = peak(m.steps), jump = peak(m.jumps);
  const stepAt = m.points[step.index + 1], jumpAt = m.points[jump.index + 1];
  const stepDescription = sampleDistance === 1 ? '1 m' : '√2 m';
  assert.ok(step.value < stepLimit,
    `${profile.name}: ${stepDescription} step ${step.value.toFixed(3)} m at (${stepAt}) must be <${stepLimit}`);
  assert.ok(jump.value < jumpLimit,
    `${profile.name}: slope jump ${jump.value.toFixed(3)} m/m² at (${jumpAt}) must be <${jumpLimit}`);
  return m;
}

function range(values) { return Math.max(...values) - Math.min(...values); }

test('screenshot profiles remove the old cliff without relocating or flattening it', () => {
  for (const profile of focus) {
    assertBand(profile, 84, 96, .2, .2);
    const wide = assertBand(profile, 70, 123, .55, .45);
    assert.ok(range(wide.heights) > .75, `${profile.name}: seam repair flattened natural relief`);
    assert.ok(wide.steps.filter(step => step > .01).length >= 4,
      `${profile.name}: too little metre-scale height variation remains`);
  }
});

test('dry sides stay continuous through wide bands and all four corners join smoothly', () => {
  for (const profile of drySides) {
    for (let r = 84; r <= 96; r++) {
      const [x, z] = profile.at(r);
      assert.ok(floor.bankDistance(x, z) >= 45, `${profile.name} is not dry land at r=${r}`);
      assert.ok(trailDistance(x, z) >= 12, `${profile.name} is on a road at r=${r}`);
    }
    assertBand(profile, 84, 96, .2, .2);
    assertBand(profile, 70, 123, .55, .45);
  }
  // Corner profiles advance √2 m per sample. Scale the second-difference limit
  // by the squared spacing to preserve the existing effective jump threshold.
  for (const profile of corners) {
    assertBand(profile, 84, 96, .2, .2 * Math.SQRT2 ** 2, Math.SQRT2);
  }
});

test('south bank is measured as river terrain and both seam riverbeds stay submerged', () => {
  const [x, z] = southBank.at(90), bank = floor.bankDistance(x, z);
  assert.ok(bank > 8 && bank < 20, `south profile river clearance was ${bank.toFixed(3)} m`);
  // Do not apply a dryland limit to the natural bank away from the seam. The
  // immediate old/new join still has to be smooth, and the bank must retain relief.
  assertBand(southBank, 88, 92, .2, .2);
  const wide = assertBand(southBank, 70, 123, .85, .7);
  assert.ok(range(wide.heights) > .5, 'south riverbank was flattened');

  const channel = riverSamples.filter(p => Math.abs(p.x) >= 70 && Math.abs(p.x) <= 123);
  assert.ok(channel.length >= 20, 'missing production river samples around the east/west seams');
  for (const p of channel) {
    const bed = floor.heightAt(p.x, p.z), water = waterAt(p.x, p.z);
    assert.ok(Number.isFinite(water), `no rendered water at (${p.x},${p.z})`);
    assert.ok(bed < -.2 && bed < water - .2,
      `riverbed ${bed.toFixed(3)} m is not safely below water ${water.toFixed(3)} m at (${p.x},${p.z})`);
  }
});

test('actual driving height joins near/far terrain, z=-50 and the camp exit', () => {
  for (const profile of [...focus, ...drySides, ...corners, southBank]) {
    for (const r of [89, 90, 91]) {
      const [x, z] = profile.at(r), ground = floor.heightAt(x, z);
      assert.ok(Math.abs(env.getGroundHeight(x, z) - ground) < 1e-6);
      assert.ok(Math.abs(driveHeight(x, z, floor.heightAt) - ground) < 1e-6);
      assert.ok(Math.abs(env.getTerrainHeightAt(x, z) - ground) < 1e-6,
        `${profile.name}: actual car height differs at r=${r}`);
      if (r <= 90) assert.ok(Math.abs(innerHeight(x, z) - ground) < 1e-6);
    }
  }

  const crossing = { name: 'x=-88 across z=-50', at: z => [-88, z] };
  assertBand(crossing, -60, 40, .12, .12);
  for (let z = -60; z <= 40; z++) {
    assert.ok(Math.abs(env.getTerrainHeightAt(-88, z) - floor.heightAt(-88, z)) < 1e-6);
  }

  const roadAt = drivingSurfaceSampler(innerHeight,
    ['MainRoad_Ribbon', 'GravelRoad_Ribbon'].map(name => scene.getObjectByName(name).geometry));
  const exitHeights = [];
  for (let z = 84; z <= 110; z++) {
    const actual = env.getTerrainHeightAt(-74, z), ground = floor.heightAt(-74, z);
    exitHeights.push(actual);
    assert.ok(actual >= ground - 1e-6, `camp exit surface fell below terrain at z=${z}`);
    assert.ok(Math.abs(actual - driveHeight(-74, z, floor.heightAt)) < .1,
      `camp exit actual/terrain car height differs at z=${z}`);
    if (z <= 90) assert.ok(Math.abs(actual - roadAt(-74, z)) < 1e-6);
  }
  const exitStep = peak(exitHeights.slice(1).map((h, i) => Math.abs(h - exitHeights[i])));
  assert.ok(exitStep.value < .12,
    `camp exit x=-74 has ${exitStep.value.toFixed(3)} m step at z=${85 + exitStep.index}`);
});
