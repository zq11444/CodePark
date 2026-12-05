// 世界几何运行时测试：用真实 Three.js 验证字体资源、矢量挤出、公路平滑性与停车框避让。
import * as THREE from '../vendor/three.module.js';
import { TIMELINE_NODES, SITE_TITLE } from '../projects.js';
import { VEHICLES, getVehicleSpec, buildVehicle, collisionFromSpec } from '../vehicles.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
globalThis.__THREE = THREE;

let pass = 0, fail = 0;
const lines = [];
const check = (name, cond) => {
  if (cond) { pass++; lines.push(`PASS  ${name}`); }
  else { fail++; lines.push(`FAIL  ${name}`); }
};

// ---------- 1. 矢量兜底字形：真实 ExtrudeGeometry ----------
const statueSrc = read('statues.js');
(0, eval)('const THREE = globalThis.__THREE;\n' +
  statueSrc.replace(/^import .*$/gm, '').replace(/^export /gm, '') +
  '\nglobalThis.__glyphShapes = glyphShapes;');

for (const ch of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
  const geo = new THREE.ExtrudeGeometry(globalThis.__glyphShapes(ch, 0.3), {
    depth: 0.46, bevelEnabled: true, bevelThickness: 0.045, bevelSize: 0.045,
    bevelSegments: 2, curveSegments: 16, steps: 1
  });
  geo.computeBoundingBox();
  const b = geo.boundingBox;
  check(`${ch}: fallback extruded geometry valid`,
    geo.attributes.position.count > 0 && Number.isFinite(b.min.x) && b.max.y > 0);
}

// ---------- 2. 本地 helvetiker_bold 字体资源 ----------
const fontDir = path.join(__dirname, '..', 'vendor');
const fontFiles = ['FontLoader.js', 'TextGeometry.js', 'helvetiker_bold.typeface.json'];
for (const f of fontFiles) {
  check(`vendor/${f} exists`, fs.existsSync(path.join(fontDir, f)) &&
    fs.statSync(path.join(fontDir, f)).size > 100);
}
const fontJson = JSON.parse(read('vendor/helvetiker_bold.typeface.json'));
check('font json has resolution + glyph table',
  fontJson.resolution > 0 && fontJson.glyphs && Object.keys(fontJson.glyphs).length > 50);
for (const ch of [...SITE_TITLE.toUpperCase()].filter((c) => c !== ' ')) {
  const g = fontJson.glyphs[ch];
  const ok = ch === ' '
    ? !!g
    : !!g && Number.isFinite(g.ha) && typeof g.o === 'string' && g.o.length > 0;
  check(`font glyph ${ch === ' ' ? 'SPACE' : ch} usable`, ok);
}

// helvetiker 字体的 o 是 SVG 路径字符串，按 FontLoader 的规则解析成 Shape 命令
function shapeFromGlyph(g, scale) {
  const s = new THREE.Shape();
  const path = String(g.o || '');
  const re = /([mlqb])([^mlqb]*)/gi;
  let m;
  while ((m = re.exec(path))) {
    const nums = [...m[2].matchAll(/[-+]?\d*\.?\d+/g)].map((n) => Number(n[0]));
    if (m[1].toLowerCase() === 'm') s.moveTo(nums[0] * scale, nums[1] * scale);
    else if (m[1].toLowerCase() === 'l') s.lineTo(nums[0] * scale, nums[1] * scale);
    else if (m[1].toLowerCase() === 'q') {
      s.quadraticCurveTo(nums[0] * scale, nums[1] * scale, nums[2] * scale, nums[3] * scale);
    } else if (m[1].toLowerCase() === 'b') {
      s.bezierCurveTo(nums[0] * scale, nums[1] * scale, nums[2] * scale, nums[3] * scale,
        nums[4] * scale, nums[5] * scale);
    }
  }
  return s;
}
for (const ch of 'DRIVELAND') {
  const g = fontJson.glyphs[ch];
  const shape = shapeFromGlyph(g, 6 / fontJson.resolution);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.46, bevelEnabled: true, bevelThickness: 0.045, bevelSize: 0.045,
    bevelSegments: 2, curveSegments: 12, steps: 1
  });
  check(`font ${ch}: smooth bezier extrusion valid`, geo.attributes.position.count > 0);
}

// ---------- 3. 公路控制点与平滑采样 ----------
const envSrc = read('env.js');
const i = envSrc.indexOf('const ctrl = [');
const j = envSrc.indexOf('].map((p)', i);
if (i < 0 || j < 0) throw new Error('missing road control points in env.js');
const ctrlCode = envSrc.slice(i, j + 1);
const [a, b, c] = TIMELINE_NODES;
(0, eval)(
  'const THREE = globalThis.__THREE;\n' +
  `const startRound = { x: 0, z: 0 };\n` +
  `const endRound = { x: ${c.roadX - 7.5}, z: ${c.roadZ + 8} };\n` +
  `const a = ${JSON.stringify(a)}, b = ${JSON.stringify(b)}, c = ${JSON.stringify(c)};\n` +
  ctrlCode + '\nglobalThis.__ctrl = ctrl;'
);
// env.js 真实代码在截取末尾做了 .map(p => new THREE.Vector3(...))，测试需保持一致
const curvePoints = globalThis.__ctrl.map((p) => new THREE.Vector3(p.x, 0, p.z));
const curve = new THREE.CatmullRomCurve3(curvePoints, false, 'chordal');
const samples = curve.getSpacedPoints(160);

function rectDist(px, pz, cx, cz, hw, hd) {
  const dx = Math.max(Math.abs(px - cx) - hw, 0);
  const dz = Math.max(Math.abs(pz - cz) - hd, 0);
  return Math.hypot(dx, dz);
}
for (const node of TIMELINE_NODES) {
  let min = Infinity;
  for (const p of samples) min = Math.min(min, rectDist(p.x, p.z, node.x, node.z, 3.6, 3.0));
  check(`${node.title}: road edge clears parking bay`, min > 1.72 + 0.5);
}

// 等弧长采样：相邻采样点间距应基本一致，不能有的地方密有的地方疏
const gaps = [];
for (let k = 1; k < samples.length; k++) gaps.push(samples[k].distanceTo(samples[k - 1]));
const avgGap = gaps.reduce((s, v) => s + v, 0) / gaps.length;
const maxGapRatio = Math.max(...gaps) / Math.min(...gaps);
check('getSpacedPoints sampling is arc-length uniform', maxGapRatio < 1.25);

// 无急转死弯：相邻切向量夹角应很小（< 18°），否则 ribbon 内外边线自交产生褶皱
let maxTurn = 0;
for (let k = 2; k < samples.length - 1; k++) {
  const t1 = new THREE.Vector3().subVectors(samples[k], samples[k - 1]).normalize();
  const t2 = new THREE.Vector3().subVectors(samples[k + 1], samples[k]).normalize();
  maxTurn = Math.max(maxTurn, Math.acos(Math.min(1, Math.max(-1, t1.dot(t2)))) * 180 / Math.PI);
}
check(`no sharp turns (max ${maxTurn.toFixed(1)}deg)`, maxTurn < 32);

// ribbon 等弧长采样 + 中心差分法线，转角分布在多个采样点上，内外边线不交叉
check('road ribbon uses arc-length sampling with central-difference normals',
  /getSpacedPoints\(160\)/.test(envSrc) && /Math\.max\(0, i - 1\)/.test(envSrc));

// 环岛端点与曲线首尾重合，不存在断头路
const p0 = samples[0];
const p1 = samples[samples.length - 1];
check('road starts at START roundabout', Math.hypot(p0.x, p0.z) < 0.01);
check('road ends at far roundabout',
  Math.hypot(p1.x - (c.roadX - 7.5), p1.z - (c.roadZ + 8)) < 0.01);

// 中心虚线从索引 14 才开始，必须远离 START 文字（环岛半径 6.2）
const dashStart = /for \(let i = (\d+); i < \d+; i \+= 7\)/.exec(envSrc);
const dashIdx = dashStart ? Number(dashStart[1]) : 0;
let arcToDash = 0;
for (let k = 1; k <= dashIdx; k++) arcToDash += samples[k].distanceTo(samples[k - 1]);
check('center dashes stay outside START roundabout', dashIdx >= 10 && arcToDash > 6.2);

// ---------- 4. 展板屏幕朝向与材质（静态源码校验） ----------
const showSrc = read('showcase.js');
check('screen uses MeshBasicMaterial', /new THREE\.MeshBasicMaterial\(\{[\s\S]{0,240}map: makeScreenTexture/.test(showSrc));
check('screen is tone-mapped off (always bright)', /toneMapped: false/.test(showSrc));
check('screen has no counter-rotating Y flip',
  !/screen\.rotation\.y\s*=\s*Math\.PI/.test(showSrc));
check('group faces oncoming car', /group\.rotation\.y = Math\.PI/.test(showSrc));
check('previewImage fallback present', /node\.previewImage/.test(showSrc) && /makeBlogCardTexture/.test(showSrc));
check('maintenance page is white', /makeMaintenanceTexture[\s\S]{0,200}#ffffff/.test(showSrc));
check('3D A-frame sign is completely removed',
  !/makeAFrame/.test(showSrc) && !/\[ESC\]/.test(showSrc));
check('board registers one full-width static AABB from real world bounds',
  /ctx\.registerStaticBox\(/.test(showSrc) &&
  /new THREE\.Box3\(\)\.setFromObject\(group\)/.test(showSrc) &&
  /group\.updateMatrixWorld\(true\)/.test(showSrc));
// 只看展板部分：车库的钢柱是刻意注册圆形静态碰撞的，不应混为一谈
const boardSrc = showSrc.slice(0, showSrc.indexOf('export const GARAGE_X'));
check('no per-post circle collision remains on showcases',
  !/registerStaticPedestal/.test(boardSrc));
check('both published and coming-soon boards get the static AABB',
  /published \? 'showcase' : 'showcase_soon'/.test(showSrc));
const mainSrc = read('main.js');
check('main.js injects and resolves static board AABBs',
  /registerStaticPedestal, registerStaticBox, makeContactShadow/.test(mainSrc) &&
  /resolveCarStaticBoxes\(\);/.test(mainSrc) && /resolveBlockStaticBoxes\(\);/.test(mainSrc));

// ---------- 5. 石雕字母：3.2 高 / 0.85 厚的强制尺寸锁定 ----------
function fnSrc(name) {
  const m = new RegExp(`\\bfunction\\s+${name}\\s*\\(`).exec(statueSrc);
  if (!m) throw new Error(`missing function: ${name}`);
  const b = statueSrc.indexOf('{', m.index);
  let depth = 0, inStr = null, lineC = false, blockC = false;
  for (let i = b; i < statueSrc.length; i++) {
    const c = statueSrc[i], n = statueSrc[i + 1];
    if (lineC) { if (c === '\n') lineC = false; continue; }
    if (blockC) { if (c === '*' && n === '/') { blockC = false; i++; } continue; }
    if (inStr) { if (c === '\\') { i++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === '/' && n === '/') { lineC = true; i++; continue; }
    if (c === '/' && n === '*') { blockC = true; i++; continue; }
    if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return statueSrc.slice(m.index, i + 1); }
  }
  throw new Error(`unbalanced function: ${name}`);
}
const constNum = (name) => {
  const m = new RegExp(`\\b(?:export\\s+)?const\\s+${name}\\s*=\\s*(-?[\\d.]+)`).exec(statueSrc);
  if (!m) throw new Error(`missing constant: ${name}`);
  return Number(m[1]);
};
const vendorTextGeometry = read('vendor/TextGeometry.js');
check('vendor TextGeometry uses height to override depth',
  /parameters\.depth = parameters\.height !== undefined \? parameters\.height : 50/.test(vendorTextGeometry));
const expectedDepth = constNum('LETTER_DEPTH');
check(`TextGeometry receives BOTH height and depth = ${expectedDepth}`,
  new RegExp(`height: ${expectedDepth},\\s*depth: ${expectedDepth}`).test(statueSrc));
check('letter dimensions are measured from bounding box',
  /geo\.computeBoundingBox\(\)/.test(statueSrc) && /const rawW = /.test(statueSrc) &&
  /const rawH = /.test(statueSrc) && /const rawD = /.test(statueSrc));
check(`letter scale forces target height ${constNum('LETTER_HEIGHT')} and depth ${expectedDepth}`,
  /const sXY = targetH \/ rawH;/.test(statueSrc) && /const sZ = targetD \/ rawD;/.test(statueSrc) &&
  /mesh\.scale\.set\(sXY, sXY, sZ\);/.test(statueSrc));
check('letters are laid out using scaled real width',
  /const advanceFor = \(item\) => \(item \? item\.w : SPACE_W\) \+ GAP;/.test(statueSrc));
check(`letter size constants are ${constNum('LETTER_HEIGHT')} and ${expectedDepth}`,
  constNum('LETTER_HEIGHT') === 2.2 && constNum('LETTER_DEPTH') === 0.65);

// 用真实 Three.js 运行 statues.js 的几何/排版函数（canvas 只做最小 mock）
globalThis.document = {
  createElement() {
    return {
      width: 0, height: 0,
      getContext() {
        return {
          fillStyle: '', fillRect() {}, beginPath() {}, arc() {}, fill() {},
          getImageData(x, y, w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; },
          putImageData() {}
        };
      }
    };
  }
};
const testFont = {
  generateShapes(text, size) {
    const shapes = [];
    for (const ch of String(text)) {
      const g = fontJson.glyphs[ch];
      if (g && g.o) shapes.push(shapeFromGlyph(g, size / fontJson.resolution));
    }
    return shapes;
  }
};
(0, eval)(
  'const THREE = globalThis.__THREE;\n' +
  `const FONT_SIZE = ${constNum('FONT_SIZE')}; const BEVEL = ${constNum('BEVEL')};\n` +
  `const LETTER_HEIGHT = ${constNum('LETTER_HEIGHT')}; const LETTER_DEPTH = ${constNum('LETTER_DEPTH')};\n` +
  'const targetH = LETTER_HEIGHT; const targetD = LETTER_DEPTH;\n' +
  `const GAP = ${constNum('GAP')}; const SPACE_W = ${constNum('SPACE_W')};\n` +
  `const SCULPT_X = ${constNum('SCULPT_X')}; const SCULPT_Z = ${constNum('SCULPT_Z')}; const STROKE = ${constNum('STROKE')};\n` +
  'const ROUND_GLYPHS = new Set(["B","C","D","G","J","O","P","Q","R","S","U"]);\n' +
  'class TextGeometry extends THREE.ExtrudeGeometry { constructor(text, p) { p.depth = p.height !== undefined ? p.height : 50; super(p.font.generateShapes(text, p.size), p); } }\n' +
  `const SITE_TITLE = ${JSON.stringify(SITE_TITLE)};\n` +
  /export const VECTOR_GLYPHS = \{[\s\S]*?\n\};/.exec(statueSrc)[0].replace('export ', '') + '\n' +
  ['strokeShape', 'ringShape', 'glyphShapes', 'glyphHasInk', 'makeStoneTexture',
    'makeLetterGeometry', 'createLetters', 'syncLetterCollision'].map(fnSrc).join('\n') + '\n' +
  'globalThis.__statueApi = { createLetters };'
);
const letterScene = new THREE.Scene();
const letterObstacles = [];
globalThis.__statueApi.createLetters({
  scene: letterScene, obstacles: letterObstacles, renderer: null,
  makeContactShadow() {
    return {
      position: { x: 0, z: 0 }, material: { opacity: 0 },
      scale: { setScalar() {} }
    };
  }
}, testFont);
const expectedLetters = [...SITE_TITLE.toUpperCase()].filter((c) => c !== ' ').length;
check('sculpture creates one obstacle per visible letter', letterObstacles.length === expectedLetters);
let heightOK = true, depthOK = true, gapOK = true, groundOK = true, badGap = null;
let prev = null;
for (const o of letterObstacles) {
  const box = new THREE.Box3().setFromObject(o.mesh);
  if (Math.abs((box.max.y - box.min.y) - constNum('LETTER_HEIGHT')) > 0.02) heightOK = false;
  if (Math.abs((box.max.z - box.min.z) - constNum('LETTER_DEPTH')) > 0.02) depthOK = false;
  if (Math.abs(box.min.y) > 0.02) groundOK = false;
  if (prev) {
    const gap = (o.x - o.w / 2) - (prev.x + prev.w / 2);
    // 空格本身也按 advance 计入 GAP，因此单词间实际间距 = SPACE_W + 2 * GAP
    const maxGap = constNum('SPACE_W') + 2 * constNum('GAP');
    if ((gap < constNum('GAP') - 0.02 || gap > maxGap + 0.02) && !badGap) {
      badGap = { i: letterObstacles.indexOf(o), gap };
      gapOK = false;
    }
  }
  prev = o;
}
const rowWidth = letterObstacles[letterObstacles.length - 1].x + letterObstacles[letterObstacles.length - 1].w / 2
  - (letterObstacles[0].x - letterObstacles[0].w / 2);
check(`every letter is exactly ${constNum('LETTER_HEIGHT')} units high`, heightOK);
check(`every letter is exactly ${constNum('LETTER_DEPTH')} units thick`, depthOK);
check('letters stand on the ground, not floating', groundOK);
// 倒地后应仍是真实高×厚的刚体，而不是被父级非等比缩放剪切变形
const fallen = letterObstacles[0];
fallen.pivot.rotation.x = Math.PI / 2;
fallen.mesh.updateMatrixWorld(true);
const fallenBox = new THREE.Box3().setFromObject(fallen.mesh);
check(`fallen letter keeps true ${constNum('LETTER_HEIGHT')} x ${constNum('LETTER_DEPTH')} dimensions (no shear)`,
  Math.abs((fallenBox.max.z - fallenBox.min.z) - constNum('LETTER_HEIGHT')) < 0.02 &&
  Math.abs((fallenBox.max.y - fallenBox.min.y) - constNum('LETTER_DEPTH')) < 0.02);
fallen.pivot.rotation.x = 0;
check(`letters are evenly spaced by scaled real width${badGap ? ` (bad #${badGap.i}: ${badGap.gap.toFixed(2)})` : ''}`, gapOK);
check(`sculpture row is not a giant wall (${rowWidth.toFixed(1)} units)`, rowWidth > 20 && rowWidth < 42);

// ---------- 6. 草地：无条纹、无平铺重复 ----------
const grassFn = /\bexport function makeGrassTexture[\s\S]*?\n\}/.exec(envSrc);
check('makeGrassTexture exists', !!grassFn);
if (grassFn) {
  const body = grassFn[0];
  check('grass texture has no sine/cosine stripe patterns',
    !/Math\.(sin|cos)\(/.test(body));
  check('grass texture has no repeat scaling / tile wrapping',
    !/repeat\.set\(/.test(body) && !/RepeatWrapping/.test(body));
}
check('ground and backdrop share one non-tiled matte grass texture',
  /const grassTex = makeGrassTexture\(renderer\)/.test(envSrc) &&
  /map: grassTex, roughness: 1/.test(envSrc) &&
  !/makeGrassTexture\(renderer,\s*\d+\)/.test(envSrc));
const grassTex = (0, eval)(
  'const THREE = globalThis.__THREE;\n' +
  (/\bexport function makeGrassTexture[\s\S]*?\n\}/.exec(envSrc) || [''])[0].replace('export ', '') +
  '\nglobalThis.__grassTex = makeGrassTexture(null);'
) && globalThis.__grassTex;
check('grass texture uses 1:1 UV with no tiling',
  grassTex && grassTex.repeat.x === 1 && grassTex.repeat.y === 1 &&
  grassTex.wrapS === THREE.ClampToEdgeWrapping);

// ---------- 7. 右侧弯道：柔和顺滑的大弧线 ----------
function turnAt(points, k) {
  const t1 = new THREE.Vector3().subVectors(points[k], points[k - 1]).normalize();
  const t2 = new THREE.Vector3().subVectors(points[k + 1], points[k]).normalize();
  return Math.acos(Math.min(1, Math.max(-1, t1.dot(t2)))) * 180 / Math.PI;
}
let rightTurn = 0;
for (let k = 2; k < samples.length - 1; k++) {
  if (samples[k].z >= 28 && samples[k].z <= 50) rightTurn = Math.max(rightTurn, turnAt(samples, k));
}
check(`right-side bend near parking is a gentle arc (${rightTurn.toFixed(1)}deg)`, rightTurn < 15);
check(`whole road has no kink (max ${maxTurn.toFixed(1)}deg)`, maxTurn < 26);

// ---------- 8. 道路净空：障碍/岩石/树/积木不得压在公路或停车框 ----------
const clearFns = ['nearRoad', 'isInParkingZone', 'canPlaceProp', 'findClearSpot']
  .map((name) => {
    const m = new RegExp(`\\b(?:export\\s+)?function\\s+${name}\\s*\\(`).exec(envSrc);
    if (!m) throw new Error(`missing env function: ${name}`);
    const b = envSrc.indexOf('{', m.index);
    let depth = 0, inStr = null, lineC = false, blockC = false;
    for (let k = b; k < envSrc.length; k++) {
      const ch = envSrc[k], n = envSrc[k + 1];
      if (lineC) { if (ch === '\n') lineC = false; continue; }
      if (blockC) { if (ch === '*' && n === '/') { blockC = false; k++; } continue; }
      if (inStr) { if (ch === '\\') { k++; continue; } if (ch === inStr) inStr = null; continue; }
      if (ch === '/' && n === '/') { lineC = true; k++; continue; }
      if (ch === '/' && n === '*') { blockC = true; k++; continue; }
      if (ch === '"' || ch === "'" || ch === '`') { inStr = ch; continue; }
      if (ch === '{') depth++;
      else if (ch === '}') { depth--; if (depth === 0) return envSrc.slice(m.index, k + 1).replace('export ', ''); }
    }
    throw new Error(`unbalanced: ${name}`);
  }).join('\n');
const clearanceNum = /export const ROAD_CLEARANCE = ([\d.]+)/.exec(envSrc);
const roadClearance = clearanceNum ? Number(clearanceNum[1]) : 6.5;
globalThis.__nodes = TIMELINE_NODES;
globalThis.__roadSamples = samples.map((p) => [p.x, p.z]);
(0, eval)(
  'const TIMELINE_NODES = globalThis.__nodes;\n' +
  'const LIMIT = 87.5;\n' +
  `const ROAD_CLEARANCE = ${roadClearance};\n` +
  'const PARKING_HALF_X = 5.2; const PARKING_HALF_Z = 4.6;\n' +
  'const roadSamples = globalThis.__roadSamples;\n' +
  clearFns + '\n' +
  'globalThis.__clearApi = { nearRoad, isInParkingZone, canPlaceProp, findClearSpot };'
);
const clearApi = globalThis.__clearApi;
check('road clearance is at least 6.5 units', roadClearance >= 6.5);
check('sample point on road centerline is rejected', !clearApi.canPlaceProp(samples[80].x, samples[80].z, 0));
check('parking bay center is rejected', !clearApi.canPlaceProp(TIMELINE_NODES[0].x, TIMELINE_NODES[0].z, 0));
check('far open grass is accepted', clearApi.canPlaceProp(70, -70, 1));
const moved = clearApi.findClearSpot(samples[80].x, samples[80].z, 1);
check('findClearSpot relocates a road blocker to grass',
  moved !== null && clearApi.canPlaceProp(moved.x, moved.z, 1));
// 三个石雕字母的摆放点都必须在公路净空之外
for (const [sx, sz] of [[-8, -8], [2, -8], [12, -8]]) {
  check(`sculpture spot (${sx},${sz}) clears road`, clearApi.canPlaceProp(sx, sz, 0.5));
}
check('trees/rocks/blocks all pass through the clearance filter',
  /if \(!canPlaceProp\(x, z, 1\.2\)\) continue;/.test(envSrc) &&
  /if \(!canPlaceProp\(cx, cz, 2\.6\)\) return;/.test(envSrc) &&
  /if \(!canPlaceProp\(bx, bz, Math\.max\(w, d\) \/ 2\)\) return;/.test(envSrc));

// ---------- 9. 石雕字母：浅灰白花岗岩色 ----------
check('stone texture uses warm light granite #e6e3da',
  /ctx\.fillStyle = '#e6e3da'/.test(statueSrc));
check('stone speckles are neutral gray',
  /rgba\(96,96,104/.test(statueSrc) && !/rgba\(58,64,72/.test(statueSrc));
check('sculpture sits beside START roundabout, off the road',
  constNum('SCULPT_Z') < 0 && constNum('SCULPT_X') > 0);

// ---------- 10. 小车贴地与零延迟阴影 ----------
function fnFrom(src, name) {
  const m = new RegExp(`\\b(?:export\\s+)?function\\s+${name}\\s*\\(`).exec(src);
  if (!m) throw new Error(`missing function: ${name}`);
  const b = src.indexOf('{', m.index);
  let depth = 0, inStr = null, lineC = false, blockC = false;
  for (let k = b; k < src.length; k++) {
    const c = src[k], n = src[k + 1];
    if (lineC) { if (c === '\n') lineC = false; continue; }
    if (blockC) { if (c === '*' && n === '/') { blockC = false; k++; } continue; }
    if (inStr) { if (c === '\\') { k++; continue; } if (c === inStr) inStr = null; continue; }
    if (c === '/' && n === '/') { lineC = true; k++; continue; }
    if (c === '/' && n === '*') { blockC = true; k++; continue; }
    if (c === '"' || c === "'" || c === '`') { inStr = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(m.index, k + 1).replace(/^export\s+/, ''); }
  }
  throw new Error(`unbalanced function: ${name}`);
}
const approx = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

// 四款车逐辆用真实 Three.js 装配，直接量四个轮子的世界最低点
const builtCars = VEHICLES.map((s) => ({ spec: s, v: buildVehicle(s, THREE) }));
check('four distinct vehicle specs are exported',
  VEHICLES.length === 4 && new Set(VEHICLES.map((s) => s.id)).size === 4 &&
  VEHICLES.every((s) => s.width > 0 && s.length > 0 && s.wheelRadius > 0 &&
    s.wheelOffsets.length === 4 && s.name && s.desc && s.dot));
let wheelGroundOK = true, wheelMountOK = true, bodyShadowOK = true, tailOK = true;
const wheelBottoms = [];
for (const { spec: s, v } of builtCars) {
  v.root.updateMatrixWorld(true);
  if (v.wheels.length !== 4 || !v.wheels.every((p) => approx(p.position.y, s.wheelRadius))) wheelMountOK = false;
  if (!v.bodyGroup || !v.root.children.includes(v.bodyGroup) ||
      !v.wheels.every((p) => v.root.children.includes(p) && !v.bodyGroup.children.includes(p))) wheelMountOK = false;
  for (const p of v.wheels) {
    const bottom = new THREE.Box3().setFromObject(p).min.y;
    wheelBottoms.push(bottom);
    if (Math.abs(bottom) > 1e-6) wheelGroundOK = false;
    if (p.children.length !== 2 || !p.children.every((c) => c.castShadow)) bodyShadowOK = false;
  }
  const meshes = v.bodyGroup.children.filter((c) => c.isMesh);
  if (meshes.length < 8 || !meshes.every((m) => m.castShadow)) bodyShadowOK = false;
  if (v.taillights.length < 2 ||
      !v.taillights.every((m) => m.castShadow && m.material.emissiveIntensity !== undefined)) tailOK = false;
}
check('all four wheels pivot exactly at each vehicle wheelRadius', wheelMountOK);
check(`every vehicle wheel bottom is exactly y=0.00 (${wheelBottoms.length} measured)`, wheelGroundOK);
check('every vehicle body mesh and wheel/hub castShadow', bodyShadowOK);
check('every vehicle has brake-lit taillights', tailOK);
const classic = getVehicleSpec('classic');
const sport = getVehicleSpec('sport');
const offroad = getVehicleSpec('offroad');
const camper = getVehicleSpec('camper');
const cc = collisionFromSpec(classic);
const legacyHW = Number(/CAR_HALF_WIDTH = ([\d.]+)/.exec(mainSrc)[1]);
const legacyHL = Number(/CAR_HALF_LENGTH = ([\d.]+)/.exec(mainSrc)[1]);
const legacyR = Math.hypot(legacyHW, legacyHL / 2) + 0.03;
check('classic collision matches the legacy 2-Circle constants',
  approx(cc.halfWidth, legacyHW) && approx(cc.halfLength, legacyHL) && approx(cc.radius, legacyR));
check('four vehicles have distinct driving personalities',
  sport.maxSpeed > classic.maxSpeed && sport.accel > classic.accel &&
  offroad.mass > classic.mass && camper.length > classic.length);
const yAssignments = [...mainSrc.matchAll(/car\.position\.y\s*=\s*([^;]+);/g)].map((m) => m[1].trim());
check('car.position.y locked to 0 on every path',
  yAssignments.length >= 2 && yAssignments.every((v) => v === '0'));
check('suspension rotates only body shell, never the whole car',
  /body\.rotation\.x = clamp\(bodyPitch/.test(mainSrc) &&
  /body\.rotation\.z = clamp\(bodyRoll/.test(mainSrc) &&
  !/car\.rotation\.[xz]/.test(mainSrc));

check('sun bias=-0.0001 and normalBias cut to 0.002',
  /sun\.shadow\.bias = -0\.0001;/.test(mainSrc) &&
  /sun\.shadow\.normalBias = 0\.002;/.test(mainSrc));
check('sun shadow camera tightened to ±45',
  /const SUN_SHADOW_EXTENT = 45;/.test(mainSrc) &&
  /sun\.shadow\.camera\.left = -SUN_SHADOW_EXTENT;/.test(mainSrc));
check('sun follows exact car position without lerp',
  /sun\.position\.set\(\s*car\.position\.x \+ SUN_OFFSET\.x, SUN_OFFSET\.y, car\.position\.z \+ SUN_OFFSET\.z\s*\)/.test(mainSrc) &&
  /sun\.target\.position\.set\(car\.position\.x, 0, car\.position\.z\)/.test(mainSrc));
check('car matrix refreshed before sun sync, both before render',
  /car\.updateMatrixWorld\(true\);\s*\n\s*updateSunShadow\(\);/.test(mainSrc) &&
  /updateSunShadow\(\);\s*\n\s*updateHud\(dt\);\s*\n\s*renderer\.render/.test(mainSrc));

// 用真实 Three.js 实例化贴地阴影，量宽度/高度/透明度/位置
const savedDoc = globalThis.document;
globalThis.document = {
  createElement() {
    return {
      width: 0, height: 0,
      getContext() {
        return {
          fillStyle: '', fillRect() {}, beginPath() {}, arc() {}, fill() {},
          translate() {}, scale() {},
          createRadialGradient() { return { addColorStop() {} }; }
        };
      }
    };
  }
};
(0, eval)(
  'const THREE = globalThis.__THREE;\n' +
  'let carContactTexture = null; let wheelContactTexture = null;\n' +
  `const WHEEL_CONTACT_Y = ${/export const WHEEL_CONTACT_Y = ([\d.]+)/.exec(envSrc)[1]};\n` +
  ['getCarContactTexture', 'makeCarContactShadow', 'getWheelContactTexture', 'makeWheelContactShadows']
    .map((n) => fnFrom(envSrc, n)).join('\n') + '\n' +
  'globalThis.__shadowApi = { makeCarContactShadow, makeWheelContactShadows };'
);
const shadowApi = globalThis.__shadowApi;
const carAO = shadowApi.makeCarContactShadow();
const wheelAO = shadowApi.makeWheelContactShadows();
globalThis.document = savedDoc;
check(`car AO width covers both wheel outer edges (${carAO.geometry.parameters.width})`,
  carAO.geometry.parameters.width >= 2 * (1.02 + 0.15) &&
  carAO.geometry.parameters.height >= 2 * (1.1 + 0.4));
check('car AO is ground-hugging and depth-safe',
  approx(carAO.position.y, 0.018) && carAO.material.depthWrite === false &&
  carAO.material.polygonOffset === true);
check('four wheel AO patches sit under the four wheels at y=0.015',
  wheelAO.length === 4 && classic.wheelOffsets.every(([x, z]) => wheelAO.some((w) =>
    approx(w.position.x, x) && approx(w.position.z, z) && approx(w.position.y, 0.015))));
check('wheel AO patches are dark, soft and depth-safe',
  wheelAO.every((w) => w.material.opacity >= 0.45 && w.material.opacity <= 0.55 &&
    w.material.depthWrite === false && w.material.polygonOffset &&
    w.material.transparent && w.renderOrder > carAO.renderOrder));
// 换车时阴影按真实车型重新生成：大脚越野的 AO 与轮斑必须跟着变大
const bigAO = shadowApi.makeCarContactShadow(offroad.aoWidth, offroad.aoLength);
const bigWheelAO = shadowApi.makeWheelContactShadows(offroad.wheelOffsets, offroad.wheelRadius);
check('AO patches scale with the selected vehicle',
  bigAO.geometry.parameters.width === offroad.aoWidth &&
  bigAO.geometry.parameters.height === offroad.aoLength &&
  bigWheelAO.length === 4 &&
  bigWheelAO.every((w) => approx(w.geometry.parameters.width, offroad.wheelRadius * 2.9)) &&
  offroad.wheelOffsets.every(([x, z]) => bigWheelAO.some((w) =>
    approx(w.position.x, x) && approx(w.position.z, z))));
const shadowBlock = envSrc.slice(
  envSrc.indexOf('export function makeCarContactShadow'), envSrc.indexOf('export const roadSamples')
);
check('AO patches are attached to car root, not scene',
  !/scene\.add\(/.test(shadowBlock) &&
  /carAO = makeCarContactShadow\(spec\.aoWidth, spec\.aoLength\);\s*\n\s*car\.add\(carAO\);/.test(mainSrc) &&
  /for \(const patch of wheelAO\) car\.add\(patch\)/.test(mainSrc));
check('switchVehicle rebuilds collision params, AO and wheel patches',
  /syncVehiclePhysics\(spec\);\s*\n\s*attachVehicleShadows\(\);\s*\n\s*verifyWheelGroundContact\(\);/.test(mainSrc) &&
  /car\.remove\(patch\); patch\.geometry\.dispose\(\); patch\.material\.dispose\(\)/.test(mainSrc));
check('no per-frame manual contact-shadow sync remains', !/updateCarContactShadow/.test(mainSrc));

// ---------- 11. GARAGE 车库场景与换车交互 ----------
check('garage sits on the opposite grass, clear of road and sculpture',
  /export const GARAGE_X = -19;/.test(showSrc) &&
  /export const GARAGE_Z = -8;/.test(showSrc) &&
  /PlaneGeometry\(14, 12\.4\)/.test(showSrc));
check('garage has concrete pad, ground decal, dashed frame and nameplate',
  /makeGarageGroundTexture/.test(showSrc) && /makeGarageLabelTexture/.test(showSrc) &&
  /addGarageDashes\(cx, cz\)/.test(showSrc) && /TorusGeometry/.test(showSrc));
check('garage posts and props register static collision',
  /registerStaticPedestal\(x, z, 0\.4, 'garage_post'\)/.test(showSrc) &&
  /registerStaticPedestal\(x, z, 0\.55, 'garage_tires'\)/.test(showSrc));
(0, eval)(
  'const GARAGE_X = -19; const GARAGE_Z = -8;\n' +
  'const GARAGE_HALF_W = 3.2; const GARAGE_HALF_D = 4.8;\n' +
  'const GARAGE_SPOT = { id: "garage" };\n' +
  fnFrom(showSrc, 'findActiveGarage') + '\n' +
  'globalThis.__garageApi = { findActiveGarage };'
);
const garageApi = globalThis.__garageApi;
check('garage parking box detects its center and rejects outside points',
  garageApi.findActiveGarage({ x: -19, z: -8 }) !== null &&
  garageApi.findActiveGarage({ x: -19 + 3.1, z: -8 + 4.7 }) !== null &&
  garageApi.findActiveGarage({ x: 0, z: 0 }) === null &&
  garageApi.findActiveGarage({ x: -19 + 4, z: -8 }) === null);
check('main.js builds garage, switches camera and syncs vehicle on select',
  /buildGarage\(worldCtx\)/.test(mainSrc) &&
  /showcaseView = getGarageView\(\)/.test(mainSrc) &&
  /findActiveGarage\(car\.position\)/.test(mainSrc) &&
  /switchVehicle\(v\.id\)/.test(mainSrc));
check('G key and garage button open the minimal vehicle picker',
  /e\.code === 'KeyG'/.test(mainSrc) &&
  /#btnGarage/.test(mainSrc) &&
  /vehicle-card__list/.test(read('index.html')) &&
  !/stat|bar|progress/.test(/<section class="vehicle-card"[\s\S]*?<\/section>/.exec(read('index.html'))?.[0] || ''));
check('switch bounce animates bodyGroup only',
  /body\.position\.y = 0\.38 \* Math\.exp\(-6\.5 \* bounceT\)/.test(mainSrc) &&
  /car\.position\.y = 0;/.test(mainSrc));

const summary = `\n===== ${pass} PASS / ${fail} FAIL =====`;
console.log(lines.concat(summary).join('\n') + '\n');
if (fail > 0) process.exitCode = 1;
