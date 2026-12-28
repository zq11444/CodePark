import * as THREE from 'three';
import { GLTFLoader } from '../vendor/examples/jsm/loaders/GLTFLoader.js';

export async function loadBlogSign() {
  const base = new URL('../assets/environment/', import.meta.url);
  try {
    const [{ scene }, detail] = await Promise.all([
      new GLTFLoader().loadAsync(new URL('codepark-blog.glb', base).href),
      new THREE.TextureLoader().loadAsync(new URL('coach-detail.jpg', base).href).catch(() => null)
    ]);
    if (detail) {
      detail.flipY = false;
      detail.anisotropy = 4;
    }
    return { scene, detail };
  } catch (error) {
    console.warn('[CodePark] Using the standard project board.', error);
    return null;
  }
}

export function mountBlogSign(asset, node, group, screenMat) {
  if (!asset) return null;
  const model = asset.scene.clone();
  const get = name => model.getObjectByName('Blog_' + name);
  const screen = get('Screen');
  const title = node.title.replace(/（筹备中）$/, '');
  const words = model.children.find(obj => obj.userData.stationTitle === title);
  const caption = words && get(words.name.replace('Blog_Name', 'Caption'));
  if (!screen?.geometry?.attributes.uv || !words?.isMesh || !caption?.isMesh ||
      !words.userData.enamel || !words.userData.stripe ||
      !['Cabinet','Trim','Roof','Lantern','Chassis','Fittings','Paint','Canvas'].every(name => get(name)?.isMesh)) {
    return null;
  }
  if (title === screen.userData.title && (!node.url || screen.userData.domain !== new URL(node.url, import.meta.url).hostname)) {
    return null;
  }
  for (const obj of [...model.children]) {
    if (/^Blog_(Name|Caption)/.test(obj.name) && obj !== words && obj !== caption) obj.removeFromParent();
  }

  const paint = options => new THREE.MeshStandardMaterial({ vertexColors: true, ...options });
  // The atlas is linear, with half grey preserving each stop's base colour.
  const detail = asset.detail && get('Cabinet').userData.coachDetail ? asset.detail : null;
  const detailed = material => {
    if (detail) {
      material.map = detail;
      material.color.multiplyScalar(2);
    }
    return material;
  };
  const enamel = detailed(paint({ roughness: .89 }));
  for (const name of ['Roof', 'Trim', 'Chassis', 'Fittings']) get(name).material = enamel;
  const hardware = paint({ side: THREE.DoubleSide, roughness: .74, polygonOffset: true, polygonOffsetUnits: -1 });
  for (const name of ['Joinery', 'TravelTrim']) {
    const part = get(name);
    if (part) part.material = hardware;
  }
  // Keep the meshes shared. Only the paint and canvas colours change by stop.
  const finish = hex => detailed(new THREE.MeshStandardMaterial({
    color: '#' + hex, roughness: .86, emissive: '#' + hex, emissiveIntensity: .16
  }));
  get('Paint').material = finish(words.userData.enamel);
  get('Canvas').material = finish(words.userData.stripe);
  get('Canvas').material.vertexColors = true;
  get('Canvas').material.side = THREE.DoubleSide;
  words.material = paint({ emissive: 0x512b14, emissiveIntensity: .28 });
  get('Cabinet').material = detailed(words.material.clone());
  caption.material = paint({ emissive: 0xffc567, emissiveIntensity: .45 });
  const accent = paint({ emissive: 0xffa438, emissiveIntensity: 2.2 });
  get('Lantern').material = accent;
  screenMat.map.flipY = false;
  // 远景深度量化会让两面争夺像素，只偏移屏幕的深度值。
  screenMat.polygonOffset = true;
  screenMat.polygonOffsetUnits = -4;
  screen.material = screenMat;
  model.traverse(obj => {
    if (obj.isMesh && obj !== screen) obj.castShadow = obj.receiveShadow = true;
  });
  group.add(model);
  return accent;
}
