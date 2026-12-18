# car_red_suv UV、palette 与轮组质感恢复报告

## 1. 连接自检

- 当前会话实际暴露 12 个 Blender MCP 工具：`mcp__blender__disable_telemetry`、`mcp__blender__execute_blender_code`、`mcp__blender__generate_3d`、`mcp__blender__generate_gaussian_world`、`mcp__blender__generate_image`、`mcp__blender__generate_video`、`mcp__blender__get_addon_status`、`mcp__blender__get_scene_info`、`mcp__blender__import_asset`、`mcp__blender__look`、`mcp__blender__record_trajectory_feedback`、`mcp__blender__search_assets`。
- MCP 实测结果：`get_addon_status` 与 `execute_blender_code` 均无法连接 `localhost:9876`。原错误：`Could not connect to Blender at localhost:9876. Make sure Blender is open and the addon's server is started`。因此本次没有伪称使用 MCP 建模。
- 实际建模方式：按任务许可使用已有 Blender 后台程序 `D:\Software\Blender\blender-5.3.1-windows-x64\blender.exe`，经 Blender Core 的 `run_in_blender.py` 执行。版本实测 `5.3.1`，Python `3.13.13`，`background=true`。
- 后台环境实测：渲染引擎 `BLENDER_EEVEE`，可用引擎还包括 `BLENDER_WORKBENCH`、`CYCLES`；未安装插件、未修改 Blender 环境。
- 正式源文件重开实测：Scene=`Car_Classic`，文件=`D:\GitHub\CodePark\assets\vehicles\car_red_suv.blend`；`METRIC`、`scale_length=1.0`、`length_unit=METERS`。
- 正式 Scene 含 35 个对象：28 个车辆 Mesh、6 个层级 Empty、1 个 `Preview_Key_Light`；集合为 `Car_Classic_Asset`、`Collection`。所有车辆 Mesh 的 modifiers 实测均为空，未包含预览相机。
- 用户实时 Blender 文件与 Scene：因 MCP 连接失败而「未获取」。所有编辑均在独立后台工作副本完成，未打开或覆盖 `D:\Software\Blender\project\demo.blend`。
- 实际调用技能：`blender-core`、`vehicle-artist`、`asset-optimization`、`blender-export-pipelines`、`blender-rendering`、`blender-asset-qa`；几何检查、渲染、导出和回导均由后台真实执行。

## 2. 参数对照

| 项目 | 旧实测 | 本次目标 | 正式源模型实测 | GLB / 独立回导实测 |
|---|---:|---:|---:|---:|
| 整车三角面 | 2,715 | 4,200–5,200，硬上限 5,500 | 4,629 | 4,629 / 4,629 |
| Body 所属三角面 | 1,659 | 保留车身并恢复静态轮拱 | 2,469 | 2,469 / 2,469 |
| 每轮旋转网格三角面 | 264 | 恢复轮胎与轮毂层次 | 540 = 412 + 128 | 540 / 540 |
| 每侧静态轮拱 | 0 | 放入 Body，不跟转 | 205 | 205 / 205 |
| `Body_Painted` | 350，无 UV | 保留主壳，仅去除退化面 | 348，UV0 | 348 / 348 |
| GLB 节点 / Mesh / primitives | 30 / 24 / 26 | 保留 Web 分组 | 34 个车辆节点、28 个 Mesh | 34 / 28 / 34 |
| 材质数 | 6 | 优先维持 6 | 6 | 6 / 6 |
| 宽 × 长 × 高 | 2.369999886 × 3.700000048 × 1.586444974 m | 保持原装配 | 2.369999886 × 3.700000048 × 1.586444944 m | 同源模型，误差 < 1e-6 m |
| GLB 轮心 | `[±1.02,0.28,±1.1]` | 不变 | 与目标一致，误差 < 1e-5 m | 与目标一致 |
| 轮胎半径 | 约 0.4 m | 0.4 m | 0.399999976 m | 0.399999976 m |
| 轮胎主体宽 | 约 0.3 m | 0.3 m | 0.299999997 m | 0.299999997 m |
| 四轮世界最低点 | 约 0 | 浮点容差内为 0 | 2.980232239e-8 m | 2.980232239e-8 m |
| 轮毂/轮胎外盖间距 | 约 0.015 m | 重新实测、避免共面 | 0.015000001 m | 0.015000001 m |
| `wheelDrop / groundLift` | 0.12 / 0.12 | 不变 | 0.12 / 0.12 | 0.12 / 0.12 |
| 车漆 UV0 | 无 | 有限、非零面积、方向正确、可导出 | UVMap，1,044 个 Blender 循环 | `TEXCOORD_0`，727 个导出 UV 顶点 |
| palette | 无 | 内嵌、Nearest、sRGB | 128×4、packed、sRGB、Closest | PNG 128×4、内嵌、min/mag=9728 |

### 优化后逐网格预算

| Mesh | 三角面 | 材质槽 | 父级 | 状态 |
|---|---:|---:|---|---|
| `Body_Painted` | 348 | 1 | `Car_Body` | ✓ |
| `Body_Trim` | 887 | 3 | `Car_Body` | ✓ |
| `Body_Glass_And_Vents` | 216 | 1 | `Car_Body` | ✓ |
| `Cell_Cage_01/02/03` | 36 / 36 / 36 | 各 1 | `Car_Body` | ✓ |
| `Cell_Energy_01/02/03` | 18 / 18 / 18 | 各 1 | `Car_Body` | ✓ |
| `Headlight_L/R` | 6 / 6 | 各 1 | `Car_Body` | ✓ |
| `Front_And_Roof_Light_Details` | 8 | 1 | `Car_Body` | ✓ |
| `Taillight_L/R` | 4 / 4 | 各 1 | `Car_Body` | ✓ |
| `Blinker_L/R` | 4 / 4 | 各 1 | `Car_Body` | ✓ |
| `WheelArch_FL/FR/RL/RR` | 各 205 | 各 1 | `Car_Body` | ✓ |
| `Wheel_FL/FR/RL/RR_Tire` | 各 412 | 各 2 | 对应 Wheel | ✓ |
| `Wheel_FL/FR/RL/RR_Hub` | 各 128 | 各 1 | 对应 Wheel | ✓ |
| **合计** | **4,629** | **6 个共享材质** | Root 五组 | **预算内** |

## 3. 建模纪要

1. 以旧 `car_red_suv.blend` 为装配基准，没有重导参考整车覆盖 Root、轮心或贴地补偿。
2. 证明当前与参考车漆网格均为 569 顶点、350 个同序三角面，仿射最大顶点误差 `1.322462802e-7 m`，据此直接恢复 UV0。
3. 保留主车壳，只删除 2 个零面积面；修复参考 UV 中 148 个零面积 UV 三角形。
4. 恢复暖暗防护件与中性机械件 palette，图像打包进 `.blend` 并嵌入 GLB。
5. 从参考恢复轮胎肩部/侧壁与轮毂外唇/内凹，四轮仍各为轮胎、轮毂两个直接旋转 Mesh。
6. 增加四个 `WheelArch_*` 到 `Car_Body`，没有加入轮 pivot 的旋转列表。
7. 删除四个轮拱细条退化面、8 个完全重复灯细节面和不可见孤立线/点，整车最终 4,629 三角面。
8. 居中两个 Blinker 原点，世界几何最大移动误差仅 `2.980232239e-8 m`。
9. 检查 0、±0.275、±0.55 rad 五个转向姿态，轮拱保持静止，轮毂未穿轮拱。
10. 使用 plain glTF 导出；仅将 palette sampler 从 Blender 固定的 9984 规范为项目要求的 9728，BIN 哈希不变。
11. 正式 `.blend` 已重开，正式 GLB 已在空后台 Scene 独立回导并逐项比较。

## 4. UV / 材质专项

### UV0 方向与修复

- Blender 内部坐标与 glTF 的实测关系为 `V_blender = 1 - V_glTF`。预览使用 `Texture Coordinate.UV → Separate XYZ.Y → ColorRamp`，在 Blender 中以 V=1 显示亮色、V=0 显示深色；导出后 Web 端恢复为 `uv.y=0` 亮、`uv.y=1` 暗。
- GLB 实测 UV 范围为 U/V 均 `[0,1]`，无 NaN、无零面积 UV 三角形，回导同样通过。
- 正式 GLB 采样：车顶高 10% 顶点平均 `uv.y=0.054540930`；前部发动机盖区域平均 `0.475503385`；低车身 10% 顶点平均 `0.812096907`。方向符合 Web 渐变契约。
- 参考 UV 自带 148 个零面积三角形：128 个面仅微调 U，21 个水平共线面微调 V，幅度 `0.0001 UV`；最终零面积数为 0。
- palette 常量色格用 `0.00001 UV` 的微三角形避免零面积；无贴图辅助 Mesh 使用独立小 UV 岛。未添加空 `TEXCOORD_1`。
- **结构例外**：参考对称/折叠 UV 复用仍保留，QA 粗略栅格报告约 100% UV overlap。当前用途是 V 方向连续车漆渐变和 palette 取色，不是唯一烘焙 UV；未来若烘焙 AO/法线，需要另行展开。

### palette 与材质

| 区域 | 实测颜色 / 设置 | 证据 |
|---|---|---|
| 车身防护件 `Body_Trim` | `#574e37` | GLB 1,833 个 UV 顶点采样均命中该色 |
| 电池护架 `Cell_Cage_*` | `#575a5e` | 三个护架均只命中中性机械色 |
| 静态轮拱 `WheelArch_*` | `#574e37` + `#575a5e` | 每拱两类参考色均保留 |
| 轮胎机械区域 | `#575a5e` | 每轮 224 个 textured UV 顶点；橡胶仍用独立 `M_Tire` |
| palette 图像 | 128×4 PNG、sRGB、Nearest | `.blend` packed；GLB 内嵌；min/mag 均 9728 |

- 保留 6 个材质：`M_Body`、`M_Glass`、`M_Headlight`、`M_Taillight`、`M_Tire`、`M_Trim`。`M_Body` 保持独立纯色，未把预览渐变节点导出。
- `M_Body`：Roughness `0.6`、Metallic `0`；`M_Trim`：Roughness `0.78`、Metallic `0`；`M_Tire`：Roughness `0.9`，保留较稳的深灰橡胶色。
- `Headlight_L/R` 使用独立 `M_Headlight`，Emission Strength `2.4`；`Taillight_L/R` 使用独立 `M_Taillight`，Strength `1.5`。
- `Blinker_L/R` 仍使用既有 `M_Headlight`，未新增第七个 `M_Blinker`；后续闪烁状态由 Web 决定。四个主灯及两个 Blinker 的原点均已实测位于各自几何中心。
- Roughness/Metallic 主要用于 Blender 观察和资产完整性；CodePark 当前自定义 shader 不输出完整 PBR 响应，浏览器最终质感仍需 Web 会话验证。

## 5. QA 结果

| 检查 | 结果 | 实测证据 |
|---|---|---|
| 版本、Scene、单位 | ✓ | Blender 5.3.1 后台；`Car_Classic`；METRIC / 1.0 / METERS |
| 尺寸与贴地 | ✓ | 宽 2.369999886、长 3.700000048、高 1.586444944 m；四轮最低点 `2.98e-8 m` |
| 三角面预算 | ✓ | 源模型 / GLB / 回导均 4,629，位于 4,200–5,200 内 |
| Root 与轮组层级 | ✓ | Root 直接子级恰好五组；每轮恰好两个直接旋转 Mesh；轮拱归 Body |
| Scale / Rotation | ✓ | 所有车辆对象 Scale=`(1,1,1)`，Rotation=`(0,0,0)`；源网格无 modifiers |
| 退化几何与 UV | ✓ | 几何零面积面 0；UV 非有限值 0；零面积 UV 三角形 0 |
| 拓扑与开放边 | ✓（结构例外） | n-gon=0、非流形边=0、wire/loose=0、零长边=0、绕序不一致边=0、反向封闭岛=0；`boundary_edges=7,399` 为参考开放/分裂结构，`duplicate_verts=3,078` 为硬边/UV 分裂，已结合四视图复核 |
| 法线与镜像 | ✓ | 轮组变换后法线最小对齐点积 `0.999999821`；未发现可见反面 |
| UV 方向与 palette | ✓ | GLB 回导 UV0 保持；palette 内嵌、128×4、sRGB、min/mag=9728 |
| 灯具与发光 | ✓ | 前灯 2.4、尾灯 1.5；材质独立；Blinker 角色已记录 |
| GLB 独立回导 | ✓ | 交付对比 `40/40 PASS`；GLB 合同检查 `18/18 PASS` |
| 项目测试 | ✓ | `node --check vehicles.js` 通过；23+40+30+174 = **267/267 PASS** |
| 四视图、UV、轮组读图 | ✓ | 六张正式 PNG 均存在、非空并逐张读取；另有五姿态接触表、随机色和线框图 |
| `blender-asset-qa` 原始状态 | **✗** | 清理前 163 errors / 36 warnings；清理后 `pass=false`，23 errors / 32 warnings。例外逐项如下，未隐藏原始状态 |
| Three.js 浏览器最终效果 | 未获取 | 本建模会话未进行浏览器验收，由 Web 会话完成 |

### 原始 QA 的 23 个剩余条目及复核

| 类别 | 数量 | 复核结论 |
|---|---:|---|
| `Headlight_L/R` 各自相邻面 | 2 对 | 同一对象内的平面四边形被分裂顶点拆开，属于 2 对相邻面误报；未见可见闪烁。 |
| `Headlight_L<->Headlight_R` 中央灯带 | 2 对旧资产继承的跨对象中央灯带重合面 | 两个灯对象在中央灯带完全重合，且共用材质与深度值；为保留既有灯罩原点和 Web 灯位而显式接受，不是本轮新增，四视图未见可见闪烁。 |
| `Body_Trim` 分离件 | 7 | 参考车独立防护/安装小片，随机色和实体图未见异常悬浮。 |
| `Body_Glass_And_Vents` 分离件 | 10 | 独立通风口面片，属于原装配；未为了数值归零而焊接到车壳。 |
| `Cell_Cage_*` 分离件 | 3 | 开放电池护架小件，后 3/4 与顶视图结构清楚。 |

- 共面报告的 3 个 error 条目对应上述 4 对三角形，其余 20 个 error 为分离件。
- 32 个 warnings 包括：硬边/UV 分裂产生的重复顶点、已说明的参考 UV overlap、7 对内部 back-to-back 接触，以及 11 个内部 enclosed 零件。没有未审阅的错误类别或新增材质/贴图错误。
- 开放电池架、轮拱边界和内部装配接触属于结构例外；孤立线/点、退化面、完全重复面已清理。
- QA Wireframe 辅助图曾出现框外细线；正式源网格实测 `MODIFIERS=[]`，包围盒内无对应额外顶点，GLB 也没有 Wireframe 辅助对象或相机/灯光。
- 证据：`D:\WorkSpace\Agent\reference-analysis\modeling-work\stage4_validation.json`、`formal_delivery_validation.json`、`final_project_tests.log`、`stage4_qa_after_cleanup.json`。

### 逐张读图结论

| 图像 | 结论 |
|---|---|
| `car_red_suv_front_3q.png` | 车身斜面、前灯、轮胎肩部与轮毂层次清楚，未见共面闪烁或破损。 |
| `car_red_suv_side.png` | 四轮比例与接地稳定，轮胎/轮拱装配可读，未见轮毂穿插。 |
| `car_red_suv_top.png` | 整车完整入镜，开放尾架、通风口与轮组位置明确。 |
| `car_red_suv_rear_3q.png` | 开放式电池架保留，未添加尾门；未见意外露空或切割残留。 |
| `car_red_suv_uv_preview.png` | 车顶/发动机盖亮、低车身暗，渐变连续，未见修复接缝或错向。 |
| `car_red_suv_wheel_detail.png` | 轮胎侧壁/肩部、轮毂外唇、内凹和中性机械区域均可见。 |
| `stage4_steering_contact.png` | 五个转向姿态逐一检查，轮拱不跟转，未见可见轮胎/轮拱穿插。 |

## 6. 产物清单

正式文件已替换；备份未覆盖。以下大小均为最终实测字节数。

| 产物 | 绝对路径 | 字节数 |
|---|---|---:|
| Blender 源文件 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv.blend` | 181,801 |
| glTF 2.0 binary | `D:\GitHub\CodePark\assets\vehicles\car_red_suv.glb` | 397,856 |
| 前 3/4 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv_front_3q.png` | 716,367 |
| 侧面 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv_side.png` | 714,193 |
| 顶部 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv_top.png` | 721,899 |
| 后 3/4 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv_rear_3q.png` | 712,320 |
| UV 渐变预览 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv_uv_preview.png` | 613,537 |
| 轮组特写 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv_wheel_detail.png` | 765,598 |
| 参考来源与 MIT 许可 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv_reference_LICENSE.md` | 1,726 |
| 本报告 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv_report.md` | 18,114 |

### 原始备份

| 文件 | 绝对路径 | 字节数 | SHA-256 |
|---|---|---:|---|
| 原始 `.blend` | `D:\WorkSpace\Agent\reference-analysis\modeling-backup\car_red_suv.blend` | 153,803 | `eb4db2905c30ae0b602079b0bf4d640b70839fa3ec4409a7113eac447789e89e` |
| 原始 `.glb` | `D:\WorkSpace\Agent\reference-analysis\modeling-backup\car_red_suv.glb` | 147,172 | `45fc3ebfeaa316cd95c1cbd7287ce1314e2eb7eba98bf0e1fb87c79f9504dd84` |
| 原始报告 | `D:\WorkSpace\Agent\reference-analysis\modeling-backup\car_red_suv_report.md` | 10,834 | `5e52b8beae80e39e6bb3c196a192fdec004ae6cd3ade51a8a67c3ba2c8d97fa2` |

## 7. Web 接口、来源与未决项

### 给 Web 会话的接口

- 车型 ID：`redSUV`；资源名：`car_red_suv`。
- Root：`Car_Root → Car_Body + Wheel_FL + Wheel_FR + Wheel_RL + Wheel_RR`，直接子级只能保持这五组。
- 每个 `Wheel_*` 的直接旋转 Mesh 仍为 `Wheel_*_Tire` 与 `Wheel_*_Hub`；轮 pivot 位于轮心。
- `WheelArch_FL/FR/RL/RR` 为 `Car_Body` 下的静态 Mesh，不得加入轮子滚动/转向列表。
- GLB 轮心：`[±1.02,0.28,±1.1]`；`wheelDrop=0.12`、`groundLift=0.12`。继续同步补偿车底 AO 与轮斑，不要把轮 pivot 强制归零。
- `Body_Painted` 提供 `TEXCOORD_0`：Web `uv.y=0` 对应亮上部，`uv.y=1` 对应暗下部。无 UV 的旧 GLB 应继续走纯色回退。
- 灯材质：`M_Headlight=2.4`、`M_Taillight=1.5`；Blinker 当前共享 `M_Headlight`。未新增 `M_Blinker` 或额外悬挂动画。
- GLB：+Y Up、Apply Modifiers、Export Normals、UV、仅 Root 层级，无相机/预览灯光、无 Draco、无 meshopt；唯一扩展为 `KHR_materials_emissive_strength`。
- Blender 前向 -Y，glTF 前向 +Z；FL/RL 在 +X，FR/RR 在 -X。

### 参考来源与许可证

- 在线作品：<https://bruno-simon.com/>。
- 开源仓库：<https://github.com/brunosimon/folio-2025>，审查 commit `70764a94756cc4de564e493c8ba46c4b5fe03ed1`。
- 几何来源：`static/vehicle/default.glb`；本地真实路径 `D:\WorkSpace\Agent\reference-analysis\reference\folio-2025\static\vehicle\default.glb`。
- palette 来源：上述 GLB 的嵌入图像；提取文件 `D:\WorkSpace\Agent\reference-analysis\evidence\reference-palette.png`。
- 原始许可：`D:\WorkSpace\Agent\reference-analysis\reference\folio-2025\license.md`；交付副本 `D:\GitHub\CodePark\assets\vehicles\car_red_suv_reference_LICENSE.md`。

MIT License

Copyright (c) 2025 Bruno Simon

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

### 未决项与工作树说明

- 车漆渐变、palette 在自定义 shader 中的最终色彩、阴影/AO/轮斑贴地、夜间灯光与轮子运动表现，必须由 Web 会话在 Three.js 中实测；本报告只证明 Blender 资产、GLB 和独立回导。
- 参考 UV 的对称复用已明确记录；若后续需要唯一烘焙 UV，需另开 UV 任务，不能把当前 UV0 当作烘焙展开。
- 当前工作树分支实测为 `feat/web-quality-polish`。其中 `main.js`、`stylize.js`、`vehicles.js`、`camera.js`、`tracks.js` 及相关测试属于并行 Web 会话的改动，不属于本建模会话。本建模会话只替换/新增 `assets/vehicles` 中本报告列出的文件，未提交、推送、合并或创建 PR。
