import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { createBeamShadows, COLUMNS, ROWS } from '../src/headlight-shadows.js';

const left = new THREE.Vector3(-.8, 1, 0);
const right = new THREE.Vector3(.8, 1, 0);
const forward = new THREE.Vector3(0, 0, 1);
const slope = (map, depth, lamp) => {
  const row = Math.floor(depth / 24 * ROWS);
  return map.image.data[4 * (row * COLUMNS + COLUMNS/2) + lamp] / 127.5 - 1;
};

test('terrain crest blocks a hollow without shadowing the near slope', () => {
  const trace = createBeamShadows(THREE, (x,z) => Math.max(0, 2 - Math.abs(z-6)), [], [], []);
  const map = trace(left, right, forward);
  for (const lamp of [0,1]) {
    assert.ok(slope(map, 3, lamp) < -1/3);
    assert.ok(slope(map, 9, lamp) > .1);
  }
});

test('each lamp has its own occlusion, parked frames reuse data and moving blocks invalidate it', () => {
  const block = { x: -.8, z: 4, w: .7, d: .7, maxY: 1.5 };
  const trace = createBeamShadows(THREE, () => 0, [], [], [block]);
  const map = trace(left, right, forward);
  const version = map.version;
  assert.equal(coverage(map, 8, 0, 0), 1);
  assert.equal(coverage(map, 8, 0, 1), 0);
  assert.equal(trace(left, right, forward).version, version);
  block.x = .8;
  trace(left, right, forward);
  assert.ok(map.version > version);
  assert.equal(coverage(map, 8, 0, 0), 0);
  assert.equal(coverage(map, 8, 0, 1), 1);
});

// Linear filtering at a fixed world point, as in the headlamp shader.
function coverage(map, depth, across, lamp = 0) {
  const x = (.5 + .5 * across / depth) * COLUMNS - .5;
  const y = depth / 24 * ROWS - .5;
  const i = Math.floor(x), j = Math.floor(y);
  const at = (u,v) => map.image.data[4 * (v * COLUMNS + u) + 2 + lamp] / 255;
  const row = v => THREE.MathUtils.lerp(at(i,v), at(i+1,v), x-i);
  return THREE.MathUtils.lerp(row(j), row(j+1), y-j);
}

test('tree shadows follow the world when the car turns', () => {
  const tree = {x: 5, z: 0, radius: .4, scale: 1, groundY: 0, pivot: true};
  const trace = createBeamShadows(THREE, () => 0, [tree], [], []);
  const lamp = new THREE.Vector3(0,1,0);
  const map = trace(lamp, lamp, forward);
  assert.equal(coverage(map, 8, 0), 0);
  trace(lamp, lamp, new THREE.Vector3(1,0,0));
  assert.equal(coverage(map, 8, 0), 1);
  assert.equal(coverage(map, 4, 0), 0);
  trace(lamp, lamp, forward);
  assert.equal(coverage(map, 8, 0), 0);
});

test('low objects cast shorter shadows that respond to receiver height', () => {
  const block = { x: -.8, z: 4, w: .8, d: .8, maxY: .5 };
  const flat = createBeamShadows(THREE, () => 0, [], [], [block]);
  const map = flat(left, right, forward);
  assert.equal(coverage(map, 3, 0), 0);
  assert.equal(coverage(map, 6, 0), 1);
  assert.ok(Math.abs(coverage(map, 8, 0) - .5) < .03);
  assert.equal(coverage(map, 12, 0), 0);
  const hill = createBeamShadows(THREE, (x,z) => Math.max(0,z-4)*.22, [], [], [block]);
  assert.ok(coverage(hill(left, right, forward), 6, 0) < .1);
});

for (const [kind, trees, blocks] of [
  ['tree', [{x: .33, z: 5, radius: .42, pivot: true}], []],
  ['rock', [{x: .33, z: 5, radius: 1.3, kind: 'rock'}], []],
  ['moving block', [], [{x: .33, z: 5, w: .9, d: .9, maxY: 1.1}]]
]) {
  test('sub-texel steering and slow driving keep shadows continuous for ' + kind, () => {
    checkSweep(trees, blocks);
  });
}

function checkSweep(trees, blocks) {
  const trace = createBeamShadows(THREE, () => 0, trees, [], blocks);
  const dir = new THREE.Vector3();
  const a = left.clone(), b = right.clone();
  let prev;
  for (let step = -80; step <= 80; step++) {
    const angle = step * .001;
    dir.set(Math.sin(angle), 0, Math.cos(angle));
    a.z = b.z = step * .005;
    if (blocks.length) blocks[0].x = .33 + step * .002;
    const map = trace(a, b, dir);
    const profile = [];
    for (const [lamp, origin] of [a,b].entries()) {
      for (let i = -85; i <= 85; i++) {
        const dx = i * .05 - origin.x, dz = 10 - origin.z;
        profile.push(coverage(map, dx*dir.x + dz*dir.z, dx*dir.z - dz*dir.x, lamp));
      }
      assert.ok(slope(map, 8, lamp) < 0, 'object must not modify terrain slope');
    }
    assert.ok(Math.max(...profile) > .95 && Math.min(...profile) === 0);
    if (prev) assert.ok(profile.every((v,i) => Math.abs(v-prev[i]) < .06));
    prev = profile;
  }
}
