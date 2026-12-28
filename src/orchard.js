import * as THREE from 'three';
import { detailUpdater, forestDetailRange } from './forest-detail.js';
import { stylizeMaterial } from './stylize.js';

let orchard = null;
const url = new URL('../assets/environment/orchard.glb', import.meta.url).href;

export async function preloadOrchard() {
  try {
    const { GLTFLoader } = await import('../vendor/examples/jsm/loaders/GLTFLoader.js');
    const { scene } = await new GLTFLoader().loadAsync(url);
    const variants = [];
    scene.traverse(obj => {
      if (!obj.isMesh || !obj.name.startsWith('Orchard_Tree_')) return;
      const clusters = JSON.parse(obj.userData.clusters);
      if (!obj.geometry.attributes._leaf || !clusters.length || clusters.some(c => c.length !== 8 || !c.every(Number.isFinite))
          || !obj.geometry.attributes.normal || !obj.geometry.attributes.color) {
        throw new Error('Invalid foliage emitter');
      }
      variants.push({ geometry: obj.geometry, clusters });
    });
    if (!variants.length) throw new Error('Empty orchard');
    orchard = variants;
  } catch (err) {
    console.warn('[CodePark] Using original conifers', err);
  }
}

function randomSource(seed) {
  return () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
}

// Opaque cutouts avoid transparent sorting. One shared brush per level of detail.
const brushes = new Map();
export function brushMap(distant) {
  if (brushes.has(distant)) return brushes.get(distant);
  const rand = randomSource(739);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  function dab(x, y, w, h, angle, light) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.fillStyle = 'rgb(' + [light, light, light].join(',') + ')';
    ctx.beginPath();
    ctx.moveTo(-w, 0);
    ctx.quadraticCurveTo(-w*.3, -h*1.65, w, -h*.25);
    ctx.quadraticCurveTo(w*.12, h*1.5, -w, 0);
    ctx.fill();
    ctx.restore();
  }
  if (distant) {
    // One broad mass with irregular edges and overlapping, lighter strokes above.
    for (let i = 0; i < 220; i++) {
      const a = rand()*Math.PI*2, r = Math.sqrt(rand())*96;
      const y = Math.sin(a)*r;
      dab(128+Math.cos(a)*r,128+y, 17+rand()*15, 12+rand()*16,rand()-.5, 187-y*.49+rand()*16);
    }
    for (let i = 0; i < 460; i++) {
      const a = rand()*Math.PI*2, r = Math.sqrt(rand())*116;
      const y = Math.sin(a)*r;
      dab(128+Math.cos(a)*r,128+y, 5+rand()*8, 4+rand()*7,rand()*2-1, 181-y*.48+rand()*29);
    }

  } else {
    for (let i=0; i<17; i++) {
      const x = rand()*154-77;
      dab(128+x, 125+rand()*98-49+Math.abs(x)*.21, 24+rand()*28, 13+rand()*22,
        x*.009+rand()*.9-.45, 185+rand()*70);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  brushes.set(distant, tex);
  return tex;
}

// Each quad keeps the emitter normal. Only its corners follow the camera,
// so rotating the camera does not rotate the tree's light/shadow boundary.
export function cards() {
  const pos=[], norm=[], uv=[], offsets=[], colors=[], indices=[];
  return {
    add(center, normal, rgb, width, height, angle, wood=false) {
      const start = pos.length/3;
      const c = Math.cos(angle), s = Math.sin(angle);
      for (const [u,v] of [[0,0],[1,0],[1,1],[0,1]]) {
        const x = (u-.5)*width*(wood ? 1.44-.96*v : 1), y = (v-.5)*height;
        pos.push(...center);
        norm.push(...normal);
        colors.push(...rgb);
        offsets.push(c*x-s*y, s*x+c*y);
        if (wood) uv.push(.5,.5);
        else uv.push(u,v);
      }
      indices.push(start,start+1,start+2,start,start+2,start+3);
    },
    finish() {
      const g = new THREE.BufferGeometry();
      g.setIndex(indices);
      for (const [key, data, size] of [['position',pos,3],['normal',norm,3],['uv',uv,2],
          ['color',colors,3],['brushOffset',offsets,2]]) {
        g.setAttribute(key,new THREE.Float32BufferAttribute(data,size));
      }
      return g;
    }
  };
}

function leafCards(geometry, edge = false) {
  const {position,normal,color} = geometry.attributes;
  const rand = randomSource(494);
  const thin = matchMedia('(pointer: coarse)').matches;
  const quads = cards();
  const n = new THREE.Vector3(), p = new THREE.Vector3(), bias = new THREE.Vector3();
  for (let i=0; i<position.count; i++) {
    if (!geometry.attributes._leaf.getX(i) || (thin && i % 2)) continue;
    n.fromBufferAttribute(normal,i).normalize();
    p.fromBufferAttribute(position,i).addScaledVector(n,.054);
    // Edge detail sits on the painted crown. Bias its emitter normals toward
    // the same upward lighting as the crown to avoid a sudden dark underside.
    if (edge) n.add(bias.set(.27*p.x, 1.42, .27*p.z)).normalize();
    const size = ((thin ? .52 : .42) + rand()*.37) * (edge ? .81 : 1);
    const value = 1.06 + rand()*.48;
    quads.add(p.toArray(), n.toArray(),
      [color.getX(i)*value, color.getY(i)*value, color.getZ(i)*value],
      size,size*.77,rand()*2.4-1.2);
  }
  return quads.finish();
}

function distantCards(clusters) {
  const quads = cards();
  quads.add([0,1.06,0],[0,1,0],[.19,.099,.05],.33,2.84,.045,true);
  for (const [x,y,z,w,h,r,g,b] of clusters) {
    const shade = .52 + .15*y;
    quads.add([x,y,z],[.22*x,1,.22*z],[r*shade,g*shade,b*shade],w*2.38,h*2.48,x*.14);
  }
  return quads.finish();
}

// Keep a clear line of sight to the vehicle even when driving under a canopy.
// The core still casts its full shadow. Dithering avoids transparency sorting.
const focus = new THREE.Vector3();
export { focus as treeFocus };
let updateEdge = null;
let updateGroves = null;
export function updateTreeFocus(position,camera) {
  focus.copy(position);
  focus.y += .85;
  updateEdge?.(position);
  updateGroves?.(position,camera);
}

function treeMaterial(mat, band) {
  stylizeMaterial(mat);
  const compile = mat.onBeforeCompile;
  mat.onBeforeCompile = shader => {
    compile(shader);
    shader.uniforms.uTreeFocus = { value: focus };
    if (band) {
      shader.uniforms.uEdgeRange = { value: band };
      shader.vertexShader = 'uniform vec2 uEdgeRange;\n' + shader.vertexShader;
    }
    shader.vertexShader = 'uniform vec3 uTreeFocus;\nvarying float vTreeFade;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', /* glsl */ `
      #include <begin_vertex>
      vec3 ray = uTreeFocus - cameraPosition;
      float radius = length(instanceMatrix[0].xyz);
      vec3 centre = instanceMatrix[3].xyz + vec3(0.0, 2.85*radius, 0.0);
      float t = dot(centre.xz - cameraPosition.xz, ray.xz) / max(dot(ray.xz,ray.xz), .001);
      vec3 gap = centre - (cameraPosition + ray*t);
      float clearance = length(vec3(gap.x, max(abs(gap.y)-radius,0.0), gap.z));
      float overlap = 1.0 - smoothstep(radius*1.32, radius*2.08+.6, clearance);
      vTreeFade = overlap * smoothstep(-.08, .05, t) * (1.0 - smoothstep(.95, 1.12, t));`);
    shader.fragmentShader = 'varying float vTreeFade;\n' + shader.fragmentShader.replace(
      '#include <clipping_planes_fragment>', /* glsl */ `
      #include <clipping_planes_fragment>
      if (vTreeFade > .001) {
        float dither = fract(52.982 * fract(dot(gl_FragCoord.xy, vec2(.06711,.00584))));
        if (dither < smoothstep(.0,.87,vTreeFade)) discard;
      }`);
  };
  mat.customProgramCacheKey = () => 'codepark-orchard-v1';
  return mat;
}

function brushMaterial(distant, band) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, map: brushMap(distant), alphaTest: .50, roughness: 1
  });
  mat.defines.LEAF_BRUSH = 1;
  if (distant) mat.defines.FOREST_EDGE = 1;
  if (band) mat.defines[distant ? 'EDGE_BASE' : 'EDGE_LEAVES'] = 1;
  return treeMaterial(mat, band);
}

// Sharing the instance buffer keeps collision sway synchronized in both passes.
export function orchardMeshes(scene, count) {
  if (!orchard) return null;
  const solid = treeMaterial(new THREE.MeshStandardMaterial({vertexColors:true, roughness:1}));
  const brush = brushMaterial(false);
  return orchard.map(({geometry}, i) => {
    const core = new THREE.InstancedMesh(geometry, solid, count);
    const leaves = new THREE.InstancedMesh(leafCards(geometry), brush, count);
    core.name = 'Orchard_WoodAndCrown_' + i;
    leaves.name = 'Orchard_Leaves_' + i;
    core.castShadow = true;
    core.receiveShadow = leaves.receiveShadow = true;
    leaves.instanceMatrix = core.instanceMatrix;
    core.frustumCulled = leaves.frustumCulled = false;
    scene.add(core, leaves);
    return {core, leaves};
  });
}

// Low shrubs hide the bare soil between trunks. Reuse the orchard brush atlas.
function understory(scene, entries, floor, material) {
  const random = randomSource(843);
  const cardsMesh = cards();
  for (const [x,y,z,size] of [[0,.65,0,1.8],[-.65,.4,.18,1.25],[.62,.48,-.2,1.35],[.16,.35,.59,1.3]]) {
    cardsMesh.add([x,y,z],[x,1,z],[.14,.38,.08],size,size*.84,x*.4);
  }
  const shrubs = [];
  for (const tree of entries) {
    if (random() > .62) continue;
    for (let j=0;j<3;j++) {
      const x=tree.x+random()*4-2, z=tree.z+random()*4-2;
      if (Math.max(Math.abs(x),Math.abs(z))<88.4 || floor.bankDistance(x,z)<5.1) continue;
      shrubs.push({x,z,size:.36+random()*.9});
    }
  }
  const mesh = new THREE.InstancedMesh(cardsMesh.finish(),material,shrubs.length);
  mesh.name = 'Horizon_Understory';
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  shrubs.forEach(({x,z,size},i) => {
    dummy.position.set(x,floor.heightAt(x,z)-.12*size,z);
    dummy.scale.setScalar(size);
    dummy.rotation.y = random()*6.28;
    dummy.updateMatrix();
    mesh.setMatrixAt(i,dummy.matrix);
    mesh.setColorAt(i,tint.setRGB(.35+random()*.46,.42+random()*.5,.47+random()*.66));
  });
  mesh.receiveShadow = true;
  scene.add(mesh);
  return visibleInstances(mesh,shrubs,128);
}

// Retain one draw per species. Repack only near a cell change or turn,
// leaving a generous margin on both sides of the camera frustum.
function visibleInstances(mesh,list,radius) {
  const source=mesh.instanceMatrix.array.slice();
  const colors=mesh.instanceColor?.array.slice();
  mesh.frustumCulled=false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
  return (eye,forward,angle) => {
    let n=0;
    for(let i=0;i<list.length;i++) {
      const x=list[i].x-eye.x,z=list[i].z-eye.z;
      const d2=x*x+z*z;
      if(d2>radius*radius || (d2>1600 && x*forward.x+z*forward.z < angle*Math.sqrt(d2)-25)) continue;
      mesh.instanceMatrix.array.set(source.subarray(i*16,i*16+16),n*16);
      mesh.instanceColor.array.set(colors.subarray(i*3,i*3+3),n*3);
      n++;
    }
    mesh.count=n;
    if (!n) return;
    for(const attr of [mesh.instanceMatrix,mesh.instanceColor]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0,n*attr.itemSize);
      attr.needsUpdate=true;
    }
  };
}

// Keep the authored roots and branches, but do not draw a second solid canopy
// through the painted one. The GLB emitter mask is independent of bark colour.
function woodGeometry(geometry) {
  const wood = new THREE.BufferGeometry();
  const { position, normal, color, _leaf } = geometry.attributes;
  for (const [key, attr] of Object.entries({position, normal, color})) wood.setAttribute(key, attr);
  const indices = [];
  const index = geometry.index;
  for (let i = 0; i < (index ? index.count : position.count); i += 3) {
    const a = index ? index.getX(i) : i;
    if (_leaf.getX(a)) continue;
    indices.push(a, index ? index.getX(i+1) : i+1, index ? index.getX(i+2) : i+2);
  }
  wood.setIndex(indices);
  return wood;
}

export function buildOrchardHorizon(scene, entries, floor) {
  updateEdge = updateGroves = null;
  if (!orchard) return false;
  const range = forestDetailRange(matchMedia('(pointer: coarse)').matches);
  const band = new THREE.Vector2(range.inner, range.outer);
  const base = brushMaterial(true, band);
  const brush = brushMaterial(false, band);
  const solid = new THREE.MeshStandardMaterial({vertexColors:true, roughness:1});
  solid.defines.EDGE_WOOD = 1;
  treeMaterial(solid, band);
  const dummy = new THREE.Object3D();
  const groups = orchard.map(({clusters, geometry}, i) => {
    const list = entries.filter((_, index) => index % orchard.length === i);
    const mesh = new THREE.InstancedMesh(distantCards(clusters), base, list.length);
    mesh.name = 'Horizon_Orchard_' + i;
    mesh.frustumCulled = false;
    const candidates = [];
    list.forEach(({x,y,z,yaw,scale,color}, j) => {
      dummy.position.set(x,y,z);
      dummy.rotation.y = yaw;
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      const depth = Math.min(1, Math.max(0,(Math.hypot(x,z)-110)/100));
      const tint = new THREE.Color(color).multiplyScalar(1.6).addScalar(.49-depth*.17);
      mesh.setMatrixAt(j,dummy.matrix);
      mesh.setColorAt(j,tint);
      if (Math.max(Math.abs(x),Math.abs(z)) < range.limit) {
        candidates.push({x,z,matrix:dummy.matrix.clone(),tint,active:false});
      }
    });
    const wood = new THREE.InstancedMesh(woodGeometry(geometry), solid, candidates.length);
    const leaves = new THREE.InstancedMesh(leafCards(geometry, true), brush, candidates.length);
    wood.name = 'Edge_Wood_' + i;
    leaves.name = 'Edge_Leaves_' + i;
    wood.castShadow = true;
    wood.receiveShadow = leaves.receiveShadow = true;
    wood.frustumCulled = leaves.frustumCulled = false;
    wood.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    leaves.instanceMatrix = wood.instanceMatrix;
    leaves.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(candidates.length*3),3)
      .setUsage(THREE.DynamicDrawUsage);
    wood.count = leaves.count = 0;
    scene.add(mesh, wood, leaves);
    return {candidates, wood, leaves, stream:visibleInstances(mesh,list,295)};
  });
  const shrubs=understory(scene, entries, floor, base);
  const gaze=new THREE.Vector3(), previous=new THREE.Vector3(), last=new THREE.Vector3(Infinity,0,0);
  let angle;
  updateGroves=(position,camera)=>{
    if(!camera) return;
    const eye=camera.position;
    camera.getWorldDirection(gaze);
    gaze.y=0;
    gaze.normalize();
    const width=Math.cos(Math.atan(camera.aspect*Math.tan(camera.fov*Math.PI/360))+.44);
    if (eye.distanceToSquared(last)<64 && gaze.dot(previous)>.986 && Math.abs(angle-width)<.04) return;
    previous.copy(gaze);
    last.copy(eye);
    angle=width;
    for (const group of groups) group.stream(eye,gaze,angle);
    shrubs(eye,gaze,angle);
  };

  updateEdge = detailUpdater(groups, range, ({wood, leaves},active) => {
    let count = 0;
    for (const tree of active) {
      wood.setMatrixAt(count, tree.matrix);
      leaves.setColorAt(count++, tree.tint);
    }
    wood.count = leaves.count = count;
    if (count) for (const attr of [wood.instanceMatrix, leaves.instanceColor]) {
      attr.clearUpdateRanges();
      attr.addUpdateRange(0,count*attr.itemSize);
      attr.needsUpdate = true;
    }
  });
  updateEdge(focus);
  return true;
}
