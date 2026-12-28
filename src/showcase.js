import { mountBlogSign } from './blog-sign.js';
import * as THREE from 'three';
import { TIMELINE_NODES } from './projects.js';
import { mountGarageModel } from './garage-model.js';

/* ============================================================
 * showcase.js · Bruno Simon 风格 3D 项目展架 + 路侧停车框
 * ------------------------------------------------------------
 * 巡回放映巴士和可替换的立体站名（整块展板注册为一个不可移动的静态 AABB，
 * 覆盖车轮、屏幕与车身，杜绝从中间穿模）、顶部标题灯牌、
 * MeshBasicMaterial 明亮大屏（真实截图优先，兜底明亮卡片 / 筹备海报）、
 * 虚线停车框 + 地面箭头、可撞飞路锥。
 * 同时提供停车检测与展示视角目标点给主循环使用。
 * ============================================================ */

export const PARK_W = 7.2;
export const PARK_D = 6.0;
export const PARK_HALF_W = PARK_W / 2;
export const PARK_HALF_D = PARK_D / 2;

const BOARD_W = 6.4;
const BOARD_H = 4.0;
const BOARD_CY = 3.0;
// Keep the bus canopy outside the parking bay and reserve the full bumper-to-ladder span.
export const BOARD_BACK = PARK_HALF_D + 3.15;
export const BOARD_HALF_W = 5.7;
export const BOARD_CLEAR_HALF_D = 2;

const showcases = [];
let targetScene = null;

function fitFont(ctx, text, max, start, family) {
  let size = start;
  ctx.font = `bold ${size}px ${family}`;
  while (ctx.measureText(text).width > max && size > 18) {
    size -= 3;
    ctx.font = `bold ${size}px ${family}`;
  }
  return size;
}

function finishTexture(cv, renderer) {
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (renderer && renderer.capabilities) tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

// 浏览器顶栏（三种屏幕共用）：三个小圆点 + 地址栏
function drawBrowserBar(ctx, W, light) {
  ctx.fillStyle = light ? '#f0f3f2' : '#e8eceb';
  ctx.fillRect(0, 0, W, 74);
  const dots = ['#ff6b6b', '#ffd166', '#5fd39a'];
  dots.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(40 + i * 34, 37, 11, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.fillStyle = light ? '#ffffff' : '#dfe5e3';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(150, 19, W - 210, 36, 18);
  else ctx.rect(150, 19, W - 210, 36);
  ctx.fill();
  ctx.fillStyle = '#7a8a86';
  ctx.font = '22px "Segoe UI", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('localhost:3000 / projects', 176, 38);
  ctx.fillStyle = light ? '#dfe5e3' : '#d3dad8';
  ctx.fillRect(0, 74, W, 3);
}

// 已发布项目兜底：明亮清新的模拟博客网页卡片（绝不黑屏）
export function makeBlogCardTexture(node, renderer) {
  const W = 1024;
  const H = 640;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const ctx = cv.getContext('2d');

  ctx.fillStyle = '#fbfcfa';
  ctx.fillRect(0, 0, W, H);
  drawBrowserBar(ctx, W, true);

  // 顶部彩色横幅
  const band = ctx.createLinearGradient(0, 77, W, 220);
  band.addColorStop(0, '#8fd6bf');
  band.addColorStop(1, '#4fa98c');
  ctx.fillStyle = band;
  ctx.fillRect(0, 77, W, 150);
  ctx.fillStyle = 'rgba(255,255,255,.22)';
  ctx.beginPath();
  ctx.arc(880, 120, 88, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(790, 190, 60, 0, Math.PI * 2);
  ctx.fill();

  // 日期徽章
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(54, 110, 250, 52, 26);
  else ctx.rect(54, 110, 250, 52);
  ctx.fill();
  ctx.fillStyle = '#2f8d72';
  ctx.font = 'bold 27px "Segoe UI", "Microsoft YaHei", sans-serif';
  ctx.fillText(node.date, 78, 137);

  // 大标题
  ctx.fillStyle = '#1e323a';
  fitFont(ctx, node.title, W - 110, 88, '"Microsoft YaHei", "Segoe UI", sans-serif');
  ctx.fillText(node.title, 54, 330);

  // 模拟博客配图与正文排版
  ctx.fillStyle = '#e7eee9';
  ctx.fillRect(54, 372, 430, 186);
  const pic = ctx.createLinearGradient(54, 372, 484, 558);
  pic.addColorStop(0, '#bfe2d2');
  pic.addColorStop(1, '#7fb69e');
  ctx.fillStyle = pic;
  ctx.fillRect(66, 384, 406, 162);
  ctx.fillStyle = 'rgba(255,255,255,.34)';
  ctx.fillRect(96, 424, 170, 14);
  ctx.fillRect(96, 454, 250, 10);
  ctx.fillRect(96, 478, 210, 10);

  ctx.fillStyle = '#b9c8c0';
  ctx.fillRect(520, 376, 450, 22);
  ctx.fillStyle = '#d9e2dc';
  ctx.fillRect(520, 416, 450, 14);
  ctx.fillRect(520, 446, 380, 14);
  ctx.fillRect(520, 490, 450, 14);
  ctx.fillRect(520, 520, 330, 14);
  ctx.fillStyle = '#4fa98c';
  ctx.fillRect(520, 556, 180, 30);

  // 底部提示条
  ctx.fillStyle = '#23423a';
  ctx.fillRect(0, 580, W, 60);
  ctx.fillStyle = '#d8f6ea';
  ctx.font = 'bold 32px "Segoe UI", sans-serif';
  ctx.fillText('PRESS [E] TO VISIT', 54, 612);

  return finishTexture(cv, renderer);
}

// 两张 16:10 乡间明信片，筹备状态不显示虚构的进度。
export function makeMaintenanceTexture(node, renderer) {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 640;
  const c = cv.getContext('2d');
  const dusk = node.poster === 'balloon';
  const ink = dusk ? '#542f42' : '#19484b';
  const paper = '#fff5da';
  function shape(color, path) {
    c.fillStyle = color;
    c.fill(new Path2D(path));
  }
  function dot(x, y, radius, color) {
    c.fillStyle = color;
    c.beginPath();
    c.arc(x, y, radius, 0, Math.PI * 2);
    c.fill();
  }
  const sky = c.createLinearGradient(0, 20, 0, 480);
  sky.addColorStop(0, dusk ? '#a29ac9' : '#72bfd0');
  sky.addColorStop(.67, dusk ? '#ffb590' : '#f7ecc5');
  sky.addColorStop(1, '#ffe6ac');
  c.fillStyle = paper;
  c.fillRect(0, 0, 1024, 640);
  c.beginPath();
  c.rect(18, 18, 988, 604);
  c.clip();
  c.fillStyle = sky;
  c.fillRect(0, 0, 1024, 640);
  dot(775, 251, 125, '#ffe799');
  for (const [x,y,k] of [[115,95,.68],[439,92,.36],[630,307,.61],[904,170,.67],[110,330,.45]]) {
    c.save();
    c.translate(x,y);
    c.scale(k,k);
    shape(paper, 'M-145 0 Q-104 -14 -88 -11 Q-74 -39 -43 -27 C-23 -95 48 -83 58 -37 Q105 -45 113 -13 L168 0Z');
    c.restore();
  }
  shape(dusk ? '#bc7981' : '#70a6a0', 'M0 398L80 344 179 383 316 337 432 361 567 311 636 329 753 247 849 333 956 261 1024 288V640H0Z');
  shape(paper, 'M691 290L753 247 812 300 766 277 754 293 740 278Z M913 291L956 261 1006 280 960 275 946 285 938 279Z');
  if (dusk) {
    shape(ink, 'M748 222L762 270 784 270 800 222 805 222 789 276 785 298 759 298 743 222Z');
    shape('#d95540', 'M745 242C715 195 665 165 682 105C701 24 836 19 864 105C882 163 832 198 801 242Z');
    shape(paper, 'M753 242C734 193 674 85 773 47C874 85 811 193 794 242Z');
    shape('#ec7843', 'M766 242Q736 96 773 47Q810 96 780 242Z');
    shape('#904333', 'M742 235H804L799 248H747Z');
  } else {
    // The nested V sits just above the ridge.
    shape('#27885e', 'M655 95H890L773 297Z');
    shape('#213f49', 'M701 95H845L773 219Z');
    shape('#ffe799', 'M747 95H799L773 140Z');
  }
  shape(dusk ? '#895272' : '#3b8072', 'M0 422Q167 327 382 408T780 360Q911 297 1024 369V640H0Z');
  shape(dusk ? '#d57655' : '#9eba57', 'M0 478 Q218 427 483 454 Q836 383 1024 402V640H0Z');
  shape('#ffda81', 'M319 630C393 536 836 518 575 474Q501 463 694 431Q551 470 618 468C975 500 549 559 530 630Z');
  shape(ink, 'M0 489Q280 503 367 580L214 640H0Z M1024 446Q784 486 572 640H1024Z');
  for (const [x,y,k] of [[31,538,1.26],[99,571,.98],[225,575,.52],[821,543,.88],[925,512,1.53],[990,526,1.13]]) {
    c.save();
    c.translate(x,y);
    c.scale(k,k);
    shape(ink, 'M-5 0V-27H-49L-25 -75H-41L-18 -121H-30L0 -193 30 -121H18L41 -75H25L49 -27H5V0Z');
    c.restore();
  }
  for (let i = 0; i < 90; i++) {
    const x = (i * 317) % 1000, y = 527 + (i * 53) % 96;
    if (x < 280 || x > 762) dot(x, y, 2 + i % 4, i % 3 ? '#f7bc47' : paper);
  }
  c.textAlign = 'center';
  c.fillStyle = ink;
  c.font = 'bold 38px Georgia, serif';
  c.fillText(dusk ? 'CREATIVE LAB' : 'VUE', 346, 189);
  c.font = 'bold 88px "Microsoft YaHei", sans-serif';
  c.fillText('筹备中', 346, 290);
  return finishTexture(cv, renderer);
}

export function makeScreenTexture(node, renderer) {
  return node.status === 'published'
    ? makeBlogCardTexture(node, renderer)
    : makeMaintenanceTexture(node, renderer);
}

// 顶部灯牌：项目名清晰写在横梁上
function makeTitleTexture(node, renderer) {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 180;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#2f3b42';
  ctx.fillRect(0, 0, 1024, 180);
  ctx.fillStyle = '#54e3c1';
  ctx.fillRect(0, 0, 1024, 10);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#e8f6f1';
  fitFont(ctx, node.title, 930, 84, '"Microsoft YaHei", "Segoe UI", sans-serif');
  ctx.fillText(node.title, 512, 98);
  return finishTexture(cv, renderer);
}

function makeDashedParkingFrame(cx, cz, color) {
  const seg = 0.46;
  const step = seg + 0.32;
  const hx = PARK_HALF_W - 0.12;
  const hz = PARK_HALF_D - 0.12;
  // P1-2：虚线框是纯静态重复段，收集进共享实例池（1 draw 承载全部展板/车位虚线）。
  // 单位盒 + setMatrixAt 承载每段长度/朝向，MeshBasicMaterial 不参与 stylize。
  const dash = getDashBatch(color);
  const d = dash.dummy;
  const addSeg = (x, z, sx, sz) => {
    if (dash.count >= dash.cap) return;
    d.position.set(x, 0.055, z);
    d.rotation.set(0, 0, 0);
    d.scale.set(sx, 0.015, sz);
    d.updateMatrix();
    dash.mesh.setMatrixAt(dash.count, d.matrix);
    dash.count++;
  };
  for (let u = -hx; u <= hx; u += step) {
    const len = Math.min(seg, hx - u + seg);
    for (const z of [-hz, hz]) addSeg(cx + u + len / 2, cz + z, len, 0.1);
  }
  for (let u = -hz; u <= hz; u += step) {
    const len = Math.min(seg, hz - u + seg);
    for (const x of [-hx, hx]) addSeg(cx + x, cz + u + len / 2, 0.1, len);
  }
  dash.flush();
}

// 地面虚线共享实例池：按颜色分池（published 与否两色），避免重复材质与几何。
const dashBatches = new Map();
function getDashBatch(color) {
  let b = dashBatches.get(color);
  if (b) return b;
  const cap = 512;
  const mesh = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.86, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
    }),
    cap
  );
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  targetScene.add(mesh);
  b = { mesh, dummy: new THREE.Object3D(), count: 0, cap };
  b.flush = function () {
    this.mesh.count = this.count;
    this.mesh.instanceMatrix.needsUpdate = true;
  };
  dashBatches.set(color, b);
  return b;
}

function makeGroundArrow(cx, cz, color) {
  const shape = new THREE.Shape();
  shape.moveTo(0, -1.1);
  shape.lineTo(-0.85, 0.1);
  shape.lineTo(-0.32, 0.1);
  shape.lineTo(-0.32, 1.0);
  shape.lineTo(0.32, 1.0);
  shape.lineTo(0.32, 0.1);
  shape.lineTo(0.85, 0.1);
  shape.closePath();
  const arrow = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.68, side: THREE.DoubleSide, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
    })
  );
  arrow.rotation.x = -Math.PI / 2;
  arrow.position.set(cx, 0.058, cz - 1.2);
  arrow.renderOrder = 10;
  targetScene.add(arrow);
}

function makeTrafficCone(ctx, x, z) {
  const group = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: 0xf3f0e8, roughness: 0.85 });
  const red = new THREE.MeshStandardMaterial({ color: 0xff6b5c, roughness: 0.75 });
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.5), white);
  base.position.y = 0.04;
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.52, 8), red);
  cone.position.y = 0.34;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.17, 0.1, 8), white);
  band.position.y = 0.34;
  base.castShadow = true;
  cone.castShadow = true;
  group.add(base, cone, band);
  group.position.set(x, 0, z);
  ctx.scene.add(group);

  const o = {
    mesh: group, w: 0.5, h: 0.62, d: 0.5,
    x, z, minY: 0, maxY: 0.62, vx: 0, vz: 0, mass: 0.8,
    tiltX: 0, tiltZ: 0, tiltVelX: 0, tiltVelZ: 0,
    meshY: 0, box: new THREE.Box3()
  };
  ctx.syncObstacleBox(o);
  ctx.obstacles.push(o);
}

function makeStandardBoard(ctx, node, group, published, x, z, screenMat) {
  // 暖木 / 深石板粗立柱与横梁，建筑厚重感
  const postMat = new THREE.MeshStandardMaterial({
    color: published ? 0x7a5b43 : 0x4a5156, roughness: 0.78, metalness: 0.05
  });
  const frameMat = new THREE.MeshStandardMaterial({
    color: published ? 0x35434b : 0x4d5154, roughness: 0.5, metalness: 0.35
  });
  const postH = BOARD_CY + BOARD_H / 2 + 0.95;
  const postX = BOARD_W / 2 - 0.12;

  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.44, postH, 0.44), postMat);
    post.position.set(side * postX, postH / 2, 0.14);
    post.castShadow = true;
    group.add(post);

    // 立柱只保留接触阴影；碰撞统一交给下面覆盖整块展板的静态 AABB
    const worldX = x - side * postX;
    ctx.makeStaticContactShadow(worldX, z, 0.7, 0.32);
  }

  const beam = new THREE.Mesh(new THREE.BoxGeometry(BOARD_W + 0.9, 1.05, 0.52), postMat);
  beam.position.set(0, BOARD_CY + BOARD_H / 2 + 0.62, 0.14);
  beam.castShadow = true;
  group.add(beam);

  // 顶部标题灯牌（局部 +Z 面，旋转后朝向世界 -Z）
  const title = new THREE.Mesh(
    new THREE.PlaneGeometry(BOARD_W + 0.5, 0.86),
    new THREE.MeshBasicMaterial({ map: makeTitleTexture(node, ctx.renderer), side: THREE.FrontSide })
  );
  title.position.set(0, BOARD_CY + BOARD_H / 2 + 0.62, 0.41);
  group.add(title);

  // 立体背框与屏幕背板
  const back = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD_W + 0.34, BOARD_H + 0.34, 0.26), frameMat
  );
  back.position.set(0, BOARD_CY, 0);
  back.castShadow = true;
  group.add(back);

  for (const [w, h, px, py] of [
    [BOARD_W + 0.5, 0.18, 0, BOARD_CY + BOARD_H / 2 + 0.1],
    [BOARD_W + 0.5, 0.18, 0, BOARD_CY - BOARD_H / 2 - 0.1],
    [0.18, BOARD_H + 0.5, -(BOARD_W + 0.5) / 2, BOARD_CY],
    [0.18, BOARD_H + 0.5, (BOARD_W + 0.5) / 2, BOARD_CY]
  ]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.36), frameMat);
    bar.position.set(px, py, 0.12);
    // P1-2：细框条不投影（已有底座接触阴影），省下 shadow pass draw
    group.add(bar);
  }

  // 顶部细灯带：只改自发光强度呼吸，绝不缩放展架几何（碰撞体保持精确对齐）
  const accentMat = new THREE.MeshStandardMaterial({
    color: published ? 0x54e3c1 : 0x9a9da0,
    emissive: published ? 0x54e3c1 : 0x000000,
    emissiveIntensity: 2.2, roughness: 0.5, metalness: 0.2
  });
  const strip = new THREE.Mesh(new THREE.BoxGeometry(BOARD_W - 0.4, 0.08, 0.1), accentMat);
  strip.position.set(0, BOARD_CY - BOARD_H / 2 - 0.02, 0.34);
  group.add(strip);

  const screen = new THREE.Mesh(new THREE.PlaneGeometry(BOARD_W, BOARD_H), screenMat);
  screen.position.set(0, BOARD_CY, 0.17); // 局部 +Z = 世界 -Z，正对停车位
  group.add(screen);

  return accentMat;
}

function makeBoard(ctx, node, index) {
  const published = node.status === 'published';
  const x = node.x;
  const z = node.z + BOARD_BACK;
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = Math.PI; // 屏幕法线指向 -Z，正对驶来的小车

  // 明亮大屏：MeshBasicMaterial 不受光照/阴影影响，永远清晰
  const screenMat = new THREE.MeshBasicMaterial({
    map: makeScreenTexture(node, ctx.renderer),
    side: THREE.FrontSide, toneMapped: false
  });
  const blogAccent = mountBlogSign(ctx.blogSign, node, group, screenMat);
  const accentMat = blogAccent ?? makeStandardBoard(ctx, node, group, published, x, z, screenMat);
  if (blogAccent) {
    // Wheel centres in the bus mesh, rotated half a turn towards the parking bay.
    for (const wheelX of [-3.70, 3.06]) {
      for (const wheelZ of [-1.528, 1.041]) {
        ctx.makeStaticContactShadow(x - wheelX, z - wheelZ, .82, .38);
      }
    }
  }

  // 真实截图优先；加载失败保留上面的兜底卡片/维护页
  if (published && node.previewImage) {
    new THREE.TextureLoader().load(
      node.previewImage,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        if (ctx.renderer && ctx.renderer.capabilities) {
          tex.anisotropy = ctx.renderer.capabilities.getMaxAnisotropy();
        }
        tex.flipY = !blogAccent;
        screenMat.map.dispose();
        screenMat.map = tex;
        screenMat.needsUpdate = true;
      },
      undefined,
      () => { /* 图片缺失或加载失败：保持明亮兜底贴图 */ }
    );
  }

  ctx.scene.add(group);
  ctx.makeStaticContactShadow(x, z, 2.6, 0.26);

  // 一整块静态 AABB：直接由真实世界矩阵求出，覆盖放映车与通用展板，
  // 已发布与筹备中的展板都注册。小车双圆与被撞飞的积木/字母都会被整块挡住。
  group.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(group);
  ctx.registerStaticBox(bounds.min.x, bounds.min.z, bounds.max.x, bounds.max.z,
    published ? 'showcase' : 'showcase_soon');

  const show = { node, group, accentMat, phase: index * 1.7, lit: published || !!blogAccent };
  showcases.push(show);
  return show;
}

export function buildShowcases(ctx) {
  targetScene = ctx.scene;
  showcases.length = 0;
  dashBatches.clear();
  TIMELINE_NODES.forEach((node, index) => {
    const published = node.status === 'published';
    makeDashedParkingFrame(node.x, node.z, published ? 0xc9f6ea : 0xe6e1d6);
    makeGroundArrow(node.x, node.z, published ? 0x54e3c1 : 0xd9a45b);
    makeBoard(ctx, node, index);
    if (!published) {
      makeTrafficCone(ctx, node.x - 1.8, node.z + PARK_HALF_D - 0.2);
      makeTrafficCone(ctx, node.x + 1.8, node.z + PARK_HALF_D - 0.2);
    }
  });
}

// P2-2 夜色：把展板灯条抬到常亮微光档（仍保留极轻呼吸，Bloom 阈值 1.22 之上）
let showcaseNightGlow = false;
export function setShowcaseNightGlow(on) {
  showcaseNightGlow = !!on;
  for (const s of showcases) {
    if (!s.lit) continue;
    s.accentMat.emissiveIntensity = showcaseNightGlow ? 3.4 : 2.2;
  }
}

export function updateShowcases(viewer, fogFar) {
  const t = performance.now() * 0.001;
  for (const s of showcases) {
    if (viewer) s.group.visible = viewer.distanceTo(s.group.position) < fogFar + 20;
    if (!s.lit || !s.group.visible) continue;
    const base = showcaseNightGlow ? 3.4 : 2.2;
    const wave = 0.55 * (0.5 + 0.5 * Math.sin(t * 1.8 + s.phase));
    s.accentMat.emissiveIntensity = base + wave;
  }
}

export function findActiveShowcase(carPosition, nodes = TIMELINE_NODES) {
  for (const node of nodes) {
    if (Math.abs(carPosition.x - node.x) <= PARK_HALF_W &&
        Math.abs(carPosition.z - node.z) <= PARK_HALF_D) return node;
  }
  return null;
}

// 三站沿用同一构图，卡片放在展板旁边或下方。
export function getShowcaseView(node) {
  return {
    station: true,
    position: new THREE.Vector3(node.x - 6.2, 6.2, node.z - 10.35),
    lookAt: new THREE.Vector3(node.x, 3.42, node.z + BOARD_BACK)
  };
}

/* ============================================================
 * 换车车库 GARAGE
 * ------------------------------------------------------------
 * 起点环岛另一侧（负 X 方向）的开阔草地，远离柏油公路与石雕字母。
 * Blender 服务站与旧版程序化棚架共用停车区。模型不可用时才搭建旧版。
 * ============================================================ */
export const GARAGE_X = -19;
export const GARAGE_Z = -8;
export const GARAGE_HALF_W = 3.2;
export const GARAGE_HALF_D = 4.8;
// 水泥平台实际尺寸 = PlaneGeometry(14, 12.4)，比停车判定框大；
// env.js 用它做草海/摆件净空，平台上不许长草、门口不许堆积木。
export const GARAGE_PAD_HALF_W = 7;
export const GARAGE_PAD_HALF_D = 6.2;
export const GARAGE_SPOT = { id: 'garage', title: 'GARAGE' };

export function findActiveGarage(carPosition) {
  if (Math.abs(carPosition.x - GARAGE_X) <= GARAGE_HALF_W &&
      Math.abs(carPosition.z - GARAGE_Z) <= GARAGE_HALF_D) return GARAGE_SPOT;
  return null;
}

// 3/4 侧前方展示视角：从 +X/+Z 斜上方看向车位里的车
export function getGarageView(car = { x: GARAGE_X, z: GARAGE_Z }) {
  return {
    garage: true,
    position: new THREE.Vector3(GARAGE_X + 5.5, 4.55, Math.max(GARAGE_Z + 14.3, car.z + 15.5)),
    lookAt: new THREE.Vector3(car.x, 2.54, car.z)
  };
}

function makeGarageLabelTexture(renderer) {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 200;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#2f3b42';
  ctx.fillRect(0, 0, 1024, 200);
  ctx.fillStyle = '#54e3c1';
  ctx.fillRect(0, 0, 1024, 12);
  ctx.fillRect(0, 188, 1024, 12);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f1faf6';
  ctx.font = 'bold 118px "Segoe UI", Arial, sans-serif';
  ctx.fillText('GARAGE', 512, 104);
  return finishTexture(cv, renderer);
}

function makeGarageGroundTexture(renderer) {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 256;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, 1024, 256);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(245,247,243,0.82)';
  ctx.font = 'bold 168px "Segoe UI", Arial, sans-serif';
  ctx.fillText('GARAGE', 512, 132);
  return finishTexture(cv, renderer);
}

function addGarageDashes(cx, cz) {
  // P1-2：车库虚线与展板虚线共用实例池，单位盒 + setMatrixAt。
  const dash = getDashBatch(0xf2f5ef);
  const d = dash.dummy;
  const addSeg = (x, z, sx, sz) => {
    if (dash.count >= dash.cap) return;
    d.position.set(x, 0.055, z);
    d.rotation.set(0, 0, 0);
    d.scale.set(sx, 0.015, sz);
    d.updateMatrix();
    dash.mesh.setMatrixAt(dash.count, d.matrix);
    dash.count++;
  };
  const seg = 0.5;
  const step = seg + 0.34;
  for (let u = -GARAGE_HALF_W; u <= GARAGE_HALF_W; u += step) {
    const len = Math.min(seg, GARAGE_HALF_W - u + seg);
    for (const z of [-GARAGE_HALF_D, GARAGE_HALF_D]) addSeg(cx + u + len / 2, cz + z, len, 0.11);
  }
  for (let u = -GARAGE_HALF_D; u <= GARAGE_HALF_D; u += step) {
    const len = Math.min(seg, GARAGE_HALF_D - u + seg);
    for (const x of [-GARAGE_HALF_W, GARAGE_HALF_W]) addSeg(cx + x, cz + u + len / 2, 0.11, len);
  }
  dash.flush();
}

function addTireStack(ctx, x, z) {
  const g = new THREE.Group();
  const rubber = new THREE.MeshStandardMaterial({ color: 0x2d353c, roughness: 0.98, flatShading: true });
  for (let i = 0; i < 3; i++) {
    const tire = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.15, 8, 14), rubber);
    tire.rotation.x = -Math.PI / 2;
    tire.rotation.z = i * 0.4;
    tire.position.y = 0.16 + i * 0.26;
    tire.castShadow = true;
    g.add(tire);
  }
  g.position.set(x, 0, z);
  ctx.scene.add(g);
  ctx.registerStaticPedestal(x, z, 0.55, 'garage_tires');
  ctx.makeStaticContactShadow(x, z, 0.8, 0.34);
}

export function buildGarage(ctx) {
  const garage = mountGarageModel(ctx, GARAGE_X, GARAGE_Z);
  if (garage) return garage;
  targetScene = ctx.scene;
  const cx = GARAGE_X;
  const cz = GARAGE_Z;

  // 深灰水泥平台：14 x 12.4 = GARAGE_PAD_HALF_* × 2，稍高于草地、低于柏油路
  const platform = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 12.4),
    new THREE.MeshStandardMaterial({ color: 0x4d545a, roughness: 0.96, metalness: 0 })
  );
  platform.rotation.x = -Math.PI / 2;
  platform.position.set(cx, 0.012, cz);
  platform.receiveShadow = true;
  ctx.scene.add(platform);

  // 地面丝印 GARAGE
  const groundText = new THREE.Mesh(
    new THREE.PlaneGeometry(7.2, 1.8),
    new THREE.MeshBasicMaterial({
      map: makeGarageGroundTexture(ctx.renderer), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5
    })
  );
  groundText.rotation.x = -Math.PI / 2;
  groundText.position.set(cx, 0.04, cz + 4.35);
  groundText.renderOrder = 11;
  ctx.scene.add(groundText);

  addGarageDashes(cx, cz);

  // 钢木混合龙门棚：四根钢立柱 + 木横梁 + 顶部木条 + GARAGE 铭牌
  const steel = new THREE.MeshStandardMaterial({ color: 0x39434a, roughness: 0.55, metalness: 0.32 });
  const wood = new THREE.MeshStandardMaterial({ color: 0xa67a4f, roughness: 0.85 });
  const postH = 4.4;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = cx + sx * 5.2;
      const z = cz + sz * 4.6;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.42, postH, 0.42), steel);
      post.position.set(x, postH / 2, z);
      post.castShadow = true;
      post.receiveShadow = true;
      ctx.scene.add(post);
      ctx.registerStaticPedestal(x, z, 0.4, 'garage_post');
      ctx.makeStaticContactShadow(x, z, 0.75, 0.32);
    }
  }
  for (const sz of [-1, 1]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(11.2, 0.3, 0.34), wood);
    beam.position.set(cx, postH + 0.15, cz + sz * 4.6);
    ctx.scene.add(beam);
  }
  for (let i = 0; i < 7; i++) {
    const slat = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 9.6), wood);
    slat.position.set(cx - 4.8 + i * 1.6, postH + 0.36, cz);
    ctx.scene.add(slat);
  }
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(5.4, 1.05),
    new THREE.MeshBasicMaterial({
      map: makeGarageLabelTexture(ctx.renderer), side: THREE.DoubleSide, toneMapped: false
    })
  );
  sign.position.set(cx, postH + 0.36, cz + 4.82);
  sign.renderOrder = 12;
  ctx.scene.add(sign);

  // 装饰：两摞小轮胎 + 红色工具箱（都在平台边缘外侧，不挡进出车位）
  addTireStack(ctx, cx - 6.5, cz - 3.0);
  addTireStack(ctx, cx - 6.5, cz - 1.7);
  const toolbox = new THREE.Mesh(
    new THREE.BoxGeometry(1.1, 0.72, 0.7),
    new THREE.MeshStandardMaterial({ color: 0xd9503f, roughness: 0.6, metalness: 0.08 })
  );
  toolbox.position.set(cx + 6.2, 0.36, cz + 3.5);
  toolbox.castShadow = true;
  ctx.scene.add(toolbox);
  ctx.registerStaticPedestal(cx + 6.2, cz + 3.5, 0.6, 'garage_toolbox');
  ctx.makeStaticContactShadow(cx + 6.2, cz + 3.5, 0.85, 0.3);
}
