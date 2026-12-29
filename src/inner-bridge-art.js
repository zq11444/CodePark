import * as THREE from 'three';
import { stylizeMaterial } from './stylize.js';
import {
  INNER_BRIDGES, INNER_DECK_HALF_WIDTH, INNER_RAIL_OFFSET, INNER_BRIDGE_HALF_LENGTH,
  bridgeX, deckY
} from './inner-bridges.js';

// Two drivable Japanese countryside timber bridges at the inner-loop crossings.
// Static per-bridge vertex-coloured batches; curve/approach soil/car height belong
// to the road partner's inner-bridges.js (t = worldZ - b.z, cross-section along X).

const HALF_LEN = INNER_BRIDGE_HALF_LENGTH;
const HALF_W = INNER_DECK_HALF_WIDTH;
const RAIL_S = INNER_RAIL_OFFSET;
const WATER_Y = 0.04;
const POST_T = [-9.15, -6.1, -3.05, 0, 3.05, 6.1, 9.15];
const BENT_CANDIDATES = [-5.6, -2.8, 0, 2.8, 5.6];

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
const norm = a => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const scratchColor = new THREE.Color();
const scaledRGB = (c, s) => [c[0] * s, c[1] * s, c[2] * s];
const hexRGB = hex => {
  scratchColor.setHex(hex);
  return [scratchColor.r, scratchColor.g, scratchColor.b];
};

class GeoBatch {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.uv = [];
  }
  tri(a, b, c, ca, cb, cc, hint, ua = [0, 0], ub = [0, 0], uc = [0, 0]) {
    let n = cross(sub(b, a), sub(c, a));
    const len = Math.hypot(n[0], n[1], n[2]);
    if (len < 1e-9) return;
    n = [n[0] / len, n[1] / len, n[2] / len];
    let vb = b, vc = c, cb2 = cb, cc2 = cc, ub2 = ub, uc2 = uc;
    if (hint && dot(n, hint) < 0) {
      n = mul(n, -1);
      vb = c; vc = b; cb2 = cc; cc2 = cb; ub2 = uc; uc2 = ub;
    }
    for (const [p, col, u] of [[a, ca, ua], [vb, cb2, ub2], [vc, cc2, uc2]]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(n[0], n[1], n[2]);
      this.col.push(col[0], col[1], col[2]);
      this.uv.push(u[0], u[1]);
    }
  }
  quad(a, b, c, d, ca, cb, cc, cd, hint, ua, ub, uc, ud) {
    this.tri(a, b, c, ca, cb, cc, hint, ua, ub, uc);
    this.tri(a, c, d, ca, cc, cd, hint, ua, uc, ud);
  }
  // Oriented closed box with half-extent vectors ux, uy, uz and painted face tones.
  boxBasis(c, ux, uy, uz, col, opt = {}) {
    const base = Array.isArray(col) ? col : hexRGB(col);
    const top = opt.top !== undefined ? opt.top : 1.09;
    const bot = opt.bot !== undefined ? opt.bot : 0.62;
    const endX = opt.endX !== undefined ? opt.endX : (opt.side !== undefined ? opt.side : 0.96);
    const endZ = opt.endZ !== undefined ? opt.endZ : (opt.side !== undefined ? opt.side : 1.0);
    const low = opt.low !== undefined ? opt.low : 0.88;
    const v = (sx, sy, sz) => [
      c[0] + sx * ux[0] + sy * uy[0] + sz * uz[0],
      c[1] + sx * ux[1] + sy * uy[1] + sz * uz[1],
      c[2] + sx * ux[2] + sy * uy[2] + sz * uz[2]
    ];
    const c000 = v(-1, -1, -1), c100 = v(1, -1, -1), c110 = v(1, 1, -1), c010 = v(-1, 1, -1);
    const c001 = v(-1, -1, 1), c101 = v(1, -1, 1), c111 = v(1, 1, 1), c011 = v(-1, 1, 1);
    // ±X end faces, ±Z long faces (top-light gradient toward every joint)
    const xHi = scaledRGB(base, endX * 1.05), xLo = scaledRGB(base, endX * low);
    const zHi = scaledRGB(base, endZ * 1.05), zLo = scaledRGB(base, endZ * low);
    this.quad(c100, c101, c111, c110, xLo, xLo, xHi, xHi, ux);
    this.quad(c001, c000, c010, c011, xLo, xLo, xHi, xHi, mul(ux, -1));
    this.quad(c000, c100, c110, c010, zLo, zLo, zHi, zHi, mul(uz, -1));
    this.quad(c101, c001, c011, c111, zLo, zLo, zHi, zHi, uz);
    const tc = scaledRGB(base, top), bc = scaledRGB(base, bot);
    this.quad(c010, c110, c111, c011, tc, tc, tc, tc, uy);
    this.quad(c001, c101, c100, c000, bc, bc, bc, bc, mul(uy, -1));
  }
  box(cx, cy, cz, hx, hy, hz, col, opt) {
    this.boxBasis([cx, cy, cz], [hx, 0, 0], [0, hy, 0], [0, 0, hz], col, opt);
  }
  yawBox(cx, cy, cz, hx, hy, hz, yaw, col, opt) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    this.boxBasis([cx, cy, cz], [cs * hx, 0, -sn * hx], [0, hy, 0], [sn * hz, 0, cs * hz], col, opt);
  }
  beam(p0, p1, width, thick, col, opt) {
    const d = sub(p1, p0);
    const len = Math.hypot(d[0], d[1], d[2]);
    if (len < 1e-4) return;
    const dir = mul(d, 1 / len);
    const ref = Math.abs(dir[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
    const side = norm(cross(ref, dir));
    const up = cross(dir, side);
    const c = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
    this.boxBasis(c, mul(side, width / 2), mul(up, thick / 2), mul(dir, len / 2), col, opt);
  }
  pyramid(cx, baseY, cz, halfBase, height, col, topScale = 1.12) {
    const a = [cx - halfBase, baseY, cz - halfBase], b = [cx + halfBase, baseY, cz - halfBase];
    const c = [cx + halfBase, baseY, cz + halfBase], d = [cx - halfBase, baseY, cz + halfBase];
    const apex = [cx, baseY + height, cz];
    const body = Array.isArray(col) ? col : hexRGB(col);
    const dark = scaledRGB(body, 0.82), bright = scaledRGB(body, topScale);
    this.tri(a, b, apex, dark, dark, bright, [0, 0.45, -1]);
    this.tri(b, c, apex, dark, dark, bright, [1, 0.45, 0]);
    this.tri(c, d, apex, dark, dark, bright, [0, 0.45, 1]);
    this.tri(d, a, apex, dark, dark, bright, [-1, 0.45, 0]);
    this.quad(a, d, c, b, scaledRGB(body, 0.6), scaledRGB(body, 0.6), scaledRGB(body, 0.6), scaledRGB(body, 0.6), [0, -1, 0]);
  }
  octa(cx, cy, cz, rx, ry, rz, col) {
    const body = Array.isArray(col) ? col : hexRGB(col);
    const pts = [[cx + rx, cy, cz], [cx, cy, cz + rz], [cx - rx, cy, cz], [cx, cy, cz - rz]];
    const top = [cx, cy + ry, cz], bot = [cx, cy - ry, cz];
    for (let i = 0; i < 4; i++) {
      const p = pts[i], q = pts[(i + 1) % 4];
      const out = norm([p[0] + q[0] - 2 * cx, 0, p[2] + q[2] - 2 * cz]);
      this.tri(p, q, top, body, body, scaledRGB(body, 1.18), add(out, [0, 1, 0]));
      this.tri(q, p, bot, body, body, scaledRGB(body, 0.8), add(out, [0, -1, 0]));
    }
  }
  build() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.computeBoundingSphere();
    return geo;
  }
}

// ---------------------------------------------------------------------------
// Shared procedural plank texture & stylized materials (created once).
// 32 horizontal plank bands; each plank maps into one band's padded interior.
// ---------------------------------------------------------------------------
const BANDS = 32;
const BAND_PX = 32;

function makeWoodCanvas(rng) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = BANDS * BAND_PX;
  const ctx = cv.getContext('2d');
  if (!ctx) return null;

  for (let b = 0; b < BANDS; b++) {
    const y0 = b * BAND_PX;
    // Aged amber-brown timber instead of fresh pale yellow boards (~10% darker).
    const hue = 29.5 + rng() * 4.5;
    const sat = 45 + rng() * 9;
    const lit = 49 + rng() * 6;
    ctx.fillStyle = `hsl(${hue.toFixed(1)},${sat.toFixed(1)}%,${lit.toFixed(1)}%)`;
    ctx.fillRect(0, y0, 1024, BAND_PX);

    // Broad, soft hand-brushed tonal washes along the board (Ghibli-like brushwork).
    for (let k = 0; k < 9; k++) {
      const px = rng() * 1024, w = 115 + rng() * 245;
      ctx.fillStyle = rng() < 0.48
        ? `rgba(240,194,122,${(0.045 + rng() * 0.055).toFixed(3)})`
        : `rgba(124,72,34,${(0.05 + rng() * 0.065).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(px, y0 + 10 + rng() * 12, w, 9 + rng() * 6, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Sparse, low-contrast knots (~1/3 of original density, no dark black dots).
    const knots = [];
    if (rng() < 0.27) knots.push({ x: 70 + rng() * 884, y: y0 + 12 + rng() * 8, rx: 8 + rng() * 9, ry: 2.0 + rng() * 1.8 });
    if (rng() < 0.05) knots.push({ x: 70 + rng() * 884, y: y0 + 12 + rng() * 8, rx: 7 + rng() * 7, ry: 1.8 + rng() * 1.5 });
    for (const k of knots) {
      for (const [sx, sy, col] of [
        [2.1, 2.3, 'rgba(128,78,38,0.08)'],
        [1.4, 1.5, 'rgba(114,66,32,0.15)'],
        [1.0, 1.0, 'rgba(100,56,28,0.22)'],
        [0.46, 0.46, 'rgba(88,48,24,0.28)']
      ]) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.ellipse(k.x, k.y, k.rx * sx, k.ry * sy, 0.03, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = 'rgba(238,194,128,0.11)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(k.x - 1.5, k.y - 0.8, k.rx * 1.22, k.ry * 1.3, 0, Math.PI * 1.05, Math.PI * 1.85);
      ctx.stroke();
    }

    // Tapered discontinuous brush strokes along plank length (never machine stripes).
    const stroke = (x0, x1, yBase, wMax, col, alpha, phase) => {
      ctx.fillStyle = col;
      ctx.globalAlpha = alpha;
      const left = [], right = [], N = 12;
      for (let i = 0; i <= N; i++) {
        const f = i / N;
        const x = mix(x0, x1, f);
        let y = yBase + Math.sin(f * 5.2 + phase) * 1.15 + Math.sin(f * 11 + phase * 2) * 0.4;
        for (const k of knots) {
          const dx = (x - k.x) / (k.rx * 1.7);
          if (Math.abs(dx) < 2.4) {
            const dir = yBase >= k.y ? 1 : -1;
            y += dir * Math.exp(-dx * dx) * k.ry * 1.5;
          }
        }
        const hw = wMax * Math.sin(Math.PI * f);
        left.push([x, y - hw]);
        right.push([x, y + hw]);
      }
      ctx.beginPath();
      ctx.moveTo(left[0][0], left[0][1]);
      for (const p of left) ctx.lineTo(p[0], p[1]);
      for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i][0], right[i][1]);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 1;
    };
    for (let s = 0; s < 15; s++) {
      const x0 = -30 + rng() * 980;
      const x1 = Math.min(1054, x0 + 140 + rng() * 620);
      const yb = y0 + 7 + rng() * 18;
      const light = rng() < 0.32;
      stroke(x0, x1, yb, 0.7 + rng() * 1.35,
        light ? '#eec580' : '#7a4b27', light ? 0.10 + rng() * 0.08 : 0.07 + rng() * 0.09, rng() * 6.28);
    }

    // Softly feathered plank-edge seams (no hard high-frequency dark/light bands).
    const topGrad = ctx.createLinearGradient(0, y0, 0, y0 + 7);
    topGrad.addColorStop(0, 'rgba(76,44,22,0.27)');
    topGrad.addColorStop(1, 'rgba(76,44,22,0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, y0, 1024, 7);
    const botGrad = ctx.createLinearGradient(0, y0 + BAND_PX - 7, 0, y0 + BAND_PX);
    botGrad.addColorStop(0, 'rgba(76,44,22,0)');
    botGrad.addColorStop(1, 'rgba(76,44,22,0.27)');
    ctx.fillStyle = botGrad;
    ctx.fillRect(0, y0 + BAND_PX - 7, 1024, 7);
    ctx.fillStyle = 'rgba(246,206,140,0.10)';
    ctx.fillRect(0, y0 + 7, 1024, 1.4);
    ctx.fillRect(0, y0 + BAND_PX - 8.4, 1024, 1.4);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

let shared = null;
function getShared() {
  if (shared) return shared;
  const rng = mulberry32(0x8f31c2);
  const map = makeWoodCanvas(rng);
  const deckMat = new THREE.MeshStandardMaterial({
    color: map ? 0xffffff : 0xc99252, vertexColors: true, map: map || null,
    roughness: 0.95, metalness: 0
  });
  stylizeMaterial(deckMat);
  const structureMat = stylizeMaterial(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.92, metalness: 0
  }));
  const foliageMat = stylizeMaterial(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, metalness: 0, side: THREE.DoubleSide
  }));
  const paperMat = stylizeMaterial(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 1, metalness: 0
  }));
  const baseCompile = paperMat.onBeforeCompile;
  paperMat.onBeforeCompile = shader => {
    baseCompile(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWashiUv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vWashiUv = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vWashiUv;')
      .replace('color += totalEmissiveRadiance;', [
        'color += totalEmissiveRadiance;',
        'float washiCore = 0.70 + 0.30 * sin(clamp(vWashiUv.y, 0.0, 1.0) * 3.14159265);',
        // Daylight: barely warm paper. Sunset: soft amber. Night: self-lit washi, no real lights.
        'color += diffuseColor.rgb * vec3(1.0, 0.70, 0.32) * washiCore * (0.022 + 0.34 * uSkyWeights.y + 1.32 * uSkyWeights.z);'
      ].join('\n'));
  };
  paperMat.customProgramCacheKey = () => 'codepark-inner-bridge-washi-v1';
  shared = { map, deckMat, structureMat, foliageMat, paperMat };
  return shared;
}

// Two sibling palettes: shared chestnut/honey body, red-chestnut vs tea-gold accents.
function bridgePalette(variant) {
  const akaguri = variant === 0;
  return {
    beam: akaguri ? 0x5d3524 : 0x593826,
    beamDark: 0x3e2419,
    beamWarm: akaguri ? 0x6a3f2a : 0x68432d,
    railSide: akaguri ? 0x623926 : 0x5f3c29,
    railTop: akaguri ? 0xcc9a66 : 0xc29c6c,
    railBevel: akaguri ? 0xe2b57e : 0xd8b47c,
    accent: akaguri ? 0x7e3226 : 0x9a7036,
    accentBright: akaguri ? 0x984334 : 0xb48a46,
    collar: akaguri ? 0x4c2b23 : 0x564226,
    cap: 0x3b3732,
    roof: akaguri ? 0x285f59 : 0x31685a,
    roofLight: akaguri ? 0x35736a : 0x3f7b69,
    roofRidge: akaguri ? 0x4b897d : 0x568f7b,
    roofUnder: 0x1c3b37,
    tray: 0x472d21
  };
}

// Frame helpers in bridge-local coordinates (group sits at (b.x, 0, b.z)).
function frameX(b, t) {
  const tc = clamp(t, -HALF_LEN, HALF_LEN);
  const x0 = bridgeX(b, tc);
  if (t > HALF_LEN) {
    const slope = (bridgeX(b, HALF_LEN) - bridgeX(b, 9)) / 1;
    return x0 - b.x + (t - HALF_LEN) * slope;
  }
  if (t < -HALF_LEN) {
    const slope = (bridgeX(b, -9) - bridgeX(b, -HALF_LEN)) / 1;
    return x0 - b.x + (t + HALF_LEN) * slope;
  }
  return x0 - b.x;
}
const frameY = t => deckY(clamp(t, -HALF_LEN, HALF_LEN));
const localPt = (b, t, s, y) => [frameX(b, t) + s, y, t];
const worldXZ = (b, t, s) => [b.x + frameX(b, t) + s, b.z + t];

function minGround(floor, b, t, s, spanS = 0.18, spanT = 0.18) {
  let m = Infinity;
  for (const ds of [-spanS, 0, spanS]) {
    for (const dt of [-spanT, 0, spanT]) {
      const [wx, wz] = worldXZ(b, t + dt, s + ds);
      m = Math.min(m, floor.heightAt(wx, wz));
    }
  }
  return m;
}

// ---------------------------------------------------------------------------
// Transverse honey planks over a continuous top mesh glued to deckY(t).
// Rows are only plank boundaries + exact integer arch knots, so every top quad
// interval is linear in deckY (exact elevation, no grooves/jitter/sliver bevels).
// Normals are smooth and upward, varying only with arch slope; seams/edges/grain
// come from the mipmapped Canvas texture, tone/rut/rail AO stay in vertex colours.
// ---------------------------------------------------------------------------
function buildDeck(b, batch, rng) {
  const N = 42;
  const widths = [];
  let sum = 0;
  for (let i = 0; i < N; i++) {
    const w = 0.425 + rng() * 0.105;
    widths.push(w);
    sum += w;
  }
  // Normalize into [0.40, 0.55] summing to 20.
  let edges = [];
  for (let iter = 0; iter < 6; iter++) {
    const scale = (2 * HALF_LEN) / sum;
    sum = 0;
    for (let i = 0; i < N; i++) {
      widths[i] = clamp(widths[i] * scale, 0.40, 0.55);
      sum += widths[i];
    }
  }
  edges = [-HALF_LEN];
  for (let i = 0; i < N; i++) {
    const next = i === N - 1 ? HALF_LEN : Number((edges[i] + widths[i]).toFixed(3));
    edges.push(next);
  }
  edges[N] = HALF_LEN;

  // Rows: plank boundaries + exact integer arch knots (nothing in between).
  const rows = [];
  const rowMap = new Map();
  const addRow = t => {
    const key = Math.round(t * 1000);
    if (rowMap.has(key)) return rowMap.get(key);
    const id = rows.length;
    rowMap.set(key, id);
    rows.push({ id, t });
    return id;
  };
  for (let k = -HALF_LEN; k <= HALF_LEN; k++) addRow(k);
  for (let p = 0; p <= N; p++) addRow(edges[p]);
  rows.sort((a, b2) => a.t - b2.t);
  rows.forEach((r, i) => { r.id = i; });

  const sCols = [-HALF_W, -3.12, -2.7, -2.15, -1.45, -0.95, -0.5, 0, 0.5, 0.95, 1.45, 2.15, 2.7, 3.12, HALF_W];
  const tone = Array.from({ length: N }, () => 0.91 + rng() * 0.12);
  const bandOf = Array.from({ length: N }, (_, i) => (i * 11 + Math.floor(rng() * 5)) % BANDS);
  const flipU = Array.from({ length: N }, () => rng() < 0.5);

  const yAt = t => frameY(t);
  const normalAt = t => {
    const tc = clamp(t, -HALF_LEN, HALF_LEN);
    const slope = (deckY(clamp(tc + 0.08, -HALF_LEN, HALF_LEN))
      - deckY(clamp(tc - 0.08, -HALF_LEN, HALF_LEN))) / 0.16;
    return norm([0, 1, -slope]);
  };
  // Warm amber vertex tints multiply the aged canvas texture; keep plank tone,
  // wheel ruts and rail-side AO, plus gentle brush variation (no dark seam verts).
  const multAt = (t, plank, s) => {
    const rut = Math.exp(-Math.pow((Math.abs(s) - 0.78) / 0.36, 2));
    const railAO = smoothstep(2.05, HALF_W, Math.abs(s));
    const brush = 0.03 * Math.sin(t * 0.61 + plank * 0.43) + 0.018 * Math.sin(t * 0.23 - plank * 0.19);
    const k = tone[plank] * (1 + brush) * (1 + 0.055 * rut) * (1 - 0.145 * railAO);
    return [k, k * 0.975, k * 0.92];
  };

  const pushVert = (p, n, c, u) => {
    batch.pos.push(p[0], p[1], p[2]);
    batch.nor.push(n[0], n[1], n[2]);
    batch.col.push(c[0], c[1], c[2]);
    batch.uv.push(u[0], u[1]);
  };
  const grid = rows.map(r => sCols.map(s => localPt(b, r.t, s, yAt(r.t))));
  const norms = rows.map(r => normalAt(r.t));
  let cursorP = 0;
  for (let r = 0; r < rows.length - 1; r++) {
    const r0 = rows[r], r1 = rows[r + 1];
    const tm = (r0.t + r1.t) / 2;
    while (cursorP < N - 1 && tm > edges[cursorP + 1]) cursorP++;
    const stripP = cursorP;
    const sA = edges[stripP], sB = edges[stripP + 1];
    const band = bandOf[stripP];
    // Sample nearly the full band so the canvas's feathered edge seams land on
    // plank joints and get softened by mipmaps instead of geometric grooves.
    const vOf = t => {
      const vf = clamp((t - sA) / Math.max(0.01, sB - sA), 0, 1);
      return (band + 0.02 + vf * 0.96) / BANDS;
    };
    const uOf = s => {
      const raw = 0.016 + ((s + HALF_W) / (2 * HALF_W)) * 0.968;
      return flipU[stripP] ? 1 - raw : raw;
    };
    for (let j = 0; j < sCols.length - 1; j++) {
      const s0 = sCols[j], s1 = sCols[j + 1];
      const a = grid[r][j], b2 = grid[r][j + 1], c = grid[r + 1][j + 1], d = grid[r + 1][j];
      const m00 = multAt(r0.t, stripP, s0), m01 = multAt(r0.t, stripP, s1);
      const m10 = multAt(r1.t, stripP, s0), m11 = multAt(r1.t, stripP, s1);
      const ua = [uOf(s0), vOf(r0.t)], ub = [uOf(s1), vOf(r0.t)];
      const uc = [uOf(s1), vOf(r1.t)], ud = [uOf(s0), vOf(r1.t)];
      const n0 = norms[r], n1 = norms[r + 1];
      // Upward winding (a, c, b) and (a, d, c) with shared smooth normals.
      pushVert(a, n0, m00, ua); pushVert(c, n1, m11, uc); pushVert(b2, n0, m01, ub);
      pushVert(a, n0, m00, ua); pushVert(d, n1, m10, ud); pushVert(c, n1, m11, uc);
    }
  }

  // Watertight slab underside and per-plank end-grain side faces with seam ticks.
  const sideCol = hexRGB(0x926038), seamCol = hexRGB(0x6b4329), botCol = hexRGB(0x4c2e1e);
  for (let r = 0; r < rows.length - 1; r++) {
    const t0 = rows[r].t, t1 = rows[r + 1].t;
    const a = localPt(b, t0, -HALF_W, yAt(t0));
    const d = localPt(b, t0, HALF_W, yAt(t0));
    const c = localPt(b, t1, HALF_W, yAt(t1));
    const e = localPt(b, t1, -HALF_W, yAt(t1));
    const ab = localPt(b, t0, -HALF_W, frameY(t0) - 0.16);
    const db = localPt(b, t0, HALF_W, frameY(t0) - 0.16);
    const cb = localPt(b, t1, HALF_W, frameY(t1) - 0.16);
    const eb = localPt(b, t1, -HALF_W, frameY(t1) - 0.16);
    batch.quad(ab, eb, cb, db, botCol, botCol, botCol, botCol, [0, -1, 0]);
    const pShade = 0.9 + (r % 3) * 0.05;
    const sc = scaledRGB(sideCol, pShade);
    batch.quad(ab, a, e, eb, scaledRGB(sc, 0.85), sc, sc, scaledRGB(sc, 0.85), [-1, 0, 0]);
    batch.quad(d, db, cb, c, sc, scaledRGB(sc, 0.85), scaledRGB(sc, 0.85), sc, [1, 0, 0]);
  }
  // Dark vertical end-grain joint ticks on outer plank ends (inside t bounds).
  for (let p = 1; p < N; p++) {
    const t = edges[p];
    const dy0 = frameY(t) - 0.158, dy1 = frameY(t) - 0.012;
    for (const s of [-HALF_W - 0.001, HALF_W + 0.001]) {
      const w = 0.005;
      batch.quad(localPt(b, t - w, s, dy0), localPt(b, t + w, s, dy0),
        localPt(b, t + w, s, dy1), localPt(b, t - w, s, dy1),
        seamCol, seamCol, seamCol, seamCol, [s < 0 ? -1 : 1, 0, 0]);
    }
  }
}


// ---------------------------------------------------------------------------
// Swept profile along t: closed cross-section, all sides + end caps.
// Each profile entry: { s, y, col } in (lateral, offset above deckY).
// ---------------------------------------------------------------------------
function buildStructure(b, batch, pal, register) {

  // Deep chestnut longitudinal main beams + outer stringers under deck slab.
  for (const s0 of [-2.58, -1.29, 0, 1.29, 2.58]) {
    const prof = [
      { s: s0 - 0.11, y: -0.43, col: hexRGB(pal.beam) },
      { s: s0 + 0.11, y: -0.43, col: hexRGB(pal.beam) },
      { s: s0 + 0.11, y: -0.15, col: hexRGB(pal.beamWarm) },
      { s: s0 - 0.11, y: -0.15, col: hexRGB(pal.beamWarm) }
    ];
    // Bottom face darker via extra bottom-only tint: build with 4 faces + dark bottom quad.
    sweepProfileTinted(b, batch, prof, -10.04, 10.04, hexRGB(pal.beamDark));
  }
  for (const sign of [-1, 1]) {
    const s0 = sign * 3.23;
    const prof = [
      { s: s0 - 0.065, y: -0.43, col: hexRGB(pal.beam) },
      { s: s0 + 0.065, y: -0.43, col: hexRGB(pal.beam) },
      { s: s0 + 0.065, y: -0.155, col: hexRGB(pal.beamWarm) },
      { s: s0 - 0.065, y: -0.155, col: hexRGB(pal.beamWarm) }
    ];
    sweepProfileTinted(b, batch, prof, -10.05, 10.05, hexRGB(pal.beamDark));
  }

  // Low timber wheel-guard curb outside rail centre (never narrows 5.4m lane).
  for (const sign of [-1, 1]) {
    const s0 = sign * 3.18;
    sweepProfileTinted(b, batch, [
      { s: s0 - 0.08, y: -0.03, col: hexRGB(pal.railSide) },
      { s: s0 + 0.08, y: -0.03, col: hexRGB(pal.railSide) },
      { s: s0 + 0.08, y: 0.095, col: hexRGB(pal.railTop) },
      { s: s0 - 0.08, y: 0.095, col: hexRGB(pal.railTop) }
    ], -9.62, 9.62, hexRGB(pal.beamDark));
  }

  // Two-tier open railing at ±RAIL_S; fuller chamfered handrail with bright top face.
  for (const sign of [-1, 1]) {
    const s0 = sign * RAIL_S;
    const hand = [
      { s: s0 - 0.065, y: 0.968 },
      { s: s0 + 0.065, y: 0.968 },
      { s: s0 + 0.065, y: 1.03 },
      { s: s0 + 0.044, y: 1.05 },
      { s: s0 - 0.044, y: 1.05 },
      { s: s0 - 0.065, y: 1.03 }
    ];
    hand[0].col = hand[1].col = hexRGB(pal.beamDark);
    hand[2].col = hand[5].col = hexRGB(pal.railSide);
    hand[3].col = hand[4].col = hexRGB(pal.railTop);
    sweepProfileTinted(b, batch, hand, -9.55, 9.55, hexRGB(pal.beamDark), hexRGB(pal.railBevel));

    sweepProfileTinted(b, batch, [
      { s: s0 - 0.04, y: 0.49, col: hexRGB(pal.beam) },
      { s: s0 + 0.04, y: 0.49, col: hexRGB(pal.beam) },
      { s: s0 + 0.04, y: 0.565, col: hexRGB(pal.railTop) },
      { s: s0 - 0.04, y: 0.565, col: hexRGB(pal.railTop) }
    ], -9.24, 9.24, hexRGB(pal.beamDark));
  }

  // Sparse posts (3m rhythm) with iron/colour collars and pyramidal cap hats.
  for (const sign of [-1, 1]) {
    const s0 = sign * RAIL_S;
    for (let pi = 0; pi < POST_T.length; pi++) {
      const t = POST_T[pi];
      const yd = frameY(t);
      const p = localPt(b, t, s0, 0);
      const postCol = pi % 2 === 0 ? pal.railSide : pal.beam;
      batch.box(p[0], yd + 0.39, p[2], 0.068, 0.75, 0.068, postCol, { top: 1.12, bot: 0.55, low: 0.86, endX: 1.03 });
      // Collar ring (柱脚箍) and slightly proud metal band.
      batch.box(p[0], yd + 0.145, p[2], 0.083, 0.038, 0.083, pal.collar, { top: 1.25, bot: 0.7, low: 0.9 });
      batch.box(p[0], yd + 0.095, p[2], 0.078, 0.025, 0.078, pal.accent, { top: 1.12, bot: 0.7, low: 0.92 });
      // Neck + overhanging pyramid cap + tiny accent finial button.
      batch.box(p[0], yd + 1.155, p[2], 0.075, 0.015, 0.075, pal.cap, { top: 1.18, bot: 0.8 });
      batch.pyramid(p[0], yd + 1.17, p[2], 0.102, 0.062, pal.cap);
      batch.octa(p[0], yd + 1.245, p[2], 0.02, 0.025, 0.02, pal.accentBright);
    }
    // Short knee braces in the two outer bays only; centre bays stay wide open.
    for (const [tPost, dirT] of [[-9.15, 1], [9.15, -1]]) {
      for (const off of [0.52]) {
        const a = localPt(b, tPost, s0, frameY(tPost) + 0.79);
        const t2 = tPost + dirT * off;
        const c = localPt(b, t2, s0, frameY(t2) + 0.968);
        batch.beam(a, c, 0.056, 0.062, pal.beam, { low: 0.9 });
      }
    }
  }

  // Rail collision: dense small circles on the true rail curves + post nodes.
  // |t| >= 9.35 mouths and t = ±10 bridgeheads stay completely clear.
  const nRail = 58;
  for (let i = 0; i <= nRail; i++) {
    const t = -9.2 + (18.4 * i) / nRail;
    for (const sign of [-1, 1]) {
      const [wx, wz] = worldXZ(b, t, sign * RAIL_S);
      register(wx, wz, 0.14, 'bridge-rail');
    }
  }
  for (const t of POST_T) {
    for (const sign of [-1, 1]) {
      const [wx, wz] = worldXZ(b, t, sign * RAIL_S);
      register(wx, wz, 0.15, 'bridge-post');
    }
  }
}

// Swept profile with explicit bottom-face colour and optional bevel-highlight
// segments between vertex indices 2->3 and 4->5 of a 6-point handrail profile.
function sweepProfileTinted(b, batch, profile, tStart, tEnd, bottomCol, bevelCol) {
  const ts = [tStart];
  for (let t = Math.ceil(tStart * 2) / 2; t < tEnd - 1e-6; t += 0.5) {
    if (t > tStart + 1e-4) ts.push(t);
  }
  ts.push(tEnd);
  const n = profile.length;
  let cx = 0, cy = 0;
  for (const p of profile) { cx += p.s; cy += p.y; }
  cx /= n; cy /= n;
  for (let i = 0; i < ts.length - 1; i++) {
    const t0 = ts[i], t1 = ts[i + 1];
    for (let k = 0; k < n; k++) {
      const p = profile[k], q = profile[(k + 1) % n];
      const mx = (p.s + q.s) / 2, my = (p.y + q.y) / 2;
      let hs = q.y - p.y, hy = -(q.s - p.s);
      if (hs * (mx - cx) + hy * (my - cy) < 0) { hs = -hs; hy = -hy; }
      let ca = p.col, cb = q.col;
      if (bottomCol && my < cy - 0.03) { ca = bottomCol; cb = bottomCol; }
      if (bevelCol && my > Math.max(p.y, q.y) - 1e-4) { ca = bevelCol; cb = bevelCol; }
      batch.quad(localPt(b, t0, p.s, frameY(t0) + p.y), localPt(b, t1, p.s, frameY(t1) + p.y),
        localPt(b, t1, q.s, frameY(t1) + q.y), localPt(b, t0, q.s, frameY(t0) + q.y),
        ca, ca, cb, cb, [hs, hy, 0]);
    }
  }
  const capCol = hexRGB(0x4a2d1e);
  for (const [t, hint] of [[ts[0], [0, 0, -1]], [ts[ts.length - 1], [0, 0, 1]]]) {
    const mid = localPt(b, t, cx, frameY(t) + cy);
    for (let k = 0; k < n; k++) {
      batch.tri(mid, localPt(b, t, profile[k].s, frameY(t) + profile[k].y),
        localPt(b, t, profile[(k + 1) % n].s, frameY(t) + profile[(k + 1) % n].y),
        capCol, capCol, capCol, hint);
    }
  }
}

// ---------------------------------------------------------------------------
// Under-bridge framing: cross cap beams, battered piles, tie beams & struts.
// Every pile is anchored 0.55m below its local minimum ground sample.
// ---------------------------------------------------------------------------
function buildSubstructure(b, floor, batch, pal) {
  const pileS = [-2.45, 0, 2.45];
  const kept = [];
  for (const tB of BENT_CANDIDATES) {
    const crossBot = frameY(tB) - 0.69;
    let maxG = -Infinity;
    for (const sp of pileS) maxG = Math.max(maxG, minGround(floor, b, tB, sp, 0.2, 0.2));
    if (crossBot - maxG > 0.42 || tB === 0) kept.push({ t: tB, maxG });
  }

  for (let bi = 0; bi < kept.length; bi++) {
    const { t: tB, maxG } = kept[bi];
    const crossTop = frameY(tB) - 0.435, crossBot = frameY(tB) - 0.69;
    const yMid = (crossTop + crossBot) / 2;
    // Transverse cap timber (横木承梁) with overhanging end grain past deck edge.
    batch.beam(localPt(b, tB, -3.47, yMid), localPt(b, tB, 3.47, yMid),
      0.26, crossTop - crossBot, pal.beam, { top: 0.82, bot: 0.58, low: 0.86, endZ: 1.1 });

    for (const sp of pileS) {
      const gMin = minGround(floor, b, tB, sp, 0.2, 0.2);
      const yBot = gMin - 0.55, yTop = crossBot + 0.04;
      const topP = localPt(b, tB, sp, yTop);
      const botP = localPt(b, tB, sp * 1.05, yBot);
      if (yTop > 0.46 && yBot < 0.08) {
        const f = clamp((0.34 - yBot) / (yTop - yBot), 0.15, 0.85);
        const midP = lerp3(botP, topP, f);
        batch.beam(botP, midP, 0.218, 0.218, 0x3f3424, { top: 0.95, bot: 0.7, low: 0.85 });
        batch.beam(midP, topP, 0.205, 0.205, pal.beam, { top: 0.85, bot: 0.8, low: 0.86 });
      } else {
        batch.beam(botP, topP, 0.208, 0.208, pal.beam, { top: 0.85, bot: 0.6, low: 0.68 });
      }
    }

    // Inclined struts in the bent plane + horizontal tie beam above splash zone.
    const yBraceBase = Math.max(WATER_Y + 0.38, maxG + 0.32);
    if (crossBot - yBraceBase > 0.38) {
      for (const sign of [-1, 1]) {
        batch.beam(localPt(b, tB, sign * 2.50, yBraceBase), localPt(b, tB, sign * 1.12, crossBot - 0.02),
          0.11, 0.12, pal.beamWarm, { top: 0.95, bot: 0.62, low: 0.85 });
      }
      if (yBraceBase > maxG + 0.2) {
        batch.beam(localPt(b, tB, -2.62, yBraceBase), localPt(b, tB, 2.62, yBraceBase),
          0.11, 0.12, pal.beam, { top: 0.95, bot: 0.62, low: 0.85 });
      }
    }
  }

  // Outer longitudinal diagonal struts between neighbouring bents, leaving wide water windows.
  for (let i = 0; i < kept.length - 1; i++) {
    const t1 = kept[i].t, t2 = kept[i + 1].t;
    const fromLeft = (t1 + t2) / 2 < 0;
    const tLow = fromLeft ? t1 : t2, tHigh = fromLeft ? t2 : t1;
    for (const sign of [-1, 1]) {
      const gLow = minGround(floor, b, tLow, sign * 2.72, 0.15, 0.15);
      const yLow = Math.max(WATER_Y + 0.42, gLow + 0.32), yHigh = frameY(tHigh) - 0.67;
      if (yHigh - yLow < 0.42) continue;
      batch.beam(localPt(b, tLow, sign * 2.72, yLow), localPt(b, tHigh, sign * 2.72, yHigh),
        0.095, 0.105, pal.beam, { top: 1.05, bot: 0.65, low: 0.88 });
    }
  }
}

const lerp3 = (a, b2, t) => [mix(a[0], b2[0], t), mix(a[1], b2[1], t), mix(a[2], b2[2], t)];

// ---------------------------------------------------------------------------
// Staggered warm/cool grey stone abutments at t ≈ ±8m, skewed with river bank.
// Running-bond courses, mortar backing core, tapered wing walls, flush ends.
// ---------------------------------------------------------------------------
const STONE_HEX = [0x8f8474, 0x998e7e, 0x83796c, 0x7e7b73, 0x948a79, 0x8a8478, 0x9c907d, 0x7d7468];
const CAP_HEX = [0x9a9080, 0x8e887c, 0xa29786];

function mossTintedRGB(hex, mossAmt, rng) {
  scratchColor.setHex(hex);
  if (mossAmt > 0.01) scratchColor.lerp(_mossCol.setHex(0x59683e), mossAmt);
  const v = 0.94 + rng() * 0.12;
  return [scratchColor.r * v, scratchColor.g * v, scratchColor.b * v];
}
const _mossCol = new THREE.Color();

function riverSlopeAt(b, samples) {
  if (!Array.isArray(samples) || samples.length < 2) return 0;
  let a = null, c = null, da = Infinity, dc = Infinity;
  for (const p of samples) {
    const dA = Math.abs(p.x - (b.x - 8)), dC = Math.abs(p.x - (b.x + 8));
    if (dA < da) { da = dA; a = p; }
    if (dC < dc) { dc = dC; c = p; }
  }
  if (!a || !c || Math.abs(c.x - a.x) < 1) return 0;
  return clamp((c.z - a.z) / (c.x - a.x), -0.28, 0.28);
}

function buildAbutments(b, floor, samples, batch, register, rng, folB) {
  const slope = riverSlopeAt(b, samples);
  const yaw = -Math.atan(slope);
  const mortar = 0x4a433a;
  const courseH = 0.20;

  const mossC = hexRGB(0x5e7d38), mossHi = hexRGB(0x779947);
  const tuftRoot = hexRGB(0x47682d), tuftTip = hexRGB(0x9cbb56);

  // Small moss cushion or grass tuft rooted on stone ledge / soil (folB = Flora mesh).
  const addMossPatch = (wx, wy, wz, r) => {
    if (!folB) return;
    folB.octa(wx - b.x, wy + 0.012, wz - b.z, r, 0.038, r * 0.82, mossC);
    folB.octa(wx - b.x + r * 0.24, wy + 0.018, wz - b.z - r * 0.14, r * 0.55, 0.03, r * 0.5, mossHi);
  };
  const addLedgeTuft = (wx, wy, wz, scale = 1) => {
    if (!folB) return;
    const lx = wx - b.x, lz = wz - b.z;
    for (let i = 0; i < 5; i++) {
      const a = rng() * Math.PI * 2, h = (0.14 + rng() * 0.11) * scale, lean = (0.04 + rng() * 0.06) * scale;
      const bx = Math.cos(a), bz = Math.sin(a), px = -bz, pz = bx;
      const w0 = 0.016;
      const p00 = [lx - px * w0, wy - 0.02, lz - pz * w0], p01 = [lx + px * w0, wy - 0.02, lz + pz * w0];
      const cx1 = lx + bx * lean * 0.4, cz1 = lz + bz * lean * 0.4, cy1 = wy + h * 0.6;
      const p10 = [cx1 - px * w0 * 0.55, cy1, cz1 - pz * w0 * 0.55];
      const p11 = [cx1 + px * w0 * 0.55, cy1, cz1 + pz * w0 * 0.55];
      const tip = [lx + bx * lean, wy + h, lz + bz * lean];
      folB.quad(p00, p01, p11, p10, tuftRoot, tuftRoot, tuftTip, tuftTip, [0, 1, 0]);
      folB.tri(p10, p11, tip, tuftTip, tuftTip, tuftTip, [0, 1, 0]);
    }
  };

  for (const dir of [-1, 1]) {
    // Move masonry front toward the water (low on the bank toe, above waterline
    // and clear of the river channel) so 2-3 courses + cap read outside soil.
    let t0abs = 6.25;
    for (let tryT = 7.0; tryT >= 5.55; tryT -= 0.05) {
      let ok = true, sumExposed = 0, cnt = 0;
      for (let s = -3.2; s <= 3.21; s += 0.8) {
        const t = dir * tryT + slope * s;
        if (t * dir < 5.45 || t * dir > 7.4) { ok = false; break; }
        const [wx, wz] = worldXZ(b, t, s);
        const g = floor.heightAt(wx, wz);
        if (g < WATER_Y + 0.18) { ok = false; break; }
        sumExposed += (deckY(clamp(t, -HALF_LEN, HALF_LEN)) - 0.425) - g;
        cnt++;
      }
      if (ok && cnt && sumExposed / cnt >= 0.56) { t0abs = tryT; break; }
    }
    const SF = 3.52;
    const tFront = s => dir * t0abs + slope * s;
    const capTop = t => frameY(clamp(t, -HALF_LEN, HALF_LEN)) - 0.425;

    // Mortar backing wall recessed behind stone faces, embedded deep into bank.
    for (let s = -SF; s < SF - 1e-4; s += 0.41) {
      const sB = Math.min(SF, s + 0.41), sc = (s + sB) / 2;
      const tf = tFront(sc), tc = tf + dir * 0.23;
      const yTop = capTop(tc) - 0.03;
      const yBot = minGround(floor, b, tc, sc, 0.25, 0.24) - 0.38;
      if (yTop <= yBot + 0.04) continue;
      const lx = frameX(b, tc) + sc;
      batch.yawBox(lx, (yTop + yBot) / 2, tc, (sB - s) / 2 + 0.008, (yTop - yBot) / 2, 0.19,
        yaw, mortar, { top: 0.85, bot: 0.7, low: 0.85 });
    }

    // Running-bond ashlar courses (错缝): exact disjoint horizontal bands.
    let yBotMin = Infinity, minCapTop = Infinity;
    for (let s = -3.2; s <= 3.2; s += 0.8) {
      yBotMin = Math.min(yBotMin, minGround(floor, b, tFront(s), s, 0.25, 0.25));
      minCapTop = Math.min(minCapTop, capTop(tFront(s) + dir * 0.21));
    }
    const cTop = Math.round((minCapTop - 0.175 - 0.014) / courseH) - 1;
    const capBottom = (cTop + 1) * courseH + 0.004;
    const cMin = Math.floor((yBotMin - 0.1) / courseH);
    for (let c = cMin; c <= cTop; c++) {
      const y0 = c * courseH, y1 = (c + 1) * courseH - 0.016;
      let s = -SF;
      if (c % 2 !== 0) {
        const w = 0.32 + rng() * 0.07;
        placeFrontStone(b, floor, batch, dir, s, s + w, tFront, y0, y1, yaw, rng);
        s += w;
      }
      while (s < SF - 0.05) {
        const w = Math.min(SF - s, 0.56 + rng() * 0.30);
        placeFrontStone(b, floor, batch, dir, s, s + w, tFront, y0, y1, yaw, rng);
        s += w;
      }
    }

    // Capstone course supporting main beams (top kisses beam underside at -0.425).
    let sCap = -SF;
    while (sCap < SF - 0.05) {
      const w = Math.min(SF - sCap, 0.78 + rng() * 0.24);
      const sc = sCap + w / 2, tf = tFront(sc), tc = tf + dir * 0.23;
      const yTop = capTop(tc), yBot = capBottom;
      if (yTop > yBot + 0.05) {
        const lx = frameX(b, tc) + sc;
        batch.yawBox(lx, (yTop + yBot) / 2, tc, (w - 0.014) / 2, (yTop - yBot) / 2, 0.255,
          yaw, CAP_HEX[Math.floor(rng() * CAP_HEX.length)], { top: 1.16, bot: 0.65, low: 0.9, endX: 0.95 });
      }
      sCap += w;
    }

    // Moss & small grass tufts at river-facing base corners and cap ends.
    for (const cornerS of [-1, 1]) {
      const sCorner = cornerS * (SF - 0.32);
      const tFoot = tFront(sCorner) - dir * 0.18;
      const [wx, wz] = worldXZ(b, tFoot, sCorner);
      const gy = floor.heightAt(wx, wz);
      if (gy > WATER_Y + 0.06) {
        addMossPatch(wx, gy, wz, 0.19 + rng() * 0.06);
        addLedgeTuft(wx + cornerS * 0.12, gy, wz - dir * 0.06, 0.9);
      }
      const tCap = tFront(cornerS * (SF - 0.55));
      const sCapM = cornerS * (SF - 0.55);
      const [cxw, czw] = worldXZ(b, tCap, sCapM);
      addMossPatch(cxw, capTop(tCap) - 0.015, czw, 0.13 + rng() * 0.04);
    }

    // Wing walls in unsigned u = |t| along both dir signs (previous signed
    // while/for loops never ran on negative-t bridgeheads). Stone faces proud
    // of recessed mortar core, tapering into soil toward the bridgehead.
    for (const sideSign of [-1, 1]) {
      const sCenter = sideSign * 3.50;
      const uStart = Math.abs(tFront(sideSign * 3.3));
      const uEnd = 10.35;
      const span = uEnd - uStart;
      const tipGround = floor.heightAt(...worldXZ(b, dir * uEnd, sCenter));
      const yStartTop = frameY(clamp(dir * uStart, -HALF_LEN, HALF_LEN)) - 0.43;
      const yEndTop = Math.min(tipGround - 0.08, yStartTop - 0.1);
      // Monotonic in u: min over [uA,uB] is always at outer end uB.
      const wingTop = u => {
        const f = clamp((u - uStart) / Math.max(0.5, span), 0, 1);
        return mix(yStartTop, yEndTop, Math.pow(f, 1.15));
      };
      const W_CAP_H = 0.095;
      const cMaxAt = u => Math.floor((wingTop(u) - W_CAP_H - 0.012 - courseH + 0.016) / courseH);

      const nSeg = 10;
      for (let i = 0; i < nSeg; i++) {
        const uA = uStart + (span * i) / nSeg, uB = uStart + (span * (i + 1)) / nSeg;
        const um = (uA + uB) / 2, tm = dir * um;
        const capBot = (cMaxAt(uB) + 1) * courseH + 0.004, capT = capBot + W_CAP_H;
        const gSeg = minGround(floor, b, tm, sCenter, 0.2, (uB - uA) * 0.45);
        if (capT < gSeg + 0.1) continue;
        const yCoreB = gSeg - 0.3, yCoreT = capBot + 0.02;
        batch.box(frameX(b, tm) + sCenter - sideSign * 0.015, (yCoreT + yCoreB) / 2, tm,
          0.19, (yCoreT - yCoreB) / 2, (uB - uA) / 2 + 0.004, mortar, { top: 0.85, bot: 0.7, low: 0.85 });
        batch.box(frameX(b, tm) + sCenter, (capT + capBot) / 2, tm, 0.225, (capT - capBot) / 2, (uB - uA) / 2 - 0.003,
          CAP_HEX[Math.floor(rng() * CAP_HEX.length)], { top: 1.15, bot: 0.68, low: 0.92 });
      }

      let minSoil = Infinity;
      for (let i = 0; i <= 8; i++) {
        minSoil = Math.min(minSoil, minGround(floor, b, dir * (uStart + (span * i) / 8), sCenter, 0.2, 0.2));
      }
      for (let c = Math.floor((minSoil - 0.1) / courseH); c <= cMaxAt(uStart); c++) {
        const y0 = c * courseH, y1 = (c + 1) * courseH - 0.016;
        let u = uStart + (c % 2 !== 0 ? 0.22 : 0);
        while (u < uEnd - 0.04) {
          const len = Math.min(uEnd - u, 0.50 + rng() * 0.26);
          const um = u + len / 2, tm = dir * um;
          const g = minGround(floor, b, tm, sCenter, 0.18, len * 0.42);
          // Disjoint band [y0,y1]; fits under cap bottom because wingTop is monotonic.
          if (c <= cMaxAt(u + len) && y1 > g + 0.045) {
            const mossAmt = clamp(1 - (y0 - g) / 0.42, 0, 1) * 0.32;
            batch.box(frameX(b, tm) + sCenter, (y1 + y0) / 2, tm, 0.21, (y1 - y0) / 2, Math.max(0.04, (len - 0.016) / 2),
              mossTintedRGB(STONE_HEX[Math.floor(rng() * STONE_HEX.length)], mossAmt, rng),
              { top: 1.15, bot: 0.62, low: 0.88 });
          }
          u += len;
        }
      }

      // Moss & grass tufts on exposed outer wing ledges and soil shoulders.
      for (const [uOff, uSegEndOff] of [[0.3, 0.65], [0.95, 1.3]]) {
        const uLedge = uStart + uOff;
        const tm = dir * uLedge;
        const g = floor.heightAt(...worldXZ(b, tm, sCenter));
        const cSeg = cMaxAt(uStart + uSegEndOff);
        const capY = (cSeg + 1) * courseH + 0.004 + W_CAP_H;
        const [wx, wz] = worldXZ(b, tm, sideSign * 3.60);
        if (capY > g + 0.18) {
          addMossPatch(wx, capY - 0.01, wz, 0.14 + rng() * 0.04);
          addLedgeTuft(wx, capY, wz + dir * 0.06, 0.85);
        } else if (g > WATER_Y + 0.08) {
          addMossPatch(wx, g, wz, 0.18);
          addLedgeTuft(wx + sideSign * 0.1, g, wz, 1);
        }
      }

      // Colliders follow the exposed wing wall (clear of lane & ±10 bridgeheads).
      for (let k = 0; k <= 4; k++) {
        const tw = dir * (uStart + 0.25 + k * 0.52);
        const [wx, wz] = worldXZ(b, tw, sCenter);
        register(wx, wz, 0.17, 'bridge-wing');
      }

      // Short granite edge stones finishing the bridgehead outside the lane.
      for (const [tA, tB2] of [[9.63, 9.81], [9.825, 9.995]]) {
        const aT = dir * tA, bT = dir * tB2;
        const sPos = sideSign * 3.17;
        batch.beam(localPt(b, aT, sPos, frameY(aT) - 0.018), localPt(b, bT, sPos, frameY(bT) - 0.018),
          0.19, 0.075, 0xa39a8c, { top: 1.12, bot: 0.7, low: 0.92 });
      }
    }
  }

  // Compacted gravel chips pressed into soil shoulders (half-buried, never steps).
  for (let i = 0; i < 100; i++) {
    const dir = rng() < 0.5 ? -1 : 1;
    const t = dir * (9.86 + rng() * 3.1);
    const sideSign = rng() < 0.5 ? -1 : 1;
    const s = sideSign * (2.72 + rng() * 1.45);
    const [wx, wz] = worldXZ(b, t, s);
    const g = floor.heightAt(wx, wz);
    if (g < WATER_Y + 0.1) continue;
    const r = 0.045 + rng() * 0.085, h = 0.018 + rng() * 0.026;
    const cxL = frameX(b, t) + s;
    const topC = [cxL, g + h, t];
    const GRAVEL_HEX = [0x7c7162, 0x877c6b, 0x77756e, 0x6f6352, 0x837d72];
    const col = hexRGB(GRAVEL_HEX[Math.floor(rng() * GRAVEL_HEX.length)]);
    const rim = [];
    const sides = 5;
    const rot = rng() * Math.PI * 2;
    for (let k = 0; k < sides; k++) {
      const a = rot + (k * Math.PI * 2) / sides + (rng() - 0.5) * 0.3;
      const rr = r * (0.75 + rng() * 0.4);
      const dx = Math.cos(a) * rr, dz = Math.sin(a) * rr;
      rim.push([cxL + dx, floor.heightAt(wx + dx, wz + dz) + 0.003, t + dz]);
    }
    for (let k = 0; k < sides; k++) {
      batch.tri(topC, rim[k], rim[(k + 1) % sides], scaledRGB(col, 1.12), col, col, [0, 1, 0]);
    }
  }
}

function placeFrontStone(b, floor, batch, dir, sL, sR, tFront, y0, y1, yaw, rng) {
  const w = sR - sL;
  if (w < 0.14 || y1 <= y0 + 0.04) return;
  const sc = (sL + sR) / 2, tf = tFront(sc);
  const g = minGround(floor, b, tf, sc, w * 0.44, 0.2);
  if (y1 < g + 0.045) return; // below local soil surface
  const footing = y0 <= g + 0.05;
  // Lowest exposed course projects ~7.5cm toward river as a low plinth course.
  const tFace = tf - dir * (footing ? 0.075 : 0);
  const tBack = tf + dir * 0.41;
  const tBox = (tFace + tBack) / 2, halfZ = Math.abs(tBack - tFace) / 2;
  const mossAmt = clamp(1 - (y0 - g) / 0.42, 0, 1) * 0.32;
  const col = mossTintedRGB(STONE_HEX[Math.floor(rng() * STONE_HEX.length)], mossAmt, rng);
  const lx = frameX(b, tBox) + sc;
  batch.yawBox(lx, (y1 + y0) / 2, tBox, (w - 0.017) / 2, (y1 - y0) / 2, halfZ + (rng() - 0.5) * 0.006,
    yaw, col, { top: 1.15, bot: 0.62, low: 0.88, endX: 0.95 });
}

// ---------------------------------------------------------------------------
// Small eave lanterns on outboard brackets of the four bridgehead posts.
// Patina copper hip roof, lattice frame, cream washi paper (self-lit at night).
// Lantern centres sit at |s| = 3.50m so roofs never hang over the 5.4m lane.
// ---------------------------------------------------------------------------
function faceBox(batch, cx, cy, cz, U, N, halfU, halfY, halfN, col, opt) {
  batch.boxBasis([cx, cy, cz], mul(U, halfU), [0, halfY, 0], mul(N, halfN), col, opt);
}

function buildOneLantern(b, tL, signS, pal, structB, paperB) {
  const sLan = signS * 3.50;
  const lx = frameX(b, tL) + sLan, lz = tL;
  const yBase = frameY(tL) + 1.24;

  // Corbel arm from rail post (|s|=3.04) out to lantern tray, plus diagonal strut.
  structB.beam(localPt(b, tL, signS * (RAIL_S - 0.05), yBase - 0.035),
    localPt(b, tL, signS * 3.62, yBase - 0.035), 0.095, 0.07, pal.beamWarm, { top: 1.05, bot: 0.6, low: 0.9 });
  structB.beam(localPt(b, tL, signS * RAIL_S, yBase - 0.34),
    localPt(b, tL, signS * 3.50, yBase - 0.065), 0.06, 0.065, pal.beam, { low: 0.85 });

  // Dark brown stepped wooden base tray (暗褐底托).
  structB.box(lx, yBase + 0.025, lz, 0.18, 0.025, 0.18, pal.tray, { top: 1.15, bot: 0.65, low: 0.9 });
  structB.box(lx, yBase + 0.067, lz, 0.145, 0.018, 0.145, pal.beam, { top: 1.12, bot: 0.7 });

  // Cream washi paper box with bright mid band and proper UVs for glow falloff.
  const hp = 0.123, yp0 = yBase + 0.085, yp1 = yBase + 0.345, ypm = (yp0 + yp1) / 2;
  const cBot = hexRGB(0xe5c17c), cMid = hexRGB(0xfde9b8), cTop = hexRGB(0xe9cc8e);
  const faces = [
    { N: [0, 0, 1], U: [1, 0, 0] }, { N: [1, 0, 0], U: [0, 0, -1] },
    { N: [0, 0, -1], U: [-1, 0, 0] }, { N: [-1, 0, 0], U: [0, 0, 1] }
  ];
  for (const { N, U } of faces) {
    const pt = (y, uFrac) => [
      lx + N[0] * hp + U[0] * (uFrac - 0.5) * 2 * hp, y,
      lz + N[2] * hp + U[2] * (uFrac - 0.5) * 2 * hp
    ];
    const u0 = 0.06, u1 = 0.94;
    paperB.quad(pt(yp0, 0), pt(yp0, 1), pt(ypm, 1), pt(ypm, 0),
      cBot, cBot, cMid, cMid, N, [u0, 0], [u1, 0], [u1, 0.5], [u0, 0.5]);
    paperB.quad(pt(ypm, 0), pt(ypm, 1), pt(yp1, 1), pt(yp1, 0),
      cMid, cMid, cTop, cTop, N, [u0, 0.5], [u1, 0.5], [u1, 1], [u0, 1]);

    // Koshi wood lattice: 2 vertical bars + 1 horizontal bar per face, proud of paper.
    for (const du of [-0.041, 0.041]) {
      faceBox(structB, lx + N[0] * (hp + 0.004) + U[0] * du, ypm, lz + N[2] * (hp + 0.004) + U[2] * du,
        U, N, 0.006, 0.132, 0.007, pal.accent, { top: 1.1, bot: 0.8, low: 0.92 });
    }
    faceBox(structB, lx + N[0] * (hp + 0.005), ypm, lz + N[2] * (hp + 0.005),
      U, N, hp + 0.01, 0.0075, 0.008, pal.accent, { top: 1.15, bot: 0.85, low: 0.95 });
  }
  // Four corner mullions and top/bottom frame rims (赤栗 or 茶金 accent).
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    structB.box(lx + sx * (hp + 0.004), ypm, lz + sz * (hp + 0.004), 0.013, 0.134, 0.013,
      pal.accent, { top: 1.12, bot: 0.8, low: 0.94 });
  }
  structB.box(lx, yp0 - 0.01, lz, 0.142, 0.011, 0.142, pal.accent, { top: 0.85, bot: 0.65, low: 0.9 });
  structB.box(lx, yp1 + 0.011, lz, 0.142, 0.011, 0.142, pal.accent, { top: 1.18, bot: 0.8, low: 0.95 });

  // Flared deep teal-green copper hip roof with upturned corners and curved slopes.
  const ry0 = yp1 + 0.024;
  const rings = [
    { a: 0.38, y: 0, lift: 0.042 },
    { a: 0.285, y: 0.07, lift: 0.02 },
    { a: 0.17, y: 0.128, lift: 0.006 },
    { a: 0.095, y: 0.166, lift: 0 }
  ];
  const us = [-1, -0.5, 0, 0.5, 1];
  const q = (k, u, N, U) => {
    const r = rings[k];
    return [lx + U[0] * u * r.a + N[0] * r.a, ry0 + r.y + r.lift * u * u, lz + U[2] * u * r.a + N[2] * r.a];
  };
  for (const { N, U } of faces) {
    const hint = norm([N[0], 0.65, N[2]]);
    for (let k = 0; k < rings.length - 1; k++) {
      const colA = k === 0 ? hexRGB(pal.roof) : hexRGB(pal.roofLight);
      const colB = k === 0 ? hexRGB(pal.roofLight) : scaledRGB(hexRGB(pal.roofLight), 1.08);
      for (let j = 0; j < us.length - 1; j++) {
        structB.quad(q(k, us[j], N, U), q(k, us[j + 1], N, U),
          q(k + 1, us[j + 1], N, U), q(k + 1, us[j], N, U),
          colA, colA, colB, colB, hint);
      }
    }
    // Dark eave soffit underside from outer eave back to neck square.
    const under = hexRGB(pal.roofUnder);
    const inner = (u) => [lx + U[0] * u * 0.125 + N[0] * 0.125, ry0 - 0.004, lz + U[2] * u * 0.125 + N[2] * 0.125];
    for (let j = 0; j < us.length - 1; j++) {
      structB.quad(q(0, us[j], N, U), q(0, us[j + 1], N, U), inner(us[j + 1]), inner(us[j]),
        under, under, under, under, [0, -1, 0]);
    }
    // Upturned copper eave lip in 2 segments following corner lift.
    for (const [uA, uB] of [[-1, 0], [0, 1]]) {
      structB.beam(q(0, uA, N, U), q(0, uB, N, U), 0.028, 0.024, pal.roofRidge, { top: 1.15, bot: 0.7 });
    }
  }
  // Four raised hip ridges along corners.
  const corners = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (const [sx, sz] of corners) {
    for (let k = 0; k < rings.length - 1; k++) {
      const rA = rings[k], rB2 = rings[k + 1];
      const pA = [lx + sx * rA.a, ry0 + rA.y + rA.lift, lz + sz * rA.a];
      const pB = [lx + sx * rB2.a, ry0 + rB2.y + rB2.lift, lz + sz * rB2.a];
      structB.beam(pA, pB, 0.03, 0.026, pal.roofRidge, { top: 1.15, bot: 0.75 });
    }
  }
  structB.box(lx, ry0 + 0.174, lz, 0.075, 0.016, 0.075, pal.roofRidge, { top: 1.1, bot: 0.8 });
  structB.octa(lx, ry0 + 0.228, lz, 0.046, 0.062, 0.046, pal.accentBright);
}

function buildLanterns(b, structB, paperB, pal) {
  for (const tL of [-9.15, 9.15]) {
    for (const signS of [-1, 1]) buildOneLantern(b, tL, signS, pal, structB, paperB);
  }
}

// ---------------------------------------------------------------------------
// Bridge-foot moss cushions, grass tufts and restrained small wildflowers.
// Every vertex samples floor.heightAt at its own XZ: sits on soil, never floats.
// ---------------------------------------------------------------------------
function buildFlora(b, floor, folB, rng) {
  const rootC = hexRGB(0x3a5e2b), midC = hexRGB(0x6a963e), tipC = hexRGB(0xa8c65d);
  const mossIn = hexRGB(0x668a3d), mossMid = hexRGB(0x537535), mossRim = hexRGB(0x3f5b2b);
  const stemC = hexRGB(0x4b7534), goldC = hexRGB(0xe6b63e);
  const petals = [hexRGB(0xfdf4df), hexRGB(0xfdf4df), hexRGB(0xf5d563), hexRGB(0xefb6c6)];
  const hasBankD = typeof floor.bankDistance === 'function';
  const S_COUNT = 26;

  const okSpot = (wx, wz) => {
    const g = floor.heightAt(wx, wz);
    if (g < WATER_Y + 0.10) return false;
    if (hasBankD && floor.bankDistance(wx, wz) < 4.3) return false;
    return true;
  };

  const addMoss = (wx, wz) => {
    const gy = floor.heightAt(wx, wz);
    const r = 0.42 + rng() * 0.55;
    const rot = rng() * 6.28;
    const outer = [], inner = [];
    for (let k = 0; k < S_COUNT / 2; k++) {
      const a = rot + (k * Math.PI * 2) / (S_COUNT / 2) + (rng() - 0.5) * 0.25;
      const rr = r * (0.82 + rng() * 0.3);
      const dx = Math.cos(a) * rr, dz = Math.sin(a) * rr;
      const ox = wx + dx, oz = wz + dz;
      if (floor.heightAt(ox, oz) < WATER_Y + 0.08) return;
      outer.push([ox - b.x, floor.heightAt(ox, oz) + 0.01, oz - b.z]);
      const mx = wx + dx * 0.52, mz = wz + dz * 0.52;
      inner.push([mx - b.x, floor.heightAt(mx, mz) + 0.028, mz - b.z]);
    }
    const cPt = [wx - b.x, gy + 0.036, wz - b.z];
    const n = outer.length;
    for (let k = 0; k < n; k++) {
      const k2 = (k + 1) % n;
      folB.tri(cPt, inner[k], inner[k2], mossIn, mossMid, mossMid, [0, 1, 0]);
      folB.quad(inner[k], outer[k], outer[k2], inner[k2], mossMid, mossRim, mossRim, mossMid, [0, 1, 0]);
    }
  };

  const addTuft = (wx, wz) => {
    const gy = floor.heightAt(wx, wz);
    const blades = 5 + Math.floor(rng() * 3);
    const v = 0.88 + rng() * 0.25;
    const c0 = scaledRGB(rootC, v), c1 = scaledRGB(midC, v), c2 = scaledRGB(tipC, v);
    const lx = wx - b.x, lz = wz - b.z;
    for (let i = 0; i < blades; i++) {
      const a = rng() * Math.PI * 2, h = 0.2 + rng() * 0.3, lean = 0.06 + rng() * 0.15;
      const bx = Math.cos(a), bz = Math.sin(a), px = -bz, pz = bx;
      const w0 = 0.022, w1 = 0.014;
      const p00 = [lx - px * w0, gy - 0.02, lz - pz * w0], p01 = [lx + px * w0, gy - 0.02, lz + pz * w0];
      const cx1 = lx + bx * lean * 0.35, cz1 = lz + bz * lean * 0.35, cy1 = gy + h * 0.56;
      const p10 = [cx1 - px * w1, cy1, cz1 - pz * w1], p11 = [cx1 + px * w1, cy1, cz1 + pz * w1];
      const tip = [lx + bx * lean, gy + h * 0.93, lz + bz * lean];
      folB.quad(p00, p01, p11, p10, c0, c0, c1, c1, [0, 1, 0]);
      folB.tri(p10, p11, tip, c1, c1, c2, [0, 1, 0]);
    }
  };

  const addFlower = (wx, wz, petalCol) => {
    const gy = floor.heightAt(wx, wz), lx = wx - b.x, lz = wz - b.z;
    const h = 0.26 + rng() * 0.2, leanX = (rng() - 0.5) * 0.05, leanZ = (rng() - 0.5) * 0.05;
    const hx = lx + leanX, hy = gy + h, hz = lz + leanZ;
    folB.quad([lx - 0.006, gy - 0.02, lz], [lx + 0.006, gy - 0.02, lz], [hx + 0.005, hy, hz], [hx - 0.005, hy, hz],
      stemC, stemC, stemC, stemC, [0, 0, 1]);
    folB.quad([lx, gy - 0.02, lz - 0.006], [lx, gy - 0.02, lz + 0.006], [hx, hy, hz + 0.005], [hx, hy, hz - 0.005],
      stemC, stemC, stemC, stemC, [1, 0, 0]);
    const pr = 0.038 + rng() * 0.018, pw = 0.015 + rng() * 0.006;
    for (let k = 0; k < 5; k++) {
      const a = (k * Math.PI * 2) / 5 + rng() * 0.12;
      const ux = Math.cos(a), uz = Math.sin(a), vx = -uz, vz = ux;
      const inner = [hx + ux * 0.008, hy + 0.003, hz + uz * 0.008];
      const tip = [hx + ux * pr, hy + 0.009, hz + uz * pr];
      const s1 = [hx + ux * pr * 0.55 - vx * pw, hy + 0.007, hz + uz * pr * 0.55 - vz * pw];
      const s2 = [hx + ux * pr * 0.55 + vx * pw, hy + 0.007, hz + uz * pr * 0.55 + vz * pw];
      folB.quad(inner, s1, tip, s2, petalCol, petalCol, petalCol, petalCol, [0, 1, 0]);
    }
    folB.octa(hx, hy + 0.008, hz, 0.012, 0.009, 0.012, goldC);
  };

  for (const dir of [-1, 1]) {
    for (const sideSign of [-1, 1]) {
      for (let k = 0; k < 7; k++) {
        const far = k >= 5;
        const sMag = far ? 4.3 + rng() * 1.8 : 3.95 + rng() * 2.3;
        const tAbs = far ? 10.7 + rng() * 1.8 : 7.1 + rng() * 3.7;
        const s = sideSign * sMag, t = dir * tAbs;
        const [wx, wz] = worldXZ(b, t, s);
        const lx = wx - b.x;
        if (Math.abs(lx) < 3.82 && Math.abs(t) < 10.6) continue; // outside wing wall & lane
        if (!okSpot(wx, wz)) continue;

        addMoss(wx, wz);
        const nT = 3 + Math.floor(rng() * 3);
        for (let i = 0; i < nT; i++) {
          const gx = wx + (rng() - 0.5) * 1.7, gz = wz + (rng() - 0.5) * 1.7;
          const glx = gx - b.x;
          if (Math.abs(glx) < 3.74 && Math.abs(gz - b.z) < 10.6) continue;
          if (!okSpot(gx, gz)) continue;
          addTuft(gx, gz);
        }
        if (rng() < 0.58) {
          const pCol = petals[Math.floor(rng() * petals.length)];
          const nF = 3 + Math.floor(rng() * 3);
          for (let i = 0; i < nF; i++) {
            const fx = wx + (rng() - 0.5) * 1.1, fz = wz + (rng() - 0.5) * 1.1;
            if (!okSpot(fx, fz)) continue;
            addFlower(fx, fz, pCol);
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Public entry used by world.js markCrossings (scene, floor, samples, register).
// Four static meshes per bridge -> per-bridge frustum culling, no frame updates.
// ---------------------------------------------------------------------------
export function buildInnerBridgeArt(scene, floor, samples, register) {
  if (!scene || !Array.isArray(INNER_BRIDGES)) return [];
  const reg = typeof register === 'function' ? register : () => {};
  const res = getShared();
  const groups = [];

  INNER_BRIDGES.forEach(b => {
    const variant = b.x < 0 ? 0 : 1;
    const pal = bridgePalette(variant);
    const rng = mulberry32(variant === 0 ? 0x5b1043 : 0x9c27e1);
    const deckB = new GeoBatch(), structB = new GeoBatch();
    const folB = new GeoBatch(), paperB = new GeoBatch();

    buildDeck(b, deckB, rng);
    buildStructure(b, structB, pal, reg);
    buildSubstructure(b, floor, structB, pal);
    buildAbutments(b, floor, samples, structB, reg, rng, folB);
    buildLanterns(b, structB, paperB, pal);
    buildFlora(b, floor, folB, rng);

    const tag = variant === 0 ? 'Akaguri' : 'Chakin';
    const group = new THREE.Group();
    group.name = `InnerBridge_${tag}`;
    group.position.set(b.x, 0, b.z);
    group.matrixAutoUpdate = false;
    group.updateMatrix();

    const addMesh = (name, batch, material, cast, receive) => {
      if (!batch.pos.length) return;
      const mesh = new THREE.Mesh(batch.build(), material);
      mesh.name = `InnerBridge_${tag}_${name}`;
      mesh.castShadow = cast;
      mesh.receiveShadow = receive;
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
      group.add(mesh);
    };
    addMesh('Deck', deckB, res.deckMat, true, true);
    addMesh('Structure', structB, res.structureMat, true, true);
    addMesh('Flora', folB, res.foliageMat, false, true);
    addMesh('Washi', paperB, res.paperMat, false, true);
    scene.add(group);
    groups.push(group);
  });
  return groups;
}