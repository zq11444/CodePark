# 三站共用的巡回放映巴士

三站共用长头客车、木门、行李架和卷幕。周边草和野花沿用园区草甸，模型只包含巴士。各站的招牌、铭牌和配色保存在 Blender 原稿中。

编辑 [Blender 原稿](../../resources/sign/codepark-stations.blend) 并保存后，在仓库根目录执行以下命令。示例使用 Blender 5.3。

```powershell
blender --background resources/sign/codepark-stations.blend --python-exit-code 1 --python tools/build_blog_sign.py -- --export-only
node --test test/blog-sign.test.mjs
```

[导出脚本](../../tools/build_blog_sign.py) 在后台为七组车身表面展开 UV，将木纹、漆面、篷布纹理和车窗天空倒影烘焙到一张 2048 × 2048 的线性贴图中。导出不会覆盖原稿。发布时请同步更新 `codepark-blog.glb` 和 `coach-detail.jpg`。若贴图加载失败，网页仍会显示各站的基础色和顶点色。

编辑时保留 `CodePark Blog` 集合的 11 个共用网格（含 `Blog_Joinery` 和 `Blog_TravelTrim`）、三对 `Blog_Name` 和 `Blog_Caption`、顶点色及屏幕 UV。材质烘焙需要保留 `Brush direction`、`Window mask`、`Sky coordinates` 属性和内嵌的 `Coach | reflected summer sky` 图像。

原稿默认展示第一站，其他两站的招牌和铭牌会在导出时恢复显示并移回车身原点。`Station previews` 集合仅供对照。游戏按 `Blog_Name` 的 `stationTitle` 匹配项目名，忽略末尾的“（筹备中）”，并从 `enamel` 和 `stripe` 属性读取车漆和篷布颜色。第一站还会校验域名。匹配失败时，网页改用通用展板。碰撞范围由世界包围盒计算。

车侧卷幕宽 4.87 米，宽高比为 16∶10。已发布项目从 `src/projects.js` 的 previewImage 加载截图。第三站的热气球海报由 `src/showcase.js` 的 makeMaintenanceTexture 绘制。Blender 内嵌建模时的截图及海报，更新时需同步替换并重新打包。

## 素材

- [Ma Shan Zheng](https://github.com/google/fonts/tree/main/ofl/mashanzheng)，Google Fonts 提供的两个站名字体子集，见 [OFL 1.1](../../resources/sign/OFL.txt)。拉丁字形沿用 [车库](GARAGE.md) 的 Fugaz One。导出时字形已转为网格。
