import * as THREE from 'three';
import { GLTFLoader } from '../vendor/examples/jsm/loaders/GLTFLoader.js';

const modelUrl = new URL('../assets/environment/codepark-garage.glb', import.meta.url);
const floorUrl = new URL('../assets/environment/concrete_floor_worn_001_diff_1k.jpg', import.meta.url);

export async function loadGarageModel() {
  try {
    const [{ scene }, texture] = await Promise.all([
      new GLTFLoader().loadAsync(modelUrl.href),
      new THREE.TextureLoader().loadAsync(floorUrl.href).catch(() => null)
    ]);
    if (texture) {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.flipY = false;
      texture.anisotropy = 4;
    }
    return { scene, texture };
  } catch (error) {
    console.warn('[CodePark] Using the procedural garage.', error);
    return null;
  }
}

// Each assembly carries its own ground footprints in garage-local X/Z.
// The ceiling fixtures also supply the two light positions for the night shader.
export function mountGarageModel(ctx, x, z) {
  if (!ctx.garageModel) return null;
  const { scene: group, texture } = ctx.garageModel;
  const get = key => group.getObjectByName('Garage_' + key);
  const names = ['Floor', 'Paint', 'Booth', 'Columns', 'Canopy', 'Letters', 'Lamps',
    'Tower', 'Wrench', 'Tires', 'Equipment', 'Amber', 'Garden'];
  const solid = ['Booth', 'Columns', 'Tires', 'Equipment'].map(get);
  if (!names.every(key => get(key)?.geometry?.attributes.color) ||
      !solid.every(part => part.userData.boundsXZ?.length && part.userData.boundsXZ.length % 4 === 0) ||
      get('Lamps').userData.lightsXYZ?.length !== 6) return null;

  group.name = 'CodePark_Garage';
  group.position.set(x, 0, z);
  const enamel = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .68 });
  const warm = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffce83 });
  const lettering = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffc567 });
  const foliage = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const amber = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffab47 });
  const focus = new THREE.Vector4(0, 0, 0, 0);
  for (const mat of [enamel, warm, lettering, amber, foliage]) {
    mat.defines.GARAGE_SIGHTLINE = 1;
    mat.userData.driverFocus = focus;
  }
  for (const key of names) {
    const part = get(key);
    part.castShadow = key !== 'Floor' && key !== 'Paint';
    part.receiveShadow = true;
    part.material = enamel;
  }
  get('Floor').material = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .98, map: texture, color: texture ? 0xffffff : 0x8b949e
  });
  get('Paint').material = new THREE.MeshStandardMaterial({ vertexColors: true });
  get('Letters').material = get('Wrench').material = lettering;
  get('Garden').material = foliage;
  get('Lamps').material = warm;
  get('Amber').material = amber;
  ctx.scene.add(group);
  for (const part of solid) {
    const boxes = part.userData.boundsXZ;
    for (let i = 0; i < boxes.length; i += 4) {
      const x0 = x + boxes[i], z0 = z + boxes[i+1], x1 = x + boxes[i+2], z1 = z + boxes[i+3];
      ctx.registerStaticBox(x0, z0, x1, z1, 'garage');
      ctx.makeStaticContactShadow((x0+x1)/2, (z0+z1)/2, Math.min(x1-x0, z1-z0), .36);
    }
  }
  const p = get('Lamps').userData.lightsXYZ;
  const lights = [0, 3].map(i => ({ x: x+p[i], y: p[i+1], z: z+p[i+2] }));
  return {
    lights,
    trackCar(position, strength) {
      focus.set(position.x, position.y + 1.05, position.z, strength);
    },
    setLighting(strength) {
      warm.emissiveIntensity = .25 + 2.1 * strength;
      lettering.emissiveIntensity = .23 + .28 * strength;
      amber.emissiveIntensity = .65 * strength;
    }
  };
}
