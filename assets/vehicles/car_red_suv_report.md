# car_red_suv 最小轮组修正版与 CodePark 实测报告

## 1. 连接自检

- 建模阶段 Blender MCP 连接通过：插件 `2.3`、协议 `19/19`、Blender `5.3.1`，可读取场景并执行建模。
- 当时实际工具名（共 12 个）：`mcp__blender__disable_telemetry`、`mcp__blender__execute_blender_code`、`mcp__blender__generate_3d`、`mcp__blender__generate_gaussian_world`、`mcp__blender__generate_image`、`mcp__blender__generate_video`、`mcp__blender__get_addon_status`、`mcp__blender__get_scene_info`、`mcp__blender__import_asset`、`mcp__blender__look`、`mcp__blender__record_trajectory_feedback`、`mcp__blender__search_assets`。
- 单位实测：`METRIC`、`scale_length=1.0`、`length_unit=METERS`。初始 `Scene` 有 16 个对象，当前文件为 `D:\Software\Blender\project\demo.blend`。
- 后续修整阶段 MCP 工具被会话移除；使用同目录 Blender 5.3.1 后台进程完成实测、渲染和导出，未安装插件或修改环境。

## 2. 参数确认表

第五款 `redSUV` 继承 CodePark commit `fa4e810956e207e5684bb3c6674f0333cef4b2bf` 的 classic 驾驶与轮组配置。模型数据通过世界顶点、独立 GLB 回导和 Three.js 实际装配实测。

| `vehicles.js` 字段 | 目标值 | 模型实测 |
|---|---|---|
| `id` | `redSUV` | `redSUV`（第五款，车库索引 4） |
| `name` | 小红越野车 | 小红越野车 |
| `desc` | Bruno Simon 参考造型 · 独立 GLB | 与运行时一致 |
| `dot` | `#ff7864` | 未获取（UI 字段；`M_Body` 为 `#ff7864`） |
| `color` | `0xff7864` | `M_Body` 实测 `0xff7864` |
| `width` | 2.34 m | 2.369999886 m（含轮毂外凸） |
| `length` | 3.7 m | 3.700000048 m |
| `wheelRadius` | 0.4 m | 四轮均 0.400000040 m |
| `wheelWidth` | 0.3 m | 轮胎主体均 0.299999952 m |
| `wheelOffsets` | `[[1.02,1.1],[-1.02,1.1],[1.02,-1.1],[-1.02,-1.1]]` | GLB `[x,z]` 实测 `[[1.019999981,1.100000023],[-1.019999981,1.100000023],[1.019999981,-1.100000023],[-1.019999981,-1.100000023]]`，顺序 FL/FR/RL/RR |
| `aoWidth` | 3.4 m | 未获取（由 CodePark 运行时配置提供） |
| `aoLength` | 4.1 m | 未获取（由 CodePark 运行时配置提供） |
| `mass` | 35 | 未获取（由 CodePark 驾驶配置提供） |
| `maxSpeed` | 16 | 未获取（由 CodePark 驾驶配置提供） |
| `maxReverse` | 7 | 未获取（由 CodePark 驾驶配置提供） |
| `accel` | 22 | 未获取（由 CodePark 驾驶配置提供） |
| `reverseAccel` | 17 | 未获取（由 CodePark 驾驶配置提供） |
| `drag` | 1.0 | 未获取（由 CodePark 驾驶配置提供） |
| `brakeDamp` | 5.5 | 未获取（由 CodePark 驾驶配置提供） |
| `wheelbase` | 2.2 m | 2.200000048 m |
| `maxSteer` | 0.55 | 未获取（由 CodePark 驾驶配置提供） |

补充实测：轮距 `2.039999962 m`，车高 `1.586444974 m`。GLB 轮心本地高度从 `0.40` 调整为 `0.28 m`，即下移 `0.12 m`；根节点补偿高度为 `0.12 m`，因此四轮世界最低 Z 仍为 `0.0 m`。轮毂外盖比轮胎外盖多外凸约 `0.015 m`。

## 3. 建模与接入纪要

1. 撤掉上一轮新增的重甲轮拱、尾门、后窗、牌照面板和实心保险杠，恢复参考车原始外观。
2. 下载并查看参考 `default.glb` 的真实车尾，不再把开放式电池架替换成厢式尾门。
3. 阅读参考项目 `PhysicsVehicle.js` 与 `VisualVehicle.js`，核对轮半径、悬挂和轮组装配方式。
4. 按参考源码补全四轮，实测参考轮心世界高度为 `0.407175899 m`。
5. 按当前车身纵向缩比，参考轮心约为 `0.280967741 m`，对应从原轮心下移约 `0.119 m`。
6. 采用轮组本地下移 `0.12 m`，不再切割或重建车壳。
7. 轮毂外盖相对轮胎外盖外凸约 `0.015 m`，消除共面闪烁来源。
8. 每轮保持“轮胎 + 轮毂”两个子网格，轮距、轴距、轮半径和轮胎宽度不变。
9. 根节点增加 `wheelDrop=0.12`、`groundLift=0.12`，使实际轮胎世界最低点保持 0。
10. 生成并逐张检查前 3/4、侧面、顶部和后 3/4 四张 EEVEE 图。
11. 导出 +Y Up、无相机/灯光、无 Draco 的 GLB，并完成独立回导验证。
12. 在 CodePark 中同步补偿根高度、车底 AO 与轮斑；作为第五款 `redSUV` 加入车库，默认 `classic` 保持程序建模。

## 4. 自检结果（8 条）

| # | 结果 | 实测证据 |
|---|---|---|
| 1 | ✓ | 长 `3.700000048 m`、宽 `2.369999886 m`、高 `1.586444974 m`，均在原规格容差内。 |
| 2 | ✓ | 四轮世界最低 Z 均为 `0.000000000 m`；轮组本地下移与根高度补偿相等。 |
| 3 | ✓ | 原模型 / GLB / 回导均为 `2,715 / 2,715 / 2,715` 三角面，低于 3,000。 |
| 4 | ✓ | `Car_Root` 直接子级为 `Car_Body`、`Wheel_FL`、`Wheel_FR`、`Wheel_RL`、`Wheel_RR`；回导一致。 |
| 5 | ✓ | 30 个车辆物体与 1 个预览灯光均为单位 Scale；车辆 Rotation Euler 为 0；回导均为单位 Scale。 |
| 6 | ✓ | `Taillight_L/R` 独立使用 `M_Taillight`，红色 Emission、Strength `1.5`；回导材质完整。 |
| 7 | ✓ | GLB 独立回导成功：30 节点、24 网格、26 primitives、2,715 三角面；无相机、灯光、Draco。 |
| 8 | ✓ | 前 3/4、侧面、顶部、后 3/4 四张最终图均已读图检查，大小为 714,258 / 688,629 / 728,804 / 715,854 字节。 |

8 条全部通过，无 ✗。轮拱内侧保留参考装配的接触面，本版验收依据为实际四视图和运行画面，不再宣称所有内部 BVH 接触均为零。

## 5. 产物清单

| 产物 | 绝对路径 | 实测大小 |
|---|---|---:|
| Blender 源文件（最小轮组修正版，含预览灯光） | `D:\GitHub\CodePark\assets\vehicles\car_red_suv.blend` | 153,803 bytes |
| glTF 2.0 binary | `D:\GitHub\CodePark\assets\vehicles\car_red_suv.glb` | 147,172 bytes |
| 前 3/4 观察图 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv_front_3q.png` | 714,258 bytes |
| 侧面观察图 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv_side.png` | 688,629 bytes |
| 顶部观察图 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv_top.png` | 728,804 bytes |
| 后 3/4 观察图 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv_rear_3q.png` | 715,854 bytes |
| 七段交付与运行报告 | `D:\GitHub\CodePark\assets\vehicles\car_red_suv_report.md` | `10688 B   ` |

GLB 实测：147,172 字节、glTF 2.0、30 节点、24 mesh、26 primitive、2,715 三角面；所有 primitive 含 POSITION/NORMAL；唯一扩展为 `KHR_materials_emissive_strength`。

接入相关文件：
- `D:\GitHub\CodePark\vendor\examples\jsm\loaders\GLTFLoader.js`
- `D:\GitHub\CodePark\vendor\examples\jsm\utils\BufferGeometryUtils.js`
- `D:\GitHub\CodePark\vehicles.js`
- `D:\GitHub\CodePark\main.js`
- `D:\GitHub\CodePark\test\vehicle-glb.test.mjs`
- `D:\GitHub\CodePark\test\world.test.mjs`（适配声明式轮组下移与根高度补偿）

## 6. 已完成接入与本地运行

1. `vehicles.js:105` 的 `preloadVehicles()` 动态加载 r160 GLTFLoader 并缓存 `Car_Root`。
2. `vehicles.js:120` 克隆层级与实例材质；`vehicles.js:134-135` 按 GLB 的 `groundLift` 设置根高度。
3. `main.js:186-191` 对车底 AO 与轮斑执行反向高度补偿，保持其世界位置贴地。
4. `main.js:311`、`1381`、`1423`、`1480`、`1520` 在换车、复位、传送、边界限制和每帧更新中统一应用 `groundLift`。
5. 既有碰撞、悬挂、前轮 Y 转向、轮子 X 滚动和刹车灯逻辑继续沿用 classic 配置。

运行方式：在 `D:\GitHub\CodePark` 执行 `node server.mjs`，打开 `http://localhost:3000/CodePark/index.html`。服务器保持运行，页面已在本机 Chrome 打开。

本机 Chrome 最新实测：
- 默认 `classic` 实测为 `procedural`；第五款 `redSUV` 为 `glb`，车库共 5 个选项且第五款索引为 4。
- 根高度 `Y=0.12`，`wheelDrop=0.12`，`groundLift=0.12`。
- 四轮本地轮心 `Y=0.28`；世界最低点约为 `-4.77e-9`，仅为浮点误差。
- 四轮轮毂与轮胎外盖间距均约 `0.01499997 m`。
- 第五款 `redSUV` 的 W 驾驶采样最高 `23 km/h`，挡位进入 D、资产保持 `glb`；已完成往返换车与 R 复位。
- 控制台仅有 `favicon.ico` 404，与车辆无关。Kimi 内置预览面板仍显示超时；上述验证均在本机 Chrome 完成。

验证结果：`vehicle-glb` 15 项、glyph 40 项、collision 30 项、world 165 项，合计 **250/250 通过**。

## 7. 假设、来源与未决项

- 本轮按用户要求撤回过度修整，恢复参考车的开放式车尾和原有轮拱，不再添加尾门或重建车壳。
- 为同时实现“轮子下移”和“实际轮胎贴地”，模型根原点高度改为 `Z=0.12 m`，CodePark 使用相同补偿；不再使用原先根原点必须位于地面 Z=0 的假设。
- 轮毂外凸使整车宽度实测约 2.37 m，仍处于原规格 `2.34±0.10 m` 容差内。
- 左右以驾驶员朝 Blender `-Y` 为基准：FL/RL 在 `+X`，FR/RR 在 `-X`；GLB 前向 `+Z`。
- `.blend` 含 `Preview_Key_Light` 面光源（1100 W、5 m）与 World（Strength 0.25）；GLB 不含预览灯光或相机。
- AO 和驾驶物理参数由 CodePark 配置提供，模型自身实测仍为「未获取」；实际浏览器运行和 Three.js 几何测量已完成。
- 工作树原有的两个无关未跟踪文件保持不动。

### 参考来源与 MIT 许可

来源：[Bruno Simon / folio-2025](https://github.com/brunosimon/folio-2025) 的 [`static/vehicle/default.glb`](https://github.com/brunosimon/folio-2025/blob/main/static/vehicle/default.glb)，并参考其 `PhysicsVehicle.js` 与 `VisualVehicle.js` 的轮组装配。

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
