import * as THREE from 'three';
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
function brushMap(distant) {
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
  return tex;
}

// Each quad keeps the emitter normal. Only its corners follow the camera,
// so rotating the camera does not rotate the tree's light/shadow boundary.
function cards() {
  const pos=[], norm=[], uv=[], offsets=[], colors=[], indices=[];
  return {
    add(center, normal, rgb, width, height, angle, wood=false) {
      const start = pos.length/3;
      const c = Math.cos(angle), s = Math.sin(angle);
      for (const [u,v] of [[0,0],[1,0],[1,1],[0,1]]) {
        const x = (u-.5)*width, y = (v-.5)*height;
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

function leafCards(geometry) {
  const {position,normal,color} = geometry.attributes;
  const rand = randomSource(494);
  const thin = matchMedia('(pointer: coarse)').matches;
  const quads = cards();
  const n = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i=0; i<position.count; i++) {
    if (!geometry.attributes._leaf.getX(i) || (thin && i % 2)) continue;
    n.fromBufferAttribute(normal,i).normalize();
    p.fromBufferAttribute(position,i).addScaledVector(n,.054);
    const size = (thin ? .52 : .42) + rand()*.37;
    const value = 1.06 + rand()*.48;
    quads.add(p.toArray(), n.toArray(),
      [color.getX(i)*value, color.getY(i)*value, color.getZ(i)*value],
      size,size*.77,rand()*2.4-1.2);
  }
  return quads.finish();
}

function distantCards(clusters) {
  const quads = cards();
  quads.add([0,1.2,0],[0,1,0],[.087,.042,.021],.34,2.65,0,true);
  for (const [x,y,z,w,h,r,g,b] of clusters) {
    const shade = .52 + .15*y;
    quads.add([x,y,z],[.22*x,1,.22*z],[r*shade,g*shade,b*shade],w*2.38,h*2.48,x*.14);
  }
  return quads.finish();
}

// Keep a clear line of sight to the vehicle even when driving under a canopy.
// The core still casts its full shadow. Dithering avoids transparency sorting.
const focus = new THREE.Vector3();
export function updateTreeFocus(position) {
  focus.copy(position);
  focus.y += .85;
}

function treeMaterial(mat) {
  stylizeMaterial(mat);
  const compile = mat.onBeforeCompile;
  mat.onBeforeCompile = shader => {
    compile(shader);
    shader.uniforms.uTreeFocus = { value: focus };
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
        if (dither < vTreeFade) discard;
      }`);
  };
  mat.customProgramCacheKey = () => 'codepark-orchard-v1';
  return mat;
}

function brushMaterial(distant) {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, map: brushMap(distant), alphaTest: .50, roughness: 1
  });
  mat.defines.LEAF_BRUSH = 1;
  if (distant) mat.defines.FOREST_EDGE = 1;
  return treeMaterial(mat);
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

export function buildOrchardHorizon(scene, entries) {
  if (!orchard) return false;
  const material = brushMaterial(true);
  const dummy = new THREE.Object3D(), tint = new THREE.Color();
  orchard.forEach(({clusters}, i) => {
    const list = entries.filter((_, index) => index % orchard.length === i);
    const mesh = new THREE.InstancedMesh(distantCards(clusters), material, list.length);
    mesh.name = 'Horizon_Orchard_' + i;
    mesh.frustumCulled = false;
    list.forEach(({x,y,z,yaw,scale,color}, j) => {
      dummy.position.set(x,y,z);
      dummy.rotation.y = yaw;
      dummy.scale.setScalar(scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(j,dummy.matrix);
      tint.setHex(color);
      const depth = Math.min(1, Math.max(0,(Math.hypot(x,z)-110)/100));
      mesh.setColorAt(j,tint.multiplyScalar(1.6).addScalar(.49-depth*.17));
    });
    scene.add(mesh);
  });
  return true;
}
