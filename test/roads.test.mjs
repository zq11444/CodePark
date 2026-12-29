import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import * as THREE from '../vendor/three.module.js';
import { createTerrainField, terrainMeshSampler } from '../src/terrain.js';
import { TIMELINE_NODES } from '../src/projects.js';
import { VEHICLES } from '../src/vehicles.js';

// Match the browser import map. Only the canvas paint operations are stubbed;
// terrain, road planning, geometry, placement and sampling use production code.
const hook = registerHooks({
  resolve(id, context, next) {
    return id === 'three'
      ? { url: new URL('../vendor/three.module.js', import.meta.url).href, shortCircuit: true }
      : next(id, context);
  }
});
const env = await import('../src/env.js');
const { GLTFLoader } = await import('../vendor/examples/jsm/loaders/GLTFLoader.js');
const { mountRoadModel, roadEdgeDistance } = await import('../src/road-model.js');
const { mountLanterns } = await import('../src/lantern.js');
const { createRiverDrive, surfaceSampler, waterDrag } = await import('../src/river-drive.js');
hook.deregister();
const paint = new Proxy({
  getImageData: () => ({ data: [] }),
  createLinearGradient: () => ({ addColorStop() {} }),
  createRadialGradient: () => ({ addColorStop() {} })
}, { get: (target, key) => target[key] ?? (() => {}) });
function createScene(roadModel, registerStaticBox = () => {}, lantern = null, lampPosts = []) {
  const scene = new THREE.Scene();
  globalThis.document = { createElement: () => ({ getContext: () => paint }) };
  globalThis.matchMedia = () => ({ matches: false });
  try {
    env.buildEnvironment({ scene, roadModel, registerStaticBox, trees: [], obstacles: [], lantern, lampPosts,
      registerStaticPedestal() {}, syncObstacleBox() {} });
  } finally {
    delete globalThis.document;
    delete globalThis.matchMedia;
  }
  scene.updateMatrixWorld();
  return scene;
}
// Also exercise the procedural fallback used when the model is unavailable.
const scene = createScene(null);
const mesh = name => scene.getObjectByName(name);
const main = mesh('MainRoad_Ribbon'), gravel = mesh('GravelRoad_Ribbon');
const terrain = mesh('Terrain_Heightfield');
const ground = terrainMeshSampler(terrain.geometry, env.GROUND_SIZE);

test('river contact follows rendered waves and excludes dry crossings and bridge decks', () => {
  const river = mesh('River_LowPoly');
  const height = surfaceSampler(river.geometry);
  const world = new THREE.Scene();
  const drive = createRiverDrive(world, river);
  const spray = world.getObjectByName('Wheel_Spray');
  assert.equal(spray.count,0);
  const points = river.geometry.attributes.position;
  const middle = Math.floor(points.count/2);
  const x = points.getX(middle), z = points.getZ(middle);
  assert.ok(Math.abs(height(x,z)-points.getY(middle)) < 1e-5);
  assert.equal(height(0,0),-Infinity);
  for(const vehicle of VEHICLES) {
    const r=vehicle.wheelRadius;
    for(const [cx,cz,wet] of [[0,0,false],[360,-45,false],[-360,-31,false],
        [160,-75,false],[-160,-65,false],[x,z,true]]) {
      vehicle.wheelOffsets.forEach(([dx,dz],i)=>{
        const u=cx+dx,v=cz+dz,g=env.getTerrainHeightAt(u,v);
        const y=drive.sample(i,u,v,g,r,dx);
        if(wet) assert.ok(y>=g && y>=height(u,v)-1.25*r);
        else assert.equal(y,g);
      });
      drive.finish(r);
      assert.equal(drive.wet>0,wet,vehicle.name+' at '+cx);
    }
    assert.ok(waterDrag(10,drive.wet,r,.05)<10);
    assert.ok(waterDrag(-5,drive.wet,r,.05)>-5);
    assert.equal(waterDrag(10,0,r,.05),10);
    drive.update(.05,7,0);
    assert.ok(spray.visible && spray.count>0);
    assert.ok(river.material.userData.ripples.some(p=>p.z<1));
    drive.reset();
    assert.equal(spray.count,0);
    assert.ok(river.material.userData.ripples.every(p=>p.z===1));
  }
});

test('roadbed height and width interpolate between samples', () => {
  const field = createTerrainField({ roads: [{ samples: [
    { x: 0, z: 0, y: 0, halfWidth: 1 }, { x: 6, z: 8, y: 1, halfWidth: 2 }
  ] }] });
  assert.equal(field.heightAt(3, 4), 0.5);
  assert.equal(field.roadInfoAt(3, 4).sample.halfWidth, 1.5);
  assert.ok(Math.abs(field.heightAt(3.001, 4) - field.heightAt(2.999, 4)) < 0.001);
});

function checkClearance(surfaces, markings) {
  for (const object of [...surfaces, ...markings]) {
    const { index, attributes: { position } } = object.geometry;
    const below = surfaces.includes(object) ? ground : env.getTerrainHeightAt;
    const vertex = i => new THREE.Vector3().fromBufferAttribute(position, index ? index.getX(i) : i)
      .applyMatrix4(object.matrixWorld);
    const point = new THREE.Vector3();
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
      const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2);
      const where = object.name + ' triangle ' + i / 3;
      assert.ok(THREE.Triangle.getNormal(a, b, c, point).y > 0, where);
      for (let u = 0; u <= 4; u++) {
        for (let v = 0; v <= 4 - u; v++) {
          point.copy(a).multiplyScalar(1 - (u + v) / 4).addScaledVector(b, u / 4).addScaledVector(c, v / 4);
          if (!(point.y > below(point.x, point.z))) assert.fail(where + ' at ' + point.toArray());
        }
      }
    }
  }
}

test('both roads and markings face up and clear the entire underlying surface', () => {
  checkClearance([main, gravel], [mesh('MainRoad_Markings'), mesh('MainRoad_StartMarking')]);
});

test('the start circle and road have a single continuous driving surface', () => {
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  // Probe the middle and both edges, avoiding rays exactly on a triangle seam.
  for (const x of [-3.01, 0.12, 2.98]) {
    let previous;
    for (let i = -40; i <= 77; i++) {
      const z = i * 0.1037;
      ray.ray.origin.set(x, 6, z);
      const hits = ray.intersectObject(main, false);
      assert.equal(hits.length, 1, 'gap or overlap at ' + [x, z]);
      const y = hits[0].point.y;
      assert.ok(Math.abs(env.getTerrainHeightAt(x, z) - y) < 1e-5);
      if (previous !== undefined) assert.ok(Math.abs(y - previous) < 0.005);
      previous = y;
    }
  }
  assert.ok(env.isOnTurnaround(5.3, 0) && env.isOnTurnaround(-5.3, 0));
  assert.ok(!env.isOnTurnaround(6.9, 0) && !env.isOnTurnaround(-6.9, 0));
});

test('the start edge stripe closes behind the car and meets both main road lines', () => {
  const pos = mesh('MainRoad_Markings').geometry.attributes.position;
  const counts = new Map();
  for (let i = 0; i < pos.count; i++) {
    const p = new THREE.Vector3().fromBufferAttribute(pos, i);
    if (p.z > 7.05 || Math.abs(p.x) > 7) continue;
    const key = p.toArray().map(v => Math.round(v * 1e5)).join(',');
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  // Each corner is shared by three triangles of two consecutive stripe quads.
  assert.ok(counts.size > 0);
  for (const [key, count] of counts) assert.equal(count, 3, 'broken edge stripe at ' + key);
});

test('gravel entrance shares consecutive main shoulder vertices without an overlapping ribbon', () => {
  const a = main.geometry.attributes.position, b = gravel.geometry.attributes.position;
  const cols = main.userData.columns;
  const vertex = (p, i) => new THREE.Vector3().fromBufferAttribute(p, i);
  let start = cols - 1;
  while (start < a.count && !vertex(a, start).equals(vertex(b, 0))) start += cols;
  assert.ok(start < a.count);
  for (let i = 0; i < gravel.userData.columns; i++) {
    assert.deepEqual(vertex(a, start - i * cols), vertex(b, i));
  }
  for (const [x, z] of env.gravelRoadSamples.slice(1)) {
    assert.equal(env.getRoadInfoAt(x, z).kind, 'gravel');
  }
});

function checkWheelHeights(surfaces) {
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  for (const path of [env.roadSamples, env.gravelRoadSamples]) {
    for (const i of [0, 4, 7, 8, 11, 24, 46, Math.floor(path.length * 0.88), path.length - 1]) {
      const [x, z] = path[i];
      const [ax, az] = path[Math.max(0, i - 1)], [bx, bz] = path[Math.min(path.length - 1, i + 1)];
      const heading = Math.atan2(bx - ax, bz - az);
      for (const [lx, lz] of VEHICLES[0].wheelOffsets) {
        const wx = x + lx * Math.cos(heading) + lz * Math.sin(heading);
        const wz = z - lx * Math.sin(heading) + lz * Math.cos(heading);
        ray.ray.origin.set(wx, 8, wz);
        const hit = ray.intersectObjects(surfaces, false)[0];
        assert.ok(Math.abs(hit.point.y - env.getTerrainHeightAt(wx, wz)) < 1e-5);
      }
    }
  }
}

function checkTrailExit(world) {
  const [x, z] = env.roadSamples.at(-1);
  const trailStart = env.TRAIL_START;
  assert.equal(world.getObjectByName('MainRoad_EndPad'), undefined);
  assert.equal(env.isOnTurnaround(x, z - 4), false);
  const paint = world.getObjectByName('MainRoad_Markings').geometry.attributes.position;
  for (let i = 0; i < paint.count; i++) {
    assert.ok(paint.getZ(i) < trailStart, 'markings must stop before gravel');
  }
  for (const dx of [-2, 0, 2]) {
    let previous = env.getTerrainHeightAt(x + dx, trailStart - 1);
    for (let i = 0; i <= 120; i++) {
      const pz = trailStart - 1 + i * .05;
      const info = env.getRoadInfoAt(x + dx, pz);
      assert.ok(info.onRoad);
      assert.equal(info.kind, pz < trailStart ? 'main' : 'gravel');
      const height = env.getTerrainHeightAt(x + dx, pz);
      assert.ok(Math.abs(height - previous) < .02, 'step at loop entrance');
      previous = height;
    }
  }
}

test('the final bend turns in one direction and straightens before the gravel loop', () => {
  const station = TIMELINE_NODES.at(-1);
  const bend = env.roadSamples.filter(([, z]) => z >= station.roadZ - 10.5);
  let heading, halfWidth = Infinity;
  for (let i = 1; i < bend.length; i++) {
    const [x, z] = bend[i], [px, pz] = bend[i - 1];
    const angle = Math.atan2(x - px, z - pz);
    if (heading !== undefined) {
      const turn = angle - heading;
      assert.ok(turn >= -1e-5, 'reverse bend at z=' + z);
      assert.ok(turn / Math.hypot(x - px, z - pz) < .08, 'tight kink at z=' + z);
    }
    heading = angle;
    const road = env.getRoadInfoAt(x, z);
    assert.ok(road.onRoad && road.sample.halfWidth <= halfWidth + 1e-5);
    halfWidth = road.sample.halfWidth;
  }
  assert.equal(heading, 0);
});

test('wheel heights match independent vertical ray hits on asphalt, gravel and pads', () => {
  checkWheelHeights([terrain, main, gravel, mesh('ReservedGaragePad')]);
  checkTrailExit(scene);
});

test('parking bays stay below their markings and the trail entrance stays clear of props', () => {
  for (const node of TIMELINE_NODES) {
    for (let x = -3.6; x <= 3.6; x += 0.1) {
      for (let z = -3; z <= 3; z += 0.1) {
        assert.ok(env.getTerrainHeightAt(node.x + x, node.z + z) < 0.0475);
      }
    }
  }
  const [x, z] = env.roadSamples.at(-1);
  assert.ok(env.isInExcludedArea(x + 2.5, z));
  assert.ok(!env.isInTrailEntrance(x + 5, z));
});

// After cancelling interior edges, all three meshes must have just one outer
// boundary. A gap at a pad, the shoulder or the fork would leave another loop.
function checkSharedEdges(surfaces) {
  const edges = new Map();
  for (const { geometry } of surfaces) {
    const p = geometry.attributes.position;
    const points = Array.from({length: p.count}, (_, i) =>
      [p.getX(i), p.getY(i), p.getZ(i)].join(','));
    const indices = geometry.index.array;
    for (let i = 0; i < indices.length; i++) {
      const a = points[indices[i]], b = points[indices[i % 3 === 2 ? i-2 : i+1]];
      if (edges.delete(b + '|' + a)) continue;
      assert.ok(!edges.has(a + '|' + b), 'overlapping face at ' + a);
      edges.set(a + '|' + b, [a, b]);
    }
  }
  const boundary = new Map(edges.values());
  assert.equal(boundary.size, edges.size);
  const start = boundary.keys().next().value;
  let current = start;
  do {
    const next = boundary.get(current);
    assert.ok(boundary.delete(current), 'open edge at ' + current);
    current = next;
  } while (current !== start);
  assert.equal(boundary.size, 0, 'unexpected gap in the road surface');
}

test('the Blender roads load, follow the terrain and drive on the rendered triangles', async () => {
  const bytes = readFileSync(new URL('../assets/environment/codepark-road.glb', import.meta.url));
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const boxes = [];
  const world = createScene(gltf.scene, (...box) => {
    if (box[4] !== 'hamlet' && box[4] !== 'pickets' && box[4] !== 'landing') boxes.push(box);
  });
  const get = name => world.getObjectByName(name);
  assert.ok(get('CodePark_Road'), 'missing or stale road model');
  assert.equal(get('MainRoad_EndPad'), undefined);
  assert.equal(get('ReservedGaragePad'), undefined);
  assert.equal(get('Gravel_Pebbles').count, 160);
  assert.ok(get('Parkway_Rails').castShadow && boxes.length > 0);
  for (const [x0,z0,x1,z1,kind] of boxes) {
    assert.equal(kind, 'rail');
    for (const x of [x0,x1]) for (const z of [z0,z1]) {
      assert.ok(!env.onRoadSurface(x, z, 1), 'rail too close to the road');
      assert.ok(!env.isInParkingZone(x, z, 1), 'rail crosses parking entrance');
    }
  }
  const surfaces = ['MainRoad_Ribbon', 'MainRoad_Shoulder', 'GravelRoad_Ribbon'].map(get);
  checkSharedEdges(surfaces);
  const verge = roadEdgeDistance(get('CodePark_Road'));
  for (const { geometry } of surfaces) {
    const p = geometry.attributes.position, indices = geometry.index.array;
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i+1], c = indices[i+2];
      const cx = (p.getX(a) + p.getX(b) + p.getX(c)) / 3;
      const cz = (p.getZ(a) + p.getZ(b) + p.getZ(c)) / 3;
      assert.ok(verge(cx, cz) <= 0, 'meadow must exclude every road triangle');
    }
  }
  checkClearance(surfaces, [get('MainRoad_Markings'), get('MainRoad_StartMarking')]);
  checkWheelHeights([get('Terrain_Heightfield'), ...surfaces]);
  const [x, z] = env.roadSamples.at(-1);
  checkTrailExit(world);
  assert.ok(Math.abs(verge(x, z - .5) + .5) < .02);
  for (const side of [-1,1]) {
    assert.ok(verge(x + side * 3.6, z - 3) > 0, 'no turning bulb beyond the lane');
  }
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  for (const side of [-1, 1]) {
    for (const r of [5.79, 5.824]) {
      ray.ray.origin.set(r * side, 3, .001);
      const hits = ray.intersectObjects(surfaces, false);
      assert.equal(hits.length, 1);
      assert.equal(hits[0].object, surfaces[1]);
      assert.ok(Math.abs(env.getTerrainHeightAt(r * side, .001) - hits[0].point.y) < 1e-5);
    }
    for (const r of [5.91, 6.13, 6.46]) {
      assert.ok(Math.abs(verge(side*r, .001) - (r - 5.838)) < .025);
      ray.ray.origin.set(r * side, 3, .001);
      assert.equal(ray.intersectObjects(surfaces, false).length, 0);
      assert.equal(env.isOnTurnaround(r * side, .001), false);
      assert.equal(env.getTerrainHeightAt(r * side, .001), ground(r * side, .001));
    }
    const { position, color } = get('Road_Wildflowers').geometry.attributes;
    let hasFlowers = false;
    for (let i = 0; i < position.count; i++) {
      const x = side * position.getX(i), z = position.getZ(i);
      if (x > 0 && z < 0 && Math.hypot(x, z) < 6.48 && color.getX(i) > .8) {
        hasFlowers = true;
        break;
      }
    }
    assert.ok(hasFlowers, 'missing wildflowers beside the start pad');
  }
  const plan = env.roadModelInput();
  assert.equal(plan.main.shoulder, .058);
  plan.main.samples[40].x += 1;
  const empty = new THREE.Scene();
  assert.equal(mountRoadModel(empty, gltf.scene, plan.main, plan.gravel), null);
  assert.equal(empty.children.length, 0);
});

test('Blender lanterns keep the fallback light centres, ground contact and mood controls', async () => {
  const fallback = [], posts = [];
  createScene(null, undefined, null, fallback);
  const original = env.getStreetlightHeads();
  const bytes = readFileSync(new URL('../assets/environment/codepark-lantern.glb', import.meta.url));
  const { scene: lantern } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  const world = createScene(null, undefined, lantern, posts);
  const frames = world.getObjectByName('Streetlight_Frames');
  const glass = world.getObjectByName('Streetlight_Glass');
  assert.deepEqual(posts, fallback);
  assert.equal(posts.length, 10);
  assert.ok(frames.isInstancedMesh && glass.isInstancedMesh);
  assert.equal(frames.material.map, null);
  assert.equal(frames.material.color.r, 1);
  assert.equal(frames.count, posts.length);
  assert.equal(glass.count, posts.length);
  const heads = env.getStreetlightHeads();
  const matrix = new THREE.Matrix4();
  for (const [i, p] of posts.entries()) {
    frames.getMatrixAt(i, matrix);
    const origin = new THREE.Vector3().setFromMatrixPosition(matrix);
    assert.ok(origin.distanceTo(new THREE.Vector3(p.x, env.getTerrainHeightAt(p.x,p.z), p.z)) < .00001);
    glass.getMatrixAt(i, matrix);
    const bulb = glass.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(matrix);
    assert.ok(bulb.distanceTo(heads[i]) < .00001);
    assert.ok(bulb.distanceTo(original[i]) < .00001);
  }
  for (const [mood, intensity] of [['day',0],['sunset',.5],['night',2.2]]) {
    env.setStreetlightMood(mood);
    assert.equal(glass.material.emissiveIntensity, intensity);
  }
});

test('the illustrated lantern shares one frame atlas and keeps the lens separate', async () => {
  const bytes = readFileSync(new URL('../assets/environment/codepark-lantern.glb', import.meta.url));
  const { scene: lantern } = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  assert.deepEqual(lantern.children.map(o => o.name).sort(), ['Lantern_Frame', 'Lantern_Glass']);
  const frame = lantern.getObjectByName('Lantern_Frame');
  const { position, uv } = frame.geometry.attributes;
  assert.equal(uv.count, position.count);
  // The GLB flips V. Metal and wood occupy the upper half, ivy the lower half.
  const v = Array.from({ length: uv.count }, (_, i) => uv.getY(i));
  assert.ok(v.some(y => y < .45) && v.some(y => y > .55 && y < .95));
  const atlas = new THREE.Texture();
  frame.material.map = atlas;
  const scene = new THREE.Scene();
  const spot = { x: 0, y: 0, z: 0, nx: 0, nz: -1, side: 1 };
  const { lensMat } = mountLanterns(scene, lantern, [spot], []);
  const material = scene.getObjectByName('Streetlight_Frames').material;
  assert.equal(scene.children.length, 2);
  assert.equal(material.map, atlas);
  assert.equal(material.color.r, 2);
  assert.equal(material.side, THREE.DoubleSide);
  assert.equal(lensMat.map, null);
});
