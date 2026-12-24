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
// P2-2：三档氛围配置。每档集中定义光色、阴影、反弹色、雾与天空；
// setStylizeMood 只更新数值，日 / 夜 / 傍晚往返时不改变 shader 结构。
// ------------------------------------------------------------
export const MOODS = {
  day: {
    label: '晴昼',
    lightColor: 0xfff4e0, shadowTint: 0x8fa2c4, groundTint: 0x9fb56e,
    ambient: 0xc8d9f0, ambientStrength: 0.24, bounceStrength: 0.34,
    sunColor: 0xfff4e0, sunIntensity: 1.5, sunOffset: [42, 38, 22],
    fog: 0x9acbe2, fogNear: 58, fogFar: 280, background: 0x9fc8e8, exposure: 1.0,
    headlight: 0, lamp: 0,
    ambientLight: 0.42, hemiSky: 0xdcecff, hemiGround: 0x8fa87c, hemiIntensity: 0.9,
    sky: { top: '#1059af', upper: '#197bc4', mid: '#47ace2', warm: '#94dafa', horizon: 0xcfe9f7 }
  },
  sunset: {
    label: '傍晚',
    lightColor: 0xffd5ae, shadowTint: 0x68739f, groundTint: 0x83945c,
    ambient: 0x8794bd, ambientStrength: 0.20, bounceStrength: 0.28,
    sunColor: 0xffd5ae, sunIntensity: 1.25, sunOffset: [40, 26, 22],
    fog: 0xdca58f, fogNear: 75, fogFar: 250, background: 0x57608f, exposure: 1.02,
    headlight: 0.25, lamp: 0.18,
    ambientLight: 0.32, hemiSky: 0xffdfc0, hemiGround: 0x829677, hemiIntensity: 0.8,
    sky: { top: '#342966', upper: '#624881', mid: '#c56784', warm: '#ff9661', horizon: 0xf0a978 }
  },
  night: {
    label: '夜色',
    lightColor: 0x9db2e2, shadowTint: 0x2e3860, groundTint: 0x3e4a70,
    ambient: 0x4a5a90, ambientStrength: 0.20, bounceStrength: 0.20,
    sunColor: 0xa8bce8, sunIntensity: 0.55, sunOffset: [-32, 30, -18],
    fog: 0x2b3765, fogNear: 48, fogFar: 192, background: 0x121a30, exposure: 1.10,
    headlight: 1.0, lamp: 1.0,
    ambientLight: 0.14, hemiSky: 0x4a5a90, hemiGround: 0x1e2742, hemiIntensity: 0.35,
    sky: { top: '#040921', upper: '#0d1543', mid: '#202961', warm: '#3c5088', horizon: 0x46588c }
  }
};

let currentMood = 'sunset';
export const skyWeights = new THREE.Vector3(0,1,0);
export const skyClock = { value: 0 };

// A small seamless coverage map avoids per-fragment procedural noise. The
// projection is shared by the grass, trees, road and vehicle in world space.
function cloudCover() {
  const size = 128, data = new Uint8Array(size*size);
  for (let i = 0; i < data.length; i++) {
    const x = (i % size)*Math.PI*2/size, y = Math.floor(i/size)*Math.PI*2/size;
    const n = Math.sin(2*x + Math.cos(y)) + .8*Math.cos(3*y + Math.sin(3*x))
      + .46*Math.sin(4*x+5*y) + .27*Math.cos(7*x-6*y) + .16*Math.sin(12*x+7*y);
    data[i] = Math.round(255 * THREE.MathUtils.smoothstep(n, .24, 1.32));
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

// ------------------------------------------------------------
// 2. 共享 uniform（所有材质共用同一组对象，每帧只更新一次）
// ------------------------------------------------------------
const uniforms = {
  uCoverage: { value: cloudCover() },
  uSkyTime: skyClock,
  uSkyWeights: { value: skyWeights },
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
  uTermHigh:        { value: PALETTE.termHigh },
  // P3：像素级夜灯。位置由 main.js 每帧从真实车灯 Mesh / 灯头世界坐标注入，
  // 不再依赖任何贴地 PlaneGeometry，因此彻底不存在穿模与硬边贴纸感。
  uHeadlightPosL:   { value: new THREE.Vector3() },
  uHeadlightPosR:   { value: new THREE.Vector3() },
  uHeadlightDir:    { value: new THREE.Vector3(0, 0, 1) },
  uHeadlightStrength: { value: 0 },
  uLamps:           { value: Array.from({ length: 12 }, () => new THREE.Vector4()) }
};

const LAMP_SLOTS = 12;

// P2-1：风摆时间只在这里存一份，所有 wind 材质共享同一个 uniform 对象。
// updateStylize 每帧累加 dt，不重新编译任何 shader。
const windUniforms = {
  uTime: { value: 0 }
};

const paintUniforms = {
  uCarPaintLight: { value: new THREE.Color(0xff8a72) },
  uCarPaintDark: { value: new THREE.Color(0xb63f4b) }
};

// ------------------------------------------------------------
// 3. 顶点注入：拿到世界坐标 + 世界法线（自己算，避免依赖 three 的内部 varying）
// ------------------------------------------------------------
const LEAF_HEAD = /* glsl */`
attribute vec2 brushOffset;
uniform float uTime;
`;
const VERT_HEAD = /* glsl */`
varying vec3 vStylWorldPos;
varying vec3 vStylWorldNormal;
`;

// Both stages sample the same moving noise. RG is the static normal field.
const FIELD_HEAD = /* glsl */`
uniform sampler2D uField;
uniform vec4 uFlow;
uniform vec3 uFieldScale;
float meadowGust(vec2 p) {
  vec2 flow = normalize(vec2(.16, .11)) * uTime;
  return texture2D(uField, (p - flow * uFlow.x) / uFieldScale.x).b;
}
`;
const WIND_HEAD = /* glsl */`
uniform float uTime;
#if defined(MEADOW) || defined(MEADOW_FLOWER)
  uniform vec2 uMeadowCar;
  ${FIELD_HEAD}
#endif
`;

const PAINT_VERT_HEAD = /* glsl */`
varying vec2 vCarPaintUv;
`;
const PAINT_VERT_BODY = /* glsl */`
vCarPaintUv = uv;
`;
const PAINT_FRAG_HEAD = /* glsl */`
varying vec2 vCarPaintUv;
uniform vec3 uCarPaintLight;
uniform vec3 uCarPaintDark;
`;
const PAINT_BASE_COLOR = /* glsl */`
vec3 baseColor = mix( uCarPaintLight, uCarPaintDark, clamp( vCarPaintUv.y, 0.0, 1.0 ) );
`;

// P2-1 修复：行进草浪。注入点仍严格位于 #include <begin_vertex> 之后、
// VERT_BODY 计算 vStylWorldPos 之前——风摆后的 transformed 会立刻参与
// 世界坐标/世界法线计算，P0 硬边光影、冷紫阴影与假 GI 全部自动跟随。
// 相位直接取 instanceMatrix[3].xz（实例在世界里的真实落点），
// 形成斜向推进的正弦波；根部 y<=0.04 完全锁死，向上按二次方递增。
const WIND_BODY = /* glsl */`
{
  vec2 worldXZ = vec2( 0.0 );
  #ifdef USE_INSTANCING
    worldXZ = ( modelMatrix * instanceMatrix[ 3 ] ).xz;
  #else
    worldXZ = ( modelMatrix[ 3 ] ).xz;
  #endif

  #if defined(MEADOW) || defined(MEADOW_FLOWER)
  float gust = meadowGust(worldXZ);
  float flutter = texture2D(uField, (worldXZ - vec2(.82,.57) * uTime * uFlow.w) * 10.0 / uFieldScale.x).b;
  float wave = (.48 + (.5 - gust) * uFlow.y * 2.2 + (flutter - .5) * uFlow.z * 2.0) * uFieldScale.y * 2.0;
  #else
  float wave = sin( worldXZ.x * 0.16 + worldXZ.y * 0.11 - uTime * 2.6 );
  wave += 0.16 * sin( uTime * 7.3 + worldXZ.x * 0.91 - worldXZ.y * 0.63 );
  #endif

  // 叶尖 0.65 处满幅，0.45 的短叶只摆约 45%，自然错落。
  float tipT = clamp( ( position.y - 0.04 ) / 0.61, 0.0, 1.0 );
  float bend = tipT * tipT;

  // 顺风方向 (0.16, 0.11) 归一化。实例自带随机 Y 旋转，
  // 先把世界风向投回实例局部，保证所有草都朝同一侧倒，而不是各转各的。
  vec3 windWorld = normalize( vec3( 0.16, 0.0, 0.11 ) );
  vec3 windLocal = windWorld;
  #ifdef USE_INSTANCING
    vec3 colX = instanceMatrix[ 0 ].xyz;
    vec3 colZ = instanceMatrix[ 2 ].xyz;
    float scaleSq = max( dot( colX, colX ), 0.0001 );
    windLocal = vec3( dot( colX, windWorld ), 0.0, dot( colZ, windWorld ) ) / scaleSq;
  #endif

  transformed += windLocal * ( wave * 0.22 * bend );
  transformed.y -= abs( wave ) * 0.045 * bend;
  #if defined(MEADOW) || defined(MEADOW_FLOWER)
    vec2 delta = worldXZ - uMeadowCar;
    float press = 1.0 - smoothstep(0.55, 1.75, length(delta));
    vec3 push = vec3(delta.x, 0.0, delta.y) / max(length(delta), 0.1);
    transformed.xz += vec2(dot(colX, push), dot(colZ, push)) / scaleSq * press * bend * 0.38;
    transformed.y *= 1.0 - 0.82 * press;
    float viewRange = distance(cameraPosition.xz, worldXZ);
    float endDist = uFieldScale.z;
    float transition = 13.0;
    #ifdef MEADOW
      endDist = instanceColor.r;
      transition = instanceColor.b;
      vColor.rgb = vec3(vColor.g);
      transformed.xz *= 1.22;
    #endif
    float fade = 1.0 - smoothstep(endDist - transition, endDist, viewRange);
    transformed *= fade;
  #endif
}
`;

const VERT_BODY = /* glsl */`
#include <begin_vertex>
{
  #ifdef LEAF_BRUSH
    vec3 center = (instanceMatrix * vec4(position, 1.0)).xyz;
    vec3 right = vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x);
    vec3 up = vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y);
    #ifdef FOREST_EDGE
      up = vec3(0.0, 1.0, 0.0);
    #endif
    vec3 shift = right * brushOffset.x + up * brushOffset.y;
    #ifndef FOREST_EDGE
      float gust = sin(dot(center.xz, vec2(.16,.11)) - uTime*2.6);
      shift.xz += vec2(.034,.023) * (gust + .24*sin(uTime*5.0 + center.y*8.0));
    #endif
    // Uniform tree scale: invert the instance rotation without a matrix inverse.
    transformed += (shift * mat3(instanceMatrix)) / length(instanceMatrix[0].xyz);
  #endif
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
#if defined(MEADOW) || defined(MEADOW_GROUND)
  uniform float uTime;
  uniform sampler2D uGrassMap;
  uniform vec3 uPalette[4];
  ${FIELD_HEAD}
#endif
uniform sampler2D uCoverage;
uniform vec3 uSkyWeights;
uniform float uSkyTime;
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
uniform vec3  uHeadlightPosL;
uniform vec3  uHeadlightPosR;
uniform vec3  uHeadlightDir;
uniform float uHeadlightStrength;
uniform vec4  uLamps[ 12 ];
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
  #if defined(MEADOW) || defined(MEADOW_GROUND)
    vec2 p = vStylWorldPos.xz;
    // Broad color patches also break up repetitions of the 20 m detail map.
    vec2 uv = p * vec2(1.0,-1.0);
    float patchValue = texture2D(uGrassMap, uv / 65.0 + .5).r;
    vec2 fieldUV = uv / uFieldScale.x + vec2(.08,-.06) * patchValue;
    vec2 slope = texture2D(uField, fieldUV).rg * 2.0 - 1.0;
    N = normalize(vec3(slope.x, sqrt(max(.04, 1.0-dot(slope,slope))), -slope.y));
    float gust = meadowGust(p);
    vec3 meadow = mix(uPalette[0], uPalette[1], smoothstep(.19, 1.03, patchValue));
    meadow = mix(meadow, uPalette[3], .40 * gust);
    #ifdef MEADOW_GROUND
      meadow *= clamp(.79 + diffuseColor.g * .74, .66, 1.12);
    #else
      meadow *= diffuseColor.g;
    #endif
    // Cool the shadow side towards dusk without changing the shared lamp pass.
    float moon = 1.0 - smoothstep(.6, 1.2, uLightIntensity);
    baseColor = mix(meadow, meadow * vec3(.62,.83,1.0) + vec3(.0,.0,.055), moon);
  #elif defined(MEADOW_FLOWER)
    N = vec3(0.0, 1.0, 0.0);
  #elif defined(DOUBLE_SIDED)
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

  #if defined(MEADOW) || defined(MEADOW_GROUND)
    // Two soft-edged cel thresholds preserve the displacement brush strokes.
    float lightBand = .64 * smoothstep(.02,.24,ndl) + .36 * smoothstep(.43,.67,ndl);
    baseColor = mix(baseColor, uPalette[2], .51 * (1.0 - lightBand));
    term = .74 + .26 * lightBand;
  #endif
  #ifdef LEAF_BRUSH
    // Undo darkening from cutout mipmaps averaging transparent texels.
    baseColor /= max(diffuseColor.a, .50);
    float highlight = smoothstep(.48, .66, ndl);
    baseColor.r += baseColor.g * (.068 + .17 * highlight);
    baseColor.b *= .87;
    baseColor = mix(baseColor * vec3(.70,.91,1.14), baseColor * vec3(1.25,1.16,.79), highlight);
    term = .23 + .56 * smoothstep(-.07,.06,ndl) + .21 * highlight;
  #endif
  vec2 cloudXZ = vStylWorldPos.xz - uLightDir.xz * vStylWorldPos.y / max(.28,uLightDir.y);
  vec2 drift = vec2(.82,.57) * uSkyTime * 1.15;
  float cloud = texture2D(uCoverage, (cloudXZ - drift) / 158.0).r;
  float cover = cloud * dot(uSkyWeights, vec3(.39,.31,.085));
  float lit = clamp(term * shadowMask * (1.0-cover), 0.0, 1.0);

  // ---- 亮部：底色 × 暖阳；暗部：底色 × 冷紫 ----
  vec3 litCol  = baseColor * uLightColor * uLightIntensity;
  vec3 darkCol = baseColor * uShadowTint;
  vec3 shaded  = mix( darkCol, litCol, lit );

  // ---- 假 GI：朝上 + 贴近地面 → 吃到草地反弹的绿光 ----
  // 只在"没被阳光直射"的部分生效（乘以 1.0 - lit*0.7）：
  // 若不加这个权重，整片地面会被均匀提亮，草纹细节全部糊掉（实测踩过）。
  float upness  = clamp( N.y, 0.0, 1.0 );
  float nearGnd = clamp( 1.0 - max( vStylWorldPos.y, 0.0 ) / uBounceHeight, 0.0, 1.0 );
  shaded += baseColor * uGroundTint * upness * nearGnd * ( 1.0 - lit * 0.7 ) * uBounceStrength;

  // ---- 环境项（替代被本模型忽略的 AmbientLight / HemisphereLight）----
  shaded += baseColor * uAmbientColor * uAmbientStrength;

  // ---- P3 像素级夜灯：双车灯 + 路灯，直接照在每一个真实表面上 ----
  // 没有几何贴片，所以地面 / 路沿 / 标线 / 积木 / 树干 / 车顶都按同一套世界坐标受光，
  // 柏油路面不可能再"盖住"光斑，也不存在任何矩形或梯形边界。
  vec3 nightGlow = vec3( 0.0 );

  if ( uHeadlightStrength > 0.001 ) {
    vec2 fwd = normalize( uHeadlightDir.xz + vec2( 0.0001 ) );
    vec2 sideAxis = vec2( -fwd.y, fwd.x );   // 车头横向轴：分离左右两束光
    vec3 dL = vStylWorldPos - uHeadlightPosL;
    vec3 dR = vStylWorldPos - uHeadlightPosR;
    float rL = length( dL.xz );
    float rR = length( dR.xz );

    // projFwd > 0 的硬门槛：只有车头前方的表面吃光，车门外侧 / 车身后方一律不亮
    float projL = dot( dL.xz, fwd );
    float projR = dot( dR.xz, fwd );
    float frontL = smoothstep( 0.0, 0.9, projL );
    float frontR = smoothstep( 0.0, 0.9, projR );

    // 宽柔光锥：cos 0.68~0.96 羽化，22 单位射程按 1.8 次幂衰减
    float coneL = smoothstep( 0.68, 0.96, dot( normalize( dL.xz + vec2( 0.0001 ) ), fwd ) )
                * pow( max( 0.0, 1.0 - rL / 22.0 ), 1.8 );
    float coneR = smoothstep( 0.68, 0.96, dot( normalize( dR.xz + vec2( 0.0001 ) ), fwd ) )
                * pow( max( 0.0, 1.0 - rR / 22.0 ), 1.8 );

    // 近处双灯分离：横向偏离各自灯轴的近场降权，10 单位外锥体自然交叠成一片
    float latL = dot( dL.xz, sideAxis );
    float latR = dot( dR.xz, sideAxis );
    float laneL = 1.0 - 0.5 * smoothstep( 0.35, 2.0, abs( latL ) ) * ( 1.0 - smoothstep( 3.0, 10.0, rL ) );
    float laneR = 1.0 - 0.5 * smoothstep( 0.35, 2.0, abs( latR ) ) * ( 1.0 - smoothstep( 3.0, 10.0, rR ) );

    // 灯头处平滑起光（不留断层空隙，也不在保险杠上糊成一坨）
    float nearL = smoothstep( 0.10, 0.85, rL );
    float nearR = smoothstep( 0.10, 0.85, rR );

    // 立体受光：竖直面迎光更亮、背光保留夜色对比；朝上的地面保底柔和漫反射
    float ndL = clamp( dot( N, normalize( vec3( -dL.x, max( 2.4, rL * 0.55 ), -dL.z ) ) ), 0.0, 1.0 );
    float ndR = clamp( dot( N, normalize( vec3( -dR.x, max( 2.4, rR * 0.55 ), -dR.z ) ) ), 0.0, 1.0 );
    float ground = clamp( N.y, 0.0, 1.0 );
    float faceL = mix( 0.08 + 0.92 * ndL, 0.44 + 0.56 * ndL, ground );
    float faceR = mix( 0.08 + 0.92 * ndR, 0.44 + 0.56 * ndR, ground );

    // 暖白卤素色：按底色明度调制能量，避免纯白硬加在绿草上把它推成灰白
    vec3 halogen = vec3( 1.0, 0.92, 0.76 );
    float lum = dot( baseColor, vec3( 0.299, 0.587, 0.114 ) );
    vec3 beamTint = halogen * ( 0.60 + 0.40 * smoothstep( 0.04, 0.55, lum ) );
    float beam = coneL * nearL * faceL * frontL * laneL
               + coneR * nearR * faceR * frontR * laneR;
    nightGlow += beamTint * beam * uHeadlightStrength * 0.34;
  }

  // 路灯：xyz = 挑臂末端灯箱的世界坐标（灯头正下方），w = 当前氛围亮度。
  // 主核半径 9.5 + 15.0 外晕双层叠加，边缘更柔、沿弯道连成连贯光带；中心压平不死白。
  for ( int i = 0; i < 12; i++ ) {
    vec4 lamp = uLamps[ i ];
    if ( lamp.w > 0.001 ) {
      vec2 delta = vStylWorldPos.xz - lamp.xz;
      float r = length( delta );
      float core = pow( max( 0.0, 1.0 - r / 9.5 ), 1.35 );
      float halo = pow( max( 0.0, 1.0 - r / 15.0 ), 2.2 );
      float radial = core * 0.60 + halo * 0.40;
      float vert = clamp( 1.0 - abs( vStylWorldPos.y - lamp.y ) / 8.5, 0.0, 1.0 );
      float nd = clamp( dot( N, normalize( vec3( -delta.x, 3.6, -delta.y ) ) ), 0.0, 1.0 );
      float ground = clamp( N.y, 0.0, 1.0 );
      float face = mix( 0.14 + 0.86 * nd, 0.44 + 0.56 * nd, ground );
      float center = 0.80 + 0.20 * smoothstep( 0.0, 3.2, r );
      nightGlow += vec3( 1.0, 0.72, 0.40 ) * radial * vert * face * center * lamp.w * 0.50;
    }
  }
  // Cool the cloud shadow before adding the artificial lights.
  shaded *= mix(vec3(1.),vec3(.74,.91,1.15),cover);
  shaded += nightGlow;

  // ---- P1 HDR 预算：受光部分封顶 0.98，HDR (>1.0) 余量只留给真正的自发光 ----
  // 没有这一步，白色石雕/车顶会被 litCol×1.25 推过 Bloom 阈值，造成全屏泛白。
  // MeshBasicMaterial（天空穹顶、展板屏幕、AO 贴片）不走本 shader，颜色天然 ≤1，安全。
  vec3 color = min( shaded, vec3( 0.98 ) );

  // ---- 自发光在封顶之后相加：HDR 只属于灯，尾灯/展板灯条靠它越过 1.05 阈值 ----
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
export function stylizeMaterial(material, options = {}) {
  if (!material || !material.isMeshStandardMaterial) return material;
  const wantWind = !!options.wind;
  const wantPaint = !!options.paint || /^car-paint-(body|hub)$/.test(material.userData.stylizeRole || '');
  const wasWind = !!material.userData.__stylizeWind;
  const wasPaint = !!material.userData.__stylizePaint;

  if (material.userData.__stylized &&
      (!wantWind || wasWind) && (!wantPaint || wasPaint)) return material;

  const useWind = wantWind || wasWind;
  const usePaint = wantPaint || wasPaint;
  material.userData.__stylized = true;
  material.userData.__stylizeWind = useWind;
  material.userData.__stylizePaint = usePaint;

  let vertBody = VERT_BODY;
  if (useWind) {
    vertBody = vertBody.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WIND_BODY);
  }
  if (usePaint) {
    vertBody = vertBody.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + PAINT_VERT_BODY);
  }
  const fragBody = usePaint
    ? FRAG_BODY.replace('vec3 baseColor = diffuseColor.rgb;', PAINT_BASE_COLOR)
    : FRAG_BODY;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    if (useWind || material.defines.MEADOW_GROUND || material.defines.LEAF_BRUSH) Object.assign(shader.uniforms, windUniforms);
    if (usePaint) Object.assign(shader.uniforms, paintUniforms);

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_HEAD +
        (material.defines.LEAF_BRUSH ? LEAF_HEAD : '') +
        (useWind ? WIND_HEAD : '') + (usePaint ? PAINT_VERT_HEAD : ''))
      .replace('#include <begin_vertex>', vertBody);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FRAG_HEAD + (usePaint ? PAINT_FRAG_HEAD : ''))
      .replace('#include <opaque_fragment>', fragBody);
  };

  const cacheKey = useWind && usePaint ? 'codepark-stylized-wind-paint-v1'
    : useWind ? 'codepark-stylized-wind-v1'
    : usePaint ? 'codepark-stylized-paint-v1' : 'codepark-stylized-v1';
  material.customProgramCacheKey = () => cacheKey;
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
export function updateStylize(sun, dt = 0) {
  // 风摆时钟与灯光同步推进：dt 缺省 0 时保持静止，兼容旧调用点。
  if (Number.isFinite(dt) && dt > 0) windUniforms.uTime.value += dt;
  if (!sun) return;
  uniforms.uLightIntensity.value = sun.intensity;
  uniforms.uLightColor.value.copy(sun.color);
  uniforms.uLightDir.value
    .copy(sun.position)
    .sub(sun.target.position)
    .normalize();
}

// 风线与草浪共用同一个时钟，避免出现"草在动、风线不动"的割裂感。
export function getWindTime() {
  return windUniforms.uTime.value;
}

// P3：把真实车灯 / 灯头的世界坐标写进共享 uniform。只改数值，不重新编译 shader。
// lamps 每项为 { x, y, z, w }，w 是该灯当前氛围亮度；最多取 12 盏。
export function updateNightLighting(state) {
  if (!state) return;
  if (state.headL) uniforms.uHeadlightPosL.value.copy(state.headL);
  if (state.headR) uniforms.uHeadlightPosR.value.copy(state.headR);
  if (state.dir) uniforms.uHeadlightDir.value.copy(state.dir);
  if (Number.isFinite(state.strength)) uniforms.uHeadlightStrength.value = state.strength;
  if (Array.isArray(state.lamps)) {
    for (let i = 0; i < LAMP_SLOTS; i++) {
      const src = state.lamps[i];
      const dst = uniforms.uLamps.value[i];
      if (src) dst.set(src.x, src.y, src.z, Number.isFinite(src.w) ? src.w : 0);
      else dst.set(0, 0, 0, 0);
    }
  }
}

// ------------------------------------------------------------
// 8. P2-2：氛围切换。只改 uniform / 灯光 / 雾 / 天空的色值，
//    绝不触碰 shader 注入链，所以 sunset 能精确还原傍晚品牌预设。
//    ctx 由 main.js 注入（sun / scene / renderer / ambient / hemi / sky），
//    缺省时仅更新共享 uniform —— Node 单测无需 DOM 也能验证还原。
// ------------------------------------------------------------
let transition;

// Capture the live values, including an interrupted transition. Allocate only
// when switching, never in the frame loop. The HUD can show the target at once.
function captureAtmosphere(ctx, apply) {
  const { sun, sunOffset, ambientLight, hemiLight, scene, renderer } = ctx;
  const vectors = [skyWeights, sun.color, sunOffset, hemiLight.color, hemiLight.groundColor,
    scene.fog.color, scene.background, uniforms.uShadowTint.value, uniforms.uGroundTint.value,
    uniforms.uAmbientColor.value];
  const values = [[sun,'intensity'], [ambientLight,'intensity'], [hemiLight,'intensity'],
    [scene.fog,'near'], [scene.fog,'far'], [renderer,'toneMappingExposure'],
    [uniforms.uAmbientStrength,'value'], [uniforms.uBounceStrength,'value'],
    ...uniforms.uLamps.value.map(light => [light,'w'])];
  if (ctx.lens) values.push([ctx.lens, 'emissiveIntensity']);
  const from = vectors.map(v => v.clone());
  const initial = values.map(([obj,k]) => obj[k]);
  apply();
  const to = vectors.map(v => v.clone());
  const final = values.map(([obj,k]) => obj[k]);
  return t => {
    for (let i=0; i<vectors.length; i++) vectors[i].copy(from[i]).lerp(to[i],t);
    for (let i=0; i<values.length; i++) {
      const pair = values[i];
      pair[0][pair[1]] = initial[i] + (final[i]-initial[i])*t;
    }
  };
}

export function changeAtmosphere(ctx, apply, immediate) {
  if (immediate) {
    transition = null;
    apply();
    return;
  }
  transition = { elapsed: 0, blend: captureAtmosphere(ctx, apply) };
  transition.blend(0);
}

export function updateAtmosphere(dt, reducedMotion) {
  if (!reducedMotion) skyClock.value += dt;
  if (!transition) return;
  transition.elapsed += dt;
  const t = reducedMotion ? 1 : Math.min(1, transition.elapsed / .85);
  transition.blend(t*t*(3-2*t));
  if (t === 1) transition = null;
}

export function setStylizeMood(mood, ctx = null) {
  const cfg = MOODS[mood] || MOODS.sunset;
  currentMood = MOODS[mood] ? mood : 'sunset';

  // shader 侧：只动颜色 / 强度数值，注入结构保持不变
  uniforms.uLightColor.value.setHex(cfg.lightColor);
  uniforms.uShadowTint.value.setHex(cfg.shadowTint);
  uniforms.uGroundTint.value.setHex(cfg.groundTint);
  uniforms.uAmbientColor.value.setHex(cfg.ambient);
  uniforms.uAmbientStrength.value = cfg.ambientStrength;
  uniforms.uBounceStrength.value = cfg.bounceStrength;
  uniforms.uHeadlightStrength.value = cfg.headlight;
  // 灯盏的 w 由 main.js 用 getStreetlightHeads() 的真实灯头坐标显式写入，
  // 这里不能给空槽位赋亮度，否则世界原点会出现一团凭空的假光。

  if (!ctx) return cfg;

  // 场景侧：平行光颜色 / 强度 / 角度（updateStylize 每帧从 sun 同步回 shader）
  if (ctx.sun) {
    ctx.sun.color.setHex(cfg.sunColor);
    ctx.sun.intensity = cfg.sunIntensity;
    if (ctx.sunOffset) ctx.sunOffset.set(cfg.sunOffset[0], cfg.sunOffset[1], cfg.sunOffset[2]);
  }
  if (ctx.ambientLight) ctx.ambientLight.intensity = cfg.ambientLight;
  if (ctx.hemiLight) {
    ctx.hemiLight.color.setHex(cfg.hemiSky);
    ctx.hemiLight.groundColor.setHex(cfg.hemiGround);
    ctx.hemiLight.intensity = cfg.hemiIntensity;
  }
  if (ctx.scene && ctx.scene.fog) {
    ctx.scene.fog.color.setHex(cfg.fog);
    ctx.scene.fog.near = cfg.fogNear;
    ctx.scene.fog.far = cfg.fogFar;
    if (ctx.scene.background) ctx.scene.background.setHex(cfg.background);
  }
  if (ctx.renderer) ctx.renderer.toneMappingExposure = cfg.exposure;
  if (ctx.applySky) ctx.applySky(cfg.sky);
  return cfg;
}

export function getStylizeMood() {
  return currentMood;
}
