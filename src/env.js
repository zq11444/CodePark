import { buildPass } from './pass-scenery.js';
import { driveHeight, pavedDistance } from './pass.js';
import { INNER_DECK_HALF_WIDTH, bridgeX, innerBridgeDeckAt } from './inner-bridges.js';
import { buildCountryside } from './countryside.js';
import * as THREE from 'three';
import { orchardMeshes, buildOrchardHorizon } from './orchard.js';
import { buildMeadow, meadowValue, shadeMeadowGround } from './meadow.js';
import { TIMELINE_NODES } from './projects.js';
import { CAMERA_PRESETS } from './camera.js';
import { appendStartPad } from './start-pad.js';
import { mountRoadModel, roadEdgeDistance } from './road-model.js';
import { mountLanterns } from './lantern.js';
import {
  GARAGE_X, GARAGE_Z, GARAGE_PAD_HALF_W, GARAGE_PAD_HALF_D, BOARD_BACK, BOARD_HALF_W, BOARD_CLEAR_HALF_D
} from './showcase.js';
import { streamTerrain, markCrossings } from './world.js';
import { SIGNS, fieldReserve, deepWoods, lakeDistance, villageWeight } from './regions.js';
import { forestFloor, trailDistance, EXTENT } from './forest-floor.js';
import { buildRiverbank } from './riverbank.js';
import { paintRiver } from './river.js';
import { skyMaterial } from './atmosphere.js';
import { mountainRange } from './mountains.js';
import { buildWoodland } from './woodland.js';
import { buildWildlife } from './wildlife.js';
import { inClearing } from './decor.js';
import { stylizeMaterial, getWindTime, MOODS, skyWeights, skyClock } from './stylize.js';
import { getEnvironmentKit, createKitMaterial } from './environment-assets.js';
import { TERRAIN_SIZE, WORLD_SIZE, PLAY_LIMIT, createTerrainField, drivingSurfaceSampler, smoothstep, terrainMeshSampler } from './terrain.js';

/* ============================================================
 * env.js · 沙盘环境与统一公路
 * ------------------------------------------------------------
 * 天空渐变穹顶 / 雾 / 起伏高度场 / 远景森林与边界密林 / 低模草叶碎石 /
 * 宽主路 + 接入山脚车库预留地的碎石土路 / 河道 / 松树 / 岩石 / 玩具积木
 * ============================================================ */

export const GROUND_SIZE = TERRAIN_SIZE; // authored centre only
export const LIMIT = PLAY_LIMIT;
export let updateWorld;
export const HORIZON = 0xf0a978; // 傍晚暖橙地平线，与天空穹顶地平线严格一致，无土黄色断层

// 双道路宽度与预留地：主路为真实几何的双车道公路，碎石路接入山脚车库预留地。
const MAIN_ROAD_HALF_WIDTH = 3.2;
// 草甸紧贴沥青。仅保留窄倒角，路床和灯柱仍沿用原来的净空。
const MAIN_ROAD_SHOULDER = 0.058;
const MAIN_ROAD_MARGIN = 0.7;
const GRAVEL_ROAD_HALF_WIDTH = 1.72;
const GRAVEL_ROAD_SHOULDER = 0.55;
const JUNCTION_ROWS = 8;
const START_JOIN_ROW = 8;
const START_ROW = 11;
const EDGE_LINE = Object.freeze({ inset: 0.22, width: 0.12 });
const PAD_HEIGHT = 0.026;
const endRound = Object.freeze({ x: TIMELINE_NODES[2].roadX - 7.5, z: TIMELINE_NODES[2].roadZ + 8 });
// North end of the asphalt, measured from the last project station.
export const TRAIL_START = endRound.z + 2;
export const RESERVED_GARAGE = Object.freeze({ x: -78, z: 26, radius: 5.4, y: 0.55 });
const RIVER_SPEC = Object.freeze({
  halfWidth: 3.1,
  bankWidth: 2.2,
  blend: 5.0,
  bedY: -0.95,
  bankY: 0.30,
  waterY: 0.04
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
const RIVER_VISUAL_EXTENSION = WORLD_SIZE / 2 - GROUND_SIZE / 2 + 12;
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
let groundHeight = null;
let drivingHeight = null;
let mainRoadPlan = null;
let gravelRoadPlan = null;
let riverPlan = null;
let riverWater = null;   // 河道水面动画状态：每帧由 updateRiverWater 推动真实顶点
let forest = null;
let animatedTrees;
let terrainMesh = null;  // 静态 AO 烘焙目标：Terrain_Heightfield 的顶点色
let terrainBaseColors = null;
let horizonForestEntries = []; // 边界森林 AO 遮挡源（构建地形时收集）
let woodlandShade = [];
let staticAOBakeInfo = null;  // 烘焙统计，便于验证 / 调参
const riverSamples = [];

export function setupEnvContext(ctx) {
  decorKit = ctx.decor;
  supplyPools.clear();
  scene = ctx.scene;
  trees = ctx.trees;
  animatedTrees = [];
  obstacles = ctx.obstacles;
  lampPosts = ctx.lampPosts || [];
  streetlightHeads = [];
  registerStaticPedestal = ctx.registerStaticPedestal;
  syncObstacleBox = ctx.syncObstacleBox;
}

// 车辆与摆件共用的最终地表高度（包含平台整平、河道下切和道路切坡）。
export function getTerrainHeightAt(x, z) {
  if (drivingHeight && Math.max(Math.abs(x), Math.abs(z)) <= GROUND_SIZE / 2) {
    return drivingHeight(x, z);
  }
  if (forest) return driveHeight(x,z,forest.heightAt);
  return terrainField ? terrainField.heightAt(x, z) : 0;
}

// Fast triangle sampler for the headlight fan, including the forest beyond
// the map. Avoid querying the road collision grid thousands of times a frame.
export function getGroundHeight(x, z) {
  return driveHeight(x,z,forest.heightAt);
}

export function getTerrainNormalAt(x, z) {
  if (!terrainField) return [0, 1, 0];
  if (forest && Math.max(Math.abs(x),Math.abs(z)) > GROUND_SIZE/2) {
    return forest.normalAt(Math.round(x),Math.round(z),new THREE.Vector3()).toArray();
  }
  return terrainField.normalAt(x, z);
}

export function getRoadInfoAt(x, z) {
  const innerBridge = innerBridgeDeckAt(x, z);
  if (innerBridge) {
    const distance = Math.abs(x - bridgeX(innerBridge, z - innerBridge.z));
    return { kind: 'wood', road: 'inner-bridge', sample: { halfWidth: INNER_DECK_HALF_WIDTH, shoulder: 0 },
      distance, edgeDistance: distance - INNER_DECK_HALF_WIDTH, onRoad: true };
  }
  if (Math.max(Math.abs(x),Math.abs(z)) > GROUND_SIZE/2 ||
      (z >= TRAIL_START && Math.abs(x - endRound.x) < 5)) {
    const distance = trailDistance(x,z);
    const paved=pavedDistance(x,z);
    if(paved<=3.5) return {kind:'main',sample:{halfWidth:3.2,shoulder:.3},distance:paved,edgeDistance:paved-3.5,onRoad:true};
    return { kind: 'gravel', sample: { halfWidth: 2.2, shoulder: .4 }, distance, edgeDistance: distance-2.6, onRoad: distance<=2.6 };
  }
  return terrainField ? terrainField.roadInfoAt(x, z) : null;
}

// 仅起点保留回车区，乡间路口按实际路宽和材质判定。
export function isOnTurnaround(x, z) {
  return !!drivingHeight && isInStartRoundabout(x, z) &&
    drivingHeight(x, z) > groundHeight(x, z);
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
  // 每米一个网格，让路堤、停车区和草坡的衔接有足够的顶点。
  const SEGMENTS = 180;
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
      const y = terrainField.heightAt(x, z);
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
      vertexColors: true
    })
  );
  shadeMeadowGround(ground.material);
  ground.name = 'Terrain_Heightfield';
  ground.receiveShadow = true;
  terrainMesh = ground;
  groundHeight = terrainMeshSampler(terrainGeo, GROUND_SIZE);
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

function buildForestHorizon() {
  forest = forestFloor(terrainMesh.geometry, GROUND_SIZE, riverPlan.visualSamples);
  const random = seededRandom(0x51f15e);
  const entries = [];
  const greens = [0x2c4a35,0x35573d,0x3e6143,0x294333,0x456a4c];
  // Jittered groves alternate with open valleys. Leave the centre intact,
  // including the parking apron and the northern outlet.
  for (let i=-EXTENT; i<EXTENT; i+=7) for (let j=-EXTENT; j<EXTENT; j+=7) {
    const x=i+1+random()*5, z=j+1+random()*5;
    const edge=Math.max(Math.abs(x),Math.abs(z));
    if (pavedDistance(x,z)<7 || (Math.abs(x-360)<13 && Math.abs(z+174)<40)) continue;
    if (edge<88 || edge>EXTENT-1 || trailDistance(x,z)<5.8 || forest.bankDistance(x,z)<6.4) continue;
    if (edge<96 && (Math.hypot(x-endRound.x,z-endRound.z)<10 || isInExcludedArea(x,z,2))) continue;
    if (SIGNS.some(([sx,sz])=>Math.abs(x-sx)<4 && Math.abs(z-sz)<5)) continue;
    const grove=Math.sin(x*.076+Math.sin(z*.047)*2)+Math.cos(z*.081+x*.032);
    const rim=smoothstep(WORLD_SIZE/2-32,WORLD_SIZE/2,edge);
    if ((Math.abs(x)<17 && z< -320 && z> -373) || fieldReserve(x,z) || villageWeight(x,z)>.93 || lakeDistance(x,z)<4) continue;
    const woods=deepWoods(x,z);
    if (random() > .14+.66*smoothstep(-.36,1.65,grove)+rim*.8+woods*.87) continue;
    const scale=.98+random()*1.18+rim*.42+woods*1.42;
    const y=forest.heightAt(x,z)-.065*scale;
    const color=woods>.5 ? (random()<.5 ? 0x144531 : 0x19372e) : greens[Math.floor(random()*greens.length)];
    entries.push({x,z,y,scale,color,yaw:random()*Math.PI*2,variant:random()<.5?0:1});
    forest.shadeTree(x,z,2*scale);
    registerStaticPedestal(x,z,.28*scale+.08,'grove');
  }

  // Frame the clock court and landing without blocking their approach roads.
  for (const [x,z,scale] of [
    [-66,363,1.67],[-54,365,1.93],[-57,372,2.35],[-80,339,1.32],
    [-40,340,1.58],[-91,360,1.37],[-28,362,1.46],
    [-12,-341,1.73],[14,-342,1.47],[-19,-344,2.14],[22,-341,1.95]
  ]) {
    if (trailDistance(x,z)<4 || lakeDistance(x,z)<2) continue;
    entries.push({x,z,y:forest.heightAt(x,z)-.065*scale,scale,color:greens[2],yaw:x*.63,variant:x&1});
    forest.shadeTree(x,z,2*scale);
    registerStaticPedestal(x,z,.28*scale+.08,'grove');
  }
  // 只保留地形范围内的边界林，作为地形顶点色 AO 的静态遮挡源；远景林不投到地表。
  horizonForestEntries = entries
    .filter((entry) => Math.abs(entry.x) <= 90 && Math.abs(entry.z) <= 90)
    .map((entry) => ({ x: entry.x, z: entry.z, scale: entry.scale }));
  if (buildOrchardHorizon(scene, entries, forest)) return;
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
  const GRID = Math.sqrt(posArray.count);
  const occluders = [...(riverWater?.bankOccluders ?? [])];
  occluders.push(...woodlandShade);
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
      map: getContactShadowTexture(), color: 0, fog: false, transparent: true, opacity, depthWrite: false,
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
export function makeStaticContactShadow(x, z, radius, opacity = 0.3, groundY = null) {
  if (!staticShadowPool) {
    const CAP = 256;
    staticShadowPool = {
      mesh: new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({
          map: getContactShadowTexture(), color: 0, fog: false, transparent: true, opacity: 0.3,
          depthWrite: false, polygonOffset: true,
          polygonOffsetFactor: -2, polygonOffsetUnits: -2
        }),
        CAP
      ),
      dummy: new THREE.Object3D(), color: new THREE.Color(), count: 0, cap: CAP,
      planeNormal: new THREE.Vector3(0, 0, 1), slope: new THREE.Vector3()
    };
    // Black RGB cannot tint the ground. Use instanceColor for opacity instead.
    staticShadowPool.mesh.material.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>', 'diffuseColor.a *= vColor.r;'
      );
    };
    staticShadowPool.mesh.renderOrder = 6;
    staticShadowPool.mesh.frustumCulled = false;
    scene.add(staticShadowPool.mesh);
  }
  const p = staticShadowPool;
  if (p.count >= p.cap) return null;
  p.dummy.position.set(x, (groundY ?? 0) + 0.02, z);
  // Trees and rocks sit on the local tangent plane. Building pads stay level.
  if (groundY != null && groundHeight && Math.max(Math.abs(x), Math.abs(z)) <= GROUND_SIZE / 2) {
    groundHeight(x, z, p.slope);
    p.dummy.quaternion.setFromUnitVectors(p.planeNormal, p.slope);
  } else {
    p.dummy.rotation.set(-Math.PI / 2, 0, 0);
  }
  p.dummy.scale.set(radius * 2, radius * 2, 1);
  p.dummy.updateMatrix();
  p.mesh.setMatrixAt(p.count, p.dummy.matrix);
  // 实例颜色携带相对于基础透明度 0.3 的倍率。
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
      map: getCarContactTexture(), color: 0, transparent: true, opacity: 0.66,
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
        map: getWheelContactTexture(), color: 0, transparent: true, opacity: 0.5,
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

// Match the incoming direction and curvature, then ease both to zero at
// the straight trail. The factor (1-t)^3 fixes the last two derivatives.
function connectTrailBend(samples, start, spacing) {
  const [a, b, c] = samples.slice(start - 1, start + 2);
  const before = (b.x - a.x) / (b.z - a.z);
  const after = (c.x - b.x) / (c.z - b.z);
  const curvature = 2 * (after - before) / (c.z - a.z);
  const slope = before + .5 * curvature * (b.z - a.z);
  const length = TRAIL_START - b.z;
  const dx = b.x - endRound.x;
  const velocity = length * slope;
  const quadratic = 6 * dx + 3 * velocity + .5 * length * length * curvature;
  const bend = new THREE.Curve();
  bend.getPoint = (t, point = new THREE.Vector3()) => {
    const offset = dx + (3 * dx + velocity) * t + quadratic * t * t;
    return point.set(endRound.x + (1 - t) ** 3 * offset, 0, b.z + length * t);
  };
  const steps = Math.round(bend.getLength() / spacing);
  samples.splice(start, samples.length - start, ...bend.getSpacedPoints(steps));
  for (let i = 1; i <= 3; i++) samples.push(new THREE.Vector3(endRound.x, 0, TRAIL_START + i * 2.5 / 3));
}

function prepareRoadNetwork() {
  const a = TIMELINE_NODES[0];
  const b = TIMELINE_NODES[1];
  const c = TIMELINE_NODES[2];
  const startRound = { x: 0, z: 0 };

  // 为整幅路肩和停车框留出净空。最后一弯提前入弯，避免内侧横断面相交。
  const ctrl = [
    startRound,
    { x: 0, z: 7 },
    { x: 1.8, z: 16 },
    { x: a.roadX, z: 26 },
    { x: a.roadX - 0.4, z: 33 },
    { x: a.roadX - 2.1, z: a.roadZ },
    { x: -3, z: 42 },
    { x: -14, z: 44 },
    { x: -27, z: 44 },
    { x: -36, z: 47 },
    { x: b.roadX, z: b.roadZ - 1 },
    { x: -51, z: 60 },
    { x: -62, z: 64 },
    { x: -67.3, z: 69 },
    { x: c.roadX - 2.5, z: c.roadZ },
    { x: -71, z: 81 },
    endRound
  ].map((p) => new THREE.Vector3(p.x, 0, p.z));

  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'chordal');
  const samples = curve.getSpacedPoints(160);
  const spacing = curve.getLength() / (samples.length - 1);
  const bendStart = samples.findIndex(p => p.z >= c.roadZ - 10.5);
  connectTrailBend(samples, bendStart, spacing);
  // Keep the original distance reference for the existing lantern placements.
  roadCurve = curve;
  roadSamples.length = 0;
  for (const p of samples) roadSamples.push([p.x, p.z]);

  // 起跑区、停车入口和岔口均保留平段；缩短坡段时同步限制峰高，纵坡不超过 8%。
  const first = nearestPathIndex(samples, a.roadX, a.roadZ);
  const second = nearestPathIndex(samples, b.roadX, b.roadZ);
  const third = nearestPathIndex(samples, c.roadX, c.roadZ);
  const junctionIndex = nearestPathIndex(samples, -36, 47);
  const elevation = new Array(samples.length).fill(0);
  function rise(start, end, peak) {
    const span = end - start;
    const height = Math.min(peak, 0.08 * span * spacing / Math.PI);
    for (let i = start + 1; i < end; i++) {
      elevation[i] = height * Math.sin(Math.PI * (i - start) / span) ** 2;
    }
  }
  rise(9, first - 4, 0.68);
  rise(first + 3, junctionIndex - 10, 0.76);
  rise(second + 2, third - 6, 0.76);
  mainRoadPlan = {
    name: 'main-road', kind: 'main',
    halfWidth: MAIN_ROAD_HALF_WIDTH, shoulder: MAIN_ROAD_SHOULDER,
    verge: 0.75 + MAIN_ROAD_MARGIN - MAIN_ROAD_SHOULDER, blend: 6,
    junctionIndex,
    samples: samples.map((p, i) => ({
      x: p.x, z: p.z, y: elevation[i],
      halfWidth: MAIN_ROAD_HALF_WIDTH - .68 * smoothstep(c.roadZ, TRAIL_START, p.z),
      shoulder: MAIN_ROAD_SHOULDER, kind: 'main'
    }))
  };

  // 支路从外侧路肩起步，先沿法线离开主路，再向山脚车库转弯。
  const { sample: junction, nx, nz } = markingFrame(mainRoadPlan.samples, junctionIndex);
  const alongNormal = d => ({ x: junction.x + nx * d, z: junction.z + nz * d });
  const gCtrl = [
    alongNormal(MAIN_ROAD_HALF_WIDTH + MAIN_ROAD_SHOULDER),
    alongNormal(10),
    { x: -52, z: 34 },
    { x: -63, z: 33 },
    { x: -71, z: 28 },
    { x: RESERVED_GARAGE.x, z: RESERVED_GARAGE.z }
  ].map((p) => new THREE.Vector3(p.x, 0, p.z));
  const gCurve = new THREE.CatmullRomCurve3(gCtrl, false, 'chordal');
  gravelRoadCurve = gCurve;
  const gPoints = gCurve.getSpacedPoints(80);
  gravelRoadSamples.length = 0;
  for (const p of gPoints) gravelRoadSamples.push([p.x, p.z]);
  const gElevation = gPoints.map((p, i) => {
    const u = smoothstep(5, gPoints.length - 12, i);
    return junction.y + (RESERVED_GARAGE.y - junction.y) * u + 0.52 * Math.sin(Math.PI * u) ** 2;
  });
  gravelRoadPlan = {
    name: 'gravel-road', kind: 'gravel',
    halfWidth: GRAVEL_ROAD_HALF_WIDTH, shoulder: GRAVEL_ROAD_SHOULDER, verge: 0.65, blend: 4.8,
    samples: gPoints.map((p, i) => {
      // 路口外弯张开，路面判定和植被净空也要跟着加宽。
      const flare = 1 - smoothstep(0, JUNCTION_ROWS, i);
      return {
        x: p.x, z: p.z, y: gElevation[i], kind: 'gravel',
        halfWidth: GRAVEL_ROAD_HALF_WIDTH + 0.55 * flare,
        shoulder: GRAVEL_ROAD_SHOULDER + 0.60 * flare
      };
    })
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

  // Continue the water and bed past the driving limit.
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
      const bend = bendSign * (5.2*t*t + 13*Math.sin(t*9)*smoothstep(.08,.6,t));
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
    { ...endRound, radius: 8.0, y: 0, blend: 4.0 },
    { x: GARAGE_X, z: GARAGE_Z, halfW: 9.0, halfD: 8.2, y: 0, blend: 3.5 },
    { x: 18, z: -8, halfW: 16.0, halfD: 5.0, y: 0, blend: 3.0 },
    { x: RESERVED_GARAGE.x, z: RESERVED_GARAGE.z, radius: 5.8, y: RESERVED_GARAGE.y, blend: 3.5 },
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

// Used only by the offline map painter in tools/atlas.html.
export function atlasPlan() {
  prepareRoadNetwork();
  prepareRiver();
  return { main: mainRoadPlan.samples, gravel: gravelRoadPlan.samples, river: riverPlan.visualSamples };
}

// Keep the Blender bake and the live terrain on the same metre grid and route.
export function roadModelInput() {
  prepareRoadNetwork();
  prepareRiver();
  prepareTerrainField();
  const size = GROUND_SIZE;
  const heights = [];
  for (let z = -size / 2; z <= size / 2; z++) {
    for (let x = -size / 2; x <= size / 2; x++) heights.push(terrainField.heightAt(x, z));
  }
  return {
    main: mainRoadPlan, gravel: gravelRoadPlan, startRow: START_ROW,
    joinRow: START_JOIN_ROW, trailStart: TRAIL_START, size, heights
  };
}

// 单条道路的横断面：路肩/路缘/车辙/路拱，每列的 y 偏移和顶点色随列写入。
function mainRoadSections(sample, index) {
  const mouth = 1 - smoothstep(3, 5, Math.abs(index - mainRoadPlan.junctionIndex));
  const lip = [0.035, 0.04, 0.044];
  return [
    { k: 'shoulder', off: -1, y: -0.027, color: lip },
    { k: 'bevel', off: -1, y: -0.010, color: lip },
    { k: 'edge', off: -1, y: 0.000, color: [0.048, 0.054, 0.061] },
    { k: 'lane', off: -0.45, y: 0.014, color: [0.083, 0.094, 0.105] },
    { k: 'lane', off: 0, y: 0.026, color: [0.067, 0.076, 0.087] },
    { k: 'lane', off: 0.45, y: 0.014, color: [0.083, 0.094, 0.105] },
    { k: 'edge', off: 1, y: 0.000, color: [0.048, 0.054, 0.061] },
    { k: 'bevel', off: 1, y: -0.010, color: lip },
    { k: 'shoulder', off: 1, y: -0.027 + mouth * 0.016, color: lip }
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
  const join = options.join;
  const first = options.startPad ? START_JOIN_ROW : 0;
  const entrance = [];
  for (let i = first; i < rows; i++) {
    const { sample, nx, nz } = markingFrame(samples, i);
    const core = sample.halfWidth;
    const shoulder = sample.shoulder;
    // 主路末段压低路拱，贴合乡间路面的高度。
    const padDistance = rows - 1 - i;
    const ramp = join ? smoothstep(5, 9, padDistance) : 1 - smoothstep(TRAIL_START - 1.5, TRAIL_START + 2.5, sample.z);
    for (let c = 0; c < columns; c++) {
      const section = sections[i].sections[c];
      const rough = Math.sin(i * 1.71 + c * 3.17);
      let lateral = section.off * core;
      if (section.k === 'shoulder') lateral += section.off * shoulder;
      if (section.k === 'bevel') lateral += section.off * shoulder * 0.58;
      let x = sample.x + nx * lateral, z = sample.z + nz * lateral;
      let y = sample.y + 0.014 + (0.041 + section.y) * ramp;
      if (join && i < JUNCTION_ROWS) {
        // 支路首排与主路外缘逐顶点共边，向前 8 排逐渐收回常规路宽和车辙。
        if (i === 0) {
          const p = join[c];
          entrance.push({ x: p.x - x, y: p.y - y, z: p.z - z });
        }
        const k = 1 - smoothstep(0, JUNCTION_ROWS, i);
        x += entrance[c].x * k;
        y += entrance[c].y * k;
        z += entrance[c].z * k;
      }
      positions.push(x, y, z);
      const shade = 0.96 + 0.04 * Math.sin(i * 0.36 + lateral * 0.39);
      const grainShade = 1 + rough * 0.5 * grain;
      colors.push(section.color[0] * shade * grainShade, section.color[1] * shade * grainShade, section.color[2] * shade * grainShade);
    }
  }
  for (let i = 0; i < rows - first - 1; i++) {
    for (let c = 0; c < columns - 1; c++) {
      const a = i * columns + c;
      const b = a + 1;
      const d = a + columns;
      const e = d + 1;
      indices.push(a, b, d, b, e, d);
    }
  }
  if (options.startPad) appendStartPad({ positions, colors, indices }, options.startPad);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.userData.columns = columns;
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
    const p = corners.map(([frame, offset]) => {
      const lateral = offset + Math.sign(lateralCenter) * (frame.sample.halfWidth - samples[i0].halfWidth);
      return [
        frame.sample.x + frame.nx * lateral,
        frame.sample.y + 0.055 + Math.max(0, markingCrown(lateral, frame.sample.halfWidth)) + 0.009,
        frame.sample.z + frame.nz * lateral
      ];
    });
    // 非索引四边形：每个标线面独立，贴合每段路拱与纵坡且不产生跨面拉伸色。
    positions.push(...p[0], ...p[1], ...p[2], ...p[1], ...p[3], ...p[2]);
    for (let k = 0; k < 6; k++) colors.push(color.r, color.g, color.b);
  }
}

function buildMainRoadMarkings(samples, positions) {
  if (!samples || samples.length < 20) return null;
  const colors = [];
  const edgeColor = new THREE.Color(0xe7e1d3);
  const centerColor = new THREE.Color(0xe9d5a0);
  const start = START_JOIN_ROW;
  const end = samples.findIndex(p => p.z >= TRAIL_START - 1.75) - 1;
  // 起点白线已经沿实际路肩生成，继续向前铺设主路标线。
  for (let i = 0; i < positions.length; i += 3) colors.push(edgeColor.r, edgeColor.g, edgeColor.b);
  // 路缘/边线：两侧连续实线，内缩 0.22m，宽 0.12m。
  for (const side of [-1, 1]) {
    const lateral = side * (samples[start].halfWidth - EDGE_LINE.inset);
    if (side > 0) {
      const junction = mainRoadPlan.junctionIndex;
      appendMarkingStrip(positions, colors, samples, start, junction - 4, lateral, EDGE_LINE.width, edgeColor);
      appendMarkingStrip(positions, colors, samples, junction + 4, end, lateral, EDGE_LINE.width, edgeColor);
    } else {
      appendMarkingStrip(positions, colors, samples, start, end, lateral, EDGE_LINE.width, edgeColor);
    }
  }
  // 短虚线让低视角下也能看出弯道的走向。
  for (let dashStart = START_ROW + 4; dashStart < end; dashStart += 5) {
    const dashEnd = Math.min(dashStart + 2, end);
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
    const index = 8 + Math.floor(rng() * (samples.length - 17));
    const { sample, nx, nz } = markingFrame(samples, index);
    const lateral = (rng() * 2 - 1) * (sample.halfWidth - 0.1);
    const along = rng() - 0.5;
    const x = sample.x + nx * lateral + nz * along;
    const z = sample.z + nz * lateral - nx * along;
    dummy.position.set(x, getTerrainHeightAt(x, z) + 0.006, z);
    dummy.rotation.set(rng() * 0.8, rng() * Math.PI * 2, rng() * 0.8);
    const scale = 0.45 + rng();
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

function addRoadPad(x, z, radius, material, name, y = PAD_HEIGHT) {
  const geometry = new THREE.CircleGeometry(radius, 64).rotateX(-Math.PI / 2).translate(x, y, z);
  const disc = new THREE.Mesh(geometry, material);
  disc.receiveShadow = true;
  disc.renderOrder = 2;
  disc.name = name;
  scene.add(disc);
  return disc;
}

function buildFallbackRoad(startRound) {
  const mainMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 0.97, metalness: 0.02
  });
  const gravelMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, vertexColors: true, roughness: 1.0, metalness: 0
  });
  const startPad = {
    center: startRound, exit: markingFrame(mainRoadPlan.samples, START_JOIN_ROW),
    radius: ROUNDABOUT_RADIUS - 0.42, height: PAD_HEIGHT,
    edgeLine: EDGE_LINE, crown: markingCrown, lines: []
  };
  const main = buildRoadRibbon(mainRoadPlan.samples, mainRoadSections, mainMat, 'MainRoad_Ribbon', { grain: 0.07, startPad });
  const columns = main.userData.columns;
  const join = gravelRoadSections().map((_, i, row) => {
    const edge = mainRoadPlan.junctionIndex - START_JOIN_ROW + (row.length - 1) / 2 - i;
    return new THREE.Vector3().fromBufferAttribute(main.geometry.attributes.position, (edge + 1) * columns - 1);
  });
  const gravel = buildRoadRibbon(gravelRoadPlan.samples, gravelRoadSections, gravelMat, 'GravelRoad_Ribbon', { grain: 0.28, join });
  buildMainRoadMarkings(mainRoadPlan.samples, startPad.lines);

  const garagePad = new THREE.MeshStandardMaterial({ color: 0x816b4d, roughness: 1.0, metalness: 0 });
  return [
    main, gravel,
    addRoadPad(RESERVED_GARAGE.x, RESERVED_GARAGE.z, 5.0, garagePad, 'ReservedGaragePad', RESERVED_GARAGE.y + 0.027)
  ];
}

export function buildTimelineRoad(model, registerStaticBox) {
  if (!mainRoadPlan || !gravelRoadPlan) return null;
  const { x, z } = mainRoadPlan.samples[0];
  const startRound = { x, z };
  const baked = mountRoadModel(scene, model, mainRoadPlan, gravelRoadPlan, registerStaticBox);
  const surfaces = baked || buildFallbackRoad(startRound);
  // The terrain and both edges of the ribbon share the same gravel texture coordinates.
  const exit = `vec2(${endRound.x.toFixed(3)},${TRAIL_START.toFixed(3)})`;
  terrainMesh.material.defines.TRAIL_EXIT = exit;
  for (const mesh of surfaces) {
    if (mesh.name.startsWith('MainRoad_')) mesh.material.defines.TRAIL_EXIT = exit;
  }
  drivingHeight = drivingSurfaceSampler(groundHeight, surfaces.map(mesh => mesh.geometry));
  buildGravelPebbles(gravelRoadPlan.samples);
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

function buildRiver(renderer) {
  if (!riverPlan) return null;
  const samples = riverPlan.visualSamples;
  const meshSamples = riverPlan.visualSamples;
  const widthDivisions = 4;
  const rowSpacing = riverPlan.visualRowSpacing || 1.79;
  const positions = [], uvs = [], indices = [];
  const colCount = widthDivisions + 1;
  meshSamples.forEach((sample, row) => {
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
    for (let c = 0; c <= widthDivisions; c++) {
      const lateral = (c / widthDivisions * 2 - 1) * width;
      positions.push(sample.x + nx * lateral, RIVER_SPEC.waterY, sample.z + nz * lateral);
      // 米制河道坐标，让碎波沿弯道移动，避免世界坐标投影横切河岸。
      uvs.push(row * rowSpacing, lateral);
      if (row && c) {
        const a = (row - 1) * colCount + c - 1;
        const d = a + colCount;
        indices.push(a, a + 1, d, a + 1, d + 1, d);
      }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(positions.length), 3).setUsage(THREE.DynamicDrawUsage));
  geo.computeVertexNormals();
  const waterMat = new THREE.MeshStandardMaterial({
    vertexColors: true, transparent: true, opacity: 0.82,
    side: THREE.DoubleSide, depthWrite: false
  });
  paintRiver(stylizeMaterial(waterMat), forest.heightAt, GROUND_SIZE + 2 * RIVER_VISUAL_EXTENSION, meshSamples, RIVER_VISUAL_HALF_WIDTH);
  const water = new THREE.Mesh(geo, waterMat);
  water.name = 'River_LowPoly';
  water.renderOrder = 3;
  geo.computeBoundingSphere();
  geo.boundingSphere.radius += RIVER_WAVE.a1 + RIVER_WAVE.a2 + RIVER_WAVE.a3;
  scene.add(water);
  riverWater = {
    mesh: water,
    geometry: geo,
    positionAttr: geo.attributes.position,
    colorAttr: geo.attributes.color,
    rowCount: meshSamples.length,
    colCount,
    riverLength: riverPlan.visualLength,
    rowSpacing: riverPlan.visualRowSpacing
  };
  riverWater.updateBank = buildRiverbank(scene, forest.heightAt, WORLD_SIZE, riverWater, seededRandom(0xbad5eed));
  updateRiverWater(getWindTime());

  // Wheels sample the surface directly. Only physical posts and rails are solid.
  markCrossings(scene,forest,samples,registerStaticPedestal);
  return water;
}

// 索引网格上的相邻面共享波形和色调，每个交点每帧只计算一次。
function updateRiverWater(time = 0) {
  if (!riverWater) return;
  const { positionAttr, colorAttr, colCount, riverLength, rowSpacing } = riverWater;
  const posArray = positionAttr.array;
  const colArray = colorAttr.array;
  const cols = Math.max(1, colCount - 1);
  const length = Math.max(1, riverLength);
  const k1 = Math.PI * 2 * RIVER_WAVE.cycles1 / length;
  const k2 = Math.PI * 2 * RIVER_WAVE.cycles2 / length;
  const omega1 = k1 * RIVER_WAVE.speed1;
  const omega2 = k2 * RIVER_WAVE.speed2;
  const amplitudeSum = RIVER_WAVE.a1 + RIVER_WAVE.a2 + RIVER_WAVE.a3;
  for (let v = 0; v < positionAttr.count; v++) {
    const row = Math.floor(v / colCount);
    const col = v % colCount;
    const along = row * rowSpacing;
    const lateral = col / cols * 2 - 1;
    // 中央波幅按满幅传播，两岸按 bankEdgeFactor=0.55 衰减，避免波峰漫过岸顶。
    const bankTaper = 1 - (1 - RIVER_WAVE.bankEdgeFactor) * lateral * lateral;
    posArray[v * 3 + 1] = RIVER_SPEC.waterY + bankTaper * (
      RIVER_WAVE.a1 * Math.sin(k1 * along - omega1 * time + lateral * 1.05) +
      RIVER_WAVE.a2 * Math.sin(k2 * along - omega2 * time + lateral * 2.7) +
      RIVER_WAVE.a3 * Math.cos(lateral * 4.2 - time * RIVER_WAVE.crossSpeed)
    );
    const heightNorm = (posArray[v * 3 + 1] - RIVER_SPEC.waterY) / amplitudeSum;
    const crest = smoothstep(0.12, 0.72, heightNorm);
    const trough = 1 - smoothstep(-0.68, -0.12, heightNorm);
    colArray[v * 3] = .012 + .028 * crest;
    colArray[v * 3 + 1] = .29 + .12 * crest - .08 * trough;
    colArray[v * 3 + 2] = .45 + .11 * crest - .06 * trough;
  }
  positionAttr.needsUpdate = true;
  colorAttr.needsUpdate = true;
  riverWater.geometry.computeVertexNormals();
  riverWater.updateBank();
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
    faces: riverWater.geometry.index.count / 3,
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

// 字样和两排方格合成一张贴花，避开开场车顶，沿路拱贴地。
function buildStartMarking(renderer) {
  const cv = document.createElement('canvas');
  cv.width = 560;
  cv.height = 300;
  const ctx = cv.getContext('2d');
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 14; col++) {
      ctx.fillStyle = (row + col) % 2 ? '#fffcf0' : '#293335';
      ctx.fillRect(col * 40, row * 40, 40, 40);
    }
  }
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = 'bold 116px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('START', 280, 181);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (renderer && renderer.capabilities) tex.anisotropy = renderer.capabilities.getMaxAnisotropy();

  const geometry = new THREE.PlaneGeometry(5.6, 3, 28, 15);
  const { sample, nx, nz } = markingFrame(mainRoadPlan.samples, START_ROW);
  const pos = geometry.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = sample.x + nx * pos.getX(i) + nz * pos.getY(i);
    const z = sample.z + nz * pos.getX(i) - nx * pos.getY(i);
    pos.setZ(i, getTerrainHeightAt(x, z) + 0.009);
  }
  const mark = new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4
    })
  );
  mark.rotation.order = 'YXZ';
  mark.rotation.y = Math.atan2(nz, -nx);
  mark.rotation.x = -Math.PI / 2;
  // 开局相机在 -Z 朝 +Z 看：地面平面仅绕 X 翻转会让丝印上下倒置且左右镜像，
  // 再在平面内转 180°，玩家正对起点时看到正立的 START。
  mark.rotation.z = Math.PI;
  mark.name = 'MainRoad_StartMarking';
  mark.position.set(sample.x, 0, sample.z);
  mark.renderOrder = 20;
  scene.add(mark);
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

// P2-1 修复：车库整块水泥平台（不是只看停车判定框）一律清空。
export function isInGaragePad(x, z, margin = 0) {
  return Math.abs(x - GARAGE_X) < GARAGE_PAD_HALF_W + GARAGE_CLEAR_MARGIN + margin &&
    Math.abs(z - GARAGE_Z) < GARAGE_PAD_HALF_D + GARAGE_CLEAR_MARGIN + margin;
}

// 保留起点圆盘及乡间路口的布景净空。
export function isInStartRoundabout(x, z, margin = 0) {
  return Math.hypot(x, z) < ROUNDABOUT_RADIUS + 1 + margin;
}

export function isInTrailEntrance(x, z, margin = 0) {
  return Math.abs(x - endRound.x) < 3.1 + margin &&
    z >= endRound.z - margin && z <= GROUND_SIZE / 2 + margin;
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

// 山脚车库预留地。
export function isInReservedGaragePad(x, z, margin = 0) {
  return Math.hypot(x - RESERVED_GARAGE.x, z - RESERVED_GARAGE.z) < RESERVED_GARAGE.radius + margin;
}

// 草海 / 岩石 / 积木 / 碎石共用的净空总闸：公路 + 起点圆盘 + 展板 + 停车区 + 车库平台 + 水岸 + 河道 + 预留地。
export function isInExcludedArea(x, z, margin = 0) {
  if (typeof decorKit !== 'undefined' && decorKit && inClearing(x, z, margin)) return true;
  return isInStartRoundabout(x, z, margin) ||
    isInTrailEntrance(x, z, margin) ||
    isInParkingZone(x, z, margin) ||
    isInShowcaseBoard(x, z, margin) ||
    isInGaragePad(x, z, margin) ||
    (typeof isInRiverReserve === 'function' && isInRiverReserve(x, z, margin)) ||
    (typeof isInReservedGaragePad === 'function' && isInReservedGaragePad(x, z, margin));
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
      if (Math.abs(nx) > GROUND_SIZE/2 - 5.5 || Math.abs(nz) > GROUND_SIZE/2 - 5.5) continue;
      if (canPlaceProp(nx, nz, radius, clearance)) return { x: nx, z: nz };
    }
  }
  return null;
}

// ------------------------------------------------------------
// 沿路共用 Blender 乡间提灯，模型缺失时回退到程序化灯箱。
// 柱脚注册到独立 lampPosts 静态圆碰撞，绝不污染 trees[] 的既有长度与测试。
// 不再生成任何贴地光斑：夜晚照明由 stylize.js 按灯头世界坐标在片元里实时计算。
// ------------------------------------------------------------
function buildStreetlights(lantern) {
  lampGlow = null;
  if (!roadCurve) return;
  const spots = [];
  const candidates = 18;
  const lateral = MAIN_ROAD_HALF_WIDTH + MAIN_ROAD_MARGIN + 1.15;
  const entrance = gravelRoadPlan.samples[0];
  const [eyeX, , eyeZ] = CAMERA_PRESETS.driving.offset;
  // 保留开场相机到各展板的视线，灯臂也要留出余量。
  const blocksView = (x, z) => TIMELINE_NODES.some(node => {
    const t = (z - eyeZ) / (node.z + BOARD_BACK - eyeZ);
    return t > 0 && t < 1 && Math.abs(x - (eyeX + t * (node.x - eyeX))) < BOARD_HALF_W * t + 1.45;
  });
  // Larger stops can block the preferred side. Try the opposite shoulder for any missing lights.
  for (let attempt = 0; attempt < candidates * 2 && spots.length < 10; attempt++) {
    const i = attempt % candidates;
    const t = 0.10 + (i / (candidates - 1)) * 0.80;
    const p = roadCurve.getPointAt(t);
    const tan = roadCurve.getTangentAt(t);
    const side = (i % 2 === 0 ? 1 : -1) * (attempt < candidates ? 1 : -1);
    const nx = -tan.z;
    const nz = tan.x;
    const x = p.x + nx * lateral * side;
    const z = p.z + nz * lateral * side;
    // 避开车道、停车区、车库、展板、起点圆盘、乡间路口与起点石雕
    if (onRoadSurface(x, z, 0.45)) continue;
    if (Math.hypot(x - entrance.x, z - entrance.z) < 5.5) continue;
    if (blocksView(x, z)) continue;
    if (isInExcludedArea(x, z, 1.4)) continue;
    if (Math.hypot(x - 18, z + 8) < 8) continue;
    if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 9)) continue;
    spots.push({ x, z, nx, nz, side, y: getTerrainHeightAt(x, z) });
    lampPosts.push({ x, z, radius: 0.24, kind: 'streetlight' });
  }
  if (!spots.length) return;
  lampGlow = mountLanterns(scene, lantern, spots, streetlightHeads);
  if (lampGlow) return;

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
    // 整条柏油路、起点圆盘、乡间路口、展板、停车区、车库平台一律不长草。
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
  const road = scene.getObjectByName('CodePark_Road');
  const roadDistance = road && roadEdgeDistance(road);
  const verge = road && {
    distance(x, z) {
      const d = roadDistance(x, z);
      return z < TRAIL_START ? d : Math.min(d, Math.abs(x - endRound.x) - 2.6);
    },
    // The mesh outline already includes the start pad. Keep all other reserves.
    allowed: (x, z) => !isInGaragePad(x,z) && !isInParkingZone(x,z) && !isInShowcaseBoard(x,z) &&
      !isInRiverReserve(x,z) && !isInReservedGaragePad(x,z) && !(decorKit && inClearing(x,z,.6))
  };
  if (!buildMeadow(scene, terrainMesh.geometry, GROUND_SIZE, allowed, verge, forest)) {
    buildFallbackGrass();
  } else if (road) {
    road.getObjectByName('Road_Wildflowers').removeFromParent();
  }

  const dummy = new THREE.Object3D();
  const fieldCount = 280, clusters = 18, chipsPerCluster = 5;
  const pebbles = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.09, 0),
    new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }),
    fieldCount + clusters * chipsPerCluster
  );
  const fieldStone = new THREE.Color(0xa8aea5);
  let placed = 0;
  while (placed < fieldCount) {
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
    pebbles.setColorAt(placed, fieldStone);
    placed++;
  }
  // Loose chips gather in pockets between and outside the two wheel paths.
  // Reuse the field batch and keep every stone inside the lane.
  const random = seededRandom(0x7a11);
  const tones = [0x756459, 0x94806b, 0xc2a98c, 0x8c7763, 0xb39578].map(c => new THREE.Color(c));
  for (let i = 0; i < clusters; i++) {
    const middle = i % 4 === 0;
    const dx = middle ? random() - .5 : (random() < .5 ? -1 : 1) * (1.48 + .72 * random());
    const dz = -.91 + 5.6 * random() ** 1.65 + .35 * dx;
    const size = (middle ? .48 : .85) * (.69 + random() * .66);
    for (let k = 0; k < chipsPerCluster; k++) {
      const x = endRound.x + dx + (random() - .5) * .55;
      const z = TRAIL_START + dz + (random() - .5) * .74;
      const s = size * (k ? .24 + random() * .47 : 1);
      dummy.position.set(x, getTerrainHeightAt(x, z) + .002, z);
      dummy.rotation.set(.15 * random(), random() * Math.PI, .1);
      dummy.scale.set(s * 1.31, s * .31, s * .76);
      dummy.updateMatrix();
      pebbles.setMatrixAt(placed, dummy.matrix);
      pebbles.setColorAt(placed++, tones[Math.floor(random() * tones.length)]);
    }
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
  for (const t of typeof animatedTrees === 'undefined' ? trees : animatedTrees) {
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
  animatedTrees = realTrees;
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
  // One height mask per source shape, independent of GLB aspect ratio and yaw.
  for (const {geometry, material} of meshes) {
    material.defines.MOSS_ROCK = 1;
    geometry.computeBoundingBox();
    const {min, max} = geometry.boundingBox;
    const p = geometry.attributes.position;
    const heights = Float32Array.from({length:p.count}, (_,i) =>
      (p.getY(i)-min.y)/Math.max(.001,max.y-min.y));
    geometry.setAttribute('stoneHeight', new THREE.BufferAttribute(heights,1));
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
    const groundY = forest.heightAt(x, z);
    if (pool.kitMode) {
      // Fit the main boulder to its existing collision circle. Sink the
      // contact edge slightly into the rendered mesh on sloped ground.
      const width = solid ? 1.56 : 1.16;
      pool.dummy.position.set(x, groundY - size*.072, z);
      pool.dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
      pool.dummy.scale.set(size * width, size * (solid ? 1.32 : .97), size * width);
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

// Unit-size Blender meshes share the original blocks' physical dimensions.
let decorKit;
const supplyPools = new Map();
function getSupplyPool(kind) {
  if (supplyPools.has(kind)) return supplyPools.get(kind);
  const source = decorKit?.[kind];
  const mesh = new THREE.InstancedMesh(
    source?.geometry ?? new THREE.BoxGeometry(),
    new THREE.MeshStandardMaterial({
      vertexColors: !!source, flatShading: true, roughness: .87,
      color: source ? 0xffffff : { Crate: 0xb67341, Bale: 0xe6ad42, Barrel: 0x854729 }[kind]
    }), 128
  );
  mesh.name = 'Supplies_' + kind;
  mesh.count = 0;
  mesh.castShadow = mesh.receiveShadow = true;
  // Movable items can be pushed outside the original group bounds.
  mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  scene.add(mesh);
  supplyPools.set(kind, mesh);
  return mesh;
}

function syncSupply(o) {
  const { mesh, pool } = o;
  if (o.lastX === o.x && o.lastZ === o.z && o.lastY === mesh.position.y &&
      Math.abs(o.lastTiltX - o.tiltX) + Math.abs(o.lastTiltZ - o.tiltZ) < .0001) return;
  o.lastX = o.x;
  o.lastZ = o.z;
  o.lastY = mesh.position.y;
  o.lastTiltX = o.tiltX;
  o.lastTiltZ = o.tiltZ;
  mesh.updateMatrix();
  pool.setMatrixAt(o._instSlot, mesh.matrix);
  pool.instanceMatrix.needsUpdate = true;
}

export function syncObstacleInstances(list) {
  for (const o of list) if (o.pool) syncSupply(o);
}

export function addObstacleBlock(cx, cz, dx, dz, w, h, d, kind, baseY = 0) {
  const bx = cx + dx;
  const bz = cz + dz;
  if (!canPlaceProp(bx, bz, Math.max(w, d) / 2)) return;
  const pool = getSupplyPool(kind);
  if (pool.count >= pool.instanceMatrix.count) return;
  const slot = pool.count++;
  const mesh = new THREE.Object3D();
  mesh.scale.set(w, h, d);
  const x = bx, z = bz;
  const groundOffset = baseY;
  baseY += getTerrainHeightAt(x, z);
  mesh.position.set(x, baseY + h / 2, z);
  const o = {
    mesh, w, h, d, x, z, homeX: x, homeZ: z, minY: baseY, maxY: baseY + h,
    vx: 0, vz: 0, mass: Math.max(1, w * h * d * 3),
    tiltX: 0, tiltZ: 0, tiltVelX: 0, tiltVelZ: 0, box: new THREE.Box3(),
    pool, _instSlot: slot, groundOffset
  };
  syncObstacleBox(o);
  syncSupply(o);
  obstacles.push(o);
}

function buildProps() {
  const treeSpots = [
    [-38, -36, 1.3, 0x5fae72], [-30, -42, 0.9, 0x74c47f], [-42, -20, 1.1, 0x4f9e68],
    [36, -38, 1.2, 0x68b878], [42, -26, 0.85, 0x7cc784], [38, 34, 1.25, 0x5aa86f],
    [-36, 37, 1.0, 0x6fbe7b], [-12, 31, 0.8, 0x82c98d],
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

  for (let row = 0; row < 2; row++) {
    const count = row === 0 ? 9 : 8;
    for (let i = 0; i < count; i++) {
      addObstacleBlock(-8 + i * 2 + (row ? 1 : 0), -30 + row * 1.05, 0, 0,
        1.7, 0.72, 0.82, 'Bale');
    }
  }
  for (let r = 0; r < 5; r++) {
    for (let i = 0; i <= r; i++) {
      addObstacleBlock(-26 + (i - r / 2) * 1.05, 14 - r * 1.05, 0, 0,
        0.82, 1.12, 0.82, i % 3 === 1 ? 'Crate' : 'Barrel');
    }
  }
  for (let ix = -1; ix <= 1; ix++) {
    for (let iz = -1; iz <= 1; iz++) {
      addObstacleBlock(27 + ix * 1.15, -14 + iz * 1.15, 0, 0,
        0.78, 1.35, 0.78, 'Barrel');
    }
  }
  [
    [-20, -18], [-17.6, -19.4], [-22.2, -20.6], [-18.9, -22.1],
    [-23.5, -16.8], [-15.8, -16.2], [-21.1, -23.4], [-16.4, -24.5],
    [18, 20], [21.3, 18.7], [17.4, 22.6], [22.7, 22.1],
    [16.1, 17.4], [24.1, 20.3], [18.8, 24.8], [20.5, 16.6]
  ].forEach(([x, z], i) => addObstacleBlock(x, z, 0, 0, 0.95, 0.88, 0.95, i % 4 === 3 ? 'Barrel' : 'Crate'));
  for (let i = 0; i < 7; i++) {
    addObstacleBlock(-6 + i * 2, 30, 0, 0, 1.55, 0.78, 0.8, 'Bale');
  }
  [[-8, 34], [8.5, 32], [50, 8], [-34, -8], [34, -8]].forEach(([x, z], i) => {
    addObstacleBlock(x, z, 0, 0, 0.85, 1.2, 0.85, 'Barrel');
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
  scene.add(mountainRange(skyWeights, skyClock, matchMedia('(pointer: coarse)').matches));
  prepareRoadNetwork();
  prepareRiver();
  prepareTerrainField();
  buildTerrain(ctx.renderer);
  buildTimelineRoad(ctx.roadModel, ctx.registerStaticBox);
  buildRiverBed();
  buildRiver(ctx.renderer);
  if (!scene.getObjectByName('MainRoad_StartMarking')) buildStartMarking(ctx.renderer);
  buildGroundDetails();
  buildWindLines();
  buildProps();
  buildDeadwood();
  woodlandShade = buildWoodland(scene, trees, horizonForestEntries, forest.heightAt,
    canPlaceProp, seededRandom(0xb10b5), matchMedia('(pointer: coarse)').matches);
  buildStreetlights(ctx.lantern);
  batchTreesForRender();
  bakeStaticVertexAO();
  const terrain = streamTerrain(scene, terrainMesh, forest);
  const districts = buildCountryside(ctx,forest.heightAt,seededRandom(3722),riverWater.fireflySites,matchMedia('(pointer: coarse)').matches);
  const landmarks = buildPass(ctx,forest.heightAt,terrainMesh.material);
  updateWorld = (p,vx,vz) => {
    landmarks(p);
    terrain(p,vx,vz);
    districts(p);
  };
  return buildWildlife(scene, {
    trees, edge: horizonForestEntries, shrubs: woodlandShade, bank: riverWater.fireflySites,
    ground: forest.heightAt, allowed: canPlaceProp, random: seededRandom(0xf10a7),
    coarse: matchMedia('(pointer: coarse)').matches, clock: skyClock, mood: skyWeights
  });
}
