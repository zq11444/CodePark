import * as THREE from '../vendor/three.module.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const modulePath = path.join(__dirname, '..', 'src', 'pond.js');
globalThis.__THREE = THREE;
let api = null;
if (fs.existsSync(modulePath)) {
  const source = fs.readFileSync(modulePath, 'utf8');
  (0, eval)('const THREE = globalThis.__THREE;\n' +
    'const stylizeMaterial = (material) => material; const getWindTime = () => 4.5;\n' +
    source.replace(/^import .*$/gm, '').replace(/^export /gm, '') +
    '\nglobalThis.__pondApi = { POND_SPEC, isPondEnabled, getPondBankHeight, isInPondReserve, buildPond };');
  api = globalThis.__pondApi;
}

let pass = 0;
let fail = 0;
const lines = [];
function check(name, condition) {
  if (condition) { pass++; lines.push(`PASS  ${name}`); }
  else { fail++; lines.push(`FAIL  ${name}`); }
}
const names = [
  'pond module exposes its public API',
  'pond center and metric dimensions match the approved sample',
  'query switch disables the complete sample',
  'outer bank rejoins the ground and interior stays shallow',
  'reserve includes the bank and honors placement margin',
  'pond renders as one group with five draw batches',
  'all bank and water positions are finite',
  'bank outer ring is grounded with upward-facing triangles',
  'water stays shallow, translucent and depth-safe',
  'every water edge stays inside the registered collision core',
  'water core registers the existing static pedestal contract',
  'reeds flowers and rocks use exact fixed instance capacities',
  'shore instances rest on the bank rather than underground',
  'two builds generate identical instance transforms',
  'water ripples share the existing wind clock',
  'environment exclusion gate no longer includes the removed pond',
  'noPond query leaves the scene exclusion unchanged after pond removal',
  'water uses the shared lit material instead of glowing at night'
];

if (!api) {
  for (const name of names) check(name, false);
} else {
  const { POND_SPEC, isPondEnabled, getPondBankHeight, isInPondReserve, buildPond } = api;
  check(names[0], true);
  const [cx, cz] = POND_SPEC.center;
  check(names[1], cx === -36 && cz === 20 && POND_SPEC.outerRadius === 6.5 &&
    POND_SPEC.waterRadius === 3.8 && POND_SPEC.collisionRadius === 4.15 && POND_SPEC.segments === 64);
  check(names[2], isPondEnabled('') && isPondEnabled('?preview=1') &&
    !isPondEnabled('?noPond') && !isPondEnabled('?noPond=1'));
  check(names[3], Array.from({ length: 32 }, (_, i) => {
    const a = i / 32 * Math.PI * 2;
    return getPondBankHeight(cx + Math.cos(a) * 6.5, cz + Math.sin(a) * 6.5);
  }).every((y) => Math.abs(y) < 1e-6) &&
    getPondBankHeight(cx + 8, cz) === 0 && getPondBankHeight(cx, cz) === 0.035 &&
    getPondBankHeight(cx + 5.1, cz) > 0.1 && getPondBankHeight(cx + 5.1, cz) <= 0.24);
  check(names[4], isInPondReserve(cx, cz) && isInPondReserve(cx + 6.49, cz) &&
    !isInPondReserve(cx + 6.51, cz) && isInPondReserve(cx + 7.49, cz, 1) &&
    !isInPondReserve(cx + 7.51, cz, 1));

  const scene = new THREE.Scene();
  const collisions = [];
  const pond = buildPond({
    scene,
    registerStaticPedestal(x, z, radius, kind) { collisions.push({ x, z, radius, kind }); }
  });
  check(names[5], scene.children.length === 1 && scene.children[0] === pond.group &&
    pond.group.children.length === 5 && [pond.water, pond.bank, pond.reeds, pond.flowers, pond.rocks]
      .every((mesh) => mesh.isMesh && pond.group.children.includes(mesh)));
  check(names[6], [pond.bank, pond.water].every((mesh) =>
    Array.from(mesh.geometry.attributes.position.array).every(Number.isFinite)));
  const bp = pond.bank.geometry.attributes.position;
  const bi = pond.bank.geometry.index;
  let bankUp = true;
  let outerGround = true;
  for (let i = 0; i < bp.count; i++) {
    if (Math.hypot(bp.getX(i), bp.getZ(i)) > 6.499 && Math.abs(bp.getY(i)) > 1e-6) outerGround = false;
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  for (let i = 0; i < bi.count; i += 3) {
    a.fromBufferAttribute(bp, bi.getX(i));
    b.fromBufferAttribute(bp, bi.getX(i + 1));
    c.fromBufferAttribute(bp, bi.getX(i + 2));
    if (ab.subVectors(b, a).cross(ac.subVectors(c, a)).y <= 0) bankUp = false;
  }
  check(names[7], bankUp && outerGround && bp.count === POND_SPEC.segments * 3);
  check(names[8], pond.water.position.y === 0.035 && pond.water.material.transparent &&
    pond.water.material.opacity >= 0.65 && pond.water.material.opacity < 1 &&
    pond.water.material.depthTest && !pond.water.material.depthWrite &&
    pond.water.material.flatShading === true && !pond.water.geometry.index &&
    pond.water.geometry.attributes.color.count === pond.water.geometry.attributes.position.count);
  const wp = pond.water.geometry.attributes.position;
  let maxWaterRadius = 0;
  for (let i = 0; i < wp.count; i++) maxWaterRadius = Math.max(maxWaterRadius, Math.hypot(wp.getX(i), wp.getZ(i)));
  check(names[9], maxWaterRadius <= POND_SPEC.collisionRadius &&
    collisions.length === 1 && collisions[0].radius >= maxWaterRadius);
  check(names[10], collisions.length === 1 && collisions[0].x === cx && collisions[0].z === cz &&
    collisions[0].radius === POND_SPEC.collisionRadius && collisions[0].kind === 'pond');
  check(names[11], pond.reeds.isInstancedMesh && pond.reeds.count === 128 &&
    pond.flowers.isInstancedMesh && pond.flowers.count === 36 &&
    pond.rocks.isInstancedMesh && pond.rocks.count === 10);
  check(names[12], [pond.reeds, pond.flowers, pond.rocks].every((mesh) => {
    const matrices = mesh.instanceMatrix.array;
    for (let i = 0; i < mesh.count; i++) {
      const localX = matrices[i * 16 + 12];
      const localY = matrices[i * 16 + 13];
      const localZ = matrices[i * 16 + 14];
      if (!Number.isFinite(localY) || localY < getPondBankHeight(cx + localX, cz + localZ) - 0.01) return false;
    }
    return true;
  }));
  const secondScene = new THREE.Scene();
  const second = buildPond({ scene: secondScene, registerStaticPedestal() {} });
  check(names[13], [pond.reeds, pond.flowers, pond.rocks].every((mesh, i) => {
    const other = [second.reeds, second.flowers, second.rocks][i];
    return mesh.instanceMatrix.array.every((value, index) => value === other.instanceMatrix.array[index]);
  }));
  const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>' };
  pond.water.material.onBeforeCompile(shader);
  pond.water.onBeforeRender();
  check(names[14], shader.uniforms.uTime && shader.uniforms.uTime.value === 4.5 &&
    /vPondLocal/.test(shader.vertexShader) && /sin\(/.test(shader.fragmentShader));

  const envSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'env.js'), 'utf8');
  const exclusionMatch = /export function isInExcludedArea\([^)]*\) \{[\s\S]*?\n\}/.exec(envSource);
  let isInExcludedArea = null;
  try {
    (0, eval)('const isInPondReserve = globalThis.__pondApi.isInPondReserve;\n' +
      'const isPondEnabled = globalThis.__pondApi.isPondEnabled;\n' +
      'const isInStartRoundabout = () => false; const isInParkingZone = () => false;\n' +
      'const isInEndRoundabout = () => false;\n' +
      'const isInShowcaseBoard = () => false; const isInGaragePad = () => false;\n' +
      exclusionMatch[0].replace('export ', '') + '\nglobalThis.__pondExclusion = isInExcludedArea;');
    isInExcludedArea = globalThis.__pondExclusion;
  } catch {}
  check(names[15], !!isInExcludedArea && !isInExcludedArea(cx, cz) &&
    !isInExcludedArea(cx + 6, cz) && !/from '\.\/pond\.js'/.test(envSource) &&
    !/buildPond|isPondEnabled|isInPondReserve/.test(envSource));
  if (isInExcludedArea) {
    Object.defineProperty(globalThis, 'location', { value: { search: '?noPond' }, configurable: true });
    check(names[16], !isInExcludedArea(cx, cz));
    delete globalThis.location;
  } else {
    check(names[16], false);
  }
  check(names[17], pond.water.material.isMeshStandardMaterial && pond.water.material.roughness > 0.5);
}

console.log(lines.join('\n') + `\n===== ${pass} PASS / ${fail} FAIL =====\n`);
if (fail) process.exitCode = 1;
