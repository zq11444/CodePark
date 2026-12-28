import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as THREE from '../vendor/three.module.js';
import { VILLAGE } from '../src/regions.js';
import { trailDistance } from '../src/forest-floor.js';
import {
  FIXED_TREES, PROP_SIZE, createVillagePlan, houseBoxes, overlapArea, propBox,
} from '../src/village-layout.js';

// Matches env.js seededRandom (LCG), which buildCountryside seeds with 3722.
function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const plan = createVillagePlan(seeded(3722));
const areaOverlap = (a, b) => overlapArea(a, b) > 1e-6;
const jointOfFences = (a, b) => a.kind === 'pickets' && b.kind === 'pickets' &&
  overlapArea(a, b) < .025; // adjoining rails share a physical corner post

function circleHitsBox(c, b) {
  const dx = Math.max(b.minX - c.x, 0, c.x - b.maxX);
  const dz = Math.max(b.minZ - c.z, 0, c.z - b.maxZ);
  return Math.hypot(dx, dz) < c.radius;
}

test('village keeps 17 original lot types, clock axis, 33 LCG draws and determinism', () => {
  assert.equal(plan.lots.length, 17);
  assert.equal(plan.cx, -60);
  assert.equal(plan.cz, 350);
  assert.equal(plan.y, 11);
  const expected = [];
  for (const side of [-1, 1]) for (let i = -4; i <= 4; i++) {
    if (!i && side < 0) continue;
    expected.push(!i ? 'Belfry' : ['Bakery', 'Lodge', 'Inn', 'Lodge', 'Bakery'][(i + 5 + side) % 5]);
  }
  assert.deepEqual(plan.lots.map(l => l.name), expected);
  const belfry = plan.lots.find(l => l.name === 'Belfry');
  assert.equal(belfry.x, VILLAGE.x);
  assert.equal(belfry.yaw, Math.PI);

  let calls = 0;
  createVillagePlan(() => { calls++; return .5; });
  assert.equal(calls, 33);
  assert.equal('randomDraws' in plan, false);
  assert.deepEqual(createVillagePlan(seeded(3722)), plan);
  const other = createVillagePlan(seeded(19));
  assert.notDeepEqual(other.lots.map(l => [l.x, l.z, l.scale]), plan.lots.map(l => [l.x, l.z, l.scale]));
  const setbacks = new Set(plan.lots.filter(l => l.i).map(l => (l.z - plan.cz) * l.side));
  assert.ok(setbacks.size >= 12, 'staggered setbacks must not read as two copied rows');
});

test('both roads (±4 m incl. shrub edges), two-way lanes and clock vista stay clear', () => {
  const cx = plan.cx, cz = plan.cz;
  const cross = { minX: cx - 120, maxX: cx + 120, minZ: cz - 4, maxZ: cz + 4 };
  const approach = { minX: cx - 4, maxX: cx + 4, minZ: cz - 45, maxZ: 358.5 };
  for (const c of plan.colliders) {
    assert.equal(overlapArea(c, cross), 0, `cross-street clearance: ${c.kind}`);
    assert.equal(overlapArea(c, approach), 0, `approach clearance: ${c.kind}`);
    assert.equal(overlapArea(c, { minX: cx - 3.6, maxX: cx + 3.6, minZ: 354, maxZ: 358.55 }), 0,
      'open belfry forecourt and clock sightline');
  }
  for (const p of plan.pedestals) {
    assert.equal(circleHitsBox(p, cross), false, 'lamp pedestal clear of cross-street verge');
    assert.equal(circleHitsBox(p, approach), false, 'lamp pedestal clear of approach verge');
  }
  for (const plant of plan.plants) {
    const outer = { x: plant.x, z: plant.z, radius: plant.r };
    assert.equal(circleHitsBox(outer, cross), false, `shrub outer edge in cross street at ${plant.x},${plant.z}`);
    assert.equal(circleHitsBox(outer, approach), false, `shrub outer edge in approach at ${plant.x},${plant.z}`);
    for (const [tx, tz, ts] of FIXED_TREES) {
      assert.ok(Math.hypot(plant.x - tx, plant.z - tz) > plant.r + .28 * ts, 'shrub clear of fixed tree trunk');
    }
  }

  // Two-way car lanes on both streets: a 1.2 m disc sweeps both directions.
  for (const lane of [-2, 2]) {
    for (let x = cx - 110; x <= cx + 110; x += .5) {
      const car = { x, z: cz + lane, radius: 1.2 };
      for (const c of plan.colliders) assert.equal(circleHitsBox(car, c), false, 'cross-street lane passable');
      for (const p of plan.pedestals) assert.equal(Math.hypot(p.x - car.x, p.z - car.z) < p.radius + car.radius, false);
    }
    for (let z = cz - 44; z <= 357.5; z += .5) {
      const car = { x: cx + lane, z, radius: 1.2 };
      for (const c of plan.colliders) assert.equal(circleHitsBox(car, c), false, 'approach lane passable');
      for (const p of plan.pedestals) assert.equal(Math.hypot(p.x - car.x, p.z - car.z) < p.radius + car.radius, false);
    }
  }
});

test('ground footprints replace eave envelopes and never overlap fences, trees or props', () => {
  const houseColliders = plan.lots.flatMap(lot => houseBoxes(lot).map(box => ({ ...box, kind: 'hamlet', owner: lot })));
  const expectedCount = houseColliders.length + plan.fences.length + plan.props.length;
  assert.equal(plan.colliders.length, expectedCount);
  for (const c of plan.colliders) {
    assert.ok(['hamlet', 'pickets'].includes(c.kind), `allowed village static box ${c.kind}`);
    assert.ok(c.maxX > c.minX && c.maxZ > c.minZ);
  }
  for (const lot of plan.lots) {
    const expected = houseBoxes(lot);
    const owned = plan.colliders.filter(c => c.owner === lot);
    assert.deepEqual(owned.map(({ minX, minZ, maxX, maxZ }) => ({ minX, minZ, maxX, maxZ })), expected);
    const envArea = (lot.box.maxX - lot.box.minX) * (lot.box.maxZ - lot.box.minZ);
    const solidArea = expected.reduce((s, b) => s + (b.maxX - b.minX) * (b.maxZ - b.minZ), 0);
    assert.ok(solidArea < envArea * .86, `${lot.name} colliders must not turn the eave envelope into air walls`);
    for (const b of expected) {
      assert.ok(b.minX >= lot.box.minX - 1e-6 && b.maxX <= lot.box.maxX + 1e-6 &&
        b.minZ >= lot.box.minZ - 1e-6 && b.maxZ <= lot.box.maxZ + 1e-6, 'ground footprint inside placement envelope');
    }
    // Main body is exactly 3.54 x 3.1 half-extents (2.24 square for the belfry).
    const body = expected[0];
    const w = body.maxX - body.minX, d = body.maxZ - body.minZ;
    const s = lot.scale, tol = 1e-6;
    if (lot.name === 'Belfry') assert.ok(Math.abs(w - 4.48 * s) < tol && Math.abs(d - 4.48 * s) < tol);
    else assert.ok(Math.abs(w - 7.08 * s) < tol && Math.abs(d - 6.2 * s) < tol);
    if (lot.name !== 'Belfry') assert.ok(expected.length > 1, `${lot.name} has its local ground extensions`);
  }
  for (const prop of plan.props) {
    const b = propBox(prop), c = plan.colliders.find(x => x.owner === prop);
    assert.deepEqual({ minX: c.minX, maxX: c.maxX, minZ: c.minZ, maxZ: c.maxZ }, b);
  }
  for (let i = 0; i < plan.colliders.length; i++) for (let j = i + 1; j < plan.colliders.length; j++) {
    const a = plan.colliders[i], b = plan.colliders[j];
    assert.ok(!areaOverlap(a, b) || jointOfFences(a, b), `overlap ${a.kind} at ${a.minX},${a.minZ}`);
    if (areaOverlap(a, b) && a.kind === 'pickets') assert.notEqual(a.owner.axis, b.owner.axis,
      'only perpendicular rails meet; no coplanar collinear fence overlap');
  }
  for (const [lamp, pedestal] of plan.lamps.map((l, i) => [l, plan.pedestals[i]])) {
    assert.ok(Math.abs(pedestal.radius - .22 * lamp.scale) < 1e-9, 'pedestal matches 0.22 lamp base radius');
    for (const c of plan.colliders) assert.equal(circleHitsBox(pedestal, c), false, 'lamp post clear of fences/walls/props');
  }
  for (const [x, z, scale] of FIXED_TREES) {
    const r = .28 * scale + .1;
    for (const c of plan.colliders) assert.equal(circleHitsBox({ x, z, radius: r }, c), false,
      `fixed tree at ${x},${z} clear of ${c.kind}`);
  }
});

test('well, stalls and cart keep exact centres with clear surroundings; yards stay lived-in', () => {
  const near = (p, x, z) => Math.abs(p.x - x) < 1e-9 && Math.abs(p.z - z) < 1e-9;
  const well = plan.props.find(p => p.kind === 'well');
  const market = plan.props.find(p => p.kind === 'market' && Math.abs(p.x - plan.cx) < 10);
  const cart = plan.props.find(p => p.kind === 'cart' && Math.abs(p.x - (plan.cx + 9.65)) < .01);
  assert.ok(near(well, plan.cx - 6.5, plan.cz + 6.3), 'well centre unchanged');
  assert.ok(near(market, plan.cx + 6.55, plan.cz - 5.15), 'entrance market centre unchanged');
  assert.ok(near(cart, plan.cx + 9.65, plan.cz - 5.25), 'entrance cart centre unchanged');
  for (const anchor of [well, market, cart]) {
    const pad = .9, b = anchor.box;
    const zone = { minX: b.minX - pad, maxX: b.maxX + pad, minZ: b.minZ - pad, maxZ: b.maxZ + pad };
    for (const pl of plan.plants) assert.equal(circleHitsBox({ x: pl.x, z: pl.z, radius: pl.r }, zone), false,
      `plants keep clear of ${anchor.kind} surroundings`);
  }

  const counts = {};
  for (const p of plan.props) {
    assert.deepEqual(Object.keys(p).sort(), ['box', 'kind', 'seed', 'x', 'y', 'yaw', 'z']);
    assert.equal(p.y, 11);
    assert.ok(Math.abs(Math.sin(2 * p.yaw)) < 1e-9, `cardinal yaw ${p.yaw}`);
    assert.ok(Number.isInteger(p.seed) && p.seed > 0);
    const [w, d] = PROP_SIZE[p.kind];
    const b = propBox(p);
    assert.ok(Math.abs((b.maxX - b.minX) - (Math.abs(Math.sin(p.yaw)) > .5 ? d : w)) < 1e-9);
    assert.ok(Math.abs((b.maxZ - b.minZ) - (Math.abs(Math.sin(p.yaw)) > .5 ? w : d)) < 1e-9);
    counts[p.kind] = (counts[p.kind] || 0) + 1;
  }
  assert.deepEqual(Object.keys(counts).sort(), Object.keys(PROP_SIZE).sort());
  assert.ok(counts.market === 2 && counts.well === 1 && counts.cart >= 2 && counts.laundry >= 3);
  const belfry = plan.lots.find(l => l.name === 'Belfry');
  assert.ok(Math.abs(well.x - belfry.x) > 5 && well.z > 354, 'well on the side of the belfry square');

  for (const line of plan.props.filter(p => p.kind === 'laundry')) {
    const nearFence = plan.fences.some(f => {
      const dx = Math.max(f.box.minX - line.x, 0, line.x - f.box.maxX);
      const dz = Math.max(f.box.minZ - line.z, 0, line.z - f.box.maxZ);
      return Math.hypot(dx, dz) < 1.6;
    });
    assert.ok(nearFence, 'laundry is attached to a garden fence line');
  }
  assert.ok(plan.props.some(p => p.kind === 'laundry' && p.z < plan.cz - 14 && Math.abs(p.x - plan.cx) < 20),
    'a laundry line moved into a near-entrance rear yard');
  assert.ok(plan.vines.length >= 80 && plan.vines.some(v => v.bloom), 'wall-corner climbing roses restored');
  const heights = plan.plants.map(p => p.h || 1);
  assert.ok(Math.max(...heights) - Math.min(...heights) >= .5, 'front/back planting has layered heights');
});

test('yard gates stay open and flagstones turn from each gate to its real door without overlap', () => {
  for (const lot of plan.lots) {
    if (!lot.i) continue;
    const frontCandidates = plan.fences.filter(f => f.axis === 'x' && Math.sign(f.z - plan.cz) === lot.side &&
      Math.abs(f.z - plan.cz) > 4 && Math.abs(f.z - plan.cz) < 8 &&
      f.x + f.length / 2 > lot.slotX - 7 && f.x - f.length / 2 < lot.slotX + 7);
    for (const f of frontCandidates) {
      const runs = [lot.slotX - 1, lot.slotX + 1];
      assert.ok(runs[1] <= f.box.minX || runs[0] >= f.box.maxX, `footpath gate blocked near slot ${lot.slotX}`);
    }
    const localX = lot.name === 'Bakery' ? -2 : lot.name === 'Lodge' ? 1.18 : 0;
    const localZ = lot.name === 'Lodge' ? 4.3 : 3.1;
    const c = Math.cos(lot.yaw), s = Math.sin(lot.yaw);
    const dx = (localX * c + localZ * s) * lot.scale, dz = (-localX * s + localZ * c) * lot.scale;
    assert.ok(plan.stones.some(([x, z]) => Math.hypot(x - lot.x - dx, z - lot.z - dz) < 1.1),
      `stones reach ${lot.name} doorway`);
  }
  // Oriented rectangles never overlap, including neighbouring flagstones.
  const frame = ([, , , , yaw]) => [[Math.cos(yaw), -Math.sin(yaw)], [Math.sin(yaw), Math.cos(yaw)]];
  const radius = ([, , w, d], u, f) => (w / 2) * Math.abs(u[0] * f[0][0] + u[1] * f[0][1]) +
    (d / 2) * Math.abs(u[0] * f[1][0] + u[1] * f[1][1]);
  for (let i = 0; i < plan.stones.length; i++) for (let j = i + 1; j < plan.stones.length; j++) {
    const a = plan.stones[i], b = plan.stones[j];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 2) continue;
    const fa = frame(a), fb = frame(b);
    const separated = [...fa, ...fb].some(u =>
      Math.abs((b[0] - a[0]) * u[0] + (b[1] - a[1]) * u[1]) >= radius(a, u, fa) + radius(b, u, fb) - 1e-6);
    assert.ok(separated, 'flagstones do not overlap or z-fight');
  }
  for (const lamp of plan.lamps) {
    assert.ok(Math.abs(lamp.x - plan.cx) > 4.5 && Math.abs(lamp.z - plan.cz) > 4.5);
    for (const lot of plan.lots) {
      if (lot.i && lot.side === Math.sign(lamp.z - plan.cz)) assert.ok(Math.abs(lamp.x - lot.slotX) > 3.4);
    }
  }
});

test('courtyard earth clears grass at well, bench, stalls and carts while all seven fixed trees remain', () => {
  for (const p of plan.props.filter(p => ['well', 'market'].includes(p.kind) ||
    (p.kind === 'cart' && p.x > plan.cx) || (p.kind === 'bench' && p.x < plan.cx - 6))) {
    assert.ok(trailDistance(p.x, p.z) < 1.75, `earth under ${p.kind} at ${p.x},${p.z}`);
  }
  assert.ok(trailDistance(plan.cx, plan.cz + 6) < 1.75, 'belfry forecourt earth connects well and lane');
  for (const [x, z] of [[-66, 363], [-54, 365], [-57, 372], [-80, 339], [-40, 340], [-91, 360], [-28, 362]]) {
    assert.ok(trailDistance(x, z) >= 4, `fixed tree at ${x},${z} survives env trailDistance >= 4 gate`);
  }
});

test('production village registers ground colliders and links all village batches to camera fade', async t => {
  const hook = registerHooks({
    resolve(id, context, next) {
      return id === 'three'
        ? { url: new URL('../vendor/three.module.js', import.meta.url).href, shortCircuit: true }
        : next(id, context);
    },
  });
  t.after(() => hook.deregister());
  const oldDocument = globalThis.document;
  globalThis.document = {
    createElement: () => ({ width: 0, height: 0, getContext: () => new Proxy({}, {
      get: (target, key) => target[key] ?? (() => ({ addColorStop() {} })),
      set: (target, key, value) => { target[key] = value; return true; },
    }) }),
  };
  t.after(() => { globalThis.document = oldDocument; });
  const { village } = await import('../src/countryside.js');
  const { skyWeights } = await import('../src/stylize.js');
  const boxes = [], pedestals = [], villageLights = [];
  const hamlet = {};
  for (const name of ['Bakery', 'BakeryLight', 'BakeryFar', 'Inn', 'InnLight', 'InnFar',
    'Lodge', 'LodgeLight', 'LodgeFar', 'Belfry', 'BelfryLight']) hamlet[name] = new THREE.BoxGeometry(1, 1, 1);
  const ctx = {
    scene: new THREE.Scene(), hamlet, villageLights,
    registerStaticBox: (...args) => boxes.push(args),
    registerStaticPedestal: (...args) => pedestals.push(args),
  };
  const update = village(ctx, seeded(3722), false);
  update({ x: -57, y: 11, z: 302 });
  assert.equal(boxes.length, plan.colliders.length);
  assert.deepEqual(boxes.map(([x0, z0, x1, z1, kind]) => ({ minX: x0, minZ: z0, maxX: x1, maxZ: z1, kind })),
    plan.colliders.map(({ minX, minZ, maxX, maxZ, kind }) => ({ minX, minZ, maxX, maxZ, kind })));
  assert.equal(pedestals.length, plan.lamps.length);
  for (const [args, p] of pedestals.map((a, i) => [a, plan.pedestals[i]])) assert.equal(args[2], p.radius);

  const town = ctx.scene.getObjectByName('Sundial_Village');
  const frames = town.getObjectByName('VillageLampFrames');
  const lens = town.getObjectByName('VillageLanterns');
  const hedges = town.getObjectByName('Hedges');
  const sightMaterials = new Set();
  town.traverse(object => {
    if (!object.material) return;
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      assert.equal(material.isMeshStandardMaterial, true, 'village keeps lit MeshStandardMaterial');
      assert.equal(material.defines.GARAGE_SIGHTLINE, 1);
      assert.equal(material.defines.VILLAGE_SIGHTLINE, 1);
      sightMaterials.add(material);
    }
  });
  for (const material of sightMaterials) assert.equal(material.userData.driverFocus, lens.material.userData.driverFocus);
  assert.equal(frames.count, plan.lamps.length);
  assert.equal(lens.count, plan.lamps.length);
  // Every shrub comes from plan.plants + plan.vines (no extra road-side loop).
  assert.equal(hedges.count, plan.plants.length + plan.vines.length);
  assert.equal(frames.material.userData.driverFocus, lens.material.userData.driverFocus);
  assert.equal(hedges.material.userData.driverFocus, lens.material.userData.driverFocus);
  assert.equal(town.getObjectByName('Garden_blossom').material.userData.driverFocus, lens.material.userData.driverFocus);
  assert.equal(hedges.material.defines.GARAGE_SIGHTLINE, 1);
  assert.equal(frames.material.userData.driverFocus.x, -57);
  assert.equal(frames.material.userData.driverFocus.z, 302);
  assert.ok(Math.abs(lens.material.emissiveIntensity - (.017 + .39 * skyWeights.y + 1.16 * skyWeights.z) * 1.6) < 1e-9,
    'lantern keeps its own original glow curve');
  assert.ok(Math.abs(town.getObjectByName('LodgeLight').material.emissiveIntensity -
    (.012 + .55 * skyWeights.y + 1.82 * skyWeights.z)) < 1e-9, 'window panes keep their original glow curve');
});
