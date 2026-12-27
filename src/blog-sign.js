import * as THREE from 'three';
import { GLTFLoader } from '../vendor/examples/jsm/loaders/GLTFLoader.js';

export async function loadBlogSign() {
  const base = new URL('../assets/environment/', import.meta.url);
  try {
    const { scene } = await new GLTFLoader().loadAsync(new URL('codepark-blog.glb', base).href);
    return { scene };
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
  const enamel = paint({ roughness: .89 });
  for (const name of ['Roof', 'Trim', 'Chassis', 'Fittings']) get(name).material = enamel;
  // Keep the meshes shared. Only the paint and canvas colours change by stop.
  const finish = hex => new THREE.MeshStandardMaterial({
    color: '#' + hex, roughness: .86, emissive: '#' + hex, emissiveIntensity: .16
  });
  get('Paint').material = finish(words.userData.enamel);
  get('Canvas').material = finish(words.userData.stripe);
  get('Canvas').material.vertexColors = true;
  get('Canvas').material.side = THREE.DoubleSide;
  get('Cabinet').material = paint({ emissive: 0x512b14, emissiveIntensity: .28 });
  words.material = get('Cabinet').material;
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
