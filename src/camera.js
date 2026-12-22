export const CAMERA_PRESETS = Object.freeze({
  driving: Object.freeze({
    fov: 40,
    offset: Object.freeze([0, 5.65, -16.5]),
    lookHeight: 3.35,
    speedFovBoost: 4
  })
});

const clamp01 = (value) => Math.min(1, Math.max(0, value));

export function getCameraFovTarget(speedRatio, showcaseBlend, preset = CAMERA_PRESETS.driving) {
  return preset.fov + preset.speedFovBoost * clamp01(speedRatio) * (1 - clamp01(showcaseBlend));
}

export function dampCameraFov(current, target, dt) {
  if (!(dt > 0)) return current;
  return current + (target - current) * (1 - Math.exp(-3.2 * dt));
}
