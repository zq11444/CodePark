import * as THREE from 'three';
import { TIMELINE_NODES } from './projects.js';
import { GROUND_SIZE, LIMIT, HORIZON, buildEnvironment, makeContactShadow, updateTrees } from './env.js';
import {
  buildSiteTitleSculpture, knockDownLetter, syncLetterCollision, updateFallenLetters, letterOBB
} from './statues.js';
import {
  buildShowcases, updateShowcases, findActiveShowcase, getTeleportTarget, getShowcaseView
} from './showcase.js';

/* ============================================================
 * DRIVE LAND · 核心主循环
 * ------------------------------------------------------------
 * 世界搭建在 env.js / statues.js / showcase.js；本文件只保留：
 * 渲染器与灯光 / 小车驾驶物理 / 多轮碰撞求解器 / 相机丝滑切换 / UI 弹窗
 * 纯 JS 计算，无外部物理引擎，无外部模型与贴图。
 * ============================================================ */

// ------------------------------------------------------------
// 1. 渲染器 / 场景 / 相机 / 灯光
// ------------------------------------------------------------
const canvas = document.querySelector('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fc4e8);
scene.fog = new THREE.Fog(HORIZON, 70, 250);

const camera = new THREE.PerspectiveCamera(
  60, window.innerWidth / window.innerHeight, 0.1, 800
);

scene.add(new THREE.AmbientLight(0xffffff, 0.32));
scene.add(new THREE.HemisphereLight(0xffd9a8, 0x7a8f96, 0.78));

// 约 33° 仰角的午后斜阳，2048² PCFSoft 阴影每帧跟随小车
const SUN_OFFSET = new THREE.Vector3(35, 26, 18);
const sun = new THREE.DirectionalLight(0xfff0d4, 2.1);
sun.position.copy(SUN_OFFSET);
sun.target.position.set(0, 0, 0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -46;
sun.shadow.camera.right = 46;
sun.shadow.camera.top = 46;
sun.shadow.camera.bottom = -46;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 180;
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);

// ------------------------------------------------------------
// 2. 共享物理状态
// ------------------------------------------------------------
const obstacles = [];
const trees = [];
const staticBoxes = [];

// 静态实心圆障碍：树干 / 岩石共用，质量无穷大、位置永远不动
function registerStaticPedestal(x, z, radius, kind = 'pedestal') {
  trees.push({
    x, z, radius, pivot: null, kind,
    swayX: 0, swayZ: 0, swayVelX: 0, swayVelZ: 0
  });
}

// 静态矩形障碍：每个 3D 展板一整块 AABB（立柱 + 屏幕 + 背框 + 横梁），
// 小车双圆和动态积木/字母都无法从中间穿过。
function registerStaticBox(minX, minZ, maxX, maxZ, kind = 'showcase') {
  staticBoxes.push({
    minX, minZ, maxX, maxZ, kind,
    box: { min: { x: minX, z: minZ }, max: { x: maxX, z: maxZ } }
  });
}

function syncObstacleBox(o) {
  o.box.min.set(o.x - o.w / 2, o.minY, o.z - o.d / 2);
  o.box.max.set(o.x + o.w / 2, o.maxY, o.z + o.d / 2);
}

// 所有推开操作都走这里：石雕字母平移视觉 Mesh 后立刻用 Box3 重算碰撞盒，
// 因此倒地 / 旋转 / 叠压时视觉模型与碰撞盒永远一致。
function moveObstacle(o, dx, dz) {
  o.x += dx;
  o.z += dz;
  if (o.isLetter && o.mesh) {
    o.mesh.position.x += dx;
    o.mesh.position.z += dz;
    o.baseX = o.mesh.position.x;
    o.baseZ = o.mesh.position.z;
    syncLetterCollision(o);
  } else {
    syncObstacleBox(o);
  }
}

// ------------------------------------------------------------
// 3. 世界搭建（其余模块只接收 context，不反向依赖 main.js）
// ------------------------------------------------------------
const worldCtx = {
  scene, renderer, obstacles, trees,
  registerStaticPedestal, registerStaticBox, makeContactShadow, syncObstacleBox
};
buildEnvironment(worldCtx);
buildSiteTitleSculpture(worldCtx);
buildShowcases(worldCtx);

// ------------------------------------------------------------
// 4. 小车：车身 / 车顶 / 车窗 / 4 个轮子 / 前后灯
// ------------------------------------------------------------
function createCar() {
  const car = new THREE.Group();
  const body = new THREE.Group();
  car.add(body);

  const mat = (color, extra = {}) =>
    new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05, flatShading: true, ...extra });

  const bodyMat = mat(0xff7864);
  const roofMat = mat(0xfff4e6);
  const glassMat = mat(0x37474f, { roughness: 0.25, metalness: 0.15 });
  const tireMat = mat(0x2d353c, { roughness: 0.95 });
  const rimMat = mat(0xeef3f5, { roughness: 0.35, metalness: 0.35 });
  const headMat = mat(0xfff6c4, { emissive: 0xffd76a, emissiveIntensity: 0.9, roughness: 0.3 });
  const tailMat = mat(0xff5252, { emissive: 0xc62828, emissiveIntensity: 0.6 });

  function addBox(geo, material, x, y, z) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    body.add(m);
    return m;
  }

  addBox(new THREE.BoxGeometry(2.0, 0.55, 3.4), bodyMat, 0, 0.72, 0);
  addBox(new THREE.BoxGeometry(1.86, 0.18, 1.05), bodyMat, 0, 1.02, 1.12);
  addBox(new THREE.BoxGeometry(1.62, 0.62, 1.55), roofMat, 0, 1.3, -0.34);
  addBox(new THREE.BoxGeometry(1.42, 0.42, 0.06), glassMat, 0, 1.34, 0.45);
  addBox(new THREE.BoxGeometry(1.42, 0.4, 0.06), glassMat, 0, 1.33, -1.13);
  addBox(new THREE.BoxGeometry(0.06, 0.4, 1.22), glassMat, 0.82, 1.34, -0.34);
  addBox(new THREE.BoxGeometry(0.06, 0.4, 1.22), glassMat, -0.82, 1.34, -0.34);

  const lampGeo = new THREE.SphereGeometry(0.15, 8, 6);
  for (const x of [-0.62, 0.62]) {
    const lamp = new THREE.Mesh(lampGeo, headMat);
    lamp.position.set(x, 0.84, 1.7);
    lamp.castShadow = true;
    body.add(lamp);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.06), tailMat);
    tail.position.set(x, 0.86, -1.72);
    body.add(tail);
  }

  const wheelGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.17, 0.17, 0.32, 10);
  hubGeo.rotateZ(Math.PI / 2);
  const frontPivots = [];
  const spinners = [];
  for (const z of [1.1, -1.1]) {
    for (const x of [-1.02, 1.02]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.42, z);
      car.add(pivot);
      const wheel = new THREE.Mesh(wheelGeo, tireMat);
      wheel.castShadow = true;
      pivot.add(wheel);
      const hub = new THREE.Mesh(hubGeo, rimMat);
      hub.castShadow = true;
      pivot.add(hub);
      spinners.push(wheel, hub);
      if (z > 0) frontPivots.push(pivot);
    }
  }
  return { car, body, frontPivots, spinners };
}

const { car, body, frontPivots, spinners } = createCar();
scene.add(car);

// ------------------------------------------------------------
// 5. 输入与驾驶参数
// ------------------------------------------------------------
const keys = Object.create(null);
const handled = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'
]);
window.addEventListener('keydown', (e) => {
  if (handled.has(e.code)) { keys[e.code] = true; e.preventDefault(); }
});
window.addEventListener('keyup', (e) => {
  if (handled.has(e.code)) { keys[e.code] = false; e.preventDefault(); }
});
window.addEventListener('blur', () => { for (const k of handled) keys[k] = false; });

const MAX_SPEED = 16;
const MAX_REVERSE = 7;
const ACCEL = 22;
const REVERSE_ACCEL = 17;
const DRAG = 1.0;
const BRAKE_DAMP = 5.5;
const WHEELBASE = 2.2;
const MAX_STEER = 0.55;
const WHEEL_RADIUS = 0.4;

let speed = 0;
let heading = 0;
let steerAngle = 0;

const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

// ------------------------------------------------------------
// 6. 碰撞求解器
// ------------------------------------------------------------
const CAR_MASS = 35;
const CAR_HALF_WIDTH = 1.17;
const CAR_HALF_LENGTH = 1.85;
const CAR_RADIUS = Math.sqrt(
  CAR_HALF_WIDTH * CAR_HALF_WIDTH + (CAR_HALF_LENGTH / 2) * (CAR_HALF_LENGTH / 2)
) + 0.03;
const CAR_CIRCLE_OFFSET = Math.sqrt(CAR_RADIUS * CAR_RADIUS - CAR_HALF_WIDTH * CAR_HALF_WIDTH);

const COLLISION_ITERATIONS = 5;    // 每帧 5 次完整分离：站立 vs 倒地、倒地 vs 倒地全部覆盖
const DRIVE_SUBSTEPS = 2;
const BLOCK_DAMPING = 0.9;
const BLOCK_LIMIT = GROUND_SIZE / 2 - 0.4;
const MAX_BLOCK_SPEED = 14;
const RESTITUTION = 0.05;
const TREE_SPEED_SCALE = 0.3;
const TREE_BLOCK_RESTITUTION = 0.45;

const SHAKE_SCORE_THRESHOLD = 1.6;
const SHAKE_GAIN = 0.008;
const SHAKE_MAX = 0.16;
const SHAKE_DURATION = 0.14;
const SUSPENSION_STIFFNESS = 90;
const SUSPENSION_DAMPING = 13;
const IMPACT_MIN_SPEED = 2.2;
const IMPACT_COOLDOWN = 0.35;

let impulseThisFrame = new Set();

const frameImpact = { score: 0, totalLoss: 0, dirX: 0, dirZ: 0, front: 0, side: 0 };

let cameraShakeAmp = 0;
let cameraShakeDirX = 0;
let cameraShakeDirZ = 0;
let cameraShakeTime = 0;
let bodyPitch = 0;
let bodyPitchVel = 0;
let bodyRoll = 0;
let bodyRollVel = 0;

let treeHitThisFrame = false;
let treeHitStrength = 0;
let treeHitDirX = 0;
let treeHitDirZ = 0;
let treeHitTarget = null;
let impactCooldown = 0;

function circleBoxPenetration(cx, cz, r, box) {
  const px = clamp(cx, box.min.x, box.max.x);
  const pz = clamp(cz, box.min.z, box.max.z);
  let dx = cx - px;
  let dz = cz - pz;
  const distSq = dx * dx + dz * dz;
  if (distSq >= r * r) return null;
  if (distSq > 1e-10) {
    const dist = Math.sqrt(distSq);
    return { nx: dx / dist, nz: dz / dist, overlap: r - dist };
  }
  const left = cx - box.min.x;
  const right = box.max.x - cx;
  const back = cz - box.min.z;
  const front = box.max.z - cz;
  const m = Math.min(left, right, back, front);
  if (m === left) return { nx: -1, nz: 0, overlap: left + r };
  if (m === right) return { nx: 1, nz: 0, overlap: right + r };
  if (m === back) return { nx: 0, nz: -1, overlap: back + r };
  return { nx: 0, nz: 1, overlap: front + r };
}

// 小车圆 vs 字母 OBB：把圆心绕 OBB 中心逆向旋转 -yaw 到字母局部坐标系，
// 用贴合真实长宽的紧凑盒做 Circle-vs-Box，再把分离法线转回世界坐标系。
// 相比轴对齐 Box3，旋转 45° 的字母不再产生巨大的隐形"空气角"。
function circleObbPenetration(cx, cz, r, obb) {
  const dx = cx - obb.cx;
  const dz = cz - obb.cz;
  // 世界向量投影到 OBB 局部轴：局部 = R(-yaw) * 世界 = [[c,-s],[s,c]] * 世界
  const lx = dx * obb.c - dz * obb.s;
  const lz = dx * obb.s + dz * obb.c;
  const box = {
    min: { x: -obb.hw, z: -obb.hd },
    max: { x: obb.hw, z: obb.hd }
  };
  const hit = circleBoxPenetration(lx, lz, r, box);
  if (!hit) return null;
  // 法线局部 -> 世界：世界 = R(yaw) * 局部 = [[c,s],[-s,c]] * 局部
  return {
    nx: hit.nx * obb.c + hit.nz * obb.s,
    nz: -hit.nx * obb.s + hit.nz * obb.c,
    overlap: hit.overlap
  };
}

function circleCirclePenetration(ax, az, ar, bx, bz, br) {
  const dx = ax - bx;
  const dz = az - bz;
  const distSq = dx * dx + dz * dz;
  const sum = ar + br;
  if (distSq >= sum * sum) return null;
  const dist = Math.sqrt(distSq);
  if (dist > 1e-8) return { nx: dx / dist, nz: dz / dist, overlap: sum - dist };
  return { nx: 1, nz: 0, overlap: sum };
}

function getCarCircleCenters() {
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  const ox = s * CAR_CIRCLE_OFFSET;
  const oz = c * CAR_CIRCLE_OFFSET;
  return [
    { x: car.position.x + ox, z: car.position.z + oz },
    { x: car.position.x - ox, z: car.position.z - oz }
  ];
}

function resolveCarTrees() {
  for (const t of trees) {
    for (const center of getCarCircleCenters()) {
      const hit = circleCirclePenetration(center.x, center.z, CAR_RADIUS, t.x, t.z, t.radius);
      if (!hit) continue;
      car.position.x += hit.nx * hit.overlap;
      car.position.z += hit.nz * hit.overlap;
      if (!treeHitThisFrame || hit.overlap > treeHitStrength) {
        treeHitThisFrame = true;
        treeHitStrength = hit.overlap;
        treeHitDirX = hit.nx;
        treeHitDirZ = hit.nz;
        treeHitTarget = t;
      }
    }
  }
}

function resolveBlockTrees() {
  for (const o of obstacles) {
    for (const t of trees) {
      const hit = circleBoxPenetration(t.x, t.z, t.radius, o.box);
      if (!hit) continue;
      moveObstacle(o, -hit.nx * hit.overlap, -hit.nz * hit.overlap);
      const towardTree = o.vx * hit.nx + o.vz * hit.nz;
      if (towardTree > 0) {
        o.vx -= (1 + TREE_BLOCK_RESTITUTION) * towardTree * hit.nx;
        o.vz -= (1 + TREE_BLOCK_RESTITUTION) * towardTree * hit.nz;
        applyWobble(o, -hit.nx, -hit.nz, towardTree);
      }
    }
  }
}

// 静态 AABB（整块展板）：小车双圆逐一投影，展板永远不动，撞击按树撞同款结算
function resolveCarStaticBoxes() {
  for (const b of staticBoxes) {
    for (const center of getCarCircleCenters()) {
      const hit = circleBoxPenetration(center.x, center.z, CAR_RADIUS, b.box);
      if (!hit) continue;
      car.position.x += hit.nx * hit.overlap;
      car.position.z += hit.nz * hit.overlap;
      if (!treeHitThisFrame || hit.overlap > treeHitStrength) {
        treeHitThisFrame = true;
        treeHitStrength = hit.overlap;
        treeHitDirX = hit.nx;
        treeHitDirZ = hit.nz;
        treeHitTarget = null;
      }
    }
  }
}

// 静态 AABB vs 动态障碍：沿最小穿透轴推出去，反射速度并带一点摇晃
function resolveBlockStaticBoxes() {
  for (const o of obstacles) {
    for (const b of staticBoxes) {
      const bcx = (b.minX + b.maxX) / 2;
      const bcz = (b.minZ + b.maxZ) / 2;
      const overlapX = (o.w + b.maxX - b.minX) / 2 - Math.abs(o.x - bcx);
      const overlapZ = (o.d + b.maxZ - b.minZ) / 2 - Math.abs(o.z - bcz);
      if (overlapX <= 0 || overlapZ <= 0) continue;
      let nx = 0;
      let nz = 0;
      let overlap;
      if (overlapX < overlapZ) {
        nx = o.x >= bcx ? 1 : -1;
        overlap = overlapX;
      } else {
        nz = o.z >= bcz ? 1 : -1;
        overlap = overlapZ;
      }
      moveObstacle(o, nx * overlap, nz * overlap);
      const towardBox = -(o.vx * nx + o.vz * nz);
      if (towardBox > 0) {
        o.vx += (1 + TREE_BLOCK_RESTITUTION) * towardBox * nx;
        o.vz += (1 + TREE_BLOCK_RESTITUTION) * towardBox * nz;
        applyWobble(o, -nx, -nz, towardBox);
      }
    }
  }
}

function applyTreeImpact() {
  if (!treeHitThisFrame) return;
  const before = Math.abs(speed);
  const carVX = forward.x * speed;
  const carVZ = forward.z * speed;
  const approach = Math.max(0, -(carVX * treeHitDirX + carVZ * treeHitDirZ));
  const t = before > 1e-6 ? clamp(approach / before, 0, 1) : 0;
  speed *= 0.9 + (TREE_SPEED_SCALE - 0.9) * t;
  const loss = before - Math.abs(speed);
  recordImpact(loss, 0.5 + 1.5 * t, treeHitDirX, treeHitDirZ);
  if (treeHitTarget && treeHitTarget.pivot) {
    const kick = clamp(approach * 0.06, 0.05, 1.0);
    treeHitTarget.swayVelX += treeHitDirZ * kick;
    treeHitTarget.swayVelZ -= treeHitDirX * kick;
  }
}

function applyWobble(o, nx, nz, strength) {
  const kick = clamp(strength * 0.1, 0, 2.6);
  o.tiltVelX += nz * kick;
  o.tiltVelZ -= nx * kick;
}

function recordImpact(loss, massFactor, nx, nz) {
  if (loss <= 0) return;
  frameImpact.totalLoss += loss;
  const score = loss * massFactor;
  if (score <= frameImpact.score) return;
  frameImpact.score = score;
  frameImpact.dirX = nx;
  frameImpact.dirZ = nz;
  const rightX = Math.cos(heading);
  const rightZ = -Math.sin(heading);
  frameImpact.side = nx * rightX + nz * rightZ;
  frameImpact.front = -(nx * forward.x + nz * forward.z);
}

function applyFrameImpact() {
  const score = Math.max(frameImpact.score, frameImpact.totalLoss * 0.6);
  if (score <= 0) return;
  const kick = clamp(score * 0.006, 0.002, 0.16);
  bodyPitchVel += frameImpact.front * kick;
  bodyRollVel += frameImpact.side * kick * 0.85;
  if (score > SHAKE_SCORE_THRESHOLD) {
    cameraShakeAmp = Math.max(cameraShakeAmp, Math.min(SHAKE_MAX, score * SHAKE_GAIN));
    cameraShakeDirX = frameImpact.dirX;
    cameraShakeDirZ = frameImpact.dirZ;
    cameraShakeTime = SHAKE_DURATION;
  }
}

function updateBodySuspension(dt, throttle) {
  let target = 0;
  if (throttle > 0) target = -0.012;
  else if (keys.Space) target = 0.014;
  else if (throttle < 0) target = 0.008;
  bodyPitchVel += ((target - bodyPitch) * SUSPENSION_STIFFNESS - bodyPitchVel * SUSPENSION_DAMPING) * dt;
  bodyPitch += bodyPitchVel * dt;
  bodyRollVel += ((0 - bodyRoll) * SUSPENSION_STIFFNESS - bodyRollVel * SUSPENSION_DAMPING) * dt;
  bodyRoll += bodyRollVel * dt;
  body.rotation.x = clamp(bodyPitch, -0.14, 0.14);
  body.rotation.z = clamp(bodyRoll, -0.14, 0.14);
}

function resolveCarObstacle(o, applyImpulse) {
  let hit = null;
  // 字母用跟随真实旋转角的紧凑 OBB（消除倒地后的空气角）；普通积木仍用 AABB
  const obb = o.isLetter && o.pivot ? letterOBB(o) : null;
  for (const center of getCarCircleCenters()) {
    const candidate = obb
      ? circleObbPenetration(center.x, center.z, CAR_RADIUS, obb)
      : circleBoxPenetration(center.x, center.z, CAR_RADIUS, o.box);
    if (candidate && (!hit || candidate.overlap > hit.overlap)) hit = candidate;
  }
  if (!hit) return;
  const { nx, nz, overlap } = hit;

  const blockRatio = CAR_MASS / (CAR_MASS + o.mass);
  moveObstacle(o, -nx * overlap * blockRatio, -nz * overlap * blockRatio);
  car.position.x += nx * overlap * (1 - blockRatio);
  car.position.z += nz * overlap * (1 - blockRatio);

  if (!applyImpulse || impulseThisFrame.has(o)) return;
  const carVX = forward.x * speed;
  const carVZ = forward.z * speed;
  const rel = (carVX - o.vx) * nx + (carVZ - o.vz) * nz;
  if (rel >= 0) return;

  const invMass = 1 / CAR_MASS + 1 / o.mass;
  const impulse = -(1 + RESTITUTION) * rel / invMass;
  const carDelta = impulse / CAR_MASS;
  const blockDelta = impulse / o.mass;
  o.vx -= nx * blockDelta;
  o.vz -= nz * blockDelta;
  impulseThisFrame.add(o);

  const speedBefore = Math.abs(speed);
  const newCarVX = carVX + nx * carDelta;
  const newCarVZ = carVZ + nz * carDelta;
  speed = newCarVX * forward.x + newCarVZ * forward.z;

  applyWobble(o, nx, nz, -rel);
  knockDownLetter(o, -nx, -nz, -rel);
  const loss = speedBefore - Math.abs(speed);
  recordImpact(loss, clamp(o.mass / CAR_MASS, 0.25, 2), nx, nz);
}

function resolveCarCollisions(applyImpulse) {
  for (const o of obstacles) resolveCarObstacle(o, applyImpulse);
}

function resolveBlockPairs() {
  for (let i = 0; i < obstacles.length; i++) {
    for (let j = i + 1; j < obstacles.length; j++) {
      const a = obstacles[i];
      const b = obstacles[j];
      if (a.maxY <= b.minY + 0.01 || b.maxY <= a.minY + 0.01) continue;
      const overlapX = (a.w + b.w) / 2 - Math.abs(a.x - b.x);
      const overlapZ = (a.d + b.d) / 2 - Math.abs(a.z - b.z);
      if (overlapX <= 0 || overlapZ <= 0) continue;
      const total = a.mass + b.mass;

      if (overlapX < overlapZ) {
        const nx = b.x >= a.x ? 1 : -1;
        moveObstacle(a, -nx * overlapX * (b.mass / total), 0);
        moveObstacle(b, nx * overlapX * (a.mass / total), 0);
        const rel = (a.vx - b.vx) * nx;
        if (rel > 0) {
          const impulse = (1 + RESTITUTION) * rel / (1 / a.mass + 1 / b.mass);
          a.vx -= nx * impulse / a.mass;
          b.vx += nx * impulse / b.mass;
          applyWobble(a, -nx, 0, rel);
          applyWobble(b, nx, 0, rel);
          knockDownLetter(a, -nx, 0, rel);
          knockDownLetter(b, nx, 0, rel);
        }
      } else {
        const nz = b.z >= a.z ? 1 : -1;
        moveObstacle(a, 0, -nz * overlapZ * (b.mass / total));
        moveObstacle(b, 0, nz * overlapZ * (a.mass / total));
        const rel = (a.vz - b.vz) * nz;
        if (rel > 0) {
          const impulse = (1 + RESTITUTION) * rel / (1 / a.mass + 1 / b.mass);
          a.vz -= nz * impulse / a.mass;
          b.vz += nz * impulse / b.mass;
          applyWobble(a, 0, -nz, rel);
          applyWobble(b, 0, nz, rel);
          knockDownLetter(a, 0, -nz, rel);
          knockDownLetter(b, 0, nz, rel);
        }
      }
    }
  }
}

// 5 轮完整分离，每轮末尾把小车从静态圆障碍旁推开，避免被挤进树 / 立柱
function resolveCollisions(applyImpulse) {
  for (let iter = 0; iter < COLLISION_ITERATIONS; iter++) {
    resolveCarCollisions(applyImpulse && iter === 0);
    resolveCarStaticBoxes();
    resolveBlockPairs();
    resolveBlockTrees();
    resolveBlockStaticBoxes();
    resolveCarCollisions(false);
    resolveCarStaticBoxes();
    resolveCarTrees();
  }
}

function updateBlocks(dt) {
  const damp = Math.pow(BLOCK_DAMPING, dt * 60);
  for (const o of obstacles) {
    if (o.vx !== 0 || o.vz !== 0) {
      const dx = o.vx * dt;
      const dz = o.vz * dt;
      moveObstacle(o, dx, dz);
      o.vx *= damp;
      o.vz *= damp;
      const sp = Math.hypot(o.vx, o.vz);
      if (sp > MAX_BLOCK_SPEED) {
        const k = MAX_BLOCK_SPEED / sp;
        o.vx *= k;
        o.vz *= k;
      }
      if (Math.abs(o.vx) < 0.01) o.vx = 0;
      if (Math.abs(o.vz) < 0.01) o.vz = 0;

      const bx = BLOCK_LIMIT - o.w / 2;
      const bz = BLOCK_LIMIT - o.d / 2;
      let corrX = 0;
      let corrZ = 0;
      if (o.x < -bx) { corrX = -bx - o.x; o.vx = Math.abs(o.vx) * 0.25; }
      else if (o.x > bx) { corrX = bx - o.x; o.vx = -Math.abs(o.vx) * 0.25; }
      if (o.z < -bz) { corrZ = -bz - o.z; o.vz = Math.abs(o.vz) * 0.25; }
      else if (o.z > bz) { corrZ = bz - o.z; o.vz = -Math.abs(o.vz) * 0.25; }
      if (corrX || corrZ) moveObstacle(o, corrX, corrZ);

      if (!o.isLetter) {
        o.mesh.position.set(o.x, o.meshY !== undefined ? o.meshY : o.minY + o.h / 2, o.z);
      }
    }
    if (o.isLetter) continue; // 字母用 pivot 做倒地，不能再叠加积木倾斜弹簧
    o.tiltVelX += (-o.tiltX * 80 - o.tiltVelX * 11) * dt;
    o.tiltVelZ += (-o.tiltZ * 80 - o.tiltVelZ * 11) * dt;
    o.tiltX += o.tiltVelX * dt;
    o.tiltZ += o.tiltVelZ * dt;
    if (Math.abs(o.tiltX) > 0.14) { o.tiltX = Math.sign(o.tiltX) * 0.14; o.tiltVelX *= -0.2; }
    if (Math.abs(o.tiltZ) > 0.14) { o.tiltZ = Math.sign(o.tiltZ) * 0.14; o.tiltVelZ *= -0.2; }
    o.mesh.rotation.x = o.tiltX;
    o.mesh.rotation.z = o.tiltZ;
  }
}

// ------------------------------------------------------------
// 7. 相机：驾驶视角 <-> 展示视角丝滑 lerp
// ------------------------------------------------------------
const CAM_OFFSET = new THREE.Vector3(0, 6.8, -16.5);
const lookAtTarget = new THREE.Vector3();
const cameraTmp = new THREE.Vector3();
const tmpDrivePos = new THREE.Vector3();
const tmpDriveLook = new THREE.Vector3();
const tmpFinalPos = new THREE.Vector3();
const tmpFinalLook = new THREE.Vector3();

let activeNode = null;
let showcaseNode = null;
let showcaseView = null;
let showcaseDwell = 0;
let showcaseBlend = 0;

function desiredCameraPosition(out) {
  cameraTmp.copy(CAM_OFFSET).applyAxisAngle(Y_AXIS, heading);
  return out.copy(car.position).add(cameraTmp);
}

desiredCameraPosition(camera.position);
lookAtTarget.copy(car.position).add(new THREE.Vector3(0, 1.8, 0));
camera.lookAt(lookAtTarget);

function exitShowcase() {
  showcaseNode = null;
  showcaseDwell = 0;
}

function updateCamera(dt) {
  const drivePos = desiredCameraPosition(tmpDrivePos);
  const driveLook = tmpDriveLook.copy(car.position).add(new THREE.Vector3(0, 1.8, 0));
  const want = showcaseNode ? 1 : 0;
  showcaseBlend += (want - showcaseBlend) * (1 - Math.exp(-5.5 * dt));

  let posTarget = drivePos;
  let lookTarget = driveLook;
  if (showcaseView) {
    posTarget = tmpFinalPos.copy(drivePos).lerp(showcaseView.position, showcaseBlend);
    lookTarget = tmpFinalLook.copy(driveLook).lerp(showcaseView.lookAt, showcaseBlend);
  }

  camera.position.lerp(posTarget, 1 - Math.exp(-6 * dt));
  lookAtTarget.lerp(lookTarget, 1 - Math.exp(-9 * dt));
  camera.lookAt(lookAtTarget);

  if (cameraShakeTime > 0) {
    cameraShakeTime = Math.max(0, cameraShakeTime - dt);
    const t = 1 - cameraShakeTime / SHAKE_DURATION;
    const curve = Math.cos((Math.PI / 2) * t) * (1 - t);
    const offset = cameraShakeAmp * curve;
    camera.position.x += cameraShakeDirX * offset;
    camera.position.z += cameraShakeDirZ * offset;
    if (cameraShakeTime === 0) cameraShakeAmp = 0;
  }
}

function updateSunShadow() {
  sun.position.set(
    car.position.x + SUN_OFFSET.x, car.position.y + SUN_OFFSET.y, car.position.z + SUN_OFFSET.z
  );
  sun.target.position.set(car.position.x, 0, car.position.z);
  sun.target.updateMatrixWorld();
}

// ------------------------------------------------------------
// 8. HUD / 时间轴 UI / Iframe 弹窗
// ------------------------------------------------------------
const speedEl = document.querySelector('#speed');
const gearEl = document.querySelector('#gear');
const timelineBar = document.querySelector('#timelineBar');
const nodeCard = document.querySelector('#nodeCard');
const nodeDateEl = document.querySelector('#nodeDate');
const nodeTitleEl = document.querySelector('#nodeTitle');
const nodeDescEl = document.querySelector('#nodeDesc');
const nodeActions = document.querySelector('#nodeActions');
const nodeHint = document.querySelector('#nodeHint');
const modal = document.querySelector('#modal');
const modalTitle = document.querySelector('#modalTitle');
const modalFrame = document.querySelector('#modalFrame');

let hudTimer = 0;
let modalOpen = false;
let teleport = null;

TIMELINE_NODES.forEach((node) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'timeline-node' + (node.status === 'published' ? ' is-published' : '');
  const dot = document.createElement('span');
  dot.className = 'timeline-node__dot';
  const date = document.createElement('span');
  date.className = 'timeline-node__date';
  date.textContent = node.date;
  const name = document.createElement('span');
  name.className = 'timeline-node__name';
  name.textContent = node.title;
  btn.append(dot, date, name);
  btn.addEventListener('click', () => startTeleport(node));
  timelineBar.appendChild(btn);
});

function updateHud(dt) {
  hudTimer += dt;
  if (hudTimer < 0.08) return;
  hudTimer = 0;
  speedEl.textContent = String(Math.round(Math.abs(speed) * 3.6));
  gearEl.textContent = speed > 0.15 ? 'D' : speed < -0.15 ? 'R' : 'N';
}

function updateNodeCard(node) {
  if (!node) {
    nodeCard.classList.remove('is-visible');
    return;
  }
  nodeDateEl.textContent = node.date;
  const published = node.status === 'published';
  nodeTitleEl.textContent = published ? `是否进入访问【${node.title}】？` : node.title;
  nodeDescEl.textContent = node.description;
  nodeActions.hidden = !published;
  nodeHint.hidden = published;
  nodeCard.classList.add('is-visible');
}

function updateNodeProximity(dt) {
  const found = findActiveShowcase(car.position);
  if (found !== activeNode) {
    activeNode = found;
    updateNodeCard(found);
    [...timelineBar.children].forEach((btn, i) => {
      btn.classList.toggle('is-active', TIMELINE_NODES[i] === found);
    });
  }

  // 驶入停车框并停稳后，镜头才切到展示视角；一踩油门/方向键立刻切回驾驶视角
  if (found && Math.abs(speed) < 1.4 && !modalOpen && !teleport) {
    showcaseDwell += dt;
    if (showcaseDwell > 0.4 && showcaseNode !== found) {
      showcaseNode = found;
      showcaseView = getShowcaseView(found);
    }
  } else {
    showcaseDwell = 0;
    if (found === null) exitShowcase();
  }
}

function startTeleport(node) {
  const target = getTeleportTarget(node);
  teleport = {
    fromX: car.position.x, fromZ: car.position.z,
    toX: target.x, toZ: target.z, t: 0
  };
  speed = 0;
  heading = target.heading;
  exitShowcase();
  for (const k of handled) keys[k] = false;
}

function openPreview(node) {
  if (!node || node.status !== 'published') return;
  modalTitle.textContent = node.title;
  modalFrame.src = node.url;
  modalOpen = true;
  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');
  for (const k of handled) keys[k] = false;
  exitShowcase();
}

function closePreview() {
  if (!modalOpen) return;
  modalOpen = false;
  modal.classList.remove('is-open');
  modal.setAttribute('aria-hidden', 'true');
  modalFrame.src = 'about:blank';
}

function openInNewTab(node) {
  if (!node || !node.url) return;
  window.open(node.url, '_blank', 'noopener,noreferrer');
}

document.querySelector('#btnPreview').addEventListener('click', () => openPreview(activeNode));
document.querySelector('#btnNewTab').addEventListener('click', () => openInNewTab(activeNode));
document.querySelector('#btnResume').addEventListener('click', () => {
  exitShowcase();
  for (const k of handled) keys[k] = false;
});
document.querySelector('#btnModalNewTab').addEventListener('click', () => openInNewTab(activeNode));
document.querySelector('#btnModalClose').addEventListener('click', closePreview);
document.querySelector('#modalBackdrop').addEventListener('click', closePreview);

window.addEventListener('keydown', (e) => {
  if (modalOpen) {
    if (e.code === 'Escape') { closePreview(); e.preventDefault(); }
    return;
  }
  if ((e.code === 'KeyE' || e.code === 'Enter') && activeNode && activeNode.status === 'published') {
    openPreview(activeNode);
    e.preventDefault();
  }
});

// ------------------------------------------------------------
// 9. 主循环
// ------------------------------------------------------------
const clock = new THREE.Clock();
const forward = new THREE.Vector3();

function updateDriving(dt) {
  if (modalOpen) return;

  if (teleport) {
    teleport.t = Math.min(1, teleport.t + dt / 0.65);
    const u = teleport.t;
    const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    car.position.x = teleport.fromX + (teleport.toX - teleport.fromX) * e;
    car.position.z = teleport.fromZ + (teleport.toZ - teleport.fromZ) * e;
    car.rotation.y = heading;
    if (teleport.t >= 1) teleport = null;
    return;
  }

  let throttle = 0;
  if (keys.KeyW || keys.ArrowUp) throttle += 1;
  if (keys.KeyS || keys.ArrowDown) throttle -= 1;
  const steerInput = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
  if (throttle !== 0 || steerInput !== 0 || keys.Space) exitShowcase();

  impactCooldown = Math.max(0, impactCooldown - dt);

  if (throttle !== 0) {
    const opposing = speed !== 0 && Math.sign(speed) !== Math.sign(throttle);
    const base = throttle > 0 ? ACCEL : REVERSE_ACCEL;
    speed += throttle * base * (opposing ? 2.2 : 1) * dt;
  }
  speed *= Math.exp(-DRAG * dt);
  if (keys.Space) speed *= Math.exp(-BRAKE_DAMP * dt);
  speed = clamp(speed, -MAX_REVERSE, MAX_SPEED);
  if (Math.abs(speed) < 0.02) speed = 0;

  const steerLimit = MAX_STEER / (1 + Math.abs(speed) * 0.06);
  const targetSteer = steerInput * steerLimit;
  steerAngle += (targetSteer - steerAngle) * (1 - Math.exp(-11 * dt));
  if (speed !== 0) heading += (speed / WHEELBASE) * Math.tan(steerAngle) * dt;

  forward.set(Math.sin(heading), 0, Math.cos(heading));
  impulseThisFrame.clear();
  frameImpact.score = 0;
  frameImpact.totalLoss = 0;
  treeHitThisFrame = false;
  treeHitStrength = 0;
  treeHitDirX = 0;
  treeHitDirZ = 0;
  treeHitTarget = null;
  const subDt = dt / DRIVE_SUBSTEPS;
  for (let step = 0; step < DRIVE_SUBSTEPS; step++) {
    car.position.x += forward.x * speed * subDt;
    car.position.z += forward.z * speed * subDt;
    resolveCollisions(true);
  }

  const x = clamp(car.position.x, -LIMIT, LIMIT);
  const z = clamp(car.position.z, -LIMIT, LIMIT);
  const clampedX = x !== car.position.x;
  const clampedZ = z !== car.position.z;
  if (clampedX || clampedZ) {
    car.position.set(x, car.position.y, z);
    let nx = clampedX ? (x > 0 ? -1 : 1) : 0;
    let nz = clampedZ ? (z > 0 ? -1 : 1) : 0;
    const len = Math.hypot(nx, nz) || 1;
    nx /= len; nz /= len;
    const approach = -(forward.x * speed * nx + forward.z * speed * nz);
    if (approach >= IMPACT_MIN_SPEED && impactCooldown <= 0) {
      const before = Math.abs(speed);
      speed *= 0.35;
      recordImpact(before - Math.abs(speed), 2, nx, nz);
      impactCooldown = IMPACT_COOLDOWN;
    } else {
      speed *= 0.5;
    }
  }

  if (treeHitThisFrame) {
    const approach = Math.max(0, -(forward.x * speed * treeHitDirX + forward.z * speed * treeHitDirZ));
    if (approach >= IMPACT_MIN_SPEED && impactCooldown <= 0) {
      applyTreeImpact();
      impactCooldown = IMPACT_COOLDOWN;
    } else {
      speed *= 0.5;
    }
  }

  applyFrameImpact();
  updateBodySuspension(dt, throttle);
  car.rotation.y = heading;
  for (const pivot of frontPivots) pivot.rotation.y = steerAngle;
  const spinDelta = (speed / WHEEL_RADIUS) * dt;
  for (const spinner of spinners) spinner.rotation.x += spinDelta;
}

function animate() {
  const dt = Math.min(clock.getDelta(), 0.05);
  updateDriving(dt);
  updateBlocks(dt);
  updateFallenLetters(dt, obstacles); // 每帧 Box3.setFromObject 刷新真实碰撞盒
  updateTrees(dt);
  updateNodeProximity(dt);
  updateShowcases();
  updateCamera(dt);
  updateSunShadow();
  updateHud(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
});

animate();

requestAnimationFrame(() => {
  document.querySelector('#loading')?.classList.add('is-hidden');
});
