# CodePark

CodePark 是一个可直接静态部署的 Three.js 互动驾驶作品集。项目使用原生 ES Modules 和本地 `vendor/` 依赖，不需要打包，也不需要执行 `npm install`。

## 本地启动

要求：支持 WebGL 的现代浏览器；本地静态服务器需要 Node.js。

- Windows：双击根目录的 `双击启动网页.bat`。
- 命令行：在仓库根目录执行 `node tools/server.mjs`。

打开 <http://localhost:3000/index.html>。不要通过 `file://` 直接打开 `index.html`，浏览器会限制 ES 模块和资源加载。

## 操作

- `WASD` / 方向键：驾驶。
- `Space`：刹车。
- `E`：打开当前项目。
- `Esc`：关闭项目预览。
- `G`：随时换车。也可以开到起点旁的 GARAGE，在虚线框内停稳后自动进入选车视角。
- `L`：车灯。
- `T`：切换昼夜氛围。
- `V`：声音开关。
- `M` 或点击小地图展开山野漫游图。看地图时车辆停下，按 `M` 或 `Esc` 收起地图并返回驾驶。
- `R`：重置车辆和场景。

触屏设备提供虚拟摇杆和交互按钮。

## 山野漫游图

地图上方朝向钟楼村，红色箭头表示车头方向。悬停、点按或用 Tab 聚焦地点可查看简介和直线距离。选择「放映营地」可放大查看各项目站。点击「追踪」后，驾驶界面显示目的地相对车头的方向和直线距离。再次打开地图可取消追踪。

车辆可从开阔河岸直接涉水过河，水阻会降低车速。走外环桥面或内环木桥可保持干地驾驶。山湖仍有岸线碰撞。

用滚轮或加减按钮缩放，拖动查看周边。点击定位按钮回到车辆附近。修改路网后，启动本地服务器并打开 [地图绘制工具](http://localhost:3000/tools/atlas.html)，将生成的底图保存到 `assets/atlas.webp`。游戏直接读取底图，地标和车辆位置由 `src/atlas.js` 叠加。

## 测试

在仓库根目录运行全部测试。道路几何测试使用 Node.js 的 `module.registerHooks`，已在 Node.js 22.16 上验证。

```bash
node --test "test/*.test.mjs"
```

## 目录

| 路径 | 职责 |
| --- | --- |
| `index.html` | 稳定的浏览器入口 |
| `src/` | 第一方浏览器 JavaScript 和 CSS |
| `assets/` | 页面运行时读取的 GLB、图片及来源说明 |
| `vendor/` | 固定版本的第三方运行依赖 |
| `projects/` | 可独立访问的项目预览页面 |
| `test/` | 自动化测试 |
| `tools/` | 静态服务器、资产导出及维护脚本 |
| `docs/` | 项目文档和长期保留的图片 |
| `resources/` | Blender 原稿、建模报告和制作预览，不属于运行资源 |

详细边界与 URL 规则见 [`docs/structure.md`](docs/structure.md)。

## 资产再导出

### 乡间路灯

全线共用[路灯原稿](resources/lamps/codepark-lantern.blend)与[游戏模型](assets/environment/codepark-lantern.glb)。柱脚位于原点，横梁沿 Blender 的 −Y 轴指向道路。保留 `Lantern_Frame` 和 `Lantern_Glass` 两个网格及顶点色。游戏根据玻璃包围盒的中心定位灯光，玻璃以外的零件请放在灯架网格中。

灯架的四个材质槽依次为金属、橡木、枝条与花心、花叶。编辑时请保留 `Fibre` 木纹属性、`Illustration` UV 和内嵌花叶图集。导出脚本会把木纹、金属和花叶合入一张[线性细节贴图](assets/environment/lantern-detail.png)，供所有路灯共用。预览场景不参与导出。

编辑并保存原稿后，在项目根目录导出并检查灯位。请一起更新 GLB 和细节贴图。

```powershell
blender --background resources/lamps/codepark-lantern.blend --python-exit-code 1 --python tools/build_lantern.py -- --export-only
node --test test/roads.test.mjs
```

### 钟楼村

钟楼村（Bakery、Inn、Lodge、Belfry 及窗光 `*Light`，三种民房的远景 `*Far`，钟楼无 Far）共用 [Blender 原稿](resources/decor/hamlet.blend) 和 [游戏模型](assets/environment/hamlet.glb)。坐标按 `(x, -z, y)` 写入：Blender 的 -Y 朝街、+Z 向上对应网页的 +Z 朝街、+Y 向上，本体与 `*Light` 局部原点对齐。网页只读取网格局部坐标与顶点色（节点平移不生效，不导出材质贴图），编辑时请在编辑模式改网格并保留 11 个对象名称与原点。

`*Light` 窗面须留在屋顶轮廓内，改近景房型须同步让 `*Far` 的屋檐范围、地基和最高点（与近景差小于 0.2 m）对齐且三角面数低于近景两成。保存原稿后运行下面命令只导出 GLB 并测试。切勿漏掉 `-- --export-only`，否则会重建场景并覆盖原稿和 GLB，手工修改前请先备份。

```powershell
blender --background resources/decor/hamlet.blend --python-exit-code 1 --python tools/build_hamlet.py -- --export-only
node --test test/hamlet.test.mjs
```

### 巡回放映巴士

三站共用 [Blender 原稿](resources/sign/codepark-stations.blend)，分别展示两张网站截图和一张热气球海报。更换博客截图只需替换 `assets/blog-preview.png`，建议保持 16∶10。修改立体字、遮阳篷或车身时，请参阅[放映车资源和导出步骤](assets/environment/BLOG.md)。

### 换车车库

起点旁的[乡间换车站](resources/garage/codepark-garage.blend)使用陶瓦和木梁。陶瓦棚下设有维修间、复古油泵和双向换车位。浏览器读取独立的 [GLB](assets/environment/codepark-garage.glb) 及本地地坪贴图。编辑模型时请参阅[车库资源、碰撞范围和导出步骤](assets/environment/GARAGE.md)。

### 景观公路

当前道路原稿是 [codepark-meadow.blend](resources/terrain/codepark-meadow.blend)。主路起点保留回车区，北端经过放映车后逐渐收窄，从沥青过渡到乡间环线的碎石土路。两侧是草甸野花，沥青外缘留有 5.8 厘米的倒角。模型中的地形仅供对照，网页使用游戏自己的高度场。主路、倒角和支路的实际三角面同时用于车轮高度采样。浏览器加载 [codepark-road.glb](assets/environment/codepark-road.glb) 和本地沥青纹理。模型缺失或路线不匹配时，程序会回退到原有的道路生成方式。

在 Blender 里编辑并保存原稿后，在仓库根目录重新导出。保留各对象名称、顶点色和自定义属性。若编辑木栏的顶点，需同步更新 `Parkway_Rails` 上的 `segments` 碰撞线段。

```powershell
blender --background resources/terrain/codepark-meadow.blend --python-exit-code 1 --python tools/build_road.py -- --export-only
```

如果改了游戏中的路线或地形，可按以下顺序从头生成。第二步会覆盖当前的 Blender 原稿和 GLB，请先另存手工修改。已使用 Node.js 22.16 和 Blender 5.3 验证。

```powershell
node tools/road-plan.mjs
blender --background --factory-startup --python-exit-code 1 --python tools/build_road.py
node --test test/roads.test.mjs
```

环境套件：

1. 在 Blender 中打开 `resources/terrain/forest-pond.blend`。
2. 按 `assets/environment/SOURCE.md` 的说明运行 `tools/extract_forest_kit.py`。
3. 脚本输出到 `assets/environment/`，不会保存或覆盖 Blender 原稿。

资产来源和许可说明保存在对应资产目录及 `resources/` 中，不因目录整理而推定额外授权。

## 部署

将整个仓库根目录作为静态站点发布，保持 `index.html`、`src/`、`assets/`、`vendor/` 和 `projects/` 的相对位置。没有构建步骤，也不需要发布 `dist/`。

所有公开资源使用相对 URL 或基于 `import.meta.url` 的模块相对 URL，因此可部署在 `/CodePark/` 这类子路径下。
