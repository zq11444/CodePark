
# CodePark × bruno-simon.com 差异分析

## 摘要（≤200 字，3 条结论）

1. **首要问题是作品闭环而非渲染**：CodePark 唯一已发布项目的 iframe 实测为 404；参考站 Projects、Lab 均能进入、浏览并退出。[A｜`projects.js:26-56`；[参考站 Projects/Lab](https://bruno-simon.com/)，2026-12-08]
2. CodePark 已有四车切换、碰撞、三档氛围、Bloom 与景深；参考站的主要增量是多区域内容、持续玩法、3D 物理及资产管线，不是“有无后处理”。[A/B｜`main.js:243-283`；`postprocess.js:160-236`；`sources/Game/World/Areas/Areas.js`]
3. 应先修启动与内容，再做项目模板、加载优化和展示相机；整体迁移 WebGPU/Rapier 不属于当前高性价比路径。[A｜实测 `/CodePark/index.html`=200，启动脚本地址及博客地址均=404]

证据等级：**A**＝实际运行或页面观察；**B**＝官方源码。参考站页面观察日期均为 **2026-12-08**。

## 一、项目画像（A / B 各一段，各 ≤150 字）

**A. CodePark**  
CodePark 是零构建的单页 3D 驾驶作品集：沿三节点时间轴驾驶，停车后打开 iframe，G 键切换四款车；底座为 Three.js r160/WebGL、自写平面碰撞、GLSL 注入与 Web Audio，并提供三档氛围及触控、手柄输入。[A/B｜`projects.js:26-56`；`vehicles.js:21-75`；`main.js:37-45,1247-1328`；`vendor/three.module.js:6`]

**B. bruno-simon.com**  
参考站以空间地图组织 13 个区域，将 Projects、Lab、Career、Circuit 等嵌入 3D 世界；首屏点击开始后驾驶，Enter 进入项目运镜与内容页。生产界面显示 WebGPU，源码使用 Three.js r187、TSL、Rapier、Howler 和 Vite。[A/B｜[站内地图、Controls、Projects](https://bruno-simon.com/)；`sources/Game/World/Areas/Areas.js:24-52`；`sources/Game/Rendering.js:1-91`；`package.json`]

## 二、维度对比

| # | 维度 | 选它的理由 | CodePark 现状 [证据] | 参考站现状 [证据] | 差距性质 |
|---|---|---|---|---|---|
| V1 | 内容承载与信息架构 | 作品集首先要让访客成功看到作品，再决定探索深度。 | 三个时间节点，只有一个标记为 `published`；字段为日期、标题、描述、URL、截图和位置；其实测预览为 404。[A｜`projects.js:26-56`；`main.js:1093-1102`；2026-12-08 浏览器观察] | 地图连接多类区域；Projects 页内可见标题、截图、简介、Role、Awards 和 URL；Lab 有独立项目网格。[A｜[Projects](https://bruno-simon.com/)：地图传送→驶入标记→Enter；[Lab](https://bruno-simon.com/)：同法进入，2026-12-08] | **质量**：都有作品内容，完整度与可用性不同。 |
| V2 | 交互、控制与物理 | 驾驶是两者共同的核心交互，决定探索是否持续。 | 四车参数化切换；双圆车辆、圆形/AABB/OBB 障碍、5 轮碰撞分离、2 个驾驶子步；车辆 Y 始终锁为 0。[A/B｜`main.js:243-283,761-769,1404-1511`；实测换为 `sport` 成功] | Controls 页列出加速、跳跃、喇叭、液压和相机拖拽；官方源码使用 Rapier 车辆控制器、四轮悬挂及刚体碰撞。[A/B｜[Controls](https://bruno-simon.com/)：菜单→Controls；`sources/Game/Physics/PhysicsVehicle.js:1-180`] | **质量+能力**：都有驾驶碰撞；垂直运动及悬挂模拟深度不同。 |
| V3 | 材质与资产 | 资产生产方式决定场景复杂度能否持续扩展。 | 车辆、展板、植被主要由运行时几何体组装；地面、石雕和屏幕纹理由 Canvas 生成，另有一张博客截图和字体 JSON。[B｜`vehicles.js:96-270`；`env.js:108-210`；`showcase.js:339-474`；`statues.js:198-299`] | 仓库公开主场景 `resources/folio-2025.blend`、角色模型、纹理及音频工程；运行资产采用 GLB、Draco、KTX2。[B｜[resources/](https://github.com/brunosimon/folio-2025/tree/main/resources)；`scripts/compress.js:1-176`] | **质量**：不是简单多边形数量差，而是 DCC（数字内容创作）生产链不同。 |
| V4 | 渲染、光照与后处理 | 决定第一印象，也最容易被误判为“有或没有”。 | WebGLRenderer、PCFSoft 阴影、ACES 色调映射（tone mapping）；GLSL 注入实现硬边明暗、冷色阴影和假 GI；HalfFloat HDR、Bloom、cheapDOF 均已存在。[B｜`main.js:37-75`；`stylize.js:180-329`；`postprocess.js:1-18,160-236`] | WebGPURenderer、Three r187、TSL 节点材质；RenderPipeline 同时提供 Bloom 与 cheapDOF，并按画质切换后处理链。[A/B｜[Controls](https://bruno-simon.com/) 显示 WebGPU/High；`sources/Game/Rendering.js:1-3,36-105`] | **质量**：两者都有后处理，差异在 API、节点组织、画质切换和渲染后端。 |
| V5 | 音频与反馈 | 声音能反馈材质、速度及空间状态，也会影响加载成本。 | Web Audio 实时合成引擎、轮胎摩擦、四种材质撞击和 UI 音；无外部音频文件。[B｜`audio.js:50-75,133-210`] | Howler 分组管理音效，含音乐播放列表、环境声和一次性音效，支持位置、距离衰减及防连发。[B｜`sources/Game/Audio.js:25-180,198-300`] | **能力+质量**：CodePark 有反馈音，但没有音乐及环境声系统。 |
| V6 | 性能、加载与画质 | 加载反馈和资产策略决定用户是否进入世界。 | 本次首屏 `load=4.73s`，19 个资源约 3.67MB，其中博客 PNG 约 2.04MB、Three.js 约 1.33MB；加载 UI 只有静态文字及 8 秒超时。[A/B｜`index.html:144-170`；`showcase.js:421-435`；浏览器 Performance 条目] | 首次导航 `DOMContentLoaded=11.11s`，随后出现进度环和 Click to start；菜单有 High 画质与 WebGPU 状态，源码有资产压缩流程。该耗时不是跨设备基准。[A/B｜[首页](https://bruno-simon.com/)；`scripts/compress.js`] | **质量**：参考站提供更明确进度与质量入口，同时资产规模更大。 |
| V7 | 移动端与可访问性 | 决定非桌面用户能否操作，以及画布内容能否被辅助技术读取。 | 有触控摇杆、Gamepad、DOM 按钮及对话框，部分按钮具备中文 `aria-label`；触摸和手柄未在实机运行。[推断｜`index.html:20-81,128-142`；`main.js:1247-1328`] | Controls 页列出单指驾驶、双指相机/缩放及 Gamepad；但 Projects/Lab 的项目文字主要存在于画布，页面正文未提供等价文本。[A｜[Controls、Projects、Lab](https://bruno-simon.com/)，2026-12-08 DOM 与截图观察] | **质量**：参考站输入更丰富；CodePark 的部分 UI 更容易被 DOM 辅助读取。实机覆盖均未完整验证。 |
| V8 | 工程、维护与分发 | 决定修改成本、部署可靠性和协作门槛。 | 无构建、依赖本地化；三个测试共 235 项通过，但部分测试通过正则提取和 `eval` 执行源码；启动脚本路径实测失效。[A/B｜`test/world.test.mjs:22-24,86-91`；`test/collision.test.mjs:31-63,135`；`server.mjs:9,34,59`；`双击启动网页.bat:7-15`] | Vite 构建，按 Game、Rendering、Physics、Areas 等类拆分；Projects 有明确 open/close 状态机，资产有独立压缩命令。[B｜`package.json`；`sources/Game/World/Areas/ProjectsArea.js:1294-1390`] | **取向+质量**：零构建降低启动依赖；模块化与状态机降低大型系统的状态耦合。 |

## 三、差异清单

| # | 差异点 | 类型（能力/质量/取向） | 证据 | 对用户的影响 |
|---|---|---|---|---|
| D1 | 唯一 `published` 项目的预览实际返回 404；参考站 Projects 能看到完整项目页。 | **质量** | CodePark：`projects.js:28-36`、`main.js:1093-1102`，实测 iframe 正文为 `404 Not Found`；参考：[Projects](https://bruno-simon.com/)，Enter 后可见 Three.js Journey 标题、简介、Role、Awards、URL。[A] | CodePark 的核心“进入体验”动作不能交付作品内容。 |
| D2 | 启动脚本、加载错误提示与真实目录不一致。 | **质量** | `server.mjs:34,59`、`双击启动网页.bat:7-15`、`index.html:159` 使用 `/driving-world/`；实测该地址及 `/` 为 404，`/CodePark/index.html` 为 200。[A] | 按仓库自带说明启动会直接失败。 |
| D3 | 项目元数据层次不同。 | **质量** | CodePark 只有日期、标题、描述和链接字段：`projects.js:26-56`；参考站 Projects 实际展示简介、Role、Awards、URL 和分页控件。[A｜[Projects](https://bruno-simon.com/)，2026-12-08] | CodePark 访客难以快速判断项目职责、技术投入和成果。 |
| D4 | 线性三节点时间轴与多区域空间地图。 | **取向** | `projects.js:26-56`、`main.js:1007-1021`；参考站地图含 Projects、Lab、Career、Circuit 等入口，源码注册 13 个区域。[A/B｜`sources/Game/World/Areas/Areas.js:24-52`] | CodePark 路径明确；参考站支持非顺序探索，但需要地图与回退操作。 |
| D5 | iframe 模态框与世界内运镜展板。 | **取向** | CodePark：`index.html:128-142`、`main.js:1093-1110`；参考：`ProjectsArea.js:1294-1390` 切换 cinematic 输入、相机和 open/close 状态，并实测 Esc 返回驾驶。[A/B] | iframe 可承载完整网页；世界内展板保持场景连续性，但仍需外链查看原站。 |
| D6 | 结构化玩法与长期进度数量不同。 | **能力** | CodePark 有“雕塑粉碎者”单次成就：`main.js:1345-1351`；参考站 Achievements 页显示 38 项，含 Circuit、Bowling、收集与驾驶里程任务。[A｜[Achievements](https://bruno-simon.com/)，2026-12-08] | CodePark 的重复游玩目标较少；参考站有持续解锁和回访理由。 |
| D7 | 平面自定义求解器与 3D 刚体车辆控制器。 | **质量** | CodePark 使用 5 次分离、2 个子步并锁定 Y：`main.js:243-244,761-769,1404-1511`；参考使用 Rapier 车辆控制器、四轮悬挂、质量和碰撞回调：`PhysicsVehicle.js:1-180`。[B] | CodePark 不支持真实跳跃、翻滚和垂直地形；参考站可围绕这些状态设计玩法。 |
| D8 | 自动跟随/展示相机与用户主动观察控制。 | **能力** | CodePark 相机由跟随和展示目标插值决定：`main.js:856-910`；参考 Controls 页明确列出鼠标拖拽相机、触屏双指相机/缩放。[A｜[Controls](https://bruno-simon.com/)] | 参考站访客可主动检查资产和构图；CodePark 观察角度受预设约束。 |
| D9 | 三档手动氛围与连续时间、天气系统。 | **能力** | CodePark 为 day/sunset/night 配置及手动切换：`stylize.js:33-72`、`main.js:332-415`；参考 `#debug` 可见 Day Cycles、Year Cycles、Weather、Rain、Snow、Lightnings 等入口。[A｜[调试页](https://bruno-simon.com/#debug)，2026-12-08] | 参考站可让同一区域随时间改变状态，而不只响应一次按钮切换。 |
| D10 | 程序化几何/纹理与 DCC 资产生产链。 | **质量** | `vehicles.js:96-270`、`env.js:108-210`、`showcase.js:339-474`；参考仓库有 `resources/folio-2025.blend` 和压缩导出脚本。[B] | CodePark 小修改直接，但复杂轮廓需要继续写建模代码；参考站可在 Blender 中统一编辑和复用。 |
| D11 | 两者都有 Bloom/景深，但渲染后端与画质链不同。 | **质量** | CodePark：`main.js:37-45`、`postprocess.js:160-236`；参考：`Rendering.js:1-3,36-105` 使用 WebGPU、TSL，并按画质切换 Bloom/DOF 链。[B] | 不能把差距描述为“CodePark 无后处理”；实际差异是可移植性、节点组织和运行时质量调整。 |
| D12 | 纯程序音效与音乐、环境声、空间音频组合。 | **能力** | CodePark：`audio.js:50-75,133-210`；参考：`Audio.js:25-180,198-300` 含 playlist、ambients、one-offs 和位置衰减。[B] | 参考站能区分区域声景；CodePark 的声音主要响应车辆和 UI，且不增加音频下载量。 |
| D13 | 静态加载文字与真实进度、质量入口、资产压缩。 | **质量** | CodePark：`index.html:144-170`，展板截图在构建时直接加载：`showcase.js:421-435`；参考首页有进度环、High 选项，`scripts/compress.js` 有 GLB/KTX2/WebP 流程。[A/B] | CodePark 首屏承担非关键截图流量，等待过程也只有“成功或超时”两种反馈。 |
| D14 | 零构建集中式脚本与模块化、显式状态机。 | **取向** | CodePark 无构建；测试从源码提取函数：`test/collision.test.mjs:31-63,135`；参考以 Vite、区域类和 Projects 状态机组织。[B｜`package.json`；`ProjectsArea.js:1294-1390`] | CodePark 部署依赖少；参考站的扩展入口更清晰，但需要依赖和构建维护。 |
| D15 | 运行时调试面板。 | **能力** | CodePark 页面 UI 清单无调试入口：`index.html:20-144`；参考站 `#debug` 实测出现 Quality、Rendering、View、Physics、Materials、各区域等可调目录，console 同时提供自述。[A｜[调试页](https://bruno-simon.com/#debug)，2026-12-08] | 参考站无需改源码重载即可检查参数和场景状态；CodePark 调参主要依赖编辑文件。 |

## 四、可借鉴点

成本：**S**＝半天内；**M**＝1–3 天；**L**＝3 天以上，按一名熟悉项目的开发者、包含测试估算。

| # | 做法 | 落到哪里 | 成本 | 风险 | 对应差异# |
|---|---|---|---|---|---|
| B1 | **路由单一真值**：统一首页路径，启动脚本与错误提示共用同一地址；增加 HTTP 冒烟测试。前置：确定正式部署子路径。 | `server.mjs`、`双击启动网页.bat`、`index.html:159`、`test/`；旧地址可保留重定向。 | S | 旧收藏链接或同级博客相对路径可能受影响。 | D2 |
| B2 | **发布门禁**：只有通过 HTTP 与真实 iframe 加载验证的项目才能标为 `published`；失败时显示重试和新标签页，而不是空白嵌入页。前置：准备真实博客 URL，并确认 CSP/X-Frame-Options 允许嵌入。 | `projects.js`、`main.js:1093-1110`、`test/`。 | M | 跨域 iframe 的细粒度错误无法完全由父页面读取，需同时做服务端链接检查。 | D1 |
| B3 | **项目详情模板与显式浏览状态**：数据增加职责、技术、成果、链接；统一 `opening/open/closing/closed`，提供上一项、下一项、Esc 退出。前置：至少两个真实项目，避免为空状态扩架构。 | `projects.js`、`showcase.js`、`main.js:1029-1110`、`index.html` 项目卡片；可先用 DOM 实现，无需复制 TSL。 | M | 键盘输入可能泄漏到驾驶状态；项目过多时仍需分页或区域划分。 | D3、D5、D14 |
| B4 | **展示态观察相机**：仅在项目展示状态允许拖拽旋转和滚轮缩放，退出后恢复驾驶相机；复用输入过滤器，而非让两套输入同时生效。 | `main.js:856-910` 的 `updateCamera()` 与输入段。 | M | 与触屏滚动、车辆转向和传送动画冲突；需要限制俯仰和缩放范围。 | D8 |
| B5 | **非关键资产延迟加载**：先加载道路、车辆和近处展板；预览图进入邻近区域后再请求，同时将 PNG 转为 WebP。加载进度依据实际资源计数，不使用固定计时器模拟。 | `showcase.js:421-435`、`projects.js`、`server.mjs` MIME、`index.html:144-170`。 | M | 近站时可能出现贴图替换；WebP 需补 MIME，进度需处理失败资源。 | D10、D13 |
| B6 | **连续氛围插值**：复用现有 `MOODS`，按时间插值颜色、雾、曝光和灯强，只更新 uniform；保留手动模式。 | `stylize.js:33-72,420-477`、`main.js:332-415`。 | M | 自动时间与手动 T 键可能争夺状态；需要明确的 auto/manual 状态。 | D9 |
| B7 | **音频分组与环境层**：保留程序合成车辆声，新增独立 ambient/music 总线，首次交互后解锁、按需加载，并由现有静音键统一控制。 | `audio.js`，新增经授权的环境声或音乐资产。 | M | 自动播放限制、版权、额外流量；音乐不应盖过驾驶反馈。 | D12 |
| B8 | **轻量调试入口**：使用 `#debug` 显示曝光、Bloom、氛围、车速和碰撞体开关；普通 URL 不加载调试 UI。 | `main.js`、`stylize.js`、`postprocess.js`，可用原生 `<details>`/表单实现。 | M | 直接修改内部变量会加深模块耦合；应只暴露明确的调试接口。 | D15 |

## 五、优先级建议

| 优先级 | 动作 | 依据（差异#） | 预期收益 |
|---|---|---|---|
| **P0** | 修正服务器、批处理和加载提示中的路径，并加入 `/`、`/CodePark/index.html`、旧路径的 HTTP 回归检查。 | D2 | 双击脚本后页面返回 200；三条启动入口不再指向不存在的 `/driving-world/`。 |
| **P0** | 接通真实博客地址，完成 iframe 嵌入验证与发布门禁；未通过前不显示“进入体验”。 | D1 | 从停车区按 E 后能看到实际作品而非 404；失效链接能被自动检查发现。 |
| **P1** | 先补齐至少两个真实项目，再落地统一详情模板、上一项/下一项和 Esc 退出状态。 | D3、D5、D14 | 两个项目均可完成“进入→阅读职责与技术→切换→退出”；退出后车辆位置与输入状态可恢复。 |
| **P1** | 压缩并按需加载展板截图，加载条改为真实资源进度，记录优化前后首屏字节数。 | D10、D13 | 首屏不再无条件请求当前约 2.04MB 的博客 PNG；加载进度可随真实完成数变化。 |
| **P1** | 为项目展示态增加受限旋转、缩放和输入隔离。 | D8 | 鼠标拖拽能改变展示角度、滚轮能缩放；操作相机时车辆不加速，Esc 后恢复驾驶视角。 |
| **P2** | 在现有三档氛围上增加可暂停的自动时间插值。 | D9 | 自动模式能连续跨越昼夜；切换时材质和几何对象不被重建，手动模式仍可即时覆盖。 |
| **P2** | 增加一组可静音、按需加载的环境声，验证浏览器解锁和资源失败路径。 | D12 | 首次交互后环境声可播放；静音同时压低所有总线，关闭或未授权时不请求音频。 |
| **P2** | 增加 `#debug` 参数面板，优先暴露现有曝光、Bloom、灯光和车辆参数。 | D15 | 不改源码即可调整并读取运行参数；普通访问路径不出现调试 UI。 |

**暂不优先**：直接复制 13 个区域、38 项成就，或整体迁移 Rapier/WebGPU。它们分别依赖真实内容、玩法设计和较大的物理/渲染改造，应在上述闭环完成后按产品方向单独立项（D4、D6、D7、D11）。

## 六、未核实与不确定

| 标注 | 事项 | 对结论的限制 |
|---|---|---|
| **[仅观察到入口]** | Circuit 已到达起跑区并观察赛道、车辆与排行榜，但未完成一圈或提交成绩。 | 不描述完整比赛流程、计时精度或排行榜提交流程。 |
| **[仅观察到入口]** | Career 已看到时间轴空间及 2008 年内容，未逐年浏览。 | 只用于证明区域与内容形式存在，不评价完整履历覆盖。 |
| **未获取** | 参考站 13 个区域中实际访问 Projects、Lab、Career、Circuit，覆盖 **4/13，约 30.8%**；Projects、Lab 各完成一次进入/退出。 | 未访问区域不进入差异结论。 |
| **未获取** | `#debug` 面板已确认；console 明确写有“Press [V] to toggle the free camera”，但本次按键后未确认自由相机已激活。 | 不把 V 自由相机作为已实测能力；D8 仅依据正常 Controls 页的相机拖拽/缩放说明。 |
| **[推断]** | CodePark 触控和 Gamepad 代码存在，参考站 Controls 也声明移动手势与手柄支持。 | 未使用真实手机或手柄，不断言延迟、布局、兼容性和手感。 |
| **未获取** | 未测量双方稳定 FPS、GPU 时间、低端设备表现；加载数据来自单次无头 Chromium 环境。 | 加载秒数不能作为通用性能排名。 |
| **未获取** | 参考站音乐和环境声通过官方源码确认，本次未做主观听音或音量测量。 | 只比较音频系统能力，不评价听感质量。 |
| **未获取** | 官方仓库当前 `main` 与线上生产构建的精确提交对应关系。 | 源码用于证明实现方式；线上行为以实际页面观察为准。 |
| **[二手]** | 本报告未使用博客、评测等 C 级二手来源。 | 提示词中的线索均由 A/B 级证据复核，或保留为上述未确认项。 |

## 七、方法与覆盖范围

**项目侧文件**

- 读取：`index.html`、`main.js` 的渲染器、车辆切换、碰撞、相机、HUD、触控/手柄、驾驶与主循环段。
- 读取：`env.js`、`showcase.js`、`projects.js`、`stylize.js`、`postprocess.js`、`audio.js`、`vehicles.js`、`statues.js`、`particles.js`。
- 读取：`server.mjs`、`双击启动网页.bat`、`vendor/three.module.js:6` 及三个测试文件的关键执行段。

**实际命令与结果**

```bash
node test/world.test.mjs
node test/collision.test.mjs
node test/glyph.test.mjs
```

- `world.test.mjs`：**165 PASS / 0 FAIL**
- `collision.test.mjs`：**30 PASS / 0 FAIL**
- `glyph.test.mjs`：**40 PASS / 0 FAIL**
- 合计：**235 PASS / 0 FAIL**

启动并检查：

```bash
node server.mjs
```

HTTP 实测：

| 地址 | 状态 |
|---|---:|
| `/CodePark/index.html` | 200 |
| `/driving-world/index.html` | 404 |
| `/` | 404 |
| `/个人博客网站/home.html` | 404 |

**CodePark 浏览器路径**

`http://localhost:3000/CodePark/index.html`：键盘 W 试驾并观察速度变化 → 点击时间轴传送 → W 驶入个人博客停车区 → 继续驶向展板并观察停车 → E 打开 iframe → 实际看到 404 → Esc 关闭 → G 打开选车 → 切换 `sport` 成功。分析结束后已关闭本地服务。

**参考站浏览器路径**

1. 首次打开 [https://bruno-simon.com/](https://bruno-simon.com/)，观察加载环、Click to start 和驾驶主场景。
2. 打开地图并进入 **Projects**：驾车进入互动范围，Enter 打开 Three.js Journey 内容，观察标题、简介、Role、Awards、URL 和分页，Esc 退出。
3. 以同样方式进入 **Lab**，浏览项目网格、截图与元数据，Esc 退出。
4. 访问 **Career** 时间轴与 **Circuit** 起跑区、排行榜。
5. 打开首页菜单，核对 Controls、Achievements、Behind the Scene。
6. 重载 [https://bruno-simon.com/#debug](https://bruno-simon.com/#debug)，捕获 console ASCII 自述，确认 Three.js release 187、Rapier、Howler、源码地址和调试说明；观察完整调试目录。

**官方源码**

复核了 [`package.json`](https://github.com/brunosimon/folio-2025/blob/main/package.json)、[`Rendering.js`](https://github.com/brunosimon/folio-2025/blob/main/sources/Game/Rendering.js)、[`Areas.js`](https://github.com/brunosimon/folio-2025/blob/main/sources/Game/World/Areas/Areas.js)、[`Area.js`](https://github.com/brunosimon/folio-2025/blob/main/sources/Game/World/Areas/Area.js)、[`PhysicsVehicle.js`](https://github.com/brunosimon/folio-2025/blob/main/sources/Game/Physics/PhysicsVehicle.js)、[`ProjectsArea.js`](https://github.com/brunosimon/folio-2025/blob/main/sources/Game/World/Areas/ProjectsArea.js)、[`Audio.js`](https://github.com/brunosimon/folio-2025/blob/main/sources/Game/Audio.js)、[`compress.js`](https://github.com/brunosimon/folio-2025/blob/main/scripts/compress.js) 与 [`resources/`](https://github.com/brunosimon/folio-2025/tree/main/resources)。

全程未修改代码、未创建分支或 issue；本地分析服务与浏览器标签均已关闭。
