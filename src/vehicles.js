/* ============================================================
 * vehicles.js · 五款 Low-Poly 可切换车辆
 * ------------------------------------------------------------
 * 纯数据 + 装配函数，THREE 由调用方注入；GLTFLoader 仅在浏览器预加载时动态导入。
 *
 * 统一装配标准（所有车型严格遵守）：
 *   1. wheels 是 root 的独立子节点；GLB 可由 groundLift 补偿轮组下移，
 *      最终轮胎世界最低点仍严格落在 y = 0。
 *   2. bodyGroup 是唯一可点头 / 侧倾 / 弹跳的子组，车轮不受影响。
 *   3. taillights 为刹车亮灯用的尾灯网格数组（每辆车独立材质）。
 *   4. headlights / headMat 供夜色模式点亮前灯；真实世界坐标由 main.js 每帧
 *      注入 stylize.js 片元着色器做像素级照明，本模块不创建任何贴地光斑。
 *
 * 每款车导出 width / length / wheelOffsets / wheelRadius 与驾驶参数，
 * 换车时由 main.js 同步 2-Circle 碰撞、车底 AO 与四轮暗斑。
 * ============================================================ */

export const VEHICLES = [
  {
    id: 'classic',
    name: '经典红小车',
    desc: '均衡好开，永不过时',
    dot: '#ff7864',
    color: 0xff7864,
    width: 2.34, length: 3.7,
    wheelRadius: 0.4, wheelWidth: 0.3,
    wheelOffsets: [[1.02, 1.1], [-1.02, 1.1], [1.02, -1.1], [-1.02, -1.1]],
    aoWidth: 3.4, aoLength: 4.1,
    mass: 35, maxSpeed: 16, maxReverse: 7, accel: 22, reverseAccel: 17,
    drag: 1.0, brakeDamp: 5.5, wheelbase: 2.2, maxSteer: 0.55
  },
  {
    id: 'offroad',
    name: '硬派越野吉普',
    desc: '大轮胎高底盘，撞什么都硬气',
    dot: '#6f8f57',
    color: 0x6f8f57,
    width: 2.92, length: 4.5,
    wheelRadius: 0.62, wheelWidth: 0.42,
    wheelOffsets: [[1.22, 1.42], [-1.22, 1.42], [1.22, -1.42], [-1.22, -1.42]],
    aoWidth: 4.0, aoLength: 5.1,
    mass: 58, maxSpeed: 13, maxReverse: 6, accel: 18, reverseAccel: 15,
    drag: 1.05, brakeDamp: 6.0, wheelbase: 2.84, maxSteer: 0.5
  },
  {
    id: 'sport',
    name: '流线低趴超跑',
    desc: '极速与转向的纯粹快感',
    dot: '#2b6fe0',
    color: 0x2b6fe0,
    width: 2.64, length: 4.1,
    wheelRadius: 0.36, wheelWidth: 0.4,
    wheelOffsets: [[1.12, 1.28], [-1.12, 1.28], [1.12, -1.28], [-1.12, -1.28]],
    aoWidth: 3.7, aoLength: 4.3,
    mass: 29, maxSpeed: 24, maxReverse: 8, accel: 30, reverseAccel: 19,
    drag: 0.9, brakeDamp: 7.0, wheelbase: 2.56, maxSteer: 0.62
  },
  {
    id: 'camper',
    name: '复古露营小巴',
    desc: '带上冲浪板，慢慢兜风',
    dot: '#9fdcc4',
    color: 0x9fdcc4,
    width: 2.36, length: 4.8,
    wheelRadius: 0.44, wheelWidth: 0.32,
    wheelOffsets: [[1.02, 1.55], [-1.02, 1.55], [1.02, -1.55], [-1.02, -1.55]],
    aoWidth: 3.4, aoLength: 4.9,
    mass: 44, maxSpeed: 14, maxReverse: 6, accel: 19, reverseAccel: 16,
    drag: 1.0, brakeDamp: 5.5, wheelbase: 3.1, maxSteer: 0.52
  },
  {
    id: 'redSUV',
    name: '小红越野车',
    desc: 'Bruno Simon 参考造型 · 独立 GLB',
    dot: '#ff7864',
    color: 0xff7864,
    width: 2.34, length: 3.7,
    wheelRadius: 0.4, wheelWidth: 0.3,
    wheelOffsets: [[1.02, 1.1], [-1.02, 1.1], [1.02, -1.1], [-1.02, -1.1]],
    aoWidth: 3.4, aoLength: 4.1,
    mass: 35, maxSpeed: 16, maxReverse: 7, accel: 22, reverseAccel: 17,
    drag: 1.0, brakeDamp: 5.5, wheelbase: 2.2, maxSteer: 0.55
  }
];

export function getVehicleSpec(id) {
  return VEHICLES.find((v) => v.id === id) || VEHICLES[0];
}

export function getWeightTransferRoll(steerAngle, speed, drive) {
  const steer = Math.min(1, Math.max(-1, steerAngle / Math.max(0.01, drive.maxSteer)));
  const speedRatio = Math.min(1, Math.max(0, Math.abs(speed) / Math.max(1, drive.maxSpeed)));
  return steer * speedRatio * 0.085;
}

// 由车辆真实尺寸推导 2-Circle 碰撞：和原经典车公式完全一致，换车后不会出现
// 碰撞盒比车身大（撞空气）或比车身小（穿模）的情况。
export function collisionFromSpec(spec) {
  const halfWidth = spec.width / 2;
  const halfLength = spec.length / 2;
  const radius = Math.hypot(halfWidth, halfLength / 2) + 0.03;
  const circleOffset = Math.sqrt(Math.max(0, radius * radius - halfWidth * halfWidth));
  return { halfWidth, halfLength, radius, circleOffset };
}

/* ------------------------------------------------------------
 * 装配：THREE 由调用方注入；仅预加载时动态导入 GLTFLoader。
 * ------------------------------------------------------------ */
let redSUVTemplate = null;
let fleetTemplate = null;

export async function preloadVehicles() {
  if (redSUVTemplate && fleetTemplate) return true;
  const { GLTFLoader } = await import('../vendor/examples/jsm/loaders/GLTFLoader.js');
  const loader = new GLTFLoader();
  const results = await Promise.allSettled([
    fleetTemplate || loader.loadAsync(new URL('../assets/vehicles/meadow-cars.glb', import.meta.url).href)
      .then(({ scene }) => { fleetTemplate = scene; }),
    redSUVTemplate || loadRedSUV(loader)
  ]);
  for (const result of results) {
    if (result.status === 'rejected') console.warn('[CodePark] Vehicle asset unavailable:', result.reason);
  }
  return !!(redSUVTemplate && fleetTemplate);
}

async function loadRedSUV(loader) {
  const vehicleUrl = new URL('../assets/vehicles/car_red_suv.glb', import.meta.url).href;
  const gltf = await loader.loadAsync(vehicleUrl);
  const template = gltf.scene.getObjectByName('Car_Root');
  if (!template) throw new Error('car_red_suv.glb is missing Car_Root');
  const required = ['Car_Body', 'Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR',
    'Headlight_L', 'Headlight_R', 'Taillight_L', 'Taillight_R'];
  for (const name of required) {
    if (!template.getObjectByName(name)) throw new Error(`car_red_suv.glb is missing ${name}`);
  }
  redSUVTemplate = template;
  return true;
}

export function getRedSUVPaintRole(mesh, material = mesh.material) {
  if (!mesh.isMesh || !material || material.name !== 'M_Body') return null;
  const uv = mesh.geometry && mesh.geometry.attributes && mesh.geometry.attributes.uv;
  if (!uv || uv.itemSize !== 2 || uv.count === 0) return null;
  if (mesh.name === 'Body_Painted') return 'car-paint-body';
  if (/^Wheel_(FL|FR|RL|RR)_Hub$/.test(mesh.name)) return 'car-paint-hub';
  return null;
}

export function prepareRedSUVMaterials(root) {
  const materials = new Map();
  const cloneMaterial = (material, role) => {
    const key = `${material.uuid}:${role || 'solid'}`;
    if (!materials.has(key)) {
      const clone = material.clone();
      if (role) clone.userData.stylizeRole = role;
      else delete clone.userData.stylizeRole;
      materials.set(key, clone);
    }
    return materials.get(key);
  };
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((material) =>
        cloneMaterial(material, getRedSUVPaintRole(mesh, material)));
    } else {
      mesh.material = cloneMaterial(mesh.material, getRedSUVPaintRole(mesh));
    }
    mesh.castShadow = true;
    mesh.receiveShadow = true;
  });
  return root;
}

export function getRedSUVWheelSpinners(pivot) {
  return ['Tire', 'Hub']
    .map((part) => pivot.getObjectByName(`${pivot.name}_${part}`))
    .filter((node) => node && node.parent === pivot);
}

// Capture only the vehicle's own resources, before main.js attaches contact
// shadows. GLB instances share geometry and textures with the cached template.
function vehicleDisposer(root, ownsGeometry = false) {
  const owned = new Set();
  root.traverse(mesh => {
    if (!mesh.isMesh) return;
    if (ownsGeometry) owned.add(mesh.geometry);
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) owned.add(material);
  });
  return () => {
    for (const resource of owned) resource.dispose();
    owned.clear();
  };
}

export function buildRedSUVGLTF(template, spec) {
  const root = template.clone(true);
  prepareRedSUVMaterials(root);
  const groundLift = Number(root.userData.groundLift) || 0;
  root.position.set(0, groundLift, 0);
  root.userData.assetType = 'glb';
  const byName = (name) => root.getObjectByName(name);
  const bodyGroup = byName('Car_Body');
  const wheels = ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'].map(byName);
  const frontPivots = [byName('Wheel_FL'), byName('Wheel_FR')];
  const spinners = wheels.flatMap(getRedSUVWheelSpinners);
  const taillights = [byName('Taillight_L'), byName('Taillight_R')];
  const headlights = [byName('Headlight_L'), byName('Headlight_R')];
  const headMat = headlights[0].material;
  const tailMat = taillights[0].material;
  root.userData.headMat = headMat;
  root.userData.tailMat = tailMat;
  root.userData.headlights = headlights;
  root.userData.taillights = taillights;
  return { root, bodyGroup, wheels, frontPivots, spinners, taillights, spec, headlights, headMat, tailMat,
    dispose: vehicleDisposer(root) };
}

// The Blender kit stores each unique mesh once. Wheel pivots stay outside the
// suspension group, and lamp positions come directly from the authored lenses.
export function buildFleetVehicle(template, spec, THREE) {
  const parts = ['Body', 'Wheel', 'Head', 'Tail'].map(role => template.getObjectByName(spec.id + '_' + role));
  if (!parts.every(p => p?.isMesh && p.geometry.attributes.color)) return null;
  for (const part of parts) {
    if (!part.geometry.attributes.normal) part.geometry.computeVertexNormals();
  }
  const [shell, tire, head, tail] = parts;
  const root = new THREE.Group();
  root.userData.assetType = 'glb';
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);
  const enamel = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true });
  const headMat = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xffd789 });
  const tailMat = new THREE.MeshStandardMaterial({ vertexColors: true, emissive: 0xc62d13 });
  function mount(part, material, parent) {
    const mesh = new THREE.Mesh(part.geometry, material);
    mesh.name = part.name;
    mesh.castShadow = mesh.receiveShadow = material === enamel;
    parent.add(mesh);
    return mesh;
  }
  mount(shell, enamel, bodyGroup);
  const spinners = [];
  const wheels = spec.wheelOffsets.map(([x, z]) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, spec.wheelRadius, z);
    root.add(pivot);
    spinners.push(mount(tire, enamel, pivot));
    return pivot;
  });
  const pair = (part, material) => [1, -1].map(side => {
    const lamp = mount(part, material, bodyGroup);
    lamp.position.copy(part.position);
    lamp.position.x *= side;
    return lamp;
  });
  const headlights = pair(head, headMat);
  const taillights = pair(tail, tailMat);
  Object.assign(root.userData, { headMat, tailMat, headlights, taillights });
  return { root, bodyGroup, wheels, frontPivots: wheels.slice(0, 2), spinners,
    headlights, taillights, spec, headMat, tailMat,
    dispose: vehicleDisposer(root) };
}

export function buildVehicle(spec, THREE) {
  if (spec.id === 'redSUV' && redSUVTemplate) return buildRedSUVGLTF(redSUVTemplate, spec);
  if (fleetTemplate && spec.id !== 'redSUV') {
    const model = buildFleetVehicle(fleetTemplate, spec, THREE);
    if (model) return model;
  }
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const mat = (color, extra = {}) =>
    new THREE.MeshStandardMaterial({
      color, roughness: 0.6, metalness: 0.05, flatShading: true, ...extra
    });

  function box(w, h, d, material, x, y, z, parent = bodyGroup) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  function cylinder(r, h, material, x, y, z, axis = 'y', parent = bodyGroup, seg = 12) {
    const geo = new THREE.CylinderGeometry(r, r, h, seg);
    if (axis === 'x') geo.rotateZ(Math.PI / 2);
    if (axis === 'z') geo.rotateX(Math.PI / 2);
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  const glassMat = mat(0x37474f, { roughness: 0.25, metalness: 0.15 });
  const tireMat = mat(0x2d353c, { roughness: 0.95 });
  const rimMat = mat(0xeef3f5, { roughness: 0.35, metalness: 0.35 });
  // P1 HDR：emissiveIntensity 直接决定 >1.0 的辉光余量（受光部分已在 stylize 里封顶 0.98）
  const headMat = mat(0xfff6c4, { emissive: 0xffd76a, emissiveIntensity: 2.4, roughness: 0.3 });
  // 每辆车独立的尾灯材质：切换时可单独调亮，不会串到别的车
  const tailMat = mat(0xff5252, { emissive: 0xff3b3b, emissiveIntensity: 0.55 });
  const taillights = [];
  const headlights = [];

  function addTail(x, y, z, w = 0.28, h = 0.14, d = 0.06) {
    taillights.push(box(w, h, d, tailMat, x, y, z));
  }

  function addHead(x, y, z, r = 0.17) {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(r, 8, 6), headMat);
    lamp.position.set(x, y, z);
    lamp.castShadow = true;
    bodyGroup.add(lamp);
    headlights.push(lamp);
    return lamp;
  }

  if (spec.id === 'offroad') {
    // 硬派越野：高底盘 + 方正军绿车身 + 防滚架 / 行李架 + 尾门备胎 + 粗保险杠
    const paint = mat(0x6f8f57);
    const dark = mat(0x333b3f, { roughness: 0.9 });
    const steel = mat(0x59636a, { roughness: 0.55, metalness: 0.35 });
    box(2.3, 0.72, 4.0, paint, 0, 1.14, 0);
    box(2.02, 0.82, 2.0, paint, 0, 1.88, -0.28);
    box(1.86, 0.48, 0.06, glassMat, 0, 1.92, 0.74);
    box(1.86, 0.44, 0.06, glassMat, 0, 1.9, -1.3);
    for (const x of [-1.02, 1.02]) box(0.06, 0.42, 1.72, glassMat, x, 1.9, -0.28);
    // 防滚架：四根立柱 + 顶部横梁
    for (const x of [-0.94, 0.94]) {
      for (const z of [-1.22, 0.66]) box(0.1, 0.82, 0.1, dark, x, 2.36, z);
    }
    for (const z of [-1.22, 0.66]) box(2.0, 0.1, 0.1, dark, 0, 2.76, z);
    // 车顶行李架
    for (const x of [-0.72, 0.72]) box(0.11, 0.1, 2.1, steel, x, 2.86, -0.28);
    for (const z of [-1.1, -0.3, 0.5]) box(1.55, 0.08, 0.1, steel, 0, 2.86, z);
    // 保险杠 + 尾门备胎
    box(2.56, 0.26, 0.34, steel, 0, 0.98, 2.08);
    box(2.56, 0.26, 0.34, steel, 0, 0.98, -2.08);
    cylinder(0.56, 0.22, tireMat, 0, 1.52, -2.26, 'z');
    cylinder(0.22, 0.24, rimMat, 0, 1.52, -2.34, 'z');
    for (const x of [-0.78, 0.78]) {
      addHead(x, 1.26, 2.03, 0.17);
      addTail(x, 1.32, -2.03, 0.3, 0.16, 0.08);
    }
  } else if (spec.id === 'sport') {
    // 低趴超跑：扁平宽体 + 白色双拉花 + 尾翼 + 宽胎
    const paint = mat(0x2b6fe0, { roughness: 0.32, metalness: 0.25 });
    const carbon = mat(0x252c33, { roughness: 0.45, metalness: 0.2 });
    const stripe = mat(0xffffff, { roughness: 0.4 });
    box(2.4, 0.44, 4.0, paint, 0, 0.62, 0);
    box(1.72, 0.4, 1.72, paint, 0, 1.02, -0.2);
    box(1.62, 0.34, 0.06, glassMat, 0, 1.04, 0.68);
    box(1.6, 0.3, 0.06, glassMat, 0, 1.04, -1.08);
    for (const x of [-0.87, 0.87]) box(0.06, 0.3, 1.2, glassMat, x, 1.04, -0.2);
    // 双条赛车拉花：引擎盖 + 车顶
    for (const x of [-0.3, 0.3]) {
      box(0.16, 0.02, 1.3, stripe, x, 0.85, 1.24);
      box(0.14, 0.02, 1.5, stripe, x, 1.23, -0.2);
    }
    // 尾翼
    for (const x of [-0.62, 0.62]) box(0.09, 0.34, 0.1, carbon, x, 1.12, -1.78);
    box(2.0, 0.08, 0.44, carbon, 0, 1.3, -1.78);
    for (const x of [-0.88, 0.88]) {
      headlights.push(box(0.36, 0.1, 0.08, headMat, x, 0.72, 2.02));
      addTail(x, 0.76, -2.02, 0.42, 0.1, 0.08);
    }
  } else if (spec.id === 'camper') {
    // 露营小巴：薄荷绿 + 奶油白双色、大挡风玻璃、车顶冲浪板
    const paint = mat(0x9fdcc4);
    const cream = mat(0xfff3df);
    const board = mat(0xff8f7a, { roughness: 0.45 });
    box(2.12, 1.16, 4.4, paint, 0, 1.22, 0);
    box(2.18, 0.26, 4.34, cream, 0, 1.94, 0);
    box(1.88, 0.62, 0.07, glassMat, 0, 1.52, 2.23);
    box(1.88, 0.5, 0.07, glassMat, 0, 1.52, -2.23);
    for (const x of [-1.075, 1.075]) {
      box(0.07, 0.48, 1.5, glassMat, x, 1.54, 0.5);
      box(0.07, 0.44, 1.2, glassMat, x, 1.54, -1.1);
    }
    // 车顶冲浪板 + 白色中线条
    const surf = box(0.6, 0.11, 3.1, board, 0.1, 2.14, 0.15);
    surf.rotation.y = 0.1;
    box(0.08, 0.02, 2.7, cream, 0.1, 2.205, 0.15).rotation.y = 0.1;
    box(2.26, 0.18, 0.26, cream, 0, 0.76, 2.28);
    for (const x of [-0.78, 0.78]) {
      addHead(x, 0.99, 2.25, 0.15);
      addTail(x, 1.0, -2.25, 0.26, 0.18, 0.08);
    }
  } else {
    // 经典红小车：原有造型，均衡好开
    const bodyMat = mat(0xff7864);
    const roofMat = mat(0xfff4e6);
    box(2.0, 0.55, 3.4, bodyMat, 0, 0.72, 0);
    box(1.86, 0.18, 1.05, bodyMat, 0, 1.02, 1.12);
    box(1.62, 0.62, 1.55, roofMat, 0, 1.3, -0.34);
    box(1.42, 0.42, 0.06, glassMat, 0, 1.34, 0.45);
    box(1.42, 0.4, 0.06, glassMat, 0, 1.33, -1.13);
    box(0.06, 0.4, 1.22, glassMat, 0.82, 1.34, -0.34);
    box(0.06, 0.4, 1.22, glassMat, -0.82, 1.34, -0.34);
    for (const x of [-0.62, 0.62]) {
      addHead(x, 0.84, 1.7, 0.15);
      addTail(x, 0.86, -1.72);
    }
  }

  // P3 夜色照明彻底改由 stylize.js 片元着色器按 headlights[] 的真实世界坐标实时计算。
  // 这里不再创建任何贴地 PlaneGeometry / 空气光片：零穿模、零硬边、零额外 draw call。
  // 只保留上面两颗真实灯罩 Mesh，main.js 每帧把它们的世界坐标注入 shader。
  // 车灯 L 键开关：材质与网格引用集中挂到 root.userData，换车后由 main.js 一处同步，
  // 每辆车独占自己的 headMat / tailMat，开关不会串到别的车。零几何、零 import 变化。
  root.userData.headMat = headMat;
  root.userData.tailMat = tailMat;
  root.userData.headlights = headlights;
  root.userData.taillights = taillights;

  // 统一车轮装配：pivot.y = wheelRadius → 轮胎最低点严格 y=0
  const r = spec.wheelRadius;
  const wheelGeo = new THREE.CylinderGeometry(r, r, spec.wheelWidth, 12);
  wheelGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(r * 0.42, r * 0.42, spec.wheelWidth + 0.02, 10);
  hubGeo.rotateZ(Math.PI / 2);
  const wheels = [];
  const frontPivots = [];
  const spinners = [];
  spec.wheelOffsets.forEach(([x, z]) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, r, z);
    root.add(pivot);
    wheels.push(pivot);
    const wheel = new THREE.Mesh(wheelGeo, tireMat);
    wheel.castShadow = true;
    pivot.add(wheel);
    const hub = new THREE.Mesh(hubGeo, rimMat);
    hub.castShadow = true;
    pivot.add(hub);
    spinners.push(wheel, hub);
    if (z > 0) frontPivots.push(pivot);
  });

  return {
    root, bodyGroup, wheels, frontPivots, spinners, taillights, spec,
    headlights, headMat, dispose: vehicleDisposer(root, true)
  };
}
