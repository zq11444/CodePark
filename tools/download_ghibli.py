import concurrent.futures
import json
import os
import re
import time
import urllib.request

BASE = "https://www.ghibli.jp"
OUT = "references/ghibli/all"

FILMS = [
    ("chihiro", "千与千寻"),
    ("totoro", "龙猫"),
    ("majo", "魔女宅急便"),
    ("howl", "哈尔的移动城堡"),
    ("kazetachinu", "起风了"),
    ("porco", "红猪"),
    ("ponyo", "悬崖上的金鱼姬"),
    ("mononoke", "幽灵公主"),
    ("laputa", "天空之城"),
    ("karigurashi", "借东西的小人阿莉埃蒂"),
    ("marnie", "回忆中的玛妮"),
    ("kokurikozaka", "虞美人盛开的山坡"),
    ("omoide", "岁月的童话"),
    ("kimitachi", "你想活出怎样的人生"),
]


def fetch_bytes(url, retries=4):
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (reference archive)"})
            with urllib.request.urlopen(req, timeout=40) as r:
                return r.read()
        except Exception as e:
            last = e
            time.sleep(1.5 * (i + 1))
    raise last


def collect_urls():
    items = []
    for slug, cn in FILMS:
        html = fetch_bytes(f"{BASE}/works/{slug}/").decode("utf-8", "ignore")
        urls = sorted(set(re.findall(r"https://www\.ghibli\.jp/gallery/[a-z0-9]+\.jpg", html)))
        os.makedirs(f"{OUT}/{slug}", exist_ok=True)
        for u in urls:
            fname = u.rsplit("/", 1)[1]
            items.append((u, f"{OUT}/{slug}/{fname}", slug, cn))

    wp_html = fetch_bytes(f"{BASE}/info/013251/").decode("utf-8", "ignore")
    wp_links = re.findall(r'<a href="(https://www\.ghibli\.jp/images/[^"]+\.jpg)" title="([^"]+)" class="panelarea">', wp_html)
    os.makedirs(f"{OUT}/wallpapers", exist_ok=True)
    for u, title in wp_links:
        if "park" in u or "［縦］" in title or "縦" in title:
            continue
        fname = u.rsplit("/", 1)[1]
        items.append((u, f"{OUT}/wallpapers/{fname}", "wallpapers", title))

    seen = set()
    uniq = []
    for it in items:
        if it[1] not in seen:
            seen.add(it[1])
            uniq.append(it)
    return uniq


def download_one(it):
    url, path, slug, cn = it
    if os.path.exists(path) and os.path.getsize(path) > 20000:
        return (it, True, os.path.getsize(path))
    data = fetch_bytes(url)
    if len(data) < 10000:
        return (it, False, 0)
    with open(path, "wb") as f:
        f.write(data)
    return (it, True, len(data))


def main():
    items = collect_urls()
    print(f"Total URLs to download: {len(items)}", flush=True)
    ok, fail = 0, 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as ex:
        futs = {ex.submit(download_one, it): it for it in items}
        for i, fut in enumerate(concurrent.futures.as_completed(futs), 1):
            it, success, size = fut.result()
            if success:
                ok += 1
            else:
                fail += 1
                print("FAIL", it[0], flush=True)
            if i % 50 == 0 or i == len(items):
                print(f"Progress {i}/{len(items)} ok={ok} fail={fail}", flush=True)
    with open(f"{OUT}/manifest.json", "w", encoding="utf-8") as f:
        json.dump([{"path": p, "slug": s, "title": cn, "url": u} for u, p, s, cn in items], f, ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
