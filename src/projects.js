/**
 * 时间轴公路 · 节点配置
 * ------------------------------------------------------------
 * 改这个文件就能更新 3D 场景里的里程碑和停车区：
 *   - date / title / description  会画在 3D 展板和底部询问卡片上
 *   - status: 'published'         彩色展板 + 可打开预览
 *   - status: 'coming_soon'       巡回放映巴士 + 筹备海报和路锥，暂不开放预览
 *   - previewImage                3D 展板首选网页截图（可选）；缺失/加载失败自动兜底绘制明亮卡片
 *   - url                         弹窗 iframe 加载的地址
 *   - x / z                       路侧停车框中心坐标（地面 180×180，边界 ±87.5）
 *   - roadX / roadZ               该展位旁的柏油公路中心线坐标（停车框在公路外侧）
 *
 * 节点 1 指向 ZQ 的博客「灯的拾石记」：https://zengqing.icu/
 * 远程站点已允许被 iframe 嵌入；若对方后续添加 X-Frame-Options/CSP，
 * 预览弹窗会被浏览器拦截，此时可改用「新标签页打开」。
 * 想切回示例页时，把 url 改回 './projects/demo.html' 即可。
 */

/**
 * 开屏地标的 3D 立体石雕文字。
 * 支持任意英文大写字母 A-Z 与空格，例如 'CODEPARK' / 'MY BLOG'。
 * 字母统一按大写排版（石雕惯例，且矢量兜底字形仅支持大写）。
 */
export const SITE_TITLE = 'CodePark';

export const TIMELINE_NODES = [
  {
    date: '2026.11.26',
    title: '灯的拾石记',
    cardDescription: 'ZQ 的个人博客',
    description: '驶入停车区，按 E 或点击按钮访问 ZQ 的博客「灯的拾石记」',
    url: 'https://zengqing.icu/',
    // 放一张 16:10 的博客截图到 assets/blog-preview.png 即可自动显示在 3D 展板上；
    // 文件缺失时展板会兜底画一张明亮清新的模拟博客卡片，不会黑屏。
    previewImage: new URL('../assets/blog-preview.png', import.meta.url).href,
    status: 'published',
    x: 12,
    z: 38,
    roadX: 4.0,
    roadZ: 38
  },
  {
    date: 'yshenyi.ink',
    title: '神的网站',
    description: '关于我 · 个人简介、开源贡献与技术栈',
    url: 'https://yshenyi.ink/about',
    previewImage: new URL('../assets/yshenyi-about.jpg', import.meta.url).href,
    openInNewTab: true,
    status: 'published',
    x: -28,
    z: 55,
    roadX: -42,
    roadZ: 55
  },
  {
    date: 'FUTURE',
    title: '更多创意探索',
    poster: 'balloon',
    description: '更多创意作品正在筹备，敬请期待！',
    status: 'coming_soon',
    x: -60,
    z: 76,
    roadX: -66.5,
    roadZ: 76
  }
];
