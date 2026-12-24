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
- `G`：换车。
- `L`：车灯。
- `T`：切换昼夜氛围。
- `M`：声音开关。
- `R`：重置车辆和场景。

触屏设备提供虚拟摇杆和交互按钮。

## 测试

在仓库根目录执行：

```bash
node --test test/camera.test.mjs test/collision.test.mjs test/environment-kit.test.mjs test/glyph.test.mjs test/pond.test.mjs test/tracks.test.mjs test/vehicle-glb.test.mjs test/world.test.mjs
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

环境套件：

1. 在 Blender 中打开 `resources/terrain/forest-pond.blend`。
2. 按 `assets/environment/SOURCE.md` 的说明运行 `tools/extract_forest_kit.py`。
3. 脚本输出到 `assets/environment/`，不会保存或覆盖 Blender 原稿。

资产来源和许可说明保存在对应资产目录及 `resources/` 中，不因目录整理而推定额外授权。

## 部署

将整个仓库根目录作为静态站点发布，保持 `index.html`、`src/`、`assets/`、`vendor/` 和 `projects/` 的相对位置。没有构建步骤，也不需要发布 `dist/`。

所有公开资源使用相对 URL 或基于 `import.meta.url` 的模块相对 URL，因此可部署在 `/CodePark/` 这类子路径下。
