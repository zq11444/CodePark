import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as THREE from '../vendor/three.module.js';
import { smoothstep } from '../src/terrain.js';
import { pavedDistance } from '../src/pass.js';

// Match the browser import map. Terrain, river and driving samplers run on the
// real production environment built by env.buildEnvironment.
const hook = registerHooks({
  resolve(id, context, next) {
    return id === 'three'
      ? { url: new URL('../vendor/three.module.js', import.meta.url).href, shortCircuit: true }
      : next(id, context);
  }
});
const env = await import('../src/env.js');
const { INNER_BRIDGES, INNER_DECK_HALF_WIDTH, INNER_BRIDGE_HALF_LENGTH, INNER_RAIL_OFFSET, bridgeX, deckY, innerLegX, innerBridgeDeckAt } =
  await import('../src/inner-bridges.js');
const { forestFloor, trailDistance, TILE } = await import('../src/forest-floor.js');
const { driveHeight } = await import('../src/pass.js');
const { tileGeometry } = await import('../src/world.js');
const { createRiverDrive, surfaceSampler } = await import('../src/river-drive.js');
const { VEHICLES, collisionFromSpec } = await import('../src/vehicles.js');
const { districtRoad } = await import('../src/regions.js');
const { createTrackPool } = await import('../src/tracks.js');
const { GARAGE_X, GARAGE_Z, GARAGE_PAD_HALF_W, GARAGE_PAD_HALF_D } = await import('../src/showcase.js');
hook.deregister();

const paint = new Proxy({
  getImageData: () => ({ data: [] }),
  createLinearGradient: () => ({ addColorStop() {} }),
  createRadialGradient: () => ({ addColorStop() {} })
}, { get: (target, key) => target[key] ?? (() => {}) });
const scene = new THREE.Scene();
const pedestals = [];
globalThis.document = { createElement: () => ({ getContext: () => paint }) };
globalThis.matchMedia = () => ({ matches: false });
try {
  env.buildEnvironment({ scene, roadModel: null, registerStaticBox() {}, trees: [], obstacles: [],
    lantern: null, lampPosts: [],
    registerStaticPedestal(x, z, radius, kind = 'pedestal') { pedestals.push({ x, z, radius, kind }); },
    syncObstacleBox() {} });
} finally {
  delete globalThis.document;
  delete globalThis.matchMedia;
}

const terrainMesh = scene.getObjectByName('Terrain_Heightfield');
const riverMesh = scene.getObjectByName('River_LowPoly');
const riverSamples = env.atlasPlan().river;
const floor = forestFloor(terrainMesh.geometry, env.GROUND_SIZE, riverSamples);
const waterAt = surfaceSampler(riverMesh.geometry);

// Peak water-wave envelope from env.js: 0.04 + 0.160 + 0.055 + 0.025 = 0.28 m.
const WAVE_PEAK = 0.28;
const WATER_Y = 0.04;

// Original trailDistance expression before extracting trailLegOffset, to prove
// the loop, village, spur and district roads are bit-for-bit unchanged.
function referenceTrail(x, z) {
  const warp = smoothstep(0, 60, Math.abs(z + 78));
  const dx = Math.abs(x + warp * (9 * Math.sin(z * .038) + 5 * Math.cos(z * .061))) - 115;
  const dz = Math.abs(z + 9 * Math.sin(x * .036)) - 127;
  const loop = Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(0, Math.max(dx, dz)) - 45;
  const spur = Math.hypot(x + 74 - 8 * (1 - Math.cos(Math.max(0, z - 93) * .058)), Math.max(0, 86 - z, z - 178));
  const inner = Math.min(Math.abs(loop), spur, pavedDistance(x, z));
  return Math.max(Math.abs(x), Math.abs(z)) > 130 ? Math.min(inner, districtRoad(x, z)) : inner;
}

test('INNER_BRIDGES interface and integer-metre linear arch profile', () => {
  assert.equal(INNER_BRIDGES.length, 2);
  assert.deepEqual(INNER_BRIDGES.map(b => b.side ?? Math.sign(b.x)), [-1, 1]);
  const approx = [[-158.83, -65.92], [160.24, -71.15]];
  INNER_BRIDGES.forEach((b, i) => {
    assert.ok(Math.abs(b.x - approx[i][0]) < 0.6, `b.x ${b.x}`);
    assert.ok(Math.abs(b.z - approx[i][1]) < 0.1, `b.z ${b.z}`);
    assert.ok(Math.abs(b.x - innerLegX(b.side, b.z)) < 1e-9);
    assert.ok(Math.abs(bridgeX(b, 0) - b.x) < 1e-9);
    assert.ok(floor.bankDistance(b.x, b.z) < 0.05, 'b.z sits on river centreline');
  });
  assert.ok(Math.abs(deckY(-10) - 1.2) < 1e-12);
  assert.ok(Math.abs(deckY(10) - 1.2) < 1e-12);
  assert.ok(Math.abs(deckY(0) - 1.84) < 1e-12);
  // Piecewise linear between integer metres: half-integer samples are exact
  // midpoints, so a 0.5 m-sampled mesh reproduces deckY everywhere.
  for (let k = -10; k < 10; k++) {
    const y0 = deckY(k), y1 = deckY(k + 1);
    for (const q of [0.25, 0.5, 0.75]) {
      assert.ok(Math.abs(deckY(k + q) - (y0 + (y1 - y0) * q)) < 1e-12);
    }
  }
  const samples = [];
  for (let t = -10; t <= 10; t += 0.5) samples.push(deckY(t));
  for (let i = 0; i < samples.length - 1; i++) {
    const t0 = -10 + i * 0.5, mid = t0 + 0.25;
    assert.ok(Math.abs((samples[i] + samples[i + 1]) / 2 - deckY(mid)) < 1e-12);
    // Half-metre interpolation agrees with driveHeight at the bridge centre.
    const tq = t0 + 0.375, lerp = samples[i] + (samples[i + 1] - samples[i]) * 0.75;
    for (const b of INNER_BRIDGES) {
      assert.ok(Math.abs(driveHeight(bridgeX(b, tq), b.z + tq, floor.heightAt) - lerp) < 1e-12);
    }
  }
});

test('trailDistance and shared centre keep original loop, roads and bends (<0.15 m)', () => {
  for (let x = -420; x <= 420; x += 7.3) {
    for (let z = -360; z <= 380; z += 6.7) {
      assert.equal(trailDistance(x, z), referenceTrail(x, z));
    }
  }
  for (const b of INNER_BRIDGES) {
    for (let t = -10; t <= 10; t += 0.5) {
      const z = b.z + t, cx = bridgeX(b, t);
      assert.ok(Math.abs(trailDistance(cx, z)) < 0.02);
      // Independent numerical minimiser of trailDistance along the cross-line.
      let bestX = cx, bestD = Infinity;
      for (let x = cx - 4; x <= cx + 4; x += 0.01) {
        const d = Math.abs(trailDistance(x, z));
        if (d < bestD) { bestD = d; bestX = x; }
      }
      assert.ok(Math.abs(bestX - cx) < 0.15, `trail centre offset ${bestX - cx} at t=${t}`);
      // Carriageway stays free of meadow tufts (taper 0 below trailDistance 2.2)
      // and far inside tree reserves (trees skip trailDistance < 5.8).
      for (const dx of [-2, -1, 0, 1, 2]) assert.ok(trailDistance(cx + dx, z) < 2.2);
      for (const dx of [-2.4, 2.4]) {
        assert.ok(smoothstep(2.2, 3.6, trailDistance(cx + dx, z)) < 0.15);
      }
    }
  }
});

test('production riverbed flows underwater under bridges with no old earth dam', () => {
  for (const b of INNER_BRIDGES) {
    // Along the river centreline through and well past the crossing there is no
    // raised strip at x=±160 and no bridge approach dam in the channel.
    const channel = riverSamples.filter(p => Math.abs(p.x - b.x) <= 24);
    assert.ok(channel.length >= 20);
    for (const p of channel) {
      const bed = floor.heightAt(p.x, p.z);
      assert.ok(bed < -0.2, `riverbed ${bed} above water datum near (${p.x},${p.z})`);
    }
    // Directly under the span the water mesh clears the riverbed and the bridge
    // top stays well above both mean water and peak waves.
    for (const t of [-3, -1.5, 0, 1.5, 3]) {
      const x = bridgeX(b, t), z = b.z + t;
      const bed = floor.heightAt(x, z), water = waterAt(x, z);
      assert.ok(Number.isFinite(water));
      assert.ok(bed < water - 0.2, `bed ${bed} not below water ${water}`);
      assert.ok(deckY(t) - water > 1.0);
      assert.ok(deckY(t) > WATER_Y + WAVE_PEAK + 0.8);
    }
  }
});

test('integer-grid terrain mesh, bridge heads and ±5 m approaches never poke through or gap', () => {
  const raycaster = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0), origin = new THREE.Vector3();
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const meshCache = new Map();
  function groundMeshAt(x, z) {
    const x0 = Math.floor(x / TILE) * TILE, z0 = Math.floor(z / TILE) * TILE;
    const key = x0 + ',' + z0;
    if (!meshCache.has(key)) {
      meshCache.set(key, new THREE.Mesh(tileGeometry(floor, x0, z0, true, () => 1), mat));
    }
    const mesh = meshCache.get(key);
    origin.set(x, 50, z);
    raycaster.set(origin, down);
    const hits = raycaster.intersectObject(mesh, false);
    assert.ok(hits.length > 0, `no ground triangle under (${x},${z})`);
    return hits[0].point.y;
  }

  for (const b of INNER_BRIDGES) {
    // Rendered 1 m terrain triangles: ground never rises above deckY on the span.
    for (let k = 0; k <= 40; k++) {
      const t = -10 + k * 0.5, z = b.z + t, cx = bridgeX(b, t);
      for (const dx of [-3.3, -2, -1, 0, 1, 2, 3.3]) {
        const x = cx + dx, g = groundMeshAt(x, z);
        assert.ok(Math.abs(g - floor.heightAt(x, z)) < 1e-4);
        assert.ok(g <= deckY(t) + 1e-5, `ground ${g} pokes through deck ${deckY(t)} at t=${t}, dx=${dx}`);
        assert.ok(Math.abs(driveHeight(x, z, floor.heightAt) - deckY(t)) < 1e-12);
      }
    }
    // Both bridge heads meet end height 1.20 m across the full deck width.
    for (const s of [-1, 1]) {
      const tEnd = s * 10;
      for (const dx of [-3.3, -2, -1, 0, 1, 2, 3.3]) {
        const x = bridgeX(b, tEnd) + dx, z = b.z + tEnd;
        assert.ok(Math.abs(groundMeshAt(x, z) - deckY(tEnd)) < 0.01);
        const justInside = driveHeight(bridgeX(b, tEnd - s * 0.02), b.z + tEnd - s * 0.02, floor.heightAt);
        const justOutside = driveHeight(bridgeX(b, tEnd + s * 0.02), b.z + tEnd + s * 0.02, floor.heightAt);
        assert.ok(Math.abs(justInside - justOutside) < 0.02);
      }
      // Five metres of approach on both ends: follows ground mesh smoothly and
      // stays near the 1.20 m end height with gentle slope changes.
      for (let d = 0; d <= 5; d += 0.25) {
        const t = s * (10 + d), z = b.z + t, cx = bridgeX(b, t);
        for (const dx of [-3.3, -1.6, 0, 1.6, 3.3]) {
          const x = cx + dx;
          const g = groundMeshAt(x, z);
          const h = driveHeight(x, z, floor.heightAt);
          assert.ok(Math.abs(g - h) < 1e-4, 'off-bridge driveHeight must equal ground mesh');
          assert.ok(Math.abs(h - 1.2) < 0.18, `approach height ${h} at |t|=${10 + d}`);
        }
        const h0 = driveHeight(bridgeX(b, t - s * 0.25), b.z + t - s * 0.25, floor.heightAt);
        const h1 = driveHeight(cx, z, floor.heightAt);
        const h2 = driveHeight(bridgeX(b, t + s * 0.25), b.z + t + s * 0.25, floor.heightAt);
        assert.ok(Math.abs(h0 - 2 * h1 + h2) < 0.06, `approach kink at t=${t}`);
      }
    }
  }
});

test('rendered bridge deck mesh height matches pass.driveHeight across span', () => {
  const raycaster = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
  const origin = new THREE.Vector3();
  for (const b of INNER_BRIDGES) {
    let group = null;
    scene.traverse(o => {
      if (o.isGroup && o.name.startsWith('InnerBridge_')
        && Math.abs(o.position.x - b.x) < 0.5 && Math.abs(o.position.z - b.z) < 0.5) group = o;
    });
    assert.ok(group, `missing bridge group near ${b.x},${b.z}`);
    scene.updateMatrixWorld(true);
    const deck = group.children.find(m => m.name.includes('Deck'));
    assert.ok(deck && deck.geometry?.attributes?.position);
    let checked = 0;
    for (let t = -9.5; t <= 9.501; t += 0.5) {
      const z = b.z + t, cx = bridgeX(b, t);
      for (const dx of [-2.8, -1.4, 0, 1.4, 2.8]) {
        const x = cx + dx;
        origin.set(x, deckY(t) + 0.06, z);
        raycaster.set(origin, down);
        const hits = raycaster.intersectObject(deck, false);
        assert.ok(hits.length > 0, `ray missed deck at t=${t}, dx=${dx}`);
        const drive = driveHeight(x, z, floor.heightAt);
        assert.ok(Math.abs(hits[0].point.y - drive) < 0.02,
          `deck mesh ${hits[0].point.y} vs driveHeight ${drive} at t=${t}, dx=${dx}`);
        assert.ok(drive > WAVE_PEAK + 0.8);
        checked++;
      }
    }
    assert.ok(checked >= 195);
  }
});

test('all vehicle tyres and headlight ground stay dry on bridges while off-bridge river wades', () => {
  const world = new THREE.Scene();
  const drive = createRiverDrive(world, riverMesh);
  for (const b of INNER_BRIDGES) {
    for (const vehicle of VEHICLES) {
      const r = vehicle.wheelRadius;
      for (const t of [-9, -5, 0, 5, 9]) {
        const cx = bridgeX(b, t), cz = b.z + t;
        const tx = bridgeX(b, t + 0.5) - bridgeX(b, t - 0.5), tz = 1;
        const yaw = Math.atan2(tx, tz);
        const c = Math.cos(yaw), s = Math.sin(yaw);
        vehicle.wheelOffsets.forEach(([lx, lz], i) => {
          const wx = cx + lx * c + lz * s, wz = cz - lx * s + lz * c;
          const wt = wz - b.z;
          // Guardrail inner clearance: wheels stay well inside rail centres ±3.04.
          assert.ok(Math.abs(wx - bridgeX(b, wt)) < INNER_RAIL_OFFSET - 0.4);
          const ground = env.getTerrainHeightAt(wx, wz);
          const onDeck = Math.abs(wt) <= 10 && Math.abs(wx - bridgeX(b, wt)) <= INNER_DECK_HALF_WIDTH;
          const expected = onDeck ? deckY(wt) : floor.heightAt(wx, wz);
          assert.ok(Math.abs(ground - expected) < 1e-12);
          assert.ok(ground > WAVE_PEAK + 0.5, 'tyres clear peak waves');
          assert.ok(Math.abs(env.getGroundHeight(wx, wz) - ground) < 1e-12);
          assert.equal(drive.sample(i, wx, wz, ground, r, lx), ground);
        });
        drive.finish(r);
        assert.equal(drive.wet, 0, `wet tyres on bridge ${b.side} t=${t} ${vehicle.name || ''}`);
      }
    }

    // Off the bridge, along the river outside the span and guardrails, wheels
    // enter rendered water and get wet.
    let wetCount = 0;
    for (const dir of [-1, 1]) {
      for (let dist = 9; dist <= 36; dist += 1) {
        // Find river centreline z at world x = b.x + dir*dist from samples.
        const xTarget = b.x + dir * dist;
        let lo = 0, hi = riverSamples.length - 1;
        while (hi - lo > 1) {
          const m = (lo + hi) >> 1;
          if (riverSamples[m].x < xTarget) lo = m; else hi = m;
        }
        const a = riverSamples[lo], c = riverSamples[hi];
        const z = a.z + (c.z - a.z) * ((xTarget - a.x) / (c.x - a.x || 1));
        const water = waterAt(xTarget, z);
        if (!Number.isFinite(water)) continue;
        const ground = driveHeight(xTarget, z, floor.heightAt);
        assert.equal(ground, floor.heightAt(xTarget, z), 'off-bridge ground is terrain');
        if (water <= ground + 0.05) continue;
        const r = 0.4;
        drive.sample(0, xTarget - 0.5, z, ground, r, -0.5);
        drive.sample(1, xTarget + 0.5, z, ground, r, 0.5);
        drive.finish(r);
        if (drive.wet > 0.1) wetCount++;
      }
    }
    assert.ok(wetCount >= 4, `expected fordable water beside bridge, wetCount=${wetCount}`);
  }
  // Sanity: rail constant documented by the bridge contract.
  assert.ok(INNER_RAIL_OFFSET < INNER_DECK_HALF_WIDTH);
});

test('bridge rails follow true lane, net width >=5.4m, no guideposts and inner bend never traps a car', () => {
  assert.equal(pedestals.filter(p => p.kind === 'guidepost').length, 0);
  assert.equal(scene.getObjectByName('Crossing_Timber'), undefined);
  const byKind = kind => pedestals.filter(p => p.kind === kind);
  for (const kind of ['bridge-rail', 'bridge-post', 'bridge-wing']) {
    assert.ok(byKind(kind).length > 0, `missing ${kind} registrations`);
  }

  const railPosts = pedestals.filter(p => p.kind === 'bridge-rail' || p.kind === 'bridge-post');
  const wings = byKind('bridge-wing');
  for (const b of INNER_BRIDGES) {
    const own = p => Math.abs(p.z - b.z) <= INNER_BRIDGE_HALF_LENGTH
      && Math.abs(p.x - bridgeX(b, p.z - b.z)) < 5;
    const rails = railPosts.filter(own);
    assert.ok(rails.length > 0);

    for (const side of [-1, 1]) {
      const sideRails = rails.filter(p => Math.sign(p.x - bridgeX(b, p.z - b.z)) === side);
      assert.ok(sideRails.length >= 60, `side ${side} rail coverage on bridge ${b.side}`);
      for (const p of sideRails) {
        const s = p.x - bridgeX(b, p.z - b.z);
        assert.ok(Math.abs(s - side * INNER_RAIL_OFFSET) < 1e-6,
          `rail off lane at (${p.x},${p.z}): lateral ${s}`);
      }
    }

    // Clear carriageway between opposing inner rail/post faces, wings outside it.
    const innerEdge = Math.min(...rails.map(p => Math.abs(p.x - bridgeX(b, p.z - b.z)) - p.radius));
    assert.ok(2 * innerEdge >= 5.4, `net bridge width ${2 * innerEdge} < 5.4m`);
    for (const w of wings.filter(p => Math.hypot(p.x - b.x, p.z - b.z) < 20)) {
      assert.ok(Math.abs(w.x - bridgeX(b, w.z - b.z)) - w.radius >= innerEdge);
    }

    // Drive the curved inner lane (inner bend included) with real 2-circle car
    // collision models: no rail, post, wing or nearby static pedestal traps it.
    const nearby = pedestals.filter(p => Math.hypot(p.x - b.x, p.z - b.z) < 50);
    for (const spec of VEHICLES) {
      const car = collisionFromSpec(spec);
      for (let t = -36; t <= 36.001; t += 0.5) {
        const z = b.z + t, x = bridgeX(b, t);
        const dx = bridgeX(b, t + 0.25) - bridgeX(b, t - 0.25);
        const inv = 1 / Math.hypot(dx, 0.5), fx = dx * inv, fz = 0.5 * inv;
        for (const off of [-car.circleOffset, car.circleOffset]) {
          const px = x + fx * off, pz = z + fz * off;
          for (const o of nearby) {
            assert.ok(Math.hypot(px - o.x, pz - o.z) > car.radius + o.radius,
              `${spec.name} circle hits ${o.kind} at t=${t}, bridge side ${b.side}`);
          }
        }
      }
    }
  }
});

test('inner bridge decks report hard wood surface matching driveHeight footprint', () => {
  for (const b of INNER_BRIDGES) {
    for (let t = -12; t <= 12.001; t += 0.25) {
      for (let dx = -3.6; dx <= 3.601; dx += 0.2) {
        const x = bridgeX(b, t) + dx, z = b.z + t;
        const expectedOnDeck = Math.abs(t) <= INNER_BRIDGE_HALF_LENGTH
          && Math.abs(dx) <= INNER_DECK_HALF_WIDTH + 1e-4;
        assert.equal(!!innerBridgeDeckAt(x, z), expectedOnDeck, `footprint at t=${t}, dx=${dx}`);
        const h = driveHeight(x, z, floor.heightAt);
        if (expectedOnDeck) assert.ok(Math.abs(h - deckY(t)) < 1e-12);
        else assert.equal(h, floor.heightAt(x, z));

        const info = env.getRoadInfoAt(x, z);
        if (expectedOnDeck) {
          assert.equal(info.kind, 'wood');
          assert.equal(info.onRoad, true);
          assert.equal(info.sample.halfWidth, INNER_DECK_HALF_WIDTH);
          assert.equal(info.sample.shoulder, 0);
          assert.ok(Math.abs(info.distance - Math.abs(dx)) < 1e-12);
          assert.ok(Math.abs(info.edgeDistance - (Math.abs(dx) - INNER_DECK_HALF_WIDTH)) < 1e-12);
        } else {
          assert.notEqual(info?.kind, 'wood');
        }
      }
    }
    // Bridge-head approach road and off-carriageway grass beside the deck stay soft.
    for (const s of [-1, 1]) {
      for (const d of [0.05, 0.5, 2, 4]) {
        const t = s * (INNER_BRIDGE_HALF_LENGTH + d), x = bridgeX(b, t), z = b.z + t;
        const info = env.getRoadInfoAt(x, z);
        assert.equal(info.kind, 'gravel');
        assert.equal(info.onRoad, true);
      }
    }
    const lateralX = bridgeX(b, 0) + INNER_DECK_HALF_WIDTH + 4, lateralZ = b.z;
    assert.equal(env.getRoadInfoAt(lateralX, lateralZ).onRoad, false);
  }
});

test('wheel dust and tracks never touch timber even when car body overhangs bridge heads', () => {
  const mainSrc = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  const start = mainSrc.indexOf('function isOnGrass(');
  const end = mainSrc.indexOf('function updateDrivingDust(', start);
  assert.ok(start >= 0 && end > start);
  const factory = new Function(
    'getRoadInfoAt', 'isOnTurnaround', 'isInParkingZone',
    'GARAGE_X', 'GARAGE_PAD_HALF_W', 'GARAGE_Z', 'GARAGE_PAD_HALF_D',
    'car', 'heading', 'spec', 'dust', 'getTerrainHeightAt',
    mainSrc.slice(start, end) + '\nreturn { isOnGrass, isTrackOnSoftGround, emitWheelDust };'
  );
  const spec = VEHICLES[0];
  const halfTrack = Math.abs(spec.wheelOffsets[0][0]);
  const rearZ = -Math.abs(spec.wheelOffsets[0][1]);

  for (const b of INNER_BRIDGES) {
    // Span, bridge heads and approaches all have correct isOnGrass classification.
    for (const t of [-14, -11, -9, -5, 0, 5, 9, 11, 14]) {
      const x = bridgeX(b, t), z = b.z + t;
      const refs = factory(env.getRoadInfoAt, env.isOnTurnaround, env.isInParkingZone,
        GARAGE_X, GARAGE_PAD_HALF_W, GARAGE_Z, GARAGE_PAD_HALF_D,
        { position: { x, z } }, 0, spec, { emit() {} }, env.getTerrainHeightAt);
      assert.equal(refs.isOnGrass(x, z), Math.abs(t) > INNER_BRIDGE_HALF_LENGTH, `isOnGrass t=${t}`);
    }

    // Car body already on approach dirt while rear wheels still rest on the bridge end.
    for (const s of [-1, 1]) {
      const carT = s * (INNER_BRIDGE_HALF_LENGTH + 0.6);
      const cx = bridgeX(b, carT), cz = b.z + carT;
      const heading = Math.atan2(bridgeX(b, carT + s * 0.25) - bridgeX(b, carT - s * 0.25), s * 0.5);
      const c = Math.cos(heading), sn = Math.sin(heading);
      const dustSpots = [];
      const refs = factory(env.getRoadInfoAt, env.isOnTurnaround, env.isInParkingZone,
        GARAGE_X, GARAGE_PAD_HALF_W, GARAGE_Z, GARAGE_PAD_HALF_D,
        { position: { x: cx, z: cz } }, heading, spec,
        { emit(dx, dz) { dustSpots.push([dx, dz]); } }, env.getTerrainHeightAt);
      const rearWorld = [[-halfTrack, rearZ], [halfTrack, rearZ]].map(([lx, lz]) => [cx + lx * c + lz * sn, cz - lx * sn + lz * c]);
      for (const [wx, wz] of rearWorld) assert.ok(innerBridgeDeckAt(wx, wz), 'rear wheel still on timber at bridge head');
      assert.equal(refs.isOnGrass(rearWorld[0][0], rearWorld[0][1]), false);
      assert.equal(refs.isTrackOnSoftGround(cx, cz, heading, spec.wheelOffsets), false);

      dustSpots.length = 0;
      refs.emitWheelDust(1, false, 'gravel');
      assert.equal(dustSpots.length, 0, 'rear wheels on timber emit no dust');
      refs.emitWheelDust(1, true, 'gravel');
      assert.ok(dustSpots.length > 0, 'front wheels on dirt may still emit');
      for (const [dx, dz] of dustSpots) assert.equal(innerBridgeDeckAt(dx, dz), null);
    }

    // Continuous drive across the whole span with the real track pool and wheel dust emitter.
    const tracks = createTrackPool(new THREE.Scene());
    const dustSpots = [];
    for (let t = -14; t <= 14.001; t += 0.2) {
      const x = bridgeX(b, t), z = b.z + t;
      const heading = Math.atan2(bridgeX(b, t + 0.25) - bridgeX(b, t - 0.25), 0.5);
      const refs = factory(env.getRoadInfoAt, env.isOnTurnaround, env.isInParkingZone,
        GARAGE_X, GARAGE_PAD_HALF_W, GARAGE_Z, GARAGE_PAD_HALF_D,
        { position: { x, z } }, heading, spec,
        { emit(dx, dz) { dustSpots.push([dx, dz]); } }, env.getTerrainHeightAt);
      refs.emitWheelDust(0.8, true, 'gravel');
      tracks.sample({
        x, z, heading, speed: 6,
        onGrass: refs.isTrackOnSoftGround(x, z, heading, spec.wheelOffsets),
        wheelOffsets: spec.wheelOffsets, groundYAt: env.getTerrainHeightAt
      });
    }
    assert.ok(dustSpots.length > 0, 'dirt approaches still produce wheel dust');
    for (const [dx, dz] of dustSpots) assert.equal(innerBridgeDeckAt(dx, dz), null, `dust on bridge at ${dx},${dz}`);

    const m = new THREE.Matrix4();
    let activeTracks = 0;
    for (let i = 0; i < tracks.capacity; i++) {
      tracks.mesh.getMatrixAt(i, m);
      if (m.elements[0] === 0) continue;
      activeTracks++;
      assert.equal(innerBridgeDeckAt(m.elements[12], m.elements[14]), null,
        `track mark on bridge at ${m.elements[12]},${m.elements[14]}`);
    }
    assert.ok(activeTracks > 20, `expected dirt approach tracks, got ${activeTracks}`);
  }
});
