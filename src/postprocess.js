/* ============================================================
 * postprocess.js · P1 轻量级电影感后处理（Bloom + cheapDOF）
 * ------------------------------------------------------------
 * 零外部依赖，只用 Three.js r160 自带的 WebGLRenderTarget +
 * 全屏 ShaderMaterial。无构建步骤、无 CDN、无美术资产。
 *
 * 管线（严格对齐 P0 的色彩空间）：
 *   1. 场景 → HalfFloat HDR RT
 *      r160 渲染到 RT 时自动 NoToneMapping + 线性输出，
 *      所以 > 1.0 的 emissive 被原样保留（不会在中间 Pass 被压平）。
 *   2. 阈值提取：peak > 1.22 才进 bloom，soft knee 0.4（展板白底/白字 <1 不触发）
 *   3. 1/2 分辨率 separable 高斯（H → V），两级柔和
 *   4. 合成：scene + bloom * 氛围强度（默认 0.18）；移轴 DOF 只在最顶/底 0.16 边缘
 *      只在最终、渲染到屏幕的那一个 Pass 里做 tonemapping + sRGB。
 *
 * 顶层不创建任何 WebGL 对象 —— Node 无头环境 import 本模块零副作用。
 * ============================================================ */
import * as THREE from 'three';

// 低画质 / 无 WebGL 降级开关（main.js 读取它决定是否走原.render 路径）
export const ENABLE_POSTPROCESS = true;

const BLOOM_THRESHOLD = 1.22;
const BLOOM_STRENGTH = 0.18;
const DOF_STRENGTH = 0.85;

const FULLSCREEN_VERT = /* glsl */`
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}
`;

// Pass 2 · 阈值提取：只有真正 HDR (>1.0) 的自发光才 thru
const BRIGHT_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 c = texture2D( tDiffuse, vUv ).rgb;
  float peak = max( c.r, max( c.g, c.b ) );
  float k = smoothstep( uThreshold, uThreshold + 0.4, peak );
  gl_FragColor = vec4( c * k, 1.0 );
}
`;

// Pass 3 · separable 5-tap 高斯（线性采样权重）
const BLUR_FRAG = /* glsl */`
uniform sampler2D tDiffuse;
uniform vec2 uDir;
varying vec2 vUv;
void main() {
  vec3 sum = texture2D( tDiffuse, vUv ).rgb * 0.227027;
  sum += texture2D( tDiffuse, vUv + uDir * 1.384615 ).rgb * 0.316216;
  sum += texture2D( tDiffuse, vUv - uDir * 1.384615 ).rgb * 0.316216;
  sum += texture2D( tDiffuse, vUv + uDir * 3.230769 ).rgb * 0.070270;
  sum += texture2D( tDiffuse, vUv - uDir * 3.230769 ).rgb * 0.070270;
  gl_FragColor = vec4( sum, 1.0 );
}
`;

// Pass 4 · 合成 + 移轴 cheapDOF。
// 注意：下面两个 include 只在本 Pass 出现；渲染目标是屏幕(null)，
// three 会注入 TONE_MAPPING define 与 ACES 函数，linearToOutputTexel 走 sRGB。
const COMPOSITE_FRAG = /* glsl */`
uniform sampler2D tScene;
uniform sampler2D tBloom;
uniform float uBloomStrength;
uniform float uDofStrength;
uniform vec2 uResolution;
varying vec2 vUv;

float hash12( vec2 p ) {
  return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 );
}

void main() {
  // 中央 0.18~0.82 是零模糊对焦带（小车 / 公路 / 展板文字全在这里，像素级锐利）。
  // 只有最底部 0.0~0.16 与最顶部 0.84~1.0 的极边缘才渐入轻微柔焦。
  float top = smoothstep( 0.84, 1.0, vUv.y );
  float bottom = 1.0 - smoothstep( 0.0, 0.16, vUv.y );
  float dof = clamp( top + bottom, 0.0, 1.0 ) * uDofStrength;

  vec3 sceneCol;
  // 硬分支：对焦带内严格单次原样采样，绝不走 hashBlur 多点偏移
  if ( dof <= 0.001 ) {
    sceneCol = texture2D( tScene, vUv ).rgb;
  } else {
    vec2 px = vUv * uResolution;
    float a = hash12( px );
    float b = hash12( px + 13.7 );
    vec2 o1 = ( vec2( a, fract( a * 1.7 ) ) - 0.5 ) / uResolution * 1.5 * dof;
    vec2 o2 = ( vec2( b, fract( b * 1.3 ) ) - 0.5 ) / uResolution * 3.0 * dof;
    sceneCol = texture2D( tScene, vUv ).rgb * 0.4
             + texture2D( tScene, vUv + o1 ).rgb * 0.32
             + texture2D( tScene, vUv + o2 ).rgb * 0.28;
  }

  vec3 bloomCol = texture2D( tBloom, vUv ).rgb;
  vec3 color = sceneCol + bloomCol * uBloomStrength;

  gl_FragColor = vec4( color, 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function makeRT(w, h, depth, samples) {
  return new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: !!depth,
    stencilBuffer: false,
    generateMipmaps: false,
    samples: samples | 0
  });
}

// MSAA 需 WebGL2 + EXT_color_buffer_float（HalfFloat 可渲染）；缺任一则退回 0，
// 保证低端设备 / Node 无头环境不报错。samples 是 RenderTarget 的原生选项，
// WebGL1 下 three 会忽略它，不会崩。
function pickSamples(renderer) {
  try {
    const caps = renderer && renderer.capabilities;
    if (caps && caps.isWebGL2 && renderer.extensions && renderer.extensions.has('EXT_color_buffer_float')) {
      return 4;
    }
  } catch { /* 环境不提供 capabilities，安全降级 */ }
  return 0;
}

// 物理像素尺寸：严格对齐 renderer.domElement（已乘 setPixelRatio），
// 绝不退化到 1x CSS 像素 —— 否则合成 Pass 拉伸低分辨率纹理会导致全屏发糊。
function bufferSize(renderer, fallbackW, fallbackH) {
  const el = renderer && renderer.domElement;
  const w = el && el.width > 0 ? el.width : Math.max(1, fallbackW | 0);
  const h = el && el.height > 0 ? el.height : Math.max(1, fallbackH | 0);
  return [w, h];
}

function makeMaterial(fragmentShader, uniforms) {
  return new THREE.ShaderMaterial({
    uniforms,
    vertexShader: FULLSCREEN_VERT,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
    toneMapped: false   // 中间 Pass 永不 tonemap；合成 Pass 靠 include 手动触发
  });
}

/**
 * 创建后处理器。只在浏览器里调用；Node 无头测试环境不会走到这里。
 * @returns {{begin:Function, end:Function, setSize:Function, dispose:Function,
 *            hdrRT:Object, bloomRT:Object, bloomStrength:Number}}
 */
export function createPostProcessor(renderer, width, height) {
  const [widthPx, heightPx] = bufferSize(renderer, width, height);
  const halfW = Math.max(1, Math.floor(widthPx / 2));
  const halfH = Math.max(1, Math.floor(heightPx / 2));
  const samples = pickSamples(renderer);

  // 主 HDR 必须有深度缓冲（场景要深度测试）+ 4x MSAA；bloom 链只存颜色，无需 MSAA
  const hdrRT = makeRT(widthPx, heightPx, true, samples);
  const brightRT = makeRT(halfW, halfH, false, 0);
  const blurRT = makeRT(halfW, halfH, false, 0);

  const brightMat = makeMaterial(BRIGHT_FRAG, {
    tDiffuse: { value: null },
    uThreshold: { value: BLOOM_THRESHOLD }
  });
  const blurMat = makeMaterial(BLUR_FRAG, {
    tDiffuse: { value: null },
    uDir: { value: new THREE.Vector2() }
  });
  const compositeMat = makeMaterial(COMPOSITE_FRAG, {
    tScene: { value: hdrRT.texture },
    tBloom: { value: brightRT.texture },
    uBloomStrength: { value: BLOOM_STRENGTH },
    uDofStrength: { value: DOF_STRENGTH },
    uResolution: { value: new THREE.Vector2(widthPx, heightPx) }
  });
  // 合成 Pass 要吃到 renderer.toneMapping（ACES），必须打开
  compositeMat.toneMapped = true;

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quad = new THREE.Mesh(quadGeo, brightMat);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  function blit(material, target) {
    quad.material = material;
    renderer.setRenderTarget(target);
    renderer.render(quadScene, quadCam);
  }

  return {
    hdrRT,
    bloomRT: brightRT,

    // 每个后处理实例独立调强度，可接入氛围插值而不引入模块级共享状态。
    get bloomStrength() { return compositeMat.uniforms.uBloomStrength.value; },
    set bloomStrength(strength) { compositeMat.uniforms.uBloomStrength.value = strength; },

    // 在场景 render 之前调用：把 renderer 指向 HDR 目标
    begin() {
      renderer.setRenderTarget(hdrRT);
    },

    // 在场景 render 之后调用：bloom 链 + 合成到屏幕
    end() {
      brightMat.uniforms.tDiffuse.value = hdrRT.texture;
      blit(brightMat, brightRT);

      blurMat.uniforms.tDiffuse.value = brightRT.texture;
      blurMat.uniforms.uDir.value.set(1 / halfW, 0);
      blit(blurMat, blurRT);

      blurMat.uniforms.tDiffuse.value = blurRT.texture;
      blurMat.uniforms.uDir.value.set(0, 1 / halfH);
      blit(blurMat, brightRT);

      compositeMat.uniforms.tScene.value = hdrRT.texture;
      compositeMat.uniforms.tBloom.value = brightRT.texture;
      blit(compositeMat, null);
    },

    setSize(w, h) {
      const [nw, nh] = bufferSize(renderer, w, h);
      const bw = Math.max(1, Math.floor(nw / 2));
      const bh = Math.max(1, Math.floor(nh / 2));
      hdrRT.setSize(nw, nh);
      brightRT.setSize(bw, bh);
      blurRT.setSize(bw, bh);
      compositeMat.uniforms.uResolution.value.set(nw, nh);
    },

    dispose() {
      hdrRT.dispose();
      brightRT.dispose();
      blurRT.dispose();
      brightMat.dispose();
      blurMat.dispose();
      compositeMat.dispose();
      quadGeo.dispose();
    }
  };
}
