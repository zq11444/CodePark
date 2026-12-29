import { pavedDistance } from './pass.js';
import * as THREE from 'three';
import { terrainMeshSampler } from './terrain.js';
import { stylizeMaterial } from './stylize.js';

import { cropAt, lakeDistance } from './regions.js';
import { EXTENT, TILE, trailDistance } from './forest-floor.js';

let streamGrass;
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
    // 根深青绿、中段翠绿、尖梢黄绿；轻染保留色板的大块明暗，避免根部黑点。
    const root = 1 - THREE.MathUtils.smoothstep(t, 0, .42);
    const tip = THREE.MathUtils.smoothstep(t, .42, 1);
    colors.push(1 - .28 * root + .055 * tip,
      1 - .16 * root + .025 * tip, 1 - .06 * root - .025 * tip);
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

export function buildMeadow(scene, terrain, size, allowed, verge, floor) {
  if (!assets) return false;
  const { blade, flower } = assets;
  paintBlades(blade);
  const grassMat = meadowMaterial({}, detail);
  const coverMat = meadowMaterial({}, cover);
  const petals = flowerGeometry();
  const petalMat = meadowMaterial({ alphaMap: flower, alphaTest: .46 });
  const palette = [0xfffce3, 0xffbdcd, 0xffdc63].map(hex => new THREE.Color(hex));
  const height = floor?.heightAt || terrainMeshSampler(terrain, size);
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

  function addTile(geometry, tier, x, z, layers, target = tiles, span = tier.span, range = tier.end) {
    const count = layers.reduce((sum, layer) => sum + layer.length / 4, 0);
    if (!count) return;
    const mesh = new THREE.InstancedMesh(geometry, tier === cover ? coverMat : grassMat, count);
    mesh.name = tier === cover ? 'Meadow_Cover' : 'Meadow_Grass';
    mesh.receiveShadow = true;
    let index = 0;
    const ends = layers.map((layer, k) => {
      const end = range * (1 - k * tier.spread / (tier.end * layers.length));
      for (let j = 0; j < layer.length; j += 4) {
        place(mesh, index, layer[j], layer[j+1], layer[j+2], layer[j+3], rootNormal);
        // Reuse the existing instance buffer for end distance and world normal XZ.
        mesh.setColorAt(index++, grassData.setRGB(end, rootNormal.x, rootNormal.z));
      }
      return { end, count: index };
    });
    mesh.computeBoundingSphere();
    mesh.boundingSphere.radius += .65;
    const radius = Math.SQRT2 * (span / 2 + .25);
    target.push({ mesh, ends, radius, x: x + span/2, z: z + span/2 });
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
        if (random() < (field ? .032 : .16) && v > (field ? .40 : .26)) {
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
  if (!floor) return true;

  // Independent seeds keep flowers, density and rotations stable on re-entry.
  // Broad cover and detailed blades have separate residency distances.
  const resident = new Map();
  function scatter(tx,tz,tier,width) {
    seed = (Math.imul(tx,73856093) ^ Math.imul(tz,19349663) ^ tier.end) >>> 0;
    const coarse = tier === cover;
    const count = coarse ? baseCount : density-baseCount;
    const layers = Array.from({length:count},()=>[]);
    const petalsHere = [];
    for (let i=0;i<width*width;i++) {
      const x=tx+i%width, z=tz+Math.floor(i/width);
      const bank = floor.bankDistance(x+.5,z+.5);
      const crop=cropAt(x+.5,z+.5);
      if (Math.abs(x+.5)<1.9 && z<=-340 && z>=-360) continue;
      if ((Math.abs(x-360)<7 && Math.abs(z+174)<38) || pavedDistance(x+.5,z+.5)<3.86) continue;
      if (bank<4.3 || crop===1 || (z< -320 && lakeDistance(x,z)<1) || trailDistance(x+.5,z+.5)<1.75) continue;
      const v=meadowValue(Math.abs((x+.5)/size+.5)%1,Math.abs((z+.5)/size+.5)%1);
      const scale=(.32+.93*v)*(crop ? .73 : 1);
      // Same number of tufts and the same broad/detail split as the camp.
      // Cover first, then reserve the rest of the budget for the GLB tufts.
      const n=Math.min(density,Math.ceil(density*(.25+.85*v)));
      const tufts=coarse ? Math.min(n,baseCount) : Math.max(0,n-baseCount);
      for (let k=0;k<tufts;k++) {
        const px=x+rand(), pz=z+rand();
        const taper=THREE.MathUtils.smoothstep(trailDistance(px,pz),2.2,3.6);
        if(taper<.15) continue;
        layers[k].push(px,pz,scale*(.68+rand()*.45)*taper,rand());
      }
      if(!crop && !coarse && v>.4 && rand()<.032) {
        const color=palette[Math.floor(rand()*palette.length)];
        for(let j=0;j<3;j++) {
          const px=x+rand(),pz=z+rand();
          if(trailDistance(px,pz)>3.6) petalsHere.push([px,pz,scale*(1.04+rand()*.35),color]);
        }
      }
    }
    const batch=[];
    addTile(coarse ? simple : blade,tier,tx,tz,layers,batch,width,tier.end);
    if (petalsHere.length) {
      const mesh = new THREE.InstancedMesh(petals,petalMat,petalsHere.length);
      mesh.name='Meadow_OuterFlowers';
      mesh.receiveShadow=true;
      petalsHere.forEach(([x,z,s,color],i)=>{
        place(mesh,i,x,z,s,rand());
        mesh.setColorAt(i,color);
      });
      scene.add(mesh);
      batch.push({mesh,x:tx+width/2,z:tz+width/2,radius:width*.71,ends:[{end:detail.end,count:mesh.count}]});
    }
    return batch;
  }

  streamGrass = camera => {
    const pending=[];
    for (const tier of [detail,cover]) {
      const range=tier.end;
      // Smaller near tiles keep fully detailed grass outside the frustum cheap.
      const width=tier===cover ? TILE/2 : TILE/4;
      const reach = range+width*.71+16;
      const start = c=>Math.max(-EXTENT,Math.floor((c-reach)/width)*width);
      for (let x=start(camera.x);x<Math.min(EXTENT,camera.x+reach);x+=width) {
        for (let z=start(camera.z);z<Math.min(EXTENT,camera.z+reach);z+=width) {
          const cx=x+width/2, cz=z+width/2;
          if (Math.max(Math.abs(cx),Math.abs(cz))<extent) continue;
          const distance=Math.hypot(cx-camera.x,cz-camera.z);
          if (distance>reach) continue;
          const key=(x+EXTENT)*1024+(z+EXTENT)+(tier===cover?1:0);
          if (!resident.has(key)) pending.push({key,x,z,cx,cz,tier,range,width,distance});
        }
      }
    }
    pending.sort((a,b)=>a.distance-b.distance);
    for (let i=0;i<Math.min(3,pending.length);i++) {
      const item=pending[i];
      item.batch=scatter(item.x,item.z,item.tier,item.width);
      resident.set(item.key,item);
    }
    for (const [key,{batch,cx,cz,range,width}] of resident) {
      if (Math.hypot(cx-camera.x,cz-camera.z)>range+width*.71+29) {
        for (const {mesh} of batch) {
          mesh.removeFromParent();
          mesh.dispose(); // Geometry and materials are shared with the centre.
        }
        resident.delete(key);
      } else updateTiles(batch,camera);
    }
  };
  return true;
}

export function updateMeadow(camera, car) {
  carXZ.set(car.x, car.z);
  streamGrass?.(camera);
  updateTiles(tiles,camera);
}

function updateTiles(batch,camera) {
  // Drop a layer only after its last instance has faded out.
  for (const { mesh, ends, x, z, radius } of batch) {
    const nearest = Math.hypot(camera.x - x, camera.z - z) - radius;
    let active = ends.length;
    while (active && nearest >= ends[active - 1].end) active--;
    mesh.visible = active > 0;
    mesh.count = active ? ends[active - 1].count : 0;
  }
}
