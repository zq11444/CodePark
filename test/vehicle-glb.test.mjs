import * as THREE from '../vendor/three.module.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, 'src', name), 'utf8');
let pass = 0;
let fail = 0;
const lines = [];
function check(name, condition) {
  if (condition) { pass++; lines.push(`PASS  ${name}`); }
  else { fail++; lines.push(`FAIL  ${name}`); }
}

const glbPath = path.join(root, 'assets', 'vehicles', 'car_red_suv.glb');
const glb = fs.readFileSync(glbPath);
check('redSUV GLB is a glTF 2.0 binary', glb.toString('ascii', 0, 4) === 'glTF' && glb.readUInt32LE(4) === 2);
const jsonLength = glb.readUInt32LE(12);
const asset = JSON.parse(glb.toString('utf8', 20, 20 + jsonLength));
const nodes = asset.nodes || [];
const names = nodes.map((node) => node.name);
const carRoot = nodes[names.indexOf('Car_Root')];
check('Car_Root has body and four direct wheel pivots',
  carRoot && new Set(carRoot.children.map((index) => names[index])).size === 5 &&
  ['Car_Body', 'Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR']
    .every((name) => carRoot.children.includes(names.indexOf(name))));
const expectedOffsets = [[1.02, 0.28, 1.1], [-1.02, 0.28, 1.1], [1.02, 0.28, -1.1], [-1.02, 0.28, -1.1]];
check('GLB wheel pivots include the 0.12m drop and classic offsets',
  ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'].every((name, index) => {
    const translation = nodes[names.indexOf(name)].translation;
    return translation && translation.every((value, axis) => Math.abs(value - expectedOffsets[index][axis]) < 1e-5);
  }));
check('taillights use independent emissive material',
  asset.materials.some((material) => material.name === 'M_Taillight' &&
    material.extensions?.KHR_materials_emissive_strength?.emissiveStrength === 1.5));
check('GLB has no camera, light or Draco dependency',
  !asset.cameras && !asset.extensionsUsed?.includes('KHR_lights_punctual') &&
  !asset.extensionsUsed?.includes('KHR_draco_mesh_compression'));
check('r160 GLTFLoader and BufferGeometryUtils are vendored',
  fs.existsSync(path.join(root, 'vendor', 'examples', 'jsm', 'loaders', 'GLTFLoader.js')) &&
  fs.existsSync(path.join(root, 'vendor', 'examples', 'jsm', 'utils', 'BufferGeometryUtils.js')));

const vehicles = await import('../src/vehicles.js');
check('vehicles.js exports preloadVehicles', typeof vehicles.preloadVehicles === 'function');
const vehicleSrc = read('vehicles.js');
const mainSrc = read('main.js');
check('redSUV GLB is preloaded before initial vehicle assembly',
  /await preloadVehicles\(\)/.test(mainSrc) &&
  mainSrc.indexOf('await preloadVehicles()') < mainSrc.indexOf('let vehicle = buildVehicle'));
check('GLB vehicles clone their hierarchy and per-instance materials',
  /clone\(true\)/.test(vehicleSrc) && /material\.clone\(\)/.test(vehicleSrc));
check('loaded GLB and procedural vehicles expose a runtime asset marker',
  /assetType\s*=\s*'glb'/.test(vehicleSrc) && /dataset\.vehicleAsset/.test(mainSrc));
check('GLB declares a 0.12m wheel drop and matching root lift',
  carRoot.extras?.wheelDrop === 0.12 && carRoot.extras?.groundLift === 0.12);
check('main applies terrain height plus GLB root lift and compensates contact shadows',
  /pose\.average \+ \(car\.userData\.groundLift \|\| 0\)/.test(mainSrc) &&
  /patch\.position\.y -= groundLift/.test(mainSrc) &&
  /carAO\.position\.y -= groundLift/.test(mainSrc));
check('redSUV is the fifth vehicle and classic stays first',
  vehicles.VEHICLES.length === 5 && vehicles.VEHICLES[0].id === 'classic' &&
  vehicles.VEHICLES[4].id === 'redSUV');
check('only redSUV uses the cached GLB template',
  /spec\.id === 'redSUV' && redSUVTemplate/.test(vehicleSrc) &&
  !/spec\.id === 'classic' && \w+Template/.test(vehicleSrc));
check('existing switchVehicle remains synchronous',
  /function switchVehicle\(id\)/.test(mainSrc) && !/async function switchVehicle/.test(mainSrc));

const canPreparePaint = typeof vehicles.getRedSUVPaintRole === 'function' &&
  typeof vehicles.prepareRedSUVMaterials === 'function';
check('redSUV exposes real material-role preparation helpers', canPreparePaint);
if (canPreparePaint) {
  const source = new THREE.MeshStandardMaterial({ color: 0xff7864 });
  source.name = 'M_Body';
  const root = new THREE.Group();
  const body = new THREE.Mesh(new THREE.PlaneGeometry(), source);
  body.name = 'Body_Painted';
  const hub = new THREE.Mesh(new THREE.PlaneGeometry(), source);
  hub.name = 'Wheel_FL_Hub';
  const tireMaterial = new THREE.MeshStandardMaterial({ color: 0x24282a });
  tireMaterial.name = 'M_Tire';
  const tire = new THREE.Mesh(new THREE.PlaneGeometry(), tireMaterial);
  tire.name = 'Wheel_FL_Tire';
  root.add(body, hub, tire);
  vehicles.prepareRedSUVMaterials(root);
  check('UV-equipped body and hub receive distinct paint roles',
    body.material.userData.stylizeRole === 'car-paint-body' &&
    hub.material.userData.stylizeRole === 'car-paint-hub');
  check('paint roles clone shared source materials independently',
    body.material !== hub.material && body.material !== source && hub.material !== source &&
    source.userData.stylizeRole === undefined);
  check('non-paint vehicle materials keep their original role',
    tire.material.name === 'M_Tire' && tire.material.userData.stylizeRole === undefined);

  const oldRoot = new THREE.Group();
  const oldGeometry = new THREE.PlaneGeometry();
  oldGeometry.deleteAttribute('uv');
  const oldBody = new THREE.Mesh(oldGeometry, source);
  oldBody.name = 'Body_Painted';
  oldRoot.add(oldBody);
  vehicles.prepareRedSUVMaterials(oldRoot);
  check('old GLB without UV0 stays on the solid material path',
    vehicles.getRedSUVPaintRole(oldBody) === null &&
    oldBody.material.userData.stylizeRole === undefined);
} else {
  check('UV-equipped body and hub receive distinct paint roles', false);
  check('paint roles clone shared source materials independently', false);
  check('non-paint vehicle materials keep their original role', false);
  check('old GLB without UV0 stays on the solid material path', false);
}

const bodyPaintedNode = nodes[names.indexOf('Body_Painted')];
const bodyPaintedPrimitives = bodyPaintedNode && asset.meshes[bodyPaintedNode.mesh].primitives;
check('formal GLB provides Body_Painted TEXCOORD_0',
  !!bodyPaintedPrimitives && bodyPaintedPrimitives.every((primitive) =>
    primitive.attributes.TEXCOORD_0 !== undefined));
const bodyGroupNode = nodes[names.indexOf('Car_Body')];
const archNames = ['WheelArch_FL', 'WheelArch_FR', 'WheelArch_RL', 'WheelArch_RR'];
check('formal GLB keeps two named rotating wheel nodes and static body arches',
  ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'].every((name) => {
    const node = nodes[names.indexOf(name)];
    const children = node.children.map((index) => names[index]);
    return children.length === 2 && children.includes(`${name}_Tire`) && children.includes(`${name}_Hub`);
  }) && archNames.every((name) => bodyGroupNode.children.includes(names.indexOf(name))));
const canSpinTireGroup = typeof vehicles.getRedSUVWheelSpinners === 'function';
if (canSpinTireGroup) {
  const pivot = new THREE.Group();
  pivot.name = 'Wheel_FL';
  const tire = new THREE.Group();
  tire.name = 'Wheel_FL_Tire';
  tire.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  tire.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial()));
  const hub = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  hub.name = 'Wheel_FL_Hub';
  const arch = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  arch.name = 'WheelArch_FL';
  pivot.add(tire, hub, arch);
  const spinners = vehicles.getRedSUVWheelSpinners(pivot);
  check('GLB adapter rotates named tire groups and hubs but never wheel arches',
    spinners.length === 2 && spinners.includes(tire) && spinners.includes(hub) &&
    !spinners.includes(arch));
} else {
  check('GLB adapter rotates named tire groups and hubs but never wheel arches', false);
}

const canTransferWeight = typeof vehicles.getWeightTransferRoll === 'function';
check('vehicle module exposes restrained weight-transfer roll', canTransferWeight);
if (canTransferWeight) {
  const drive = { maxSpeed: 16, maxSteer: 0.55 };
  check('weight transfer is zero at rest and bounded at full input',
    vehicles.getWeightTransferRoll(0.55, 0, drive) === 0 &&
    Math.abs(vehicles.getWeightTransferRoll(0.55, 16, drive) - 0.085) < 1e-12 &&
    Math.abs(vehicles.getWeightTransferRoll(1, 30, drive) - 0.085) < 1e-12);
  check('left and right steering produce opposite restrained roll',
    Math.abs(vehicles.getWeightTransferRoll(0.275, 8, drive) - 0.02125) < 1e-12 &&
    Math.abs(vehicles.getWeightTransferRoll(-0.275, 8, drive) + 0.02125) < 1e-12);
} else {
  check('weight transfer is zero at rest and bounded at full input', false);
  check('left and right steering produce opposite restrained roll', false);
}

const summary = `\n===== ${pass} PASS / ${fail} FAIL =====`;
console.log(lines.concat(summary).join('\n') + '\n');
if (fail > 0) process.exitCode = 1;
