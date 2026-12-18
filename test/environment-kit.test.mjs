import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (name) => fs.readFileSync(path.join(root, 'src', name), 'utf8');
let pass = 0;
let fail = 0;
const lines = [];
function check(name, condition) {
  if (condition) { pass++; lines.push(`PASS  ${name}`); }
  else { fail++; lines.push(`FAIL  ${name}`); }
}

const glbPath = path.join(root, 'assets', 'environment', 'forest-kit.glb');
const manifestPath = path.join(root, 'assets', 'environment', 'forest-kit.json');
const glbExists = fs.existsSync(glbPath);
const manifestExists = fs.existsSync(manifestPath);
check('runtime environment kit GLB and manifest exist', glbExists && manifestExists);

let glb = null;
let manifest = null;
if (glbExists && manifestExists) {
  const buffer = fs.readFileSync(glbPath);
  const jsonLength = buffer.readUInt32LE(12);
  glb = {
    buffer,
    json: JSON.parse(buffer.toString('utf8', 20, 20 + jsonLength)),
    binStart: 28 + jsonLength
  };
  manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
}

const expected = {
  Pine: 3,
  Grass: 3,
  Rock: 4,
  Branch: 3
};
let names = [];
let primitives = [];
if (glb) {
  names = (glb.json.nodes || []).map((node) => node.name);
  primitives = (glb.json.meshes || []).flatMap((mesh) => mesh.primitives || []);
}

check('kit is a valid glTF 2.0 binary with the 13 expected named nodes',
  !!glb && glb.json.asset?.version === '2.0' &&
  names.filter((name) => name.startsWith('Pine_')).length === expected.Pine &&
  names.filter((name) => name.startsWith('Grass_')).length === expected.Grass &&
  names.filter((name) => name.startsWith('Rock_')).length === expected.Rock &&
  names.filter((name) => name.startsWith('Branch_')).length === expected.Branch &&
  names.length === 13);
check('every primitive carries position, normal and baked vertex colours',
  primitives.length === 13 && primitives.every((primitive) =>
    primitive.attributes?.POSITION !== undefined &&
    primitive.attributes?.NORMAL !== undefined &&
    primitive.attributes?.COLOR_0 !== undefined));
check('kit uses one vertex-colour material and no image textures',
  (glb?.json.materials || []).length === 1 &&
  glb.json.materials[0].name === 'CP_VertexColor' &&
  (glb.json.images || []).length === 0 && (glb.json.textures || []).length === 0 &&
  (glb.json.extensionsUsed || []).length === 0);
check('kit does not carry cameras, animations or lights',
  (glb?.json.cameras || []).length === 0 && (glb?.json.animations || []).length === 0 &&
  !(glb?.json.extensionsUsed || []).includes('KHR_lights_punctual'));

function boundsForNode(name) {
  const node = glb.json.nodes.find((entry) => entry.name === name);
  if (!node) return null;
  const mesh = glb.json.meshes[node.mesh];
  const accessor = glb.json.accessors[mesh.primitives[0].attributes.POSITION];
  return { min: accessor.min, max: accessor.max };
}
if (glb) {
  const pineBoxes = ['Pine_A', 'Pine_B', 'Pine_C'].map(boundsForNode);
  const grassBoxes = ['Grass_A', 'Grass_B', 'Grass_C'].map(boundsForNode);
  const groundBoxes = ['Rock_A', 'Rock_B', 'Rock_C', 'Rock_D', 'Branch_A', 'Branch_B', 'Branch_C'].map(boundsForNode);
  check('pines are normalized to 4m tall with base at y=0',
    pineBoxes.every((box) => box && Math.abs(box.min[1]) < 1e-4 && Math.abs(box.max[1] - 4) < 1e-3));
  check('grass blades are normalized to 0.55m tall with base at y=0',
    grassBoxes.every((box) => box && Math.abs(box.min[1]) < 1e-4 && Math.abs(box.max[1] - 0.55) < 1e-3));
  check('rocks and fallen branches have base at y=0 and a 1m major dimension',
    groundBoxes.every((box) => {
      if (!box) return false;
      const size = box.max.map((value, axis) => value - box.min[axis]);
      return Math.abs(box.min[1]) < 1e-4 && Math.abs(Math.max(...size) - 1) < 1e-3;
    }));
  check('tree budget stays lightweight (572 triangles per pine)',
    ['Pine_A', 'Pine_B', 'Pine_C'].every((name) => {
      const node = glb.json.nodes.find((entry) => entry.name === name);
      const prim = glb.json.meshes[node.mesh].primitives[0];
      const count = glb.json.accessors[prim.indices].count / 3;
      return count === 572;
    }));
}

check('manifest records source provenance and asset metadata',
  !!manifest && manifest.sourceBlend === 'resources/terrain/forest-pond.blend' &&
  /Uncle\.Ami/.test(manifest.sourceAuthor) && manifest.assets?.Pine_A?.sourceObjects?.includes('Pine1.001') &&
  manifest.assets?.Grass_A?.sourceObjects?.includes('Grass.B1') &&
  manifest.assets?.Rock_D?.sourceObjects?.includes('rock.009') &&
  manifest.assets?.Branch_A?.sourceObjects?.includes('Vert.002'));
check('extraction documentation is checked in beside the kit',
  fs.existsSync(path.join(root, 'assets', 'environment', 'SOURCE.md')) &&
  fs.existsSync(path.join(root, 'tools', 'extract_forest_kit.py')));

const mainSrc = read('main.js');
const envSrc = read('env.js');
const assetsSrc = read('environment-assets.js');
check('main preloads the environment kit before building the world',
  /await preloadEnvironmentKit\(\);/.test(mainSrc) &&
  mainSrc.indexOf('await preloadEnvironmentKit()') < mainSrc.indexOf('buildEnvironment(worldCtx)'));
check('runtime prefers kit trees, grass, rocks and branches with procedural fallback',
  /getEnvironmentKit/.test(envSrc) && /readEnvironmentKit\(\)/.test(envSrc) &&
  /kit\.pines/.test(envSrc) && /kitGrass/.test(envSrc) && /kitRocks/.test(envSrc) &&
  /buildDeadwood\(\)/.test(envSrc) && /function syncKitTreeInstance/.test(envSrc));
check('environment asset loader keeps the GLB URL and graceful failure path',
  /forest-kit\.glb/.test(assetsSrc) && /forest kit unavailable/.test(assetsSrc) &&
  /loadedKit = null/.test(assetsSrc));

const summary = `\n===== ${pass} PASS / ${fail} FAIL =====`;
console.log(lines.concat(summary).join('\n') + '\n');
if (fail > 0) process.exitCode = 1;
