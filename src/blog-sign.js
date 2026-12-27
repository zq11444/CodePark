import * as THREE from 'three';
import { GLTFLoader } from '../vendor/examples/jsm/loaders/GLTFLoader.js';

export async function loadBlogSign() {
  const base = new URL('../assets/environment/', import.meta.url);
  try {
    const [{ scene }, wood] = await Promise.all([
      new GLTFLoader().loadAsync(new URL('codepark-blog.glb', base).href),
      new THREE.TextureLoader().loadAsync(new URL('wood_table_diff_1k.jpg', base).href).catch(() => null)
    ]);
    if (wood) {
      wood.wrapS = wood.wrapT = THREE.RepeatWrapping;
      wood.colorSpace = THREE.SRGBColorSpace;
      wood.flipY = false;
      wood.anisotropy = 4;
    }
    return { scene, wood };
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
      !['Cabinet','Timber','Roof','Title','Lantern','Stones','Garden'].every(name => get(name)?.isMesh)) {
    return null;
  }
  if (title === screen.userData.title && (!node.url || screen.userData.domain !== new URL(node.url, import.meta.url).hostname)) {
    return null;
  }
  for (const obj of [...model.children]) {
    if (/^Blog_(Name|Caption)/.test(obj.name) && obj !== words && obj !== caption) obj.removeFromParent();
  }

  const paint = options => new THREE.MeshStandardMaterial({ vertexColors: true, ...options });
  const enamel = paint({ roughness: .67 });
  for (const name of ['Roof', 'Stones']) get(name).material = enamel;
  const timber = paint({ map: asset.wood, color: asset.wood ? 0xffffff : 0xb77e4d });
  if (asset.wood) timber.color.multiplyScalar(1.6);
  get('Timber').material = timber;
  get('Garden').material = paint({ side: THREE.DoubleSide });
  get('Title').material = paint({ emissive: 0xffc567, emissiveIntensity: .45 });
  get('Cabinet').material = paint({ emissive: 0x512b14, emissiveIntensity: .28 });
  words.material = get('Cabinet').material;
  caption.material = get('Title').material;
  const accent = paint({ emissive: 0xffa438, emissiveIntensity: 2.2 });
  get('Lantern').material = accent;
  screenMat.map.flipY = false;
  // 画面离背板仅 6.5 mm。远景深度量化会让两面争夺像素，只偏移屏幕的深度值。
  screenMat.polygonOffset = true;
  screenMat.polygonOffsetUnits = -4;
  screen.material = screenMat;
  model.traverse(obj => {
    if (obj.isMesh && obj !== screen) obj.castShadow = obj.receiveShadow = true;
  });
  group.add(model);
  return accent;
}
