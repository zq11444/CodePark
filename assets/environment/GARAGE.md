# CodePark 换车车库

[Blender 原稿](../../resources/garage/codepark-garage.blend)保存了夏日车库的建筑、设备、标线、花叶和材质。[导出脚本](../../tools/build_garage.py)只选取 `CodePark Garage` 集合，预览用的山景、云层、灯光和相机留在 Blender 中。造型参考了美国国家公园管理局记录的 [Odell 公路服务站](https://www.nps.gov/places/standard-oil-gas-station.htm) 的小屋和雨棚组合。建筑和道具均在 Blender 中建模，未打包参考站点的照片或标识。

- 地坪使用 [Concrete Floor Worn 001](https://polyhaven.com/a/concrete_floor_worn_001)，由 Dimitrios Savva 摄影、Rico Cilliers 处理，按 [Poly Haven CC0](https://polyhaven.com/license) 提供。[1K 漫反射原图](https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/concrete_floor_worn_001/concrete_floor_worn_001_diff_1k.jpg) 保存在本目录，也已嵌入 Blender 文件。
- 店招使用 LatinoType Limitada 的 [Fugaz One](https://github.com/google/fonts/tree/main/ofl/fugazone)。[字体](../../resources/garage/FugazOne-Regular.ttf)和 [SIL Open Font License 1.1](../../resources/garage/OFL.txt) 一并保留。游戏中的字已转成网格，无需下载字体。

## 维护

每个对象表示一套部件。请保留 `CodePark Garage` 集合、对象名、顶点色和地面 UV。场景原点是车位中心，水平面上的 Blender (X, Y) 对应游戏 (X, −Z) 的数值，单位为米。不要在 Blender 里重复添加游戏的世界坐标偏移。

陶瓦、木梁和双面店招位于 Garage_Canopy，暖色牌底位于 Garage_Letters。Garage_Tower 包含砖烟囱与侧檐圆牌。复古油泵是场景装饰，停车交互仍为换车。

- `Garage_Garden` 的第二个材质含有打包的花叶图集。请保留花叶 UV 和材质槽顺序，导出时会给枝条和花心分配中性采样区，生成 [花叶贴图](garage-ivy.png)。
- 带有 `GrainSpace` 和 `RawOak` 属性的部件共享 [木纹和瓦面贴图](garage-paint.jpg)。脚本自动展开 UV 并烘焙颜色变化。两张细节贴图都按线性数据读取，以中灰为基准叠加在顶点色上，昼夜光照由游戏计算。

- `boundsXZ` 每四个数对应一个局部碰撞矩形，按最小 X、最小 Z、最大 X、最大 Z 排列。调整小屋、立柱、轮胎或设备后需同步更新。
- `Garage_Lamps.lightsXYZ` 每三个数对应一盏棚灯的局部 X、Y、Z。两盏灯与道路共用夜间光照。
- 游戏加载 [GLB](codepark-garage.glb) 并复用现有风格化着色器。模型无法加载时仍能通过旧版棚架换车。

先保存 Blender 原稿，再在仓库根目录运行后台导出。脚本只在导出进程中修改材质和 UV，保留原稿。请一起更新 GLB 和两张细节贴图。

```powershell
blender --background resources/garage/codepark-garage.blend --python-exit-code 1 --python tools/build_garage.py
node --test test/garage.test.mjs
```
