import * as THREE from 'three';
import { GLTFLoader } from '../vendor/examples/jsm/loaders/GLTFLoader.js';

const modelUrl = new URL('../assets/environment/codepark-garage.glb', import.meta.url);
const floorUrl = new URL('../assets/environment/concrete_floor_worn_001_diff_1k.jpg', import.meta.url);
const ivyUrl = new URL('../assets/environment/garage-ivy.png', import.meta.url);
const paintUrl = new URL('../assets/environment/garage-paint.jpg', import.meta.url);

async function loadMap(url) {
  const map = await new THREE.TextureLoader().loadAsync(url.href).catch(() => null);
  if (map) {
    map.flipY = false;
    map.anisotropy = 4;
  }
  return map;
}

export async function loadGarageModel() {
  try {
    const [{ scene }, texture, ivy, paint] = await Promise.all([
      new GLTFLoader().loadAsync(modelUrl.href),
      loadMap(floorUrl), loadMap(ivyUrl), loadMap(paintUrl)
    ]);
    if (texture) {
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      texture.colorSpace = THREE.SRGBColorSpace;
    }
    return { scene, texture, ivy, paint };
  } catch (error) {
    console.warn('[CodePark] Using the procedural garage.', error);
    return null;
  }
}

// Each assembly carries its own ground footprints in garage-local X/Z.
// The ceiling fixtures also supply the two light positions for the night shader.
export function mountGarageModel(ctx, x, z) {
  if (!ctx.garageModel) return null;
  const { scene: group, texture, ivy = null, paint = null } = ctx.garageModel;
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
  // Linear detail maps use half grey as neutral. Vertex colours also work alone.
  const foliage = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, map: ivy });
  const timber = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .86, map: paint });
  if (ivy) foliage.color.setScalar(2);
  if (paint) timber.color.setScalar(2);
  const thin = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const patina = new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetUnits: -2
  });
  const amber = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffab47 });
  const focus = new THREE.Vector4(0, 0, 0, 0);
  for (const mat of [enamel, warm, lettering, amber, foliage, timber, thin, patina]) {
    mat.defines.GARAGE_SIGHTLINE = 1;
    mat.userData.driverFocus = focus;
  }
  const floor = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .98, map: texture, color: texture ? 0xffffff : 0x8b949e
  });
  const markings = new THREE.MeshStandardMaterial({ vertexColors: true });
  const finishes = {
    Garage_Floor: floor, Garage_Paint: markings, Garage_Patina: patina,
    Garage_Letters: lettering, Garage_Wrench: lettering, Garage_Garden: foliage,
    Garage_Lamps: warm, Garage_Lenses: warm, Garage_Amber: amber, Garage_LoftGlass: amber,
    Garage_Vane: thin
  };
  group.traverse(part => {
    if (!part.isMesh) return;
    const mat = finishes[part.name] ?? (part.userData.bakedPaint ? timber : enamel);
    part.material = mat;
    part.castShadow = mat !== floor && mat !== markings && mat !== patina;
    part.receiveShadow = true;
  });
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
