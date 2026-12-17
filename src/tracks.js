import * as THREE from 'three';

export const TRACK_CAPACITY = 192;
const TRACK_SAMPLE_DISTANCE = 0.22;
const TRACK_LIFETIME = 8;
const TRACK_Y = 0.028;

function makeTrackAlphaMap() {
  const size = 32;
  const data = new Uint8Array(size * size * 4);
  const smooth = (value) => {
    const t = Math.min(1, Math.max(0, value));
    return t * t * (3 - 2 * t);
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = x / (size - 1) * 2 - 1;
      const ny = y / (size - 1) * 2 - 1;
      const lateral = smooth((1 - Math.abs(nx)) / 0.28);
      const longitudinal = smooth((1 - Math.abs(ny)) / 0.35);
      const value = Math.round(255 * lateral * longitudinal);
      const index = (y * size + x) * 4;
      data[index] = value;
      data[index + 1] = value;
      data[index + 2] = value;
      data[index + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

export function createTrackPool(scene) {
  const geometry = new THREE.PlaneGeometry(1, 1);
  geometry.rotateX(-Math.PI / 2);
  const alpha = new THREE.InstancedBufferAttribute(new Float32Array(TRACK_CAPACITY), 1);
  alpha.setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('codeparkTrackAlpha', alpha);

  const material = new THREE.MeshBasicMaterial({
    color: 0x465237,
    alphaMap: makeTrackAlphaMap(),
    transparent: true,
    opacity: 0.18,
    depthTest: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float codeparkTrackAlpha;
varying float vCodeparkTrackAlpha;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vCodeparkTrackAlpha = codeparkTrackAlpha;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vCodeparkTrackAlpha;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
diffuseColor.a *= vCodeparkTrackAlpha;`);
  };
  material.customProgramCacheKey = () => 'codepark-tracks-v1';

  const mesh = new THREE.InstancedMesh(geometry, material, TRACK_CAPACITY);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5;
  const dummy = new THREE.Object3D();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);
  const entries = Array.from({ length: TRACK_CAPACITY }, () => ({
    active: false,
    life: 0,
    maxLife: TRACK_LIFETIME
  }));
  for (let i = 0; i < TRACK_CAPACITY; i++) mesh.setMatrixAt(i, hidden);
  mesh.instanceMatrix.needsUpdate = true;
  scene.add(mesh);

  let cursor = 0;
  let hasLast = false;
  let lastX = 0;
  let lastZ = 0;
  let lastHeading = 0;

  function emitPair(x, z, vehicleHeading, trackHeading, wheelOffsets, groundYAt) {
    const c = Math.cos(vehicleHeading);
    const s = Math.sin(vehicleHeading);
    for (let i = 2; i < 4; i++) {
      const [lx, lz] = wheelOffsets[i];
      const wx = x + lx * c + lz * s;
      const wz = z - lx * s + lz * c;
      const y = typeof groundYAt === 'function' ? groundYAt(wx, wz) + TRACK_Y : TRACK_Y;
      const entry = entries[cursor];
      entry.active = true;
      entry.life = TRACK_LIFETIME;
      entry.maxLife = TRACK_LIFETIME;
      dummy.position.set(wx, y, wz);
      dummy.rotation.set(0, trackHeading, 0);
      dummy.scale.set(0.18, 1, 0.36);
      dummy.updateMatrix();
      mesh.setMatrixAt(cursor, dummy.matrix);
      alpha.array[cursor] = 1;
      cursor = (cursor + 1) % TRACK_CAPACITY;
    }
    mesh.instanceMatrix.needsUpdate = true;
    alpha.needsUpdate = true;
  }

  function sample(state) {
    const { x, z, heading = 0, speed = 0, onGrass = false, wheelOffsets = [], groundYAt } = state;
    if (!onGrass || Math.abs(speed) < 0.25 || wheelOffsets.length < 4) {
      hasLast = false;
      lastX = x;
      lastZ = z;
      lastHeading = heading;
      return 0;
    }
    if (!hasLast) {
      hasLast = true;
      lastX = x;
      lastZ = z;
      lastHeading = heading;
      return 0;
    }
    const dx = x - lastX;
    const dz = z - lastZ;
    const distance = Math.hypot(dx, dz);
    if (distance > 2) {
      lastX = x;
      lastZ = z;
      lastHeading = heading;
      return 0;
    }
    const steps = Math.floor(distance / TRACK_SAMPLE_DISTANCE);
    if (steps < 1) return 0;

    const trackHeading = Math.atan2(dx, dz);
    const headingDelta = Math.atan2(
      Math.sin(heading - lastHeading), Math.cos(heading - lastHeading)
    );
    let emitted = 0;
    for (let i = 1; i < steps; i++) {
      const t = i * TRACK_SAMPLE_DISTANCE / distance;
      emitPair(
        lastX + dx * t, lastZ + dz * t,
        lastHeading + headingDelta * t, trackHeading, wheelOffsets
      );
      emitted += 2;
    }
    emitPair(x, z, heading, trackHeading, wheelOffsets, groundYAt);
    lastX = x;
    lastZ = z;
    lastHeading = heading;
    return emitted + 2;
  }

  function update(dt) {
    if (!(dt > 0)) return;
    let matrixDirty = false;
    let alphaDirty = false;
    for (let i = 0; i < TRACK_CAPACITY; i++) {
      const entry = entries[i];
      if (!entry.active) continue;
      entry.life -= dt;
      if (entry.life <= 0) {
        entry.active = false;
        entry.life = 0;
        alpha.array[i] = 0;
        mesh.setMatrixAt(i, hidden);
        matrixDirty = true;
      } else {
        alpha.array[i] = Math.pow(entry.life / entry.maxLife, 1.5);
      }
      alphaDirty = true;
    }
    if (matrixDirty) mesh.instanceMatrix.needsUpdate = true;
    if (alphaDirty) alpha.needsUpdate = true;
  }

  function reset() {
    for (let i = 0; i < TRACK_CAPACITY; i++) {
      entries[i].active = false;
      entries[i].life = 0;
      alpha.array[i] = 0;
      mesh.setMatrixAt(i, hidden);
    }
    cursor = 0;
    hasLast = false;
    lastHeading = 0;
    mesh.instanceMatrix.needsUpdate = true;
    alpha.needsUpdate = true;
  }

  function countActive() {
    let count = 0;
    for (const entry of entries) if (entry.active) count++;
    return count;
  }

  return { mesh, sample, update, reset, countActive, capacity: TRACK_CAPACITY };
}
