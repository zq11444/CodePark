# 草地资产与再导出

原稿为用户提供的 `resources/terrain/AnimeGrass_Demo.blend`（Blender 4.1）。对应 Trung Duy Nguyen 的 [视频教程](https://www.youtube.com/watch?v=M4kMri55rdE) 及[图文版](https://trungduyng.substack.com/p/anime-grass-tutorial-blender)。作者推荐用 4.1 编辑原稿。公开发布网站或分发原稿、导出物前，请核对下载页授权和署名要求。

## 在 Blender 中修改

1. 编辑原稿副本里的 `GrassBlade` 网格，保持根部在局部原点、Z 轴向上，高约 0.6 米。导出使用局部网格，不含场景变换和修改器。需要保留的修改器请在副本中应用。草叶建议保持低面数。
2. 可替换 `Grass_Height3.png` 和 `T_Flower.png`，保留图像数据块名称。前者为全地图灰度分布，亮处更高更密。后者为黑底白色花瓣笔刷，中心需为白色。重新打包贴图并保存。
3. 从仓库根目录执行下列命令。已用 Blender 5.3.1 验证。若 Blender 不在 PATH 中，用安装目录下的 blender.exe 完整路径替换命令名。

```powershell
blender --background --factory-startup --disable-autoexec resources/terrain/AnimeGrass_Demo.blend --python-exit-code 1 --python tools/export_meadow.py
node test/meadow.test.mjs
```

脚本不会保存场景。部署只需本目录的五个运行文件，原稿留在制作端。

| 文件 | 制作来源和修改位置 |
| --- | --- |
| blade.glb | GrassBlade 的局部网格，导出节点 MeadowBlade，Y 轴朝上 |
| height.png、flower.png | Grass_Height3.png 和 T_Flower.png，使用原有 PNG 数据 |
| field.png | 从 Ground.001 的 DataTransfer_BakeNormal 找到 DisplaceMesh。临时复制 GeometryNodes 节点组，取消示例场景道路遮罩，使用 Grass_Height3a.png 计算一个周期的位移。通过周期差分生成法线，R、G 对应 Blender X、Y。B 为合成的可平铺风场噪声。按线性数据读取 |
| profile.json | Ground 材质的 Mix.006 两端、Mix.004 与 Mix.002 的 B 色，位移节点 Value 的倒数，以及 GN_Grass 中标记的风速、强度、振幅 |

修改色彩时保留上述节点名称，风场参数保留节点标签（包括原稿拼写 WindAmplitute）。换用不同节点布局的资产时，调整导出脚本中的 profile 和 bake_field 函数，保持运行文件结构即可。法线由离线采样重建，风场由两种尺度的噪声近似，网页没有执行 Blender 节点。

## 网页端

`src/meadow.js` 处理实例、花朵造型和颜色。花瓣用原稿笔刷组合，Geometry Nodes 的散布由代码重建。
`src/env.js` 负责道路、河岸和设施避让，`src/terrain.js` 按实际地形三角形插值。
`src/stylize.js` 控制风浪、车旁压低和分层淡出。草叶与地面共享光影。两个层次共用原有的散布点和禁种区，不需要另外导出模型。

- `src/meadow.js` 的 `detail` 控制 Blender 弯曲草叶，按 12 米区块绘制，最远 40 米。
- `cover` 控制每簇三个三角形的基础草叶，高度参考 Blender 模型，按 36 米区块绘制，最远 150 米。触屏模式保留两层，桌面模式保留三层。
- 距离从相机的水平位置算起。`end` 是最远层消失距离，`spread` 决定各层距离差，`fade` 是单层的淡出宽度。让 cover.span 保持为 detail.span 的整数倍，以确保裁剪范围包含整个区块。

任一资源加载失败时使用原森林套件或程序化草丛。
