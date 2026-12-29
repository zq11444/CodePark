// ------------------------------------------------------------
// 程序化音效（零外部音频文件）
// 设计约束：
//   1. Node 无头测试可直接 import —— 顶层不触碰 window / AudioContext
//   2. 浏览器首次 pointerdown / keydown 解锁 AudioContext
//   3. 所有声音由振荡器 + 程序生成噪声实时合成，不产生任何网络请求
//   4. 音量克制：引擎是低通柔和底噪，撞击短促不刺耳，静音开关一行接入
// ------------------------------------------------------------

const HAS_BROWSER = typeof window !== 'undefined' && typeof document !== 'undefined';
const AudioCtx = HAS_BROWSER ? (window.AudioContext || window.webkitAudioContext) : null;

// 无 Web Audio 环境（Node / 老浏览器）：所有方法都是 no-op，返回值保持稳定形状。
function inertAudio() {
  return {
    ready: false,
    unlock() {},
    setEngine() {},
    playImpact() {},
    playSkid() {},
    playUi() {},
    toggleMute() { return true; },
    isMuted() { return true; },
    bindToggle() {}
  };
}

export function createAudio() {
  if (!AudioCtx) return inertAudio();

  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let engine = null;
  let skid = null;
  let toggleBtn = null;
  let unlocked = false;
  let muted = false;
  let lastImpactAt = -1;

  // 白噪声缓冲（一次性生成，撞击 / 摩擦共用）
  function makeNoise() {
    const len = Math.floor(ctx.sampleRate * 0.6);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  function setupEngine() {
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 520;
    lp.Q.value = 0.6;
    const tri = ctx.createOscillator();
    tri.type = 'triangle';
    tri.frequency.value = 58;
    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    saw.frequency.value = 58;
    saw.detune.value = -7;
    const sawGain = ctx.createGain();
    sawGain.gain.value = 0.32;
    tri.connect(lp);
    saw.connect(sawGain).connect(lp);
    lp.connect(g).connect(master);
    tri.start();
    saw.start();
    engine = { g, lp, tri, saw };
  }

  function setupSkid() {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1650;
    bp.Q.value = 1.1;
    const g = ctx.createGain();
    g.gain.value = 0.0001;
    src.connect(bp).connect(g).connect(master);
    src.start();
    skid = { g };
  }

  function updateToggle() {
    if (!toggleBtn) return;
    toggleBtn.classList.toggle('is-muted', muted);
    toggleBtn.setAttribute('aria-label', '静音 (V)');
    toggleBtn.setAttribute('aria-pressed', muted ? 'true' : 'false');
    const label = toggleBtn.querySelector('.sound-toggle__label');
    if (label) label.textContent = muted ? '静音' : '声音';
  }

  function unlock() {
    if (document.hidden) return;
    if (unlocked) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return;
    }
    try {
      ctx = new AudioCtx();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.85;
      master.connect(ctx.destination);
      noiseBuf = makeNoise();
      setupEngine();
      setupSkid();
      unlocked = true;
      updateToggle();
    } catch {
      ctx = null;
      unlocked = false;
    }
  }

  // 引擎：speedRatio 0..1，throttle -1..1，braking 布尔
  function setEngine(speedRatio, throttle, braking) {
    if (!unlocked || !engine) return;
    const now = ctx.currentTime;
    const s = Math.max(0, Math.min(1, speedRatio || 0));
    const freq = 56 + s * 178 + Math.abs(throttle || 0) * 12;
    engine.tri.frequency.setTargetAtTime(freq, now, 0.12);
    engine.saw.frequency.setTargetAtTime(freq * 1.005, now, 0.12);
    engine.lp.frequency.setTargetAtTime(340 + s * 900, now, 0.15);
    const vol = 0.018 + s * 0.055 + (braking ? 0 : Math.abs(throttle || 0) * 0.012);
    engine.g.gain.setTargetAtTime(vol, now, 0.14);
  }

  // 撞击：material = wood | stone | tree | wall，intensity 来自速度损失 × 质量系数
  const IMPACT_SPEC = {
    wood: { f: 470, type: 'triangle', dur: 0.085, drop: 0.52, noise: 0.12 },
    stone: { f: 176, type: 'sine', dur: 0.17, drop: 0.68, noise: 0.32 },
    tree: { f: 108, type: 'sine', dur: 0.24, drop: 0.78, noise: 0.22 },
    wall: { f: 92, type: 'triangle', dur: 0.26, drop: 0.82, noise: 0.28 }
  };

  function playImpact(material, intensity) {
    if (!unlocked) return;
    const now = ctx.currentTime;
    if (now - lastImpactAt < 0.07) return; // 冷却：防止子步碰撞连发
    lastImpactAt = now;
    const spec = IMPACT_SPEC[material] || IMPACT_SPEC.wood;
    const jitterPitch = 0.88 + Math.random() * 0.24; // ±12%
    const jitterVol = 0.88 + Math.random() * 0.24;
    const amp = Math.min(0.24, 0.035 + Math.max(0, intensity || 0) * 0.011) * jitterVol;
    const dur = spec.dur;

    const osc = ctx.createOscillator();
    osc.type = spec.type;
    osc.frequency.setValueAtTime(spec.f * jitterPitch, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, spec.f * spec.drop * jitterPitch), now + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, amp), now);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g).connect(master);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    if (spec.noise > 0) {
      const n = ctx.createBufferSource();
      n.buffer = noiseBuf;
      const nf = ctx.createBiquadFilter();
      nf.type = 'lowpass';
      nf.frequency.value = material === 'wood' ? 2400 : 620;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(amp * spec.noise, now);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + dur * 0.7);
      n.connect(nf).connect(ng).connect(master);
      n.start(now);
      n.stop(now + dur);
    }
  }

  // 刹车 / 急转摩擦：amount 0..1 平滑跟随
  function playSkid(amount) {
    if (!unlocked || !skid) return;
    const a = Math.max(0, Math.min(1, amount || 0));
    skid.g.gain.setTargetAtTime(a * 0.045, ctx.currentTime, 0.06);
  }

  // UI 提示：enter 进站 / exit 离站 / switch 换车 / click 车灯开关轻脆点击
  function playUi(kind) {
    if (!unlocked) return;
    const now = ctx.currentTime;
    const seq = {
      enter: [520, 780],
      exit: [720, 500],
      switch: [600, 880, 700],
      click: [940, 1320]
    }[kind] || [640];
    seq.forEach((f, i) => {
      const t = now + i * 0.065;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.055, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      osc.connect(g).connect(master);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }

  function toggleMute() {
    muted = !muted;
    if (unlocked && master) {
      master.gain.setTargetAtTime(muted ? 0 : 0.85, ctx.currentTime, 0.03);
    }
    updateToggle();
    return muted;
  }

  function isMuted() { return muted; }

  function bindToggle(button) {
    if (!HAS_BROWSER) return;
    toggleBtn = typeof button === 'string' ? document.querySelector(button) : button;
    if (!toggleBtn) return;
    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      unlock();
      toggleMute();
    });
    updateToggle();
  }

  // 首次交互解锁（监听自身不阻止默认行为，不与游戏按键冲突）
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });
  // The engine otherwise keeps playing at the last throttle while driving is paused.
  document.addEventListener('visibilitychange', () => {
    if (!unlocked) return;
    const change = document.hidden ? ctx.suspend() : ctx.resume();
    change.catch(() => {});
  });

  return {
    get ready() { return unlocked; },
    unlock, setEngine, playImpact, playSkid, playUi,
    toggleMute, isMuted, bindToggle
  };
}

export const audio = createAudio();
