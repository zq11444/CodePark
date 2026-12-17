# 目录与路径契约

本项目的整理目标是保持现有静态部署和公开入口，同时让源码、运行资产、制作原稿与开发产物各自具有明确边界。目录迁移不改变驾驶、碰撞、展示或交互逻辑。

## 稳定入口

- 页面入口始终是根目录 `index.html`。
- 本地入口为 `http://localhost:3000/index.html`。
- 部署到 GitHub Pages 等项目子路径时，继续使用相对 URL，不把资源写成 `/assets/...`。
- `assets/` 与 `projects/` 位于仓库根目录；整理内部源码时不改变其公开 URL。

## 职责边界

| 目录 | 可以包含 | 不应包含 |
| --- | --- | --- |
| `src/` | 第一方浏览器模块、样式 | 测试、工具、文档、制作原稿 |
| `assets/` | 浏览器直接读取的模型与图片、必要许可和清单 | Blender 原稿、建模过程报告、过程预览 |
| `vendor/` | 第三方运行依赖及其固定资源 | 第一方业务逻辑 |
| `projects/` | 可独立访问的 iframe 项目 | 主场景内部模块 |
| `test/` | 自动化测试 | 浏览器生产代码 |
| `tools/` | 本地服务器、资产导出与维护工具 | 页面运行时导入的模块 |
| `docs/` | 架构、来源、报告及长期保留图片 | 临时测试结果 |
| `resources/` | `.blend` 原稿、建模报告和制作预览 | 浏览器必须加载的运行资源 |

## 依赖方向

- `index.html` 加载 `src/main.js` 和 `src/style.css`。
- `src/` 可以导入同目录模块和 `vendor/`，可以读取 `assets/`、打开 `projects/`。
- `src/` 不得依赖 `test/`、`tools/`、`docs/`、`resources/` 或过程截图。
- `test/` 可以读取和导入 `src/`，并检查公开资产。
- `tools/` 可以读取 `resources/` 并写入 `assets/`；生产代码不依赖工具运行。

## 两类相对路径

ES 模块导入相对于当前模块文件解析：

```js
import { FontLoader } from '../vendor/FontLoader.js';
const { GLTFLoader } = await import('../vendor/examples/jsm/loaders/GLTFLoader.js');
```

运行资产通过 `import.meta.url` 明确定位，避免依赖当前 HTML 的路径：

```js
const assetUrl = new URL('../assets/example.glb', import.meta.url).href;
```

不要把模块路径和资源 URL 混为一谈，也不要全局替换 `./` 为 `../`。

## 过程产物

- `test/result.txt` 是测试输出，不是源码。
- 根目录 `shots/`、`artifacts/` 用于临时输出时不进入版本控制。
- 有长期文档价值的截图放入 `docs/images/`。
- `.superpowers/` 与 `.impeccable/` 是本地工具工作区，不作为项目源码发布。

## 修改检查

涉及目录或公开路径的修改，需要检查：

1. 页面、模块、字体和 GLB 请求没有 404。
2. 根路径和 `/CodePark/` 子路径均可部署。
3. 驾驶、换车、昼夜切换、项目打开与退出正常。
4. README 中的全部测试通过。
5. 新文件符合上述依赖方向，未把本地产物带入源码目录。
