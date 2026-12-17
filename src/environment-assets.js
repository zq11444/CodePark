import * as THREE from 'three';

/* ============================================================
 * environment-assets.js · Forest Pond 环境资产包
 * ------------------------------------------------------------
 * 从 resources/terrain/forest-pond.blend 中抽取并烘焙的运行时套件：
 * 3 棵松树、3 种草、4 种岩石、3 种枯枝，统一为单材质顶点色 GLB。
 * 若文件缺失或加载失败，env.js 会自动回退到原有程序化建模。
 * ============================================================ */
const KIT_URL = new URL('../assets/environment/forest-kit.glb', import.meta.url).href;
let loadedKit = null;
let loadingPromise = null;

export async function preloadEnvironmentKit(url = KIT_URL) {
  if (loadedKit) return loadedKit;
  if (!loadingPromise) {
    loadingPromise = (async () => {
      try {
        const { GLTFLoader } = await import('../vendor/examples/jsm/loaders/GLTFLoader.js');
        const gltf = await new GLTFLoader().loadAsync(url);
        const groups = { pines: [], grass: [], rocks: [], branches: [] };
        gltf.scene.traverse((object) => {
          if (!object.isMesh) return;
          const name = object.name || '';
          if (name.startsWith('Pine_')) groups.pines.push(object);
          else if (name.startsWith('Grass_')) groups.grass.push(object);
          else if (name.startsWith('Rock_')) groups.rocks.push(object);
          else if (name.startsWith('Branch_')) groups.branches.push(object);
        });
        for (const list of Object.values(groups)) {
          list.sort((a, b) => a.name.localeCompare(b.name));
        }
        if (!groups.pines.length || !groups.grass.length || !groups.rocks.length || !groups.branches.length) {
          throw new Error('forest-kit.glb is missing one or more asset groups');
        }
        loadedKit = {
          url,
          pines: groups.pines,
          grass: groups.grass,
          rocks: groups.rocks,
          branches: groups.branches
        };
        return loadedKit;
      } catch (error) {
        console.warn('[CodePark] forest kit unavailable, keeping procedural nature:', error);
        loadedKit = null;
        // 允许下一次调用重试（例如首次加载时网络瞬断）。
        loadingPromise = null;
        return null;
      }
    })();
  }
  return loadingPromise;
}

export function getEnvironmentKit() {
  return loadedKit;
}

export function createKitMaterial({ wind = false, roughness = 0.94 } = {}) {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness,
    metalness: 0,
    vertexColors: true,
    flatShading: true,
    side: wind ? THREE.DoubleSide : THREE.FrontSide
  });
}
