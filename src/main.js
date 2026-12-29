import { driveStep, wheelSupport, projectMotion } from './driving.js';
import { startFrameLoop } from './frame-loop.js';
import { loadWayfinder } from './wayfinder.js';
import { loadHamlet } from './countryside.js';
import { createAtlas } from './atlas.js';
import { createRiverDrive, waterDrag } from './river-drive.js';
import { obstacleIndex } from './world.js';
import { loadBlogSign } from './blog-sign.js';
import { loadLantern } from './lantern.js';
import { loadDecor, placeDecor } from './decor.js';
import { createBeamShadows } from './headlight-shadows.js';
import * as THREE from 'three';
import { TIMELINE_NODES } from './projects.js';
import {
  updateWorld, LIMIT, buildEnvironment, makeContactShadow, makeStaticContactShadow,
  makeCarContactShadow, makeWheelContactShadows, updateTrees, syncObstacleInstances,
  isInParkingZone, applySkyMood, streetlightLens, setStreetlightMood, getStreetlightHeads,
  getTerrainHeightAt, getGroundHeight, getRoadInfoAt, isOnTurnaround
} from './env.js';
import {
  buildSiteTitleSculpture, knockDownLetter, syncLetterCollision, updateFallenLetters, letterOBB,
  SCULPT_YAW
} from './statues.js';
import {
  buildShowcases, updateShowcases, findActiveShowcase, getShowcaseView,
  buildGarage, findActiveGarage, getGarageView, GARAGE_SPOT, GARAGE_X, GARAGE_Z,
  GARAGE_PAD_HALF_W, GARAGE_PAD_HALF_D,
  setShowcaseNightGlow
} from './showcase.js';
import { VEHICLES, getVehicleSpec, buildVehicle, preloadVehicles, collisionFromSpec, getWeightTransferRoll } from './vehicles.js';
import {
  stylizeScene, updateStylize, setStylizeMood, MOODS, updateNightLighting, changeAtmosphere, updateAtmosphere,
  skyClock, skyWeights
} from './stylize.js';
import { createPostProcessor, ENABLE_POSTPROCESS } from './postprocess.js';
import { audio } from './audio.js';
import { createDustPool } from './particles.js';
import { createTrackPool } from './tracks.js';
import { CAMERA_PRESETS, getCameraFovTarget, dampCameraFov } from './camera.js';
import { preloadOrchard, updateTreeFocus } from './orchard.js';
import { preloadMeadow, updateMeadow } from './meadow.js';
import { updateWoodland } from './woodland.js';
import { preloadEnvironmentKit } from './environment-assets.js';
import { loadRoadModel } from './road-model.js';
import { loadGarageModel } from './garage-model.js';
import { FreeCameraController } from './free-camera.js';

const ACTIVE_CAMERA_PRESET = CAMERA_PRESETS.driving;

/* ============================================================
 * CODEPARK · 核心主循环
 * ------------------------------------------------------------
 * 世界搭建在 env.js / statues.js / showcase.js；本文件只保留：
 * 渲染器与灯光 / 小车驾驶物理 / 多轮碰撞求解器 / 相机丝滑切换 / UI 弹窗
 * 纯 JS 计算，无外部物理引擎；redSUV 使用本地 GLB，其余车辆由代码装配。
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
// P0-1：ACES 电影级色调映射。高光柔和滚降，暗部不再一片灰；曝光单独可调。
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.02;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x57608f);
scene.fog = new THREE.Fog(0xdd9f8a, 70, 240);

const camera = new THREE.PerspectiveCamera(
  ACTIVE_CAMERA_PRESET.fov, window.innerWidth / window.innerHeight, 0.1, 800
);

const ambientLight = new THREE.AmbientLight(0xffffff, 0.32);
const hemiLight = new THREE.HemisphereLight(0xffd9a8, 0x7a8f96, 0.78);
scene.add(ambientLight, hemiLight);

// 约 33° 仰角的午后斜阳，2048² PCFSoft 阴影每帧零延迟跟随小车。
// 阴影相机视野收紧到小车周边 ±45：同样的 2048²贴图覆盖更小范围 → 单位像素密度更高，
// 影子边缘更锐利、更贴合轮胎；near/far 同步收紧，去掉多余的深度浪费。
const SUN_OFFSET = new THREE.Vector3(40, 15, 22);
const SUN_SHADOW_EXTENT = 45;
const sun = new THREE.DirectionalLight(0xffe0c0, 1.25);
sun.position.copy(SUN_OFFSET);
sun.target.position.set(0, 0, 0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -SUN_SHADOW_EXTENT;
sun.shadow.camera.right = SUN_SHADOW_EXTENT;
sun.shadow.camera.top = SUN_SHADOW_EXTENT;
sun.shadow.camera.bottom = -SUN_SHADOW_EXTENT;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 150;
// bias/normalBias 压到极小：normalBias 过大会让向阳面轮胎的投影向内缩进、
// 和轮胎底部脱节（右后轮露亮地面就是这么来的）。这里有车底 AO + 四轮暗斑兜底，
// 所以可以安全地几乎不加法线偏移。
sun.shadow.bias = -0.0001;
sun.shadow.normalBias = 0.002;
scene.add(sun, sun.target);

// ------------------------------------------------------------
// 2. 共享物理状态
// ------------------------------------------------------------
const obstacles = [];
const trees = [];
const staticBoxes = [];
const lampPosts = [];   // 路灯柱独立碰撞数组，不混入 trees[]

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
  if (o.groundOffset !== undefined) {
    o.minY = getTerrainHeightAt(o.x, o.z) + o.groundOffset;
    o.maxY = o.minY + o.h;
    o.mesh.position.set(o.x, o.minY + o.h / 2, o.z);
  }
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

// P1 后处理：HDR Bloom + 移轴 cheapDOF。WebGL 初始化失败时自动降级回直出。
// r160 渲染到 RenderTarget 时会强制 NoToneMapping + 线性输出，HDR 高光原样保留；
// 只有合成 Pass 落到屏幕时才走 ACES + sRGB，与 P0 的色彩管理严格一致。
let postfx = null;
if (ENABLE_POSTPROCESS) {
  try {
    postfx = createPostProcessor(renderer, renderer.domElement.width, renderer.domElement.height);
  } catch (err) {
    console.warn('[CodePark] postprocess unavailable, falling back to direct render:', err);
    postfx = null;
  }
}

// ------------------------------------------------------------
// 3. 世界搭建（其余模块只接收 context，不反向依赖 main.js）
// ------------------------------------------------------------
let garage;
let updateWildlife;
let updateDecor;
const villageLights=[];
let villageActive=false;
{
  const assetsReady = Promise.all([
    loadRoadModel(), loadGarageModel(), loadBlogSign(), loadLantern(),
    loadDecor(), loadHamlet(), loadWayfinder(), preloadMeadow(), preloadOrchard(), loadVehicleAssets()
  ]);
  await preloadEnvironmentKit();
  const [roadModel, garageModel, blogSign, lantern, decor, hamlet, wayfinder] = await assetsReady;
  const worldCtx = {
    scene, renderer, obstacles, trees, lampPosts, roadModel, garageModel, blogSign, lantern, decor, hamlet, wayfinder, villageLights,
    registerStaticPedestal, registerStaticBox, makeContactShadow, makeStaticContactShadow, syncObstacleBox
  };
  updateWildlife = buildEnvironment(worldCtx);
  updateDecor = placeDecor(worldCtx, getGroundHeight, skyClock, skyWeights);
  buildSiteTitleSculpture(worldCtx);
  buildShowcases(worldCtx);
  garage = buildGarage(worldCtx);
}

// P2-1：尘土池只有 1 个 InstancedMesh / 1 个 draw call，材质复用 P0 风格化 shader。
const dust = createDustPool(scene);
const tracks = createTrackPool(scene);
const riverDrive = createRiverDrive(scene, scene.getObjectByName('River_LowPoly'));

// ------------------------------------------------------------
// 4. 可切换车辆（vehicles.js 统一装配标准）
// ------------------------------------------------------------
// 车轮半径决定触地高度；换车后尺寸 / 碰撞 / 阴影均以当前车型 spec 为真值。

async function loadVehicleAssets() {
  try {
    await preloadVehicles();
  } catch (err) {
    console.warn('[CodePark] Using procedural vehicles:', err);
  }
}
let vehicleId = 'classic';
let spec = getVehicleSpec(vehicleId);
let vehicle = buildVehicle(spec, THREE);
let car = vehicle.root;
let body = vehicle.bodyGroup;
let frontPivots = vehicle.frontPivots;
let wheelPivots = vehicle.wheels;
let spinners = vehicle.spinners;
let taillights = vehicle.taillights;
scene.add(car);
canvas.dataset.vehicleAsset = car.userData.assetType || 'procedural';
stylizeScene(scene);

// 车底 AO + 四轮专属暗斑直接挂在 car 根节点（不是会点头的 body 子组）：
// 与车轮共享同一个世界矩阵，不受避震倾斜影响，全速行驶也零延迟。
let carAO = null;
let wheelAO = [];
function attachVehicleShadows() {
  const groundLift = car.userData.groundLift || 0;
  carAO = makeCarContactShadow(spec.aoWidth, spec.aoLength);
  car.add(carAO);
  carAO.position.y -= groundLift;
  wheelAO = makeWheelContactShadows(spec.wheelOffsets, spec.wheelRadius);
  for (const patch of wheelAO) patch.position.y -= groundLift;
  for (const patch of wheelAO) car.add(patch);
}
attachVehicleShadows();

// 装配自检：四个轮胎最低点的世界 Y 必须严格等于 0.00（正常静默，异常才告警）。
function verifyWheelGroundContact() {
  car.updateMatrixWorld(true);
  for (const [i,pivot] of wheelPivots.entries()) {
    pivot.userData.restY=pivot.position.y;
    wheelAO[i].userData.restY=wheelAO[i].position.y;
    const lowest = new THREE.Box3().setFromObject(pivot).min.y;
    if (Math.abs(lowest) > 1e-6) {
      console.warn(`[${vehicleId}] wheel lowest point y=${lowest.toFixed(4)}, expected 0.00`);
    }
  }
}
verifyWheelGroundContact();

// ------------------------------------------------------------
// 5. 输入与驾驶参数
// ------------------------------------------------------------
const keys = Object.create(null);
const handled = new Set([
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'
]);

// 焦点在交互控件上时，让 Space / Enter 与方向键按控件自己的语义工作；
// WASD 仍然可以在按钮保持焦点时驾驶（点过 UI 后直接按 W 出发的既有习惯不丢）。
function isInteractiveControl(target) {
  return !!(target instanceof Element && target.closest(
    'button, a, input, select, textarea, [contenteditable], [role="button"], [role="slider"]'
  ));
}
function shouldYieldDrivingKey(e) {
  const target = e.target;
  if (!(target instanceof Element)) return false;
  if (target.closest('input, select, textarea, [contenteditable], [role="slider"]')) return true;
  return e.code === 'Space' && !!target.closest('button, a, [role="button"]');
}
window.addEventListener('keydown', (e) => {
  if (document.getElementById('atlas').open || freeCamera?.active) return;
  if (!handled.has(e.code) || shouldYieldDrivingKey(e)) return;
  if (!e.repeat) closeHudPanel();
  keys[e.code] = true;
  e.preventDefault();
});
window.addEventListener('keyup', (e) => {
  if (!handled.has(e.code) || freeCamera?.active) return;
  keys[e.code] = false;
  if (!shouldYieldDrivingKey(e)) e.preventDefault();
});
window.addEventListener('blur', () => { for (const k of handled) keys[k] = false; });

// 驾驶参数随车型切换（极速 / 加速 / 转向 / 质量等都在 vehicles.js 的 spec 里）
let drive = {
  maxSpeed: spec.maxSpeed, maxReverse: spec.maxReverse,
  accel: spec.accel, reverseAccel: spec.reverseAccel,
  drag: spec.drag, brakeDamp: spec.brakeDamp,
  wheelbase: spec.wheelbase, maxSteer: spec.maxSteer
};

let speed = 0;
let slideSpeed = 0;
let heading = 0;
let steerAngle = 0;

// 桌面自由观察：进入即停稳车辆，退出后回到跟车镜头。
const freeCamera = new FreeCameraController({
  camera,
  domElement: canvas,
  canEnter: () => !modalOpen && !atlas?.open && !vehiclePickerOpen,
  groundHeightAt: getGroundHeight,
  onChange: (active) => {
    clearDriveInputs();
    if (active) {
      exitShowcase();
      closeHudPanel();
      speed = 0;
      slideSpeed = 0;
      steerAngle = 0;
      if (audio.ready) { audio.setEngine(0, 0, false); audio.playSkid(0); }
    } else {
      camHeadingLag = heading;
      camera.clearViewOffset();
      cameraFov = BASE_FOV;
      camera.fov = BASE_FOV;
      camera.updateProjectionMatrix();
      desiredCameraPosition(camera.position);
      lookAtTarget.copy(car.position).y += ACTIVE_CAMERA_PRESET.lookHeight;
      camera.lookAt(lookAtTarget);
    }
    const hud = document.getElementById('freeCameraHud');
    if (hud) hud.hidden = !active;
    canvas.dataset.freeCamera = active ? 'on' : 'off';
  }
});
freeCamera.position = camera.position.clone();
freeCamera.attach(window);
window.__freeCamera = freeCamera;

const clamp = (v, min, max) => Math.min(Math.max(v, min), max);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

// ------------------------------------------------------------
// 6. 碰撞求解器
// ------------------------------------------------------------
// 经典车默认碰撞参数；换车时由 syncVehiclePhysics() 按真实车宽 / 车长重算。
// 这几个名字保留 let 是为了让所有求解器共用同一份真值，不存在新旧参数不一致。
let CAR_MASS = 35;
let CAR_HALF_WIDTH = 1.17;
let CAR_HALF_LENGTH = 1.85;
let CAR_RADIUS = Math.sqrt(
  CAR_HALF_WIDTH * CAR_HALF_WIDTH + (CAR_HALF_LENGTH / 2) * (CAR_HALF_LENGTH / 2)
) + 0.03;
let CAR_CIRCLE_OFFSET = Math.sqrt(CAR_RADIUS * CAR_RADIUS - CAR_HALF_WIDTH * CAR_HALF_WIDTH);

const COLLISION_ITERATIONS = 5;    // 每帧 5 次完整分离：站立 vs 倒地、倒地 vs 倒地全部覆盖
const DRIVE_SUBSTEPS = 2;
const BLOCK_DAMPING = 0.9;
const BLOCK_LIMIT = LIMIT;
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

// 同步当前车型的 2-Circle 碰撞与驾驶手感参数。任何换车路径都必须走这里。
function syncVehiclePhysics(s) {
  const c = collisionFromSpec(s);
  CAR_MASS = s.mass;
  CAR_HALF_WIDTH = c.halfWidth;
  CAR_HALF_LENGTH = c.halfLength;
  CAR_RADIUS = c.radius;
  CAR_CIRCLE_OFFSET = c.circleOffset;
  drive = {
    maxSpeed: s.maxSpeed, maxReverse: s.maxReverse,
    accel: s.accel, reverseAccel: s.reverseAccel,
    drag: s.drag, brakeDamp: s.brakeDamp,
    wheelbase: s.wheelbase, maxSteer: s.maxSteer
  };
}
syncVehiclePhysics(spec);

// 地形姿态：四个车轮接触点采样高度，车根节点做高度/俯仰/侧倾，二维碰撞保持不变。
let terrainPitch = 0;
let terrainRoll = 0;

function sampleTerrainPose(x,z,yaw,dt) {
  const c=Math.cos(yaw), s=Math.sin(yaw);
  const pose=wheelSupport(spec.wheelOffsets,(i,lx,lz)=>{
    const wx=x+lx*c+lz*s, wz=z-lx*s+lz*c;
    const ground=getTerrainHeightAt(wx, wz);
    return riverDrive.sample(i,wx,wz,ground,spec.wheelRadius,lx);
  },car.userData.groundLift||0,{pitch:terrainPitch,roll:terrainRoll},dt);
  riverDrive.finish(spec.wheelRadius);
  return pose;
}

function applyVehicleTerrainPose(dt = 0, snap = false) {
  const pose=sampleTerrainPose(car.position.x,car.position.z,heading,snap?0:dt);
  terrainPitch=pose.pitch;
  terrainRoll=pose.roll;
  car.position.y = pose.average + (car.userData.groundLift || 0);
  car.rotation.order = 'YXZ';
  car.rotation.x = terrainPitch;
  car.rotation.z = terrainRoll;
  for(let i=0;i<wheelPivots.length;i++) {
    const wheel=wheelPivots[i], shadow=wheelAO[i];
    wheel.position.y=wheel.userData.restY+pose.travel[i];
    shadow.position.y=shadow.userData.restY+pose.travel[i];
  }
  return pose;
}

// 初始出生点（0,0）在低地最高等级平台上，落地高度为 0。
car.rotation.order = 'YXZ';
applyVehicleTerrainPose(0, true);

// 原地换车：保留位置与朝向，重建车身 / 2-Circle 碰撞 / AO / 四轮暗斑，
// 并给新车身一个压缩—回弹的弹簧 bounce（只作用于 bodyGroup，不抬轮）。
let bounceT = -1;
function switchVehicle(id) {
  const next = getVehicleSpec(id);
  if (next.id === vehicleId) { bounceT = 0; return; }
  tracks.reset();
  const px = car.position.x;
  const pz = car.position.z;
  const h = heading;
  scene.remove(car);
  vehicle.dispose();
  for (const patch of wheelAO) { car.remove(patch); patch.geometry.dispose(); patch.material.dispose(); }
  if (carAO) { car.remove(carAO); carAO.geometry.dispose(); carAO.material.dispose(); }

  vehicleId = next.id;
  spec = next;
  vehicle = buildVehicle(spec, THREE);
  car = vehicle.root;
  body = vehicle.bodyGroup;
  frontPivots = vehicle.frontPivots;
  wheelPivots = vehicle.wheels;
  spinners = vehicle.spinners;
  taillights = vehicle.taillights;
  car.position.set(px, car.userData.groundLift || 0, pz);
  car.rotation.set(0, h, 0, 'YXZ');
  scene.add(car);
  canvas.dataset.vehicleAsset = car.userData.assetType || 'procedural';
  stylizeScene(car);

  syncVehiclePhysics(spec);
  attachVehicleShadows();
  verifyWheelGroundContact();
  applyVehicleTerrainPose(0, true);
  applyVehicleLights();
  bodyHeave = heaveVelocity = lastClimb = 0;
  bodyPitch = 0; bodyPitchVel = 0; bodyRoll = 0; bodyRollVel = 0;
  body.rotation.x = 0; body.rotation.z = 0;
  bounceT = 0;
  if (audio.ready) audio.playUi('switch');
  updateVehicleHud();
}

// ------------------------------------------------------------
// 氛围切换：setStylizeMood 改 shader uniform / 灯光 / 雾 / 天空；
// 车灯灯罩与展板灯条在夜色档点亮（> Bloom 阈值自动辉光），
// 真实照明则完全交给 stylize.js 片元着色器，不再有任何贴地光斑。
// ------------------------------------------------------------
let currentMood = 'sunset';
// 车灯手动开关：true=按氛围档位亮灯，false=手动关闭。
// 只改材质自发光与共享 uniform 的目标值，不重建材质 / 不重编译 shader。
let headlightsOn = true;
let headlightBlend = MOODS.sunset.headlight;
let frameDt = 0;
const headWorldL = new THREE.Vector3();
const headWorldR = new THREE.Vector3();
const headDirWorld = new THREE.Vector3();
const headUpWorld = new THREE.Vector3();
const garageModelRoot = scene.getObjectByName('CodePark_Garage');
const nearbyTrees = obstacleIndex(trees);
const nearbyBoxes = obstacleIndex(staticBoxes);
const beamShadows = createBeamShadows(THREE, getGroundHeight, trees, lampPosts, obstacles, obstacleIndex(trees,36));
function applyMood(mood) {
  if (!MOODS[mood]) return;
  const immediate = currentMood === mood || reduceMotionQuery?.matches;
  currentMood = mood;
  const ctx = { sun, sunOffset: SUN_OFFSET, ambientLight, hemiLight,
    scene, renderer, lens: streetlightLens(), applySky: applySkyMood, postfx };
  changeAtmosphere(ctx, () => {
    setStylizeMood(mood, ctx);
    setStreetlightMood(mood);
    syncAreaLamps(mood);
  }, immediate);
  const night = mood === 'night';
  setShowcaseNightGlow(night);
  garage?.setLighting(MOODS[mood].lamp);
  applyVehicleLights();
  const btn = document.querySelector('#btnMood');
  if (btn) {
    btn.dataset.mood = mood;
    btn.setAttribute('aria-label', `昼夜氛围：${MOODS[mood].label} (T)`);
    const label = btn.querySelector('.mood-toggle__label');
    if (label) label.textContent = MOODS[mood].label;
  }
}

function applyVehicleLights() {
  if (!vehicle || !vehicle.headMat) return;
  // 高 emissiveIntensity 2.4 触发 P1-1 克制的 Bloom 微光晕。
  // 真正照亮路面的是 stylize.js 片元里的实时光照，不再靠贴片假装发光。
  vehicle.headMat.emissiveIntensity = 2.4;
  // L 键手动关灯：灯罩自发光收成微亮（保留 2.4 作为开灯真值，关灯只压暗不删材质）
  if (!headlightsOn) vehicle.headMat.emissiveIntensity = 0.15;
  // 夜色尾灯常亮微光（刹车时由 updateDriving 提到 2.6）；关灯后尾灯压到极暗
  const tailIdle = !headlightsOn ? 0.1 : (currentMood === 'night' ? 1.1 : 0.55);
  for (const lamp of taillights) lamp.material.emissiveIntensity = tailIdle;
}

// 每帧从当前车辆两颗车头灯 Mesh 读取真实世界坐标；换车 / 避震俯仰后 100% 对齐。
// getWorldPosition 内部会刷新祖先矩阵，因此不依赖调用方先把 car 矩阵刷完。
// The village and the start are beyond each other's fog horizon.
function syncAreaLamps(mood) {
  const power=MOODS[mood].lamp;
  const lamps=villageActive ? villageLights.map(p=>({...p,w:power*.88})) :
    getStreetlightHeads().map(p=>({...p,w:power})).concat((garage?.lights ?? []).map(p=>({...p,w:power*.65})));
  updateNightLighting({lamps});
}

function updateNightLights() {
  const focusPos = freeCamera.active ? freeCamera.position : car.position;
  if (villageActive !== (focusPos.z>205)) {
    villageActive=focusPos.z>205;
    syncAreaLamps(currentMood);
  }
  if (!vehicle || !vehicle.headlights || vehicle.headlights.length < 2) return;
  vehicle.headlights[0].getWorldPosition(headWorldL);
  vehicle.headlights[1].getWorldPosition(headWorldR);
  // +Z follows the same smoothed terrain pitch as the chassis, including hills.
  headDirWorld.set(0, 0, 1).transformDirection(car.matrixWorld);
  headUpWorld.set(0, 1, 0).transformDirection(car.matrixWorld);
  // 起点前移到前保险杠：灯罩 Mesh 位于车头内侧，沿车头方向补上这段净空，
  // 光锥才不会从车门侧面起算、把车身两侧草地也圈进光晕。左右两灯各自保留。
  const bumperAhead = Math.max(0, spec.length / 2 - vehicle.headlights[0].position.z + 0.06);
  headWorldL.addScaledVector(headDirWorld, bumperAhead);
  headWorldR.addScaledVector(headDirWorld, bumperAhead);
  // 车灯开关的目标亮度由氛围档位决定，关灯归零；每帧只改共享 uniform 数值，零重编译。
  const target = headlightsOn ? MOODS[currentMood].headlight : 0;
  headlightBlend += (target - headlightBlend) * (1 - Math.exp(-6 * frameDt));
  updateNightLighting({
    horizon: headlightBlend > .001 ? beamShadows(headWorldL, headWorldR, headDirWorld) : null,
    headL: headWorldL, headR: headWorldR, dir: headDirWorld, up: headUpWorld, strength: headlightBlend
  });
}

// L 键 / 右上角胶囊按钮共用：车灯手动开关。路灯仍只由 T 键氛围控制。
// 只切材质自发光 + UI 高亮 + 提示音，不重建任何材质或几何。
function toggleHeadlights() {
  headlightsOn = !headlightsOn;
  applyVehicleLights();
  const btn = document.querySelector('#btnLight');
  if (btn) {
    btn.classList.toggle('is-off', !headlightsOn);
    btn.setAttribute('aria-pressed', String(headlightsOn));
    const label = btn.querySelector('.light-toggle__label');
    if (label) label.textContent = headlightsOn ? '车灯' : '灯灭';
  }
  if (audio.ready) audio.playUi('click');
}

// 晴昼 → 傍晚 → 夜色 → 晴昼
function nextMood() {
  const order = ['day', 'sunset', 'night'];
  applyMood(order[(order.indexOf(currentMood) + 1) % order.length]);
}

const frameImpact = { score: 0, totalLoss: 0, dirX: 0, dirZ: 0, front: 0, side: 0 };

let cameraShakeAmp = 0;
let cameraShakeDirX = 0;
let cameraShakeDirZ = 0;
let cameraShakeTime = 0;
let bodyHeave = 0;
let heaveVelocity = 0;
let lastClimb = 0;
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
  for (const t of nearbyTrees(car.position.x,car.position.z)) {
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
  // 路灯柱走独立静态圆数组，不改动 trees[]；只推开小车，不触发树木撞击反馈。
  for (const post of lampPosts) {
    for (const center of getCarCircleCenters()) {
      const hit = circleCirclePenetration(center.x, center.z, CAR_RADIUS, post.x, post.z, post.radius);
      if (!hit) continue;
      car.position.x += hit.nx * hit.overlap;
      car.position.z += hit.nz * hit.overlap;
    }
  }
}

function resolveBlockTrees() {
  for (const o of obstacles) {
    for (const t of nearbyTrees(o.x,o.z)) {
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
  // 路灯柱同样阻止积木穿过，走独立数组，trees[] 长度保持不变。
  for (const o of obstacles) {
    for (const post of lampPosts) {
      const hit = circleBoxPenetration(post.x, post.z, post.radius, o.box);
      if (!hit) continue;
      moveObstacle(o, -hit.nx * hit.overlap, -hit.nz * hit.overlap);
      const towardPost = o.vx * hit.nx + o.vz * hit.nz;
      if (towardPost > 0) {
        o.vx -= (1 + TREE_BLOCK_RESTITUTION) * towardPost * hit.nx;
        o.vz -= (1 + TREE_BLOCK_RESTITUTION) * towardPost * hit.nz;
        applyWobble(o, -hit.nx, -hit.nz, towardPost);
      }
    }
  }
}

// 静态 AABB（整块展板）：小车双圆逐一投影，展板永远不动，撞击按树撞同款结算
function resolveCarStaticBoxes() {
  for (const b of nearbyBoxes(car.position.x,car.position.z)) {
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
    for (const b of nearbyBoxes(o.x,o.z)) {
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
  recordImpact(loss, 0.5 + 1.5 * t, treeHitDirX, treeHitDirZ, 'tree');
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

function recordImpact(loss, massFactor, nx, nz, material = 'wood') {
  if (loss <= 0) return;
  frameImpact.totalLoss += loss;
  const score = loss * massFactor;
  // 程序化撞击音：材质决定音色，score 决定音量；typeof guard 让 mock 测试环境安全
  if (typeof audio !== 'undefined' && audio.ready) audio.playImpact(material, score);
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

function updateBodySuspension(dt, acceleration, climb) {
  // Let the sprung mass lag behind a change in vertical speed. A steady
  // climb or descent causes no ongoing compression.
  heaveVelocity-=clamp(climb-lastClimb,-3,3)*.62;
  lastClimb=climb;
  heaveVelocity+=(-130*bodyHeave-17*heaveVelocity)*dt;
  bodyHeave=clamp(bodyHeave+heaveVelocity*dt,-.082,.105);
  body.position.y=bodyHeave;
  const target = clamp(-acceleration*.0026,-.041,.055);
  bodyPitchVel += ((target - bodyPitch) * SUSPENSION_STIFFNESS - bodyPitchVel * SUSPENSION_DAMPING) * dt;
  bodyPitch += bodyPitchVel * dt;
  const rollTarget = getWeightTransferRoll(steerAngle, speed, drive);
  bodyRollVel += ((rollTarget - bodyRoll) * SUSPENSION_STIFFNESS - bodyRollVel * SUSPENSION_DAMPING) * dt;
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
  recordImpact(loss, clamp(o.mass / CAR_MASS, 0.25, 2), nx, nz, o.isLetter ? 'stone' : 'wood');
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
  syncObstacleInstances(obstacles);
}

// ------------------------------------------------------------
// 7. 相机：驾驶视角 <-> 展示视角丝滑 lerp
// ------------------------------------------------------------
const CAM_OFFSET = new THREE.Vector3(...ACTIVE_CAMERA_PRESET.offset);
const BASE_FOV = ACTIVE_CAMERA_PRESET.fov;
let cameraFov = BASE_FOV;
let camHeadingLag = heading;   // 水平跟随的转向滞后（比车头慢半拍）
const lookAtTarget = new THREE.Vector3();
const cameraTmp = new THREE.Vector3();
const tmpDrivePos = new THREE.Vector3();
const tmpDriveLook = new THREE.Vector3();
const tmpFinalPos = new THREE.Vector3();
const tmpFinalLook = new THREE.Vector3();

let activeNode = null;
let activeNodeSource = null; // 'timeline' | 'box' | null
let lastBoxNode = null;
let lastInGarage = false;
let garageEntryPending = false;
let showcaseNode = null;
let showcaseView = null;
let showcaseDwell = 0;
let showcaseBlend = 0;
const garageOffset = new THREE.Vector2();
const reduceMotionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;

function desiredCameraPosition(out) {
  cameraTmp.copy(CAM_OFFSET).applyAxisAngle(Y_AXIS, heading);
  return out.copy(car.position).add(cameraTmp);
}

desiredCameraPosition(camera.position);
lookAtTarget.copy(car.position).add(new THREE.Vector3(0, ACTIVE_CAMERA_PRESET.lookHeight, 0));
camera.lookAt(lookAtTarget);

function exitShowcase() {
  if (showcaseNode && audio.ready) audio.playUi('exit');
  showcaseNode = null;
  showcaseDwell = 0;
  if (vehiclePickerOpen) closeVehiclePicker();
}

function updateCamera(dt) {
  const drivePos = desiredCameraPosition(tmpDrivePos);
  // 转向水平跟随滞后：相机绕车的水平角比车头慢半拍，保留原有 lerp 避震与冲击反馈
  camHeadingLag += (heading - camHeadingLag) * (1 - Math.exp(-4.5 * dt));
  const lag = camHeadingLag - heading;
  if (Math.abs(lag) > 1e-5) {
    tmpDrivePos.sub(car.position).applyAxisAngle(Y_AXIS, lag).add(car.position);
  }
  const driveLook = tmpDriveLook.copy(car.position).add(new THREE.Vector3(0, ACTIVE_CAMERA_PRESET.lookHeight, 0));
  // A downhill chase can put the 16.5 m boom inside the previous hill.
  // Lift the driving camera before damping, leaving showcase views alone.
  if (Math.max(Math.abs(drivePos.x),Math.abs(drivePos.z)) > 80) {
    for (const t of [.5,.75,1]) {
      const x = car.position.x + (drivePos.x-car.position.x)*t;
      const z = car.position.z + (drivePos.z-car.position.z)*t;
      const clearance = getGroundHeight(x,z) + 2.9;
      drivePos.y = Math.max(drivePos.y,driveLook.y+(clearance-driveLook.y)/t);
    }
  }
  if (Math.abs(car.position.x-360)<5.4 && Math.abs(car.position.z+174)<60) {
    const weight=THREE.MathUtils.smoothstep(56-Math.abs(drivePos.z+174),0,18);
    drivePos.x += (clamp(drivePos.x,357,363)-drivePos.x)*weight;
    drivePos.y += (Math.min(drivePos.y,15.55)-drivePos.y)*weight;
    driveLook.y -= weight*1.12;
  }
  const want = showcaseNode ? 1 : 0;
  const reduceMotion = !!(reduceMotionQuery && reduceMotionQuery.matches);
  const prevBlend = showcaseBlend;
  if (reduceMotion) showcaseBlend = want;
  else showcaseBlend += (want - showcaseBlend) * (1 - Math.exp(-5.5 * dt));

  // 速度感 FOV：仅常规驾驶追踪生效，展示视角按 showcaseBlend 完全回落，不影响构图
  const speedRatio = clamp(Math.abs(speed) / Math.max(1, drive.maxSpeed), 0, 1);
  const wantFov = getCameraFovTarget(speedRatio, showcaseBlend, ACTIVE_CAMERA_PRESET);
  cameraFov = dampCameraFov(cameraFov, wantFov, dt);
  if (Math.abs(camera.fov - cameraFov) > 0.01) {
    camera.fov = cameraFov;
    camera.updateProjectionMatrix();
  }

  let posTarget = drivePos;
  let lookTarget = driveLook;
  if (showcaseView) {
    posTarget = tmpFinalPos.copy(drivePos).lerp(showcaseView.position, showcaseBlend);
    lookTarget = tmpFinalLook.copy(driveLook).lerp(showcaseView.lookAt, showcaseBlend);
  }

  // 减弱动态偏好：展示镜头的进/出与站点切换直接切镜，不做缓动飞行。
  const snap = reduceMotion && (want === 1 || prevBlend !== showcaseBlend);
  if (snap) {
    camera.position.copy(posTarget);
    lookAtTarget.copy(lookTarget);
  } else {
    camera.position.lerp(posTarget, 1 - Math.exp(-6 * dt));
    lookAtTarget.lerp(lookTarget, 1 - Math.exp(-9 * dt));
  }
  camera.lookAt(lookAtTarget);

  // Frame the car in the space left beside (or above) the picker.
  if (showcaseView?.garage && showcaseBlend > .001) {
    const fit = clamp(camera.aspect * 1.1, .49, garageOffset.y ? .56 : .90);
    camera.zoom = 1 + (fit - 1) * showcaseBlend;
    camera.setViewOffset(window.innerWidth, window.innerHeight,
      garageOffset.x * showcaseBlend, garageOffset.y * showcaseBlend,
      window.innerWidth, window.innerHeight);
  } else if (showcaseView?.station && showcaseBlend > .001) {
    const w = window.innerWidth, h = window.innerHeight;
    const beside = w >= 760 && w > h;
    const fit = beside ? Math.min(1.32, camera.aspect * .65) : Math.min(.82, camera.aspect * .96);
    camera.zoom = 1 + (fit - 1) * showcaseBlend;
    camera.setViewOffset(w, h, beside ? .16 * w * showcaseBlend : 0,
      beside ? 0 : .16 * h * showcaseBlend, w, h);
  } else if (camera.view?.enabled) {
    camera.zoom = 1;
    camera.clearViewOffset();
  }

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

// 每帧把驾驶状态喂给程序化音效（引擎底噪 + 刹车/急转摩擦）。
// 撞击音由 recordImpact 按材质即时触发，这里只处理连续音。
function updateAudio() {
  if (!audio.ready) return;
  const speedRatio = clamp(Math.abs(speed) / Math.max(1, drive.maxSpeed), 0, 1);
  const throttleNow = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
  const braking = keys.Space || throttleNow < 0;
  audio.setEngine(speedRatio, throttleNow, braking);
  // 摩擦：低速急转或高速刹车才出声，幅度随速度
  const hardSteer = Math.abs(steerAngle) / Math.max(0.01, drive.maxSteer);
  const skid = braking && speedRatio > 0.12
    ? clamp(speedRatio * 0.9, 0, 1)
    : (speedRatio > 0.35 && hardSteer > 0.72 ? clamp((hardSteer - 0.72) * 2, 0, 0.5) : 0);
  audio.playSkid(riverDrive.wet ? 0 : skid);
}

// ------------------------------------------------------------
// P2-1：轮胎扬尘 / 石雕落地碎屑
// ------------------------------------------------------------
const DUST_EMIT_INTERVAL = 0.085;
let dustTimer = 0;

// 草地和碎石土路会留下车辙/扬尘；铺装主路、内环木桥面、停车框和 GARAGE 水泥台上不冒土。
function isOnGrass(x, z) {
  if (isOnTurnaround(x, z)) return false;
  const road = getRoadInfoAt(x, z);
  if (road && road.onRoad && (road.kind === 'main' || road.kind === 'wood')) return false;
  return !isInParkingZone(x, z, 0.7) &&
    !(Math.abs(x - GARAGE_X) < GARAGE_PAD_HALF_W && Math.abs(z - GARAGE_Z) < GARAGE_PAD_HALF_D);
}

// 车辙只由后轮产生；后轮仍在桥面或车身仍在桥上时不衔接轨迹，避免车辙画回木板上。
function isTrackOnSoftGround(x, z, heading, wheelOffsets = spec.wheelOffsets) {
  if (!isOnGrass(x, z)) return false;
  const c = Math.cos(heading), s = Math.sin(heading);
  for (let i = 2; i < wheelOffsets.length; i++) {
    const [lx, lz] = wheelOffsets[i];
    if (!isOnGrass(x + lx * c + lz * s, z - lx * s + lz * c)) return false;
  }
  return true;
}

// 把车身局部轮心旋到世界坐标：x' = lx*cos + lz*sin，z' = -lx*sin + lz*cos。
// 四轮模式同时给前后轴各来一团，急刹时车头车尾一起冒烟；surface 区分草地/碎石土路尘色。
function emitWheelDust(intensity, fourWheels = false, surface = 'grass') {
  const c = Math.cos(heading);
  const s = Math.sin(heading);
  const halfTrack = Math.abs(spec.wheelOffsets[0][0]);
  const rearZ = -Math.abs(spec.wheelOffsets[0][1]);
  const spots = fourWheels
    ? [[-halfTrack, rearZ], [halfTrack, rearZ], [-halfTrack, -rearZ], [halfTrack, -rearZ]]
    : [[-halfTrack, rearZ], [halfTrack, rearZ]];
  for (const [lx, lz] of spots) {
    const dx = car.position.x + lx * c + lz * s;
    const dz = car.position.z - lx * s + lz * c;
    if (isOnGrass(dx, dz)) dust.emit(dx, dz, intensity, getTerrainHeightAt(dx, dz), surface);
  }
}

function updateDrivingDust(dt, throttle, speedRatio, effectiveAccel, brakingInput) {
  dustTimer = Math.max(0, dustTimer - dt);
  if (dustTimer > 0 || speedRatio < 0.06) return;
  if (!isOnGrass(car.position.x, car.position.z)) return;

  const road = getRoadInfoAt(car.position.x, car.position.z);
  const onGravel = !!(road && road.onRoad && road.kind === 'gravel');
  const braking = brakingInput || throttle < 0;
  const hardSteer = Math.abs(steerAngle) / Math.max(0.01, drive.maxSteer);
  const hardAccel = throttle > 0 && effectiveAccel > drive.accel * 0.45;
  const hardTurn = speedRatio > 0.3 && hardSteer > 0.7 && !braking;
  const hardBrake = braking && speedRatio > 0.14;
  // 草地维持原触发；碎石路额外支持中低速行驶的持续薄尘，而不改变主路/输入逻辑。
  const rollingGravel = onGravel && speedRatio > 0.12;
  if (!hardAccel && !hardTurn && !hardBrake && !rollingGravel) return;

  const soft = !hardAccel && !hardTurn && !hardBrake;
  emitWheelDust(
    hardBrake ? 1.15 : hardTurn ? 1.0 : hardAccel ? 0.75 : 0.38,
    hardBrake,
    onGravel ? 'gravel' : 'grass'
  );
  dustTimer = soft ? 0.16 : DUST_EMIT_INTERVAL;
}

// 石雕字母第一次砸到地面时扬起一团碎屑；_dustLanded 保证每块只放一次。
function updateLetterLandingDust() {
  for (const o of obstacles) {
    if (!o.isLetter) continue;
    if (!o.isFallen) { o._dustLanded = false; continue; }
    if (!o._dustLanded && o.fallAngle >= Math.PI / 2 - 0.04) {
      o._dustLanded = true;
      dust.emit(o.x, o.z, 1.5);
    }
  }
}

const shadowRight = new THREE.Vector3();
const shadowUp = new THREE.Vector3();
function updateSunShadow() {
  // Snap the shadow camera in light space, keeping the direction independent
  // of terrain height. One texel is about 4.4 cm at the current resolution.
  const step = 2 * SUN_SHADOW_EXTENT / sun.shadow.mapSize.x;
  shadowRight.set(SUN_OFFSET.z, 0, -SUN_OFFSET.x).normalize();
  shadowUp.crossVectors(SUN_OFFSET, shadowRight).normalize();
  const target = sun.target.position.copy(car.position);
  if (freeCamera.active) target.copy(freeCamera.position);
  const x = target.dot(shadowRight);
  const y = target.dot(shadowUp);
  target.addScaledVector(shadowRight, Math.round(x / step) * step - x);
  target.addScaledVector(shadowUp, Math.round(y / step) * step - y);
  sun.position.copy(target).add(SUN_OFFSET);
  // 目标点在 render 之前必须立刻刷新世界矩阵，否则这一帧阴影相机还在用上一帧朝向。
  sun.updateMatrixWorld();
  sun.target.updateMatrixWorld();
}

// ------------------------------------------------------------
// 8. HUD / 时间轴 UI / Iframe 弹窗
// ------------------------------------------------------------
const speedEl = document.querySelector('#speed');
const gearEl = document.querySelector('#gear');
const gaugeEl = document.querySelector('#gauge');
const timelineBar = document.querySelector('#timelineBar');

function closeHudPanel() {
  document.querySelector('.drawer:popover-open')?.hidePopover();
}

const nodeCard = document.querySelector('#nodeCard');
const nodeDateEl = document.querySelector('#nodeDate');
const nodeTitleEl = document.querySelector('#nodeTitle');
const nodeDescEl = document.querySelector('#nodeDesc');
const nodeActions = document.querySelector('#nodeActions');
const modal = document.querySelector('#modal');
const modalTitle = document.querySelector('#modalTitle');
const modalFrame = document.querySelector('#modalFrame');
const modalStatus = document.querySelector('#modalStatus');
const modalStatusTitle = document.querySelector('#modalStatusTitle');
const modalStatusDesc = document.querySelector('#modalStatusDesc');
const modalStatusActions = document.querySelector('#modalStatusActions');

let hudTimer = 0;
let modalOpen = false;
let previewLoadTimer = 0;
let previewLoadToken = 0;
let previewAbort = null;
let lastModalOpener = null;
let pickerOpener = null;
let inertedSiblings = [];

// 把弹层之外的同级节点设为 inert：Tab 顺序、指针点击与 AT 浏览都只留在弹层内。
function setInertBackground(keep) {
  for (const el of inertedSiblings) el.inert = false;
  inertedSiblings = [];
  if (!keep) return;
  for (const el of document.body.children) {
    if (el === keep || el.inert) continue;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'].includes(el.tagName)) continue;
    el.inert = true;
    inertedSiblings.push(el);
  }
}

function isVisibleInLayout(el) {
  if (!el || !el.isConnected) return false;
  if (el.matches(':disabled')) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== 'hidden' && cs.display !== 'none' && el.getClientRects().length > 0;
}

function getFocusableIn(container) {
  return [...container.querySelectorAll('button, a[href], iframe, [tabindex]')].filter((el) => {
    if (el.closest('[inert]')) return false;
    if (el.tabIndex < 0) return false;
    return isVisibleInLayout(el);
  });
}

function trapFocusIn(container, e) {
  const items = getFocusableIn(container);
  if (!items.length) { e.preventDefault(); return; }
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (e.shiftKey) {
    if (active === first || !container.contains(active)) { e.preventDefault(); last.focus(); }
  } else if (active === last || !container.contains(active)) {
    e.preventDefault(); first.focus();
  }
}

// 弹层用 opacity/visibility 过渡打开：等控件真正可见后再交焦点（最多约 20 帧）。
function focusWhenVisible(el, stillOpen, tries = 20) {
  if (!el || !stillOpen()) return;
  if (isVisibleInLayout(el)) { el.focus({ preventScroll: true }); return; }
  if (tries > 0) requestAnimationFrame(() => focusWhenVisible(el, stillOpen, tries - 1));
}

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
  btn.addEventListener('click', () => selectStation(node));
  timelineBar.appendChild(btn);
});

function updateHud(dt) {
  hudTimer += dt;
  if (hudTimer < 0.08) return;
  hudTimer = 0;
  atlas.update(car.position, heading);
  speedEl.textContent = String(Math.round(Math.hypot(speed,slideSpeed) * 3.6));
  gearEl.textContent = speed > 0.15 ? 'D' : speed < -0.15 ? 'R' : 'N';
  const gaugeRatio = Math.min(1, Math.abs(speed) / Math.max(1, drive.maxSpeed));
  if (gaugeEl) gaugeEl.style.setProperty('--speed', (gaugeRatio * 100).toFixed(1));
  syncTouchAction();
}

// 触屏「交互」键只在有对象可操作时可用，并把名字换成当下会发生的动作。
function syncTouchAction() {
  const btn = document.querySelector('#touchAction');
  if (!btn) return;
  const canPreview = !!(activeNode && activeNode.status === 'published');
  const canGarage = !!findActiveGarage(car.position);
  const label = canPreview ? '查看项目' : canGarage ? '打开车库' : '交互';
  if (btn.textContent !== label) btn.textContent = label;
  const disabled = modalOpen || vehiclePickerOpen || !(canPreview || canGarage);
  if (btn.disabled !== disabled) btn.disabled = disabled;
}

function updateNodeCard(node) {
  if (!node) {
    nodeCard.classList.remove('is-visible');
    return;
  }
  nodeDateEl.textContent = node.date;
  const published = node.status === 'published';
  nodeTitleEl.textContent = node.title;
  nodeDescEl.textContent = node.cardDescription ?? node.description;
  nodeActions.hidden = !published;
  document.querySelector('#btnNewTab').hidden = !!node.openInNewTab;
  nodeCard.classList.add('is-visible');
}

function syncTimelineActive(node) {
  [...timelineBar.children].forEach((btn, i) => {
    const active = TIMELINE_NODES[i] === node;
    btn.classList.toggle('is-active', active);
    if (active) btn.setAttribute('aria-current', 'location');
    else btn.removeAttribute('aria-current');
  });
}

function closeStationCard() {
  activeNode = null;
  activeNodeSource = null;
  updateNodeCard(null);
  syncTimelineActive(null);
}

function clearDriveInputs() {
  for (const k of handled) keys[k] = false;
  touchInput.throttle = 0; touchInput.steer = 0; touchInput.brake = false;
  padInput.throttle = 0; padInput.steer = 0; padInput.brake = false;
}

function updateNodeProximity(dt) {
  const found = findActiveShowcase(car.position);
  const enteredBox = found && found !== lastBoxNode;
  lastBoxNode = found;
  const inGarage = findActiveGarage(car.position);
  // 车库选车卡同样是「进入车库框只触发一次」的口令：关掉后不因车还在框里又弹回来。
  if (!inGarage) garageEntryPending = false;
  else if (!lastInGarage) garageEntryPending = true;
  lastInGarage = !!inGarage;

  // 驶入新停车框：卡片立即出现；只有从框外进入才算一次到站。
  if (enteredBox) {
    if (vehiclePickerOpen) closeVehiclePicker();
    activeNode = found;
    activeNodeSource = 'box';
    updateNodeCard(found);
    syncTimelineActive(found);
  }

  // 驶离停车框：驶入型卡片与选中态随之收起；时间轴打开的卡不受车的位置影响。
  if (activeNodeSource === 'box' && activeNode !== found) {
    closeStationCard();
    if (showcaseNode && showcaseNode !== GARAGE_SPOT) exitShowcase();
  }

  // 停稳后才进入展示视角；一踩油门/方向键立刻切回驾驶视角（见 updateDriving）。
  // GARAGE 停车框优先：只有当前没有打开站点卡片时，才切到车库视角并弹出选车卡片。
  const ready = Math.abs(speed) < 1.4 && !modalOpen && !vehiclePickerOpen;
  const boxCardHere = activeNodeSource === 'box' && activeNode === found && found !== null;

  if (inGarage && ready && !activeNode && garageEntryPending) {
    showcaseDwell += dt;
    if (showcaseDwell > 0.4 && showcaseNode !== GARAGE_SPOT) {
      if (audio.ready) audio.playUi('enter');
      openVehiclePicker(true);
    }
  } else if (boxCardHere && ready) {
    showcaseDwell += dt;
    if (showcaseDwell > 0.4 && showcaseNode !== found) {
      showcaseNode = found;
      showcaseView = getShowcaseView(found);
      if (audio.ready) audio.playUi('enter');
    }
  } else {
    showcaseDwell = 0;
    // 驶入型展示镜头在离开停车框后退出；时间轴型镜头由「继续驾驶」或驾驶输入退出。
    if (showcaseNode && showcaseNode !== GARAGE_SPOT &&
        activeNodeSource !== 'timeline' && found === null) {
      exitShowcase();
    }
  }
}

function selectStation(node) {
  closeHudPanel();
  if (modalOpen) return;
  // 重复点当前已到站的节点：不重播镜头、不重复出声。
  if (activeNode === node && showcaseNode === node && nodeCard.classList.contains('is-visible')) return;
  if (vehiclePickerOpen) closeVehiclePicker(false);
  // 选站 ≠ 开车：把车速定住，车不位移、不转向。
  speed = 0;
  slideSpeed = 0;
  clearDriveInputs();
  activeNode = node;
  activeNodeSource = 'timeline';
  updateNodeCard(node);
  syncTimelineActive(node);
  showcaseDwell = 0;
  if (showcaseNode !== node) {
    showcaseNode = node;
    showcaseView = getShowcaseView(node);
    if (audio.ready) audio.playUi('enter');
  } else {
    showcaseView = getShowcaseView(node);
  }
}

function openPreview(node) {
  closeHudPanel();
  if (!node || node.status !== 'published') return;
  // 限制 iframe 嵌入的站点和窄屏设备直接打开原网页。
  if (node.openInNewTab || window.matchMedia('(max-width: 640px)').matches) {
    openInNewTab(node);
    return;
  }
  if (vehiclePickerOpen) closeVehiclePicker(false);
  lastModalOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  modalTitle.textContent = node.title;
  modalOpen = true;
  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');
  setInertBackground(modal);
  for (const k of handled) keys[k] = false;
  exitShowcase();
  startPreviewLoad(node);
  // 等 .is-open 的样式生效（visibility 从 hidden 变 visible）后，再把焦点交给关闭按钮。
  focusWhenVisible(document.querySelector('#btnModalClose'), () => modalOpen);
}

function setPreviewStatus(state, node) {
  if (!modalStatus) return;
  if (modalFrame) modalFrame.inert = true;
  modalStatus.hidden = false;
  modalStatus.classList.toggle('is-error', state !== 'loading');
  if (state === 'loading') {
    modalStatusTitle.textContent = '正在连接项目…';
    modalStatusDesc.textContent = node ? `正在打开「${node.title}」` : '';
    modalStatusActions.hidden = true;
  } else if (state === 'offline') {
    modalStatusTitle.textContent = '当前似乎处于离线状态';
    modalStatusDesc.textContent = '恢复网络后重试，或在新标签页中打开这个项目。';
    modalStatusActions.hidden = false;
  } else if (state === 'slow') {
    modalStatusTitle.textContent = '加载时间有点长';
    modalStatusDesc.textContent = '这个站点可能暂时连不上，或不允许被嵌入预览。可以重试，或在新标签页中打开。';
    modalStatusActions.hidden = false;
  } else {
    modalStatusTitle.textContent = '预览没有加载成功';
    modalStatusDesc.textContent = '可以重试，或在新标签页中打开这个项目。';
    modalStatusActions.hidden = false;
  }
}

function clearPreviewLoad() {
  if (previewLoadTimer) { window.clearTimeout(previewLoadTimer); previewLoadTimer = 0; }
  if (previewAbort) { try { previewAbort.abort(); } catch {} previewAbort = null; }
}

function hidePreviewStatus() {
  clearPreviewLoad();
  if (modalStatus) modalStatus.hidden = true;
  if (modalFrame) modalFrame.inert = false;
}

async function startPreviewLoad(node) {
  if (!node || !node.url) return;
  previewLoadToken += 1;
  const token = previewLoadToken;
  clearPreviewLoad();
  setPreviewStatus('loading', node);
  // 重试时先清空旧帧，确保同一个 URL 也会重新发起加载。
  if (modalFrame.getAttribute('src') !== 'about:blank') modalFrame.src = 'about:blank';
  if (navigator.onLine === false) {
    setPreviewStatus('offline', node);
    return;
  }
  // 先做一次不读响应的连通性探测：离线、DNS 失败或站点拒绝连接时，能给出明确失败态而不是空白帧。
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  previewAbort = ctrl;
  let probeTimedOut = false;
  previewLoadTimer = window.setTimeout(() => {
    probeTimedOut = true;
    if (ctrl) { try { ctrl.abort(); } catch {} }
  }, 8000);
  try {
    await fetch(node.url, { mode: 'no-cors', cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
  } catch {
    if (!modalOpen || token !== previewLoadToken) return;
    clearPreviewLoad();
    setPreviewStatus(probeTimedOut ? 'slow' : 'error', node);
    return;
  }
  if (!modalOpen || token !== previewLoadToken) return;
  clearPreviewLoad();
  modalFrame.src = node.url;
  previewLoadTimer = window.setTimeout(() => {
    previewLoadTimer = 0;
    if (modalOpen && token === previewLoadToken) setPreviewStatus('slow', node);
  }, 8000);
}

function closePreview() {
  if (!modalOpen) return;
  previewLoadToken += 1;
  hidePreviewStatus();
  modalOpen = false;
  modal.classList.remove('is-open');
  modal.setAttribute('aria-hidden', 'true');
  modalFrame.src = 'about:blank';
  setInertBackground(null);
  // 从预览回到页面：把时间轴型到站镜头接回来，卡片与到站状态保持原样。
  if (activeNode && activeNodeSource === 'timeline') {
    showcaseDwell = 0;
    showcaseNode = activeNode;
    showcaseView = getShowcaseView(activeNode);
  }
  // 焦点回到打开弹窗的控件；若它已不可用，则回到「进入体验」。
  const opener = lastModalOpener;
  lastModalOpener = null;
  const fallback = document.querySelector('#btnPreview');
  const target = opener && opener !== document.body && isVisibleInLayout(opener)
    ? opener
    : (fallback && isVisibleInLayout(fallback) ? fallback : null);
  if (target) target.focus({ preventScroll: true });
}

function openInNewTab(node) {
  if (!node || !node.url) return;
  window.open(node.url, '_blank', 'noopener,noreferrer');
}

document.querySelector('#btnPreview').addEventListener('click', () => openPreview(activeNode));
document.querySelector('#btnNewTab').addEventListener('click', () => openInNewTab(activeNode));
document.querySelector('#btnResume').addEventListener('click', () => {
  closeStationCard();
  exitShowcase();
  clearDriveInputs();
});
document.querySelector('#btnModalNewTab').addEventListener('click', () => openInNewTab(activeNode));
document.querySelector('#btnModalWide').addEventListener('click', () => openInNewTab(activeNode));
document.querySelector('#btnPreviewRetry').addEventListener('click', () => {
  if (activeNode) startPreviewLoad(activeNode);
});
document.querySelector('#btnPreviewOpenTab').addEventListener('click', () => openInNewTab(activeNode));
document.querySelector('#btnModalClose').addEventListener('click', closePreview);
document.querySelector('#modalBackdrop').addEventListener('click', closePreview);
modalFrame.addEventListener('load', () => {
  if (!modalOpen) return;
  const src = modalFrame.getAttribute('src');
  if (!src || src === 'about:blank') return;
  hidePreviewStatus();
});
modalFrame.addEventListener('error', () => {
  if (!modalOpen) return;
  clearPreviewLoad();
  setPreviewStatus('error', activeNode);
});

// ---------- 换车选车卡片（极简：色点 + 名称 + 一句话，无属性条） ----------
const vehicleCard = document.querySelector('#vehicleCard');
const vehicleList = document.querySelector('#vehicleList');
const vehicleNameEl = document.querySelector('#vehicleName');
const vehicleHintEl = document.querySelector('#vehicleHint');
let vehiclePickerOpen = false;

VEHICLES.forEach((v) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'vehicle-option';
  btn.dataset.id = v.id;
  btn.setAttribute('aria-pressed', 'false');
  const dot = document.createElement('span');
  dot.className = 'vehicle-option__dot';
  dot.style.background = v.dot;
  const text = document.createElement('span');
  text.className = 'vehicle-option__text';
  const name = document.createElement('strong');
  name.textContent = v.name;
  const desc = document.createElement('small');
  desc.textContent = v.desc;
  text.append(name, desc);
  btn.append(dot, text);
  btn.addEventListener('click', () => {
    switchVehicle(v.id);
    vehicleHintEl.textContent = `已换上 ${getVehicleSpec(v.id).name}`;
  });
  vehicleList.appendChild(btn);
});

function updateVehicleHud() {
  const current = getVehicleSpec(vehicleId);
  vehicleNameEl.textContent = current.name;
  for (const btn of vehicleList.children) {
    const active = btn.dataset.id === vehicleId;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', String(active));
  }
}

function frameGarage() {
  if (window.innerWidth > window.innerHeight && window.innerWidth >= 760) {
    garageOffset.set(vehicleCard.offsetWidth / 2 + 12, 0);
  } else {
    garageOffset.set(0, vehicleCard.offsetHeight / 2 + 16);
  }
}

function openVehiclePicker(fromGarage) {
  closeHudPanel();
  if (modalOpen || vehiclePickerOpen) return;
  fromGarage = fromGarage || !!findActiveGarage(car.position);
  if (fromGarage) {
    garageEntryPending = false;
    showcaseNode = GARAGE_SPOT;
    showcaseView = getGarageView(car.position);
  }
  pickerOpener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  vehiclePickerOpen = true;
  speed = 0;
  slideSpeed = 0;
  for (const k of handled) keys[k] = false;
  vehicleCard.classList.toggle('in-garage', fromGarage);
  vehicleCard.classList.add('is-visible');
  setInertBackground(vehicleCard);
  vehicleHintEl.textContent = fromGarage
    ? '已停入车库，选好座驾后即可继续驾驶'
    : '选择车型即可换车';
  updateVehicleHud();
  if (fromGarage) frameGarage();
  const current = vehicleList.querySelector('.vehicle-option.is-active') || vehicleList.querySelector('.vehicle-option');
  if (current) focusWhenVisible(current, () => vehiclePickerOpen);
}

function closeVehiclePicker(restoreFocus = true) {
  if (!vehiclePickerOpen) return;
  vehiclePickerOpen = false;
  if (showcaseNode === GARAGE_SPOT) exitShowcase();
  vehicleCard.classList.remove('is-visible');
  setInertBackground(null);
  const opener = pickerOpener;
  pickerOpener = null;
  if (restoreFocus) {
    const fallback = document.querySelector('#btnGarage');
    const target = opener && opener !== document.body && isVisibleInLayout(opener)
      ? opener
      : (fallback && isVisibleInLayout(fallback) ? fallback : null);
    if (target) target.focus({ preventScroll: true });
  }
}

document.querySelector('#btnGarage').addEventListener('click', () => {
  if (vehiclePickerOpen) closeVehiclePicker();
  else openVehiclePicker(false);
});
audio.bindToggle('#btnSound');
document.querySelector('#btnLight').addEventListener('click', toggleHeadlights);
document.querySelector('#btnMood').addEventListener('click', () => {
  nextMood();
  if (audio.ready) audio.playUi('switch');
});
document.querySelector('#btnVehicleResume').addEventListener('click', () => {
  closeStationCard();
  closeVehiclePicker();
  exitShowcase();
  clearDriveInputs();
});
updateVehicleHud();

const atlas = createAtlas({ x:GARAGE_X, z:GARAGE_Z }, () => {
  closeHudPanel();
  clearDriveInputs();
  speed = 0;
  slideSpeed = 0;
  atlas.update(car.position, heading);
  if (audio.ready) {
    audio.setEngine(0, 0, false);
    audio.playSkid(0);
  }
});

window.addEventListener('keydown', (e) => {
  if (modalOpen) {
    if (e.code === 'Escape') { closePreview(); e.preventDefault(); }
    else if (e.code === 'Tab') trapFocusIn(modal, e);
    // Iframe 打开时 L 与其余游戏键一并被拦截，不会误切车灯
    else if (e.code === 'KeyL') e.preventDefault();
    return;
  }
  if (!vehiclePickerOpen && e.code === 'KeyM' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (!e.repeat) atlas.toggle();
    e.preventDefault();
    return;
  }
  if (atlas.open) return;
  if (vehiclePickerOpen) {
    if (e.code === 'Escape') {
      closeVehiclePicker();
      e.preventDefault();
      return;
    }
    if (e.code === 'Tab') { trapFocusIn(vehicleCard, e); return; }
  }
  if (e.code === 'KeyL' && !e.repeat) {
    toggleHeadlights();
    e.preventDefault();
    return;
  }
  if (e.code === 'KeyV' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
    audio.toggleMute();
    e.preventDefault();
    return;
  }
  if (e.code === 'KeyG' && !e.repeat) {
    if (vehiclePickerOpen) closeVehiclePicker();
    else openVehiclePicker(false);
    e.preventDefault();
    return;
  }
  if (e.code === 'KeyT' && !e.repeat) {
    nextMood();
    if (audio.ready) audio.playUi('switch');
    e.preventDefault();
    return;
  }
  if (e.code === 'KeyR' && !e.repeat) {
    resetWorld();
    if (audio.ready) audio.playUi('switch');
    e.preventDefault();
    return;
  }
  if (e.code === 'KeyE' && activeNode && activeNode.status === 'published') {
    openPreview(activeNode);
    e.preventDefault();
    return;
  }
  // Enter 只作为「页面空白处」的预览快捷键；焦点在按钮上时让按钮自己处理 Enter。
  if (e.code === 'Enter' && activeNode && activeNode.status === 'published' && !isInteractiveControl(e.target)) {
    openPreview(activeNode);
    e.preventDefault();
  }
});

// ------------------------------------------------------------
// 8b. P2-2：多端输入（触摸摇杆 + Gamepad API）
// 触屏与手柄各自记录状态，在 updateDriving 里再与键盘合并；
// 不再共用一个会被 readGamepad() 每帧清零的对象。
// ------------------------------------------------------------
const touchInput = { throttle: 0, steer: 0, brake: false };
const padInput = { throttle: 0, steer: 0, brake: false };
let padAButtonWasPressed = false;

function readGamepad() {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  if (!nav || typeof nav.getGamepads !== 'function') return;
  const pads = nav.getGamepads();
  if (!pads) return;
  let pad = null;
  for (const p of pads) { if (p && p.connected) { pad = p; break; } }
  if (!pad) {
    padInput.throttle = 0; padInput.steer = 0; padInput.brake = false;
    padAButtonWasPressed = false;
    return;
  }
  const ax = pad.axes;
  const dead = (v) => Math.abs(v) < 0.14 ? 0 : v;
  // 左摇杆水平：转向（右推为负，与 A/D 语义对齐）
  padInput.steer = -dead(ax[0] || 0);
  // 扳机：RT(7) 前进、LT(6) 刹车/倒车；轴按钮按 value 处理
  const rt = pad.buttons[7] ? (pad.buttons[7].value || (pad.buttons[7].pressed ? 1 : 0)) : 0;
  const lt = pad.buttons[6] ? (pad.buttons[6].value || (pad.buttons[6].pressed ? 1 : 0)) : 0;
  padInput.throttle = clamp(rt - lt + dead(-(ax[1] || 0)), -1, 1);
  padInput.brake = !!(pad.buttons[1] && pad.buttons[1].pressed); // B 键辅助刹车
  // A 键（0）边沿触发：打开当前项目
  const a = !!(pad.buttons[0] && pad.buttons[0].pressed);
  if (a && !padAButtonWasPressed && activeNode && activeNode.status === 'published') {
    openPreview(activeNode);
    if (audio.ready) audio.playUi('enter');
  }
  padAButtonWasPressed = a;
}

function setupTouchControls() {
  const ui = document.querySelector('#touchUI');
  if (!ui) return;
  const syncTouchAvailability = () => {
    const active = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
                   window.innerWidth <= 820;
    if (active) {
      ui.classList.add('is-active');
      ui.removeAttribute('aria-hidden');
    } else {
      ui.classList.remove('is-active');
      ui.setAttribute('aria-hidden', 'true');
    }
  };
  syncTouchAvailability();
  window.addEventListener('resize', syncTouchAvailability);

  const pad = document.querySelector('#touchSteer');
  const knob = document.querySelector('#touchSteerKnob');
  const updatePadValue = (value) => {
    pad.setAttribute('aria-valuenow', String(+value.toFixed(2)));
    pad.setAttribute('aria-valuetext',
      Math.abs(value) < 0.05 ? '居中' : value > 0 ? `向左 ${Math.round(value * 100)}%` : `向右 ${Math.round(-value * 100)}%`);
  };
  let steerPointer = null;
  function applySteer(e) {
    const r = pad.getBoundingClientRect();
    const dx = clamp((e.clientX - (r.left + r.width / 2)) / (r.width / 2), -1, 1);
    touchInput.steer = -dx;
    updatePadValue(touchInput.steer);
    if (knob) knob.style.transform = `translate(${dx * 26}px, 0)`;
  }
  pad.addEventListener('pointerdown', (e) => {
    steerPointer = e.pointerId;
    pad.setPointerCapture(e.pointerId);
    applySteer(e);
  });
  pad.addEventListener('pointermove', (e) => {
    if (steerPointer === e.pointerId) applySteer(e);
  });
  const releaseSteer = (e) => {
    if (steerPointer !== e.pointerId) return;
    steerPointer = null;
    touchInput.steer = 0;
    updatePadValue(0);
    if (knob) knob.style.transform = 'translate(0, 0)';
  };
  pad.addEventListener('pointerup', releaseSteer);
  pad.addEventListener('pointercancel', releaseSteer);
  pad.addEventListener('lostpointercapture', releaseSteer);
  // 键盘操作转向盘：按住 ← / → 转向，松开或失焦回中；与 A/D 语义一致（左正右负）。
  pad.addEventListener('keydown', (e) => {
    if (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') return;
    e.preventDefault();
    const value = e.code === 'ArrowLeft' ? 1 : -1;
    touchInput.steer = value;
    updatePadValue(value);
    if (knob) knob.style.transform = `translate(${value * -26}px, 0)`;
  });
  pad.addEventListener('keyup', (e) => {
    if (e.code !== 'ArrowLeft' && e.code !== 'ArrowRight') return;
    e.preventDefault();
    touchInput.steer = 0;
    updatePadValue(0);
    if (knob) knob.style.transform = 'translate(0, 0)';
  });
  pad.addEventListener('blur', () => {
    if (steerPointer !== null) return;
    touchInput.steer = 0;
    updatePadValue(0);
    if (knob) knob.style.transform = 'translate(0, 0)';
  });

  function bindHold(id, on, off) {
    const btn = document.querySelector(id);
    if (!btn) return;
    const down = (e) => { btn.classList.add('is-pressed'); on(); e.preventDefault(); };
    const up = () => { btn.classList.remove('is-pressed'); off(); };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('pointerleave', up);
    btn.addEventListener('lostpointercapture', up);
    btn.addEventListener('blur', up);
    // 键盘 / 开关控制：按住 Space 或 Enter 等价于按住该按钮。
    btn.addEventListener('keydown', (e) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      e.preventDefault();
      if (e.repeat) return;
      btn.classList.add('is-pressed'); on();
    });
    btn.addEventListener('keyup', (e) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      e.preventDefault();
      btn.classList.remove('is-pressed'); off();
    });
  }
  bindHold('#touchThrottle', () => { touchInput.throttle = 1; }, () => { touchInput.throttle = 0; });
  bindHold('#touchBrake', () => { touchInput.brake = true; }, () => { touchInput.brake = false; });
  document.querySelector('#touchAction')?.addEventListener('click', () => {
    if (activeNode && activeNode.status === 'published') openPreview(activeNode);
    else if (findActiveGarage(car.position)) openVehiclePicker(true);
  });
  // 系统打断手势（切标签、窗口失焦、指针捕获被系统收走）时把所有触屏输入归零，避免油门粘住。
  function releaseTouchInputs() {
    steerPointer = null;
    touchInput.throttle = 0; touchInput.steer = 0; touchInput.brake = false;
    document.querySelector('#touchThrottle')?.classList.remove('is-pressed');
    document.querySelector('#touchBrake')?.classList.remove('is-pressed');
    updatePadValue(0);
    if (knob) knob.style.transform = 'translate(0, 0)';
  }
  window.addEventListener('blur', releaseTouchInputs);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseTouchInputs();
  });
}
setupTouchControls();

// ------------------------------------------------------------
// 8c. P2-2：探索彩蛋——起点 CODEPARK 石雕全部击倒时弹一次成就
// ------------------------------------------------------------
const achievementEl = document.querySelector('#achievement');
let sculptureEggFired = false;
let achievementTimer = 0;

function showAchievement(title, desc) {
  if (!achievementEl) return;
  document.querySelector('#achievementTitle').textContent = title;
  document.querySelector('#achievementDesc').textContent = desc;
  achievementEl.classList.add('is-visible');
  achievementTimer = 4.2;
  if (audio.ready) audio.playUi('switch');
}

function checkSculptureEgg() {
  if (sculptureEggFired) return;
  const letters = obstacles.filter((o) => o.isLetter);
  if (letters.length === 0 || !letters.every((o) => o.isFallen)) return;
  sculptureEggFired = true;
  showAchievement('一字不留', '起点 CODEPARK 木质招牌已全部击倒！');
}

function updateAchievement(dt) {
  if (achievementTimer <= 0) return;
  achievementTimer -= dt;
  if (achievementTimer <= 0) achievementEl?.classList.remove('is-visible');
}

// ------------------------------------------------------------
// 8d. P2-2：一键重置（R 键）——车回起点、障碍复位、彩蛋可再次触发
// ------------------------------------------------------------
function resetWorld() {
  riverDrive.reset();
  closeStationCard();
  exitShowcase();
  tracks.reset();
  speed = 0;
  slideSpeed = 0;
  heading = 0;
  steerAngle = 0;
  bounceT = -1;
  bodyHeave = heaveVelocity = lastClimb = 0;
  bodyPitch = 0; bodyPitchVel = 0; bodyRoll = 0; bodyRollVel = 0;
  body.position.y = 0;
  body.rotation.x = 0; body.rotation.z = 0;
  car.position.set(0, getTerrainHeightAt(0, 0) + (car.userData.groundLift || 0), 0);
  car.rotation.y = 0;
  applyVehicleTerrainPose(0, true);
  camHeadingLag = heading;
  desiredCameraPosition(camera.position);
  lookAtTarget.copy(car.position);
  lookAtTarget.y += ACTIVE_CAMERA_PRESET.lookHeight;
  for (const o of obstacles) {
    o.vx = 0; o.vz = 0;
    o.tiltX = 0; o.tiltZ = 0; o.tiltVelX = 0; o.tiltVelZ = 0;
    if (o.isLetter) {
      o.isFallen = false; o.fallAngle = 0; o.fallVel = 0; o.yaw = SCULPT_YAW; o.spinY = 0;
      o._dustLanded = false;
      if (o.pivot) o.pivot.rotation.x = 0;
      if (o.mesh) {
        o.mesh.position.set(o.homeX, 0, o.homeZ);
        o.mesh.rotation.y = SCULPT_YAW;
      }
      o.x = o.homeX; o.z = o.homeZ;
      o.baseX = o.homeX; o.baseZ = o.homeZ;
      syncLetterCollision(o);
    } else if (o.homeX !== undefined) {
      o.x = o.homeX; o.z = o.homeZ;
      if (o.mesh) o.mesh.position.set(o.x, o.meshY !== undefined ? o.meshY : o.minY + o.h / 2, o.z);
      syncObstacleBox(o);
    }
  }
  sculptureEggFired = false;
  achievementEl?.classList.remove('is-visible');
  achievementTimer = 0;
}

// ------------------------------------------------------------
// 9. 主循环
// ------------------------------------------------------------
const forward = new THREE.Vector3();

function updateDriving(dt) {
  if (modalOpen || freeCamera.active) return;

  readGamepad();
  const throttle = clamp(
    touchInput.throttle + padInput.throttle +
      (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0),
    -1, 1
  );
  const steerInput = clamp(
    touchInput.steer + padInput.steer +
      (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0),
    -1, 1
  );
  const brakingInput = keys.Space || touchInput.brake || padInput.brake;
  if (throttle !== 0 || steerInput !== 0 || brakingInput) {
    // 踩下驾驶输入 = 离开当前到站：时间轴打开的卡片立即收起；驶入型卡片等驶离停车框再收起。
    if (activeNodeSource === 'timeline') closeStationCard();
    exitShowcase();
  }

  impactCooldown = Math.max(0, impactCooldown - dt);

  const road=getRoadInfoAt(car.position.x,car.position.z);
  const grip=road?.onRoad ? (road.kind==='gravel' ? .88 : 1) : (spec.id==='offroad' ? .86 : .71);
  const control={throttle,turn:steerInput,brake:brakingInput,grip};
  const pose={pitch:terrainPitch,roll:terrainRoll};
  const parked=vehiclePickerOpen || !!showcaseNode;
  const beforeDrive=speed;
  impulseThisFrame.clear();
  frameImpact.score = 0;
  frameImpact.totalLoss = 0;
  treeHitThisFrame = false;
  treeHitStrength = 0;
  treeHitDirX = 0;
  treeHitDirZ = 0;
  treeHitTarget = null;
  // Integrate tyre forces more often on slow frames without multiplying
  // the cost of solving all block contacts.
  const iterations=Math.max(1,Math.ceil(dt*100/DRIVE_SUBSTEPS));
  const steps=iterations*DRIVE_SUBSTEPS;
  const subDt=dt/steps;
  let effectiveAccel=0;
  for(let step=0;step<steps;step++) {
    const motion=driveStep(speed,slideSpeed,steerAngle,drive,pose,control,subDt);
    speed=parked?0:waterDrag(motion.speed,riverDrive.wet,spec.wheelRadius,subDt);
    slideSpeed=parked?0:waterDrag(motion.slide,riverDrive.wet,spec.wheelRadius,subDt);
    steerAngle=motion.steer;
    if(!parked) heading+=motion.yaw*subDt;
    forward.set(Math.sin(heading),0,Math.cos(heading));
    const {along,across}=projectMotion(speed,slideSpeed,pose);
    car.position.x+=(forward.x*along+forward.z*across)*subDt;
    car.position.z+=(forward.z*along-forward.x*across)*subDt;
    if(dt>0) effectiveAccel=(speed-beforeDrive)/dt;
    if((step+1)%iterations===0) resolveCollisions(true);
  }

  const x = clamp(car.position.x, -LIMIT, LIMIT);
  const z = clamp(car.position.z, -LIMIT, LIMIT);
  const clampedX = x !== car.position.x;
  const clampedZ = z !== car.position.z;
  if (clampedX || clampedZ) {
    slideSpeed=0;
    car.position.set(x, getTerrainHeightAt(x, z) + (car.userData.groundLift || 0), z);
    let nx = clampedX ? (x > 0 ? -1 : 1) : 0;
    let nz = clampedZ ? (z > 0 ? -1 : 1) : 0;
    const len = Math.hypot(nx, nz) || 1;
    nx /= len; nz /= len;
    const approach = -(forward.x * speed * nx + forward.z * speed * nz);
    if (approach >= IMPACT_MIN_SPEED && impactCooldown <= 0) {
      const before = Math.abs(speed);
      speed *= 0.35;
      recordImpact(before - Math.abs(speed), 2, nx, nz, 'wall');
      impactCooldown = IMPACT_COOLDOWN;
    } else {
      speed *= 0.5;
    }
  }

  if (treeHitThisFrame) {
    const across=forward.z*treeHitDirX-forward.x*treeHitDirZ;
    if(slideSpeed*across<0) slideSpeed*=1-across*across;
    const approach = Math.max(0, -(forward.x * speed * treeHitDirX + forward.z * speed * treeHitDirZ));
    if (approach >= IMPACT_MIN_SPEED && impactCooldown <= 0) {
      applyTreeImpact();
      impactCooldown = IMPACT_COOLDOWN;
    } else if(approach>0) {
      // Glancing along a rail should preserve forward motion.
      speed-=Math.sign(speed)*approach*Math.abs(forward.x*treeHitDirX+forward.z*treeHitDirZ);
    }
  }

  applyFrameImpact();
  const previousY=car.position.y;
  applyVehicleTerrainPose(dt, false);
  updateBodySuspension(dt,effectiveAccel,dt>0 ? (car.position.y-previousY)/dt : 0);
  // 换车弹跳只作用于车壳，轮胎由独立的地形接触点定位。
  if (bounceT >= 0) {
    bounceT += dt;
    body.position.y = 0.38 * Math.exp(-6.5 * bounceT) * Math.cos(14 * bounceT) + bodyHeave;
    if (bounceT > 1.4) { bounceT = -1; body.position.y = bodyHeave; }
  }
  // 刹车 / 倒车时尾灯亮起；夜色下常态保留微光
  const braking = brakingInput || throttle < 0;
  const tailIdle = !headlightsOn ? 0.1 : (currentMood === 'night' ? 1.1 : 0.55);
  for (const lamp of taillights) lamp.material.emissiveIntensity = braking ? 2.6 : tailIdle;
  car.rotation.y = heading;
  for (const pivot of frontPivots) pivot.rotation.y = steerAngle;
  const spinDelta = (speed / spec.wheelRadius) * dt;
  for (const spinner of spinners) spinner.rotation.x += spinDelta;
  riverDrive.update(dt, speed, heading);
  if (!riverDrive.wet) updateDrivingDust(dt, throttle, clamp(Math.abs(speed) / Math.max(1, drive.maxSpeed), 0, 1), effectiveAccel, brakingInput);
  tracks.sample({
    x: car.position.x, z: car.position.z, heading, speed,
    onGrass: !riverDrive.wet && isTrackOnSoftGround(car.position.x, car.position.z, heading), wheelOffsets: spec.wheelOffsets,
    groundYAt: getTerrainHeightAt
  });
}

function animate(dt) {
  if (atlas.open) return;
  frameDt = dt;
  updateDriving(dt);
  updateBlocks(dt);
  updateFallenLetters(dt, obstacles); // 每帧 Box3.setFromObject 刷新真实碰撞盒
  updateLetterLandingDust();
  checkSculptureEgg();
  updateAchievement(dt);
  dust.update(dt);
  tracks.update(dt);
  updateTrees(dt);
  if (freeCamera.active) freeCamera.update(dt);
  else updateNodeProximity(dt);

  if (freeCamera.active) camera.clearViewOffset();
  else updateCamera(dt);
  garage?.trackCar(car.position, showcaseView?.garage ? 1 - showcaseBlend : 1);
  updateShowcases(camera.position,scene.fog.far);
  if (garageModelRoot) garageModelRoot.visible = camera.position.distanceTo(garageModelRoot.position) < scene.fog.far + 24;
  const focusPos = freeCamera.active ? freeCamera.position : car.position;
  const {along,across}=projectMotion(speed,slideSpeed,{pitch:terrainPitch,roll:terrainRoll});
  if (freeCamera.active) updateWorld(focusPos, 0, 0);
  else updateWorld(focusPos, forward.x*along+forward.z*across, forward.z*along-forward.x*across);
  updateMeadow(camera.position, focusPos);
  updateWoodland(focusPos);
  updateTreeFocus(focusPos,camera);
  updateAudio();
  // 所有移动/转向/碰撞修正都已完成：先把 car 整棵子树（含车底 AO 与四轮暗斑）
  // 的世界矩阵一次性刷到最新，再同步平行光。阴影贴片与车轮共用同一帧矩阵，
  // 不存在跨帧 lerp，也不存在"车先动、影子后动"的 1 帧延迟。
  updateAtmosphere(dt, reduceMotionQuery?.matches);
  updateDecor?.();
  updateWildlife(focusPos, renderer.domElement.height);
  updateNightLights();
  if (postfx) postfx.begin();
  car.updateMatrixWorld(true);
  updateSunShadow();
  updateStylize(sun, dt);
  updateHud(dt);
  renderer.render(scene, camera);
  if (postfx) postfx.end();
}

window.addEventListener('resize', () => {
  if (showcaseNode === GARAGE_SPOT) frameGarage();
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (postfx) postfx.setSize(renderer.domElement.width, renderer.domElement.height);
});

// 统一落入傍晚品牌预设，再开始主循环。
applyMood('sunset');

startFrameLoop(animate, clearDriveInputs);

requestAnimationFrame(() => {
  document.querySelector('#loading')?.classList.add('is-hidden');
});
