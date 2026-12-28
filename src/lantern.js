import * as THREE from 'three';
import { GLTFLoader } from '../vendor/examples/jsm/loaders/GLTFLoader.js';
import { stylizeMaterial } from './stylize.js';

const url = new URL('../assets/environment/codepark-lantern.glb', import.meta.url);
const detailUrl = new URL('../assets/environment/lantern-detail.png', import.meta.url);

export async function loadLantern() {
  try {
    const [{ scene }, detail] = await Promise.all([
      new GLTFLoader().loadAsync(url.href),
      new THREE.TextureLoader().loadAsync(detailUrl.href).catch(() => null)
    ]);
    const frame = scene.getObjectByName('Lantern_Frame');
    if (detail && frame?.geometry?.attributes.uv) {
      detail.flipY = false;
      detail.anisotropy = 4;
      frame.material.map = detail;
    }
    return scene;
  } catch (error) {
    console.warn('[CodePark] Using procedural streetlights.', error);
    return null;
  }
}

// One pair of draw calls for the whole road. Local +Z faces the asphalt.
export function mountLanterns(scene, model, spots, heads) {
  if (!model || !spots.length) return null;
  model.updateMatrixWorld(true);
  const parts = ['Lantern_Frame', 'Lantern_Glass'].map(name => model.getObjectByName(name));
  if (parts.some(part => !part?.geometry?.attributes.color)) return null;
  const [frame, glass] = parts.map(part => part.matrixWorld.equals(new THREE.Matrix4())
    ? part.geometry : part.geometry.clone().applyMatrix4(part.matrixWorld));
  glass.computeBoundingBox();
  const center = glass.boundingBox.getCenter(new THREE.Vector3());
  // Wood, iron and the illustrated vines share a linear, half-grey detail map.
  const map = parts[0].material.map;
  const frameMat = stylizeMaterial(new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: .87, map
  }));
  if (map) frameMat.color.setScalar(2);
  const lensMat = stylizeMaterial(new THREE.MeshStandardMaterial({
    vertexColors: true, emissive: 0xffcb8c, emissiveIntensity: 0, roughness: .45
  }));
  lensMat.color.setScalar(1.45);
  // Let the amber edges and green inlays tint the light passing through the glass.
  const compile = lensMat.onBeforeCompile;
  lensMat.onBeforeCompile = shader => {
    compile(shader);
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n  totalEmissiveRadiance *= vColor.rgb;');
  };
  lensMat.customProgramCacheKey = () => 'codepark-lantern-glass-v1';
  const frames = new THREE.InstancedMesh(frame, frameMat, spots.length);
  const lenses = new THREE.InstancedMesh(glass, lensMat, spots.length);
  frames.name = 'Streetlight_Frames';
  lenses.name = 'Streetlight_Glass';
  frames.castShadow = frames.receiveShadow = true;
  const matrix = new THREE.Matrix4();
  spots.forEach(({ x, y, z, nx, nz, side }, i) => {
    matrix.makeRotationY(Math.atan2(-nx * side, -nz * side)).setPosition(x, y, z);
    frames.setMatrixAt(i, matrix);
    lenses.setMatrixAt(i, matrix);
    heads.push(center.clone().applyMatrix4(matrix));
  });
  scene.add(frames, lenses);
  return { lensMat };
}
