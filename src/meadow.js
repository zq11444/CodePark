import * as THREE from 'three';
import { terrainMeshSampler } from './terrain.js';
import { stylizeMaterial } from './stylize.js';

let assets;
const tiles = [];
// Both tiers stay rooted in the same scatter. No mesh swap when driving.
const detail = { span: 12, end: 40, spread: 7, fade: 13 };
const cover = { span: 36, end: 150, spread: 60, fade: 32 };
const carXZ = new THREE.Vector2();
const asset = name => new URL('../assets/environment/meadow/' + name, import.meta.url).href;

export async function preloadMeadow() {
  try {
    const { GLTFLoader } = await import('../vendor/examples/jsm/loaders/GLTFLoader.js');
    const textures = new THREE.TextureLoader();
    const [model, height, flower, field, profile] = await Promise.all([
      new GLTFLoader().loadAsync(asset('blade.glb')),
      textures.loadAsync(asset('height.png')),
      textures.loadAsync(asset('flower.png')),
      textures.loadAsync(asset('field.png')),
      fetch(asset('profile.json')).then(r => r.json())
    ]);
    const blade = model.scene.getObjectByName('MeadowBlade')?.geometry;
    if (!blade?.attributes.position) throw new Error('Missing MeadowBlade');
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 512;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(height.image, 0, 0, 512, 512);
    const pixels = ctx.getImageData(0, 0, 512, 512).data;
    height.wrapS = height.wrapT = THREE.MirroredRepeatWrapping;
    field.wrapS = field.wrapT = THREE.RepeatWrapping;
    const { period, speed, strength, flutter, flutterSpeed, amplitude } = profile;
    const colors = ['low', 'high', 'shade', 'gust'].map(k => profile[k]);
    if (!(period > 0) || ![period, speed, strength, flutter, flutterSpeed, amplitude].every(Number.isFinite)
        || colors.some(c => !Array.isArray(c) || c.length !== 3 || !c.every(Number.isFinite))) {
      throw new Error('Invalid Blender meadow profile');
    }
    const uniforms = {
      uMeadowCar: { value: carXZ }, uField: { value: field }, uGrassMap: { value: height },
      uPalette: { value: colors.map(c => new THREE.Vector3(...c)) },
      uFlow: { value: new THREE.Vector4(speed, strength, flutter, flutterSpeed) },
      uFieldScale: { value: new THREE.Vector3(period, amplitude, detail.end) }
    };
    assets = { blade, pixels, flower, uniforms };
  } catch (error) {
    console.warn('[CodePark] Using original grass', error);
  }
}

// Same orientation as the terrain's flipped CanvasTexture.
export function meadowValue(u, v) {
  if (!assets) return 0.5;
  const x = Math.min(511, Math.floor(u * 512));
  const y = Math.min(511, Math.floor((1 - v) * 512));
  return assets.pixels[4 * (y * 512 + x)] / 255;
}

// The ground and leaves use the same lighting field. Keep flower pigment separate.
function applyField(mat, kind, tier = detail) {
  stylizeMaterial(mat, { wind: kind !== 'MEADOW_GROUND' });
  mat.defines[kind] = 1;
  const compile = mat.onBeforeCompile;
  mat.onBeforeCompile = shader => {
    compile(shader);
    Object.assign(shader.uniforms, assets.uniforms);
    shader.uniforms.uMeadowFade = { value: tier.fade };
  };
  return mat;
}

export function shadeMeadowGround(material) {
  if (assets) applyField(material, 'MEADOW_GROUND');
}

function meadowMaterial(options, tier) {
  return applyField(new THREE.MeshStandardMaterial({
    side: THREE.DoubleSide, vertexColors: true, roughness: 1, ...options
  }), options.alphaMap ? 'MEADOW_FLOWER' : 'MEADOW', tier);
}

function paintBlades(geometry) {
  const pos = geometry.attributes.position;
  const colors = [];
  geometry.computeBoundingBox();
  for (let i = 0; i < pos.count; i++) {
    const t = THREE.MathUtils.smoothstep(pos.getY(i), 0, geometry.boundingBox.max.y);
    const light = .76 + .46 * t;
    colors.push(light, light, light);
  }
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
}

// Three broad blades keep the silhouette readable at a distance. Their height
// follows the Blender tuft, and they use the same wind and vehicle deformation.
function coverGeometry(height) {
  const positions = [];
  for (let i = 0; i < 3; i++) {
    const angle = i * Math.PI * 2 / 3;
    const x = Math.cos(angle), z = Math.sin(angle);
    for (const edge of [-.092, .092]) {
      positions.push(.04*x - edge*z, -.015, .04*z + edge*x);
    }
    positions.push(.23*x, height * (1.04 - i*.14), .23*z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  paintBlades(geo);
  return geo;
}

// Five brush-stamped petals, a golden centre and a narrow stem in one draw.
function flowerGeometry() {
  const pos = [], uv = [], colors = [], indices = [];
  function quad(points, color, mask) {
    const start = pos.length / 3;
    pos.push(...points);
    uv.push(...(mask ? [0,0, 1,0, 1,1, 0,1] : Array(8).fill(0.5)));
    for (let i = 0; i < 4; i++) colors.push(...color);
    indices.push(start, start+1, start+2, start, start+2, start+3);
  }
  quad([-.012,0,0, .012,0,0, .009,.56,0, -.009,.56,0], [.24,.55,.12], false);
  for (let i = 0; i < 5; i++) {
    const angle = i * Math.PI * 2 / 5;
    const c = Math.cos(angle), s = Math.sin(angle);
    const point = (r, w) => [r*c-w*s, .55+r*.24+(r*s+w*c)*.42, r*s+w*c];
    quad([...point(-.03,-.069), ...point(-.03,.069),
      ...point(.143,.069), ...point(.143,-.069)], [1,1,1], true);
  }
  quad([-.043,.55,-.043, .043,.55,-.043, .043,.59,.043, -.043,.59,.043], [1,.55,.06], true);
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

export function buildMeadow(scene, terrain, size, allowed, verge) {
  if (!assets) return false;
  const { blade, flower } = assets;
  paintBlades(blade);
  const grassMat = meadowMaterial({}, detail);
  const coverMat = meadowMaterial({}, cover);
  const petals = flowerGeometry();
  const petalMat = meadowMaterial({ alphaMap: flower, alphaTest: .46 });
  const palette = [0xfffce3, 0xffbdcd, 0xffdc63].map(hex => new THREE.Color(hex));
  const height = terrainMeshSampler(terrain, size);
  let seed = 7591;
  const rand = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296;
  // New roadside cells must not change the random sequence in the existing field.
  let edgeSeed = 43819;
  const edgeRand = () => (edgeSeed = Math.imul(edgeSeed, 1664525) + 1013904223 >>> 0) / 4294967296;
  const dummy = new THREE.Object3D(), grassData = new THREE.Color();
  const rootNormal = new THREE.Vector3();
  const density = matchMedia('(pointer: coarse)').matches ? 4 : 9;
  const baseCount = density === 4 ? 2 : 3;
  const simple = coverGeometry(blade.boundingBox.max.y);
  const flowers = [];
  function place(mesh, index, x, z, scale, rotation, normal) {
    dummy.position.set(x, height(x, z, normal) - .012, z);
    dummy.rotation.y = rotation * Math.PI * 2;
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    mesh.setMatrixAt(index, dummy.matrix);
  }

  function addTile(geometry, tier, x, z, layers) {
    const count = layers.reduce((sum, layer) => sum + layer.length / 4, 0);
    if (!count) return;
    const mesh = new THREE.InstancedMesh(geometry, tier === cover ? coverMat : grassMat, count);
    mesh.name = tier === cover ? 'Meadow_Cover' : 'Meadow_Grass';
    mesh.receiveShadow = true;
    let index = 0;
    const ends = layers.map((layer, k) => {
      const end = tier.end - k * tier.spread / layers.length;
      for (let j = 0; j < layer.length; j += 4) {
        place(mesh, index, layer[j], layer[j+1], layer[j+2], layer[j+3], rootNormal);
        // Reuse the existing instance buffer for end distance and world normal XZ.
        mesh.setColorAt(index++, grassData.setRGB(end, rootNormal.x, rootNormal.z));
      }
      return { end, count: index };
    });
    mesh.computeBoundingSphere();
    mesh.boundingSphere.radius += .65;
    const radius = Math.SQRT2 * (tier.span / 2 + .25);
    tiles.push({ mesh, ends, radius, x: x + tier.span/2, z: z + tier.span/2 });
    scene.add(mesh);
  }

  // Bundle the broad blades into larger batches to keep draw calls down.
  const batches = new Map();
  const { span } = detail;
  const extent = size / 2;
  for (let tx = -extent; tx < extent; tx += span) {
    for (let tz = -extent; tz < extent; tz += span) {
      const cx = Math.floor((tx + extent) / cover.span) * cover.span - extent;
      const cz = Math.floor((tz + extent) / cover.span) * cover.span - extent;
      const key = cx + ',' + cz;
      if (!batches.has(key)) {
        batches.set(key, { cx, cz, layers: Array.from({ length: baseCount }, () => []) });
      }
      const base = batches.get(key).layers;
      const layers = Array.from({ length: density - baseCount }, () => []);
      for (let i = 0; i < span * span; i++) {
        const x = tx + i % span + .25 + .5 * rand();
        const z = tz + Math.floor(i / span) + .25 + .5 * rand();
        // Keep jittered roots inside the terrain sampler, including partial edge tiles.
        if (Math.abs(x) >= extent - .5 || Math.abs(z) >= extent - .5) continue;
        const field = allowed(x, z);
        const distance = verge ? verge.distance(x, z) : Infinity;
        const roadside = distance < 3;
        if (distance < -.72 && !field) continue;
        if (!field && !roadside) continue;
        const random = field ? rand : edgeRand;
        const v = meadowValue(x / size + .5, z / size + .5);
        const scale = .32 + .93 * v;
        // Stratify the mown strip. A smaller tuft needs more neighbours to hide bare patches.
        const grid = density === 4 ? 3 : 4;
        const n = field ? Math.min(density, Math.ceil(density * (.25 + .85 * v))) : grid * grid;
        for (let k = 0; k < n; k++) {
          const px = field ? x + rand() - .5 : tx + i % span + (k % grid + edgeRand()) / grid;
          const pz = field ? z + rand() - .5 : tz + Math.floor(i / span) + (Math.floor(k / grid) + edgeRand()) / grid;
          const tuft = scale * (.68 + random() * .45), rotation = random();
          const d = roadside ? verge.distance(px, pz) : Infinity;
          if (d < .115 || (!field && !verge.allowed(px, pz))) continue;
          const index = field ? k : (k * 5) % density;
          const layer = index < baseCount ? base[index] : layers[index - baseCount];
          const taper = d >= 1.35 ? 1 : .56 + .44 * THREE.MathUtils.smoothstep(d, .1, 1.35);
          layer.push(px, pz, tuft * taper, rotation);
        }
        if (random() < (field ? .044 : .24) && v > (field ? .40 : .26)) {
          const color = palette[Math.floor(random() * palette.length)];
          for (let k = 0; k < 3; k++) {
            const px = x + random() - .5, pz = z + random() - .5;
            const h = scale * (1.04 + random() * .35);
            const d = roadside ? verge.distance(px, pz) : Infinity;
            if (d < .34 || (!field && !verge.allowed(px, pz))) continue;
            flowers.push([px, pz, h * (d < 1 ? .74 + .26 * d : 1), color]);
          }
        }
      }
      addTile(blade, detail, tx, tz, layers);
    }
  }
  for (const { cx, cz, layers } of batches.values()) {
    addTile(simple, cover, cx, cz, layers);
  }
  const blooms = new THREE.InstancedMesh(petals, petalMat, flowers.length);
  blooms.name = 'Meadow_Flowers';
  blooms.receiveShadow = true;
  flowers.forEach(([x, z, scale, color], i) => {
    place(blooms, i, x, z, scale, rand());
    blooms.setColorAt(i, color);
  });
  scene.add(blooms);
  return true;
}

export function updateMeadow(camera, car) {
  carXZ.set(car.x, car.z);
  // Drop a layer only after its last instance has faded out.
  for (const { mesh, ends, x, z, radius } of tiles) {
    const nearest = Math.hypot(camera.x - x, camera.z - z) - radius;
    let active = ends.length;
    while (active && nearest >= ends[active - 1].end) active--;
    mesh.visible = active > 0;
    mesh.count = active ? ends[active - 1].count : 0;
  }
}
