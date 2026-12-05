/* ============================================================
 * stylize.js · P0 风格化着色层（傍晚版）
 * ------------------------------------------------------------
 * 不换渲染器、不换材质类、不引入任何资产：
 * 只给现有 MeshStandardMaterial 注入一段自写着色，把
 *   「引擎默认 PBR」  →  「一套手打的光」
 * 三条规则：硬边明暗交界 / 冷色阴影染色 / 假 GI 光反弹。
 *
 * 适配 Three.js r160（vendor/three.module.js），注入点：
 *   顶点  #include <begin_vertex>
 *   片元  #include <opaque_fragment>（r152+ 的新名字，老教程里的 output_fragment 已不存在）
 * 注入后仍走 three 自带的 tonemapping → colorspace → fog 链路。
 * ============================================================ */
import * as THREE from 'three';

// ------------------------------------------------------------
// 1. 傍晚调色板（想换气氛只改这里）
// ------------------------------------------------------------
const PALETTE = {
  sunColor:   new THREE.Color(0xffcf9a),  // 低角度暖阳
  shadowTint: new THREE.Color(0x5f6c9e),  // 冷紫阴影：阴影是"变冷"，不是"变黑"
  groundTint: new THREE.Color(0x7d8a52),  // 草地反弹色（假 GI 用）
  ambient:    new THREE.Color(0x8090c0),  // 环境项：替代被本模型忽略的 Ambient/Hemisphere
  termLow:  -0.15,                        // 明暗交界下沿
  termHigh:  0.30                         // 明暗交界上沿（两者越近，边越硬）
};

// ------------------------------------------------------------
// 2. 共享 uniform（所有材质共用同一组对象，每帧只更新一次）
// ------------------------------------------------------------
const uniforms = {
  uLightDir:        { value: new THREE.Vector3(0.55, 0.62, 0.55).normalize() },
  uLightColor:      { value: PALETTE.sunColor.clone() },
  uLightIntensity:  { value: 1.35 },
  uShadowTint:      { value: PALETTE.shadowTint.clone() },
  uGroundTint:      { value: PALETTE.groundTint.clone() },
  uBounceStrength:  { value: 0.30 },
  uBounceHeight:    { value: 1.6 },
  uAmbientColor:    { value: PALETTE.ambient.clone() },
  uAmbientStrength: { value: 0.18 },
  uTermLow:         { value: PALETTE.termLow },
  uTermHigh:        { value: PALETTE.termHigh }
};

// ------------------------------------------------------------
// 3. 顶点注入：拿到世界坐标 + 世界法线（自己算，避免依赖 three 的内部 varying）
// ------------------------------------------------------------
const VERT_HEAD = /* glsl */`
varying vec3 vStylWorldPos;
varying vec3 vStylWorldNormal;
`;

const VERT_BODY = /* glsl */`
#include <begin_vertex>
{
  vec4 stylWorld = vec4( transformed, 1.0 );
  vec3 stylNrm   = objectNormal;
  #ifdef USE_INSTANCING
    stylWorld = instanceMatrix * stylWorld;   // InstancedMesh：必须先乘实例矩阵
    stylNrm   = mat3( instanceMatrix ) * stylNrm;
  #endif
  vStylWorldPos    = ( modelMatrix * stylWorld ).xyz;
  vStylWorldNormal = normalize( mat3( modelMatrix ) * stylNrm );
}
`;

// ------------------------------------------------------------
// 4. 片元注入：替换 opaque_fragment，自己算最终颜色
// ------------------------------------------------------------
const FRAG_HEAD = /* glsl */`
varying vec3 vStylWorldPos;
varying vec3 vStylWorldNormal;
uniform vec3  uLightDir;
uniform vec3  uLightColor;
uniform float uLightIntensity;
uniform vec3  uShadowTint;
uniform vec3  uGroundTint;
uniform float uBounceStrength;
uniform float uBounceHeight;
uniform vec3  uAmbientColor;
uniform float uAmbientStrength;
uniform float uTermLow;
uniform float uTermHigh;
`;

const FRAG_BODY = /* glsl */`
{
  vec3 baseColor = diffuseColor.rgb;

  // ---- 法线：flatShading 必须用屏幕导数重建，否则会把作者故意的低多边形面磨圆 ----
  vec3 N;
  #ifdef FLAT_SHADED
    N = normalize( cross( dFdx( vStylWorldPos ), dFdy( vStylWorldPos ) ) );
    if ( dot( N, vStylWorldNormal ) < 0.0 ) N = - N;
  #else
    N = normalize( vStylWorldNormal );
  #endif
  #ifdef DOUBLE_SIDED
    if ( ! gl_FrontFacing ) N = - N;   // 草丛等双面材质：背面法线要翻
  #endif

  // ---- 硬边明暗交界（本模型的核心：一条可控的边，而不是物理衰减）----
  float ndl  = dot( N, uLightDir );
  float term = smoothstep( uTermLow, uTermHigh, ndl );

  // ---- 阴影：直接读 three 的 shadow map ----
  // 注意：MeshStandardMaterial 里没有 getShadowMask()（那是 ShadowMaterial 专用的），
  //       必须用 getShadow() 手动采样；字段名见 r160 的 DirectionalLightShadow 结构体。
  float shadowMask = 1.0;
  #if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 0 )
    DirectionalLightShadow dls = directionalLightShadows[ 0 ];
    shadowMask = receiveShadow ? getShadow(
      directionalShadowMap[ 0 ],
      dls.shadowMapSize,
      dls.shadowBias,
      dls.shadowRadius,
      vDirectionalShadowCoord[ 0 ]
    ) : 1.0;
  #endif

  float lit = clamp( term * shadowMask, 0.0, 1.0 );

  // ---- 亮部：底色 × 暖阳；暗部：底色 × 冷紫 ----
  vec3 litCol  = baseColor * uLightColor * uLightIntensity;
  vec3 darkCol = baseColor * uShadowTint;
  vec3 color   = mix( darkCol, litCol, lit );

  // ---- 假 GI：朝上 + 贴近地面 → 吃到草地反弹的绿光 ----
  // 只在"没被阳光直射"的部分生效（乘以 1.0 - lit*0.7）：
  // 若不加这个权重，整片地面会被均匀提亮，草纹细节全部糊掉（实测踩过）。
  float upness  = clamp( N.y, 0.0, 1.0 );
  float nearGnd = clamp( 1.0 - max( vStylWorldPos.y, 0.0 ) / uBounceHeight, 0.0, 1.0 );
  color += baseColor * uGroundTint * upness * nearGnd * ( 1.0 - lit * 0.7 ) * uBounceStrength;

  // ---- 环境项（替代被本模型忽略的 AmbientLight / HemisphereLight）----
  color += baseColor * uAmbientColor * uAmbientStrength;

  // ---- 自发光必须加回：尾灯、展板 accent 全靠它（main.js 每帧改 emissiveIntensity）----
  color += totalEmissiveRadiance;

  #ifdef OPAQUE
    diffuseColor.a = 1.0;
  #endif
  gl_FragColor = vec4( color, diffuseColor.a );
}
`;

// ------------------------------------------------------------
// 5. 注入到单个材质
// ------------------------------------------------------------
export function stylizeMaterial(material) {
  if (!material || !material.isMeshStandardMaterial) return material;
  if (material.userData.__stylized) return material;
  material.userData.__stylized = true;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_HEAD)
      .replace('#include <begin_vertex>', VERT_BODY);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD)
      .replace('#include <opaque_fragment>', FRAG_BODY);
  };

  // 独立缓存键：防止和未注入的默认程序共用编译缓存
  material.customProgramCacheKey = () => 'codepark-stylized-v1';
  material.needsUpdate = true;
  return material;
}

// ------------------------------------------------------------
// 6. 遍历一棵子树，把所有 MeshStandardMaterial 风格化（幂等）
// ------------------------------------------------------------
export function stylizeScene(root) {
  if (!root) return 0;
  const seen = new Set();
  root.traverse((object) => {
    if (!object.isMesh) return;
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of list) {
      if (!material || seen.has(material.uuid)) continue;
      seen.add(material.uuid);
      stylizeMaterial(material);
    }
  });
  return seen.size;
}

// ------------------------------------------------------------
// 7. 每帧同步灯光（只改 uniform，不重新编译）
// ------------------------------------------------------------
export function updateStylize(sun) {
  if (!sun) return;
  uniforms.uLightIntensity.value = sun.intensity;
  uniforms.uLightColor.value.copy(sun.color);
  uniforms.uLightDir.value
    .copy(sun.position)
    .sub(sun.target.position)
    .normalize();
}
