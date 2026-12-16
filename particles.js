import * as THREE from 'three';
import { stylizeMaterial } from './stylize.js';

/* ============================================================
 * particles.js · P2-1 轮胎扬尘 / 石雕落地碎屑
 * ------------------------------------------------------------
 * 不用裸 Points 白点：72 个低多边形小十二面体共用一个 InstancedMesh，
 * 材质直接复用 stylizeMaterial（不是另起一套 PBR），所以尘土同样吃
 * P0 的暖阳硬边明暗、冷紫阴影染色与假 GI。只有颜色/矩阵每帧变化，
 * 不新增 draw call 层级，也不触发 shader 重编译。
 * ============================================================ */

export const DUST_CAPACITY = 72;
const DUST_BASE_SIZE = 0.13;
const WARM_TONES = [0xd8b68a, 0xc9a77c, 0xe2c59b];
// 碎石土路的尘土更浅、更细、上升更低，避免与铺装主路/草地的暖尘土完全同色。
const GRAVEL_TONES = [0xcdbb9c, 0xd8c7aa, 0xb9a68a, 0xe0d2b8];

export function createDustPool(scene) {
  const geometry = new THREE.DodecahedronGeometry(1, 0);
  const material = stylizeMaterial(new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 1, metalness: 0, flatShading: true
  }));
  const mesh = new THREE.InstancedMesh(geometry, material, DUST_CAPACITY);
  mesh.frustumCulled = false;   // 环形缓冲池会把实例搬到任意位置，别让包围盒误剔除
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.count = DUST_CAPACITY;

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const particles = [];
  for (let i = 0; i < DUST_CAPACITY; i++) {
    mesh.setMatrixAt(i, hidden);
    mesh.setColorAt(i, color.setHex(WARM_TONES[0]));
    particles.push({
      life: 0, maxLife: 1, x: 0, y: 0, z: 0,
      vx: 0, vy: 0, vz: 0, size: DUST_BASE_SIZE, spin: 0,
      tone: WARM_TONES[0], active: false
    });
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);

  let cursor = 0;

  // intensity 越大，一次扬起的颗粒越多、寿命越长、团块越大。
  // surface='gravel' 时改用浅色细尘，并降低上升速度/体积，模拟碎石土路被车轮卷起的干尘。
  function emit(x, z, intensity = 1, baseY = 0, surface = 'grass') {
    const n = Math.max(3, Math.min(8, Math.round(3 + intensity * 3)));
    const gravel = surface === 'gravel';
    const tones = gravel ? GRAVEL_TONES : WARM_TONES;
    for (let k = 0; k < n; k++) {
      const p = particles[cursor];
      cursor = (cursor + 1) % DUST_CAPACITY;
      const a = Math.random() * Math.PI * 2;
      const r = 0.12 + Math.random() * 0.42;
      p.x = x + Math.cos(a) * r * 0.4;
      p.z = z + Math.sin(a) * r * 0.4;
      p.y = baseY + 0.05 + Math.random() * (gravel ? 0.1 : 0.12);
      p.vx = Math.cos(a) * r * (0.55 + Math.random() * 0.5);
      p.vz = Math.sin(a) * r * (0.55 + Math.random() * 0.5);
      p.vy = (gravel ? 0.24 : 0.35) + Math.random() * (gravel ? 0.42 : 0.65);
      p.maxLife = 0.55 + Math.random() * 0.45 + intensity * 0.12;
      p.life = p.maxLife;
      p.size = DUST_BASE_SIZE * (0.7 + Math.random() * 0.6) * (0.75 + intensity * 0.35) * (gravel ? 0.86 : 1);
      p.spin = (Math.random() - 0.5) * 3;
      p.tone = tones[(Math.random() * tones.length) | 0];
      p.active = true;
    }
  }

  function update(dt) {
    if (!(dt > 0)) return;
    let dirty = false;
    for (let i = 0; i < DUST_CAPACITY; i++) {
      const p = particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        mesh.setMatrixAt(i, hidden);
        dirty = true;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 0.9 * dt;
      const drag = Math.exp(-1.8 * dt);
      p.vx *= drag;
      p.vz *= drag;
      if (p.y < 0.035) { p.y = 0.035; p.vy = 0; }

      // 前 28% 迅速膨胀，之后随寿命线性收缩到 0 —— 暖色尘团"鼓一下再散掉"。
      const u = 1 - p.life / p.maxLife;
      const grow = Math.min(1, u / 0.28);
      const fade = u <= 0.28 ? 1 : Math.max(0, (1 - u) / 0.72);
      const s = p.size * (0.25 + 1.15 * grow) * fade;
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(p.spin * u, p.spin * u * 0.7, 0);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.setHex(p.tone).multiplyScalar(1 - 0.35 * u));
      dirty = true;
    }
    if (dirty) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  function countActive() {
    let n = 0;
    for (const p of particles) if (p.active) n++;
    return n;
  }

  return { mesh, material, particles, emit, update, countActive };
}
