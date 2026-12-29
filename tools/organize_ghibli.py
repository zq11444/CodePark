import collections
import colorsys
import json
import os
from PIL import Image

ROOT = "references/ghibli"
TAGS_DIR = os.path.join(ROOT, "tags")
THUMBS_DIR = os.path.join(ROOT, "thumbs")
BY_THEME = os.path.join(ROOT, "by-theme")
TOP_DIR = os.path.join(ROOT, "top-picks")
SKIP_IDS = set(range(81, 121))

CAT_LABELS = {
    "town": "城镇建筑",
    "grass": "草地田野",
    "sky": "天空云朵",
    "water": "水面海景",
    "forest": "森林植被",
}
TIME_LABELS = {
    "day": "晴昼",
    "morning": "清晨",
    "sunset": "黄昏暖光",
    "twilight": "蓝调暮色",
    "night": "夜晚",
    "overcast": "阴雨风暴",
}


def _pixels(im):
    fn = getattr(im, "get_flattened_data", None)
    return list(fn() if fn else im.getdata())


def link_or_copy(src, dst):
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if os.path.exists(dst):
        return
    try:
        os.link(src, dst)
    except OSError:
        import shutil
        shutil.copy2(src, dst)


def top_palette(im, n=5):
    small = im.convert("RGB").resize((120, 68))
    q = small.quantize(colors=8, method=Image.Quantize.MEDIANCUT).convert("RGB")
    counts = collections.Counter(_pixels(q))
    return ["#%02x%02x%02x" % rgb for rgb, _ in counts.most_common(n)]


def group_palette(images, region, predicate):
    px_list = []
    for path in images:
        im = Image.open(path).convert("RGB")
        w, h = im.size
        crop = im.crop(region(w, h)).resize((64, 32))
        for rgb in list(_pixels(crop)):
            r, g, b = rgb
            hh, ll, ss = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
            if predicate(hh, ll, ss):
                px_list.append(rgb)
    if len(px_list) < 20:
        return []
    cols = 64
    rows = min(200, len(px_list) // cols)
    pool = Image.new("RGB", (cols, max(1, rows)))
    pool.putdata(px_list[:pool.width * pool.height])
    q = pool.quantize(colors=6, method=Image.Quantize.MEDIANCUT).convert("RGB")
    counts = collections.Counter(_pixels(q))
    return ["#%02x%02x%02x" % rgb for rgb, _ in counts.most_common(6)]


def main():
    index_map = json.load(open(os.path.join(ROOT, "sheets", "index_map.json"), encoding="utf-8"))
    by_id = {m["id"]: m for m in index_map}

    merged = {}
    for fname in sorted(os.listdir(TAGS_DIR)):
        if fname.endswith(".json"):
            for item in json.load(open(os.path.join(TAGS_DIR, fname), encoding="utf-8")):
                if item["id"] not in SKIP_IDS and item["id"] in by_id:
                    merged[item["id"]] = item

    items = []
    for iid in sorted(merged):
        tag = merged[iid]
        meta = by_id[iid]
        rel = meta["rel"]
        src = os.path.join(ROOT, "all", rel)
        thumb_rel = f"thumbs/{rel}"
        thumb_path = os.path.join(ROOT, thumb_rel)
        os.makedirs(os.path.dirname(thumb_path), exist_ok=True)
        if not os.path.exists(thumb_path):
            im = Image.open(src).convert("RGB")
            im.thumbnail((480, 270))
            im.save(thumb_path, quality=82)
        im_full = Image.open(src).convert("RGB")
        pal = top_palette(im_full)

        for cat in tag["cats"]:
            fname = f"{iid:03d}_{os.path.basename(rel)}"
            link_or_copy(src, os.path.join(BY_THEME, cat, tag["time"], fname))
        if tag.get("score") == 3:
            link_or_copy(src, os.path.join(TOP_DIR, tag["cats"][0], f"{iid:03d}_{os.path.basename(rel)}"))

        items.append({
            "id": iid,
            "thumb": thumb_rel,
            "full": f"all/{rel}",
            "film": meta["title"],
            "slug": meta["slug"],
            "url": meta["url"],
            "cats": tag["cats"],
            "time": tag["time"],
            "score": tag["score"],
            "pal": pal,
        })

    data_out = {
        "catLabels": CAT_LABELS,
        "timeLabels": TIME_LABELS,
        "counts": {
            "total_downloaded": len(index_map),
            "curated": len(items),
            "skipped_range": "#81-#120 (sheet 05-06, 触发内容审核误判，已按要求排除)",
        },
        "items": items,
    }
    with open(os.path.join(ROOT, "gallery-data.js"), "w", encoding="utf-8") as f:
        f.write("window.GHIBLI_DATA = ")
        json.dump(data_out, f, ensure_ascii=False)
        f.write(";\n")

    pal_report = {}
    for t in TIME_LABELS:
        paths = [os.path.join(ROOT, it["full"]) for it in items if it["time"] == t and "sky" in it["cats"]]
        pal_report[f"sky_{t}"] = group_palette(
            paths, lambda w, h: (0, 0, w, int(h * 0.32)),
            lambda hh, ll, ss: 0.50 <= hh <= 0.78 and ll > 0.15
        )
    for t in ["day", "morning", "sunset", "overcast", "night"]:
        paths = [os.path.join(ROOT, it["full"]) for it in items if it["time"] == t and ("grass" in it["cats"] or "forest" in it["cats"])]
        pal_report[f"foliage_{t}"] = group_palette(
            paths, lambda w, h: (0, int(h * 0.45), w, h),
            lambda hh, ll, ss: 0.18 <= hh <= 0.46 and 0.08 < ll < 0.85 and ss > 0.12
        )
    paths = [os.path.join(ROOT, it["full"]) for it in items if "water" in it["cats"]]
    pal_report["water_all"] = group_palette(
        paths, lambda w, h: (0, int(h * 0.35), w, int(h * 0.9)),
        lambda hh, ll, ss: 0.42 <= hh <= 0.65 and ss > 0.1
    )
    with open(os.path.join(ROOT, "palettes.json"), "w", encoding="utf-8") as f:
        json.dump(pal_report, f, ensure_ascii=False, indent=2)

    write_html(ROOT)
    print(f"Organized {len(items)} curated items, {len(pal_report)} palette groups")


def write_html(root):
    html = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>吉卜力环境参考画廊 · CodePark 复刻参考</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: "Microsoft YaHei", system-ui, sans-serif; background: #f5f2ea; color: #2c3138; }
  header { position: sticky; top: 0; z-index: 10; background: rgba(245,242,234,.96); backdrop-filter: blur(8px); border-bottom: 1px solid #ded8cb; padding: 12px 20px; }
  h1 { margin: 0 0 6px; font-size: 19px; }
  .sub { font-size: 12px; color: #6c6a64; margin-bottom: 10px; }
  .row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-top: 6px; font-size: 13px; }
  .row .label { width: 44px; color: #6c6a64; flex-shrink: 0; }
  button.chip { border: 1px solid #d4cec0; background: #fffdf8; border-radius: 999px; padding: 4px 12px; cursor: pointer; font-size: 12px; color: #3a3f48; }
  button.chip.active { background: #2f5d50; border-color: #2f5d50; color: #fff; }
  select, input { border: 1px solid #d4cec0; border-radius: 6px; padding: 4px 8px; background: #fffdf8; font-size: 12px; }
  main { padding: 16px 20px 40px; }
  #count { font-size: 12px; color: #6c6a64; margin-bottom: 10px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 14px; }
  .card { background: #fffdf8; border-radius: 10px; overflow: hidden; box-shadow: 0 1px 4px rgba(0,0,0,.08); cursor: pointer; transition: transform .12s ease, box-shadow .12s ease; }
  .card:hover { transform: translateY(-2px); box-shadow: 0 4px 14px rgba(0,0,0,.14); }
  .card img { width: 100%; aspect-ratio: 16/9; object-fit: cover; display: block; background: #ddd; }
  .meta { padding: 8px 10px; font-size: 12px; }
  .meta .top { display: flex; justify-content: space-between; color: #555; margin-bottom: 5px; }
  .tags { display: flex; flex-wrap: wrap; gap: 4px; }
  .tag { background: #eef0ea; border-radius: 4px; padding: 1px 6px; font-size: 11px; color: #3b5a4f; }
  .stars { color: #d9941e; letter-spacing: 1px; }
  .pal { display: flex; height: 8px; margin-top: 7px; border-radius: 3px; overflow: hidden; }
  .pal span { flex: 1; }
  .modal { position: fixed; inset: 0; background: rgba(15,18,22,.86); display: none; align-items: center; justify-content: center; z-index: 100; padding: 24px; }
  .modal.open { display: flex; }
  .modal-inner { max-width: 1400px; max-height: 94vh; background: #1e2228; color: #eee; border-radius: 10px; padding: 12px 16px; overflow: auto; }
  .modal-inner img { max-width: 100%; max-height: 76vh; display: block; margin: 0 auto 10px; }
  .modal-inner a { color: #8fd3c7; font-size: 12px; text-decoration: none; margin-right: 16px; }
  .modal-inner .pal { height: 14px; margin-top: 8px; }
</style>
</head>
<body>
<header>
  <h1>吉卜力官方剧照 · 环境复刻参考库</h1>
  <div class="sub" id="sub"></div>
  <div class="row" id="cats"><span class="label">主题</span></div>
  <div class="row" id="times"><span class="label">时段</span></div>
  <div class="row" id="scores">
    <span class="label">评分</span>
    <button class="chip active" data-s="0">全部</button>
    <button class="chip" data-s="2">2★ 以上</button>
    <button class="chip" data-s="3">仅 3★ 杰作</button>
    <span style="margin-left:12px" class="label">影片</span>
    <select id="filmSel"><option value="">全部影片</option></select>
    <input id="q" type="search" placeholder="搜索编号或文件名，如 12 或 chihiro">
    <button class="chip" id="reset">重置筛选</button>
  </div>
</header>
<main>
  <div id="count"></div>
  <div class="grid" id="grid"></div>
</main>
<div class="modal" id="modal">
  <div class="modal-inner">
    <div style="display:flex;justify-content:space-between;margin-bottom:8px;font-size:14px">
      <span id="mTitle"></span>
      <button class="chip" id="mClose">关闭 (Esc)</button>
    </div>
    <img id="mImg" src="" alt="">
    <div class="tags" id="mTags"></div>
    <div class="pal" id="mPal"></div>
    <div style="margin-top:8px">
      <a id="mFull" href="" target="_blank">打开 1920px 原图</a>
      <a id="mSrc" href="" target="_blank">ghibli.jp 官方来源页</a>
    </div>
  </div>
</div>
<script src="gallery-data.js"></script>
<script>
const D = window.GHIBLI_DATA;
const state = { cat: "", time: "", score: 0, film: "", q: "" };
const sub = document.getElementById('sub');
sub.textContent = `官方共下载 ${D.counts.total_downloaded} 张，精选环境参考 ${D.counts.curated} 张 · 排除区间：${D.counts.skipped_range} · 分类文件夹见 by-theme/ 与 top-picks/`;

function mkChips(containerId, map, key, allLabel) {
  const box = document.getElementById(containerId);
  const add = (val, label) => {
    const b = document.createElement('button');
    b.className = 'chip' + (state[key] === val ? ' active' : '');
    b.textContent = label;
    b.dataset.v = val;
    b.onclick = () => {
      state[key] = val;
      box.querySelectorAll('.chip').forEach(x => x.classList.toggle('active', x.dataset.v === String(val)));
      render();
    };
    box.appendChild(b);
  };
  add('', allLabel);
  for (const [k, v] of Object.entries(map)) add(k, v);
}
mkChips('cats', D.catLabels, 'cat', '全部主题');
mkChips('times', D.timeLabels, 'time', '全部时段');

document.querySelectorAll('#scores .chip').forEach(b => {
  b.onclick = () => {
    state.score = Number(b.dataset.s);
    document.querySelectorAll('#scores .chip').forEach(x => x.classList.toggle('active', x === b));
    render();
  };
});

const films = [...new Set(D.items.map(i => i.film))];
const filmSel = document.getElementById('filmSel');
films.forEach(f => {
  const o = document.createElement('option'); o.value = f; o.textContent = f; filmSel.appendChild(o);
});
filmSel.onchange = () => { state.film = filmSel.value; render(); };
document.getElementById('q').oninput = e => { state.q = e.target.value.trim().toLowerCase(); render(); };
document.getElementById('reset').onclick = () => {
  state.cat = ''; state.time = ''; state.score = 0; state.film = ''; state.q = '';
  filmSel.value = '';
  document.getElementById('q').value = '';
  document.querySelectorAll('#cats .chip, #times .chip, #scores .chip').forEach(b => {
    const isAll = b.dataset.v !== undefined ? b.dataset.v === '' : Number(b.dataset.s) === 0;
    b.classList.toggle('active', isAll);
  });
  render();
};

function matches(it) {
  if (state.cat && !it.cats.includes(state.cat)) return false;
  if (state.time && it.time !== state.time) return false;
  if (it.score < state.score) return false;
  if (state.film && it.film !== state.film) return false;
  if (state.q) {
    const s = (it.id + ' ' + it.full + ' ' + it.film).toLowerCase();
    if (!s.includes(state.q)) return false;
  }
  return true;
}

function render() {
  const list = D.items.filter(matches).sort((a, b) => b.score - a.score || a.id - b.id);
  document.getElementById('count').textContent = `显示 ${list.length} / ${D.items.length} 张`;
  const grid = document.getElementById('grid');
  grid.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (const it of list) {
    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <img loading="lazy" src="${it.thumb}" alt="#${it.id}">
      <div class="meta">
        <div class="top"><span>#${it.id} · ${it.film}</span><span class="stars">${'★'.repeat(it.score)}</span></div>
        <div class="tags"><span class="tag">${D.timeLabels[it.time] || it.time}</span>${it.cats.map(c => `<span class="tag">${D.catLabels[c]}</span>`).join('')}</div>
        <div class="pal">${it.pal.map(p => `<span style="background:${p}"></span>`).join('')}</div>
      </div>`;
    card.onclick = () => openModal(it);
    frag.appendChild(card);
  }
  grid.appendChild(frag);
}

const modal = document.getElementById('modal');
function openModal(it) {
  document.getElementById('mTitle').textContent = `#${it.id} · ${it.film} · ${D.timeLabels[it.time]} · ${'★'.repeat(it.score)}`;
  document.getElementById('mImg').src = it.full;
  document.getElementById('mTags').innerHTML = it.cats.map(c => `<span class="tag">${D.catLabels[c]}</span>`).join(' ');
  document.getElementById('mPal').innerHTML = it.pal.map(p => `<span style="background:${p}" title="${p}"></span>`).join('');
  document.getElementById('mFull').href = it.full;
  document.getElementById('mSrc').href = it.url;
  modal.classList.add('open');
}
document.getElementById('mClose').onclick = () => modal.classList.remove('open');
modal.onclick = e => { if (e.target === modal) modal.classList.remove('open'); };
document.addEventListener('keydown', e => { if (e.key === 'Escape') modal.classList.remove('open'); });
render();
</script>
</body>
</html>
"""
    with open(os.path.join(root, "index.html"), "w", encoding="utf-8") as f:
        f.write(html)


if __name__ == "__main__":
    main()
