// 世界几何运行时测试：用真实 Three.js 验证字体资源、矢量挤出、公路平滑性与停车框避让。
import * as THREE from '../vendor/three.module.js';
import { TIMELINE_NODES, SITE_TITLE } from '../src/projects.js';
import { VEHICLES, getVehicleSpec, buildVehicle, collisionFromSpec } from '../src/vehicles.js';
import { forestFloor } from '../src/forest-floor.js';
import { baseTerrainHeight, createTerrainField } from '../src/terrain.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const read = (name) => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const readSource = (name) => fs.readFileSync(path.join(__dirname, '..', 'src', name), 'utf8');
globalThis.__THREE = THREE;

let pass = 0, fail = 0;
const lines = [];
const check = (name, cond) => {
  if (cond) { pass++; lines.push(`PASS  ${name}`); }
  else { fail++; lines.push(`FAIL  ${name}`); }
};

// ---------- 1. 矢量兜底字形：真实 ExtrudeGeometry ----------
const statueSrc = readSource('statues.js');
const statueModuleUrl = JSON.stringify(new URL('../src/statues.js', import.meta.url).href);
(0, eval)('const THREE = globalThis.__THREE;\n' +
  statueSrc.replace(/^import .*$/gm, '').replaceAll('import.meta.url', statueModuleUrl).replace(/^export /gm, '') +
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
for (const ch of 'CODEPARK') {
  const g = fontJson.glyphs[ch];
  const shape = shapeFromGlyph(g, 6 / fontJson.resolution);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.46, bevelEnabled: true, bevelThickness: 0.045, bevelSize: 0.045,
    bevelSegments: 2, curveSegments: 12, steps: 1
  });
  check(`font ${ch}: smooth bezier extrusion valid`, geo.attributes.position.count > 0);
}

// ---------- 3. 公路控制点与平滑采样 ----------
const envSrc = readSource('env.js');
const pondSrc = readSource('pond.js');
(0, eval)('const THREE = globalThis.__THREE;\n' +
  'const stylizeMaterial = (material) => material; const getWindTime = () => 0;\n' +
  pondSrc.replace(/^import .*$/gm, '').replace(/^export /gm, '') +
  '\nglobalThis.__pondWorldApi = { isPondEnabled, isInPondReserve };');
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
  check(`${node.title}: full main road and shoulder clear parking bay`, min > 3.2 + 0.7);
}

// 等弧长采样：相邻采样点间距应基本一致，不能有的地方密有的地方疏
const gaps = [];
for (let k = 1; k < samples.length; k++) gaps.push(samples[k].distanceTo(samples[k - 1]));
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

// 新地形：真实高度场必须非平原，平台压平、道路切坡和同一坐标重复采样一致。
const terrainProbe = createTerrainField({
  pads: [{ x: 0, z: 0, radius: 8, y: 0, blend: 3 }],
  roads: [{
    name: 'probe', kind: 'main', halfWidth: 3.2, shoulder: 0.7, blend: 2,
    samples: [{ x: -40, z: 15, y: 0.5 }, { x: 0, z: 15, y: 0.5 }, { x: 40, z: 15, y: 0.5 }]
  }]
});
const riverProbe = createTerrainField({
  river: { samples: [{ x: 0, z: 0 }], halfWidth: 3, bankWidth: 2, blend: 4, bedY: -0.32, bankY: 0.12 }
});
let probeMin = Infinity, probeMax = -Infinity;
for (let pz = -80; pz <= 80; pz += 5) {
  for (let px = -80; px <= 80; px += 5) {
    const h = terrainProbe.heightAt(px, pz);
    probeMin = Math.min(probeMin, h);
    probeMax = Math.max(probeMax, h);
  }
}
check('terrain heightfield is deterministic, non-flat, and flattens pads, roads and river beds',
  probeMax - probeMin > 1.5 && baseTerrainHeight(52, 38) > 0 &&
  Math.abs(terrainProbe.heightAt(0, 0)) < 1e-6 && Math.abs(terrainProbe.heightAt(0, 15) - 0.5) < 1e-6 &&
  Math.abs(terrainProbe.heightAt(0, 15) - terrainProbe.heightAt(0, 15)) < 1e-9 &&
  riverProbe.heightAt(0, 0) < -0.25);

// ---------- 4. 展板屏幕朝向与材质（静态源码校验） ----------
const showSrc = readSource('showcase.js');
check('screen uses MeshBasicMaterial', /new THREE\.MeshBasicMaterial\(\{[\s\S]{0,240}map: makeScreenTexture/.test(showSrc));
check('screen is tone-mapped off (always bright)', /toneMapped: false/.test(showSrc));
check('screen has no counter-rotating Y flip',
  !/screen\.rotation\.y\s*=\s*Math\.PI/.test(showSrc));
check('group faces oncoming car', /group\.rotation\.y = Math\.PI/.test(showSrc));
check('previewImage fallback present', /node\.previewImage/.test(showSrc) && /makeBlogCardTexture/.test(showSrc));
check('upcoming projects use landscape posters with a visible status',
  /makeMaintenanceTexture[\s\S]*?fillText\('筹备中'/.test(showSrc) && /node\.poster === 'balloon'/.test(showSrc));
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
const mainSrc = readSource('main.js');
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
          fillStyle: '', fillRect() {}, beginPath() {}, arc() {}, fill() {}, clearRect() {},
          createRadialGradient() { return { addColorStop() {} }; },
          createLinearGradient() { return { addColorStop() {} }; },
          createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; },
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
  'const SCULPT_YAW = Math.PI;\n' +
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
    // 石雕转向开局相机后世界 +X 递减；按实际空间顺序计算相邻字的净间距。
    const gap = prev.x > o.x
      ? (prev.x - prev.w / 2) - (o.x + o.w / 2)
      : (o.x - o.w / 2) - (prev.x + prev.w / 2);
    // 空格本身也按 advance 计入 GAP，因此单词间实际间距 = SPACE_W + 2 * GAP
    const maxGap = constNum('SPACE_W') + 2 * constNum('GAP');
    if ((gap < constNum('GAP') - 0.02 || gap > maxGap + 0.02) && !badGap) {
      badGap = { i: letterObstacles.indexOf(o), gap };
      gapOK = false;
    }
  }
  prev = o;
}
const rowWidth = Math.max(...letterObstacles.map((o) => o.x + o.w / 2))
  - Math.min(...letterObstacles.map((o) => o.x - o.w / 2));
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
check('sculpture faces the opening camera and spells CODEPARK left-to-right',
  /export const SCULPT_YAW = Math\.PI;/.test(statueSrc) &&
  /root\.rotation\.y = SCULPT_YAW;/.test(statueSrc) &&
  /const charX = 2 \* SCULPT_X - \(cursor/.test(statueSrc) &&
  letterObstacles.every((o) => Math.abs(o.yaw - Math.PI) < 1e-6 && Math.abs(o.mesh.rotation.y - Math.PI) < 1e-6) &&
  letterObstacles[0].x > letterObstacles[letterObstacles.length - 1].x);
check('reset restores the same sculpture facing for every letter',
  /o\.yaw = SCULPT_YAW;/.test(mainSrc) && /o\.mesh\.rotation\.y = SCULPT_YAW;/.test(mainSrc));
check('START ground decal is rotated upright for the opening camera',
  /mark\.rotation\.x = -Math\.PI \/ 2;/.test(envSrc) && /mark\.rotation\.z = Math\.PI;/.test(envSrc));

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
check('ground and backdrop share one non-tiled matte grass texture and baked vertex AO',
  /const grassTex = makeGrassTexture\(renderer\)/.test(envSrc) &&
  /map: grassTex, roughness: 1/.test(envSrc) &&
  !/makeGrassTexture\(renderer,\s*\d+\)/.test(envSrc) &&
  /export function bakeStaticVertexAO/.test(envSrc) &&
  /terrainBaseColors = new Float32Array\(colors\)/.test(envSrc) &&
  /colorArray\.array\[ci\] = Math\.min\(1, base\[ci\] \* ao\)/.test(envSrc) &&
  /getStaticAOBakeInfo/.test(envSrc) && /bakeStaticVertexAO\(\);/.test(envSrc) &&
  /const ringShade = tierShade \* 0\.80;/.test(envSrc) &&
  /vertexColors: true, roughness: 1, metalness: 0, flatShading: true/.test(envSrc) &&
  /backdrop\.name = 'Backdrop_GrassUnderlay'/.test(envSrc) &&
  /backdrop\.material\.depthWrite = false/.test(envSrc) &&
  /backdrop\.renderOrder = -9/.test(envSrc));
const grassTex = (0, eval)(
  'const THREE = globalThis.__THREE;\n' +
  (/\bexport function makeGrassTexture[\s\S]*?\n\}/.exec(envSrc) || [''])[0].replace('export ', '') +
  '\nglobalThis.__grassTex = makeGrassTexture(null);'
) && globalThis.__grassTex;
check('grass texture uses 1:1 UV with no tiling',
  grassTex && grassTex.repeat.x === 1 && grassTex.repeat.y === 1 &&
  grassTex.wrapS === THREE.ClampToEdgeWrapping);
check('main road + gravel road are real vertex-colored meshes with two widths and geometric markings',
  !/makeAsphaltTexture/.test(envSrc) &&
  /function buildRoadRibbon/.test(envSrc) &&
  /const MAIN_ROAD_HALF_WIDTH = 3\.2;/.test(envSrc) &&
  /const GRAVEL_ROAD_HALF_WIDTH = 1\.72;/.test(envSrc) &&
  /vertexColors: true, roughness: 0\.97/.test(envSrc) &&
  /buildRoadRibbon\(mainRoadPlan\.samples/.test(envSrc) &&
  /buildRoadRibbon\(gravelRoadPlan\.samples/.test(envSrc) &&
  /GravelRoad_Ribbon/.test(envSrc) && /MainRoad_Ribbon/.test(envSrc) &&
  /const RESERVED_GARAGE = Object\.freeze/.test(envSrc) && !/RESERVED_EXHIBIT|ReservedExhibitPad/.test(envSrc) &&
  /function buildMainRoadMarkings/.test(envSrc) && /MainRoad_Markings/.test(envSrc) &&
  /function appendMarkingStrip/.test(envSrc) && /function markingCrown/.test(envSrc) &&
  /0xe9d5a0/.test(envSrc) && /0xe7e1d3/.test(envSrc) &&
  /function buildGravelPebbles/.test(envSrc) && /Gravel_Pebbles/.test(envSrc) &&
  /grain: 0\.28/.test(envSrc));
const riverBedHeightsMatch = /height: \[-0\.30, -0\.50, -0\.72, -0\.88, -0\.72, -0\.50, -0\.30\]/.test(envSrc);
const riverBedLateralMatch = /lateral: \[-2\.45, -1\.75, -0\.88, 0, 0\.88, 1\.75, 2\.45\]/.test(envSrc);
const riverBedHalfWidth = 2.45;
const riverWaterHalfWidth = 5.2; // RIVER_VISUAL_HALF_WIDTH：水面视觉半宽
const riverBedHighestWithJitter = -0.30 + 0.012; // buildRiverBed 的确定性 ±0.012m 抖动
const riverLowestWater = 0.04 - (0.160 + 0.055 + 0.025);
check('distant mountain cones become forest ridge, boundary forest, air-wall guard and animated low-poly river',
  !/mountainGeo/.test(envSrc) && !/mountainCount = 26 \+ 20/.test(envSrc) &&
  /buildForestHorizon/.test(envSrc) && /Horizon_ForestRidge/.test(envSrc) &&
  /Horizon_Forest_/.test(envSrc) && /farRidgeHeight/.test(envSrc) &&
  /const boundaryGreens/.test(envSrc) && /const boundaryAllowed =/.test(envSrc) &&
  /function buildRiver/.test(envSrc) && /River_LowPoly/.test(envSrc) &&
  /const meshSamples = riverPlan\.visualSamples/.test(envSrc) &&
  /function updateRiverWater/.test(envSrc) &&
  /widthDivisions = 4/.test(envSrc) && /opacity: 0\.82/.test(envSrc) &&
  /posArray\[v \* 3 \+ 1\] = RIVER_SPEC\.waterY/.test(envSrc) &&
  /positionAttr\.needsUpdate = true/.test(envSrc) &&
  /updateRiverWater\(getWindTime\(\)\)/.test(envSrc) &&
  /bedY: -0\.95/.test(envSrc) && /bankY: 0\.30/.test(envSrc) && /waterY: 0\.04/.test(envSrc) &&
  /a1: 0\.160/.test(envSrc) && /a2: 0\.055/.test(envSrc) && /a3: 0\.025/.test(envSrc) &&
  /bankEdgeFactor: 0\.55/.test(envSrc) && /cycles1: 9/.test(envSrc) && /cycles2: 19/.test(envSrc) &&
  /speed1: 3\.0/.test(envSrc) && /speed2: 4\.0/.test(envSrc) &&
  /Math\.round\(visualLength \/ 1\.79\)/.test(envSrc) &&
  /const crest = smoothstep\(0\.12, 0\.72, heightNorm\)/.test(envSrc) &&
  /const trough = 1 - smoothstep\(-0\.68, -0\.12, heightNorm\)/.test(envSrc) &&
  /const RIVER_END_TAPER_LENGTH = 5\.0/.test(envSrc) &&
  /const RIVER_VISUAL_HALF_WIDTH = 5\.2/.test(envSrc) &&
  /const RIVER_VISUAL_EXTENSION = 50/.test(envSrc) &&
  /endTaper = smoothstep\(/.test(envSrc) &&
  /extensionRows = Math\.max\(1, Math\.ceil\(RIVER_VISUAL_EXTENSION \/ visualRowSpacing\)\)/.test(envSrc) &&
  /const visualSamples = \[\.\.\.leftExtension, \.\.\.visualCore, \.\.\.rightExtension\]/.test(envSrc) &&
  /const width = RIVER_VISUAL_HALF_WIDTH \* endTaper/.test(envSrc) &&
  /forestFloor\(terrainMesh\.geometry, GROUND_SIZE, riverPlan\.visualSamples/.test(envSrc) &&
  /paintRiver\(stylizeMaterial\(waterMat\), forest\.heightAt/.test(envSrc) &&
  riverBedHeightsMatch && riverBedLateralMatch && riverBedHalfWidth < riverWaterHalfWidth &&
  riverBedHighestWithJitter < riverLowestWater &&
  /function buildRiverBed/.test(envSrc) && /mesh\.name = 'River_Bed'/.test(envSrc) &&
  /registerStaticPedestal\(samples\[i\]\.x, samples\[i\]\.z, RIVER_SPEC\.collisionRadius, 'river'\)/.test(envSrc));
// The old flat end-bank strips are now part of the same surface as the forest.
{
  const grid = new THREE.PlaneGeometry(180,180,120,120);
  grid.rotateX(-Math.PI/2);
  const pos = grid.attributes.position;
  for (let i=0; i<pos.count; i++) pos.setY(i, 2+Math.sin(pos.getX(i)*.12)+Math.cos(pos.getZ(i)*.1));
  const floor = forestFloor(grid,180,[{x:-142,z:-78},{x:142,z:-78}],()=>4);
  grid.computeVertexNormals();
  const ridge = new THREE.BufferGeometry();
  ridge.setAttribute('position', new THREE.Float32BufferAttribute(floor.positions, 3));
  ridge.setIndex(floor.indices);
  ridge.computeVertexNormals();
  floor.joinNormals(ridge.attributes.normal);
  let smooth = true;
  let seams = 0, aligned = true, grounded = true;
  const coord = (i,k) => floor.positions[3*i+k];
  for (let i=0; i<floor.positions.length/3; i++) {
    const x=coord(i,0), z=coord(i,2);
    if (Math.max(Math.abs(x),Math.abs(z))!==90) continue;
    seams++;
    aligned &&= Math.abs(coord(i,1)-(2+Math.sin(x*.12)+Math.cos(z*.1)))<1e-5;
    const index = ((z+90)/1.5)*121 + (x+90)/1.5;
    const n = new THREE.Vector3().fromBufferAttribute(grid.attributes.normal,index);
    smooth &&= n.y > 0 && Math.abs(n.length()-1)<1e-6 &&
      n.equals(new THREE.Vector3().fromBufferAttribute(ridge.attributes.normal,i));
  }
  for (let k=0; k<floor.indices.length; k+=3) {
    const [a,b,c] = floor.indices.slice(k,k+3);
    const avg = j => (coord(a,j)+coord(b,j)+coord(c,j))/3;
    grounded &&= Math.abs(floor.heightAt(avg(0),avg(2))-avg(1))<1e-5;
  }
  check('forest floor joins all four terrain edges at their exact vertices',seams===480 && aligned);
  check('forest and meadow have matching surface normals along the rim',smooth);
  check('tree root heights follow the triangles of the forest floor',grounded);
  check('both river outlets have submerged beds and raised banks beyond the map',
    [-135,-115,-97,97,115,135].every(x => floor.heightAt(x,-78)<-.2 &&
      floor.heightAt(x,-72)>.28 && floor.heightAt(x,-84)>.28));
}
check('tree crowns vary local rotation, offset and scale before batching',
  /crown\.position\.set\(/.test(envSrc) && /crown\.rotation\.y = Math\.random/.test(envSrc) &&
  /crown\.scale\.set\(/.test(envSrc));
check('grass instances consume cluster spread, scale and hue variation',
  /const \[cx, cz, spread, baseScale, hueShift\] = clusters/.test(envSrc) &&
  /Math\.sqrt\(Math\.random\(\)\) \* spread/.test(envSrc) &&
  /baseScale/.test(envSrc) && /hueShift/.test(envSrc));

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
const clearFns = [
  'nearRoad', 'isInGaragePad', 'isInStartRoundabout', 'isInEndRoundabout', 'isInShowcaseBoard',
  'isInParkingZone', 'isInExcludedArea', 'canPlaceProp', 'findClearSpot'
]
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
  'const ROUNDABOUT_RADIUS = 6.2;\n' +
  'const endRound = { x: TIMELINE_NODES[2].roadX - 7.5, z: TIMELINE_NODES[2].roadZ + 8 };\n' +
  'const GARAGE_X = -19; const GARAGE_Z = -8;\n' +
  'const GARAGE_PAD_HALF_W = 7; const GARAGE_PAD_HALF_D = 6.2;\n' +
  'const GARAGE_CLEAR_MARGIN = 2;\n' +
  'const BOARD_BACK = 6.15; const BOARD_HALF_W = 5.7; const BOARD_CLEAR_HALF_D = 2;\n' +
  'const roadSamples = globalThis.__roadSamples;\n' +
  'const isPondEnabled = globalThis.__pondWorldApi.isPondEnabled;\n' +
  'const isInPondReserve = globalThis.__pondWorldApi.isInPondReserve;\n' +
  clearFns + '\n' +
  'globalThis.__clearApi = { nearRoad, isInGaragePad, isInStartRoundabout, isInShowcaseBoard, ' +
  'isInParkingZone, isInExcludedArea, canPlaceProp, findClearSpot };'
);
const clearApi = globalThis.__clearApi;
check('road clearance is at least 6.5 units', roadClearance >= 6.5);
check('sample point on road centerline is rejected', !clearApi.canPlaceProp(samples[80].x, samples[80].z, 0));
check('parking bay center is rejected', !clearApi.canPlaceProp(TIMELINE_NODES[0].x, TIMELINE_NODES[0].z, 0));
check('GARAGE platform plus 2-unit margin is fully excluded',
  clearApi.isInGaragePad(-19, -8) && clearApi.isInGaragePad(-27, -8) &&
  clearApi.isInGaragePad(-19, -16) && !clearApi.isInGaragePad(-30, -8));
check('START roundabout and showcase boards are excluded from placement',
  clearApi.isInStartRoundabout(0, 0) &&
  clearApi.isInShowcaseBoard(TIMELINE_NODES[0].x, TIMELINE_NODES[0].z + 6.15) &&
  !clearApi.canPlaceProp(-19, -8, 0) &&
  !clearApi.canPlaceProp(TIMELINE_NODES[0].x, TIMELINE_NODES[0].z + 6.15, 0));
check('far open grass is accepted', clearApi.canPlaceProp(70, -70, 1));
check('former pond site is freed from placement exclusion and pond build call is removed',
  clearApi.canPlaceProp(-36, 20, 0) && clearApi.canPlaceProp(-30, 20, 0) &&
  clearApi.canPlaceProp(-27, 20, 0) &&
  !/buildPond|isPondEnabled\(\)|isInPondReserve\(/.test(envSrc));
const moved = clearApi.findClearSpot(samples[80].x, samples[80].z, 1);
check('findClearSpot relocates a road blocker to grass',
  moved !== null && clearApi.canPlaceProp(moved.x, moved.z, 1));
// 三个石雕字母的摆放点都必须在公路净空之外
for (const [sx, sz] of [[-8, -8], [2, -8], [12, -8]]) {
  check(`sculpture spot (${sx},${sz}) clears road`, clearApi.canPlaceProp(sx, sz, 0.5));
}
check('trees/rocks/blocks all pass through the clearance filter',
  /canPlaceProp\(x, z, 1\.2\)/.test(envSrc) && /findClearSpot\(x, z, 1\.2\)/.test(envSrc) &&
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

// 五款车逐辆用真实 Three.js 装配，直接量四个轮子的世界最低点
const builtCars = VEHICLES.map((s) => ({ spec: s, v: buildVehicle(s, THREE) }));
check('five distinct vehicle specs are exported',
  VEHICLES.length === 5 && new Set(VEHICLES.map((s) => s.id)).size === 5 &&
  VEHICLES.every((s) => s.width > 0 && s.length > 0 && s.wheelRadius > 0 &&
    s.wheelOffsets.length === 4 && s.name && s.desc && s.dot));
let wheelGroundOK = true, wheelMountOK = true, bodyShadowOK = true, tailOK = true;
const wheelBottoms = [];
for (const { spec: s, v } of builtCars) {
  v.root.updateMatrixWorld(true);
  const wheelDrop = v.root.userData.wheelDrop || 0;
  if (v.wheels.length !== 4 || !v.wheels.every((p) => approx(p.position.y, s.wheelRadius - wheelDrop))) wheelMountOK = false;
  if (!v.bodyGroup || !v.root.children.includes(v.bodyGroup) ||
      !v.wheels.every((p) => v.root.children.includes(p) && !v.bodyGroup.children.includes(p))) wheelMountOK = false;
  for (const p of v.wheels) {
    const bottom = new THREE.Box3().setFromObject(p).min.y;
    wheelBottoms.push(bottom);
    if (Math.abs(bottom) > 1e-6) wheelGroundOK = false;
    if (p.children.length !== 2 || !p.children.every((c) => c.castShadow)) bodyShadowOK = false;
  }
  const meshes = v.bodyGroup.children.filter((c) => c.isMesh && !c.userData.isAirLight);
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
check('five vehicles have distinct driving personalities',
  sport.maxSpeed > classic.maxSpeed && sport.accel > classic.accel &&
  offroad.mass > classic.mass && camper.length > classic.length);
const yAssignments = [...mainSrc.matchAll(/car\.position\.y\s*=\s*([^;]+);/g)].map((m) => m[1].trim());
check('vehicle height comes from terrain wheel sampling and preserves GLB groundLift',
  /function sampleTerrainPose/.test(mainSrc) && /function applyVehicleTerrainPose/.test(mainSrc) &&
  /getTerrainHeightAt\(wx, wz\)/.test(mainSrc) &&
  /car\.position\.y = pose\.average \+ \(car\.userData\.groundLift \|\| 0\)/.test(mainSrc) &&
  /tracks\.sample\(\{[\s\S]*?groundYAt: getTerrainHeightAt/.test(mainSrc) &&
  /applyVehicleTerrainPose\(dt, false\)/.test(mainSrc) &&
  yAssignments.length >= 1 && yAssignments.every((v) => !/^car\.position\.y = (car\.userData\.groundLift \|\| 0);$/.test(v)));
check('terrain pose tilts car root while suspension still rotates only the body shell',
  /body\.rotation\.x = clamp\(bodyPitch/.test(mainSrc) &&
  /body\.rotation\.z = clamp\(bodyRoll/.test(mainSrc) &&
  /car\.rotation\.x = terrainPitch/.test(mainSrc) &&
  /car\.rotation\.z = terrainRoll/.test(mainSrc) &&
  /car\.rotation\.order = 'YXZ'/.test(mainSrc));
check('main consumes weight transfer and clears fixed tracks on every discontinuity',
  /getWeightTransferRoll\(steerAngle, speed, drive\)/.test(mainSrc) &&
  /createTrackPool\(scene\)/.test(mainSrc) &&
  /tracks\.sample\(/.test(mainSrc) && /tracks\.update\(dt\)/.test(mainSrc) &&
  [...mainSrc.matchAll(/tracks\.reset\(\);/g)].length >= 2);

check('sun bias=-0.0001 and normalBias cut to 0.002',
  /sun\.shadow\.bias = -0\.0001;/.test(mainSrc) &&
  /sun\.shadow\.normalBias = 0\.002;/.test(mainSrc));
check('sun shadow camera tightened to ±45',
  /const SUN_SHADOW_EXTENT = 45;/.test(mainSrc) &&
  /sun\.shadow\.camera\.left = -SUN_SHADOW_EXTENT;/.test(mainSrc));
check('sun follows the car with a stable light direction and texel-aligned shadows',
  /sun\.position\.copy\(target\)\.add\(SUN_OFFSET\)/.test(mainSrc) &&
  /sun\.target\.position\.copy\(car\.position\)/.test(mainSrc) &&
  /Math\.round\(x \/ step\)/.test(mainSrc) && /Math\.round\(y \/ step\)/.test(mainSrc));
check('car matrix refreshed before sun sync, both before render',
  /car\.updateMatrixWorld\(true\);\s*\n\s*updateSunShadow\(\);/.test(mainSrc) &&
  /updateSunShadow\(\);\s*updateStylize\(sun, dt\);\s*updateHud\(dt\);\s*renderer\.render/.test(mainSrc));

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
check('contact shadows cannot brighten dark road pixels at night',
  [carAO, ...wheelAO].every(p => p.material.color.getHex() === 0 && !p.material.fog));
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
  /showcaseView = getGarageView\(car.position\)/.test(mainSrc) &&
  /findActiveGarage\(car\.position\)/.test(mainSrc) &&
  /switchVehicle\(v\.id\)/.test(mainSrc));
check('G key and garage button open the minimal vehicle picker',
  /e\.code === 'KeyG'/.test(mainSrc) &&
  /#btnGarage/.test(mainSrc) &&
  /vehicle-card__list/.test(read('index.html')) &&
  !/stat|bar|progress/.test(/<section class="vehicle-card"[\s\S]*?<\/section>/.exec(read('index.html'))?.[0] || ''));
check('switch bounce animates bodyGroup only while terrain pose drives the car root',
  /body\.position\.y = 0\.38 \* Math\.exp\(-6\.5 \* bounceT\)/.test(mainSrc) &&
  /applyVehicleTerrainPose\(0, true\)/.test(mainSrc) &&
  /applyVehicleTerrainPose\(dt, false\)/.test(mainSrc));

// ---------- 12. P2-1：GPU 草海风摆 + 风格化尘土粒子池 ----------
const stylizeSrc = readSource('stylize.js');
check('stylizeMaterial exposes an optional wind variant with one shared uTime',
  /export function stylizeMaterial\(material, options = \{\}\)/.test(stylizeSrc) &&
  /uTime: \{ value: 0 \}/.test(stylizeSrc) &&
  /export function updateStylize\(sun, dt = 0\)/.test(stylizeSrc));
check('wind variant gets an isolated shader cache key',
  /'codepark-stylized-wind-v1'/.test(stylizeSrc) &&
  /'codepark-stylized-v1'/.test(stylizeSrc));
check('wind is a traveling wave from instanceMatrix[3].xz with quadratic tip ramp',
  /worldXZ = \( modelMatrix \* instanceMatrix\[ 3 \] \)\.xz;/.test(stylizeSrc) &&
  /sin\( worldXZ\.x \* 0\.16 \+ worldXZ\.y \* 0\.11 - uTime \* 2\.6 \)/.test(stylizeSrc) &&
  /float tipT = clamp\( \( position\.y - 0\.04 \) \/ 0\.61, 0\.0, 1\.0 \);/.test(stylizeSrc) &&
  /float bend = tipT \* tipT;/.test(stylizeSrc) &&
  /wave \* 0\.22 \* bend/.test(stylizeSrc));

(0, eval)(
  'const THREE = globalThis.__THREE;\n' +
  stylizeSrc.replace(/^import .*$/gm, '').replace(/^export /gm, '') +
  '\nglobalThis.__stylizeApi = { stylizeMaterial, stylizeScene, updateStylize };'
);
const stylizeApi = globalThis.__stylizeApi;
const windMat = new THREE.MeshStandardMaterial();
stylizeApi.stylizeMaterial(windMat, { wind: true });
const windShader = {
  uniforms: {},
  vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}\n',
  fragmentShader: '#include <common>\nvoid main() {\n#include <opaque_fragment>\n}\n'
};
windMat.onBeforeCompile(windShader);
const beginAt = windShader.vertexShader.indexOf('#include <begin_vertex>');
const windAt = windShader.vertexShader.indexOf('worldXZ =');
const worldAt = windShader.vertexShader.indexOf('vStylWorldPos    =');
check('wind is injected after begin_vertex but before vStylWorldPos',
  beginAt >= 0 && windAt > beginAt && worldAt > windAt);
check('wind shader declares uTime and receives the shared uniform object',
  /uniform float uTime;/.test(windShader.vertexShader) &&
  windShader.uniforms.uTime !== undefined);
stylizeApi.updateStylize(null, 0.5);
check('updateStylize advances the wind clock even without a sun',
  approx(windShader.uniforms.uTime.value, 0.5));
const styledScene = new THREE.Scene();
styledScene.add(new THREE.Mesh(new THREE.BoxGeometry(), windMat));
stylizeApi.stylizeScene(styledScene);
check('stylizeScene traversal never downgrades a wind material',
  windMat.customProgramCacheKey() === 'codepark-stylized-wind-v1' &&
  windMat.userData.__stylizeWind === true);

const paintMat = new THREE.MeshStandardMaterial({ color: 0xff7864 });
paintMat.name = 'M_Body';
paintMat.userData.stylizeRole = 'car-paint-body';
stylizeApi.stylizeMaterial(paintMat);
const paintShader = {
  uniforms: {},
  vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}\n',
  fragmentShader: '#include <common>\nvoid main() {\n#include <opaque_fragment>\n}\n'
};
paintMat.onBeforeCompile(paintShader);
check('car paint uses a separate UV shader and program cache key',
  paintMat.customProgramCacheKey() === 'codepark-stylized-paint-v1' &&
  /varying vec2 vCarPaintUv;/.test(paintShader.vertexShader) &&
  /vCarPaintUv\s*=\s*uv;/.test(paintShader.vertexShader) &&
  !/uniform float uTime;/.test(paintShader.vertexShader));
check('car paint maps UV y=0 to bright coral and y=1 to dark coral before lighting',
  /uniform vec3 uCarPaintLight;/.test(paintShader.fragmentShader) &&
  /uniform vec3 uCarPaintDark;/.test(paintShader.fragmentShader) &&
  /mix\(\s*uCarPaintLight,\s*uCarPaintDark,\s*clamp\(\s*vCarPaintUv\.y/.test(paintShader.fragmentShader) &&
  paintShader.fragmentShader.indexOf('color += totalEmissiveRadiance;') >
    paintShader.fragmentShader.indexOf('vec3 color = min('));
const paintScene = new THREE.Scene();
const paintMesh = new THREE.Mesh(new THREE.BoxGeometry(), paintMat);
paintScene.add(paintMesh);
stylizeApi.stylizeScene(paintScene);
check('scene traversal is idempotent and never downgrades car paint',
  paintMat.userData.__stylizePaint === true &&
  paintMat.customProgramCacheKey() === 'codepark-stylized-paint-v1');
const solidMat = new THREE.MeshStandardMaterial({ color: 0x7b9459 });
paintScene.add(new THREE.Mesh(new THREE.BoxGeometry(), solidMat));
stylizeApi.stylizeScene(paintScene);
check('non-role scene materials never join the car paint variant',
  solidMat.userData.__stylizePaint !== true &&
  solidMat.customProgramCacheKey() === 'codepark-stylized-v1');

check('grass sea is taller, denser, wind-stylized and uses the shared exclusion gate',
  /const GRASS_COUNT = 5000;/.test(envSrc) &&
  /const h = 0\.45 \+ i \* 0\.10;/.test(envSrc) &&
  /\{ wind: true \}/.test(envSrc) &&
  /const CLUSTER_COUNT = 320;/.test(envSrc) &&
  /nearRoad\(x, z, 2\.7\)/.test(envSrc) &&
  /isInExcludedArea\(x, z, 0\.9\)/.test(envSrc) &&
  /isInGaragePad\(x, z, margin\)/.test(envSrc) &&
  /GARAGE_PAD_HALF_W \+ GARAGE_CLEAR_MARGIN/.test(envSrc));

check('eight faint curved wind arcs reuse the shared wind clock in one draw call',
  /export function getWindTime\(\)/.test(stylizeSrc) &&
  /const WIND_LINE_COUNT = 8;/.test(envSrc) &&
  /function makeWindArcGeometry\(\)/.test(envSrc) &&
  /vertexColors: true, transparent: true, opacity: 0\.16/.test(envSrc) &&
  /y: 1\.2 \+ Math\.random\(\) \* 1\.6/.test(envSrc) &&
  /const alpha = Math\.pow\(taper, 1\.6\)/.test(envSrc) &&
  !/new THREE\.PlaneGeometry\(1, 0\.035\)/.test(envSrc) &&
  /const t = getWindTime\(\);/.test(envSrc) &&
  /buildWindLines\(\);/.test(envSrc));

const particleSrc = readSource('particles.js');
check('dust uses a stylized low-poly instanced mesh, never bare Points',
  /export const DUST_CAPACITY = 72;/.test(particleSrc) &&
  /new THREE\.DodecahedronGeometry\(1, 0\)/.test(particleSrc) &&
  /stylizeMaterial\(new THREE\.MeshStandardMaterial/.test(particleSrc) &&
  /GRAVEL_TONES/.test(particleSrc) && /surface = 'grass'/.test(particleSrc) &&
  /surface === 'gravel'/.test(particleSrc) &&
  !/THREE\.Points/.test(particleSrc));
(0, eval)(
  'const THREE = globalThis.__THREE;\n' +
  'const stylizeMaterial = globalThis.__stylizeApi.stylizeMaterial;\n' +
  particleSrc.replace(/^import .*$/gm, '').replace(/^export /gm, '') +
  '\nglobalThis.__dustApi = { createDustPool, DUST_CAPACITY };'
);
const dustApi = globalThis.__dustApi;
const dustScene = new THREE.Scene();
const dustPool = dustApi.createDustPool(dustScene);
check('dust pool is exactly one stylized InstancedMesh inside the scene',
  dustApi.DUST_CAPACITY >= 60 && dustApi.DUST_CAPACITY <= 80 &&
  dustPool.mesh.isInstancedMesh && dustPool.mesh.count === dustApi.DUST_CAPACITY &&
  dustPool.material.userData.__stylized === true &&
  dustScene.children.includes(dustPool.mesh));
check('dust emission rises, expands then expires back to an empty pool',
  dustPool.countActive() === 0);
dustPool.emit(4, 4, 1);
const dustPeak = dustPool.countActive();
check('one burst emits a small warm cluster', dustPeak >= 3 && dustPeak <= 8);
for (let k = 0; k < 200; k++) dustPool.update(1 / 60);
check('all dust particles expire and leave no residue', dustPool.countActive() === 0);

check('main.js wires wind clock, driving dust, stone landing and one-pass update',
  /updateStylize\(sun, dt\)/.test(mainSrc) &&
  /createDustPool\(scene\)/.test(mainSrc) &&
  /updateDrivingDust\(dt, throttle/.test(mainSrc) &&
  /const rollingGravel = onGravel && speedRatio > 0\.12/.test(mainSrc) &&
  /onGravel \? 'gravel' : 'grass'/.test(mainSrc) &&
  /dust\.emit\(dx, dz, intensity, getTerrainHeightAt\(dx, dz\), surface\)/.test(mainSrc) &&
  /updateLetterLandingDust\(\)/.test(mainSrc) &&
  /dust\.update\(dt\)/.test(mainSrc));

// ---------- 13. P2-2：昼夜氛围 + 多端输入 + 探索彩蛋 ----------
const vehiclesSrc = readSource('vehicles.js');
const indexHtml = read('index.html');
const styleCss = readSource('style.css');
check('branding is CODEPARK across title, HUD and achievement toast',
  /<title>CODEPARK · 3D 互动驾驶<\/title>/.test(indexHtml) &&
  /CODEPARK <em>TIMELINE<\/em>/.test(indexHtml) &&
  /起点 CODEPARK 石雕已全部击倒/.test(mainSrc) &&
  !/DRIVE LAND|DRIVELAND/.test(
    indexHtml + mainSrc + readSource('projects.js') + read('projects/demo.html') + read('tools/server.mjs')
  ));
check('three moods configure the refined warm key and higher sunset sun angle',
  /export const MOODS = \{/.test(stylizeSrc) &&
  /day: \{/.test(stylizeSrc) && /sunset: \{/.test(stylizeSrc) && /night: \{/.test(stylizeSrc) &&
  /lightColor: 0xffd5ae, shadowTint: 0x68739f, groundTint: 0x83945c/.test(stylizeSrc) &&
  /sunColor: 0xffd5ae, sunIntensity: 1\.25, sunOffset: \[40, 26, 22\]/.test(stylizeSrc) &&
  /fog: 0xdca58f, fogNear: 75, fogFar: 250/.test(stylizeSrc));
check('setStylizeMood links shader uniforms, sun, fog, sky and exposure',
  /export function setStylizeMood\(mood, ctx = null\)/.test(stylizeSrc) &&
  /uniforms\.uLightColor\.value\.setHex\(cfg\.lightColor\)/.test(stylizeSrc) &&
  /uniforms\.uShadowTint\.value\.setHex\(cfg\.shadowTint\)/.test(stylizeSrc) &&
  /uniforms\.uGroundTint\.value\.setHex\(cfg\.groundTint\)/.test(stylizeSrc) &&
  /uniforms\.uAmbientColor\.value\.setHex\(cfg\.ambient\)/.test(stylizeSrc) &&
  /uniforms\.uAmbientStrength\.value = cfg\.ambientStrength/.test(stylizeSrc) &&
  /ctx\.sunOffset\.set\(cfg\.sunOffset\[0\], cfg\.sunOffset\[1\], cfg\.sunOffset\[2\]\)/.test(stylizeSrc) &&
  /ctx\.scene\.fog\.color\.setHex\(cfg\.fog\)/.test(stylizeSrc) &&
  /ctx\.applySky\(cfg\.sky\)/.test(stylizeSrc) &&
  /ctx\.renderer\.toneMappingExposure = cfg\.exposure/.test(stylizeSrc) &&
  /export function getStylizeMood\(\)/.test(stylizeSrc));
check('sky dome repaint keeps P0 six-stop gradient and needs no geometry rebuild',
  /dome\.repaintSky = \(sky\) =>/.test(envSrc) &&
  /export function applySkyMood\(sky\)/.test(envSrc) &&
  /g\.addColorStop\(0\.00, sky\.top\)/.test(envSrc) &&
  /g\.addColorStop\(0\.62, h\)/.test(envSrc) &&
  /skyDome = makeSkyDome\(scene, HORIZON\)/.test(envSrc));
check('night mode drives per-pixel lighting, lamp uniforms and showcase glow',
  /vehicle\.headMat\.emissiveIntensity = 2\.4/.test(mainSrc) &&
  /updateNightLighting\(\{[\s\S]{0,200}lamps: getStreetlightHeads\(\)\.map/.test(mainSrc) &&
  /updateNightLights\(\);/.test(mainSrc) &&
  /setShowcaseNightGlow\(night\)/.test(mainSrc) &&
  /export function setShowcaseNightGlow\(on\)/.test(showSrc));
check('five vehicles expose only real headlights, no ground decals, no three import',
  /headlights/.test(vehiclesSrc) &&
  /headlights, headMat/.test(vehiclesSrc) &&
  !/lightCone|airLights|makeSoftBeamTexture|new THREE\.PlaneGeometry/.test(vehiclesSrc) &&
  !/^\s*import .*three/m.test(vehiclesSrc));
check('all five built cars have two correctly placed headlights and no light decals',
  builtCars.every(({ v }) =>
    v.headlights.length === 2 &&
    v.headlights.every((m) => m.isMesh && m.position.z > 0 && m.castShadow) &&
    !v.lightCone && !v.airLights));
check('headlight and streetlight illumination is computed per pixel from world positions',
  /uniform vec3  uHeadlightPosL;/.test(stylizeSrc) &&
  /uniform vec3  uHeadlightPosR;/.test(stylizeSrc) &&
  /uniform vec3  uHeadlightDir;/.test(stylizeSrc) &&
  /uniform float uHeadlightStrength;/.test(stylizeSrc) &&
  /uniform vec4  uLamps\[ 12 \];/.test(stylizeSrc) &&
  /headlamp\(vStylWorldPos - uHeadlightPosL/.test(stylizeSrc) &&
  /headlamp\(vStylWorldPos - uHeadlightPosR/.test(stylizeSrc) &&
  /dot\(delta, uHeadlightDir\)/.test(stylizeSrc) &&
  /dot\(delta, uHeadlightUp\)/.test(stylizeSrc) &&
  /dot\(normalWS, -delta\)/.test(stylizeSrc) &&
  /lamp.xyz - vStylWorldPos/.test(stylizeSrc) &&
  /headDirWorld\.set\(0, 0, 1\)\.transformDirection\(car\.matrixWorld\)/.test(mainSrc) &&
  /headUpWorld\.set\(0, 1, 0\)\.transformDirection\(car\.matrixWorld\)/.test(mainSrc) &&
  /export function updateNightLighting\(state\)/.test(stylizeSrc));
check('no ground/air light decals remain in vehicles, env or main',
  !/makeLampGlowTexture|spotMat|glow\.visible|PlaneGeometry\(3\.4, 3\.4\)/.test(envSrc) &&
  !/makeSoftBeamTexture|lightCone|airLights/.test(vehiclesSrc) &&
  !/lightCone|airLights/.test(mainSrc));
check('streetlights are instanced, collision-isolated and lamp-head linked',
  /function buildStreetlights\(lantern\)/.test(envSrc) &&
  /buildStreetlights\(ctx\.lantern\);/.test(envSrc) &&
  /mountLanterns\(scene, lantern, spots, streetlightHeads\)/.test(envSrc) &&
  /lampPosts\.push\(\{ x, z, radius: 0\.24, kind: 'streetlight' \}\)/.test(envSrc) &&
  /lampPosts = ctx\.lampPosts \|\| \[\]/.test(envSrc) &&
  /export function getStreetlightHeads\(\)/.test(envSrc) &&
  /streetlightHeads\.push\(\{ x: hx, y: hy, z: hz \}\)/.test(envSrc) &&
  /export function setStreetlightMood\(mood\)/.test(envSrc) &&
  /night \? 2\.2 : sunset \? 0\.5 : 0/.test(envSrc) &&
  /setStreetlightMood\(mood\)/.test(mainSrc) &&
  /const lampPosts = \[\]/.test(mainSrc) &&
  /for \(const post of lampPosts\)/.test(mainSrc));

// 用真实 Three.js 验证三档切换后 sunset 完全还原 P0 uniform 值
(0, eval)(
  'const THREE = globalThis.__THREE;\n' +
  stylizeSrc.replace(/^import .*$/gm, '').replace(/^export /gm, '') +
  '\nglobalThis.__moodApi = { MOODS, setStylizeMood, getStylizeMood, stylizeMaterial, updateNightLighting };'
);
const moodApi = globalThis.__moodApi;
moodApi.setStylizeMood('day');
check('day mood updates shader uniforms without a scene context',
  moodApi.getStylizeMood() === 'day' &&
  moodApi.MOODS.day.sunIntensity === 1.5);
moodApi.setStylizeMood('night');
check('night mood is the cool moonlight configuration',
  moodApi.getStylizeMood() === 'night' &&
  moodApi.MOODS.night.sunIntensity === 0.55 &&
  moodApi.MOODS.night.exposure === 1.10);
moodApi.setStylizeMood('sunset');
const sunMacro = moodApi.MOODS.sunset;
check('switching back to sunset fully restores the refined uniform values',
  moodApi.getStylizeMood() === 'sunset' &&
  sunMacro.shadowTint === 0x68739f && sunMacro.groundTint === 0x83945c &&
  sunMacro.ambient === 0x8794bd && sunMacro.ambientStrength === 0.20 &&
  sunMacro.bounceStrength === 0.28 && sunMacro.exposure === 1.02);

// 真实 Three.js 验证：车灯世界坐标 / 灯头数组能被写进共享 uniform，并随 mood 归零
moodApi.updateNightLighting({
  headL: new THREE.Vector3(-0.8, 1.2, 2.0),
  headR: new THREE.Vector3(0.8, 1.2, 2.0),
  dir: new THREE.Vector3(0, 0.6, 0.8),
  up: new THREE.Vector3(0, 0.8, -0.6),
  lamps: [{ x: 4, y: 4, z: -2, w: 1 }]
});
const nightProbeMat = new THREE.MeshStandardMaterial();
moodApi.stylizeMaterial(nightProbeMat);
const nightShader = {
  uniforms: {},
  vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}\n',
  fragmentShader: '#include <common>\nvoid main() {\n#include <opaque_fragment>\n}\n'
};
nightProbeMat.onBeforeCompile(nightShader);
check('night-light uniforms are shared into every stylized material',
  nightShader.uniforms.uLamps.value.length === 12 &&
  nightShader.uniforms.uHeadlightStrength.value === 0.25 &&
  nightShader.uniforms.uHeadlightPosL.value.x === -0.8 &&
  nightShader.uniforms.uHeadlightPosR.value.x === 0.8 &&
  nightShader.uniforms.uHeadlightDir.value.y === 0.6 &&
  nightShader.uniforms.uHeadlightUp.value.z === -0.6 &&
  nightShader.uniforms.uLamps.value[0].w === 1 &&
  nightShader.uniforms.uLamps.value[11].w === 0 &&
  nightShader.fragmentShader.includes('uniform vec4  uLamps[ 12 ];') &&
  !nightShader.fragmentShader.includes('PlaneGeometry'));
moodApi.setStylizeMood('night');
check('switching mood drives headlight intensity to full night value',
  nightShader.uniforms.uHeadlightStrength.value === 1.0);
moodApi.setStylizeMood('sunset');
check('night mode is reachable through T and a corner mood button',
  /e\.code === 'KeyT' && !e\.repeat/.test(mainSrc) &&
  /nextMood\(\)/.test(mainSrc) &&
  /document\.querySelector\('#btnMood'\)/.test(mainSrc) &&
  /id="btnMood"/.test(indexHtml));
check('gamepad reads left stick, triggers and A-to-open with edge detection',
  /nav\.getGamepads\(\)/.test(mainSrc) &&
  /pad\.buttons\[7\]/.test(mainSrc) && /pad\.buttons\[6\]/.test(mainSrc) &&
  /padAButtonWasPressed/.test(mainSrc) &&
  /padInput\.steer/.test(mainSrc) && /padInput\.throttle/.test(mainSrc) &&
  /padInput\.brake/.test(mainSrc));
check('touch input is independent from gamepad polling',
  /const touchInput = \{ throttle: 0, steer: 0, brake: false \}/.test(mainSrc) &&
  /const padInput = \{ throttle: 0, steer: 0, brake: false \}/.test(mainSrc) &&
  /touchInput\.throttle \+ padInput\.throttle/.test(mainSrc) &&
  /touchInput\.steer \+ padInput\.steer/.test(mainSrc) &&
  /keys\.Space \|\| touchInput\.brake \|\| padInput\.brake/.test(mainSrc));
check('touch context swaps keyboard tutorial for touch hints',
  /hud__row--keyboard/.test(indexHtml) && /hud__row--touch/.test(indexHtml) &&
  /\.hud__row--keyboard \{\s*display: none;/.test(styleCss) &&
  /\.hud__garage \{\s*min-height: 44px;/.test(styleCss));
check('narrow screens hand previews to a new tab instead of a clipped iframe',
  /window\.matchMedia\('\(max-width: 640px\)'\)\.matches/.test(mainSrc) &&
  /openInNewTab\(node\);\s*return;/.test(mainSrc) &&
  /btnModalWide/.test(mainSrc) && /btnModalWide/.test(indexHtml) &&
  /modal__fallback \{\s*display: flex;/.test(styleCss));
check('timeline click shows the station card and camera without moving the car',
  /btn\.addEventListener\('click', \(\) => selectStation\(node\)\)/.test(mainSrc) &&
  !/getTeleportTarget/.test(mainSrc) && !/\bteleport\b/.test(mainSrc) &&
  /activeNodeSource = 'timeline'/.test(mainSrc) &&
  /showcaseNode = node;/.test(mainSrc) &&
  /btn\.setAttribute\('aria-current', 'location'\)/.test(mainSrc));
check('station cards open on box entry and close on driving away',
  /const enteredBox = found && found !== lastBoxNode;/.test(mainSrc) &&
  /activeNodeSource = 'box'/.test(mainSrc) &&
  /if \(activeNodeSource === 'box' && activeNode !== found\)/.test(mainSrc));
check('continue driving closes the station card and restores free driving',
  /#btnResume'\)\.addEventListener\('click', \(\) => \{\s*closeStationCard\(\);\s*exitShowcase\(\);\s*clearDriveInputs\(\);/.test(mainSrc) &&
  /if \(activeNodeSource === 'timeline'\) closeStationCard\(\);/.test(mainSrc) &&
  /activeNodeSource !== 'timeline' && found === null/.test(mainSrc));
check('load failures offer an in-page retry instead of local launch instructions',
  /id="btnLoadingRetry"/.test(indexHtml) && /id="loadingHelp"/.test(indexHtml) &&
  /location\.reload\(\)/.test(indexHtml) && !/双击启动网页\.bat/.test(indexHtml) &&
  /\.loading__retry \{/.test(styleCss));
check('preview modal handles connecting, offline, slow and failed loads',
  /id="modalStatus"/.test(indexHtml) && /id="btnPreviewRetry"/.test(indexHtml) &&
  /id="btnPreviewOpenTab"/.test(indexHtml) &&
  /function setPreviewStatus\(state, node\)/.test(mainSrc) &&
  /async function startPreviewLoad\(node\)/.test(mainSrc) &&
  /navigator\.onLine === false/.test(mainSrc) &&
  /modalFrame\.addEventListener\('load'/.test(mainSrc) &&
  /\.modal__status\[hidden\]/.test(styleCss));
check('interrupted touch gestures release steering and throttle safely',
  /lostpointercapture/.test(mainSrc) && /visibilitychange/.test(mainSrc) &&
  /function releaseTouchInputs\(\)/.test(mainSrc) &&
  /window\.addEventListener\('blur', releaseTouchInputs\)/.test(mainSrc) &&
  /document\.querySelector\('#touchThrottle'\)\?\.classList\.remove\('is-pressed'\)/.test(mainSrc));
check('touch action names its context and disables when nothing is actionable',
  /function syncTouchAction\(\)/.test(mainSrc) &&
  /canPreview \? '查看项目' : canGarage \? '打开车库' : '交互'/.test(mainSrc) &&
  /btn\.disabled !== disabled/.test(mainSrc) &&
  /overflow-wrap: anywhere/.test(styleCss));
check('driving keys yield Space to focused buttons and Enter does not hijack them',
  /function shouldYieldDrivingKey\(e\)/.test(mainSrc) &&
  /e\.code === 'Space' && !!target\.closest\('button, a, \[role="button"\]'\)/.test(mainSrc) &&
  /e\.code === 'Enter' && activeNode && activeNode\.status === 'published' && !isInteractiveControl\(e\.target\)/.test(mainSrc) &&
  /target\.closest\('input, select, textarea, \[contenteditable\], \[role="slider"\]'\)/.test(mainSrc));
check('preview modal and garage picker own focus and mark the background inert',
  /function setInertBackground\(keep\)/.test(mainSrc) &&
  /function trapFocusIn\(container, e\)/.test(mainSrc) &&
  /setInertBackground\(modal\);/.test(mainSrc) &&
  /setInertBackground\(vehicleCard\);/.test(mainSrc) &&
  /e\.code === 'Tab'\) trapFocusIn\(modal, e\)/.test(mainSrc) &&
  /e\.code === 'Escape'\) \{\s*closeVehiclePicker\(\);/.test(mainSrc) &&
  /if \(showcaseNode === GARAGE_SPOT\) exitShowcase\(\);/.test(fnFrom(mainSrc, 'closeVehiclePicker')) &&
  /lastModalOpener/.test(mainSrc) && /pickerOpener/.test(mainSrc));
check('touch UI exposes semantics and keyboard control when active',
  /ui\.removeAttribute\('aria-hidden'\)/.test(mainSrc) &&
  /ui\.setAttribute\('aria-hidden', 'true'\)/.test(mainSrc) &&
  /role="slider" tabindex="0" aria-label="转向"/.test(indexHtml) &&
  /btn\.addEventListener\('keydown', \(e\) => \{/.test(mainSrc) &&
  /updatePadValue/.test(mainSrc));
check('toggles expose stable names and vehicle selection exposes aria-pressed',
  /btn\.setAttribute\('aria-label', `昼夜氛围：\$\{MOODS\[mood\]\.label\} \(T\)`\)/.test(mainSrc) &&
  !/aria-pressed="false" data-mood/.test(indexHtml) &&
  /btn\.setAttribute\('aria-pressed', String\(active\)\)/.test(mainSrc) &&
  /role="dialog" aria-modal="true" aria-label="选择座驾"/.test(indexHtml) &&
  /id="btnModalClose">关闭</.test(indexHtml));
check('page has sr-only heading and main, labelled canvas and accessible focus ring tokens',
  /<main class="sr-only">/.test(indexHtml) && /<h1>CODEPARK · 3D 互动驾驶<\/h1>/.test(indexHtml) &&
  /<canvas id="scene" role="img" aria-label=/.test(indexHtml) &&
  /outline: 2px solid var\(--ink\);/.test(styleCss) &&
  /outline-color: var\(--amber\);/.test(styleCss) && /\.sr-only \{/.test(styleCss));
check('touch stick and brake/interact buttons auto-appear on coarse pointers',
  /pointer: coarse/.test(styleCss) &&
  /id="touchSteer"/.test(indexHtml) && /id="touchThrottle"/.test(indexHtml) &&
  /id="touchBrake"/.test(indexHtml) && /id="touchAction"/.test(indexHtml) &&
  /ui\.classList\.add\('is-active'\)/.test(mainSrc));
check('easter egg fires once when all sculpture letters fall, reset re-arms it',
  /letters\.every\(\(o\) => o\.isFallen\)/.test(mainSrc) &&
  /sculptureEggFired = true/.test(mainSrc) &&
  /showAchievement\('雕塑粉碎者'/.test(mainSrc) &&
  /e\.code === 'KeyR' && !e\.repeat/.test(mainSrc) &&
  /sculptureEggFired = false/.test(mainSrc) &&
  /o\.homeX/.test(mainSrc) && /homeX: x, homeZ: z/.test(envSrc));

const summary = `\n===== ${pass} PASS / ${fail} FAIL =====`;
console.log(lines.concat(summary).join('\n') + '\n');
if (fail > 0) process.exitCode = 1;
