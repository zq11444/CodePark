# CodePark 阔叶林

三种原创建模及程序化叶片笔刷参考 Trung Duy Nguyen 的 [Anime Tree Tutorial](https://www.youtube.com/watch?v=52sTppv7Y-E) 和[作者图文教程](https://trungduyng.substack.com/p/tutorial-blender-anime-foliage-pipeline)。没有引入教程下载包或第三方树叶贴图。

## 修改原稿

1. 用 Blender 打开 `resources/terrain/orchard.blend`。三个 `Tree_` 空物体各表示一种树，原点在地面，Z 轴向上。根节点之间的排布仅供制作预览，网页沿用地图已有树位。
2. 修改或复制根节点下面的枝干、根系和以 `Crown` 开头的树冠网格。每团树冠单独保留为一个网格。调整材质的视图显示颜色来换色，导出读取活动材质的 diffuse_color。修改器会在导出时求值。每个树冠顶点会生成一个近景笔触，细分时注意预算。
3. 保存原稿，在仓库根目录运行下列命令。已用 Blender 5.3.1 验证，若未加入 PATH，使用 Blender 可执行文件完整路径。

```powershell
blender --background --factory-startup --disable-autoexec resources/terrain/orchard.blend --python-exit-code 1 --python tools/export_orchard.py
node test/orchard.test.mjs
```

日常修改只运行导出脚本。`tools/create_orchard.py` 是用于首次生成原稿的工具，检测到现有文件时会退出。导出脚本不保存场景，只写入 `assets/environment/orchard.glb`。

## 运行约定

- 每种树导出一个 Y 轴向上的网格。顶点颜色包含高度和向外距离估算的遮蔽，`_LEAF` 属性独立标记叶片，允许改成红叶或黄叶。节点 extras 中的 clusters 记录各树冠的局部中心、水平半径、竖直半径及线性 RGB。
- `src/orchard.js` 使用树冠顶点位置和法线生成朝向相机的叶片，触屏模式减少一半叶片。远景每团树冠仅用一个面片。风摆、树冠色阶由 `src/stylize.js` 控制。树木挡住车时会渐隐，影子和碰撞仍然保留。
- `src/env.js` 保留树位、碰撞半径和撞击摇摆。改变树干宽度后应复查碰撞范围。GLB 缺失时沿用 Forest Pond 松树和程序化背景林。
