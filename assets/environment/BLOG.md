# 三站共用的乡间告示亭

第一站是带陶瓦、木构山墙、手写招牌、信箱和藤蔓的乡间告示亭。造型由项目脚本生成，氛围参考[吉卜力公园的魔女之谷](https://ghibli-park.jp/about/majonotani.html)。

编辑 [Blender 原稿](../../resources/sign/codepark-stations.blend) 并保存后，在仓库根目录执行以下命令。示例使用 Blender 5.3。

```powershell
blender --background resources/sign/codepark-stations.blend --python-exit-code 1 --python tools/build_blog_sign.py -- --export-only
node --test test/blog-sign.test.mjs
```

运行 `blender --background --factory-startup --python-exit-code 1 --python tools/build_blog_sign.py` 会从脚本重建并覆盖原稿和 GLB，请先另存手工改动。

保留 CodePark Blog 集合的八个共用网格、三对 Blog_Name 和 Blog_Caption、顶点色、木材与屏幕 UV。Station previews 集合仅供对照。导出脚本将各组文字移回原点，游戏按 stationTitle 匹配项目名，忽略末尾的“（筹备中）”。第一站还会校验域名。匹配失败时，网页改用通用展板。碰撞范围由世界包围盒计算。

屏幕为 6.4 × 4 米。已发布项目从 `src/projects.js` 的 previewImage 加载截图。两张筹备海报由 `src/showcase.js` 的 makeMaintenanceTexture 绘制，分别对应 valley 和 balloon。Blender 内嵌建模时的截图及海报，更新时需同步替换并重新打包。

## 素材

- [Poly Haven · Pine Wood Table](https://polyhaven.com/a/wood_table)，[CC0](https://polyhaven.com/license)。使用 1K 漫反射贴图 wood_table_diff_1k.jpg。
- [Ma Shan Zheng](https://github.com/google/fonts/tree/main/ofl/mashanzheng)，Google Fonts 提供的两个站名字体子集，见 [OFL 1.1](../../resources/sign/OFL.txt)。拉丁字形沿用 [车库](GARAGE.md) 的 Fugaz One。导出时字形已转为网格。
