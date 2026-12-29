// 桌面自由观察相机：与驾驶输入隔离，区域流式加载与夜间灯光由主循环传入相机焦点。
export const FREE_CAMERA_CONFIG = Object.freeze({
  speed: 28,
  boostMultiplier: 3,
  lookSensitivity: 0.0035,
  minPitch: -Math.PI * 0.47,
  maxPitch: Math.PI * 0.47,
  groundClearance: 1.2,
  minFov: 40
});

const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

// 从相机四元数取视线方向（本地 -Z 轴），避免模块在 Node 下依赖 three 包解析。
export function directionFromQuaternion(q) {
  const { x, y, z, w } = q;
  const dx = -2 * (x * z + w * y);
  const dy = -2 * (y * z - w * x);
  const dz = -(1 - 2 * (x * x + y * y));
  const len = Math.hypot(dx, dy, dz) || 1;
  return { x: dx / len, y: dy / len, z: dz / len };
}

// WASD 只按水平朝向移动；D 为右、A 为左，yaw=0 朝 -Z。
export function horizontalMove(keys, yaw) {
  const forward = (keys.has('KeyW') ? 1 : 0) - (keys.has('KeyS') ? 1 : 0);
  const strafe = (keys.has('KeyD') ? 1 : 0) - (keys.has('KeyA') ? 1 : 0);
  let x = Math.sin(yaw) * forward + Math.cos(yaw) * strafe;
  let z = -Math.cos(yaw) * forward + Math.sin(yaw) * strafe;
  const len = Math.hypot(x, z);
  if (len > 1) { x /= len; z /= len; }
  return { x, z };
}

export function verticalMove(keys) {
  return (keys.has('KeyE') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);
}

export class FreeCameraController {
  constructor({ camera, domElement = null, canEnter = () => true, groundHeightAt = () => 0, onChange = () => {} }) {
    this.camera = camera;
    this.domElement = domElement;
    this.canEnter = canEnter;
    this.groundHeightAt = groundHeightAt;
    this.onChange = onChange;
    this.active = false;
    this.position = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = 0;
    this.keys = new Set();
    this.dragging = false;
    this.lastPointer = { x: 0, y: 0 };
    this.savedFov = camera.fov;
    this.target = null;
    this.handlers = null;
  }

  enter() {
    if (this.active || !this.canEnter()) return false;
    const dir = directionFromQuaternion(this.camera.quaternion);
    this.yaw = Math.atan2(dir.x, -dir.z);
    this.pitch = clamp(Math.asin(clamp(dir.y, -1, 1)), FREE_CAMERA_CONFIG.minPitch, FREE_CAMERA_CONFIG.maxPitch);
    this.position.x = this.camera.position.x;
    this.position.y = this.camera.position.y;
    this.position.z = this.camera.position.z;
    this.savedFov = this.camera.fov;
    this.keys.clear();
    this.dragging = false;
    this.active = true;
    this.camera.clearViewOffset?.();
    this._syncCamera();
    this.onChange(true);
    return true;
  }

  exit() {
    if (!this.active) return false;
    this.active = false;
    this.keys.clear();
    this.dragging = false;
    this.onChange(false);
    return true;
  }

  toggle() { return this.active ? this.exit() : this.enter(); }

  rotate(dx, dy) {
    const s = FREE_CAMERA_CONFIG.lookSensitivity;
    this.yaw += dx * s;
    this.pitch = clamp(this.pitch - dy * s, FREE_CAMERA_CONFIG.minPitch, FREE_CAMERA_CONFIG.maxPitch);
  }

  update(dt) {
    if (!this.active) return;
    const cfg = FREE_CAMERA_CONFIG;
    const move = horizontalMove(this.keys, this.yaw);
    const boost = (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) ? cfg.boostMultiplier : 1;
    const step = cfg.speed * boost * Math.max(0, dt);
    this.position.x += move.x * step;
    this.position.z += move.z * step;
    this.position.y += verticalMove(this.keys) * step;
    const floor = this.groundHeightAt(this.position.x, this.position.z) + cfg.groundClearance;
    if (this.position.y < floor) this.position.y = floor;
    this._syncCamera();
  }

  _syncCamera() {
    const { x, y, z } = this.position;
    this.camera.position.set(x, y, z);
    const cp = Math.cos(this.pitch);
    const dx = Math.sin(this.yaw) * cp;
    const dy = Math.sin(this.pitch);
    const dz = -Math.cos(this.yaw) * cp;
    this.camera.lookAt(x + dx, y + dy, z + dz);
  }

  attach(target = window) {
    if (this.handlers) return;
    const isTextInput = (el) => !!(el && el.closest?.('input, textarea, select, [contenteditable="true"]'));
    const onKeyDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyF' && !e.repeat) {
        if (this.active || (!isTextInput(e.target) && this.canEnter())) {
          this.toggle();
          e.preventDefault();
          e.stopImmediatePropagation();
        }
        return;
      }
      if (!this.active) return;
      if (e.code === 'Escape') {
        this.exit();
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      // T 照常切昼夜；其余按键不落到驾驶、项目交互或面板快捷键。
      if (e.code === 'KeyT') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat || !this.keys.has(e.code)) this.keys.add(e.code);
    };
    const onKeyUp = (e) => { this.keys.delete(e.code); };
    const onPointerDown = (e) => {
      if (!this.active || e.button !== 0) return;
      this.dragging = true;
      this.lastPointer.x = e.clientX;
      this.lastPointer.y = e.clientY;
      this.domElement?.setPointerCapture?.(e.pointerId);
      e.preventDefault();
    };
    const onPointerMove = (e) => {
      if (!this.active || !this.dragging) return;
      this.rotate(e.clientX - this.lastPointer.x, e.clientY - this.lastPointer.y);
      this.lastPointer.x = e.clientX;
      this.lastPointer.y = e.clientY;
    };
    const endDrag = () => { this.dragging = false; };
    const clear = () => { this.keys.clear(); this.dragging = false; };

    this.handlers = { onKeyDown, onKeyUp, onPointerDown, onPointerMove, endDrag, clear };
    target.addEventListener('keydown', onKeyDown);
    target.addEventListener('keyup', onKeyUp);
    target.addEventListener('blur', clear);
    target.addEventListener('pointermove', onPointerMove);
    target.addEventListener('pointerup', endDrag);
    target.addEventListener('pointercancel', endDrag);
    this.domElement?.addEventListener('pointerdown', onPointerDown);
    this.target = target;
  }

  detach() {
    if (!this.handlers || !this.target) return;
    const { onKeyDown, onKeyUp, onPointerMove, endDrag, clear } = this.handlers;
    this.target.removeEventListener('keydown', onKeyDown);
    this.target.removeEventListener('keyup', onKeyUp);
    this.target.removeEventListener('blur', clear);
    this.target.removeEventListener('pointermove', onPointerMove);
    this.target.removeEventListener('pointerup', endDrag);
    this.target.removeEventListener('pointercancel', endDrag);
    this.domElement?.removeEventListener('pointerdown', this.handlers.onPointerDown);
    this.handlers = null;
    this.target = null;
  }
}
