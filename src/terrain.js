/* ============================================================
 * terrain.js · 主场景确定性高度场
 * ------------------------------------------------------------
 * 不依赖 DOM / Three.js，便于 Node 测试和浏览器共享同一套高度：
 * 1. 中央营地低地，外围逐渐起伏；
 * 2. 外围山丘群 + 边界山脊，给出非平原轮廓；
 * 3. 设施平台整平（pads）；
 * 4. 河道下切（river）；
 * 5. 主路 / 碎石路廊道按设计高程切坡（roads）。
 * 路基沿中心线段连续插值，轮胎接触点另按渲染三角面取高。
 * ============================================================ */

export const TERRAIN_SIZE = 180;
export const TERRAIN_HALF = 90;
// Keep the authored road bake on its original grid, independently of the world.
export const WORLD_SIZE = 1000;
export const PLAY_LIMIT = WORLD_SIZE / 2 - 2.5;

export function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

export function smoothstep(edge0, edge1, value) {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function hash2(x, z) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(z | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

function valueNoise(x, z) {
  const xi = Math.floor(x);
  const zi = Math.floor(z);
  const xf = x - xi;
  const zf = z - zi;
  const u = xf * xf * (3 - 2 * xf);
  const v = zf * zf * (3 - 2 * zf);
  const a = hash2(xi, zi);
  const b = hash2(xi + 1, zi);
  const c = hash2(xi, zi + 1);
  const d = hash2(xi + 1, zi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function ellipseBump(x, z, cx, cz, rx, rz, amp) {
  const dx = (x - cx) / rx;
  const dz = (z - cz) / rz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= 1) return 0;
  const q = 1 - d2;
  return amp * q * q;
}

/**
 * 基础山形：中央营地低地 + 四周丘群 + 边界山脊。
 * 高度在 |x| 或 |z| = 90 处收拢到 0，与远景地面衔接。
 */
export function baseTerrainHeight(x, z) {
  const radius = Math.hypot(x, z);
  const centerGate = smoothstep(16, 37, radius);

  let hills = 0;
  // 主路两侧的坡顶错开，保留通往展位的视线和一条较低的草谷。
  hills += ellipseBump(x, z, 24, 23, 20, 16, 2.4);
  hills += ellipseBump(x, z, -14, 29, 19, 16, 1.65);
  hills += ellipseBump(x, z, -27, 18, 18, 14, -0.65);
  hills += ellipseBump(x, z, -48, 24, 20, 17, 2.15);
  hills += ellipseBump(x, z, 52, 38, 35, 28, 2.65);   // 东部草甸缓丘
  hills += ellipseBump(x, z, 68, 72, 24, 20, 1.25);   // 东/北山脚
  hills += ellipseBump(x, z, 34, -56, 34, 22, 1.65);  // 南部岩丘
  hills += ellipseBump(x, z, -18, -66, 28, 18, 1.00); // 西南低丘
  hills += ellipseBump(x, z, -72, -8, 24, 34, 1.25);  // 西侧林坡
  hills += ellipseBump(x, z, -58, 54, 31, 22, 2.55);  // 西北松林坡
  hills += ellipseBump(x, z, -20, 76, 28, 16, 2.05);  // 北侧松林脊
  hills += (valueNoise(x * 0.035 + 11.3, z * 0.035 - 4.2) - 0.5) * 0.95;
  hills += (valueNoise(x * 0.09 + 3.1, z * 0.09 + 8.7) - 0.5) * 0.28;
  hills *= centerGate;

  // 地图四周形成连续的林坡/山脊；边界外由远景森林与山脊衔接。
  const edge = Math.max(Math.abs(x), Math.abs(z));
  const edgeInfluence = smoothstep(74, 87.5, edge);
  const edgeNoise = 0.62 + 0.38 * valueNoise(x * 0.06 + 7.3, z * 0.06 - 2.9);
  hills += edgeInfluence * edgeNoise * 2.3;

  const taper = 1 - smoothstep(87.5, 90, edge);
  return Math.max(-0.65, hills * taper);
}

// 垂足在相邻中心线样本之间移动，避免车辆每跨过半个采样间距就跳一级。
function projectRoad(samples, x, z) {
  if (samples.length === 1) return nearestSample(samples, x, z);
  let best = Infinity, index = 0, t = 0;
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i], b = samples[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const u = clamp01(((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1));
    const d2 = (x - a.x - u * dx) ** 2 + (z - a.z - u * dz) ** 2;
    if (d2 < best) {
      best = d2;
      index = i;
      t = u;
    }
  }
  const a = samples[index], b = samples[index + 1];
  const mix = (v, w) => v + t * (w - v);
  return {
    index: index + Math.round(t), distance: Math.sqrt(best),
    sample: {
      x: mix(a.x, b.x), z: mix(a.z, b.z), y: mix(a.y, b.y), kind: a.kind,
      halfWidth: mix(a.halfWidth, b.halfWidth), shoulder: mix(a.shoulder, b.shoulder)
    }
  };
}

function nearestSample(samples, x, z) {
  let best = -1;
  let bestD2 = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    const dx = x - sample.x;
    const dz = z - sample.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestD2) {
      bestD2 = d2;
      best = i;
    }
  }
  return { index: best, distance: Math.sqrt(bestD2), sample: samples[best] || null };
}

/**
 * 创建最终高度场。roads 中每条道路的样本：
 *   { x, z, y }，并带 halfWidth / shoulder 或道路级默认值。
 * pads 支持 circle {x,z,radius} 或 rect {x,z,halfW,halfD}，以及 blend / y。
 * river: { samples:[{x,z}], halfWidth, bankWidth, blend, bedY, bankY }。
 */
export function createTerrainField({
  roads = [],
  pads = [],
  river = null,
  base = baseTerrainHeight
} = {}) {
  const roadList = roads
    .filter((road) => road && road.samples && road.samples.length)
    .map((road) => ({
      name: road.name || '',
      halfWidth: road.halfWidth ?? 1.72,
      shoulder: road.shoulder ?? 0.5,
      verge: road.verge ?? 0,
      blend: road.blend ?? 3.2,
      kind: road.kind || 'road',
      samples: road.samples.map((sample) => ({
        x: sample.x,
        z: sample.z,
        y: sample.y ?? 0,
        halfWidth: sample.halfWidth ?? road.halfWidth ?? 1.72,
        shoulder: sample.shoulder ?? road.shoulder ?? 0.5,
        kind: road.kind || 'road'
      }))
    }));

  const padList = pads.filter(Boolean).map((pad) => ({
    ...pad,
    y: pad.y ?? 0,
    blend: pad.blend ?? 3,
    shape: pad.radius !== undefined ? 'circle' : 'rect'
  }));

  const riverSamples = river && river.samples ? river.samples : [];

  function padOutside(pad, x, z) {
    if (pad.shape === 'circle') {
      return Math.max(0, Math.hypot(x - pad.x, z - pad.z) - pad.radius);
    }
    return Math.max(
      0,
      Math.abs(x - pad.x) - pad.halfW,
      Math.abs(z - pad.z) - pad.halfD
    );
  }

  function applyPads(h, x, z) {
    for (const pad of padList) {
      const outside = padOutside(pad, x, z);
      if (outside <= 0) {
        h = pad.y;
      } else if (outside < pad.blend) {
        const k = smoothstep(0, pad.blend, outside);
        h = pad.y + (h - pad.y) * k;
      }
    }
    return h;
  }

  function applyRiver(h, x, z) {
    if (!river || riverSamples.length === 0) return h;
    const nearest = nearestSample(riverSamples, x, z);
    const d = nearest.distance;
    const halfWidth = river.halfWidth ?? 3.2;
    const bankWidth = river.bankWidth ?? 2.2;
    const blend = river.blend ?? 5;
    const bedY = river.bedY ?? -0.32;
    const bankY = river.bankY ?? 0.12;
    if (d > halfWidth + bankWidth + blend) return h;
    if (d <= halfWidth) return bedY;
    if (d <= halfWidth + bankWidth) {
      const t = smoothstep(0, 1, (d - halfWidth) / bankWidth);
      return bedY + (bankY - bedY) * t;
    }
    const t = smoothstep(0, 1, (d - halfWidth - bankWidth) / blend);
    return bankY + (h - bankY) * t;
  }

  function applyRoads(h, x, z) {
    // 道路交汇处：任何一条路的行车道/路肩 core 优先于另一条路的边坡混合区。
    // 否则碎石路起点的混合区会把主路中心线的高程改坏，形成局部陡坎。
    let coreHeight = null;
    let coreBest = Infinity;
    const blends = [];
    for (const road of roadList) {
      const nearest = projectRoad(road.samples, x, z);
      const sample = nearest.sample;
      if (!sample) continue;
      const core = sample.halfWidth + sample.shoulder + road.verge;
      if (nearest.distance <= core) {
        if (nearest.distance < coreBest) {
          coreBest = nearest.distance;
          coreHeight = sample.y;
        }
      } else if (nearest.distance < core + road.blend) {
        blends.push({ sample, core, blend: road.blend, distance: nearest.distance });
      }
    }
    if (coreHeight !== null) return coreHeight;
    for (const item of blends) {
      const k = smoothstep(item.core, item.core + item.blend, item.distance);
      h = item.sample.y + (h - item.sample.y) * k;
    }
    return h;
  }

  function heightAt(x, z) {
    let h = base(x, z);
    h = applyRiver(h, x, z);
    // 设施平台先把营地/展台/车库压平；道路最后覆盖，避免平台边缘把纵坡扭曲成陡坎。
    h = applyPads(h, x, z);
    h = applyRoads(h, x, z);
    return h;
  }

  function normalAt(x, z, eps = 0.75) {
    const hl = heightAt(x - eps, z);
    const hr = heightAt(x + eps, z);
    const hd = heightAt(x, z - eps);
    const hu = heightAt(x, z + eps);
    const nx = hl - hr;
    const nz = hd - hu;
    const ny = 2 * eps;
    const len = Math.hypot(nx, ny, nz) || 1;
    return [nx / len, ny / len, nz / len];
  }

  function roadInfoAt(x, z) {
    let best = null;
    for (const road of roadList) {
      const nearest = projectRoad(road.samples, x, z);
      if (!nearest.sample) continue;
      const core = nearest.sample.halfWidth + nearest.sample.shoulder;
      // 岔口处支路起点的圆形判定范围会伸进主路，铺装主路优先。
      if (!best || nearest.distance - core < best.edgeDistance) {
        best = {
          road: road.name,
          kind: road.kind,
          sample: nearest.sample,
          index: nearest.index,
          distance: nearest.distance,
          edgeDistance: nearest.distance - core,
          onRoad: nearest.distance <= core
        };
        if (best.onRoad && road.kind === 'main') return best;
      }
    }
    return best;
  }

  return { heightAt, normalAt, roadInfoAt, roads: roadList, pads: padList };
}

// Match the actual triangle split (a,c,b / b,c,d), including steep river banks.
// Pass a reusable Vector3 to also sample the interpolated ground normal.
export function terrainMeshSampler(geometry, size) {
  const pos = geometry.attributes.position;
  const normals = geometry.attributes.normal;
  const row = Math.sqrt(pos.count);
  const step = (row - 1) / size;
  return (x, z, normal) => {
    const u = (x + size / 2) * step, v = (z + size / 2) * step;
    const i = Math.min(row - 2, Math.floor(u)), j = Math.min(row - 2, Math.floor(v));
    const s = u - i, t = v - j, a = j * row + i;
    const lower = s + t <= 1;
    const corner = lower ? a : a + row + 1, b = a + 1, c = a + row;
    const wb = lower ? s : 1 - t, wc = lower ? t : 1 - s, wa = 1 - wb - wc;
    if (normal) {
      normal.set(
        normals.getX(corner)*wa + normals.getX(b)*wb + normals.getX(c)*wc,
        normals.getY(corner)*wa + normals.getY(b)*wb + normals.getY(c)*wc,
        normals.getZ(corner)*wa + normals.getZ(b)*wb + normals.getZ(c)*wc
      ).normalize();
    }
    return pos.getY(corner)*wa + pos.getY(b)*wb + pos.getY(c)*wc;
  };
}

// 不规则的道路和圆盘不能按地形网格寻址。预分桶后，车轮只需检查所在
// 4m 方格中的三角形；高度直接来自路拱、车辙和路肩的实际顶点。
export function drivingSurfaceSampler(ground, geometries) {
  const cell = 4;
  const stride = Math.ceil(TERRAIN_SIZE / cell) + 1;
  const bin = x => Math.floor((x + TERRAIN_HALF) / cell);
  const buckets = new Map();
  for (const geometry of geometries) {
    const p = geometry.attributes.position, indices = geometry.index.array;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const x = p.getX(a), y = p.getY(a), z = p.getZ(a);
      const bx = p.getX(b) - x, bz = p.getZ(b) - z;
      const cx = p.getX(c) - x, cz = p.getZ(c) - z;
      const det = bx * cz - bz * cx;
      if (Math.abs(det) < 1e-9) continue;
      const face = { x, y, z, bx, bz, cx, cz, by: p.getY(b) - y, cy: p.getY(c) - y, det };
      const x0 = bin(x + Math.min(0, bx, cx)), x1 = bin(x + Math.max(0, bx, cx));
      const z0 = bin(z + Math.min(0, bz, cz)), z1 = bin(z + Math.max(0, bz, cz));
      for (let row = z0; row <= z1; row++) {
        for (let col = x0; col <= x1; col++) {
          const key = row * stride + col;
          if (!buckets.has(key)) buckets.set(key, []);
          buckets.get(key).push(face);
        }
      }
    }
  }
  return (x, z) => {
    let y = ground(x, z);
    const faces = buckets.get(bin(z) * stride + bin(x));
    if (!faces) return y;
    for (const f of faces) {
      const dx = x - f.x, dz = z - f.z;
      const u = (dx * f.cz - dz * f.cx) / f.det;
      const v = (dz * f.bx - dx * f.bz) / f.det;
      if (u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001) {
        y = Math.max(y, f.y + f.by * u + f.cy * v);
      }
    }
    return y;
  };
}
