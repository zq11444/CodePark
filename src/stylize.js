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
    label: '晴昼', bloom: 0.16,
    lightColor: 0xfff4e0, shadowTint: 0x829fae, groundTint: 0x96ad72,
    ambient: 0xc8d9f0, ambientStrength: 0.24, bounceStrength: 0.34,
    sunColor: 0xfff4e0, sunIntensity: 1.5, sunOffset: [42, 38, 22],
    fog: 0x9acbe2, fogNear: 58, fogFar: 280, background: 0x9fc8e8, exposure: 1.0,
    headlight: 0, lamp: 0,
    ambientLight: 0.42, hemiSky: 0xdcecff, hemiGround: 0x8fa87c, hemiIntensity: 0.9,
    sky: { top: '#007fb5', upper: '#198fc4', mid: '#47addb', warm: '#94d9ed', horizon: 0xcfe9f4 }
  },
  sunset: {
    label: '傍晚', bloom: 0.22,
    lightColor: 0xffd5ae, shadowTint: 0x68739f, groundTint: 0x83945c,
    ambient: 0x8794bd, ambientStrength: 0.20, bounceStrength: 0.28,
    sunColor: 0xffd5ae, sunIntensity: 1.25, sunOffset: [40, 26, 22],
    fog: 0xdca58f, fogNear: 75, fogFar: 250, background: 0x57608f, exposure: 1.02,
    headlight: 0.25, lamp: 0.18,
    ambientLight: 0.32, hemiSky: 0xffdfc0, hemiGround: 0x829677, hemiIntensity: 0.8,
    sky: { top: '#343b63', upper: '#62627f', mid: '#b47f91', warm: '#fbbd89', horizon: 0xefbd98 }
  },
  night: {
    label: '夜色', bloom: 0.32,
    lightColor: 0x9db2e2, shadowTint: 0x2b435f, groundTint: 0x3e4a70,
    ambient: 0x4a5a90, ambientStrength: 0.20, bounceStrength: 0.20,
    sunColor: 0xa8bce8, sunIntensity: 0.55, sunOffset: [-32, 30, -18],
    fog: 0x2b3765, fogNear: 48, fogFar: 192, background: 0x121a30, exposure: 1.10,
    headlight: 1.0, lamp: 1.0,
    ambientLight: 0.14, hemiSky: 0x4a5a90, hemiGround: 0x1e2742, hemiIntensity: 0.35,
    sky: { top: '#0d2242', upper: '#17365e', mid: '#234a70', warm: '#3b6089', horizon: 0x4b6c91 }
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
  uHeadlightUp:     { value: new THREE.Vector3(0, 1, 0) },
  uHeadlightStrength: { value: 0 },
  uBeamHorizon: { value: null },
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
#if defined(RIVER_REEDS) || defined(WOODLAND)
  uniform float uSkyTime;
#endif
#ifdef WOODLAND
  uniform vec3 uTreeFocus;
  uniform vec2 uPlantRange;
#endif
#ifdef MOSS_ROCK
  attribute float stoneHeight;
  varying float vStoneHeight;
#endif
varying vec3 vStylWorldPos;
#if defined(EDGE_BASE) || defined(EDGE_WOOD)
  varying float vTreeDetail;
#endif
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
  uniform float uMeadowFade;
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
    #ifdef MEADOW
      endDist = instanceColor.r;
      vColor.rgb = color.rgb;
      transformed.xz *= 1.22;
      // Lean partly out of a steep bank instead of burying the uphill blades.
      vec2 outward=instanceColor.gb;
      transformed.xz+=vec2(dot(colX.xz,outward),dot(colZ.xz,outward))
        * inversesqrt(scaleSq)*transformed.y*.56;
    #endif
    float fade = 1.0 - smoothstep(endDist - uMeadowFade, endDist, viewRange);
    transformed *= fade;
  #endif
}
`;

const VERT_BODY = /* glsl */`
#include <begin_vertex>
{
  #if defined(EDGE_BASE) || defined(EDGE_WOOD) || defined(EDGE_LEAVES) || defined(GROVE_BRUSH)
    float edgeDist = length(instanceMatrix[3].xz - uTreeFocus.xz);
    float edgeDetail = 1.0 - smoothstep(uEdgeRange.x, uEdgeRange.y, edgeDist);
    #if defined(EDGE_BASE) || defined(EDGE_WOOD)
      vTreeDetail = edgeDetail;
    #endif
  #endif
  #ifdef RIVER_REEDS
    float gust = sin(dot(position.xz, vec2(.58,.4)) - 1.8*uSkyTime);
    transformed.xz += vec2(.082,.057) * uv.y * gust;
  #endif
  #ifdef LEAF_BRUSH
    vec3 center = (instanceMatrix * vec4(position, 1.0)).xyz;
    vec3 right = vec3(viewMatrix[0].x, viewMatrix[1].x, viewMatrix[2].x);
    vec3 up = vec3(viewMatrix[0].y, viewMatrix[1].y, viewMatrix[2].y);
    #ifdef FOREST_EDGE
      up = vec3(0.0, 1.0, 0.0);
    #endif
    vec3 shift = right * brushOffset.x + up * brushOffset.y;
    #ifdef EDGE_LEAVES
      // Grow the cutout around its GLB emitter, leaving the underlying crown intact.
      shift *= edgeDetail;
    #elif defined(GROVE_BRUSH)
      shift *= (1.-edgeDetail)*(1.-smoothstep(96.,131.,edgeDist));
    #endif
    #ifndef FOREST_EDGE
      float gust = sin(dot(center.xz, vec2(.16,.11)) - uTime*2.6);
      shift.xz += vec2(.034,.023) * (gust + .24*sin(uTime*5.0 + center.y*8.0));
    #endif
    // Uniform tree scale: invert the instance rotation without a matrix inverse.
    transformed += (shift * mat3(instanceMatrix)) / length(instanceMatrix[0].xyz);
  #endif
  #ifdef WOODLAND
    vec2 root = instanceMatrix[3].xz;
    float clearance = smoothstep(.64, 2.08, distance(root,uTreeFocus.xz));
    transformed.y *= .12 + .88 * clearance;
    #ifdef FERN
      float breeze = sin(dot(root,vec2(.16,.11)) - uSkyTime*2.6);
      transformed.xz += vec2(.047,.032) * breeze * transformed.y;
    #endif
    transformed *= 1. - smoothstep(uPlantRange.x,uPlantRange.y,distance(root,cameraPosition.xz));
  #endif
  vec4 stylWorld = vec4( transformed, 1.0 );
  vec3 stylNrm   = objectNormal;
  #ifdef USE_INSTANCING
    stylWorld = instanceMatrix * stylWorld;   // InstancedMesh：必须先乘实例矩阵
    stylNrm   = mat3( instanceMatrix ) * stylNrm;
  #endif
  vStylWorldPos    = ( modelMatrix * stylWorld ).xyz;
  #ifdef MOSS_ROCK
    vStoneHeight = stoneHeight;
  #endif
  #ifdef MEADOW
    // Sampled once at planting time, independent of tuft yaw and wind.
    vec2 rootXZ = instanceColor.gb;
    vStylWorldNormal = vec3(rootXZ.x, sqrt(max(0., 1.-dot(rootXZ,rootXZ))), rootXZ.y);
  #else
    vStylWorldNormal = normalize( mat3( modelMatrix ) * stylNrm );
  #endif
}
`;

// ------------------------------------------------------------
// 4. 片元注入：替换 opaque_fragment，自己算最终颜色
// ------------------------------------------------------------
const FRAG_HEAD = /* glsl */`
varying vec3 vStylWorldPos;
#if defined(EDGE_BASE) || defined(EDGE_WOOD)
  varying float vTreeDetail;
#endif
#ifdef GARAGE_SIGHTLINE
  uniform vec4 uDriverFocus;
#endif
varying vec3 vStylWorldNormal;
#ifdef MOSS_ROCK
  varying float vStoneHeight;
#endif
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
uniform vec3  uHeadlightUp;
uniform float uHeadlightStrength;
uniform sampler2D uBeamHorizon;
#ifdef CAMP_LANTERN
  uniform vec3 uCampLantern;
#endif
uniform vec4  uLamps[ 12 ];

// Resolve the low beam in the chassis frame. A wide horizontal fan and a
// much narrower, downward-biased vertical lobe keep light below the crowns.
float headlamp(vec3 delta, vec3 side, vec3 normalWS, vec2 channel) {
  float ahead = dot(delta, uHeadlightDir);
  float dist2 = dot(delta, delta);
  if (ahead <= 0. || dist2 >= 22.*22.) return 0.;
  float lateral = abs(dot(delta, side));
  float height = dot(delta, uHeadlightUp);
  float width = .48 + .65 * ahead;
  if (lateral >= width) return 0.;
  float fan = 1. - smoothstep(.12 * width, width, lateral);
  float cutoff = 1. - smoothstep(-.055 * ahead, .40 + .10 * ahead, height);
  float lower = smoothstep(-.55 - .44 * ahead, -.18 - .18 * ahead, height);
  float r = sqrt(max(dist2, .0001));
  float falloff = smoothstep(.0, 1.45, ahead) * (1. - smoothstep(8., 22., r)) / (1. + .005 * dist2);
  // Two independent horizons in a horizontal fan, even on banked roads.
  vec2 fwd = normalize(uHeadlightDir.xz);
  float depth = dot(delta.xz, fwd);
  if (depth <= .01 || lower * cutoff <= 0.) return 0.;
  float across = dot(delta.xz, vec2(fwd.y, -fwd.x));
  vec2 uv = vec2(.5 + .5 * across/depth, depth/24.);
  vec4 shadows = texture2D(uBeamHorizon, uv);
  float horizon = dot(shadows.rg, channel) * 2. - 1.;
  float clearance = delta.y - horizon * depth;
  float penumbra = .065 + .014 * depth;
  float terrain = smoothstep(-penumbra, .12 * penumbra, clearance);
  float visibility = mix(.085, 1., min(terrain, 1. - dot(shadows.ba, channel)));
  // Soft wrap at grazing angles keeps grass readable. Back slopes stay dark.
  float facing = dot(normalWS, -delta) / r;
  float diffuse = smoothstep(-.16,.075,facing) * (.36 + .64 * sqrt(max(0.,facing)));
  return fan * cutoff * lower * falloff * diffuse * visibility;
}
`;

const FRAG_BODY = /* glsl */`
{
  #if defined(EDGE_BASE) || defined(EDGE_WOOD)
    // Complementary masks transition between the two solid meshes.
    float pixel=fract(52.982*fract(dot(floor(gl_FragCoord.xy),vec2(.06711,.00584))));
    #ifdef EDGE_BASE
      if(pixel<vTreeDetail) discard;
    #else
      if(pixel>=vTreeDetail) discard;
    #endif
  #endif
  #ifdef GARAGE_SIGHTLINE
    // Only cut away the parts of the garage between the chase camera and car.
    // Screen-space dithering keeps depth testing, opaque shadows and draw order.
    vec3 toCar = uDriverFocus.xyz - cameraPosition;
    vec3 toPart = vStylWorldPos - cameraPosition;
    float t = dot(toPart, toCar) / max(dot(toCar, toCar), .01);
    float lateral = length((toPart - t * toCar) * vec3(1., 1.5, 1.));
    #ifdef VILLAGE_SIGHTLINE
      // Village-only: strictly between camera and car, generous lateral margin
      // around the car, and never hollow out geometry right against the lens.
      float segment = smoothstep(.08, .14, t) * (1. - smoothstep(.80, .90, t));
      float clearCar = smoothstep(2.25, 3.05, lateral);
      float offLens = smoothstep(3.0, 5.5, length(toPart));
      float cut = (1.0 - clearCar) * segment * offLens * uDriverFocus.w;
    #else
      float keep = smoothstep(1.45, 1.98, lateral) * smoothstep(.50, .58, t);
      float cut = (1.0 - keep) * (1.0 - smoothstep(.89, .99, t)) * uDriverFocus.w;
    #endif
    if (cut > fract(52.982 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711, .00584))))) discard;
  #endif
  vec3 baseColor = diffuseColor.rgb;

  // ---- 法线：flatShading 必须用屏幕导数重建，否则会把作者故意的低多边形面磨圆 ----
  vec3 N;
  #ifdef FLAT_SHADED
    N = normalize( cross( dFdx( vStylWorldPos ), dFdy( vStylWorldPos ) ) );
    if ( dot( N, vStylWorldNormal ) < 0.0 ) N = - N;
  #else
    N = normalize( vStylWorldNormal );
  #endif
  #ifdef MEADOW_FLOWER
    N = vec3(0.0, 1.0, 0.0);
  #elif defined(DOUBLE_SIDED) && !defined(MEADOW)
    if ( ! gl_FrontFacing ) N = - N;
  #endif
  #ifdef EDGE_BASE
    vec3 crown=vStylWorldPos;
    float dab=texture2D(uCoverage,(crown.xz+crown.y*vec2(.54,.87))*.26).r;
    baseColor*=.83+.37*dab;
  #endif
  #ifdef PAINTED_TIMBER
    // Project pigment onto vertical boards, plaster and pitched tiles.
    vec3 w=vStylWorldPos;
    vec2 plane=abs(N.x)>abs(N.z)?w.zy:w.xy;
    if(abs(N.y)>.69) plane=w.xz;
    float pigment=texture2D(uCoverage,plane*vec2(.14,.22)).r;
    float dry=texture2D(uCoverage,plane*vec2(.62,2.1)).r;
    float value=dot(baseColor,vec3(.29,.58,.13));
    baseColor=mix(baseColor,vec3(value),.14)*vec3(.99,.953,.866)+vec3(.044,.037,.024);
    baseColor*=.849+.22*pigment+.067*dry;
    float tiles=step(.45,N.y)*(1.-step(.96,N.y))*(1.-step(.45,value));
    vec2 courses=vec2(plane.y*2.35,w.y*3.08);
    float glaze=texture2D(uCoverage,(floor(courses)+.5)*.117).r;
    baseColor*=mix(1.,.79+.46*glaze,tiles);
    #ifdef COTTAGE_WALL
      baseColor*=mix(vec3(.67,.74,.69),vec3(1.),smoothstep(10.95,12.5,w.y+pigment*.46));
    #endif
  #endif
  #ifdef COTTAGE_GLASS
    float sky=texture2D(uCoverage,vStylWorldPos.xy*.24+vStylWorldPos.zy*.14).r;
    vec3 pane=mix(vec3(.055,.121,.153),vec3(.22,.367,.39),sky);
    baseColor=mix(pane,baseColor,step(18.3,vStylWorldPos.y))*(.93-.66*uSkyWeights.z);
  #endif
  #ifdef MOSS_ROCK
    // Static world-space washes. The ground contact stays cool while
    // upward facets collect broken islands of sunlit moss and lichen.
    vec3 axis = N*N;
    vec3 p = vStylWorldPos;
    float wash = dot(axis,vec3(texture2D(uCoverage,p.zy*.34).r,
      texture2D(uCoverage,p.xz*.34).r,texture2D(uCoverage,p.xy*.34).r));
    float grain = dot(axis,vec3(texture2D(uCoverage,p.zy*1.68).r,
      texture2D(uCoverage,p.xz*1.68).r,texture2D(uCoverage,p.xy*1.68).r));
    float high = smoothstep(.06,.94,vStoneHeight);
    float moss = smoothstep(.82,.88,vStoneHeight*.85 + N.y*.15 + wash*.22 + grain*.12);
    vec3 slate = mix(vec3(.078,.113,.135),vec3(.31,.33,.27),high*.71 + wash*.18 + grain*.11);
    vec3 turf = mix(vec3(.042,.14,.061),vec3(.32,.49,.075),.50*wash+.34*grain+.16*high);
    baseColor = mix(slate,turf,moss) * (.71+.29*high);
    baseColor = mix(baseColor, vec3(.52,.56,.29), .42*smoothstep(.78,.94,grain*wash)*(1.-moss));
  #endif
  vec3 lampNormal = N;
  vec3 lampColor = baseColor;
  #if defined(MEADOW) || defined(MEADOW_GROUND)
    vec2 p = vStylWorldPos.xz;
    // Broad color patches also break up repetitions of the 20 m detail map.
    vec2 uv = p * vec2(1.0,-1.0);
    float patchValue = texture2D(uGrassMap, uv / 65.0 + .5).r;
    vec2 fieldUV = uv / uFieldScale.x + vec2(.08,-.06) * patchValue;
    vec2 slope = texture2D(uField, fieldUV).rg * 2.0 - 1.0;
    // Blender XY maps to world X/-Z. Project onto the local terrain plane.
    // Low beams see less micro-relief than the broad cel lighting.
    vec3 relief = vec3(slope.x, 0., -slope.y);
    relief -= N * dot(N, relief);
    // Let the actual hill set the grazing angle, never the tiled detail.
    float night = uSkyWeights.z;
    N = normalize(N + mix(.66, .22, night) * relief);
    float gust = meadowGust(p);
    vec3 meadow = mix(uPalette[0], uPalette[1], smoothstep(.19, 1.03, patchValue));
    meadow = mix(meadow, uPalette[3], .40 * gust);
    #ifdef MEADOW_GROUND
      // Preserve baked contact occlusion separately from the grass texture.
      meadow *= clamp(.79 + diffuseColor.g * .74, .66, 1.12) * mix(.44, 1., vColor.g);
      // Outer tiles encode trail coverage above 1 in red. The centre stays untouched.
      float crop = smoothstep(1.,1.9,vColor.b);
      vec3 wheat = mix(vec3(.32,.174,.035),vec3(.78,.54,.122),patchValue);
      vec3 bloom = mix(vec3(.065,.19,.025),vec3(.37,.53,.076),patchValue);
      meadow = mix(meadow,mix(wheat,bloom,smoothstep(2.1,2.9,vColor.b)),crop);
      float trail = smoothstep(1.04, 1.96, vColor.r);
      vec3 ochre = mix(vec3(.345,.201,.096),vec3(.68,.498,.277),patchValue);
      float fibers=texture2D(uCoverage,p*.21).r;
      float fleck=smoothstep(.61,.87,fibers);
      ochre*=.94+.15*fleck;
      meadow=mix(meadow,ochre*(.77+.46*diffuseColor.g),smoothstep(.04,.96,trail+(fibers-.5)*.35));
      if (vColor.b<-.8) {
        float d=vColor.b+6.;
        float stroke=texture2D(uCoverage,p*.13).r;
        float wear=texture2D(uCoverage,p*.52).r;
        float edge=d+(stroke-.5)*.065;
        float aa=clamp(fwidth(d),.025,.38);
        vec3 tar=mix(vec3(.135,.157,.162),vec3(.257,.281,.249),.62*patchValue+.38*stroke);
        tar*=.92+.15*wear;
        float paint=1.-smoothstep(.065,.085+aa,abs(edge-2.88));
        float junction=min(length(p-vec2(151.,-336.)),length(p-vec2(360.,-242.)));
        float fade=smoothstep(.3,5.,junction)*(1.-smoothstep(2.,9.,p.y));
        paint*=fade;
        if(p.x<360.) paint*=smoothstep(2.,4.,abs(p.y+115.));
        tar=mix(tar,vec3(.89,.81,.54),paint*(.49+.33*wear));
        tar=mix(tar,vec3(.415,.335,.186)*(.76+.38*stroke),smoothstep(3.12,3.4,edge));
        float vault=1.-smoothstep(36.,37.,abs(p.y+174.));
        tar=mix(tar,vec3(.155,.166,.152),vault*smoothstep(3.18,3.46,d));
        meadow=mix(meadow,tar,fade*(1.-smoothstep(3.52+vault,4.04+vault,edge)));
        N=normalize(mix(N,normalize(vStylWorldNormal),.82*(1.-smoothstep(3.1,3.6,d))));
      }
    #else
      meadow *= diffuseColor.g;
    #endif
    lampColor = meadow;
    // Cool the shadow side towards dusk without changing the shared lamp pass.
    float moon = 1.0 - smoothstep(.6, 1.2, uLightIntensity);
    baseColor = mix(meadow, meadow * vec3(.62,.83,1.0) + vec3(.0,.0,.055), moon);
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
    // Fade the outer edge of the moving shadow camera, not the world.
    vec2 rim = abs(vDirectionalShadowCoord[0].xy - .5);
    float edgeFade = smoothstep(.405, .495, max(rim.x, rim.y));
    shadowMask = mix(shadowMask, 1., edgeFade);
  #endif

  #if defined(MEADOW) || defined(MEADOW_GROUND)
    // Two soft-edged cel thresholds preserve the displacement brush strokes.
    float lightBand = .64 * smoothstep(.02,.24,ndl) + .36 * smoothstep(.43,.67,ndl);
    baseColor = mix(baseColor, uPalette[2], .51 * (1.0 - lightBand));
    term = .74 + .26 * lightBand;
  #endif
  #ifdef TRAIL_EXIT
    // Project compacted gravel across the asphalt ribbon and both terrain grids.
    float mouth = 0.;
    vec2 exitXZ = vStylWorldPos.xz - TRAIL_EXIT;
    if (abs(exitXZ.x) < 4.8 && exitXZ.y > -3. && exitXZ.y < 8.) {
      vec2 q = vStylWorldPos.xz;
      float wash = texture2D(uCoverage, q * vec2(.205,.145)).r;
      float grit = texture2D(uCoverage, mat2(.43,.32,-.32,.43) * q + wash * .052).r;
      float chips = texture2D(uCoverage, q * vec2(1.63,1.29) + grit * .08).r;
      float grain = .5 * wash + .32 * grit + .18 * chips;
      float bend = clamp(-exitXZ.y, 0., 2.);
      float across = abs(exitXZ.x - .13 * bend * bend);
      float track = 1. - smoothstep(.08, .41, abs(across - .98 + .085 * wash));
      // Broken asphalt, with scraps of tar left in the compacted aggregate.
      float edge = exitXZ.y + .09 * exitXZ.x + .36 * smoothstep(1.6,2.65,across) - .23 * track;
      float worn = edge + 1.08 * (grain - .49);
      float broken = smoothstep(-.38,-.26,worn);
      float dust = smoothstep(-2.3,.81,worn);
      mouth = (.58 * broken + .42 * dust) * (1. - smoothstep(4., 8., exitXZ.y));
      #ifdef MEADOW_GROUND
        mouth *= 1. - smoothstep(2.35, 3.05, across + .35 * (grain - .5));
      #endif
      vec3 aggregate = mix(vec3(.19,.161,.128), vec3(.29,.242,.18), .43 * grit + .57 * chips);
      aggregate *= .80 + .20 * smoothstep(-.30,-.17,worn);
      vec3 gravel = mix(aggregate, vec3(.53,.343,.173), smoothstep(-.35,2.38,mix(edge,worn,.43)));
      gravel *= .91 + .17 * grain + .065 * grit - .12 * track;
      baseColor = mix(baseColor, gravel, mouth);
      lampColor = mix(lampColor, gravel, mouth);
      N = normalize(mix(N, vec3(0.,1.,0.), mouth * .94));
      lampNormal = mix(lampNormal, N, mouth);
      term = mix(term, smoothstep(uTermLow, uTermHigh, uLightDir.y), mouth);
    }
  #endif
  #ifdef CULTIVATED
    vec2 cropXZ=vStylWorldPos.xz;
    float breeze=texture2D(uCoverage,cropXZ*vec2(.029,.069)-uSkyTime*vec2(.042,.021)).r;
    baseColor*=mix(vec3(.63,.65,.56),vec3(1.07,1.03,.93),smoothstep(.19,.73,breeze));
    term = .57 + .35 * term;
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
  float cover = cloud * dot(uSkyWeights, vec3(.43,.31,.085));
  // Skylight fills moon shadows. Local lamps are added separately below.
  shadowMask = mix(shadowMask, 1., .23 * uSkyWeights.z);
  float lit = clamp(term * shadowMask * (1.0-cover), 0.0, 1.0);

  // ---- 亮部：底色 × 暖阳；暗部：底色 × 氛围冷色 ----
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

  // The two headlights and the streetlights share the surface response.
  vec3 nightGlow = vec3(0.);
  if (uHeadlightStrength > .001) {
    vec3 side = cross(uHeadlightUp, uHeadlightDir);
    float beam = headlamp(vStylWorldPos - uHeadlightPosL, side, lampNormal, vec2(1.,0.))
               + headlamp(vStylWorldPos - uHeadlightPosR, side, lampNormal, vec2(0.,1.));
    nightGlow += vec3(1., .81, .53) * (beam / (1. + .35 * beam)) * uHeadlightStrength;
  }

  for (int i = 0; i < 12; i++) {
    vec4 lamp = uLamps[i];
    if (lamp.w <= .001) continue;
    vec3 toLamp = lamp.xyz - vStylWorldPos;
    float radius2 = dot(toLamp.xz, toLamp.xz);
    if (radius2 >= 15.*15. || toLamp.y <= 0.) continue;
    float r = sqrt(radius2);
    float core = 1. - smoothstep(.0, 9.5, r);
    float halo = 1. - smoothstep(.0, 15., r);
    float vert = smoothstep(.0, 1.5, toLamp.y) * (1. - smoothstep(5., 9., toLamp.y));
    float facing = max(0., dot(lampNormal, normalize(toLamp)));
    nightGlow += vec3(1., .72, .40) * (.6 * core + .4 * halo) * vert * sqrt(facing) * lamp.w * .68;
  }
  #ifdef CAMP_LANTERN
    // Local warm spill on the fabric, bedding and picnic blanket only.
    vec3 toLantern = uCampLantern - vStylWorldPos;
    float falloff = 1. - smoothstep(.15, 4.5, length(toLantern));
    float facing = .36 + .64 * max(0., dot(lampNormal, normalize(toLantern)));
    nightGlow += vec3(1., .51, .16) * facing * falloff * (.25*uSkyWeights.y + .79*uSkyWeights.z);
  #endif
  // Broken canopy shade on the Mosswood road follows the wind.
  vec2 woodUV=(vStylWorldPos.xz-vec2(-355.,126.))/vec2(142.,180.);
  float woodCover=1.-smoothstep(.51,1.10,length(woodUV));
  if (woodCover>.0) {
    vec2 p=vStylWorldPos.xz;
    float patches=texture2D(uCoverage,p*.031+drift*.0007).r;
    shaded*=mix(vec3(1.),vec3(.34,.58,.57),woodCover*(1.-.77*smoothstep(.48,.7,patches)));
  }
  // Cool the cloud shadow before adding the artificial lights.
  shaded *= mix(vec3(1.),vec3(.74,.91,1.15),cover);
  #ifdef PAINT_RIVER
    shaded = riverColor(shaded, vStylWorldPos, vUv, uSkyWeights, uSkyTime, cover, diffuseColor.a);
    lampColor = shaded * .40;
  #elif defined(MOSS_ROCK) || defined(WOODLAND)
    nightGlow *= .47;
  #elif defined(MEADOW)
    // The existing blade gradient also encodes how exposed the tip is.
    nightGlow *= .36 + .55 * smoothstep(.76, 1.22, diffuseColor.g);
  #elif defined(MEADOW_GROUND)
    #ifdef TRAIL_EXIT
      nightGlow *= mix(.61, 1., mouth);
    #else
      nightGlow *= .61;
    #endif
  #endif
  // Vault occlusion and warm pools from paired tunnel lights, independent
  // of the moving sun shadow map. Keep headlight contrast after dark.
  vec3 tube=vStylWorldPos-vec3(360.,11.,-174.);
  if(abs(tube.x)<6. && abs(tube.z)<37. && tube.y<9.3) {
    float shade=1.-smoothstep(23.,36.8,abs(tube.z));
    float dz=mod(tube.z+6.,12.)-6.;
    float pool=1.-smoothstep(.45,7.7,length(vec3(abs(tube.x)-4.35,(tube.y-3.3)*.82,dz)));
    shaded*=mix(vec3(1.),vec3(.17,.235,.295),shade);
    nightGlow+=vec3(1.,.58,.215)*pool*(.47+.21*uSkyWeights.z);
  }
  // Compress the reflectance so dark asphalt stays readable while blades
  // and foliage retain their pigment under warm artificial light.
  shaded += nightGlow * (lampColor + .018) / (lampColor + .34);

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
    if (material.defines.CAMP_LANTERN) shader.uniforms.uCampLantern = { value: material.userData.lantern };
    if (material.defines.GARAGE_SIGHTLINE) shader.uniforms.uDriverFocus = { value: material.userData.driverFocus };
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
    if (material.defines.ROAD_GRAIN) {
      // Use aggregate only as a value variation. Blender supplies the road palette.
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
        float grain = dot(texture2D(map, vMapUv).rgb, vec3(.3,.59,.11));
        diffuseColor.rgb *= .56 + 1.49 * grain;
      `);
    }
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
  if (state.up) uniforms.uHeadlightUp.value.copy(state.up);
  if ('horizon' in state) uniforms.uBeamHorizon.value = state.horizon;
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
  if (ctx.postfx) values.push([ctx.postfx, 'bloomStrength']);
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
  if (ctx.postfx) ctx.postfx.bloomStrength = cfg.bloom;
  if (ctx.applySky) ctx.applySky(cfg.sky);
  return cfg;
}

export function getStylizeMood() {
  return currentMood;
}
