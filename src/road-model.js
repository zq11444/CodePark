import * as THREE from 'three';
import { GLTFLoader } from '../vendor/examples/jsm/loaders/GLTFLoader.js';

const URL_ROAD = new URL('../assets/environment/codepark-road.glb', import.meta.url).href;
const URL_GRAIN = new URL('../assets/environment/asphalt_pit_lane_diff_1k.jpg', import.meta.url).href;
const SURFACES = ['MainRoad_Ribbon', 'MainRoad_Shoulder', 'GravelRoad_Ribbon'];
const PAINT = ['MainRoad_Markings', 'MainRoad_StartMarking'];
const RAILS = 'Parkway_Rails';
const TRIM = ['Road_Foundation', 'Road_Wildflowers', RAILS];

// The three welded meshes share one outline, including both bulbs and the fork.
// Cancel internal edges before measuring offsets, so no flowers grow on a seam.
export function roadEdgeDistance(group) {
  const edges = new Map();
  for (const name of SURFACES) {
    const { attributes: { position: p }, index } = group.getObjectByName(name).geometry;
    const points = Array.from({ length: p.count }, (_, i) => new THREE.Vector2(p.getX(i), p.getZ(i)));
    const ids = points.map(p => p.x + ',' + p.y);
    for (let i = 0; i < index.count; i++) {
      const a = index.getX(i), b = index.getX(i % 3 === 2 ? i - 2 : i + 1);
      if (!edges.delete(ids[b] + '|' + ids[a])) edges.set(ids[a] + '|' + ids[b], [points[a], points[b]]);
    }
  }
  // Only used while scattering the meadow. Keep three metres around each row.
  const rows = new Map();
  for (const [a, b] of edges.values()) {
    const segment = { a, b, dx: b.x-a.x, dz: b.y-a.y, lengthSq: a.distanceToSquared(b) };
    if (!segment.lengthSq) continue;
    for (let row = Math.floor(Math.min(a.y,b.y))-3; row <= Math.max(a.y,b.y)+3; row++) {
      if (!rows.has(row)) rows.set(row, []);
      rows.get(row).push(segment);
    }
  }
  return (x, z) => {
    const row = rows.get(Math.floor(z));
    if (!row) return Infinity;
    let inside = false, best = Infinity;
    for (const { a, b, dx, dz, lengthSq } of row) {
      const u = x - a.x, v = z - a.y;
      if ((a.y > z) !== (b.y > z) && u < dx * v / dz) inside = !inside;
      if (x < Math.min(a.x,b.x)-3 || x > Math.max(a.x,b.x)+3) continue;
      const t = Math.max(0, Math.min(1, (u*dx + v*dz) / lengthSq));
      best = Math.min(best, (u-t*dx)**2 + (v-t*dz)**2);
    }
    return inside ? -Math.sqrt(best) : Math.sqrt(best);
  };
}

export async function loadRoadModel(url = URL_ROAD) {
  try {
    const [{ scene }, grain] = await Promise.all([
      new GLTFLoader().loadAsync(url),
      new THREE.TextureLoader().loadAsync(URL_GRAIN).catch(() => null)
    ]);
    if (grain) {
      grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
      grain.anisotropy = 4;
      scene.userData.grain = grain;
    }
    return scene;
  } catch (error) {
    console.warn('[CodePark] Using procedural roads. Could not load the Blender road.', error);
    return null;
  }
}

// Changes to the route or station positions must not leave a stale mesh on the hills.
function matchesPlan(mesh, plan) {
  const route = mesh.userData.route;
  const keys = ['x', 'y', 'z', 'halfWidth', 'shoulder'];
  return route?.length === plan.samples.length * keys.length &&
    plan.samples.every((sample, i) => keys.every((k, j) =>
      Math.abs(sample[k] - route[i * keys.length + j]) < 0.0001));
}

// Subdivide sloping rails so their axis-aligned colliders follow the timber closely.
function registerRails(node, register) {
  if (!register) return;
  const xy = node.userData.segments;
  for (let i = 0; i < xy.length; i += 4) {
    const a = new THREE.Vector3(xy[i], 0, xy[i+1]).applyMatrix4(node.matrixWorld);
    const b = new THREE.Vector3(xy[i+2], 0, xy[i+3]).applyMatrix4(node.matrixWorld);
    const count = Math.max(1, Math.ceil(Math.min(Math.abs(a.x-b.x), Math.abs(a.z-b.z))/.22));
    let p = a;
    for (let k = 1; k <= count; k++) {
      const q = a.clone().lerp(b, k/count);
      register(Math.min(p.x,q.x)-.103, Math.min(p.z,q.z)-.103,
        Math.max(p.x,q.x)+.103, Math.max(p.z,q.z)+.103, 'rail');
      p = q;
    }
  }
}

export function mountRoadModel(scene, model, mainPlan, gravelPlan, registerStaticBox) {
  if (!model) return null;
  const nodes = [...SURFACES, ...PAINT, ...TRIM].map(name => model.getObjectByName(name));
  if (nodes.some(m => !m?.geometry?.index || !m.geometry.attributes.color) ||
      !model.getObjectByName(RAILS).userData.segments?.length ||
      !matchesPlan(nodes[0], mainPlan) || !matchesPlan(nodes[2], gravelPlan)) {
    console.warn('[CodePark] Road layout changed. Using procedural roads until the GLB is rebuilt.');
    return null;
  }
  model.updateMatrixWorld(true);
  const road = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .97 });
  if (model.userData.grain) {
    road.map = model.userData.grain;
    road.defines.ROAD_GRAIN = 1;
  }
  const gravel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide });
  const paint = new THREE.MeshBasicMaterial({
    vertexColors: true, toneMapped: false, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
  });
  const group = new THREE.Group();
  group.name = 'CodePark_Road';
  const surfaces = [];
  const identity = new THREE.Matrix4();
  for (const node of nodes) {
    const drivable = SURFACES.includes(node.name);
    // Bake any object transforms from Blender before indexing wheel-contact triangles.
    const geometry = node.matrixWorld.equals(identity) ? node.geometry :
      node.geometry.clone().applyMatrix4(node.matrixWorld);
    const surface = node.name === 'GravelRoad_Ribbon' ? gravel : road;
    const material = drivable ? surface : PAINT.includes(node.name) ? paint : trim;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = node.name;
    mesh.renderOrder = material === paint ? 4 : 2;
    mesh.receiveShadow = material !== paint;
    if (node.name === RAILS) {
      mesh.castShadow = true;
      registerRails(node, registerStaticBox);
    }
    group.add(mesh);
    if (drivable) surfaces.push(mesh);
  }
  scene.add(group);
  return surfaces;
}
