import * as THREE from 'three';
import { GLTFLoader } from '../vendor/examples/jsm/loaders/GLTFLoader.js';
import { stylizeMaterial } from './stylize.js';

const url = new URL('../assets/environment/codepark-lantern.glb', import.meta.url);

export async function loadLantern() {
  try {
    const { scene } = await new GLTFLoader().loadAsync(url.href);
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
  const frameMat = stylizeMaterial(new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: .87
  }));
  const lensMat = stylizeMaterial(new THREE.MeshStandardMaterial({
    vertexColors: true, emissive: 0xffad48, emissiveIntensity: 0, roughness: .45
  }));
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
