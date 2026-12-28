import * as THREE from 'three';
import { SITE_TITLE } from './projects.js';
import { FontLoader } from '../vendor/FontLoader.js';
import { TextGeometry } from '../vendor/TextGeometry.js';

/* ============================================================
 * statues.js · 开屏 3D 圆润木雕
 * ------------------------------------------------------------
 * 首选本地 helvetiker_bold 字体 + TextGeometry 生成经典圆润加粗无衬线立体字；
 * 字体缺失时回退到自绘矢量字形（真实斜线 + absellipse 圆弧），绝不出现像素台阶。
 * 每个字母独立成组、可撞倒；倒地碰撞盒每帧由 Box3.setFromObject 从真实世界
 * 矩阵取得，视觉模型与碰撞盒永远 100% 重合。
 * ============================================================ */

const clamp = (v, a, b) => Math.min(Math.max(v, a), b);
const LETTER_FALL_GRAVITY = 8.5;
const LETTER_KNOCK_MIN = 0.8;

const FONT_URL = new URL('../vendor/helvetiker_bold.typeface.json', import.meta.url).href;
const FONT_SIZE = 6.0;     // 原始字体尺寸；最终高度统一由包围盒缩放锁定
// 场景里的最终尺寸：比小车略高一点、精致协调，厚度不到 1 个单位
export const LETTER_HEIGHT = 2.2;
export const LETTER_DEPTH = 0.65;
const targetH = LETTER_HEIGHT;
const targetD = LETTER_DEPTH;
const BEVEL = 0.045;
const GAP = 0.95;          // 字母之间留出空隙，站立时互不紧贴
const SPACE_W = 1.7;
const SCULPT_X = 18;       // 起点环岛旁侧草地开阔处，整排避开公路出口
const SCULPT_Z = -8;
// 开局相机在 -Z 朝 +Z 看（屏幕右 = -X）。整排绕中心转 180°，
// 让字母正面朝向相机，且从左到右正常拼出 CODEPARK。
export const SCULPT_YAW = Math.PI;

// 含明显圆弧的字母：OBB 可略微收紧，避免弧形外缘留下"空气角"
const ROUND_GLYPHS = new Set(['B', 'C', 'D', 'G', 'J', 'O', 'P', 'Q', 'R', 'S', 'U']);

// 矢量兜底字形：宽 10 × 高 14，y 向上。stroke = 折线路径，ring = 椭圆环（O/Q）。
const STROKE = 1.85;
export const VECTOR_GLYPHS = {
  A: { strokes: [[[0, 0], [3.45, 14]], [[10, 0], [6.55, 14]], [[1.85, 5.6], [8.15, 5.6]]] },
  B: { strokes: [
    [[0, 0], [0, 14]],
    [[0, 14], [7.0, 14], [9.2, 12.4], [9.2, 9.6], [7.0, 7.8], [0, 7.8]],
    [[0, 7.8], [7.3, 7.8], [9.4, 6.1], [9.4, 1.8], [7.0, 0], [0, 0]]
  ] },
  C: { strokes: [[[9.4, 11.8], [7.4, 13.3], [5, 14], [2.6, 13.1], [0.7, 10.7], [0, 8.2], [0, 5.8], [0.7, 3.3], [2.6, 0.9], [5, 0], [7.4, 0.7], [9.4, 2.2]]] },
  D: { strokes: [
    [[0, 0], [0, 14]],
    [[0, 14], [5.8, 14], [8.8, 12.1], [9.6, 9], [9.6, 5], [8.8, 1.9], [5.8, 0], [0, 0]]
  ] },
  E: { strokes: [[[9, 14], [0, 14], [0, 0], [9, 0]], [[0, 7.1], [7.0, 7.1]]] },
  F: { strokes: [[[0, 0], [0, 14], [9, 14]], [[0, 7.4], [7.0, 7.4]]] },
  G: { strokes: [
    [[9.4, 11.8], [7.4, 13.3], [5, 14], [2.6, 13.1], [0.7, 10.7], [0, 8.2], [0, 5.8], [0.7, 3.3], [2.6, 0.9], [5, 0], [7.4, 0.7], [9.4, 2.2]],
    [[9.4, 7.6], [5.1, 7.6], [5.1, 3.5], [9.3, 3.5]]
  ] },
  H: { strokes: [[[0, 0], [0, 14]], [[10, 0], [10, 14]], [[0, 7.1], [10, 7.1]]] },
  I: { strokes: [[[0, 14], [10, 14]], [[5, 14], [5, 0]], [[0, 0], [10, 0]]] },
  J: { strokes: [[[8.4, 14], [8.4, 3.4], [6.9, 1.0], [4.2, 0], [2.0, 0.9], [0.4, 3.0]]] },
  K: { strokes: [[[0, 0], [0, 14]], [[10, 14], [0.2, 5.5]], [[3.0, 8.3], [10, 0]]] },
  L: { strokes: [[[0, 14], [0, 0], [9.2, 0]]] },
  M: { strokes: [[[0, 0], [0, 14], [5, 6.0], [10, 14], [10, 0]]] },
  N: { strokes: [[[0, 0], [0, 14], [10, 0], [10, 14]]] },
  O: { rings: [{ cx: 5, cy: 7, rx: 4.3, ry: 6.2, t: STROKE }] },
  P: { strokes: [
    [[0, 0], [0, 14]],
    [[0, 14], [7.0, 14], [9.4, 12.4], [9.4, 9.4], [7.0, 7.8], [0, 7.8]]
  ] },
  Q: {
    rings: [{ cx: 5, cy: 7, rx: 4.3, ry: 6.2, t: STROKE }],
    strokes: [[[6.4, 3.4], [10, 0]]]
  },
  R: { strokes: [
    [[0, 0], [0, 14]],
    [[0, 14], [7.0, 14], [9.4, 12.4], [9.4, 9.4], [7.0, 7.8], [0, 7.8]],
    [[4.6, 7.8], [10, 0]]
  ] },
  S: { strokes: [[[9.4, 12.2], [7.2, 14], [2.8, 14], [0.6, 12.2], [0.2, 10.0], [2.3, 8.2], [7.7, 6.2], [9.8, 4.2], [9.4, 1.8], [7.2, 0], [2.8, 0], [0.6, 1.8]]] },
  T: { strokes: [[[0, 14], [10, 14]], [[5, 14], [5, 0]]] },
  U: { strokes: [[[0, 14], [0, 4.2], [1.4, 1.2], [5, 0], [8.6, 1.2], [10, 4.2], [10, 14]]] },
  V: { strokes: [[[0, 14], [5, 0], [10, 14]]] },
  W: { strokes: [[[0, 14], [2.2, 0], [5, 8.4], [7.8, 0], [10, 14]]] },
  X: { strokes: [[[0, 14], [10, 0]], [[10, 14], [0, 0]]] },
  Y: { strokes: [[[0, 14], [5, 7], [10, 14]], [[5, 7], [5, 0]]] },
  Z: { strokes: [[[0, 14], [10, 14], [0, 0], [10, 0]]] },
  ' ': { strokes: [] }
};

// 折线加宽成闭合多边形：每个折点取前后方向平均法线做斜接，斜边直接 lineTo。
export function strokeShape(points, thickness = STROKE, scale = 1) {
  const half = thickness / 2;
  const left = [];
  const right = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    let dx = next[0] - prev[0];
    let dy = next[1] - prev[1];
    const len = Math.hypot(dx, dy) || 1;
    dx /= len;
    dy /= len;
    const nx = -dy * half;
    const ny = dx * half;
    left.push([(p[0] + nx) * scale, (p[1] + ny) * scale]);
    right.push([(p[0] - nx) * scale, (p[1] - ny) * scale]);
  }
  const s = new THREE.Shape();
  s.moveTo(left[0][0], left[0][1]);
  for (let i = 1; i < left.length; i++) s.lineTo(left[i][0], left[i][1]);
  for (let i = right.length - 1; i >= 0; i--) s.lineTo(right[i][0], right[i][1]);
  s.closePath();
  return s;
}

// 圆弧环（absellipse 平滑曲线，无多边形折角）
export function ringShape(cx, cy, rx, ry, thickness, scale = 1) {
  const s = new THREE.Shape();
  s.absellipse(cx * scale, cy * scale, rx * scale, ry * scale, 0, Math.PI * 2, false, 0);
  const hole = new THREE.Path();
  hole.absellipse(cx * scale, cy * scale, (rx - thickness) * scale, (ry - thickness) * scale,
    0, Math.PI * 2, true, 0);
  s.holes.push(hole);
  return s;
}

export function glyphShapes(char, scale = 1) {
  const key = String(char || ' ').toUpperCase();
  const g = VECTOR_GLYPHS[key] || VECTOR_GLYPHS[' '];
  const shapes = [];
  for (const stroke of g.strokes || []) shapes.push(strokeShape(stroke, STROKE, scale));
  for (const ring of g.rings || []) {
    shapes.push(ringShape(ring.cx, ring.cy, ring.rx, ring.ry, ring.t, scale));
  }
  return shapes;
}

export function glyphHasInk(char) {
  return glyphShapes(char, 1).length > 0;
}

// 浅灰白花岗岩 / 混凝土颗粒质感：细噪点 + 稀疏矿物斑点
function makeTimberTexture(renderer) {
  // One shared plank texture. Curved grain around knots and a dark seam
  // between boards stay attached to the letters as they tumble.
  const size = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = size;
  const ctx = cv.getContext('2d');
  const img = ctx.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / 64);
    for (let x = 0; x < size; x++) {
      const dx = (x - 70 - (row * 139) % 358) * .41;
      const dy = y % 64 - 31;
      const r = Math.sqrt(dx*dx + dy*dy);
      const grain = y + 2.1*Math.sin(x*.023+row) + 4*Math.sin(x*.009+row) +
        9 * Math.exp(-r*r/370) * Math.sign(dy);
      const streak = Math.sin(grain*.54) + .58*Math.sin(grain*1.32+x*.012);
      const seam = y%64 < 2 ? .53 : y%64 < 4 ? 1.15 : 1;
      const value = (1 + streak*.068 - (row%3)*.053 - (r<4 ? .38 : 0)) * seam;
      const offset = 4 * (y*size+x);
      img.data[offset] = 243*value;
      img.data[offset+1] = 164*value;
      img.data[offset+2] = 80*value;
      img.data[offset+3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (renderer && renderer.capabilities) tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 单个字母的挤出几何体：优先字体（贝塞尔圆润轮廓），失败回退自绘矢量。
// 统一平移到「底部中心 + Z 中心」，方便挂到倒地枢轴上。
function makeLetterGeometry(char, font) {
  const opts = {
    // 本地 TextGeometry 会用 height 覆盖 depth，两者同时给 0.65 才不会被改成默认 50
    height: 0.65,
    depth: 0.65,
    bevelEnabled: true,
    bevelThickness: BEVEL,
    bevelSize: BEVEL,
    bevelOffset: 0,
    bevelSegments: 2,
    curveSegments: 12,
    steps: 1
  };
  let geo;
  if (font) {
    geo = new TextGeometry(char, Object.assign({ font, size: FONT_SIZE }, opts));
  } else {
    geo = new THREE.ExtrudeGeometry(glyphShapes(char, 0.30), opts);
  }

  // 双重保险：字体解析、倒角、Three 版本差异都可能改变原始尺寸，
  // 所以一律按真实包围盒强制缩放，保证最终只有 2.2 高、0.65 厚。
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const rawW = Math.max(0.01, bb.max.x - bb.min.x);
  const rawH = Math.max(0.01, bb.max.y - bb.min.y);
  const rawD = Math.max(0.01, bb.max.z - bb.min.z);
  const sXY = targetH / rawH;
  const sZ = targetD / rawD;
  geo.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  const { position, normal, uv } = geo.attributes;
  const tint = new THREE.Color();
  const colors = new Float32Array(position.count*3);
  for (let i = 0; i < position.count; i++) {
    const nz = Math.abs(normal.getZ(i));
    tint.setHex(nz > .99 ? 0xffffff : nz > .12 ? 0xffdc98 : 0x96594a);
    tint.toArray(colors, i*3);
    uv.setXY(i, (position.getX(i)*sXY + position.getZ(i)*sZ) / 3.4,
      (position.getY(i)*sXY + .035) / 2.52);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors,3));
  return {
    geo,
    // w/h/d 是缩放后在场景里的真实尺寸，排版和碰撞盒都按它计算
    w: rawW * sXY, h: rawH * sXY, d: rawD * sZ,
    rawW, rawH, rawD, sXY, sZ
  };
}

function createLetters(ctx, font) {
  const chars = [...String(SITE_TITLE || '').toUpperCase()];
  const woodMat = new THREE.MeshStandardMaterial({
    map: makeTimberTexture(ctx.renderer), vertexColors: true, roughness: 0.9, metalness: 0
  });

  // 先生成所有几何体并按「缩放后的真实字宽」排版，保证字距均匀、站立时不互相紧贴
  const items = chars.map((ch) => (ch === ' ' || !glyphHasInk(ch)) ? null : makeLetterGeometry(ch, font));
  const advanceFor = (item) => (item ? item.w : SPACE_W) + GAP;
  let total = -GAP;
  for (const item of items) total += advanceFor(item);
  let cursor = SCULPT_X - total / 2;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const advance = advanceFor(item);
    if (item) {
      // 排版镜像到 SCULPT_X 另一侧：世界 +X 在开局屏幕上是左侧，
      // 因此让字母在 +X 递减方向排列，才能从左到右读出 CODEPARK。
      const charX = 2 * SCULPT_X - (cursor + item.w / 2);
      const { w, h, d, sXY, sZ } = item;

      // root 负责平移/转向；非等比缩放放在旋转铰链【内部】，
      // 这样倒地时是纯旋转，不会被父级缩放剪切成变形的长条。
      const root = new THREE.Group();
      root.position.set(charX, 0, SCULPT_Z);
      root.rotation.y = SCULPT_YAW;   // 正面朝向开局相机，避免读到镜像的 KRAPEDOC
      const pivot = new THREE.Group();
      pivot.position.z = d / 2;
      const content = new THREE.Group();
      content.position.z = -d / 2;
      const mesh = new THREE.Group();
      mesh.scale.set(sXY, sXY, sZ);
      const letter = new THREE.Mesh(item.geo, woodMat);
      letter.castShadow = true;
      letter.receiveShadow = true;
      mesh.add(letter);
      content.add(mesh);
      pivot.add(content);
      root.add(pivot);
      ctx.scene.add(root);

      const shadow = ctx.makeContactShadow(charX, SCULPT_Z, Math.max(w * 0.62, 0.7), 0.26);
      const o = {
        mesh: root, pivot, isLetter: true, meshY: 0,
        glyph: chars[i], obbTight: ROUND_GLYPHS.has(chars[i]) ? 0.92 : 1,
        w, h, d, baseW: w, baseH: h, baseD: d,
        letterW: w, letterH: h, depth: d,
        x: charX, z: SCULPT_Z, baseX: charX, baseZ: SCULPT_Z,
        minY: 0, maxY: h,
        vx: 0, vz: 0, mass: 18,
        tiltX: 0, tiltZ: 0, tiltVelX: 0, tiltVelZ: 0,
        isFallen: false, fallAngle: 0, fallVel: 0,
        fallDirX: 0, fallDirZ: 0, spinY: 0, yaw: SCULPT_YAW,
        homeX: charX, homeZ: SCULPT_Z,
        shadow, shadowBase: 0.26,
        box: new THREE.Box3()
      };
      syncLetterCollision(o);
      ctx.obstacles.push(o);
    }
    cursor += advance;
  }
}

// 字母 2D OBB（定向包围盒）：跟随真实 fallAngle 与 yaw，半尺寸贴合字母站立/倒地的
// 真实长宽，不叠加任何空气外扩（圆弧字母乘以 obbTight=0.92 再收紧弧形外缘）。
// 中心由 baseX/baseZ + 绕底边 pivot 倒下的 z 偏移算出，与视觉几何中心严格重合。
export function letterOBB(o) {
  const H = o.baseH ?? o.h ?? 0;
  const T = o.baseD ?? o.d ?? 0;
  const W = o.baseW ?? o.w ?? 0;
  const angle = o.fallAngle || 0;
  const yaw = o.yaw || 0;
  const sinF = Math.sin(angle);
  const cosF = Math.cos(angle);
  // 倒地时字母绕位于 z=T/2 的底边铰链旋转：中心沿局部 +Z 偏移 zc
  const zc = T / 2 + (H * sinF - T * cosF) / 2;
  // 局部 Z 方向的真实投影长度（站立=T，倒地=H），X 方向始终为 W
  const localD = H * sinF + T * cosF;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const tight = o.obbTight ?? 1;
  return {
    cx: o.baseX + zc * s,
    cz: o.baseZ + zc * c,
    c, s,
    hw: Math.max(0.05, W / 2 * tight),
    hd: Math.max(0.05, localD / 2 * tight)
  };
}

// 字体异步加载：成功用圆润 helvetiker_bold，失败/超时回退自绘矢量字形。
// done 标志确保两条路径不会重复创建字母。
export function buildSiteTitleSculpture(ctx) {
  let done = false;
  const finish = (font) => {
    if (done) return;
    done = true;
    createLetters(ctx, font);
  };
  setTimeout(() => finish(null), 2500);
  try {
    new FontLoader().load(FONT_URL, (font) => finish(font), undefined, () => finish(null));
  } catch {
    finish(null);
  }
}

// 真正的世界包围盒同步：先刷新矩阵，再直接 setFromObject。
export function syncLetterCollision(o) {
  if (!o.mesh || !o.box || typeof o.box.setFromObject !== 'function') return;
  o.mesh.updateMatrixWorld(true);
  o.box.setFromObject(o.mesh);
  o.x = (o.box.min.x + o.box.max.x) / 2;
  o.z = (o.box.min.z + o.box.max.z) / 2;
  o.w = Math.max(0.01, o.box.max.x - o.box.min.x);
  o.d = Math.max(0.01, o.box.max.z - o.box.min.z);
  o.minY = Math.max(0, o.box.min.y);
  o.maxY = Math.max(0.02, o.box.max.y);
}

export function knockDownLetter(o, dirX, dirZ, strength) {
  if (!o.isLetter || o.isFallen) return;
  const len = Math.hypot(dirX, dirZ);
  if (len < 1e-6 || strength < LETTER_KNOCK_MIN) return;
  o.isFallen = true;
  o.fallDirX = dirX / len;
  o.fallDirZ = dirZ / len;
  o.fallVel = clamp(1.8 + strength * 0.22, 2.2, 5.2);
  o.spinY = clamp((Math.random() - 0.5) * 0.44, -0.22, 0.22);
  o.yaw = Math.atan2(o.fallDirX, o.fallDirZ) + o.spinY;
  o.mesh.rotation.y = o.yaw;
}

// 木雕字母倒地动画 + 每帧真实包围盒刷新 + 接触阴影跟随淡出
export function updateFallenLetters(dt, obstacles) {
  const HALF_PI = Math.PI / 2;
  for (const o of obstacles) {
    if (!o.isLetter) continue;

    if (o.isFallen && o.fallAngle < HALF_PI) {
      o.fallVel += LETTER_FALL_GRAVITY * dt;
      o.fallAngle += o.fallVel * dt;
      if (o.fallAngle >= HALF_PI) {
        o.fallAngle = HALF_PI;
        if (o.fallVel > 0.75) o.fallVel = -o.fallVel * 0.22;
        else o.fallVel = 0;
      } else if (o.fallAngle < 0) {
        o.fallAngle = 0;
        o.fallVel = Math.abs(o.fallVel) * 0.35;
      }
    }

    if (o.pivot) o.pivot.rotation.x = o.fallAngle;
    syncLetterCollision(o);

    if (o.shadow) {
      o.shadow.position.x = o.x;
      o.shadow.position.z = o.z;
      const drift = Math.hypot(o.x - o.homeX, o.z - o.homeZ);
      const t = o.fallAngle / HALF_PI;
      const fade = clamp(1 - drift / 7 - t * 0.45, 0, 1);
      o.shadow.material.opacity = o.shadowBase * fade;
      o.shadow.scale.setScalar(1 + t * 0.35);
    }
  }
}
