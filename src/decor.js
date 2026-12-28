import * as THREE from 'three';
import { GLTFLoader } from '../vendor/examples/jsm/loaders/GLTFLoader.js';

export async function loadDecor() {
  try {
    const { scene } = await new GLTFLoader().loadAsync(new URL('../assets/environment/meadow-decor.glb', import.meta.url).href);
    const kit = {};
    for (const name of ['Crate','Barrel','Bale','Mill','Sails','MillGlass','Camp','CampGlass']) {
      const part = scene.getObjectByName(name);
      if (!part?.geometry?.attributes.color) throw new Error('Missing decor part ' + name);
      part.geometry.computeVertexNormals();
      kit[name] = part;
    }
    return kit;
  } catch (error) {
    console.warn('[CodePark] Using wooden fallback blocks', error);
    return null;
  }
}

// The two clearings are off-road and clear of all the movable props.
const mill = { x: 23, z: 39 };
const camp = { x: 28, z: -28 };

export function inClearing(x, z, margin = 0) {
  return (x-mill.x)**2 + (z-mill.z)**2 < (2.46+margin)**2 ||
    (Math.abs(x-camp.x) < 2.18+margin && z > camp.z-1.8-margin && z < camp.z+4.31+margin);
}

export function placeDecor(ctx, height, clock, mood) {
  const { decor, scene, registerStaticBox, registerStaticPedestal } = ctx;
  if (!decor) return;
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true });
  const windows = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffa33d });
  const add = (name, site, yaw, material = paint) => {
    const mesh = new THREE.Mesh(decor[name].geometry, material);
    mesh.name = name;
    mesh.position.set(site.x, height(site.x, site.z), site.z);
    mesh.rotation.y = yaw;
    mesh.castShadow = mesh.receiveShadow = material === paint;
    scene.add(mesh);
    return mesh;
  };
  const tower = add('Mill', mill, -2.53);
  add('MillGlass', mill, tower.rotation.y, windows);
  const sails = new THREE.Mesh(decor.Sails.geometry, paint);
  sails.name = 'Sails';
  sails.position.subVectors(decor.Sails.position, decor.Mill.position);
  sails.castShadow = sails.receiveShadow = true;
  tower.add(sails);
  registerStaticPedestal(mill.x, mill.z, 2.42, 'windmill');

  const canvas = paint.clone();
  const tent = add('Camp', camp, 0, canvas);
  tent.castShadow = tent.receiveShadow = true;
  const lantern = add('CampGlass', camp, 0, windows);
  canvas.defines.CAMP_LANTERN = 1;
  canvas.userData.lantern = new THREE.Box3().setFromObject(lantern).getCenter(new THREE.Vector3());
  const {x,z} = camp;
  registerStaticBox(x-2,z-1.7,x+2,z+1.75,'tent');
  registerStaticBox(x-1.45,z+2.96,x+1.4,z+3.95,'picnic');
  registerStaticBox(x-4.1,z-2.91,x+4.1,z-2.57,'fence');
  return () => {
    sails.rotation.z = .45 + clock.value * .24;
    windows.emissiveIntensity = .05 + .78 * mood.y + 1.65 * mood.z;
  };
}
