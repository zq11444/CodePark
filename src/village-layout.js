import { VILLAGE } from './regions.js';

export const PROP_SIZE = {
  well: [2.5, 2.15], market: [3.25, 1.65], bench: [2.25, .85],
  cart: [2.25, 1.45], laundry: [3.4, .7], pots: [1.35, .9], mailbox: [.58, .5],
};
// Eave/sign envelopes: placement bounds only, never car collision walls.
const HOUSE_BOUNDS = {
  Bakery: [-4.1912, -3.74, 4.1953, 4.374],
  Inn: [-4.24, -3.7031, 4.24, 4.533],
  Lodge: [-4.1879, -3.74, 4.192, 4.46],
  Belfry: [-2.8671, -2.8564, 2.8671, 2.8564],
};
// Ground-level local footprints from tools/build_hamlet.py: masonry body
// (±3.54 x ±3.1), belfry masonry (±2.24) and low protrusions a car can hit.
const BODY_BOX = [-3.54, -3.1, 3.54, 3.1];
const GROUND_PARTS = {
  Bakery: [BODY_BOX, [-4.06, -1.32, -3.54, 1.32], [3.54, -1.32, 4.06, 1.32]],
  Lodge: [BODY_BOX, [-.1, 3.1, 2.48, 4.3]],
  Inn: [BODY_BOX, ...[-3.21, -1.02, 1.02, 3.21].map(x => [x - .12, 3.1, x + .12, 3.44])],
  Belfry: [[-2.24, -2.24, 2.24, 2.24]],
};
// env.js frames the clock court with these seven fixed trees.
export const FIXED_TREES = [
  [-66, 363, 1.67], [-54, 365, 1.93], [-57, 372, 2.35], [-80, 339, 1.32],
  [-40, 340, 1.58], [-91, 360, 1.37], [-28, 362, 1.46],
];

// Hand-set addresses on the 13 m footpath grid. Setback is the centre's
// distance from the cross street; dx gives each roofline its own rhythm.
const LOT_STYLE = {
  '-1:-4': { setback: 11.6, dx: -.7, front: 5.5, gap: 1.65 },
  '-1:-3': { setback: 13.9, dx: .55, front: 6.7, gap: 1.9 },
  '-1:-2': { setback: 11.2, dx: -1.05, front: 5.35, gap: 1.55 },
  '-1:-1': { setback: 13.5, dx: .8, front: 6.3, gap: 1.85 },
  '-1:1': { setback: 12.3, dx: -1.1, front: 5.7, gap: 1.7, openCorner: true },
  '-1:2': { setback: 10.9, dx: .65, front: 5.4, gap: 1.6 },
  '-1:3': { setback: 13.2, dx: -.35, front: 6.5, gap: 1.85 },
  '-1:4': { setback: 11.7, dx: .9, front: 5.6, gap: 1.65 },
  '1:-4': { setback: 12.2, dx: .75, front: 5.6, gap: 1.7 },
  '1:-3': { setback: 10.8, dx: -.6, front: 5.35, gap: 1.6 },
  '1:-2': { setback: 13.8, dx: .9, front: 6.8, gap: 1.95 },
  '1:-1': { setback: 14.4, dx: -1.2, front: 7.1, gap: 1.9 },
  '1:0': { setback: 11.45, dx: 0, front: 0, gap: 0 },
  '1:1': { setback: 14.3, dx: 1.25, front: 7.2, gap: 2.05 },
  '1:2': { setback: 11.3, dx: -.85, front: 5.45, gap: 1.6 },
  '1:3': { setback: 13.4, dx: .45, front: 6.4, gap: 1.8 },
  '1:4': { setback: 11.5, dx: -.75, front: 5.5, gap: 1.65 },
};

function boxOf(cx, cz, w, d) {
  return { minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 };
}
export function overlapArea(a, b, pad = 0) {
  return Math.max(0, Math.min(a.maxX + pad, b.maxX + pad) - Math.max(a.minX - pad, b.minX - pad)) *
    Math.max(0, Math.min(a.maxZ + pad, b.maxZ + pad) - Math.max(a.minZ - pad, b.minZ - pad));
}

function circleHitsBox(c, b) {
  const dx = Math.max(b.minX - c.x, 0, c.x - b.maxX);
  const dz = Math.max(b.minZ - c.z, 0, c.z - b.maxZ);
  return Math.hypot(dx, dz) < c.radius;
}

function localToWorldBox(lot, [x0, z0, x1, z1]) {
  const c = Math.cos(lot.yaw), s = Math.sin(lot.yaw), k = lot.scale;
  const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) =>
    [lot.x + (x * c + z * s) * k, lot.z + (-x * s + z * c) * k]);
  return {
    minX: Math.min(...pts.map(p => p[0])), maxX: Math.max(...pts.map(p => p[0])),
    minZ: Math.min(...pts.map(p => p[1])), maxZ: Math.max(...pts.map(p => p[1])),
  };
}

function houseBox(lot) {
  return localToWorldBox(lot, HOUSE_BOUNDS[lot.name]);
}

export function houseBoxes(lot) {
  return GROUND_PARTS[lot.name].map(b => localToWorldBox(lot, b));
}

export function propBox(p) {
  const [w, d] = PROP_SIZE[p.kind];
  const swap = Math.abs(Math.sin(p.yaw)) > .5;
  return boxOf(p.x, p.z, swap ? d : w, swap ? w : d);
}

function fenceBox(f) {
  const t = .18;
  return f.axis === 'x'
    ? { minX: f.x - f.length / 2, maxX: f.x + f.length / 2, minZ: f.z - t / 2, maxZ: f.z + t / 2 }
    : { minX: f.x - t / 2, maxX: f.x + t / 2, minZ: f.z - f.length / 2, maxZ: f.z + f.length / 2 };
}

function yardDims(lot) {
  const st = LOT_STYLE[`${lot.side}:${lot.i}`], side = lot.side;
  const frontZ = VILLAGE.z + side * st.front;
  const backZ = lot.z + side * ((lot.box.maxZ - lot.box.minZ) * .5 + 1.25);
  const leftEnd = lot.x - 4.85, rightEnd = lot.x + 4.85;
  const turnLeft = !st.openCorner && Math.abs(lot.i + side) % 3 !== 0;
  const turnRight = Math.abs(lot.i - side) % 2 === 0;
  return {
    st, frontZ, backZ, leftEnd, rightEnd, turnLeft, turnRight,
    rearA: turnLeft ? leftEnd : leftEnd + 2.4,
    rearB: turnRight ? rightEnd - 2.1 : rightEnd,
    doorEdge: side > 0 ? lot.box.minZ : lot.box.maxZ,
  };
}

export function createVillagePlan(random) {
  const cx = VILLAGE.x, cz = VILLAGE.z, y = VILLAGE.level;
  const lots = [], fences = [], lamps = [], props = [], stones = [], plants = [], vines = [];
  // Preserve the original 33 seeded draws (16 north/south pairs + belfry z).
  for (const side of [-1, 1]) for (let i = -4; i <= 4; i++) {
    if (!i && side < 0) continue;
    const rz = random(), rs = i ? random() : 1;
    const st = LOT_STYLE[`${side}:${i}`];
    const name = !i ? 'Belfry' : ['Bakery', 'Lodge', 'Inn', 'Lodge', 'Bakery'][(i + 5 + side) % 5];
    const scale = !i ? 1 : .88 + rs * .19;
    const x = cx + 13 * i + st.dx + (i ? (rz - .5) * .12 : 0);
    const z = cz + side * st.setback + (i ? (rs - .5) * .12 : 0);
    lots.push({ name, x, y, z, yaw: side > 0 ? Math.PI : 0, scale, side, i, slotX: cx + 13 * i });
  }

  const lotAt = (side, i) => lots.find(l => l.side === side && l.i === i);
  const addFence = (x1, z1, x2, z2) => {
    const axis = Math.abs(x2 - x1) >= Math.abs(z2 - z1) ? 'x' : 'z';
    const length = axis === 'x' ? Math.abs(x2 - x1) : Math.abs(z2 - z1);
    if (length < .45) return;
    const f = { axis, length, x: (x1 + x2) / 2, z: (z1 + z2) / 2 };
    f.box = fenceBox(f);
    fences.push(f);
  };
  const addProp = (kind, x, z, yaw, seed) => {
    const p = { kind, x, y, z, yaw, seed };
    p.box = propBox(p);
    props.push(p);
    return p;
  };

  for (const lot of lots) {
    lot.box = houseBox(lot);
    if (lot.i === 0) {
      // Open belfry court: low flanking planting clear of both road verges.
      plants.push(
        { x: lot.x - 6.35, z: lot.z - 1.6, r: 1.25, h: 1.05, seed: 39, bloom: false },
        { x: lot.x + 6.35, z: lot.z - 1.6, r: 1.25, h: 1.1, seed: 41, bloom: false },
        { x: lot.x - 7.3, z: lot.z + 5.4, r: 1.05, h: .95, seed: 45, bloom: true },
        { x: lot.x + 7.3, z: lot.z + 5.4, r: 1.05, h: .95, seed: 47, bloom: true },
      );
      continue;
    }
    const { st, frontZ, backZ, leftEnd, rightEnd, turnLeft, turnRight, rearA, rearB, doorEdge } = yardDims(lot);
    const side = lot.side;
    const gateCenter = Math.max(lot.box.minX + 1.7, Math.min(lot.box.maxX - 1.7, lot.slotX + (lot.x - lot.slotX) * .45));
    if (!st.openCorner) addFence(leftEnd, frontZ, gateCenter - st.gap, frontZ);
    addFence(gateCenter + st.gap, frontZ, rightEnd, frontZ);
    if (turnLeft) addFence(leftEnd, frontZ, leftEnd, backZ);
    if (turnRight) addFence(rightEnd, frontZ, rightEnd, backZ);
    addFence(rearA, backZ, rearB, backZ);

    // Turn from the gate opening to the model's actual front door (local +Z).
    const doorLocalX = lot.name === 'Bakery' ? -2 : lot.name === 'Lodge' ? 1.18 : 0;
    const doorLocalZ = lot.name === 'Lodge' ? 4.3 : 3.1;
    const dc = Math.cos(lot.yaw), ds = Math.sin(lot.yaw);
    const doorX = lot.x + (doorLocalX * dc + doorLocalZ * ds) * lot.scale;
    const doorZ = lot.z + (-doorLocalX * ds + doorLocalZ * dc) * lot.scale;
    const endZ = doorZ - side * .35;
    const dx = doorX - gateCenter, dz = endZ - frontZ;
    const length = Math.hypot(dx, dz), usable = Math.max(0, length - .76);
    const count = Math.max(1, Math.floor(usable / .86) + 1);
    const yaw = Math.atan2(dx, dz);
    for (let k = 0; k < count; k++) {
      const along = count === 1 ? length * .5 : .38 + usable * k / (count - 1);
      const t = along / length;
      stones.push([gateCenter + dx * t, frontZ + dz * t, .8 + (k % 2) * .08, .6, yaw]);
    }

    // Rambling roses up the street-facing corners (baseline motif, wall-local
    // so side=1's PI yaw lands on the facade facing the lane) plus bed clusters.
    const edge = lot.i % 2 ? 1 : -1;
    const seed = 70 + (lot.i + 5) * 7 + (side + 1) * 31;
    const c = Math.cos(lot.yaw), s = Math.sin(lot.yaw);
    const wallPoint = (lx, lz) => [lot.x + (lx * c + lz * s) * lot.scale, lot.z + (-lx * s + lz * c) * lot.scale];
    const steps = lot.name === 'Lodge' ? 5 : 8;
    for (let j = 0; j < steps; j++) {
      const lx = edge * (3.39 - .19 * Math.sin(j * 1.4) - Math.max(0, j - 4) * .24);
      const [vx, vz] = wallPoint(lx, 3.09);
      vines.push({ x: vx, y: y + j * .51 * lot.scale, z: vz, r: (.8 + .16 * Math.sin(seed + j)) * lot.scale, seed: seed + j, bloom: j % 3 === 1 });
    }
    // Clustered flowers at the rose foot and staggered front beds: low blooms
    // toward the path, taller leafy mounds set deeper in the yard.
    for (const dir of [-1, 1]) {
      const [fx, fz] = wallPoint(dir * 3.45, 3.58);
      plants.push({ x: fx, z: fz, r: .82, h: .8, seed: seed + dir + 20, bloom: true });
      const px = dir < 0 ? Math.min(leftEnd + .65, lot.box.minX - .7) : Math.max(rightEnd - .65, lot.box.maxX + .7);
      const pz = cz + side * (st.front + 1.05 + (dir > 0 ? .35 : 0));
      plants.push({ x: px, z: pz, r: 1.02, h: .85 + (dir > 0 ? .15 : 0), seed: seed + dir + 30, bloom: true });
      plants.push({ x: px + dir * .5, z: pz + side * 1.25, r: 1.28, h: 1.32, seed: seed + dir + 40, bloom: false });
    }
    const flankX = lot.x + (lot.i % 2 ? -1 : 1) * 3.55;
    plants.push({ x: flankX, z: doorEdge + side * .55, r: .76, h: .9, seed: seed + 9, bloom: true });

    // Undulating rear-court beds behind the back pickets (especially the
    // entrance-side Bakery and Lodge backs): tall back rank, low flower front.
    const bedSeed = seed + 60;
    const rearOffsets = [[-2.85, 1.3, .95, .78], [-.2, 1.55, 1.32, 1.38], [2.55, 1.25, .88, .82],
      [-1.95, 2.85, 1.38, 1.52], [1.45, 2.75, 1.2, 1.28]];
    rearOffsets.forEach(([ox, dz, r, h], n) => {
      plants.push({ x: lot.x + ox + Math.sin(bedSeed + n) * .25, z: backZ + side * dz, r, h, seed: bedSeed + n * 5, bloom: h < 1 });
    });
    // Rear wall foot blooms tucked between back door and back fence.
    plants.push({ x: lot.x - 2.2, z: lot.z + side * (3.1 * lot.scale - .5), r: .7, h: .75, seed: bedSeed + 31, bloom: true });
  }

  const lampSpots = [
    [-1, -4, 1], [-1, -2, -1], [-1, 2, 1], [-1, 4, -1],
    [1, -4, -1], [1, -2, 1], [1, 2, -1], [1, 4, 1],
  ];
  lampSpots.forEach(([side, i, dir], n) => {
    const lot = lotAt(side, i);
    const st = LOT_STYLE[`${side}:${i}`];
    lamps.push({ x: lot.x + dir * 5.42, z: cz + side * (st.front + .38), scale: .97 + (n % 3) * .04, yaw: side > 0 ? Math.PI : 0 });
  });

  // Story anchors: well and entrance market/cart keep their exact centres.
  addProp('well', cx - 6.5, cz + 6.3, 0, 101);
  addProp('bench', cx - 8.6, cz + 6.2, Math.PI / 2, 102);
  addProp('market', cx + 6.55, cz - 5.15, 0, 103);
  addProp('cart', cx + 9.65, cz - 5.25, 0, 104);
  addProp('market', cx - 32.35, cz + 5.65, Math.PI, 105);
  const benchLot = lotAt(-1, 3);
  addProp('bench', benchLot.x - 2.7, benchLot.box.maxZ + 1.13, 0, 106);
  addProp('cart', cx - 32.35, cz + 9.1, Math.PI / 2, 107);

  // Washing lines dry inside rear gardens beside the back fence; one moves to
  // the near-entrance Bakery rear yard so it reads from the approach.
  for (const [lot, seed] of [[lotAt(1, -4), 108], [lotAt(-1, -3), 109], [lotAt(1, 3), 110], [lotAt(-1, 1), 111]]) {
    const { backZ, rearA, rearB } = yardDims(lot);
    addProp('laundry', (rearA + rearB) / 2, backZ - lot.side * .72, 0, seed);
  }

  for (const [side, i, seed] of [[-1, -1, 120], [-1, 2, 121], [1, -3, 122], [1, 1, 123], [1, 3, 124], [-1, 4, 125]]) {
    const lot = lotAt(side, i);
    const st = LOT_STYLE[`${side}:${i}`];
    const pz = cz + side * (st.front - .62);
    addProp('pots', lot.slotX - 2.55, pz, side > 0 ? Math.PI : 0, seed);
    addProp('mailbox', lot.slotX + 2.38, cz + side * (st.front - .48), side > 0 ? Math.PI : 0, seed + 10);
  }
  // Fresh work-yard traces by the rear doors of the entrance Bakery and Lodge.
  for (const [lot, seed] of [[lotAt(-1, 1), 126], [lotAt(-1, -1), 127]]) {
    const { backZ } = yardDims(lot);
    addProp('pots', lot.x + 2.55, backZ - lot.side * 1.05, 0, seed);
  }

  // Keep foliage out of stalls/carts/wells and off lamp bases and tree trunks.
  const clearPlants = plants.filter(pl => {
    const circle = { x: pl.x, z: pl.z, radius: pl.r };
    if (props.some(p => {
      const pad = ['well', 'market', 'cart'].includes(p.kind) ? 1 : p.kind === 'laundry' ? .6 : .3;
      return circleHitsBox(circle, { minX: p.box.minX - pad, maxX: p.box.maxX + pad, minZ: p.box.minZ - pad, maxZ: p.box.maxZ + pad });
    })) return false;
    if (lamps.some(l => Math.hypot(l.x - pl.x, l.z - pl.z) < pl.r + .45 * l.scale)) return false;
    return !FIXED_TREES.some(([tx, tz, ts]) => Math.hypot(tx - pl.x, tz - pl.z) < pl.r + .3 * ts);
  });

  const colliders = [
    ...lots.flatMap(lot => houseBoxes(lot).map(box => ({ ...box, kind: 'hamlet', owner: lot }))),
    ...fences.map(f => ({ ...f.box, kind: 'pickets', owner: f })),
    ...props.map(p => ({ ...p.box, kind: 'hamlet', owner: p })),
  ];
  const pedestals = lamps.map(l => ({ x: l.x, z: l.z, radius: .22 * l.scale, kind: 'villageLamp' }));
  return { cx, cz, y, lots, fences, lamps, props, stones, plants: clearPlants, vines, colliders, pedestals };
}
