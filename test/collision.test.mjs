// 静态树 + 动态障碍 + 石雕字母碰撞回归测试
// 直接从真实源码提取函数（main.js / env.js / statues.js），在最小 THREE mock 上运行
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (name) => fs.readFileSync(path.join(__dirname, '..', 'src', name), 'utf8');
const files = {
  main: read('main.js'),
  env: read('env.js'),
  statues: read('statues.js')
};

function extractBlock(src, startIdx) {
  let depth = 0, inStr = null, lineC = false, blockC = false;
  for (let i = startIdx; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (lineC) { if (c === '\n') lineC = false; continue; }
    if (blockC) { if (c === '*' && n === '/') { blockC = false; i++; } continue; }
    if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === '/' && n === '/') { lineC = true; i++; continue; }
    if (c === '/' && n === '*') { blockC = true; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(startIdx, i + 1); }
  }
  throw new Error('Unbalanced braces');
}

function extractFunction(name) {
  for (const src of Object.values(files)) {
    const m = new RegExp(`\\bfunction\\s+${name}\\s*\\(`).exec(src);
    if (!m) continue;
    const b = src.indexOf('{', m.index);
    return src.slice(m.index, b) + extractBlock(src, b);
  }
  throw new Error(`missing function: ${name}`);
}

function extractBetween(key, startMarker, endMarker) {
  const i = key.indexOf(startMarker);
  const j = key.indexOf(endMarker, i + startMarker.length);
  if (i < 0 || j < 0) throw new Error(`missing range: ${startMarker} .. ${endMarker}`);
  return key.slice(i, j);
}

const constBlock = extractBetween(files.main, 'let CAR_MASS = 35;', 'let impulseThisFrame = new Set();');
const frameBlock = extractBetween(files.main, 'const frameImpact = {', '};') + '};';

const funcs = [
  // env.js
  'createTree', 'updateTrees',
  // statues.js
  'knockDownLetter', 'syncLetterCollision', 'updateFallenLetters', 'letterOBB',
  // main.js
  'registerStaticPedestal', 'registerStaticBox', 'syncObstacleBox', 'moveObstacle',
  'circleBoxPenetration', 'circleObbPenetration', 'circleCirclePenetration',
  'resolveCarTrees', 'resolveCarStaticBoxes', 'resolveBlockTrees', 'resolveBlockStaticBoxes',
  'applyTreeImpact',
  'applyWobble', 'recordImpact', 'applyFrameImpact', 'getCarCircleCenters',
  'resolveCarObstacle', 'resolveCarCollisions', 'resolveBlockPairs', 'resolveCollisions'
].map(extractFunction).join('\n\n');

// ---------- 最小 mock ----------
const mocks = `
class V3 {
  constructor(x=0,y=0,z=0){ this.x=x; this.y=y; this.z=z; }
  set(x,y,z){ this.x=x; this.y=y; this.z=z; return this; }
}
class Obj3D {
  constructor(){ this.children=[]; this.position=new V3(); this.rotation={x:0,y:0,z:0};
    this.scale=new V3(1,1,1); this.scale.setScalar=function(s){ this.x=s; this.y=s; this.z=s; return this; };
    this.userData={}; }
  add(...c){ this.children.push(...c); }
  updateMatrixWorld(){}
}
class FakeMesh extends Obj3D {
  constructor(g,m){ super(); this.geometry=g; this.material=m; }
}
const THREE = {
  Vector3: V3,
  Box3: class {
    constructor(){ this.min=new V3(); this.max=new V3(); }
    setFromObject(obj){
      const b = (obj.userData && obj.userData.bounds) ? obj.userData.bounds() : null;
      if (!b) return this;
      this.min.set(b.minX,b.minY,b.minZ);
      this.max.set(b.maxX,b.maxY,b.maxZ);
      return this;
    }
  },
  Group: Obj3D, Mesh: FakeMesh,
  CylinderGeometry: class {}, ConeGeometry: class {}, MeshStandardMaterial: class {}
};
const scene = { add(){} };
const GROUND_SIZE = 180;
const LIMIT = GROUND_SIZE / 2 - 2.5;
const trees = [];
const nearbyTrees = () => trees;
const obstacles = [];
const staticBoxes = [];
const nearbyBoxes = () => staticBoxes;
const lampPosts = [];
const car = { position: { x:0, y:0, z:0 } };
const forward = new THREE.Vector3(0,0,1);
let speed = 0, heading = 0;
const clamp = (v,min,max) => Math.min(Math.max(v,min),max);
let cameraShakeAmp=0, cameraShakeDirX=0, cameraShakeDirZ=0, cameraShakeTime=0;
let bodyPitch=0, bodyPitchVel=0, bodyRoll=0, bodyRollVel=0;
let treeHitThisFrame=false, treeHitStrength=0, treeHitDirX=0, treeHitDirZ=0, treeHitTarget=null;
let impulseThisFrame = new Set();
const LETTER_FALL_GRAVITY = 8.5;
const LETTER_KNOCK_MIN = 0.8;
`;

const exportLine = `
globalThis.__api = {
  trees, obstacles, staticBoxes, lampPosts, car, forward, frameImpact, impulseThisFrame, THREE, Box3: THREE.Box3,
  get speed(){return speed;}, set speed(v){speed=v;},
  get heading(){return heading;}, set heading(v){heading=v;},
  get treeHitThisFrame(){return treeHitThisFrame;}, set treeHitThisFrame(v){treeHitThisFrame=v;},
  get treeHitStrength(){return treeHitStrength;}, set treeHitStrength(v){treeHitStrength=v;},
  get treeHitDirX(){return treeHitDirX;}, set treeHitDirX(v){treeHitDirX=v;},
  get treeHitDirZ(){return treeHitDirZ;}, set treeHitDirZ(v){treeHitDirZ=v;},
  get treeHitTarget(){return treeHitTarget;}, set treeHitTarget(v){treeHitTarget=v;},
  CAR_MASS, CAR_RADIUS, CAR_CIRCLE_OFFSET, COLLISION_ITERATIONS,
  TREE_SPEED_SCALE, TREE_BLOCK_RESTITUTION, SHAKE_SCORE_THRESHOLD, SHAKE_MAX, SHAKE_DURATION,
  createTree, updateTrees, registerStaticPedestal, registerStaticBox, syncObstacleBox, moveObstacle,
  circleBoxPenetration, circleObbPenetration, circleCirclePenetration, resolveCarTrees, resolveCarStaticBoxes,
  resolveBlockTrees, resolveBlockStaticBoxes,
  applyTreeImpact, applyWobble, recordImpact, applyFrameImpact, getCarCircleCenters,
  knockDownLetter, syncLetterCollision, updateFallenLetters, letterOBB,
  resolveCarObstacle, resolveCarCollisions, resolveBlockPairs, resolveCollisions
};
`;

(0, eval)(mocks + '\n' + constBlock + '\n' + frameBlock + '\n' + funcs + '\n' + exportLine);
const api = globalThis.__api;

const results = [];
let pass = 0, fail = 0;
function test(name, fn) {
  try { fn(); results.push(`PASS  ${name}`); pass++; }
  catch (e) { results.push(`FAIL  ${name} :: ${e.message}`); fail++; }
}
function assert(cond, msg) { if (!cond) throw new Error(msg || 'assertion failed'); }
function approx(a, b, eps = 1e-6) { return Math.abs(a - b) <= eps; }
function mkBox() { return new api.Box3(); }
function mkObstacle(x, z, w, h, d, vx = 0, vz = 0, mass = 3) {
  const o = { x, z, w, h, d, minY: 0, maxY: h, vx, vz, mass,
    tiltX: 0, tiltZ: 0, tiltVelX: 0, tiltVelZ: 0, box: mkBox() };
  api.syncObstacleBox(o);
  return o;
}

// mock 的几何投影：模拟 Box3.setFromObject 从真实 Mesh 读出的世界 AABB
function letterBounds(o) {
  const T = o.depth, H = o.letterH, W = o.letterW;
  const sin = Math.sin(o.fallAngle || 0);
  const cos = Math.cos(o.fallAngle || 0);
  const zc = T / 2 + (H * sin - T * cos) / 2;
  const localD = H * sin + T * cos;
  const yaw = o.yaw || 0;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const w = 2 * (Math.abs(W / 2 * c) + Math.abs(localD / 2 * s));
  const d = 2 * (Math.abs(W / 2 * s) + Math.abs(localD / 2 * c));
  const cx = o.baseX + zc * s;
  const cz = o.baseZ + zc * c;
  const h = Math.max(0.02, H * cos + T * sin);
  return { minX: cx - w / 2, maxX: cx + w / 2, minY: 0, maxY: h,
    minZ: cz - d / 2, maxZ: cz + d / 2 };
}

function mkLetter(x, z) {
  const o = mkObstacle(x, z, 2.44, 3.36, 0.66, 0, 0, 18);
  const mesh = new api.THREE.Group();
  mesh.position.set(x, 0, z);
  Object.assign(o, {
    mesh, pivot: new api.THREE.Group(), isLetter: true, meshY: 0,
    baseW: 2.44, baseH: 3.36, baseD: 0.66,
    letterW: 2.44, letterH: 3.36, depth: 0.66,
    baseX: x, baseZ: z, yaw: 0,
    isFallen: false, fallAngle: 0, fallVel: 0,
    fallDirX: 0, fallDirZ: 0, spinY: 0,
    homeX: x, homeZ: z,
    shadow: { position: { x, z }, material: { opacity: 0.26 }, scale: { setScalar() {} } },
    shadowBase: 0.26
  });
  mesh.userData.bounds = () => letterBounds(o);
  api.syncLetterCollision(o);
  return o;
}

// ---------- 1. createTree ----------
test('createTree registers x/z/radius/pivot in trees[]', () => {
  api.trees.length = 0;
  api.createTree(3, -4, 1.2, 0x5fae72);
  const t = api.trees[api.trees.length - 1];
  assert(api.trees.length === 1, 'tree pushed');
  assert(t.x === 3 && t.z === -4, 'tree x/z stored');
  assert(approx(t.radius, 0.28 * 1.2 + 0.1), 'radius slightly larger than trunk');
  assert(t.pivot && t.pivot.rotation && approx(t.pivot.position.y, 1.35), 'crown pivot at trunk top');
  assert(t.swayX === 0 && t.swayZ === 0 && t.swayVelX === 0 && t.swayVelZ === 0, 'sway initially zero');
});

// ---------- 2. 圆圆穿透 ----------
test('circleCirclePenetration: disjoint / normal / coincident', () => {
  assert(api.circleCirclePenetration(0, 0, 1, 5, 0, 1) === null);
  assert(api.circleCirclePenetration(0, 0, 1, 2, 0, 1) === null, 'touching = no penetration');
  const h = api.circleCirclePenetration(1.5, 0, 1, 0, 0, 1);
  assert(h && approx(h.nx, 1) && approx(h.nz, 0) && approx(h.overlap, 0.5));
  const c = api.circleCirclePenetration(0, 0, 1, 0, 0, 1);
  assert(c && c.nx === 1 && c.nz === 0 && approx(c.overlap, 2));
});

// ---------- 3. 车 vs 树 ----------
test('car double-circle vs tree: car pushed 100%, tree fixed', () => {
  api.trees.length = 0;
  api.createTree(0, 0, 1);
  const t = api.trees[0];
  api.car.position.x = 0; api.car.position.z = 1.6; api.heading = 0;
  const before = api.car.position.z;
  api.resolveCarTrees();
  assert(api.car.position.z > before, 'car pushed away');
  assert(t.x === 0 && t.z === 0, 'tree never moves');
  assert(api.treeHitThisFrame && api.treeHitTarget === t, 'hit recorded');
});

test('car vs tree: tangential coordinate unchanged', () => {
  api.trees.length = 0;
  api.createTree(0, 0, 1);
  api.car.position.x = 1.0; api.car.position.z = 0; api.heading = Math.PI / 2;
  const z0 = api.car.position.z;
  api.resolveCarTrees();
  assert(approx(api.car.position.z, z0, 1e-9), 'tangential z unchanged');
  assert(api.car.position.x > 1.0, 'pushed along +x');
});

// ---------- 4. 积木 vs 树 ----------
test('block vs tree: pushed away and velocity reflected', () => {
  api.trees.length = 0; api.obstacles.length = 0;
  api.createTree(0, 0, 1);
  const o = mkObstacle(0.4, 0, 1, 1, 1, -5, 0, 3);
  api.obstacles.push(o);
  api.resolveBlockTrees();
  assert(o.x > 0.4 && o.vx > 0, 'block pushed and reflected');
  assert(api.trees[0].x === 0 && api.trees[0].z === 0, 'tree fixed');
});

// ---------- 5. 撞树结算 ----------
test('applyTreeImpact: head-on heavy loss, wall-like score', () => {
  api.trees.length = 0;
  api.createTree(2, 2, 1);
  const t = api.trees[0];
  api.speed = 10;
  api.treeHitThisFrame = true; api.treeHitStrength = 0.5;
  api.treeHitDirX = 0; api.treeHitDirZ = -1; api.treeHitTarget = t;
  api.frameImpact.score = 0; api.frameImpact.totalLoss = 0;
  api.applyTreeImpact();
  assert(approx(api.speed, 10 * api.TREE_SPEED_SCALE), 'speed scaled');
  assert(approx(api.frameImpact.totalLoss, 10 - api.speed), 'real loss');
  assert(approx(api.frameImpact.score, (10 - api.speed) * 2), 'mass factor 2');
  assert(Math.abs(t.swayVelX) > 0 || Math.abs(t.swayVelZ) > 0, 'crown sway kick');
});

test('applyTreeImpact: tangential scrape keeps 90% speed', () => {
  api.trees.length = 0;
  api.createTree(0, 0, 1);
  api.speed = 10;
  api.treeHitThisFrame = true; api.treeHitStrength = 0.1;
  api.treeHitDirX = -1; api.treeHitDirZ = 0; api.treeHitTarget = api.trees[0];
  api.frameImpact.score = 0; api.frameImpact.totalLoss = 0;
  api.heading = 0; api.forward.set(0, 0, 1);
  api.applyTreeImpact();
  assert(approx(api.speed, 9), 'keeps 90%');
  assert(api.frameImpact.score < api.SHAKE_SCORE_THRESHOLD, 'no strong shake');
});

test('updateTrees: crown sway decays, trunk fixed', () => {
  const t = api.trees[0];
  const x0 = t.x, z0 = t.z;
  t.swayX = 0.08; t.swayZ = -0.08; t.swayVelX = 0; t.swayVelZ = 0;
  for (let i = 0; i < 180; i++) api.updateTrees(1 / 60);
  assert(approx(t.swayX, 0, 1e-3) && approx(t.swayZ, 0, 1e-3), 'sway decayed');
  assert(approx(t.pivot.rotation.x, 0, 1e-3), 'pivot restored');
  assert(t.x === x0 && t.z === z0, 'trunk fixed');
});

// ---------- 6. 静态立柱 ----------
test('registerStaticPedestal: fixed circle blocks car and blocks', () => {
  api.trees.length = 0; api.obstacles.length = 0;
  api.registerStaticPedestal(0, 0, 0.24, 'signpost');
  const p = api.trees[0];
  assert(p.kind === 'signpost' && p.pivot === null && approx(p.radius, 0.24), 'post registered');
  api.car.position.x = 0; api.car.position.z = 1.0; api.heading = 0;
  api.resolveCarTrees();
  assert(api.car.position.z > 1.0 && p.x === 0 && p.z === 0, 'car pushed, post fixed');
  const o = mkObstacle(0.3, 0, 1, 1, 1, -4, 0, 3);
  api.obstacles.push(o);
  api.resolveBlockTrees();
  assert(o.x > 0.3, 'block pushed');
  api.updateTrees(1 / 60); // 无 pivot 的立柱应被跳过
});

test('streetlight posts block car and blocks in their own array', () => {
  api.trees.length = 0; api.obstacles.length = 0; api.lampPosts.length = 0;
  api.lampPosts.push({ x: 0, z: 0, radius: 0.24, kind: 'streetlight' });
  api.car.position.x = 0; api.car.position.z = 1.0; api.heading = 0;
  api.resolveCarTrees();
  assert(api.car.position.z > 1.0 && api.trees.length === 0, 'car pushed, trees[] untouched');
  const o = mkObstacle(0.3, 0, 1, 1, 1, -4, 0, 3);
  api.obstacles.push(o);
  api.resolveBlockTrees();
  assert(o.x > 0.3, 'block pushed by lamp post');
  api.lampPosts.length = 0;
});

// ---------- 7. 5 轮碰撞集成 ----------
test('resolveCollisions: 5 iterations include tree separation', () => {
  assert(api.COLLISION_ITERATIONS === 5, 'iterations raised to 5');
  api.trees.length = 0; api.obstacles.length = 0;
  api.createTree(0, 0, 1);
  api.car.position.x = 0; api.car.position.z = 1.6; api.heading = 0; api.speed = 0;
  api.impulseThisFrame.clear();
  api.frameImpact.score = 0; api.frameImpact.totalLoss = 0;
  api.treeHitThisFrame = false; api.treeHitStrength = 0; api.treeHitTarget = null;
  api.resolveCollisions(true);
  assert(api.car.position.z > 1.6, 'car separated');
  assert(api.trees[0].x === 0 && api.trees[0].z === 0, 'tree fixed');
});

// ---------- 8. 圆-AABB / 冲量去重 ----------
test('circleBoxPenetration: outside null, inside valid', () => {
  const box = mkObstacle(1, 0, 2, 1, 2).box;
  assert(api.circleBoxPenetration(-2, 0, 0.5, box) === null);
  assert(api.circleBoxPenetration(0, 0, 0.6, box).overlap > 0);
});

test('impulse dedup: one impulse per block per frame', () => {
  api.trees.length = 0; api.obstacles.length = 0;
  const o = mkObstacle(0, 1.4, 1, 1, 1, 0, 0, 2);
  api.obstacles.push(o);
  api.car.position.x = 0; api.car.position.z = 0; api.heading = 0;
  api.speed = 8; api.forward.set(0, 0, 1);
  api.impulseThisFrame.clear();
  api.resolveCarObstacle(o, true);
  assert(api.impulseThisFrame.has(o), 'marked');
  const vx = o.vx, vz = o.vz;
  api.resolveCarObstacle(o, true);
  assert(o.vx === vx && o.vz === vz, 'no second impulse');
});

// ---------- 9. 字母：Box3 真实包围盒同步 ----------
test('syncLetterCollision: reads real Box3.setFromObject result', () => {
  const letter = mkLetter(4, 5);
  letter.yaw = 0;
  letter.fallAngle = Math.PI / 2;
  api.syncLetterCollision(letter);
  const b = letterBounds(letter);
  assert(approx(letter.x, (b.minX + b.maxX) / 2), 'center x from Box3');
  assert(approx(letter.z, (b.minZ + b.maxZ) / 2), 'center z from Box3');
  assert(approx(letter.w, b.maxX - b.minX), 'width from Box3');
  assert(approx(letter.d, b.maxZ - b.minZ), 'depth from Box3');
  assert(approx(letter.maxY, b.maxY), 'height from Box3');
});

test('moveObstacle: letter visual mesh and AABB move together', () => {
  const letter = mkLetter(2, 3);
  api.obstacles.length = 0; api.obstacles.push(letter);
  api.moveObstacle(letter, 1.5, -0.75);
  assert(approx(letter.mesh.position.x, 3.5) && approx(letter.mesh.position.z, 2.25), 'mesh moved');
  assert(approx(letter.baseX, 3.5) && approx(letter.baseZ, 2.25), 'visual base synced');
  const b = letterBounds(letter);
  assert(approx(letter.x, (b.minX + b.maxX) / 2), 'AABB recentered');
});

test('letter: weak contact ignored, plain block never knocked down', () => {
  const plain = mkObstacle(0, 0, 1, 1, 1);
  api.knockDownLetter(plain, 1, 0, 9);
  assert(!plain.isFallen, 'plain block stands');
  const letter = mkLetter(0, 0);
  api.knockDownLetter(letter, 1, 0, 0.2);
  assert(!letter.isFallen, 'weak contact ignored');
});

test('letter: knockdown rotates to 90deg and stays lying flat', () => {
  api.obstacles.length = 0;
  const letter = mkLetter(3, 4);
  api.obstacles.push(letter);
  api.knockDownLetter(letter, -1, 0, 6);
  assert(letter.isFallen && approx(letter.fallDirX, -1), 'fall direction from impact');
  assert(letter.fallVel > 0 && approx(letter.mesh.rotation.y, letter.yaw), 'yaw applied to mesh');
  for (let i = 0; i < 180; i++) api.updateFallenLetters(1 / 60, api.obstacles);
  assert(approx(letter.fallAngle, Math.PI / 2, 1e-6), 'settled flat');
  assert(approx(letter.pivot.rotation.x, Math.PI / 2, 1e-6), 'pivot rotated');
  assert(letter.w > letter.baseW && letter.d > letter.baseD, 'fallen AABB extended');
  assert(letter.maxY < letter.baseH, 'letter is low');
});

test('letter: AABB covers true projection at every fall angle', () => {
  api.obstacles.length = 0;
  const letter = mkLetter(5, 6);
  api.obstacles.push(letter);
  letter.isFallen = true; letter.yaw = 0;
  for (let k = 0; k <= 10; k++) {
    letter.fallAngle = (Math.PI / 2) * (k / 10);
    letter.pivot.rotation.x = letter.fallAngle;
    api.syncLetterCollision(letter);
    const b = letterBounds(letter);
    assert(approx(letter.w, b.maxX - b.minX), `width matches at step ${k}`);
    assert(approx(letter.z + letter.d / 2, b.maxZ), `far edge matches at step ${k}`);
  }
});

test('letter: shadow follows and fades after being pushed away', () => {
  api.obstacles.length = 0;
  const letter = mkLetter(2, 5);
  api.obstacles.push(letter);
  api.knockDownLetter(letter, 0, 1, 5);
  letter.yaw = 0;
  letter.baseX = 8; letter.baseZ = 11;
  for (let i = 0; i < 180; i++) api.updateFallenLetters(1 / 60, api.obstacles);
  assert(approx(letter.shadow.position.x, letter.x) && approx(letter.shadow.position.z, letter.z),
    'shadow follows AABB center');
  assert(letter.z > 12, 'collision center advanced');
  assert(letter.shadow.material.opacity < 0.05, 'shadow faded');
});

test('car hit knocks letter down and pushes it away', () => {
  api.trees.length = 0; api.obstacles.length = 0;
  const letter = mkLetter(0, 1.4);
  api.obstacles.push(letter);
  api.car.position.x = 0; api.car.position.y = 0; api.car.position.z = 0;
  api.heading = 0; api.speed = 8; api.forward.set(0, 0, 1);
  api.impulseThisFrame.clear();
  api.resolveCarObstacle(letter, true);
  assert(letter.isFallen && letter.vz > 0 && letter.fallDirZ > 0, 'knocked and pushed forward');
});

test('standing vs fallen letters separated after 5 iterations', () => {
  api.trees.length = 0; api.obstacles.length = 0;
  const a = mkLetter(0, 0);
  const b = mkLetter(0, 0);
  b.yaw = Math.PI / 2;
  b.fallAngle = Math.PI / 2;
  b.isFallen = true;
  api.syncLetterCollision(b);
  api.obstacles.push(a, b);
  for (let k = 0; k < 12; k++) api.resolveBlockPairs();
  const ox = (a.w + b.w) / 2 - Math.abs(a.x - b.x);
  const oz = (a.d + b.d) / 2 - Math.abs(a.z - b.z);
  assert(ox <= 0 || oz <= 0, 'no standing/fallen overlap remains');
});

// ---------- 10. 展板整块静态 AABB ----------
test('registerStaticBox: full-width showcase AABB registered', () => {
  api.staticBoxes.length = 0;
  api.registerStaticBox(-3.65, 5.19, 3.65, 5.73, 'showcase');
  const b = api.staticBoxes[0];
  assert(b.kind === 'showcase' && b.minX === -3.65 && b.maxX === 3.65, 'spans full board width');
  assert(b.box.min.x === b.minX && b.box.max.z === b.maxZ, 'AABB view matches');
});

test('static showcase AABB blocks car at board center (no middle pass-through)', () => {
  api.staticBoxes.length = 0; api.obstacles.length = 0; api.trees.length = 0;
  api.registerStaticBox(-3.65, 5.19, 3.65, 5.73, 'showcase');
  api.car.position.x = 0; api.car.position.z = 4.4; api.heading = 0; api.speed = 0;
  api.treeHitThisFrame = false; api.treeHitStrength = 0; api.treeHitTarget = null;
  for (let k = 0; k < 10; k++) api.resolveCollisions(false);
  const b = api.staticBoxes[0];
  for (const c of api.getCarCircleCenters()) {
    const hit = api.circleBoxPenetration(c.x, c.z, api.CAR_RADIUS, b.box);
    assert(!hit || hit.overlap < 1e-5, 'neither car circle remains inside the board');
  }
  assert(api.car.position.z < 5.19, 'car stays in front of board');
});

test('static showcase AABB blocks thrown blocks and letters', () => {
  api.staticBoxes.length = 0; api.obstacles.length = 0;
  api.registerStaticBox(-3.65, 5.19, 3.65, 5.73, 'showcase');
  const block = mkObstacle(0.2, 5.45, 0.8, 0.8, 0.8, 0, 4, 3);
  const letter = mkLetter(-0.4, 5.5);
  letter.vz = 3;
  api.obstacles.push(block, letter);
  api.resolveBlockStaticBoxes();
  for (const o of [block, letter]) {
    const outside = o.z + o.d / 2 <= 5.19 + 1e-6 || o.z - o.d / 2 >= 5.73 - 1e-6;
    assert(outside, 'dynamic obstacle pushed outside board AABB');
  }
  assert(block.vz <= 0, 'velocity reflected off static board');
});

// ---------- 11. 字母 2D OBB：无空气角 / 世界法线 / 倒地中心对齐 ----------
test('letterOBB: standing OBB matches true width x depth', () => {
  const letter = mkLetter(2, 3);
  letter.glyph = 'A'; letter.obbTight = 1;
  const obb = api.letterOBB(letter);
  assert(approx(obb.hw, letter.baseW / 2), 'standing half width');
  assert(approx(obb.hd, letter.baseD / 2), 'standing half depth');
  assert(approx(obb.cx, 2) && approx(obb.cz, 3), 'center at base for standing letter');
});

test('letterOBB: fallen center aligns with Box3 AABB center', () => {
  const letter = mkLetter(5, 6);
  letter.yaw = Math.PI / 3;
  letter.fallAngle = Math.PI / 2;
  api.syncLetterCollision(letter);
  const obb = api.letterOBB(letter);
  assert(approx(obb.cx, letter.x, 1e-5), 'OBB x equals geometry center x');
  assert(approx(obb.cz, letter.z, 1e-5), 'OBB z equals geometry center z');
  assert(approx(obb.hd * 2, letter.baseH, 1e-5), 'fallen depth equals letter height');
});

test('letterOBB: round glyph tightens OBB to 0.92', () => {
  const letter = mkLetter(0, 0);
  const square = api.letterOBB(Object.assign(letter, { obbTight: 1 }));
  const round = api.letterOBB(Object.assign(letter, { obbTight: 0.92 }));
  assert(approx(round.hw / square.hw, 0.92), 'round half width tightened');
  assert(approx(round.hd / square.hd, 0.92), 'round half depth tightened');
});

test('circleObbPenetration: no phantom air corner behind rotated letter', () => {
  // 字母倒地 yaw=45°：OBB 是细长矩形；AABB 四角会凭空多出一大块空气区。
  // 取一个位于 AABB 角内、但明显在 OBB 之外的点，应判定为不碰撞。
  const obb = { cx: 0, cz: 0, c: Math.cos(Math.PI / 4), s: Math.sin(Math.PI / 4), hw: 3, hd: 0.3 };
  const aabbHalf = obb.hw * obb.c + obb.hd * obb.s;
  const cornerX = aabbHalf - 0.05;
  const cornerZ = aabbHalf - 0.05;
  // 该点投影到 OBB 局部：lz = dx*s + dz*c 必然远超 hd
  const lz = cornerX * obb.s + cornerZ * obb.c;
  assert(lz > obb.hd + 1, 'test point really sits in the AABB air corner');
  assert(api.circleObbPenetration(cornerX, cornerZ, 0.5, obb) === null,
    'rotated OBB must not collide in the AABB air corner');
});

test('circleObbPenetration: real edge contact rotates normal back to world', () => {
  const yaw = Math.PI / 2;
  const obb = { cx: 1, cz: 2, c: Math.cos(yaw), s: Math.sin(yaw), hw: 1, hd: 0.4 };
  // 世界 +x 方向距中心 0.8：局部 z=0.8，超出 hd=0.4 由 0.4，半径 0.5 → 穿透 0.1，
  // 局部法线 +z 经 yaw=90° 转回世界 +x；对障碍施加 -normal 即推向 -x。
  const hit = api.circleObbPenetration(1.8, 2, 0.5, obb);
  assert(hit !== null, 'real edge contact detected');
  assert(hit.nx > 0.9 && Math.abs(hit.nz) < 0.01, 'normal rotated back to world +x');
  assert(approx(hit.overlap, 0.1), 'overlap equals radius minus gap');
});

test('car vs rotated letter uses OBB, not fat AABB', () => {
  api.trees.length = 0; api.obstacles.length = 0;
  const letter = mkLetter(0, 0);
  letter.baseW = 5;              // 宽而薄的站立字母，45° 时 AABB 空气角明显
  letter.letterW = 5;
  letter.yaw = Math.PI / 4;
  letter.fallAngle = 0;
  api.syncLetterCollision(letter);
  api.obstacles.push(letter);
  const x0 = letter.x, z0 = letter.z;
  api.heading = 0;
  // 车圆落在 AABB 角内、但远离真实 OBB：轴对齐盒会误撞，OBB 应放过
  const obb = api.letterOBB(letter);
  const aabbHalf = obb.hw * obb.c + obb.hd * obb.s;
  api.car.position.x = x0 + aabbHalf - 0.1;
  api.car.position.z = z0 + aabbHalf - 0.1;
  const beforeX = api.car.position.x;
  const beforeZ = api.car.position.z;
  api.resolveCarObstacle(letter, false);
  assert(approx(api.car.position.x, beforeX, 1e-9) && approx(api.car.position.z, beforeZ, 1e-9),
    'car not pushed by phantom air corner');
  assert(approx(letter.x, x0, 1e-9) && approx(letter.z, z0, 1e-9), 'letter stays put');
});

const summary = `\n===== ${pass} PASS / ${fail} FAIL =====`;
const out = results.concat(summary).join('\n') + '\n';
fs.writeFileSync(path.join(__dirname, 'result.txt'), out, 'utf8');
console.log(out);
if (fail > 0) process.exitCode = 1;
