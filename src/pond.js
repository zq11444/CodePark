import * as THREE from 'three';
import { stylizeMaterial, getWindTime } from './stylize.js';

export const POND_SPEC = Object.freeze({
  center: Object.freeze([-36, 20]),
  outerRadius: 6.5,
  waterRadius: 3.8,
  collisionRadius: 4.15,
  segments: 64,
  waterY: 0.035,
  crestY: 0.24,
  reeds: 128,
  flowers: 36,
  rocks: 10
});

const TAU = Math.PI * 2;
const BANK_INNER_Y = 0.06;
const BANK_CREST_T = 0.42;

export function isPondEnabled(search = globalThis.location?.search || '') {
  return !new URLSearchParams(search).has('noPond');
}

function waterRadiusAt(angle) {
  return POND_SPEC.waterRadius * (1 + Math.sin(angle * 3) * 0.045 + Math.cos(angle * 5) * 0.02);
}

function heightAtRadius(radius, angle) {
  if (radius >= POND_SPEC.outerRadius) return 0;
  const waterRadius = waterRadiusAt(angle);
  if (radius <= waterRadius) return POND_SPEC.waterY;
  const t = (radius - waterRadius) / (POND_SPEC.outerRadius - waterRadius);
  if (t <= BANK_CREST_T) {
    return BANK_INNER_Y + (POND_SPEC.crestY - BANK_INNER_Y) * (t / BANK_CREST_T);
  }
  return POND_SPEC.crestY * (1 - (t - BANK_CREST_T) / (1 - BANK_CREST_T));
}

export function getPondBankHeight(x, z) {
  const dx = x - POND_SPEC.center[0];
  const dz = z - POND_SPEC.center[1];
  return heightAtRadius(Math.hypot(dx, dz), Math.atan2(dz, dx));
}

export function isInPondReserve(x, z, margin = 0) {
  return Math.hypot(x - POND_SPEC.center[0], z - POND_SPEC.center[1]) < POND_SPEC.outerRadius + margin;
}

function makeBankGeometry() {
  const positions = [];
  const colors = [];
  const indices = [];
  const rings = [
    { t: 0, y: BANK_INNER_Y, color: new THREE.Color(0xb5a776) },
    { t: BANK_CREST_T, y: POND_SPEC.crestY, color: new THREE.Color(0x8e865c) },
    { t: 1, y: 0, color: new THREE.Color(0x7b9459) }
  ];
  for (const ring of rings) {
    for (let i = 0; i < POND_SPEC.segments; i++) {
      const angle = i / POND_SPEC.segments * TAU;
      const radius = waterRadiusAt(angle) + (POND_SPEC.outerRadius - waterRadiusAt(angle)) * ring.t;
      positions.push(Math.cos(angle) * radius, ring.y, Math.sin(angle) * radius);
      colors.push(ring.color.r, ring.color.g, ring.color.b);
    }
  }
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let i = 0; i < POND_SPEC.segments; i++) {
      const next = (i + 1) % POND_SPEC.segments;
      const inner = ring * POND_SPEC.segments + i;
      const innerNext = ring * POND_SPEC.segments + next;
      const outer = (ring + 1) * POND_SPEC.segments + i;
      const outerNext = (ring + 1) * POND_SPEC.segments + next;
      indices.push(inner, outerNext, outer, inner, innerNext, outerNext);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function makeWaterGeometry() {
  // 低面数水面：视觉水面用 24 个楔形扇面（POND_SPEC.segments=64 仍用于岸线与碰撞）。
  // 关键是「非索引三角形 + 每面独立颜色 + 轻微高低起伏」：
  // 仅打开 flatShading 时，共面且顶点共享的水面仍然得到完全相同的光照，看不出块面。
  const visualSegments = 24;
  const positions = [];
  const colors = [];
  const palette = [
    new THREE.Color(0x3a7b84),
    new THREE.Color(0x4b8d91),
    new THREE.Color(0x5b9d99),
    new THREE.Color(0x6eada3),
    new THREE.Color(0x7fbbaa)
  ];
  const centerY = 0.014;
  const rimHeight = (angle) => 0.004 + 0.008 * Math.sin(angle * 3 + 0.8) + 0.004 * Math.cos(angle * 5);
  for (let i = 0; i < visualSegments; i++) {
    const a0 = i / visualSegments * TAU;
    const a1 = (i + 1) / visualSegments * TAU;
    const r0 = waterRadiusAt(a0);
    const r1 = waterRadiusAt(a1);
    const p0 = [Math.cos(a0) * r0, rimHeight(a0), Math.sin(a0) * r0];
    const p1 = [Math.cos(a1) * r1, rimHeight(a1), Math.sin(a1) * r1];
    const faceColor = palette[(i * 3 + (i >> 1)) % palette.length];
    // 每面使用独立顶点（不共享中心/环顶点），保证平面法线与独立块面色真正生效。
    positions.push(0, centerY, 0, p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
    for (let k = 0; k < 3; k++) {
      colors.push(faceColor.r, faceColor.g, faceColor.b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function makeWaterMaterial() {
  const material = stylizeMaterial(new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    transparent: true,
    opacity: 0.82,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    roughness: 0.62,
    metalness: 0,
    flatShading: true
  }));
  const stylizedCompile = material.onBeforeCompile;
  const stylizedCacheKey = material.customProgramCacheKey;
  material.onBeforeCompile = (shader) => {
    stylizedCompile(shader);
    shader.uniforms.uTime = { value: getWindTime() };
    material.userData.waveUniform = shader.uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPondLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPondLocal = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vPondLocal;')
      .replace('#include <color_fragment>', `#include <color_fragment>
float pondWave = sin(length(vPondLocal) * 8.0 - uTime * 1.25);
float pondGlint = smoothstep(0.82, 1.0, pondWave) * 0.055;
diffuseColor.rgb += vec3(0.72, 0.90, 0.86) * pondGlint;`);
  };
  material.customProgramCacheKey = () => `${stylizedCacheKey()}:pond-water-v1`;
  return material;
}

function makeReedGeometry() {
  const positions = [];
  for (let i = 0; i < 3; i++) {
    const angle = i / 3 * TAU;
    const x = Math.cos(angle) * 0.07;
    const z = Math.sin(angle) * 0.07;
    const tipX = x + Math.cos(angle + 0.5) * 0.14;
    const tipZ = z + Math.sin(angle + 0.5) * 0.14;
    const height = 0.75 + i * 0.13;
    positions.push(x - 0.025, 0, z, x + 0.025, 0, z, tipX, height, tipZ);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function buildPond({ scene, registerStaticPedestal }) {
  const group = new THREE.Group();
  group.name = 'CodePark_Pond';
  group.position.set(POND_SPEC.center[0], 0, POND_SPEC.center[1]);
  scene.add(group);

  const bank = new THREE.Mesh(makeBankGeometry(), stylizeMaterial(new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0
  })));
  bank.name = 'Pond_Bank';
  bank.receiveShadow = true;
  group.add(bank);

  const water = new THREE.Mesh(makeWaterGeometry(), makeWaterMaterial());
  water.name = 'Pond_Water';
  water.position.y = POND_SPEC.waterY;
  water.renderOrder = 3;
  water.onBeforeRender = () => {
    if (water.material.userData.waveUniform) water.material.userData.waveUniform.value = getWindTime();
  };
  group.add(water);

  const reeds = new THREE.InstancedMesh(makeReedGeometry(), stylizeMaterial(new THREE.MeshStandardMaterial({
    color: 0x607b43, roughness: 1, side: THREE.DoubleSide, flatShading: true
  })), POND_SPEC.reeds);
  reeds.name = 'Pond_Reeds';
  const flowers = new THREE.InstancedMesh(new THREE.ConeGeometry(0.105, 0.22, 5),
    stylizeMaterial(new THREE.MeshStandardMaterial({ color: 0xf3c879, roughness: 0.9, flatShading: true })),
    POND_SPEC.flowers);
  flowers.name = 'Pond_Flowers';
  const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
    stylizeMaterial(new THREE.MeshStandardMaterial({ color: 0x9b9d8d, roughness: 1, flatShading: true })),
    POND_SPEC.rocks);
  rocks.name = 'Pond_Rocks';
  rocks.castShadow = true;
  rocks.receiveShadow = true;

  let seed = 0x5f3759df;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const dummy = new THREE.Object3D();
  function placeOnBank(mesh, index, angle, t, scale, lift) {
    const radius = waterRadiusAt(angle) + (POND_SPEC.outerRadius - waterRadiusAt(angle)) * t;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    dummy.position.set(x, heightAtRadius(radius, angle) + lift, z);
    dummy.rotation.set(0, random() * TAU, 0);
    dummy.scale.set(scale, scale, scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  }
  for (let i = 0; i < POND_SPEC.reeds; i++) {
    const angle = (i + random() * 0.6) / POND_SPEC.reeds * TAU;
    placeOnBank(reeds, i, angle, 0.12 + random() * 0.52, 0.72 + random() * 0.55, 0);
  }
  for (let i = 0; i < POND_SPEC.flowers; i++) {
    const angle = (i + random() * 0.7) / POND_SPEC.flowers * TAU;
    placeOnBank(flowers, i, angle, 0.58 + random() * 0.32, 0.75 + random() * 0.55, 0.13);
  }
  for (let i = 0; i < POND_SPEC.rocks; i++) {
    const angle = (i + random() * 0.55) / POND_SPEC.rocks * TAU;
    const scale = 0.24 + random() * 0.28;
    placeOnBank(rocks, i, angle, 0.3 + random() * 0.45, scale, scale * 0.35);
    dummy.scale.y *= 0.65;
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
  }
  for (const mesh of [reeds, flowers, rocks]) {
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  registerStaticPedestal(POND_SPEC.center[0], POND_SPEC.center[1], POND_SPEC.collisionRadius, 'pond');
  return { group, water, bank, reeds, flowers, rocks };
}
