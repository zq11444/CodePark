import * as THREE from 'three';
import { TIMELINE_NODES } from './projects.js';

/* ============================================================
 * env.js · 沙盘环境与统一公路
 * ------------------------------------------------------------
 * 天空渐变穹顶 / 雾 / 草坪 / 远山 / 低模草叶碎石 / 路沿 /
 * 一条连贯的深灰柏油公路（起点与终点圆形环岛收口）/ 松树 / 岩石 / 玩具积木
 * ============================================================ */

export const GROUND_SIZE = 180;
export const LIMIT = GROUND_SIZE / 2 - 2.5;
export const HORIZON = 0xf0a978; // 傍晚暖橙地平线，与天空穹顶地平线严格一致，无土黄色断层

// 由 main.js 注入的共享状态；函数签名保持简单，便于单元测试提取
let scene = null;
let trees = [];
let obstacles = [];
let registerStaticPedestal = () => {};
let syncObstacleBox = () => {};

export function setupEnvContext(ctx) {
  scene = ctx.scene;
  trees = ctx.trees;
  obstacles = ctx.obstacles;
  registerStaticPedestal = ctx.registerStaticPedestal;
  syncObstacleBox = ctx.syncObstacleBox;
}

// ------------------------------------------------------------
// 天空 / 雾 / 地面 / 远山
// ------------------------------------------------------------
export function makeSkyDome(targetScene, horizon = HORIZON) {
  const cv = document.createElement('canvas');
  cv.width = 64;          // 64 而非 16：竖向渐变更平滑，肉眼看不到色阶
  cv.height = 512;
  const ctx = cv.getContext('2d');
  const h = '#' + horizon.toString(16).padStart(6, '0');
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0.00, '#2c3a63');   // 天顶：深蓝紫
  g.addColorStop(0.34, '#4e5583');   // 上层：暮蓝
  g.addColorStop(0.46, '#8a7a9b');   // 中层：灰紫
  g.addColorStop(0.55, '#cf8f93');   // 近地平线：暖粉
  g.addColorStop(0.62, h);           // 地平线：暖橙
  g.addColorStop(1.00, h);           // 地平线以下（被地面遮住，保持同色）
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 512);

  // 夕阳余晖：地平线上方一小团暖色（半径必须小，否则整片天被漂白——实测踩过）
  const glow = ctx.createRadialGradient(32, 320, 10, 32, 320, 110);
  glow.addColorStop(0.0, 'rgba(255, 206, 150, 0.22)');
  glow.addColorStop(1.0, 'rgba(255, 206, 150, 0.00)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 512);
  ctx.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(480, 32, 16),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.BackSide, fog: false, depthWrite: false })
  );
  // 关键：天空是按 sRGB hex 手写的，不要再被 ACES 压一遍，否则整体发灰、和雾色断层
  dome.material.toneMapped = false;
  dome.renderOrder = -10;
  targetScene.add(dome);
  return dome;
}

// 纯哑光细颗粒草地：无正弦波/网格/方向性花纹，也不做 repeat 平铺，
// 一张纹理一次性铺满整片地面，杜绝横条纹与拼接缝；细节交给 3D 草丛与碎石。
export function makeGrassTexture(renderer) {
  const size = 1024;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#7b9459';
  ctx.fillRect(0, 0, size, size);
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  const ch = (v) => Math.min(255, Math.max(0, v));
  for (let i = 0; i < data.length; i += 4) {
    const n = (Math.random() - 0.5) * 9;
    data[i] = ch(data[i] + n * 0.65);
    data[i + 1] = ch(data[i] + n);
    data[i + 2] = ch(data[i + 2] + n * 0.55);
  }
  ctx.putImageData(img, 0, 0);
  // 稀疏无规律细色点，纯随机分布，不形成任何周期性纹理
  for (let i = 0; i < 2400; i++) {
    ctx.fillStyle = Math.random() > 0.5
      ? 'rgba(255,255,255,0.022)' : 'rgba(24,42,20,0.03)';
    ctx.fillRect(Math.random() * size, Math.random() * size, 1, 1);
  }
  const tex = new THREE.CanvasTexture(cv);
  // 不设置 repeat：wrap 保持默认 ClampToEdge，整张图 1:1 覆盖地面
  if (renderer && renderer.capabilities) tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildTerrain(renderer) {
  const grassTex = makeGrassTexture(renderer);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE),
    new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1, metalness: 0 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // 边界外延展地面：与场内完全相同的草绿，不再有突兀色带
  const backdrop = new THREE.Mesh(
    new THREE.PlaneGeometry(620, 620),
    new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1, metalness: 0 })
  );
  backdrop.rotation.x = -Math.PI / 2;
  backdrop.position.y = -0.03;
  scene.add(backdrop);

  // 远处 Low-Poly 山脊剪影，靠雾自然融进天际线
  const mountainMats = [0x6f8268, 0x7c8d76, 0x8f9d87, 0xa3ad99].map(
    (color) => new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true })
  );
  for (let ring = 0; ring < 2; ring++) {
    const count = ring === 0 ? 26 : 20;
    const radius = ring === 0 ? 155 : 205;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + ring * 0.31;
      const h = (ring === 0 ? 16 : 24) + Math.random() * (ring === 0 ? 14 : 22);
      const r = radius + (Math.random() - 0.5) * 26;
      const mountain = new THREE.Mesh(
        new THREE.ConeGeometry(9 + Math.random() * 11, h, 5),
        mountainMats[(i + ring) % mountainMats.length]
      );
      mountain.position.set(Math.cos(a) * r, h / 2 - 2, Math.sin(a) * r);
      mountain.rotation.y = Math.random() * Math.PI;
      mountain.scale.set(1, 1, 0.78 + Math.random() * 0.4);
      scene.add(mountain);
    }
  }

  // 低矮红白路沿，取代生硬围栏
  const white = new THREE.MeshStandardMaterial({ color: 0xfffaf2, roughness: 0.85 });
  const red = new THREE.MeshStandardMaterial({ color: 0xff6b6b, roughness: 0.85 });
  const geo = new THREE.BoxGeometry(1.5, 0.3, 0.42);
  const step = 3;
  for (let v = -LIMIT; v <= LIMIT; v += step) {
    const mat = Math.round((v + LIMIT) / step) % 2 === 0 ? white : red;
    for (const edge of [-1, 1]) {
      const a = new THREE.Mesh(geo, mat);
      a.position.set(v, 0.15, edge * LIMIT);
      a.castShadow = true;
      scene.add(a);
      const b = new THREE.Mesh(geo, mat);
      b.position.set(edge * LIMIT, 0.15, v);
      b.rotation.y = Math.PI / 2;
      b.castShadow = true;
      scene.add(b);
    }
  }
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
// 统一柏油公路：一条连贯 ribbon + 起点/终点圆形环岛，不存在旧米色土路或断头路
// ------------------------------------------------------------
export const roadSamples = [];
export let roadCurve = null;
const ROAD_HALF_WIDTH = 1.72;

function makeAsphaltTexture(renderer) {
  const size = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#3e444e';
  ctx.fillRect(0, 0, size, size);
  const img = ctx.getImageData(0, 0, size, size);
  const data = img.data;
  const ch = (v) => Math.min(255, Math.max(0, v));
  for (let i = 0; i < data.length; i += 4) {
    const n = (Math.random() - 0.5) * 26;
    data[i] = ch(data[i] + n);
    data[i + 1] = ch(data[i + 1] + n);
    data[i + 2] = ch(data[i + 2] + n);
  }
  ctx.putImageData(img, 0, 0);
  for (let i = 0; i < 2200; i++) {
    const a = Math.random() * 0.16;
    ctx.fillStyle = Math.random() > 0.5
      ? `rgba(220,225,230,${a.toFixed(3)})` : `rgba(18,22,28,${a.toFixed(3)})`;
    ctx.fillRect(Math.random() * size, Math.random() * size, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 28);
  if (renderer && renderer.capabilities) tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 基于 getSpacedPoints 的等弧长采样点构建 ribbon。
// 法线用前后相邻点的中心差分，避免 getTangent 在曲率突变处跳变造成三角褶皱。
function appendRoadRibbon(pos, uv, idx, samples, offset, halfWidth, y, i0, i1, step = 1) {
  const base = pos.length / 3;
  let n = 0;
  for (let i = i0; i <= i1; i += step) {
    const p = samples[i];
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(samples.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const nx = -tz;
    const nz = tx;
    pos.push(p.x + nx * (offset - halfWidth), y, p.z + nz * (offset - halfWidth));
    pos.push(p.x + nx * (offset + halfWidth), y, p.z + nz * (offset + halfWidth));
    uv.push(0, n / 6, 1, n / 6);
    if (i + step <= i1) {
      const a = base + n * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    n++;
  }
}

function makeRoadMesh(pos, uv, idx, mat, order) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = order;
  scene.add(mesh);
  return mesh;
}

function addRoundabout(x, z, asphaltMat, lineMat) {
  const disc = new THREE.Mesh(new THREE.CircleGeometry(6.2, 64), asphaltMat);
  disc.rotation.x = -Math.PI / 2;
  disc.position.set(x, 0.019, z);
  disc.receiveShadow = true;
  disc.renderOrder = 2;
  scene.add(disc);

  const rim = new THREE.Mesh(new THREE.RingGeometry(5.75, 5.92, 64), lineMat);
  rim.rotation.x = -Math.PI / 2;
  rim.position.set(x, 0.034, z);
  rim.renderOrder = 3;
  scene.add(rim);

  const inner = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.62, 48), lineMat);
  inner.rotation.x = -Math.PI / 2;
  inner.position.set(x, 0.034, z);
  inner.renderOrder = 3;
  scene.add(inner);
}

export function buildTimelineRoad(renderer) {
  const a = TIMELINE_NODES[0];
  const b = TIMELINE_NODES[1];
  const c = TIMELINE_NODES[2];
  const startRound = { x: 0, z: 0 };
  const endRound = { x: c.roadX - 7.5, z: c.roadZ + 8 };

  // 停车框外侧的公路中心线。右侧停车区之后改为拉宽的大弧线：
  // 控制点沿弧线均匀铺开，转角被分摊到多个采样点，内侧不再发尖。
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

  // chordal：弦长参数化，转角处切线过渡自然，不会出现 catmullrom 的尖角褶皱
  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'chordal');
  roadCurve = curve;
  // 等弧长均匀采样：转弯处内外边线不会因参数密度不均产生自交折角
  const samples = curve.getSpacedPoints(160);
  roadSamples.length = 0;
  for (const p of samples) roadSamples.push([p.x, p.z]);

  const asphaltMat = new THREE.MeshStandardMaterial({
    map: makeAsphaltTexture(renderer), color: 0xffffff, roughness: 0.96, metalness: 0,
    transparent: false, side: THREE.DoubleSide, depthWrite: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  });
  const lineMat = new THREE.MeshBasicMaterial({
    color: 0xf7f5ee, transparent: false, side: THREE.DoubleSide, depthWrite: true,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
  });

  const rp = [], ru = [], ri = [];
  appendRoadRibbon(rp, ru, ri, samples, 0, ROAD_HALF_WIDTH, 0.02, 0, 160);
  makeRoadMesh(rp, ru, ri, asphaltMat, 2);

  // 边线从环岛外侧开始/收尾，不在 START 广场里画硬邦邦的直线
  const ep = [], eu = [], ei = [];
  appendRoadRibbon(ep, eu, ei, samples, -ROAD_HALF_WIDTH + 0.12, 0.055, 0.034, 9, 151);
  appendRoadRibbon(ep, eu, ei, samples, ROAD_HALF_WIDTH - 0.12, 0.055, 0.034, 9, 151);
  makeRoadMesh(ep, eu, ei, lineMat, 3);

  // 中心虚线：等弧长分段，起点留出 START 环岛，终点留出掉头广场
  const dp = [], du = [], di = [];
  for (let i = 14; i < 150; i += 7) {
    appendRoadRibbon(dp, du, di, samples, 0, 0.05, 0.036, i, Math.min(i + 4, 150));
  }
  makeRoadMesh(dp, du, di, lineMat, 4);

  addRoundabout(startRound.x, startRound.z, asphaltMat, lineMat);
  addRoundabout(endRound.x, endRound.z, asphaltMat, lineMat);
  return { startRound, endRound };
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
  return false;
}

// ------------------------------------------------------------
// 道路净空：任何摆件（树 / 岩石 / 积木）都不得压在柏油路或停车框上。
// 从起点沿公路一路开到各展板必须全程畅通，障碍只出现在路旁草地。
// ------------------------------------------------------------
export const ROAD_CLEARANCE = 6.5;   // 到公路中心线的安全半径（路半宽 1.72 + 车身与余量）
const PARKING_HALF_X = 5.2;          // 停车框 x±3.6 + 展板与车身余量
const PARKING_HALF_Z = 4.6;

export function isInParkingZone(x, z, margin = 0) {
  for (const node of TIMELINE_NODES) {
    if (Math.abs(x - node.x) < PARKING_HALF_X + margin &&
        Math.abs(z - node.z) < PARKING_HALF_Z + margin) return true;
  }
  return false;
}

export function canPlaceProp(x, z, radius = 0, clearance = ROAD_CLEARANCE) {
  if (nearRoad(x, z, clearance + radius)) return false;
  if (isInParkingZone(x, z, radius)) return false;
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

function buildGroundDetails() {
  function tuftGeometry() {
    const pos = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.35;
      const bx = Math.cos(a) * 0.07;
      const bz = Math.sin(a) * 0.07;
      const tx = Math.cos(a + 0.55) * 0.17;
      const tz = Math.sin(a + 0.55) * 0.17;
      const h = 0.26 + i * 0.05;
      pos.push(bx - 0.045, 0, bz - 0.045, bx + 0.045, 0, bz + 0.045, tx, h, tz);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }
  const dummy = new THREE.Object3D();
  const tufts = new THREE.InstancedMesh(
    tuftGeometry(),
    new THREE.MeshStandardMaterial({ color: 0x6f8f4d, roughness: 1, side: THREE.DoubleSide, flatShading: true }),
    420
  );
  const tint = new THREE.Color();
  let placed = 0;
  while (placed < 420) {
    const x = (Math.random() - 0.5) * 172;
    const z = (Math.random() - 0.5) * 172;
    if (Math.hypot(x, z) < 8 || nearRoad(x, z, 2.8)) continue;
    dummy.position.set(x, 0, z);
    dummy.rotation.set(0, Math.random() * Math.PI * 2, 0);
    const s = 0.7 + Math.random() * 0.8;
    dummy.scale.set(s, s, s);
    dummy.updateMatrix();
    tufts.setMatrixAt(placed, dummy.matrix);
    tufts.setColorAt(placed, tint.setHSL(0.24 + Math.random() * 0.035, 0.3, 0.28 + Math.random() * 0.1));
    placed++;
  }
  tufts.instanceMatrix.needsUpdate = true;
  if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
  scene.add(tufts);

  const pebbles = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(0.09, 0),
    new THREE.MeshStandardMaterial({ color: 0xa8aea5, roughness: 1, flatShading: true }),
    280
  );
  placed = 0;
  while (placed < 280) {
    const x = (Math.random() - 0.5) * 172;
    const z = (Math.random() - 0.5) * 172;
    if (nearRoad(x, z, 2.4)) continue;
    dummy.position.set(x, 0.05, z);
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
// 松树：粗壮树干 + 三层错落圆锥树冠，树根绝对不动
// ------------------------------------------------------------
export function createTree(x, z, scale = 1, tint = 0x5fae72) {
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
    crown.position.y = y;
    crown.castShadow = true;
    crown.receiveShadow = true;
    crownPivot.add(crown);
  }
  g.add(trunk, crownPivot);
  g.position.set(x, 0, z);
  g.scale.setScalar(scale);
  scene.add(g);

  trees.push({
    x, z, radius: 0.28 * scale + 0.1, pivot: crownPivot,
    swayX: 0, swayZ: 0, swayVelX: 0, swayVelZ: 0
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
  }
}

// ------------------------------------------------------------
// 岩石堆 / 玩具积木
// ------------------------------------------------------------
export function addRockPile(cx, cz, pieces) {
  // 整组岩石必须远离柏油路和停车框，否则整堆跳过
  if (!canPlaceProp(cx, cz, 2.6)) return;
  const matA = new THREE.MeshStandardMaterial({ color: 0xb9bec0, roughness: 0.96, flatShading: true });
  const matB = new THREE.MeshStandardMaterial({ color: 0x9fa8ab, roughness: 0.98, flatShading: true });
  for (const [dx, dz, size, solid] of pieces) {
    const x = cx + dx;
    const z = cz + dz;
    const rock = new THREE.Mesh(
      new THREE.IcosahedronGeometry(size, 0), Math.random() > 0.5 ? matA : matB
    );
    rock.position.set(x, size * 0.52, z);
    rock.rotation.set(Math.random() * 0.5, Math.random() * Math.PI, Math.random() * 0.4);
    rock.scale.set(1.15, 0.82, 1.0);
    rock.castShadow = true;
    rock.receiveShadow = true;
    scene.add(rock);
    makeContactShadow(x, z, size * 1.25, 0.3);
    if (solid) registerStaticPedestal(x, z, size * 0.92, 'rock');
  }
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
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  scene.add(mesh);
  const o = {
    mesh, w, h, d, x, z, minY: baseY, maxY: baseY + h,
    vx: 0, vz: 0, mass: Math.max(1, w * h * d * 3),
    tiltX: 0, tiltZ: 0, tiltVelX: 0, tiltVelZ: 0, box: new THREE.Box3()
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
  for (const [x, z, s, c] of treeSpots) {
    if (!canPlaceProp(x, z, 1.2)) continue;   // 树干不得挡路或停车框
    createTree(x, z, s, c);
    makeContactShadow(x, z, 1.5 * s, 0.34);
  }

  for (const [x, z] of [
    [44, 44], [-44, -50], [52, -30], [-50, 62], [8, 58],
    [-70, -40], [58, 12], [-58, 8], [30, -58], [-20, -62]
  ]) {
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

export function buildEnvironment(ctx) {
  setupEnvContext(ctx);
  makeSkyDome(scene, HORIZON);
  buildTerrain(ctx.renderer);
  buildTimelineRoad(ctx.renderer);
  buildStartMarking(ctx.renderer);
  buildGroundDetails();
  buildProps();
}
