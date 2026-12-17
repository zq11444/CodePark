import * as THREE from '../vendor/three.module.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const modulePath = path.join(__dirname, '..', 'src', 'tracks.js');
globalThis.__THREE = THREE;
let api = null;
if (fs.existsSync(modulePath)) {
  const source = fs.readFileSync(modulePath, 'utf8');
  (0, eval)('const THREE = globalThis.__THREE;\n' +
    source.replace(/^import .*$/gm, '').replace(/^export /gm, '') +
    '\nglobalThis.__trackApi = { createTrackPool, TRACK_CAPACITY };');
  api = globalThis.__trackApi;
}

let pass = 0;
let fail = 0;
const lines = [];
function check(name, condition) {
  if (condition) { pass++; lines.push(`PASS  ${name}`); }
  else { fail++; lines.push(`FAIL  ${name}`); }
}

if (!api) {
  for (const name of [
    'track pool module is available',
    'track pool is one fixed-capacity InstancedMesh',
    'distance sampling emits two rear wheel tracks',
    'track transforms match rear wheel contact positions',
    'grass gating prevents off-surface tracks',
    'stopped or teleported motion adds no tracks',
    'reverse motion leaves correctly spaced tracks',
    'tracks fade and expire over time',
    'ring storage never exceeds its fixed capacity',
    'reset clears every track and sampling history'
  ]) check(name, false);
} else {
  const { createTrackPool, TRACK_CAPACITY } = api;
  check('track pool module is available', typeof createTrackPool === 'function');
  const scene = new THREE.Scene();
  const pool = createTrackPool(scene);
  const geometry = pool.mesh.geometry;
  const offsets = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  const state = (x, z, extra = {}) => ({
    x, z, heading: 0, speed: 5, onGrass: true, wheelOffsets: offsets, ...extra
  });
  check('track pool is one fixed-capacity InstancedMesh',
    pool.mesh.isInstancedMesh && pool.capacity === TRACK_CAPACITY &&
    pool.mesh.count === TRACK_CAPACITY && scene.children.filter((o) => o === pool.mesh).length === 1 &&
    pool.mesh.material.transparent && !pool.mesh.material.depthWrite);

  pool.sample(state(50, 50));
  pool.sample(state(50.1, 50));
  const emitted = pool.sample(state(50.24, 50));
  check('distance sampling emits two rear wheel tracks',
    emitted === 2 && pool.countActive() === 2);
  pool.sample(state(50.48, 50));
  const matrices = pool.mesh.instanceMatrix.array;
  const p2 = [matrices[2 * 16 + 12], matrices[2 * 16 + 14]];
  const p3 = [matrices[3 * 16 + 12], matrices[3 * 16 + 14]];
  check('track transforms match rear wheel contact positions',
    Math.abs(p2[0] - 51.48) < 1e-6 && Math.abs(p2[1] - 49) < 1e-6 &&
    Math.abs(p3[0] - 49.48) < 1e-6 && Math.abs(p3[1] - 49) < 1e-6);

  const beforeGrass = pool.countActive();
  pool.sample(state(52, 50, { onGrass: false }));
  pool.sample(state(52.5, 50, { onGrass: false }));
  pool.sample(state(52.6, 50));
  check('grass gating prevents off-surface tracks', pool.countActive() === beforeGrass);

  pool.sample(state(53, 50, { speed: 0 }));
  pool.sample(state(58, 50, { speed: 0 }));
  check('stopped or teleported motion adds no tracks', pool.countActive() === beforeGrass);

  const alphaMap = pool.mesh.material.alphaMap;
  const alphaData = alphaMap && alphaMap.image && alphaMap.image.data;
  const alphaSize = alphaMap && alphaMap.image && alphaMap.image.width;
  const centerIndex = alphaSize ? ((Math.floor(alphaSize / 2) * alphaSize + Math.floor(alphaSize / 2)) * 4) : 0;
  const edgeIndex = alphaSize ? (Math.floor(alphaSize / 2) * alphaSize * 4) : 0;
  check('track material has soft edges, restrained opacity and ground depth testing',
    !!alphaData && alphaData[centerIndex] > 200 && alphaData[edgeIndex] === 0 &&
    pool.mesh.material.opacity <= 0.2 && pool.mesh.material.depthTest &&
    !pool.mesh.material.depthWrite);

  const tangentScene = new THREE.Scene();
  const tangentPool = createTrackPool(tangentScene);
  tangentPool.sample(state(0, 0, { heading: 0 }));
  tangentPool.sample(state(0, 0.24, { heading: 0.2 }));
  const tangentMatrix = tangentPool.mesh.instanceMatrix.array;
  const tangentLength = Math.hypot(tangentMatrix[8], tangentMatrix[9], tangentMatrix[10]);
  check('turning tracks follow the travel tangent and overlap along the path',
    Math.abs(tangentMatrix[10] / tangentLength - 1) < 1e-6 && tangentLength >= 0.34);

  const reverseScene = new THREE.Scene();
  const reversePool = createTrackPool(reverseScene);
  reversePool.sample(state(0, 0, { speed: -5 }));
  const reverseEmitted = reversePool.sample(state(0, -0.24, { speed: -5 }));
  check('reverse motion leaves correctly spaced tracks',
    reverseEmitted === 2 && reversePool.countActive() === 2);

  const alpha = pool.mesh.geometry.attributes.codeparkTrackAlpha.array;
  const beforeFade = Math.max(...alpha);
  pool.update(1);
  const afterFade = Math.max(...alpha);
  check('tracks fade and expire over time',
    afterFade < beforeFade && pool.mesh.geometry === geometry &&
    (pool.update(30), pool.countActive() === 0));

  const capacityScene = new THREE.Scene();
  const capacityPool = createTrackPool(capacityScene);
  const capacityGeometry = capacityPool.mesh.geometry;
  capacityPool.sample(state(0, 0));
  for (let i = 1; i <= 300; i++) capacityPool.sample(state(i * 0.24, 0));
  check('ring storage never exceeds its fixed capacity',
    capacityPool.countActive() === TRACK_CAPACITY &&
    capacityPool.mesh.geometry === capacityGeometry &&
    capacityPool.mesh.count === TRACK_CAPACITY);

  capacityPool.reset();
  capacityPool.sample(state(1000, 1000));
  check('reset clears every track and sampling history',
    capacityPool.countActive() === 0 &&
    capacityPool.mesh.geometry.attributes.codeparkTrackAlpha.array.every((value) => value === 0));
}

const summary = `\n===== ${pass} PASS / ${fail} FAIL =====`;
console.log(lines.concat(summary).join('\n') + '\n');
if (fail > 0) process.exitCode = 1;
