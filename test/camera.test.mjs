let pass = 0;
let fail = 0;
const lines = [];
function check(name, condition) {
  if (condition) { pass++; lines.push(`PASS  ${name}`); }
  else { fail++; lines.push(`FAIL  ${name}`); }
}

let camera;
try {
  camera = await import('../src/camera.js');
} catch {
  camera = null;
}

check('camera preset module is available', !!camera);
if (!camera) {
  check('driving preset matches the active camera configuration', false);
  check('driving FOV stays coordinated at speed', false);
  check('showcase blend removes the speed FOV boost', false);
  check('FOV damping is frame-rate independent', false);
} else {
  const { CAMERA_PRESETS, getCameraFovTarget, dampCameraFov } = camera;
  const driving = CAMERA_PRESETS.driving;
  check('driving preset matches the active camera configuration',
    driving.fov === 40 && driving.speedFovBoost === 4 &&
    driving.lookHeight === 3.35 &&
    driving.offset.every((value, index) => value === [0, 5.65, -16.5][index]) &&
    Object.keys(CAMERA_PRESETS).length === 1);
  const restingFov = getCameraFovTarget(0, 0);
  const speedFov = getCameraFovTarget(1, 0);
  check('driving FOV stays coordinated at speed',
    restingFov === 40 && speedFov === 44 && speedFov - restingFov === 4);
  check('showcase blend removes the speed FOV boost',
    getCameraFovTarget(1, 1) === 40 &&
    getCameraFovTarget(1, 0.5) === 42);
  const dt = 1 / 60;
  const expected = 40 + (44 - 40) * (1 - Math.exp(-3.2 * dt));
  check('FOV damping is frame-rate independent',
    Math.abs(dampCameraFov(40, 44, dt) - expected) < 1e-12 &&
    dampCameraFov(40, 44, 0) === 40);
}

const summary = `\n===== ${pass} PASS / ${fail} FAIL =====`;
console.log(lines.concat(summary).join('\n') + '\n');
if (fail > 0) process.exitCode = 1;
