import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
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

const vehicles = await import('../vehicles.js');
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
check('main applies GLB root lift and compensates contact shadows',
  /car\.position\.y = car\.userData\.groundLift \|\| 0/.test(mainSrc) &&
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

const summary = `\n===== ${pass} PASS / ${fail} FAIL =====`;
console.log(lines.concat(summary).join('\n') + '\n');
if (fail > 0) process.exitCode = 1;
