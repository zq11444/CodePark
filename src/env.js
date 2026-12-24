import * as THREE from 'three';
import { orchardMeshes, buildOrchardHorizon } from './orchard.js';
import { buildMeadow, meadowValue, shadeMeadowGround } from './meadow.js';
import { TIMELINE_NODES } from './projects.js';
import {
  GARAGE_X, GARAGE_Z, GARAGE_PAD_HALF_W, GARAGE_PAD_HALF_D, BOARD_BACK, BOARD_HALF_W
} from './showcase.js';
import { skyMaterial } from './atmosphere.js';
import { stylizeMaterial, getWindTime, MOODS, skyWeights, skyClock } from './stylize.js';
import { getEnvironmentKit, createKitMaterial } from './environment-assets.js';
import { baseTerrainHeight, createTerrainField, smoothstep } from './terrain.js';

/* ============================================================
 * env.js · 沙盘环境与统一公路
 * ------------------------------------------------------------
 * 天空渐变穹顶 / 雾 / 起伏高度场 / 远景森林与边界密林 / 低模草叶碎石 /
 * 宽主路 + 接入山脚车库预留地的碎石土路 / 河道 / 松树 / 岩石 / 玩具积木
 * ============================================================ */

export const GROUND_SIZE = 180;
export const LIMIT = GROUND_SIZE / 2 - 2.5;
export const HORIZON = 0xf0a978; // 傍晚暖橙地平线，与天空穹顶地平线严格一致，无土黄色断层

// 双道路宽度与预留地：主路为真实几何的双车道公路，碎石路接入山脚车库预留地。
const MAIN_ROAD_HALF_WIDTH = 3.2;
const MAIN_ROAD_SHOULDER = 0.7;
const GRAVEL_ROAD_HALF_WIDTH = 1.72;
const GRAVEL_ROAD_SHOULDER = 0.55;
const ROAD_HALF_WIDTH = GRAVEL_ROAD_HALF_WIDTH;
export const RESERVED_GARAGE = Object.freeze({ x: -78, z: 26, radius: 5.4, y: 0.55 });
export const RESERVED_EXHIBIT = Object.freeze({ x: 26, z: 2, radius: 7.0, y: 0 });
const RIVER_SPEC = Object.freeze({
  halfWidth: 3.1,
  bankWidth: 2.2,
  blend: 5.0,
  bedY: -0.95,
  bankY: 0.30,
  waterY: 0.04,
  collisionRadius: 5.4
});

// 河道波浪参数：中心峰值 0.04 + 0.160 + 0.055 + 0.025 = 0.28 < 岸顶 0.30；
// 中心谷值 0.04 - 0.24 = -0.20 > 河床中心 -0.88，波谷不穿底。
const RIVER_WAVE = Object.freeze({
  a1: 0.160,          // 主行波
  a2: 0.055,          // 次行波
  a3: 0.025,          // 横向波
  bankEdgeFactor: 0.55,
  cycles1: 9,         // 主波长约总长的 1/9（约 21m）
  cycles2: 19,        // 次波长约总长的 1/19（约 10m）
  speed1: 3.0,        // 主波相位速度 m/s
  speed2: 4.0,        // 次波相位速度 m/s
  crossSpeed: 1.1
});
// 水面网格的半宽在 0.8–1.0×RIVER_SPEC.halfWidth 之间变化，最窄为 2.48m；
// 河床横向收到 ±2.45m，保证任何一段河床顶点都处在水面覆盖范围内，不会从水边露出。
// 高度全部低于理论最低水面 -0.20m：最高外列 -0.30，叠加 ±0.012 抖动后最高 -0.288。
const RIVER_END_TAPER_LENGTH = 5.0; // 视觉延长段最外端收束长度（米）
// 水面视觉半宽大于 RIVER_SPEC.halfWidth：水面向两侧铺进河岸坡面，
// 最终由地形与水面的交线裁出自然岸线，避免出现直截面水边。
const RIVER_VISUAL_HALF_WIDTH = 5.2;
// 视觉河道在地图外继续延伸 50m，末端藏进远景林脊和雾里。
const RIVER_VISUAL_EXTENSION = 50;
const RIVER_BED_GRAVEL = Object.freeze({
  lateral: [-2.45, -1.75, -0.88, 0, 0.88, 1.75, 2.45],
  height: [-0.30, -0.50, -0.72, -0.88, -0.72, -0.50, -0.30],
  colors: [0x6f6a4c, 0x8a7a5c, 0x5d5140, 0x35382f, 0x5d5140, 0x8a7a5c, 0x6f6a4c]
});

// 由 main.js 注入的共享状态；函数签名保持简单，便于单元测试提取
let scene = null;
let trees = [];
let obstacles = [];
let windLines = null;   // 低空风线池（8 条，1 个 InstancedMesh）
let skyDome = null;     // P2-2：天空穹顶引用，氛围切换时混合三档天空
let lampPosts = [];     // 路灯柱独立静态圆碰撞（绝不混入 trees[]）
let lampGlow = null;    // 路灯灯罩材质，供氛围切换联动
let streetlightHeads = []; // 灯头悬空世界坐标（uLamps 用），不是柱脚
let registerStaticPedestal = () => {};
let syncObstacleBox = () => {};

// 地形 / 双路 / 河道的运行时数据；buildEnvironment 开始时一次性建立。
let terrainField = null;
let mainRoadPlan = null;
let gravelRoadPlan = null;
let riverPlan = null;
let riverWater = null;   // 河道水面动画状态：每帧由 updateRiverWater 推动真实顶点
let terrainMesh = null;  // 静态 AO 烘焙目标：Terrain_Heightfield 的顶点色
let terrainBaseColors = null;
let horizonForestEntries = []; // 边界森林 AO 遮挡源（构建地形时收集）
let staticAOBakeInfo = null;  // 烘焙统计，便于验证 / 调参
const riverSamples = [];

export function setupEnvContext(ctx) {
  scene = ctx.scene;
  trees = ctx.trees;
  obstacles = ctx.obstacles;
  lampPosts = ctx.lampPosts || [];
  streetlightHeads = [];
  registerStaticPedestal = ctx.registerStaticPedestal;
  syncObstacleBox = ctx.syncObstacleBox;
}

// 车辆与摆件共用的最终地表高度（包含平台整平、河道下切和道路切坡）。
export function getTerrainHeightAt(x, z) {
  return terrainField ? terrainField.heightAt(x, z) : 0;
}

export function getTerrainNormalAt(x, z) {
  if (!terrainField) return [0, 1, 0];
  return terrainField.normalAt(x, z);
}

export function getRoadInfoAt(x, z) {
  return terrainField ? terrainField.roadInfoAt(x, z) : null;
}

// ------------------------------------------------------------
// 天空 / 雾 / 地面 / 远山
// ------------------------------------------------------------
export function makeSkyDome(targetScene, horizon = HORIZON) {
  const cv = document.createElement('canvas');
  // The three ramps share a texture. Changes of mood only blend their weights.
  cv.width = 48;
  cv.height = 512;
  const ctx = cv.getContext('2d');
  const skies = [MOODS.day.sky, MOODS.sunset.sky, MOODS.night.sky];
  skies.forEach((sky, i) => {
    const h = '#' + (i === 1 ? horizon : sky.horizon).toString(16).padStart(6, '0');
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0.00, sky.top);
    g.addColorStop(0.20, sky.upper);
    g.addColorStop(0.34, sky.mid);
    g.addColorStop(0.49, sky.warm);
    g.addColorStop(0.62, h);
    g.addColorStop(1.00, h);
    ctx.fillStyle = g;
    ctx.fillRect(i*16, 0, 16, 512);
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(480, 32, 16),
    skyMaterial(tex, skyWeights, skyClock)
  );
  dome.name = 'PaintedSky';
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  targetScene.add(dome);
  dome.repaintSky = (sky) => {
    const index = skies.indexOf(sky);
    if (index >= 0) skyWeights.set(0, 0, 0).setComponent(index, 1);
  };
  return dome;
}

// P2-2 氛围切换入口：只更新天空权重，不改几何 / 材质类。
export function applySkyMood(sky) {
  if (skyDome && typeof skyDome.repaintSky === 'function') skyDome.repaintSky(sky);
}

// 纯哑光细颗粒草地：无正弦波/网格/方向性花纹，也不做 repeat 平铺，
// 一张纹理一次性铺满整片地面，杜绝横条纹与拼接缝；细节交给 3D 草丛与碎石。
export function makeGrassTexture(renderer) {
  const size = 1024;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#528953';
  ctx.fillRect(0, 0, size, size);
  // P1-2：大尺度柔和色块起伏 —— 少量超大半径径向渐变叠加，打破纯色平板感。
  // 无周期/无 repeat/无三角函数，绝不会产生横条纹；保留 P0 傍晚草绿对比度。
  if (ctx.createRadialGradient) {
    const patches = [
      [0.18, 0.24, 0.44, 'rgba(150,176,104,0.16)', 'rgba(150,176,104,0)'],
      [0.78, 0.16, 0.40, 'rgba(96,124,72,0.14)', 'rgba(96,124,72,0)'],
      [0.62, 0.74, 0.46, 'rgba(166,180,110,0.12)', 'rgba(166,180,110,0)'],
      [0.28, 0.82, 0.38, 'rgba(84,110,66,0.13)', 'rgba(84,110,66,0)'],
      [0.50, 0.48, 0.30, 'rgba(138,160,96,0.10)', 'rgba(138,160,96,0)']
    ];
    for (const [px, py, pr, inner, outer] of patches) {
      const g = ctx.createRadialGradient(
        px * size, py * size, size * 0.02,
        px * size, py * size, pr * size
      );
      g.addColorStop(0, inner);
      g.addColorStop(1, outer);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, size, size);
    }
  }
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  const ch = (v) => Math.min(255, Math.max(0, v));
  for (let i = 0; i < data.length; i += 4) {
    const pixel = i / 4;
    const field = typeof meadowValue === 'function'
      ? meadowValue((pixel % size) / size, 1 - Math.floor(pixel / size) / size) : .5;
    const n = (Math.random() - 0.5) * 4 + (field - .5) * 69;
    data[i] = ch(data[i] + n * 0.96);
    data[i + 1] = ch(data[i + 1] + n);
    data[i + 2] = ch(data[i + 2] + n * 0.55);
  }
  ctx.putImageData(img, 0, 0);
  // 稀疏无规律细色点，纯随机分布，不形成任何周期性纹理
  for (let i = 0; i < 1200; i++) {
    ctx.fillStyle = Math.random() > 0.5
      ? 'rgba(255,255,255,0.014)' : 'rgba(24,42,20,0.018)';
    ctx.fillRect(Math.random() * size, Math.random() * size, 1, 1);
  }
  const tex = new THREE.CanvasTexture(cv);
  // 不设置 repeat：wrap 保持默认 ClampToEdge，整张图 1:1 覆盖地面
  if (renderer && renderer.capabilities) tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function terrainColorAt(x, z, height) {
  const edge = Math.max(Math.abs(x), Math.abs(z));
  const dry = smoothstep(0.5, 2.6, height);
  const rim = smoothstep(72, 88, edge);
  const grain = 0.5 + 0.5 * Math.sin(x * 0.17 + Math.sin(z * 0.11) * 2.2);
  return [
    0.92 + dry * 0.05 - rim * 0.28 + grain * 0.025,
    0.98 + dry * 0.01 - rim * 0.20 + grain * 0.03,
    0.84 - dry * 0.08 - rim * 0.24 + grain * 0.02
  ];
}

function buildTerrain(renderer) {
  const grassTex = makeGrassTexture(renderer);
  // 1.5m 网格的真实高度场；中央营地低地沿用 y=0 基准，外围逐渐抬成山丘。
  const SEGMENTS = 120;
  const step = GROUND_SIZE / SEGMENTS;
  const half = GROUND_SIZE / 2;
  const positions = [];
  const colors = [];
  const uvs = [];
  const indices = [];
  for (let j = 0; j <= SEGMENTS; j++) {
    const z = -half + j * step;
    for (let i = 0; i <= SEGMENTS; i++) {
      const x = -half + i * step;
      const y = getTerrainHeightAt(x, z);
      positions.push(x, y, z);
      uvs.push((x + half) / GROUND_SIZE, (z + half) / GROUND_SIZE);
      const c = terrainColorAt(x, z, y);
      colors.push(c[0], c[1], c[2]);
    }
  }
  const row = SEGMENTS + 1;
  for (let j = 0; j < SEGMENTS; j++) {
    for (let i = 0; i < SEGMENTS; i++) {
      const a = j * row + i;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const terrainGeo = new THREE.BufferGeometry();
  terrainGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  terrainGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  terrainGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  terrainGeo.setIndex(indices);
  terrainGeo.computeVertexNormals();
  const ground = new THREE.Mesh(
    terrainGeo,
    new THREE.MeshStandardMaterial({
      color: 0xffffff, map: grassTex, roughness: 1, metalness: 0,
      vertexColors: true, flatShading: true
    })
  );
  shadeMeadowGround(ground.material);
  ground.name = 'Terrain_Heightfield';
  ground.receiveShadow = true;
  terrainMesh = ground;
  terrainBaseColors = new Float32Array(colors);
  scene.add(ground);

  // 远景地面：保留整张 620m 草地平面，但强制它最先渲染且不写深度。
  // 这样它只负责地图外背景，不会再把河床/地形/波谷水面深度挡住；
  // 同时地图边界不会出现背景被挖空的黑/天天空洞。
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(620, 620),
    new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1, metalness: 0 })
  );
  backdrop.name = 'Backdrop_GrassUnderlay';
  backdrop.material.depthWrite = false;
  // 天空穹顶是 renderOrder -10；背景放在 -9，既在天空之后、又在地形/水体之前。
  backdrop.renderOrder = -9;
  backdrop.rotation.x = -Math.PI / 2;
  backdrop.position.y = -0.03;
  scene.add(backdrop);

  buildForestHorizon();
}

// ------------------------------------------------------------
// 远景与边界植被
// 不再使用孤立山锥：边界是密林 + 连续林脊，地图外再叠一圈森林山脊。
// ------------------------------------------------------------
function seededRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildConiferGeometry(tiers) {
  const positions = [];
  const colors = [];
  const indices = [];
  const sides = 6;
  for (let tierIndex = 0; tierIndex < tiers.length; tierIndex++) {
    const tier = tiers[tierIndex];
    // 静态 AO 烘焙到树冠顶点色：底层冠层较暗，越往上越亮，形成林下遮挡感。
    const tierShade = 0.74 + 0.26 * (tiers.length > 1 ? tierIndex / (tiers.length - 1) : 1);
    const ringShade = tierShade * 0.80;
    const apex = positions.length / 3;
    positions.push(0, tier.y + tier.h, 0);
    colors.push(tierShade, tierShade, tierShade);
    const ring = positions.length / 3;
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * Math.PI * 2;
      positions.push(Math.cos(angle) * tier.r, tier.y, Math.sin(angle) * tier.r);
      colors.push(ringShade, ringShade, ringShade);
    }
    for (let i = 0; i < sides; i++) {
      indices.push(apex, ring + i, ring + ((i + 1) % sides));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function farRidgeHeight(angle) {
  return 6.2 + Math.sin(angle * 3 + 0.6) * 2.2 + Math.sin(angle * 7 + 1.7) * 1.1;
}

function farRidgeProfile(t) {
  return Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, t))), 0.75);
}

function buildFarRidgeMesh() {
  const segments = 96;
  const radii = [132, 146, 160, 176, 200];
  const positions = [];
  const colors = [];
  const indices = [];
  const baseColor = new THREE.Color(0x334942);
  const crestColor = new THREE.Color(0x5d735c);
  for (let rIndex = 0; rIndex < radii.length; rIndex++) {
    const radius = radii[rIndex];
    const t = (radius - radii[0]) / (radii[radii.length - 1] - radii[0]);
    const factor = farRidgeProfile(t);
    for (let s = 0; s < segments; s++) {
      const angle = (s / segments) * Math.PI * 2;
      const height = farRidgeHeight(angle) * factor;
      positions.push(Math.cos(angle) * radius, -0.05 + height, Math.sin(angle) * radius);
      const k = Math.min(1, height / 9);
      const c = baseColor.clone().lerp(crestColor, 0.25 + k * 0.6);
      colors.push(c.r, c.g, c.b);
    }
  }
  for (let rIndex = 0; rIndex < radii.length - 1; rIndex++) {
    for (let s = 0; s < segments; s++) {
      const next = (s + 1) % segments;
      const a = rIndex * segments + s;
      const b = rIndex * segments + next;
      const c = (rIndex + 1) * segments + s;
      const d = (rIndex + 1) * segments + next;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0, flatShading: true
  }));
  mesh.name = 'Horizon_ForestRidge';
  scene.add(mesh);
}

function buildForestHorizon() {
  buildFarRidgeMesh();
  const random = seededRandom(0x51f15e);
  const entries = [];
  const pushTree = (x, z, y, scale, color, variant) => {
    entries.push({ x, z, y, scale, yaw: random() * Math.PI * 2, color, variant });
  };

  // 紧贴 LIMIT 外侧的密林带：车在 x/z=±87.5 被自然挡住，视觉上是第一排树。
  // 避让道路终点掉头区、车库预留地、展台预地与河道，避免树长在硬质路面/水面里。
  const endRoundX = TIMELINE_NODES[2].roadX - 7.5;
  const endRoundZ = TIMELINE_NODES[2].roadZ + 8;
  const boundaryAllowed = (x, z) => {
    if (Math.hypot(x, z) < 9) return false;
    if (Math.hypot(x - endRoundX, z - endRoundZ) < 9.5) return false;
    if (onRoadSurface(x, z, 0.5)) return false;
    if (isInReservedGaragePad(x, z, 0.8) || isInReservedExhibitPad(x, z, 0.8)) return false;
    if (isInRiverReserve(x, z, 0.6)) return false;
    return true;
  };
  const boundaryGreens = [0x2c4a35, 0x35573d, 0x3e6143, 0x294333, 0x456a4c];
  for (const side of [-1, 1]) {
    for (let row = 0; row < 3; row++) {
      const offset = LIMIT + 0.9 + row * 3.1;
      for (let along = -108; along <= 108; along += 2.7 + random() * 0.8) {
        if (random() < 0.08) continue;
        const outward = side > 0 ? offset + random() * 1.2 : -(offset + random() * 1.2);
        const cross = along + (random() - 0.5) * 2.0;
        for (const candidate of [{ x: outward, z: cross }, { x: cross, z: outward }]) {
          if (!boundaryAllowed(candidate.x, candidate.z)) continue;
          const y = Math.abs(candidate.x) <= 89.5 && Math.abs(candidate.z) <= 89.5
            ? getTerrainHeightAt(candidate.x, candidate.z) : 0;
          pushTree(candidate.x, candidate.z, y, 1.1 + random() * 0.75,
            boundaryGreens[(random() * boundaryGreens.length) | 0], random() > 0.55 ? 1 : 0);
        }
      }
    }
  }

  // 远景连绵森林：覆盖 132-200m 的林脊，树冠用雾色偏移形成层次。
  const farGreens = [0x30483d, 0x395146, 0x40584a, 0x2b4138];
  for (let k = 0; k < 430; k++) {
    const angle = random() * Math.PI * 2;
    const radius = 138 + random() * 52;
    const t = (radius - 132) / 68;
    const y = -0.05 + farRidgeHeight(angle) * farRidgeProfile(t);
    const color = new THREE.Color(farGreens[(random() * farGreens.length) | 0]);
    color.lerp(new THREE.Color(0x7e9185), 0.16 + random() * 0.18);
    pushTree(Math.cos(angle) * radius, Math.sin(angle) * radius, y, 1.7 + random() * 1.1, color.getHex(), random() > 0.5 ? 1 : 0);
  }
  // 让林冠继续向远处延伸一层，补足天际线边缘。
  for (let k = 0; k < 170; k++) {
    const angle = random() * Math.PI * 2;
    const radius = 202 + random() * 52;
    const color = new THREE.Color(farGreens[(random() * farGreens.length) | 0]);
    color.lerp(new THREE.Color(0x8b9b90), 0.38 + random() * 0.12);
    pushTree(Math.cos(angle) * radius, Math.sin(angle) * radius, 0, 1.1 + random() * 0.7, color.getHex(), random() > 0.5 ? 1 : 0);
  }

  // 视觉延长段两岸的松林：把水面逐渐夹进林带，并挡住远端的山脊交界。
  if (riverPlan && riverPlan.visualSamples && riverPlan.visualCore) {
    const extensionRows = riverPlan.visualExtensionRows || 0;
    const coreLength = riverPlan.visualCore.length;
    const extensionRuns = [
      riverPlan.visualSamples.slice(0, extensionRows),
      riverPlan.visualSamples.slice(extensionRows + coreLength)
    ];
    for (const run of extensionRuns) {
      for (let i = 0; i < run.length; i += 2) {
        const sample = run[i];
        const prev = run[Math.max(0, i - 1)];
        const next = run[Math.min(run.length - 1, i + 1)];
        let tx = next.x - prev.x;
        let tz = next.z - prev.z;
        const len = Math.hypot(tx, tz) || 1;
        tx /= len; tz /= len;
        const nx = -tz;
        const nz = tx;
        for (const side of [-1, 1]) {
          if (random() < 0.18) continue;
          const lateral = side * (10.5 + random() * 6.5);
          pushTree(
            sample.x + nx * lateral,
            sample.z + nz * lateral,
            0.01,
            1.1 + random() * 0.9,
            boundaryGreens[(random() * boundaryGreens.length) | 0],
            random() > 0.5 ? 1 : 0
          );
        }
      }
    }
  }

  // 只保留地形范围内的边界林，作为地形顶点色 AO 的静态遮挡源；远景林不投到地表。
  horizonForestEntries = entries
    .filter((entry) => Math.abs(entry.x) <= 90 && Math.abs(entry.z) <= 90)
    .map((entry) => ({ x: entry.x, z: entry.z, scale: entry.scale }));
  if (buildOrchardHorizon(scene, entries)) return;
  const coniferVariants = [
    buildConiferGeometry([
      { y: 0.0, h: 2.2, r: 1.05 }, { y: 1.0, h: 2.05, r: 0.78 }, { y: 2.0, h: 2.25, r: 0.52 }
    ]),
    buildConiferGeometry([
      { y: 0.0, h: 1.8, r: 1.2 }, { y: 0.9, h: 1.85, r: 0.92 }, { y: 1.8, h: 2.0, r: 0.62 }, { y: 2.7, h: 1.6, r: 0.34 }
    ])
  ];

  const byVariant = [[], []];
  for (const entry of entries) byVariant[entry.variant].push(entry);
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 1, metalness: 0, flatShading: true,
    side: THREE.DoubleSide
  });
  const dummy = new THREE.Object3D();
  const tempColor = new THREE.Color();
  coniferVariants.forEach((geometry, variant) => {
    const list = byVariant[variant];
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    mesh.name = `Horizon_Forest_${variant}`;
    mesh.frustumCulled = false;
    list.forEach((entry, index) => {
      dummy.position.set(entry.x, entry.y, entry.z);
      dummy.rotation.set(0, entry.yaw, 0);
      dummy.scale.setScalar(entry.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
      mesh.setColorAt(index, tempColor.setHex(entry.color));
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    scene.add(mesh);
  });
}

// ------------------------------------------------------------
// 静态 AO 烘焙（只烘到顶点色，不引入 lightmap 贴图管线）：
//  - 地形自身凹凸：邻域更高则压暗，形成谷地/坡脚的烘焙遮蔽；
//  - 静态树冠、岩石、边界密林下沿：按距离平滑衰减压暗地表顶点色；
//  - 树冠网格本身用顶点色烘出下暗上亮的局部 AO。
// 所有结果与时间/氛围无关，动态太阳、车影、树摆和水面仍由实时管线负责。
// ------------------------------------------------------------
export function bakeStaticVertexAO() {
  if (!terrainMesh || !terrainBaseColors || staticAOBakeInfo) return staticAOBakeInfo;
  const startedAt = typeof performance !== 'undefined' ? performance.now() : 0;
  const geometry = terrainMesh.geometry;
  const posArray = geometry.attributes.position;
  const colorArray = geometry.attributes.color;
  const base = terrainBaseColors;
  const GRID = 121; // buildTerrain: SEGMENTS=120 → 121×121 顶点
  const occluders = [];
  let nearTreeCount = 0;
  let boundaryForestCount = 0;
  let rockCount = 0;
  for (const tree of trees) {
    if (tree.pivot) {
      occluders.push({
        x: tree.x, z: tree.z,
        radius: 1.65 * (tree.scale || 1.2), strength: 0.32
      });
      nearTreeCount++;
    } else if (tree.kind === 'rock') {
      occluders.push({
        x: tree.x, z: tree.z,
        radius: tree.radius * 1.6 + 0.25, strength: 0.22
      });
      rockCount++;
    }
  }
  for (const entry of horizonForestEntries) {
    occluders.push({
      x: entry.x, z: entry.z,
      radius: 1.75 * entry.scale, strength: 0.34
    });
    boundaryForestCount++;
  }

  // 空间桶：每个遮挡体只放一个 6m 桶，查询邻域 3×3 桶。
  const CELL = 6;
  const buckets = new Map();
  for (const occluder of occluders) {
    const key = `${Math.floor(occluder.x / CELL)},${Math.floor(occluder.z / CELL)}`;
    let bucket = buckets.get(key);
    if (!bucket) { bucket = []; buckets.set(key, bucket); }
    bucket.push(occluder);
  }

  const selfOffsets = [
    [-1, 0], [1, 0], [0, -1], [0, 1],
    [-1, -1], [-1, 1], [1, -1], [1, 1],
    [-2, 0], [2, 0], [0, -2], [0, 2]
  ];
  let minAO = 1;
  let maxAO = 0;
  let sumAO = 0;
  for (let idx = 0; idx < posArray.count; idx++) {
    const x = posArray.getX(idx);
    const y = posArray.getY(idx);
    const z = posArray.getZ(idx);
    const col = idx % GRID;
    const row = Math.floor(idx / GRID);
    // 1) 地形自身凹凸：邻域更高 → 谷地/坡脚 AO。
    let neighborHeight = 0;
    let neighborCount = 0;
    for (const [ox, oz] of selfOffsets) {
      const nx = Math.min(GRID - 1, Math.max(0, col + ox));
      const nz = Math.min(GRID - 1, Math.max(0, row + oz));
      neighborHeight += posArray.getY(nz * GRID + nx);
      neighborCount++;
    }
    const concavity = Math.max(0, neighborHeight / neighborCount - y);
    const selfAO = 1 - Math.min(0.20, concavity * 0.18);

    // 2) 静态树冠/岩石/边界林下沿的接触阴影。
    let occlusion = 0;
    const bx = Math.floor(x / CELL);
    const bz = Math.floor(z / CELL);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const bucket = buckets.get(`${bx + dx},${bz + dz}`);
        if (!bucket) continue;
        for (const occluder of bucket) {
          const d = Math.hypot(x - occluder.x, z - occluder.z);
          if (d >= occluder.radius) continue;
          const t = 1 - d / occluder.radius;
          const falloff = t * t * (3 - 2 * t);
          occlusion = Math.max(occlusion, occluder.strength * falloff);
        }
      }
    }
    const ao = Math.max(0.48, selfAO * (1 - occlusion));
    const ci = idx * 3;
    colorArray.array[ci] = Math.min(1, base[ci] * ao);
    colorArray.array[ci + 1] = Math.min(1, base[ci + 1] * ao);
    colorArray.array[ci + 2] = Math.min(1, base[ci + 2] * ao);
    minAO = Math.min(minAO, ao);
    maxAO = Math.max(maxAO, ao);
    sumAO += ao;
  }
  colorArray.needsUpdate = true;
  staticAOBakeInfo = {
    baked: true,
    terrainVertices: posArray.count,
    occluders: occluders.length,
    nearTrees: nearTreeCount,
    rocks: rockCount,
    boundaryForest: boundaryForestCount,
    minAO, maxAO, averageAO: sumAO / posArray.count,
    durationMs: typeof performance !== 'undefined' ? performance.now() - startedAt : 0
  };
  terrainMesh.userData.staticAO = staticAOBakeInfo;
  return staticAOBakeInfo;
}

export function getStaticAOBakeInfo() {
  return staticAOBakeInfo;
}

// ------------------------------------------------------------
// 落地接触阴影：纹理单例复用，避免几十张贴片重复建 canvas
// ------------------------------------------------------------
let contactShadowTexture = null;
function getContactShadowTexture() {
  if (contactShadowTexture) return contactShadowTexture;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 3, 64, 64, 62);
  g.addColorStop(0.0, 'rgba(34,42,38,0.72)');
  g.addColorStop(0.45, 'rgba(34,42,38,0.30)');
  g.addColorStop(1.0, 'rgba(34,42,38,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  contactShadowTexture = new THREE.CanvasTexture(cv);
  return contactShadowTexture;
}

export function makeContactShadow(x, z, radius, opacity = 0.3) {
  const patch = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2, radius * 2),
    new THREE.MeshBasicMaterial({
      map: getContactShadowTexture(), transparent: true, opacity, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
    })
  );
  patch.rotation.x = -Math.PI / 2;
  patch.position.set(x, 0.02, z);
  patch.renderOrder = 6;
  scene.add(patch);
  return patch;
}

// P1-2：静态接触阴影池。树/岩石/展板/车库的阴影落地后不再移动，
// 合批为 1 个 InstancedMesh（MeshBasicMaterial + 共享纹理），大幅削减 draw call。
// 动态阴影（石雕字母倒地后跟随移动、改 opacity）必须走上面的 makeContactShadow。
let staticShadowPool = null;
export function makeStaticContactShadow(x, z, radius, opacity = 0.3, groundY = 0) {
  if (!staticShadowPool) {
    const CAP = 256;
    staticShadowPool = {
      mesh: new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: getContactShadowTexture(), transparent: true, opacity: 0.3,
          depthWrite: false, polygonOffset: true,
          polygonOffsetFactor: -2, polygonOffsetUnits: -2
        }),
        CAP
      ),
      dummy: new THREE.Object3D(), color: new THREE.Color(), count: 0, cap: CAP
    };
    staticShadowPool.mesh.renderOrder = 6;
    staticShadowPool.mesh.frustumCulled = false;
    scene.add(staticShadowPool.mesh);
  }
  const p = staticShadowPool;
  if (p.count >= p.cap) return null;
  p.dummy.position.set(x, groundY + 0.02, z);
  p.dummy.rotation.set(-Math.PI / 2, 0, 0);
  p.dummy.scale.set(radius * 2, radius * 2, 1);
  p.dummy.updateMatrix();
  p.mesh.setMatrixAt(p.count, p.dummy.matrix);
  // 用 instanceColor 承载不同 opacity（基础 opacity=0.3，越亮越淡）
  const k = Math.max(0.2, Math.min(1.5, opacity / 0.3));
  p.mesh.setColorAt(p.count, p.color.setRGB(k, k, k));
  p.count++;
  p.mesh.count = p.count;
  p.mesh.instanceMatrix.needsUpdate = true;
  if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
  return p.mesh;
}

// 车底贴合阴影（AO）专用纹理：中心深灰 → 边缘完全透明的柔和椭圆。
// 用非均匀缩放的圆角矩形渐变，比圆形贴片更贴合车身长条形轮廓。
let carContactTexture = null;
function getCarContactTexture() {
  if (carContactTexture) return carContactTexture;
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const ctx = cv.getContext('2d');
  // 先画一个圆形径向渐变，再靠 canvas transform 拉成椭圆（长轴 = 车长方向）
  ctx.translate(128, 128);
  // 纯圆形柔和渐变；椭圆形状交给 PlaneGeometry 的非等比宽高，避免二次拉伸
  const g = ctx.createRadialGradient(0, 0, 4, 0, 0, 124);
  g.addColorStop(0.0, 'rgba(26,30,28,0.82)');
  g.addColorStop(0.40, 'rgba(26,30,28,0.46)');
  g.addColorStop(0.72, 'rgba(26,30,28,0.14)');
  g.addColorStop(1.0, 'rgba(26,30,28,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, 124, 0, Math.PI * 2);
  ctx.fill();
  carContactTexture = new THREE.CanvasTexture(cv);
  return carContactTexture;
}

// 车底零延迟接触阴影：贴在 y=0.018 的地面上，depthWrite=false + polygonOffset
// 避免与柏油路（y=0.02）闪烁。返回后由调用方直接挂到 car 根节点——
// 这样它和车轮共享同一个世界矩阵，不再需要每帧手动同步 (x,z)/朝向，彻底零延迟。
// rotation.x=-π/2 后 width→车宽方向、height→车长方向。
// 宽度 3.4 完整盖住左右车轮外缘（轮心 ±1.02 + 轮半厚 0.15 = ±1.17）；
// 长度 4.1 覆盖前后轮接地范围（轮心 ±1.1 + 半径 0.4 = ±1.5）。
export function makeCarContactShadow(width = 3.4, length = 4.1) {
  const patch = new THREE.Mesh(
    new THREE.PlaneGeometry(width, length),
    new THREE.MeshBasicMaterial({
      map: getCarContactTexture(), transparent: true, opacity: 0.66,
      depthWrite: false, polygonOffset: true,
      polygonOffsetFactor: -5, polygonOffsetUnits: -5, fog: false
    })
  );
  patch.rotation.x = -Math.PI / 2;
  patch.position.set(0, 0.018, 0);
  patch.renderOrder = 7;
  return patch; // 不进 scene：调用方 car.add(patch)
}

// 轮胎专属贴地暗斑纹理：核心比车底 AO 更深，边缘柔化到全透明。
// 即使太阳从另一侧照、平行光阴影缩进轮底，暗斑也永远压住轮胎接地点。
let wheelContactTexture = null;
function getWheelContactTexture() {
  if (wheelContactTexture) return wheelContactTexture;
  const cv = document.createElement('canvas');
  cv.width = cv.height = 128;
  const ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0.00, 'rgba(16,19,18,0.98)');
  g.addColorStop(0.38, 'rgba(16,19,18,0.80)');
  g.addColorStop(0.72, 'rgba(16,19,18,0.22)');
  g.addColorStop(1.00, 'rgba(16,19,18,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  wheelContactTexture = new THREE.CanvasTexture(cv);
  return wheelContactTexture;
}

// 四个轮胎正下方各一片局部 AO 暗斑。y=0.015 贴地，depthWrite=false +
// 更强的 polygonOffset 保证压在柏油路（y=0.02）之上不闪烁。
// 注意：不挂在会转向的前轮 pivot、也不挂在会点头的 body 子组上，
// 四片都由调用方直接挂到 car 根，随车整体矩阵移动，任何速度下都是 0 延迟。
export const WHEEL_CONTACT_Y = 0.015;
export function makeWheelContactShadows(
  wheelOffsets = [[1.02, 1.1], [-1.02, 1.1], [1.02, -1.1], [-1.02, -1.1]],
  wheelRadius = 0.4
) {
  const patches = [];
  const side = wheelRadius * 2.9;
  for (const [x, z] of wheelOffsets) {
    const patch = new THREE.Mesh(
      new THREE.PlaneGeometry(side, side),
      new THREE.MeshBasicMaterial({
        map: getWheelContactTexture(), transparent: true, opacity: 0.5,
        depthWrite: false, polygonOffset: true,
        polygonOffsetFactor: -6, polygonOffsetUnits: -6, fog: false
      })
    );
    patch.rotation.x = -Math.PI / 2;
    patch.position.set(x, WHEEL_CONTACT_Y, z);
    patch.renderOrder = 8;
    patches.push(patch);
  }
  return patches;
}

// ------------------------------------------------------------
// 双道路：真实几何的主路（6.4m 车行宽度）+ 接入山脚车库预留地的碎石路
// 主路沿用原时间轴弯道，沥青/路面不再使用 Canvas 贴图；两条路都由高度场切坡。
// ------------------------------------------------------------
export const roadSamples = [];
export let roadCurve = null;
export const gravelRoadSamples = [];
let gravelRoadCurve = null;

function nearestPathIndex(points, x, z) {
  let best = 0;
  let bestD2 = Infinity;
  for (let i = 0; i < points.length; i++) {
    const dx = x - points[i].x;
    const dz = z - points[i].z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) { bestD2 = d2; best = i; }
  }
  return best;
}

function prepareRoadNetwork() {
  const a = TIMELINE_NODES[0];
  const b = TIMELINE_NODES[1];
  const c = TIMELINE_NODES[2];
  const startRound = { x: 0, z: 0 };
  const endRound = { x: c.roadX - 7.5, z: c.roadZ + 8 };

  // 停车框外侧的主路中心线（控制点沿用原路线，保证时间轴停车区/展台关系不变）。
  const ctrl = [
    startRound,
    { x: a.roadX + 1, z: 12 },
    { x: a.roadX + 1.2, z: 24 },
    { x: a.roadX + 0.6, z: 34 },
    { x: a.roadX, z: a.roadZ },
    { x: 0, z: 42 },
    { x: -12, z: 45 },
    { x: -26, z: 47 },
    { x: -37, z: 49 },
    { x: b.roadX, z: b.roadZ },
    { x: -50, z: 60 },
    { x: -60, z: 65 },
    { x: -68, z: 69 },
    { x: c.roadX, z: c.roadZ },
    { x: -71, z: 82 },
    endRound
  ].map((p) => new THREE.Vector3(p.x, 0, p.z));

  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'chordal');
  roadCurve = curve;
  const samples = curve.getSpacedPoints(160);
  roadSamples.length = 0;
  for (const p of samples) roadSamples.push([p.x, p.z]);

  // 主路纵向高程：起点、三个停车节点和终点回落到 y=0；
  // 段间用 sin² 拱起 0.9 / 1.2 / 0.7m，最大纵坡约 7.3%，保证车辆可平顺爬坡。
  const rawAnchors = [
    0,
    nearestPathIndex(samples, a.roadX, a.roadZ),
    nearestPathIndex(samples, b.roadX, b.roadZ),
    nearestPathIndex(samples, c.roadX, c.roadZ),
    samples.length - 1
  ];
  const anchors = [];
  for (const value of rawAnchors) {
    if (!anchors.length || value > anchors[anchors.length - 1]) anchors.push(value);
  }
  const peaks = [0.9, 1.2, 0.7, 0.0];
  const elevation = new Array(samples.length).fill(0);
  for (let segment = 0; segment < anchors.length - 1; segment++) {
    const start = anchors[segment];
    const end = anchors[segment + 1];
    const span = Math.max(1, end - start);
    const peak = peaks[segment] ?? 0;
    for (let i = start; i <= end; i++) {
      const u = (i - start) / span;
      elevation[i] = peak * Math.sin(Math.PI * u) ** 2;
    }
  }
  mainRoadPlan = {
    name: 'main-road', kind: 'main',
    halfWidth: MAIN_ROAD_HALF_WIDTH, shoulder: MAIN_ROAD_SHOULDER, blend: 3.4,
    samples: samples.map((p, i) => ({
      x: p.x, z: p.z, y: elevation[i],
      halfWidth: MAIN_ROAD_HALF_WIDTH, shoulder: MAIN_ROAD_SHOULDER, kind: 'main'
    }))
  };

  // 碎石路：从主路节点二分出，穿过西侧草坡，抵达西/北山脚的车库预留地。
  const junctionIndex = nearestPathIndex(samples, -36, 49);
  const junction = samples[junctionIndex];
  const junctionY = elevation[junctionIndex];
  const gCtrl = [
    { x: junction.x, z: junction.z },
    { x: -48, z: 43 },
    { x: -60, z: 36 },
    { x: -70, z: 30 },
    { x: RESERVED_GARAGE.x, z: RESERVED_GARAGE.z }
  ].map((p) => new THREE.Vector3(p.x, 0, p.z));
  const gCurve = new THREE.CatmullRomCurve3(gCtrl, false, 'chordal');
  gravelRoadCurve = gCurve;
  const gPoints = gCurve.getSpacedPoints(80);
  gravelRoadSamples.length = 0;
  for (const p of gPoints) gravelRoadSamples.push([p.x, p.z]);
  const gElevation = gPoints.map((p, i) => {
    const u = i / Math.max(1, gPoints.length - 1);
    return junctionY + (RESERVED_GARAGE.y - junctionY) * u + 0.28 * Math.sin(Math.PI * u) ** 2;
  });
  gravelRoadPlan = {
    name: 'gravel-road', kind: 'gravel',
    halfWidth: GRAVEL_ROAD_HALF_WIDTH, shoulder: GRAVEL_ROAD_SHOULDER, blend: 2.8,
    samples: gPoints.map((p, i) => ({
      x: p.x, z: p.z, y: gElevation[i],
      halfWidth: GRAVEL_ROAD_HALF_WIDTH, shoulder: GRAVEL_ROAD_SHOULDER, kind: 'gravel'
    }))
  };
}

function prepareRiver() {
  const ctrl = [
    { x: -92, z: -75 }, { x: -64, z: -79 }, { x: -36, z: -76 },
    { x: -8, z: -80 }, { x: 20, z: -77 }, { x: 50, z: -81 },
    { x: 92, z: -77 }
  ].map((p) => new THREE.Vector3(p.x, 0, p.z));
  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'chordal');
  const points = curve.getSpacedPoints(72);
  riverSamples.length = 0;
  for (const p of points) riverSamples.push({ x: p.x, z: p.z });

  // 水面视觉网格单独按目标行距 ~1.79m 重采样，不改动地形下切/碰撞使用的 72 段原路径。
  // 约 21m 主波可得到 ~12 个采样点，约 10m 次波约 5.6 个采样点。
  const visualLength = curve.getLength();
  const visualSegments = Math.max(2, Math.round(visualLength / 1.79));
  const visualPoints = curve.getSpacedPoints(visualSegments);
  const visualCore = visualPoints.map((p) => ({ x: p.x, z: p.z }));
  const visualRowSpacing = visualLength / visualSegments;

  // 只给视觉水面/河床加一段地图外延长线，不改动地形下切、碰撞与可行车范围。
  // 远端延伸到半径约 160m，被 132-200m 的远景林脊挡住并在雾里收束。
  const extensionRows = Math.max(1, Math.ceil(RIVER_VISUAL_EXTENSION / visualRowSpacing));
  const extendVisual = (end, inward, bendSign) => {
    let dx = end.x - inward.x;
    let dz = end.z - inward.z;
    const len = Math.hypot(dx, dz) || 1;
    dx /= len; dz /= len;
    const nx = -dz;
    const nz = dx;
    const list = [];
    for (let i = 1; i <= extensionRows; i++) {
      const distance = i * visualRowSpacing;
      const t = Math.min(1, distance / RIVER_VISUAL_EXTENSION);
      const bend = bendSign * 5.2 * t * t;
      list.push({
        x: end.x + dx * distance + nx * bend,
        z: end.z + dz * distance + nz * bend
      });
    }
    return list;
  };
  const leftExtension = extendVisual(visualCore[0], visualCore[1], 1).reverse();
  const rightExtension = extendVisual(
    visualCore[visualCore.length - 1], visualCore[visualCore.length - 2], -1
  );
  const visualSamples = [...leftExtension, ...visualCore, ...rightExtension];

  riverPlan = {
    curve,
    samples: riverSamples,
    visualSamples,
    visualCore,
    visualLength,
    visualSegments,
    visualRowSpacing,
    visualExtensionRows: extensionRows,
    halfWidth: RIVER_SPEC.halfWidth,
    bankWidth: RIVER_SPEC.bankWidth,
    blend: RIVER_SPEC.blend,
    bedY: RIVER_SPEC.bedY,
    bankY: RIVER_SPEC.bankY
  };
}

function prepareTerrainField() {
  const pads = [
    { x: 0, z: 0, radius: 8.0, y: 0, blend: 4.0 },
    { x: TIMELINE_NODES[2].roadX - 7.5, z: TIMELINE_NODES[2].roadZ + 8, radius: 8.0, y: 0, blend: 4.0 },
    { x: GARAGE_X, z: GARAGE_Z, halfW: 9.0, halfD: 8.2, y: 0, blend: 3.5 },
    { x: 18, z: -8, halfW: 16.0, halfD: 5.0, y: 0, blend: 3.0 },
    { x: RESERVED_GARAGE.x, z: RESERVED_GARAGE.z, radius: 5.8, y: RESERVED_GARAGE.y, blend: 3.5 },
    { x: RESERVED_EXHIBIT.x, z: RESERVED_EXHIBIT.z, radius: 7.0, y: RESERVED_EXHIBIT.y, blend: 3.0 },
    { x: 50, z: 8, radius: 4.5, y: 0, blend: 3.0 }
  ];
  for (const node of TIMELINE_NODES) {
    pads.push({ x: node.x, z: node.z + 1.8, halfW: 5.2, halfD: 6.0, y: 0, blend: 4.0 });
  }
  terrainField = createTerrainField({
    roads: [mainRoadPlan, gravelRoadPlan],
    pads,
    river: riverPlan
  });
}

// 单条道路的横断面：路肩/路缘/车辙/路拱，每列的 y 偏移和顶点色随列写入。
function mainRoadSections() {
  return [
    { k: 'shoulder', off: -1, y: -0.030, color: [0.11, 0.086, 0.05] },
    { k: 'edge', off: -1, y: 0.000, color: [0.038, 0.041, 0.045] },
    { k: 'lane', off: -0.45, y: 0.014, color: [0.066, 0.071, 0.076] },
    { k: 'lane', off: 0, y: 0.026, color: [0.052, 0.057, 0.062] },
    { k: 'lane', off: 0.45, y: 0.014, color: [0.070, 0.075, 0.080] },
    { k: 'edge', off: 1, y: 0.000, color: [0.036, 0.039, 0.043] },
    { k: 'shoulder', off: 1, y: -0.030, color: [0.10, 0.078, 0.046] }
  ];
}

function gravelRoadSections(sample, index = 0) {
  const jitter = (column) => Math.sin(index * 1.37 + column * 1.91) * 0.006;
  return [
    { k: 'shoulder', off: -1, y: -0.022 + jitter(0), color: [0.21, 0.16, 0.095] },
    { k: 'edge', off: -1, y: -0.004 + jitter(1), color: [0.25, 0.195, 0.12] },
    { k: 'rut', off: -0.40, y: -0.022 + jitter(2), color: [0.16, 0.118, 0.068] },
    { k: 'crown', off: 0, y: 0.018 + jitter(3), color: [0.285, 0.225, 0.145] },
    { k: 'rut', off: 0.40, y: -0.022 + jitter(4), color: [0.17, 0.125, 0.072] },
    { k: 'edge', off: 1, y: -0.004 + jitter(5), color: [0.25, 0.195, 0.12] },
    { k: 'shoulder', off: 1, y: -0.022 + jitter(6), color: [0.20, 0.155, 0.09] }
  ];
}

function buildRoadRibbon(samples, sectionsFn, material, name, options = {}) {
  const positions = [];
  const colors = [];
  const indices = [];
  const sections = samples.map((sample, index) => ({ sample, sections: sectionsFn(sample, index) }));
  const rows = sections.length;
  const columns = sections[0].sections.length;
  const grain = options.grain || 0;
  for (let i = 0; i < rows; i++) {
    const sample = sections[i].sample;
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(samples.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len; tz /= len;
    const nx = -tz;
    const nz = tx;
    const core = sample.halfWidth;
    const shoulder = sample.shoulder;
    for (let c = 0; c < sections[i].sections.length; c++) {
      const section = sections[i].sections[c];
      const lateral = section.k === 'shoulder'
        ? Math.sign(section.off) * (core + shoulder)
        : section.off * core;
      positions.push(sample.x + nx * lateral, sample.y + section.y + 0.055, sample.z + nz * lateral);
      const shade = 0.94 + 0.06 * Math.sin(i * 0.63 + lateral * 0.39);
      const grainShade = grain ? 1 + Math.sin(i * 12.9898 + c * 78.233) * 0.5 * grain : 1;
      colors.push(section.color[0] * shade * grainShade, section.color[1] * shade * grainShade, section.color[2] * shade * grainShade);
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let c = 0; c < columns - 1; c++) {
      const a = i * columns + c;
      const b = a + 1;
      const d = a + columns;
      const e = d + 1;
      indices.push(a, b, d, b, e, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.receiveShadow = true;
  mesh.renderOrder = 2;
  scene.add(mesh);
  return mesh;
}

// 主路拱高（与 mainRoadSections 的三段折线一致）；几何标线沿用同一高度再略微抬高。
function markingCrown(lateral, halfWidth) {
  const t = Math.min(1, Math.abs(lateral) / halfWidth);
  return t <= 0.45
    ? 0.026 + (0.014 - 0.026) * (t / 0.45)
    : 0.014 * (1 - (t - 0.45) / 0.55);
}
function markingFrame(samples, i) {
  const sample = samples[i];
  const prev = samples[Math.max(0, i - 1)];
  const next = samples[Math.min(samples.length - 1, i + 1)];
  let tx = next.x - prev.x;
  let tz = next.z - prev.z;
  const len = Math.hypot(tx, tz) || 1;
  tx /= len; tz /= len;
  return { sample, nx: -tz, nz: tx };
}

function appendMarkingStrip(positions, colors, samples, i0, i1, lateralCenter, width, color) {
  for (let i = i0; i < i1; i++) {
    const a = markingFrame(samples, i);
    const b = markingFrame(samples, i + 1);
    const aL = lateralCenter - width / 2;
    const aR = lateralCenter + width / 2;
    const corners = [
      [a, aL], [a, aR], [b, aL], [b, aR]
    ];
    const p = corners.map(([frame, lateral]) => [
      frame.sample.x + frame.nx * lateral,
      frame.sample.y + 0.055 + Math.max(0, markingCrown(lateral, frame.sample.halfWidth)) + 0.009,
      frame.sample.z + frame.nz * lateral
    ]);
    // 非索引四边形：每个标线面独立，贴合每段路拱与纵坡且不产生跨面拉伸色。
    positions.push(...p[0], ...p[1], ...p[2], ...p[1], ...p[3], ...p[2]);
    for (let k = 0; k < 6; k++) colors.push(color.r, color.g, color.b);
  }
}

function buildMainRoadMarkings(samples) {
  if (!samples || samples.length < 20) return null;
  const positions = [];
  const colors = [];
  const edgeColor = new THREE.Color(0xe7e1d3);
  const centerColor = new THREE.Color(0xe9d5a0);
  const start = 8;
  const end = samples.length - 8;
  // 路缘/边线：两侧连续实线，内缩 0.22m，宽 0.12m。
  for (const side of [-1, 1]) {
    const frame = markingFrame(samples, Math.floor((start + end) / 2));
    const lateral = side * (frame.sample.halfWidth - 0.22);
    appendMarkingStrip(positions, colors, samples, start, end, lateral, 0.12, edgeColor);
  }
  // 车道分隔线：暖白虚线，约 2.6m 线段 + 4.3m 间隔（8 个采样步长，周期约 6.9m）。
  for (let dashStart = 12; dashStart < end; dashStart += 8) {
    const dashEnd = Math.min(dashStart + 3, end);
    if (dashEnd - dashStart >= 1) {
      appendMarkingStrip(positions, colors, samples, dashStart, dashEnd, 0, 0.12, centerColor);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true, side: THREE.DoubleSide, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    depthWrite: false
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'MainRoad_Markings';
  mesh.renderOrder = 4;
  scene.add(mesh);
  return mesh;
}

function buildGravelPebbles(samples) {
  if (!samples || samples.length < 10) return null;
  const COUNT = 160;
  const geometry = new THREE.IcosahedronGeometry(0.055, 0);
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 1, metalness: 0, flatShading: true
  });
  const mesh = new THREE.InstancedMesh(geometry, material, COUNT);
  mesh.name = 'Gravel_Pebbles';
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const rng = seededRandom(0x51a7e1);
  const palette = [0x8b7a60, 0x9f8d6d, 0x766a55, 0xad9a79, 0x665f51];
  for (let i = 0; i < COUNT; i++) {
    const sampleIndex = 3 + Math.floor(rng() * (samples.length - 6));
    const frame = markingFrame(samples, sampleIndex);
    const sample = frame.sample;
    const lateral = (rng() * 2 - 1) * (sample.halfWidth - 0.1);
    const t = Math.abs(lateral) / sample.halfWidth;
    const yOff = 0.018 - t * 0.034;
    dummy.position.set(
      sample.x + frame.nx * lateral,
      sample.y + 0.055 + yOff + 0.012,
      sample.z + frame.nz * lateral
    );
    dummy.rotation.set(rng() * 0.8, rng() * Math.PI * 2, rng() * 0.8);
    const scale = 0.45 + rng() * 1.0;
    dummy.scale.set(scale, scale * 0.55, scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, color.setHex(palette[(rng() * palette.length) | 0]));
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  scene.add(mesh);
  return mesh;
}

function addRoadPad(x, z, radius, material, name, y = 0.026) {
  const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 64), material);
  disc.rotation.x = -Math.PI / 2;
  disc.position.set(x, y, z);
  disc.receiveShadow = true;
  disc.renderOrder = 2;
  disc.name = name;
  scene.add(disc);
  return disc;
}

export function buildTimelineRoad(renderer) {
  if (!mainRoadPlan || !gravelRoadPlan) return null;
  const mainMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.97, metalness: 0.02,
    flatShading: true
  });
  const gravelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 1.0, metalness: 0,
    flatShading: true
  });
  buildRoadRibbon(mainRoadPlan.samples, () => mainRoadSections(), mainMat, 'MainRoad_Ribbon', { grain: 0.035 });
  buildRoadRibbon(gravelRoadPlan.samples, (sample, index) => gravelRoadSections(sample, index), gravelMat, 'GravelRoad_Ribbon', { grain: 0.28 });
  buildMainRoadMarkings(mainRoadPlan.samples);
  buildGravelPebbles(gravelRoadPlan.samples);

  const startRound = { x: 0, z: 0 };
  const endRound = { x: TIMELINE_NODES[2].roadX - 7.5, z: TIMELINE_NODES[2].roadZ + 8 };
  const padMat = new THREE.MeshStandardMaterial({ color: 0x41474b, roughness: 0.98, metalness: 0.01 });
  addRoadPad(startRound.x, startRound.z, ROUNDABOUT_RADIUS, padMat, 'MainRoad_StartPad');
  addRoadPad(endRound.x, endRound.z, ROUNDABOUT_RADIUS, padMat, 'MainRoad_EndPad');
  const garagePad = new THREE.MeshStandardMaterial({ color: 0x816b4d, roughness: 1.0, metalness: 0 });
  addRoadPad(RESERVED_GARAGE.x, RESERVED_GARAGE.z, 5.0, garagePad, 'ReservedGaragePad', RESERVED_GARAGE.y + 0.027);
  const exhibitPad = new THREE.MeshStandardMaterial({ color: 0x746451, roughness: 1.0, metalness: 0 });
  addRoadPad(RESERVED_EXHIBIT.x, RESERVED_EXHIBIT.z, 6.4, exhibitPad, 'ReservedExhibitPad', 0.026);
  return { startRound, endRound };
}

// 独立河床：湿泥/砾石 7 列截面，半宽 2.45m（全宽 4.9m），严格落在最窄水面内；
// 中心 -0.88m，向两侧抬升至 -0.30m；整体低于理论最低波谷 -0.20m，
// 同时高于地形下切面 -0.95m，保证波谷不穿底、河床不从水边露出。
function buildRiverBed() {
  if (!riverPlan || !riverPlan.visualSamples || !riverPlan.visualSamples.length) return null;
  const src = riverPlan.visualSamples;
  const bedSamples = [];
  for (let i = 0; i < src.length; i += 2) bedSamples.push(src[i]);
  if (bedSamples[bedSamples.length - 1] !== src[src.length - 1]) {
    bedSamples.push(src[src.length - 1]);
  }
  const { lateral, height, colors: hexColors } = RIVER_BED_GRAVEL;
  const palette = hexColors.map((hex) => new THREE.Color(hex));
  const positions = [];
  const colors = [];
  const bedRowSpacing = (riverPlan.visualRowSpacing || 1.79) * 2;
  const grid = bedSamples.map((sample, row) => {
    const prev = bedSamples[Math.max(0, row - 1)];
    const next = bedSamples[Math.min(bedSamples.length - 1, row + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len; tz /= len;
    const nx = -tz;
    const nz = tx;
    // 河床端头与水面同步收束到中心线，避免露出矩形端截面。
    const endTaper = smoothstep(
      0, RIVER_END_TAPER_LENGTH,
      Math.min(row, bedSamples.length - 1 - row) * bedRowSpacing
    );
    const cells = [];
    for (let c = 0; c < lateral.length; c++) {
      const jitter = Math.sin(row * 1.37 + c * 2.13) * 0.012;
      cells.push({
        x: sample.x + nx * lateral[c] * endTaper,
        y: height[c] + jitter,
        z: sample.z + nz * lateral[c] * endTaper
      });
    }
    return cells;
  });
  const pushFace = (a, b, c, color) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (let k = 0; k < 3; k++) colors.push(color.r, color.g, color.b);
  };
  for (let row = 0; row < grid.length - 1; row++) {
    for (let c = 0; c < lateral.length - 1; c++) {
      const p00 = grid[row][c];
      const p01 = grid[row][c + 1];
      const p10 = grid[row + 1][c];
      const p11 = grid[row + 1][c + 1];
      const base = palette[c].clone().lerp(palette[c + 1], 0.5);
      const shadeA = 0.90 + 0.12 * (0.5 + 0.5 * Math.sin(row * 2.3 + c * 1.7));
      pushFace(p00, p01, p10, base.clone().multiplyScalar(shadeA));
      pushFace(p01, p11, p10, base.clone().multiplyScalar(shadeA * 0.92));
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = stylizeMaterial(new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.96, metalness: 0,
    flatShading: true, side: THREE.DoubleSide
  }));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'River_Bed';
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  scene.add(mesh);
  return mesh;
}

// 地图外的视觉延长段没有高度场河岸，需要补一圈低多边形草土岸，
// 否则加宽的河道会像一条悬在草地背景上的水带。
function buildRiverEndBanks() {
  if (!riverPlan || !riverPlan.visualSamples || !riverPlan.visualCore) return null;
  const core = riverPlan.visualCore;
  const extensionRows = riverPlan.visualExtensionRows || 0;
  const allSamples = riverPlan.visualSamples;
  const leftExtension = allSamples.slice(0, extensionRows);
  const rightExtension = allSamples.slice(extensionRows + core.length);
  const half = GROUND_SIZE / 2;
  const leftCore = core.filter((sample) => sample.x <= -half);
  const rightCore = core.filter((sample) => sample.x >= half);
  const bankRuns = [
    [...leftExtension, ...leftCore],
    [...rightCore, ...rightExtension]
  ];
  // 宽缓的远景河谷坡面：内缘与主河道岸顶同高，向外逐渐回落到背景平面。
  // 最外列高度 = 背景平面的 -0.03m，并使用相同的世界 UV，使贴图与背景无缝衔接。
  const heights = [0.30, 0.18, 0.06, -0.01, -0.03];
  const bankTones = [
    [0.72, 0.74, 0.57],
    [0.84, 0.86, 0.70],
    [0.94, 0.95, 0.86],
    [1, 1, 1],
    [1, 1, 1]
  ];
  const banks = [
    { lateral: [-4.75, -6.5, -10.0, -16.0, -26.0] },
    { lateral: [4.75, 6.5, 10.0, 16.0, 26.0] }
  ];
  const terrainMap = terrainMesh && terrainMesh.material ? terrainMesh.material.map : null;
  const positions = [];
  const colors = [];
  const uvs = [];
  const indices = [];
  for (const run of bankRuns) {
    if (run.length < 2) continue;
    for (const bank of banks) {
      const base = positions.length / 3;
      const cols = bank.lateral.length;
      for (let row = 0; row < run.length; row++) {
        const sample = run[row];
        const prev = run[Math.max(0, row - 1)];
        const next = run[Math.min(run.length - 1, row + 1)];
        let tx = next.x - prev.x;
        let tz = next.z - prev.z;
        const len = Math.hypot(tx, tz) || 1;
        tx /= len; tz /= len;
        const nx = -tz;
        const nz = tx;
        for (let c = 0; c < cols; c++) {
          const x = sample.x + nx * bank.lateral[c];
          const z = sample.z + nz * bank.lateral[c];
          const shade = 0.94 + 0.06 * Math.sin(row * 1.71 + c * 2.13);
          positions.push(x, heights[c], z);
          colors.push(
            bankTones[c][0] * shade,
            bankTones[c][1] * shade,
            bankTones[c][2] * shade
          );
          uvs.push((x + 310) / 620, 1 - (z + 310) / 620);
        }
      }
      for (let row = 0; row < run.length - 1; row++) {
        for (let c = 0; c < cols - 1; c++) {
          const a = base + row * cols + c;
          const b = a + 1;
          const d = a + cols;
          const e = d + 1;
          indices.push(a, d, b, b, d, e);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = stylizeMaterial(new THREE.MeshStandardMaterial({
    color: 0xffffff, map: terrainMap, vertexColors: true, roughness: 1, metalness: 0,
    flatShading: true, side: THREE.DoubleSide
  }));
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'River_EndBanks';
  mesh.receiveShadow = true;
  scene.add(mesh);
  return mesh;
}

function buildRiver(renderer) {
  if (!riverPlan) return null;
  const samples = riverPlan.samples;
  // 低面数但真实建模的河道水面：非索引三角面 + 每面颜色，后续由 updateRiverWater
  // 每帧直接改写顶点高度/颜色，让波峰沿河道方向推进，而不是一张静态多边形图。
  const meshSamples = riverPlan.visualSamples;
  const widthDivisions = 4;
  const rowSpacing = riverPlan.visualRowSpacing || 1.79;
  const deep = new THREE.Color(0x2f6673);
  const shallow = new THREE.Color(0x79b4a6);
  const grid = meshSamples.map((sample, row) => {
    const prev = meshSamples[Math.max(0, row - 1)];
    const next = meshSamples[Math.min(meshSamples.length - 1, row + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len; tz /= len;
    const nx = -tz;
    const nz = tx;
    // 水体铺到河岸坡面内部，由地形与水面的交线自然裁出岸线；
    // 网格最外端只保留极窄的收束，且藏在林脊和雾后。
    const endTaper = smoothstep(
      0, RIVER_END_TAPER_LENGTH,
      Math.min(row, meshSamples.length - 1 - row) * rowSpacing
    );
    const width = RIVER_VISUAL_HALF_WIDTH * endTaper;
    const cells = [];
    for (let c = 0; c <= widthDivisions; c++) {
      const t = c / widthDivisions * 2 - 1;
      cells.push({
        x: sample.x + nx * t * width,
        y: RIVER_SPEC.waterY,
        z: sample.z + nz * t * width,
        t
      });
    }
    return cells;
  });
  const positions = [];
  const colors = [];
  const vertexMeta = []; // 每个顶点保存 (row, col)，更新时用同一函数保证共享边不裂缝
  const faces = [];      // 每个三角面的基础色与流动采样坐标
  const pushVertex = (cell, row, col, color) => {
    positions.push(cell.x, RIVER_SPEC.waterY, cell.z);
    colors.push(color.r, color.g, color.b);
    vertexMeta.push(row, col);
  };
  const pushTriangle = (a, ar, ac, b, br, bc, c, cr, cc, faceColor, row, s) => {
    pushVertex(a, ar, ac, faceColor);
    pushVertex(b, br, bc, faceColor);
    pushVertex(c, cr, cc, faceColor);
    faces.push({ base: faceColor.clone(), row, s });
  };
  const faceColorFor = (cells) => {
    const mix = Math.min(1, cells.reduce((sum, cell) => sum + Math.abs(cell.t), 0) / cells.length * 0.85);
    return shallow.clone().lerp(deep, mix);
  };
  const rowCount = grid.length;
  const colCount = widthDivisions + 1;
  for (let row = 0; row < rowCount - 1; row++) {
    for (let c = 0; c < widthDivisions; c++) {
      const p00 = grid[row][c];
      const p01 = grid[row][c + 1];
      const p10 = grid[row + 1][c];
      const p11 = grid[row + 1][c + 1];
      const s = (c + 0.5) / widthDivisions * 2 - 1;
      const faceA = faceColorFor([p00, p01, p10]);
      const faceB = faceColorFor([p01, p11, p10]);
      // 与旧索引绕序保持一致：a-b-d / b-e-d；非索引顶点分别记录 row/col。
      pushTriangle(p00, row, c, p01, row, c + 1, p10, row + 1, c, faceA, row, s);
      pushTriangle(p01, row, c + 1, p11, row + 1, c + 1, p10, row + 1, c, faceB, row, s);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const waterMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.82,
    roughness: 0.58, metalness: 0, side: THREE.DoubleSide, depthWrite: false,
    flatShading: true
  });
  const stylizedMat = stylizeMaterial(waterMat);
  const stylizedCompile = stylizedMat.onBeforeCompile;
  const stylizedCacheKey = stylizedMat.customProgramCacheKey;
  stylizedMat.onBeforeCompile = (shader) => {
    stylizedCompile(shader);
    shader.uniforms.uTime = { value: getWindTime() };
    waterMat.userData.waveUniform = shader.uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRiverLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRiverLocal = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vRiverLocal;')
      .replace('#include <color_fragment>', `#include <color_fragment>
float riverWave = sin(vRiverLocal.x * 1.45 + vRiverLocal.y * 2.1 - uTime * 1.35);
float riverGlint = smoothstep(0.78, 1.0, riverWave) * 0.07;
diffuseColor.rgb += vec3(0.66, 0.86, 0.83) * riverGlint;`);
  };
  stylizedMat.customProgramCacheKey = () => `${stylizedCacheKey()}:river-water-v1`;
  waterMat.userData.waveUniform = null;
  const water = new THREE.Mesh(geo, stylizedMat);
  water.name = 'River_LowPoly';
  water.renderOrder = 3;
  water.frustumCulled = false; // 顶点每帧起伏，避免静态包围球误裁剪
  water.onBeforeRender = () => {
    if (waterMat.userData.waveUniform) waterMat.userData.waveUniform.value = getWindTime();
  };
  scene.add(water);
  riverWater = {
    mesh: water,
    geometry: geo,
    positionAttr: geo.attributes.position,
    colorAttr: geo.attributes.color,
    positions,
    colors,
    vertexMeta,
    faces,
    rowCount,
    colCount,
    riverLength: riverPlan.visualLength,
    rowSpacing: riverPlan.visualRowSpacing
  };
  updateRiverWater(getWindTime());

  // 河流是景观边界：沿岸布一圈静态圆碰撞，车辆不能涉水，也不影响地图其余二维碰撞结构。
  for (let i = 0; i < samples.length; i += 2) {
    registerStaticPedestal(samples[i].x, samples[i].z, RIVER_SPEC.collisionRadius, 'river');
  }
  return water;
}

// 河道水面每帧的真实几何动画：
//  - 顶点高度使用沿河道弧长传播的行波，波峰真的从上游移动到下游；
//  - 面颜色按面片真实高度计算 crest/trough，叠加流动亮斑与泡沫；
//  - 当前约 2496 个顶点、832 个三角面，只在 CPU 上更新；不新增 draw call，不影响碰撞/地形。
function updateRiverWater(time = 0) {
  if (!riverWater) return;
  const {
    positionAttr, colorAttr, vertexMeta, faces, colCount, riverLength, rowSpacing
  } = riverWater;
  // Float32BufferAttribute 会复制一份 Float32Array；必须写回属性自己的 array，而不是建网格时的临时数组。
  const posArray = positionAttr.array;
  const colArray = colorAttr.array;
  const cols = Math.max(1, colCount - 1);
  const length = Math.max(1, riverLength);
  const k1 = Math.PI * 2 * RIVER_WAVE.cycles1 / length;
  const k2 = Math.PI * 2 * RIVER_WAVE.cycles2 / length;
  const omega1 = k1 * RIVER_WAVE.speed1;
  const omega2 = k2 * RIVER_WAVE.speed2;
  const amplitudeSum = RIVER_WAVE.a1 + RIVER_WAVE.a2 + RIVER_WAVE.a3;
  for (let v = 0; v < vertexMeta.length / 2; v++) {
    const row = vertexMeta[v * 2];
    const col = vertexMeta[v * 2 + 1];
    const along = row * rowSpacing;
    const lateral = col / cols * 2 - 1;
    // 中央波幅按满幅传播，两岸按 bankEdgeFactor=0.55 衰减，避免波峰漫过岸顶。
    const bankTaper = 1 - (1 - RIVER_WAVE.bankEdgeFactor) * lateral * lateral;
    posArray[v * 3 + 1] = RIVER_SPEC.waterY + bankTaper * (
      RIVER_WAVE.a1 * Math.sin(k1 * along - omega1 * time + lateral * 1.05) +
      RIVER_WAVE.a2 * Math.sin(k2 * along - omega2 * time + lateral * 2.7) +
      RIVER_WAVE.a3 * Math.cos(lateral * 4.2 - time * RIVER_WAVE.crossSpeed)
    );
  }
  for (let f = 0; f < faces.length; f++) {
    const face = faces[f];
    const baseIndex = f * 9;
    // 按面片真实平均高度算 foam crest：高波峰出现浅色泡沫，深波谷压暗。
    const faceHeight = (
      posArray[baseIndex + 1] + posArray[baseIndex + 4] + posArray[baseIndex + 7]
    ) / 3;
    const heightNorm = (faceHeight - RIVER_SPEC.waterY) / amplitudeSum;
    const crest = smoothstep(0.12, 0.72, heightNorm);
    const trough = 1 - smoothstep(-0.68, -0.12, heightNorm);
    const along = face.row * rowSpacing;
    const flow = 0.5 + 0.5 * Math.sin(along * 0.55 - time * 2.0 + face.s * 2.2);
    const sparkle = Math.pow(0.5 + 0.5 * Math.sin(along * 1.15 + face.s * 3.4 - time * 2.8), 3);
    const shade = (0.86 + 0.18 * flow + 0.10 * sparkle + 0.06 * crest) * (1 - trough * 0.16);
    const foam = crest * 0.22;
    for (let k = 0; k < 3; k++) {
      const index = baseIndex + k * 3;
      colArray[index] = Math.min(1, face.base.r * shade + foam * 0.72);
      colArray[index + 1] = Math.min(1, face.base.g * shade + foam * 0.88);
      colArray[index + 2] = Math.min(1, face.base.b * shade + foam * 0.82);
    }
  }
  positionAttr.needsUpdate = true;
  colorAttr.needsUpdate = true;
  riverWater.geometry.computeVertexNormals();
}

// 便于验收/调参的只读河道统计（不参与渲染）。
export function getRiverDebugInfo() {
  if (!riverWater) return null;
  const pos = riverWater.positionAttr.array;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 1; i < pos.length; i += 3) {
    minY = Math.min(minY, pos[i]);
    maxY = Math.max(maxY, pos[i]);
  }
  const amplitudeSum = RIVER_WAVE.a1 + RIVER_WAVE.a2 + RIVER_WAVE.a3;
  return {
    vertices: riverWater.positionAttr.count,
    faces: riverWater.faces.length,
    rows: riverWater.rowCount,
    columns: riverWater.colCount,
    rowSpacing: riverWater.rowSpacing,
    riverLength: riverWater.riverLength,
    waterY: RIVER_SPEC.waterY,
    bankY: RIVER_SPEC.bankY,
    bedY: RIVER_SPEC.bedY,
    currentMinY: minY,
    currentMaxY: maxY,
    theoreticalPeak: RIVER_SPEC.waterY + amplitudeSum,
    theoreticalTrough: RIVER_SPEC.waterY - amplitudeSum,
    edgePeak: RIVER_SPEC.waterY + amplitudeSum * RIVER_WAVE.bankEdgeFactor,
    bedHeights: RIVER_BED_GRAVEL.height.slice(),
    bedHighestY: Math.max(...RIVER_BED_GRAVEL.height)
  };
}

// 起跑线：START 地面丝印 + 黑白格，压在起点环岛最上层
function buildStartMarking(renderer) {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 160;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = 'bold 96px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('START', 256, 82);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (renderer && renderer.capabilities) tex.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const mark = new THREE.Mesh(
    new THREE.PlaneGeometry(5.2, 1.6),
    new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    })
  );
  mark.rotation.x = -Math.PI / 2;
  // 开局相机在 -Z 朝 +Z 看：地面平面仅绕 X 翻转会让丝印上下倒置且左右镜像，
  // 再在平面内转 180°，玩家正对起点时看到正立的 START。
  mark.rotation.z = Math.PI;
  mark.position.set(0, 0.07, 1.8);
  mark.renderOrder = 20;
  scene.add(mark);

  const cellGeo = new THREE.PlaneGeometry(0.5, 0.5);
  const light = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false });
  const dark = new THREE.MeshBasicMaterial({ color: 0x37474f, transparent: true, opacity: 0.85, depthWrite: false });
  for (let i = 0; i < 12; i++) {
    const cell = new THREE.Mesh(cellGeo, i % 2 === 0 ? light : dark);
    cell.rotation.x = -Math.PI / 2;
    cell.position.set(-2.75 + i * 0.5, 0.071, 3.1);
    cell.renderOrder = 20;
    scene.add(cell);
  }
}

export function nearRoad(x, z, minDist) {
  for (const [rx, rz] of roadSamples) {
    const dx = x - rx;
    const dz = z - rz;
    if (dx * dx + dz * dz < minDist * minDist) return true;
  }
  if (typeof gravelRoadSamples !== 'undefined') {
    for (const [rx, rz] of gravelRoadSamples) {
      const dx = x - rx;
      const dz = z - rz;
      if (dx * dx + dz * dz < minDist * minDist) return true;
    }
  }
  return false;
}

// 真实路肩/路面范围判定：主路宽，单靠中心线 nearRoad 的阈值不足以避开整幅路面。
export function onRoadSurface(x, z, margin = 0) {
  const info = getRoadInfoAt(x, z);
  return !!info && info.distance <= info.sample.halfWidth + info.sample.shoulder + margin;
}

// ------------------------------------------------------------
// 道路净空：任何摆件（树 / 岩石 / 积木）都不得压在柏油路或停车框上。
// 从起点沿公路一路开到各展板必须全程畅通，障碍只出现在路旁草地。
// ------------------------------------------------------------
export const ROAD_CLEARANCE = 6.5;   // 到道路中心线的安全半径（宽主路 3.2 半宽 + 路肩 + 车身余量）
const PARKING_HALF_X = 5.2;          // 停车框 x±3.6 + 展板与车身余量
const PARKING_HALF_Z = 4.6;
export const ROUNDABOUT_RADIUS = 6.2;
const GARAGE_CLEAR_MARGIN = 2;       // 水泥平台外扩 2 单位，门口也不能堆积木
const BOARD_CLEAR_HALF_D = 1.4;      // 展板本体厚度 + 边框余量

// P2-1 修复：车库整块水泥平台（不是只看停车判定框）一律清空。
export function isInGaragePad(x, z, margin = 0) {
  return Math.abs(x - GARAGE_X) < GARAGE_PAD_HALF_W + GARAGE_CLEAR_MARGIN + margin &&
    Math.abs(z - GARAGE_Z) < GARAGE_PAD_HALF_D + GARAGE_CLEAR_MARGIN + margin;
}

// START 起点圆盘与终点环岛：圆盘内一根草都不长。
export function isInStartRoundabout(x, z, margin = 0) {
  return Math.hypot(x, z) < ROUNDABOUT_RADIUS + 1 + margin;
}

// 展板本体在停车框外侧 BOARD_BACK 处，仍需单独排除。
export function isInShowcaseBoard(x, z, margin = 0) {
  for (const node of TIMELINE_NODES) {
    if (Math.abs(x - node.x) < BOARD_HALF_W + margin &&
        Math.abs(z - (node.z + BOARD_BACK)) < BOARD_CLEAR_HALF_D + margin) return true;
  }
  return false;
}

export function isInParkingZone(x, z, margin = 0) {
  for (const node of TIMELINE_NODES) {
    if (Math.abs(x - node.x) < PARKING_HALF_X + margin &&
        Math.abs(z - node.z) < PARKING_HALF_Z + margin) return true;
  }
  return false;
}

export function isInRiverReserve(x, z, margin = 0) {
  const reach = RIVER_SPEC.halfWidth + RIVER_SPEC.bankWidth + 0.6 + margin;
  for (const sample of riverSamples) {
    const dx = x - sample.x;
    const dz = z - sample.z;
    if (dx * dx + dz * dz < reach * reach) return true;
  }
  return false;
}

// 山脚车库预留地和出生点旁的展台预留地，先进入净空总闸，后期直接落建筑即可。
export function isInReservedGaragePad(x, z, margin = 0) {
  return Math.hypot(x - RESERVED_GARAGE.x, z - RESERVED_GARAGE.z) < RESERVED_GARAGE.radius + margin;
}

export function isInReservedExhibitPad(x, z, margin = 0) {
  return Math.hypot(x - RESERVED_EXHIBIT.x, z - RESERVED_EXHIBIT.z) < RESERVED_EXHIBIT.radius + margin;
}

// 草海 / 岩石 / 积木 / 碎石共用的净空总闸：公路 + 起点圆盘 + 展板 + 停车区 + 车库平台 + 水岸 + 河道 + 预留地。
export function isInExcludedArea(x, z, margin = 0) {
  return isInStartRoundabout(x, z, margin) ||
    isInParkingZone(x, z, margin) ||
    isInShowcaseBoard(x, z, margin) ||
    isInGaragePad(x, z, margin) ||
    (typeof isInRiverReserve === 'function' && isInRiverReserve(x, z, margin)) ||
    (typeof isInReservedGaragePad === 'function' && isInReservedGaragePad(x, z, margin)) ||
    (typeof isInReservedExhibitPad === 'function' && isInReservedExhibitPad(x, z, margin));
}

export function canPlaceProp(x, z, radius = 0, clearance = ROAD_CLEARANCE) {
  if (nearRoad(x, z, clearance + radius)) return false;
  if (isInExcludedArea(x, z, radius)) return false;
  return true;
}

// 原位置不安全时，沿固定环形序列就近寻找草地空位；全部失败则返回 null（跳过该摆件）。
// 确定性搜索，不引入随机，保证每次刷新布局一致。
export function findClearSpot(x, z, radius = 0, clearance = ROAD_CLEARANCE) {
  if (canPlaceProp(x, z, radius, clearance)) return { x, z };
  for (let ring = 1; ring <= 18; ring++) {
    const dist = ring * 2;
    const steps = 16;
    for (let k = 0; k < steps; k++) {
      const a = (k / steps) * Math.PI * 2;
      const nx = x + Math.cos(a) * dist;
      const nz = z + Math.sin(a) * dist;
      if (Math.abs(nx) > LIMIT - 3 || Math.abs(nz) > LIMIT - 3) continue;
      if (canPlaceProp(nx, nz, radius, clearance)) return { x: nx, z: nz };
    }
  }
  return null;
}

// ------------------------------------------------------------
// 沿路 Bruno 风 Low-Poly 暖灯笼街灯：深炭灰方柱 + 斜挑灯臂 + 暖橙发光灯箱。
// 柱脚注册到独立 lampPosts 静态圆碰撞，绝不污染 trees[] 的既有长度与测试。
// 不再生成任何贴地光斑：夜晚照明由 stylize.js 按灯头世界坐标在片元里实时计算。
// ------------------------------------------------------------
function buildStreetlights() {
  if (!roadCurve) return;
  const spots = [];
  const candidates = 18;
  const lateral = MAIN_ROAD_HALF_WIDTH + MAIN_ROAD_SHOULDER + 1.15;
  for (let i = 0; i < candidates && spots.length < 10; i++) {
    const t = 0.10 + (i / (candidates - 1)) * 0.80;
    const p = roadCurve.getPointAt(t);
    const tan = roadCurve.getTangentAt(t);
    const side = i % 2 === 0 ? 1 : -1;
    const nx = -tan.z;
    const nz = tan.x;
    const x = p.x + nx * lateral * side;
    const z = p.z + nz * lateral * side;
    // 避开车道、停车区、车库、展板、START/终点圆盘与起点石雕
    if (onRoadSurface(x, z, 0.45)) continue;
    if (isInExcludedArea(x, z, 1.4)) continue;
    if (Math.hypot(x - 18, z + 8) < 8) continue;
    if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 9)) continue;
    spots.push({ x, z, nx, nz, side, y: getTerrainHeightAt(x, z) });
    lampPosts.push({ x, z, radius: 0.24, kind: 'streetlight' });
  }
  if (!spots.length) return;

  const dummy = new THREE.Object3D();
  const poleMat = stylizeMaterial(new THREE.MeshStandardMaterial({ color: 0x353b42, roughness: 0.85 }));
  const poles = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2, 4.4, 0.2), poleMat, spots.length);
  const shellMat = stylizeMaterial(new THREE.MeshStandardMaterial({ color: 0x292f35, roughness: 0.8 }));
  const shells = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), shellMat, spots.length * 4);
  const lensMat = stylizeMaterial(new THREE.MeshStandardMaterial({
    color: 0xffd9a0, emissive: 0xffb45e, emissiveIntensity: 0, roughness: 0.5
  }));
  const lenses = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.38, 0.34), lensMat, spots.length);

  for (let i = 0; i < spots.length; i++) {
    const s = spots[i];
    // 灯头悬挑到路肩内侧：uLamps 必须用这个坐标，光晕才会正好洒在马路边缘。
    const armX = -s.nx * s.side * 1.45;
    const armZ = -s.nz * s.side * 1.45;
    const armLen = Math.hypot(armX, armZ);
    const yaw = Math.atan2(armX, armZ);
    const hx = s.x + armX;
    const hz = s.z + armZ;
    const baseY = s.y;
    const hy = baseY + 3.96;
    streetlightHeads.push({ x: hx, y: hy, z: hz });

    // 深炭灰方柱，柱脚落在实际地形高程
    dummy.position.set(s.x, baseY + 2.2, s.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);

    // 斜挑灯臂：local +Z 指向路面内侧，末端微微上扬
    dummy.position.set(s.x + armX * 0.5, baseY + 4.16, s.z + armZ * 0.5);
    dummy.lookAt(hx, baseY + 4.34, hz);
    dummy.scale.set(0.14, 0.14, armLen + 0.12);
    dummy.updateMatrix();
    shells.setMatrixAt(i * 4, dummy.matrix);

    // 灯箱深色边框：上盖 / 下托 / 背板，共用同一个 BoxGeometry
    dummy.rotation.set(0, yaw, 0);
    dummy.position.set(hx, baseY + 4.24, hz);
    dummy.scale.set(0.86, 0.10, 0.52);
    dummy.updateMatrix();
    shells.setMatrixAt(i * 4 + 1, dummy.matrix);
    dummy.position.set(hx, baseY + 3.66, hz);
    dummy.scale.set(0.86, 0.10, 0.52);
    dummy.updateMatrix();
    shells.setMatrixAt(i * 4 + 2, dummy.matrix);
    dummy.position.set(hx - armX * 0.10, hy, hz - armZ * 0.10);
    dummy.scale.set(0.10, 0.56, 0.52);
    dummy.updateMatrix();
    shells.setMatrixAt(i * 4 + 3, dummy.matrix);

    // 暖橙发光灯箱本体：夜色高 emissive 触发 P1 Bloom 柔光晕
    dummy.position.set(hx, hy, hz);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    lenses.setMatrixAt(i, dummy.matrix);
  }
  for (const mesh of [poles, shells, lenses]) {
    mesh.instanceMatrix.needsUpdate = true;
    scene.add(mesh);
  }
  lampGlow = { lensMat };
}

// 暴露灯头悬空世界坐标给 stylize.js 的 uLamps，绝不暴露柱脚。
export function getStreetlightHeads() {
  return streetlightHeads;
}

// 氛围联动：day 全灭 / sunset 微亮 / night 高亮暖黄（> Bloom 阈值自然发光）
export function streetlightLens() {
  return lampGlow?.lensMat;
}

export function setStreetlightMood(mood) {
  if (!lampGlow) return;
  const night = mood === 'night';
  const sunset = mood === 'sunset';
  lampGlow.lensMat.emissiveIntensity = night ? 2.2 : sunset ? 0.5 : 0;
}

function readEnvironmentKit() {
  return typeof getEnvironmentKit === 'function' ? getEnvironmentKit() : null;
}

function buildFallbackGrass() {
  function tuftGeometry() {
    const pos = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.35;
      const bx = Math.cos(a) * 0.07;
      const bz = Math.sin(a) * 0.07;
      const tx = Math.cos(a + 0.55) * 0.15;
      const tz = Math.sin(a + 0.55) * 0.15;
      const h = 0.45 + i * 0.10;   // 0.45 / 0.55 / 0.65，叶尖更修长
      pos.push(bx - 0.045, 0, bz - 0.045, bx + 0.045, 0, bz + 0.045, tx, h, tz);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }
  // P2-1 修复：草海 5000 株。优先使用 Forest Pond 拆出的 3 种顶点色草模型（3 个
  // InstancedMesh），加载不到时回退到原程序化三叶片（1 个 InstancedMesh / 1 draw call）。
  // 两种路径都走 stylizeMaterial(..., { wind: true }) 的共享风摆 shader。
  // CPU 每帧完全不碰这 5000 个矩阵——相位由 GPU 读 instanceMatrix[3].xz 算出来。
  const GRASS_COUNT = 5000;
  const dummy = new THREE.Object3D();
  const kit = readEnvironmentKit();
  const kitGrass = kit && kit.grass && kit.grass.length ? kit.grass : null;
  let tufts = null;
  let kitGrassMeshes = null;
  let kitGrassCounts = null;
  if (!kitGrass) {
    const tuftMat = stylizeMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x6f8f4d, roughness: 1, side: THREE.DoubleSide, flatShading: true
      }),
      { wind: true }
    );
    tufts = new THREE.InstancedMesh(tuftGeometry(), tuftMat, GRASS_COUNT);
    tufts.name = 'GrassFallback';
  } else {
    const kitGrassMat = stylizeMaterial(createKitMaterial({ wind: true, roughness: 1 }), { wind: true });
    kitGrassMeshes = kitGrass.map((src) => {
      const mesh = new THREE.InstancedMesh(src.geometry, kitGrassMat, GRASS_COUNT);
      mesh.name = `GrassKit_${src.name}`;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    });
    kitGrassCounts = kitGrassMeshes.map(() => 0);
  }
  const tint = new THREE.Color();

  // 先撒簇心，再在簇心周围高斯式抖动：比纯均匀随机更像自然成片的草丛。
  const CLUSTER_COUNT = 320;
  const clusters = [];
  for (let k = 0; k < CLUSTER_COUNT; k++) {
    const cx = (Math.random() - 0.5) * 168;
    const cz = (Math.random() - 0.5) * 168;
    if (nearRoad(cx, cz, 3.4)) continue;
    if (onRoadSurface(cx, cz, 1.6)) continue;
    if (isInExcludedArea(cx, cz, 1.4)) continue;
    const distance = Math.hypot(cx, cz);
    const spread = 2.4 + Math.random() * 2.2;
    const baseScale = (0.78 + Math.random() * 0.5) * (distance > 55 ? 0.9 : 1);
    const hueShift = (Math.random() - 0.5) * 0.025;
    clusters.push([cx, cz, spread, baseScale, hueShift]);
  }
  if (clusters.length === 0) clusters.push([50, 50, 3.5, 1, 0]);
  let placed = 0;
  let guard = 0;
  while (placed < GRASS_COUNT && guard++ < GRASS_COUNT * 40) {
    const [cx, cz, spread, baseScale, hueShift] = clusters[placed % clusters.length];
    const a = Math.random() * Math.PI * 2;
    const r = Math.sqrt(Math.random()) * spread;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    if (Math.abs(x) > 86 || Math.abs(z) > 86) continue;
    // 整条柏油路、起点/终点圆盘、展板、停车区、车库平台一律不长草。
    if (nearRoad(x, z, 2.7)) continue;
    if (onRoadSurface(x, z, 0.35)) continue;
    if (isInExcludedArea(x, z, 0.9)) continue;
    dummy.position.set(x, getTerrainHeightAt(x, z), z);
    dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
    const s = (0.75 + Math.random() * 0.65) * baseScale;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    if (kitGrassMeshes) {
      const variant = placed % kitGrassMeshes.length;
      kitGrassMeshes[variant].setMatrixAt(kitGrassCounts[variant]++, dummy.matrix);
    } else {
      tufts.setMatrixAt(placed, dummy.matrix);
      tufts.setColorAt(placed, tint.setHSL(
        0.24 + hueShift + Math.random() * 0.025,
        0.27 + Math.random() * 0.08,
        0.28 + Math.random() * 0.1
      ));
    }
    placed++;
  }
  if (kitGrassMeshes) {
    kitGrassMeshes.forEach((mesh, index) => {
      mesh.count = kitGrassCounts[index];
      mesh.instanceMatrix.needsUpdate = true;
    });
  } else {
    tufts.count = placed;
    tufts.instanceMatrix.needsUpdate = true;
    if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
    scene.add(tufts);
  }
}

function buildGroundDetails() {
  const allowed = (x, z) => !onRoadSurface(x, z, 1.0) && !isInExcludedArea(x, z, 1.0);
  if (!buildMeadow(scene, terrainMesh.geometry, GROUND_SIZE, allowed)) buildFallbackGrass();

  const dummy = new THREE.Object3D();
  const pebbles = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.09, 0),
    new THREE.MeshStandardMaterial({ color: 0xa8aea5, roughness: 1, flatShading: true }),
    280
  );
  let placed = 0;
  while (placed < 280) {
    const x = (Math.random() - 0.5) * 172;
    const z = (Math.random() - 0.5) * 172;
    if (nearRoad(x, z, 2.4)) continue;
    if (onRoadSurface(x, z, 0.2)) continue;
    if (isInExcludedArea(x, z, 0.5)) continue;
    dummy.position.set(x, getTerrainHeightAt(x, z) + 0.05, z);
    dummy.rotation.set(Math.random() * 0.4, Math.random() * Math.PI, Math.random() * 0.4);
    const s = 0.7 + Math.random() * 1.2;
    dummy.scale.set(s, 0.55 * s, s);
    dummy.updateMatrix();
    pebbles.setMatrixAt(placed, dummy.matrix);
    placed++;
  }
  pebbles.instanceMatrix.needsUpdate = true;
  scene.add(pebbles);
}

// ------------------------------------------------------------
// 柔风弧带：8 条半空高度、带弧度且两端渐隐的极淡光带，顺着草浪同一风向飘过。
// 1 个 InstancedMesh / 1 个 draw call，和草浪共用 stylize.js 的 uTime。
// 顶点 alpha 让两端自然消散（材质 opacity 0.16 ≤ 0.18），不再是贴地死直白线。
// ------------------------------------------------------------
const WIND_LINE_COUNT = 8;
const WIND_DIR_X = 0.16 / Math.hypot(0.16, 0.11);
const WIND_DIR_Z = 0.11 / Math.hypot(0.16, 0.11);

function makeWindArcGeometry() {
  const SEG = 12;
  const positions = [];
  const colors = [];
  const indices = [];
  for (let i = 0; i <= SEG; i++) {
    const u = i / SEG;
    const taper = Math.sin(Math.PI * u);
    const x = u - 0.5;
    const arc = Math.sin(Math.PI * u) * 0.16;                 // 中段轻微弓起，整条带子有弧度
    const halfW = 0.003 + 0.017 * Math.pow(taper, 1.2);       // 两端收尖
    const alpha = Math.pow(taper, 1.6);                       // 两端渐隐，杜绝硬切白线
    positions.push(x, arc - halfW, 0, x, arc + halfW, 0);
    colors.push(1, 1, 1, alpha, 1, 1, 1, alpha);
    if (i < SEG) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  geo.setIndex(indices);
  return geo;
}

function buildWindLines() {
  const mesh = new THREE.InstancedMesh(
    makeWindArcGeometry(),
    new THREE.MeshBasicMaterial({
      color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.16,
      depthWrite: false, side: THREE.DoubleSide, fog: true
    }),
    WIND_LINE_COUNT
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  const seeds = [];
  for (let i = 0; i < WIND_LINE_COUNT; i++) {
    seeds.push({
      x: (Math.random() - 0.5) * 150,
      z: (Math.random() - 0.5) * 150,
      y: 1.2 + Math.random() * 1.6,
      len: 3.2 + Math.random() * 3.4,
      phase: Math.random() * 180
    });
  }
  windLines = { mesh, seeds, dummy: new THREE.Object3D() };
  scene.add(mesh);
  updateWindLines();
}

function updateWindLines() {
  if (!windLines) return;
  const t = getWindTime();
  const d = windLines.dummy;
  const yaw = -Math.atan2(WIND_DIR_Z, WIND_DIR_X);
  for (let i = 0; i < WIND_LINE_COUNT; i++) {
    const s = windLines.seeds[i];
    const travel = (s.phase + t * 2.6) % 180;
    d.position.set(
      ((s.x + WIND_DIR_X * travel + 90) % 180) - 90,
      s.y,
      ((s.z + WIND_DIR_Z * travel + 90) % 180) - 90
    );
    d.rotation.set(-Math.PI / 2, 0, yaw);
    d.scale.set(s.len, 1, 1);
    d.updateMatrix();
    windLines.mesh.setMatrixAt(i, d.matrix);
  }
  windLines.mesh.instanceMatrix.needsUpdate = true;
}

// ------------------------------------------------------------
// 松树：粗壮树干 + 三层错落圆锥树冠，树根绝对不动
// ------------------------------------------------------------
export function createTree(x, z, scale = 1, tint = 0x5fae72, groundY = 0) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.2, 0.28, 1.45, 7),
    new THREE.MeshStandardMaterial({ color: 0x9b6b4f, roughness: 1, flatShading: true })
  );
  trunk.position.y = 0.72;
  trunk.castShadow = true;
  trunk.receiveShadow = true;

  const crownPivot = new THREE.Group();
  crownPivot.position.y = 1.35;
  const ch = (v) => Math.min(255, Math.max(0, v));
  const r = (tint >> 16) & 0xff;
  const gg = (tint >> 8) & 0xff;
  const b = tint & 0xff;
  const tint2 = (ch(r + 12) << 16) | (ch(gg + 12) << 8) | ch(b + 12);
  const tint3 = (ch(r + 24) << 16) | (ch(gg + 24) << 8) | ch(b + 24);
  const layerMat = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.94, flatShading: true });
  for (const [radius, height, y, color] of [
    [1.12, 1.9, 0.72, tint], [0.9, 1.7, 1.62, tint2], [0.65, 1.5, 2.48, tint3]
  ]) {
    const crown = new THREE.Mesh(new THREE.ConeGeometry(radius, height, 7), layerMat(color));
    crown.position.set((Math.random() - 0.5) * 0.14, y, (Math.random() - 0.5) * 0.14);
    crown.rotation.y = Math.random() * Math.PI * 0.25;
    crown.scale.set(0.92 + Math.random() * 0.16, 0.94 + Math.random() * 0.12, 0.92 + Math.random() * 0.16);
    crown.castShadow = true;
    crown.receiveShadow = true;
    crownPivot.add(crown);
  }
  g.add(trunk, crownPivot);
  g.position.set(x, groundY, z);
  g.scale.setScalar(scale);
  scene.add(g);

  trees.push({
    x, z, radius: 0.28 * scale + 0.1, pivot: crownPivot, scale,
    groundY, swayX: 0, swayZ: 0, swayVelX: 0, swayVelZ: 0
  });
}

export function updateTrees(dt) {
  for (const t of trees) {
    if (!t.pivot) continue;
    t.swayVelX += (-t.swayX * 80 - t.swayVelX * 11) * dt;
    t.swayVelZ += (-t.swayZ * 80 - t.swayVelZ * 11) * dt;
    t.swayX += t.swayVelX * dt;
    t.swayZ += t.swayVelZ * dt;
    if (Math.abs(t.swayX) > 0.09) { t.swayX = Math.sign(t.swayX) * 0.09; t.swayVelX *= -0.2; }
    if (Math.abs(t.swayZ) > 0.09) { t.swayZ = Math.sign(t.swayZ) * 0.09; t.swayVelZ *= -0.2; }
    t.pivot.rotation.x = t.swayX;
    t.pivot.rotation.z = t.swayZ;
    // P1-2：若该树已转入渲染合批池，同步 3 层树冠实例矩阵（碰撞结构不变）。
    // mock 测试环境里 t 没有 _crownSlots 字段，自动跳过，完全兼容 collision.test。
    if (t._crownSlots) syncTreeCrownInstances(t);
    // 新版：Forest Pond 拆出的整棵松树实例，绕树根按 sway 轻微摆动。
    if (t._kitTree && typeof syncKitTreeInstance === 'function') syncKitTreeInstance(t);
  }
  // 风线与草浪同属一个风场，挂在已存在的每帧更新入口上，不增加主循环调用点。
  // typeof 守卫保证 collision.test 提取本函数时即使没有 windLines 也不会报错。
  if (typeof windLines !== 'undefined' && windLines) updateWindLines();
  // 河道水面每帧推动真实顶点与面颜色；同样用 typeof 守卫兼容抽取函数测试。
  if (typeof riverWater !== 'undefined' && riverWater && typeof updateRiverWater === 'function') {
    updateRiverWater(getWindTime());
  }
}

// P1-2：把 createTree 建立的 24 组树（每组树干 1 + 树冠 3 = 4 Mesh）
// 转成 4 个 InstancedMesh（1 树干池 + 3 树冠层池）。trees[] 的 x/z/radius/pivot
// 与 sway 摇晃逻辑全部保留；只替换渲染表现，不动碰撞接口。
let treeBatch = null;
let kitTreeBatch = null;

function syncKitTreeInstance(t) {
  const batch = kitTreeBatch;
  const slot = t._kitTree;
  if (!batch || !slot) return;
  const mesh = batch.meshes[slot.variant];
  if (!mesh) return;
  batch.euler.set(t.pivot.rotation.x, slot.yaw, t.pivot.rotation.z, 'YXZ');
  batch.quat.setFromEuler(batch.euler);
  batch.dummy.position.set(t.x, t.groundY || 0, t.z);
  batch.dummy.quaternion.copy(batch.quat);
  batch.dummy.scale.setScalar(slot.scale);
  batch.dummy.updateMatrix();
  mesh.setMatrixAt(slot.index, batch.dummy.matrix);
  mesh.instanceMatrix.needsUpdate = true;
}

function syncAllKitTrees() {
  for (const t of trees) if (t._kitTree) syncKitTreeInstance(t);
}
function syncTreeCrownInstances(t) {
  if (!treeBatch) return;
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(t.pivot.rotation.x, 0, t.pivot.rotation.z));
  for (const slot of t._crownSlots) {
    treeBatch.dummy.position.set(t.x, (t.groundY || 0) + 1.35 * slot.scale, t.z);
    treeBatch.dummy.quaternion.copy(q);
    treeBatch.dummy.scale.setScalar(slot.scale);
    treeBatch.dummy.updateMatrix();
    const local = slot.localMatrix;
    const world = treeBatch.m4.clone().multiplyMatrices(treeBatch.dummy.matrix, local);
    treeBatch.meshes[slot.layer].setMatrixAt(slot.index, world);
  }
  for (const mesh of treeBatch.meshes) mesh.instanceMatrix.needsUpdate = true;
}

export function batchTreesForRender() {
  if (treeBatch || kitTreeBatch || trees.length === 0) return;
  const realTrees = trees.filter((t) => t.pivot && t.pivot.isObject3D);
  const kit = readEnvironmentKit();
  const orchard = orchardMeshes(scene, realTrees.length);
  if (orchard || (kit && kit.pines && kit.pines.length)) {
    // 树干和叶片共用同一份实例矩阵。新资产加载失败时使用 Forest Pond 松树。
    // 碰撞、树位、scale 与 sway 全部沿用原 trees[] 数据，只替换渲染表现。
    const meshes = orchard ? orchard.map(pair => pair.core) : kit.pines.map((src) => {
      const mesh = new THREE.InstancedMesh(src.geometry, createKitMaterial({ roughness: 0.94 }), realTrees.length);
      mesh.name = `PineKit_${src.name}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    });
    kitTreeBatch = { meshes, dummy: new THREE.Object3D(), quat: new THREE.Quaternion(), euler: new THREE.Euler() };
    const counts = meshes.map(() => 0);
    realTrees.forEach((t, ti) => {
      const group = t.pivot.parent;
      const variant = ti % meshes.length;
      t._kitTree = {
        variant,
        index: counts[variant]++,
        scale: group ? group.scale.x : 1,
        yaw: (ti * 2.399963229728653) % (Math.PI * 2)
      };
      if (group) group.visible = false;
    });
    meshes.forEach((mesh, index) => { mesh.count = counts[index]; });
    orchard?.forEach(({ leaves }, i) => { leaves.count = counts[i]; });
    syncAllKitTrees();
    return;
  }
  const LAYERS = [
    [1.12, 1.9, 0.72], [0.9, 1.7, 1.62], [0.65, 1.5, 2.48]
  ];
  const meshes = LAYERS.map(([r, h]) => new THREE.InstancedMesh(
    new THREE.ConeGeometry(r, h, 7),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, flatShading: true }),
    realTrees.length
  ));
  const trunkMesh = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.2, 0.28, 1.45, 7),
    new THREE.MeshStandardMaterial({ color: 0x9b6b4f, roughness: 1, flatShading: true }),
    realTrees.length
  );
  for (const m of meshes) { m.castShadow = true; m.receiveShadow = true; scene.add(m); }
  trunkMesh.castShadow = true; trunkMesh.receiveShadow = true; scene.add(trunkMesh);

  treeBatch = {
    meshes, trunk: trunkMesh,
    dummy: new THREE.Object3D(), m4: new THREE.Matrix4(), color: new THREE.Color(),
    trunkDummy: new THREE.Object3D()
  };
  const tDummy = treeBatch.trunkDummy;
  const c = treeBatch.color;
  // trees[] 里混有 registerStaticPedestal 注册的立柱（pivot=null），只合批真树。
  realTrees.forEach((t, ti) => {
    const { pivot } = t;
    const group = pivot.parent;   // createTree 的根 Group
    const scale = group ? group.scale.x : 1;
    // 树干：位置/朝向不随摇晃变化（树根绝对不动）
    tDummy.position.set(t.x, (t.groundY || 0) + 0.72 * scale, t.z);
    tDummy.rotation.set(0, 0, 0);
    tDummy.scale.setScalar(scale);
    tDummy.updateMatrix();
    trunkMesh.setMatrixAt(ti, tDummy.matrix);

    // 记录每层树冠的局部矩阵（相对 pivot），颜色从原 Mesh 读取
    t._crownSlots = [];
    const crowns = pivot.children.filter((ch) => ch.isMesh);
    crowns.forEach((crown, li) => {
      if (li >= LAYERS.length) return;
      c.copy(crown.material.color);
      meshes[li].setColorAt(ti, c);
      crown.updateMatrix();
      t._crownSlots.push({
        layer: li, index: ti, scale,
        localMatrix: crown.matrix.clone()
      });
    });
    if (group) group.visible = false;   // 原 Mesh 不再渲染，碰撞与 pivot 引用保留
  });
  trunkMesh.instanceMatrix.needsUpdate = true;
  for (const m of meshes) if (m.instanceColor) m.instanceColor.needsUpdate = true;
  syncAllTreeCrowns();
}

function syncAllTreeCrowns() {
  for (const t of trees) if (t._crownSlots) syncTreeCrownInstances(t);
}

// ------------------------------------------------------------
// 岩石堆 / 玩具积木
// ------------------------------------------------------------
// P1-2：岩石实例池。优先使用 Forest Pond 拆出的 4 种顶点色岩石（4 个 InstancedMesh），
// 缺失时回退到单位二十面体（1 个 InstancedMesh）。每实例用 setMatrixAt 承载尺寸/旋转。
let rockPool = null;
function getRockPool() {
  if (rockPool) return rockPool;
  const CAP = 96;
  const kit = readEnvironmentKit();
  const kitRocks = kit && kit.rocks ? kit.rocks : [];
  const meshes = [];
  let kitMode = false;
  if (kitRocks.length) {
    kitMode = true;
    const mat = createKitMaterial({ roughness: 0.97 });
    for (const src of kitRocks) {
      const mesh = new THREE.InstancedMesh(src.geometry, mat, CAP);
      mesh.name = `RockKit_${src.name}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      scene.add(mesh);
      meshes.push(mesh);
    }
  } else {
    const mesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(1, 0),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.97, flatShading: true }),
      CAP
    );
    mesh.name = 'RockPoolFallback';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);
    meshes.push(mesh);
  }
  rockPool = {
    meshes,
    counts: meshes.map(() => 0),
    dummy: new THREE.Object3D(),
    color: new THREE.Color(),
    cap: CAP,
    kitMode,
    cursor: 0
  };
  return rockPool;
}

export function addRockPile(cx, cz, pieces) {
  // 整组岩石必须远离柏油路和停车框，否则整堆跳过
  if (!canPlaceProp(cx, cz, 2.6)) return;
  const pool = getRockPool();
  for (const [dx, dz, size, solid] of pieces) {
    const x = cx + dx;
    const z = cz + dz;
    const variant = pool.cursor++ % pool.meshes.length;
    const slot = pool.counts[variant];
    if (slot >= pool.cap) continue;
    const mesh = pool.meshes[variant];
    const groundY = getTerrainHeightAt(x, z);
    if (pool.kitMode) {
      // Kit 资产：底点归零、最大边归一化为 1.0；沿用岩堆原尺寸档位与脚下阴影半径。
      pool.dummy.position.set(x, groundY, z);
      pool.dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      pool.dummy.scale.set(size * 1.05, size * 0.95, size * 1.05);
    } else {
      pool.dummy.position.set(x, groundY + size * 0.52, z);
      pool.dummy.rotation.set(Math.random() * 0.5, Math.random() * Math.PI, Math.random() * 0.4);
      pool.dummy.scale.set(size * 1.15, size * 0.82, size);
    }
    pool.dummy.updateMatrix();
    mesh.setMatrixAt(slot, pool.dummy.matrix);
    if (!pool.kitMode) {
      mesh.setColorAt(slot, pool.color.setHex(Math.random() > 0.5 ? 0xb9bec0 : 0x9fa8ab));
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    pool.counts[variant] = slot + 1;
    mesh.count = pool.counts[variant];
    mesh.instanceMatrix.needsUpdate = true;
    makeStaticContactShadow(x, z, size * 1.25, 0.3, groundY);
    if (solid) registerStaticPedestal(x, z, size * 0.92, 'rock');
  }
}

// P1-2：玩具积木渲染实例池。物理仍用每个 o.mesh（保留 Box3.setFromObject 与
// 位置/倾斜弹簧），但渲染改由 1 个 InstancedMesh 承担：o.mesh 设 visible=false，
// 每帧由 syncObstacleInstances 把 o.mesh 的 position/rotation 写进实例矩阵。
let blockPool = null;
function getBlockPool() {
  if (blockPool) return blockPool;
  const CAP = 128;
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.05, flatShading: true }),
    CAP
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  blockPool = { mesh, dummy: new THREE.Object3D(), color: new THREE.Color(), count: 0, cap: CAP };
  return blockPool;
}

// 每帧同步：把所有积木实例的矩阵从 o.mesh 刷新（位置 + 倾斜）。
export function syncObstacleInstances(list) {
  if (!blockPool) return;
  const d = blockPool.dummy;
  let n = 0;
  for (const o of list) {
    if (o.isLetter || o._instSlot === undefined) continue;
    d.position.set(o.x, o.mesh.position.y, o.z);
    d.rotation.set(o.tiltX, 0, o.tiltZ);
    d.scale.set(o.w, o.h, o.d);
    d.updateMatrix();
    blockPool.mesh.setMatrixAt(o._instSlot, d.matrix);
    n++;
  }
  blockPool.mesh.count = n;
  blockPool.mesh.instanceMatrix.needsUpdate = true;
}

export function addObstacleBlock(cx, cz, dx, dz, w, h, d, color, baseY = 0) {
  // 单块积木若落在公路 / 停车框内则直接跳过，保证行车路线全程无阻
  const bx = cx + dx;
  const bz = cz + dz;
  if (!canPlaceProp(bx, bz, Math.max(w, d) / 2)) return;
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, flatShading: true })
  );
  const x = cx + dx;
  const z = cz + dz;
  mesh.position.set(x, baseY + h / 2, z);
  mesh.visible = false;   // 渲染改由 blockPool 承担；mesh 保留给碰撞/物理
  scene.add(mesh);
  const pool = getBlockPool();
  const slot = pool.count < pool.cap ? pool.count++ : -1;
  if (slot >= 0) {
    pool.dummy.position.set(x, baseY + h / 2, z);
    pool.dummy.rotation.set(0, 0, 0);
    pool.dummy.scale.set(w, h, d);
    pool.dummy.updateMatrix();
    pool.mesh.setMatrixAt(slot, pool.dummy.matrix);
    pool.mesh.setColorAt(slot, pool.color.setHex(color));
    pool.mesh.count = pool.count;
    pool.mesh.instanceMatrix.needsUpdate = true;
    if (pool.mesh.instanceColor) pool.mesh.instanceColor.needsUpdate = true;
  }
  const o = {
    mesh, w, h, d, x, z, homeX: x, homeZ: z, minY: baseY, maxY: baseY + h,
    vx: 0, vz: 0, mass: Math.max(1, w * h * d * 3),
    tiltX: 0, tiltZ: 0, tiltVelX: 0, tiltVelZ: 0, box: new THREE.Box3(),
    _instSlot: slot
  };
  syncObstacleBox(o);
  obstacles.push(o);
}

function buildProps() {
  const treeSpots = [
    [-38, -36, 1.3, 0x5fae72], [-30, -42, 0.9, 0x74c47f], [-42, -20, 1.1, 0x4f9e68],
    [36, -38, 1.2, 0x68b878], [42, -26, 0.85, 0x7cc784], [38, 34, 1.25, 0x5aa86f],
    [-36, 37, 1.0, 0x6fbe7b], [-16, 43, 0.8, 0x82c98d],
    [-72, -58, 1.5, 0x5fae72], [-62, -66, 1.2, 0x74c47f], [-50, -70, 1.35, 0x4f9e68],
    [-78, -20, 1.1, 0x68b878], [-70, 12, 1.25, 0x7cc784], [-76, 40, 1.4, 0x5aa86f],
    [-44, 72, 1.15, 0x6fbe7b], [-30, 78, 1.3, 0x82c98d], [10, 72, 1.2, 0x5fae72],
    [34, 68, 1.45, 0x74c47f], [62, 58, 1.3, 0x4f9e68], [76, 30, 1.15, 0x68b878],
    [70, -12, 1.4, 0x7cc784], [66, -52, 1.25, 0x5aa86f], [40, -72, 1.35, 0x6fbe7b],
    [4, -76, 1.1, 0x82c98d]
  ];
  for (const [x0, z0, s, c] of treeSpots) {
    let x = x0;
    let z = z0;
    if (!canPlaceProp(x, z, 1.2)) {
      // 新道路/河道/预留地占用了原点位时，沿确定性环形搜索最近草地，树位总数保持不变。
      const spot = findClearSpot(x, z, 1.2);
      if (!spot) continue;
      x = spot.x;
      z = spot.z;
    }
    const groundY = getTerrainHeightAt(x, z);
    createTree(x, z, s, c, groundY);
    makeStaticContactShadow(x, z, 1.5 * s, 0.34, groundY);
  }

  for (const [x0, z0] of [
    [44, 44], [-44, -50], [52, -30], [-50, 62], [8, 58],
    [-70, -40], [58, 12], [-58, 8], [30, -58], [-20, -62]
  ]) {
    let x = x0;
    let z = z0;
    if (!canPlaceProp(x, z, 2.6)) {
      const spot = findClearSpot(x, z, 2.6);
      if (!spot) continue;
      x = spot.x;
      z = spot.z;
    }
    addRockPile(x, z, [[0, 0, 2.2, true], [2.0, 1.2, 1.25, false], [-1.7, 1.5, 0.95, false]]);
  }

  const C = { red: 0xff6b6b, yellow: 0xffd166, blue: 0x4d96ff, green: 0x4ecdc4, orange: 0xff9f1c, purple: 0xa78bfa };
  const colors = [C.red, C.yellow, C.blue, C.green, C.orange, C.purple];
  for (let row = 0; row < 2; row++) {
    const count = row === 0 ? 9 : 8;
    for (let i = 0; i < count; i++) {
      addObstacleBlock(-8 + i * 2 + (row ? 1 : 0), -30 + row * 1.05, 0, 0,
        1.7, 0.72, 0.82, colors[(i + row * 2) % colors.length]);
    }
  }
  for (let r = 0; r < 5; r++) {
    for (let i = 0; i <= r; i++) {
      addObstacleBlock(-26 + (i - r / 2) * 1.05, 14 - r * 1.05, 0, 0,
        0.82, 1.12, 0.82, colors[(i + r) % colors.length]);
    }
  }
  for (let ix = -1; ix <= 1; ix++) {
    for (let iz = -1; iz <= 1; iz++) {
      addObstacleBlock(27 + ix * 1.15, -14 + iz * 1.15, 0, 0,
        0.78, 1.35, 0.78, colors[(ix * 3 + iz * 5 + 12) % colors.length]);
    }
  }
  [
    [-20, -18], [-17.6, -19.4], [-22.2, -20.6], [-18.9, -22.1],
    [-23.5, -16.8], [-15.8, -16.2], [-21.1, -23.4], [-16.4, -24.5],
    [18, 20], [21.3, 18.7], [17.4, 22.6], [22.7, 22.1],
    [16.1, 17.4], [24.1, 20.3], [18.8, 24.8], [20.5, 16.6]
  ].forEach(([x, z], i) => addObstacleBlock(x, z, 0, 0, 0.95, 0.88, 0.95, colors[i % colors.length]));
  for (let i = 0; i < 7; i++) {
    addObstacleBlock(-6 + i * 2, 30, 0, 0, 1.55, 0.78, 0.8, colors[(i + 3) % colors.length]);
  }
  [[-8, 34], [8.5, 32], [50, 8], [-34, -8], [34, -8]].forEach(([x, z], i) => {
    addObstacleBlock(x, z, 0, 0, 0.85, 1.2, 0.85, colors[(i + 1) % colors.length]);
  });
}

// Forest Pond 拆出的枯枝铺地：只做装饰，不注册碰撞、不挡车，
// 复用 canPlaceProp 统一净空，未加载到资产包时整体跳过。
function buildDeadwood() {
  const kit = readEnvironmentKit();
  const branches = kit && kit.branches ? kit.branches : null;
  if (!branches || !branches.length) return;
  const COUNT = 48;
  const CAP = 24;
  const mat = createKitMaterial({ roughness: 1 });
  mat.side = THREE.DoubleSide;
  const meshes = branches.map((src) => {
    const mesh = new THREE.InstancedMesh(src.geometry, mat, CAP);
    mesh.name = `BranchKit_${src.name}`;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    scene.add(mesh);
    return mesh;
  });
  const counts = meshes.map(() => 0);
  const dummy = new THREE.Object3D();
  let placed = 0;
  let guard = 0;
  while (placed < COUNT && guard++ < COUNT * 40) {
    const x = (Math.random() - 0.5) * 164;
    const z = (Math.random() - 0.5) * 164;
    if (nearRoad(x, z, 3.2)) continue;
    if (onRoadSurface(x, z, 0.4)) continue;
    if (isInExcludedArea(x, z, 0.8)) continue;
    if (Math.hypot(x, z) < 16) continue;
    const variant = placed % meshes.length;
    const slot = counts[variant]++;
    const scale = 1.05 + Math.random() * 1.15;
    dummy.position.set(x, getTerrainHeightAt(x, z) + 0.028, z);
    dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    meshes[variant].setMatrixAt(slot, dummy.matrix);
    placed++;
  }
  meshes.forEach((mesh, index) => {
    mesh.count = counts[index];
    mesh.instanceMatrix.needsUpdate = true;
  });
}

export function buildEnvironment(ctx) {
  setupEnvContext(ctx);
  skyDome = makeSkyDome(scene, HORIZON);
  prepareRoadNetwork();
  prepareRiver();
  prepareTerrainField();
  buildTerrain(ctx.renderer);
  buildTimelineRoad(ctx.renderer);
  buildRiverBed();
  buildRiverEndBanks();
  buildRiver(ctx.renderer);
  buildStartMarking(ctx.renderer);
  buildGroundDetails();
  buildWindLines();
  buildProps();
  buildDeadwood();
  buildStreetlights();
  batchTreesForRender();
  bakeStaticVertexAO();
}
