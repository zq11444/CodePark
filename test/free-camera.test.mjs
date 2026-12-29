import test from 'node:test';
import assert from 'node:assert/strict';
import { FREE_CAMERA_CONFIG, FreeCameraController, directionFromQuaternion, horizontalMove, verticalMove } from '../src/free-camera.js';

function fakeCamera() {
  const pos = { x: 0, y: 8, z: 10, set(x, y, z) { this.x = x; this.y = y; this.z = z; } };
  return {
    position: pos, fov: 40, quaternion: { x: 0, y: 0, z: 0, w: 1 }, lookedAt: null, viewCleared: false,
    lookAt(x, y, z) { this.lookedAt = { x, y, z }; },
    clearViewOffset() { this.viewCleared = true; }
  };
}

test('初始视线沿 -Z，右拖鼠标转向 +X', () => {
  const dir = directionFromQuaternion({ x: 0, y: 0, z: 0, w: 1 });
  assert.ok(Math.abs(dir.x) < 1e-9 && Math.abs(dir.z + 1) < 1e-9);
  const cam = fakeCamera();
  const fc = new FreeCameraController({ camera: cam });
  assert.equal(fc.enter(), true);
  assert.ok(Math.abs(fc.yaw) < 1e-9);
  fc.rotate(100, 0);
  assert.ok(fc.yaw > 0);
});

test('WASD 水平移动不受俯仰影响，Q/E 升降，Shift 加速且斜向归一', () => {
  assert.deepEqual(horizontalMove(new Set(['KeyW']), 0), { x: 0, z: -1 });
  assert.deepEqual(horizontalMove(new Set(['KeyD']), 0), { x: 1, z: 0 });
  assert.equal(verticalMove(new Set(['KeyQ'])), -1);
  assert.equal(verticalMove(new Set(['KeyE'])), 1);
  const cam = fakeCamera();
  const fc = new FreeCameraController({ camera: cam, groundHeightAt: () => 0 });
  fc.enter();
  fc.pitch = 1.2;
  fc.keys.add('KeyW');
  fc.keys.add('KeyD');
  fc.update(1);
  assert.ok(Math.abs(Math.hypot(cam.position.x, cam.position.z - 10) - FREE_CAMERA_CONFIG.speed) < 1e-6);
  assert.equal(cam.position.y, 8);
  fc.keys.add('ShiftLeft');
  fc.keys.add('KeyE');
  fc.update(1);
  assert.ok(cam.position.y > 8 + FREE_CAMERA_CONFIG.speed);
});

test('最低离地间隙生效，退出清空按键且不移动车位', () => {
  const cam = fakeCamera();
  const fc = new FreeCameraController({ camera: cam, groundHeightAt: () => 20 });
  fc.enter();
  fc.keys.add('KeyQ');
  fc.update(10);
  assert.equal(cam.position.y, 20 + FREE_CAMERA_CONFIG.groundClearance);
  assert.equal(fc.exit(), true);
  assert.equal(fc.keys.size, 0);
  assert.equal(fc.update(1), undefined);
});
