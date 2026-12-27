"""补充视图：按与字符主色的 RGB 距离阈值提取笔画，辅助执行 Bot 目视核对。
仅读取页面实际渲染并保存的 PNG；非 OCR、不联网、不调用 test-answer。
"""
from PIL import Image
from collections import Counter
import sys

src, dst = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB')
W, H = im.size
px = im.load()
c = Counter(im.getdata())
bg, bgcount = c.most_common(1)[0]
chars = [(col, cnt) for col, cnt in c.most_common(12) if col != bg and cnt >= 40][:4]
items = []
for col, cnt in chars:
    pts = set()
    for y in range(H):
        for x in range(W):
            r, g, b = px[x, y]
            if abs(r - col[0]) + abs(g - col[1]) + abs(b - col[2]) <= 70:
                pts.add((x, y))
    # 只保留该字符槽位内的连通大块附近像素：先按精确主色 bbox 定位，再向四周扩 2 像素。
    core = {(x, y) for y in range(H) for x in range(W) if px[x, y] == col}
    xs = [x for x, _ in core]
    ys = [y for _, y in core]
    x0, y0, x1, y1 = min(xs) - 2, min(ys) - 2, max(xs) + 2, max(ys) + 2
    pts = {(x, y) for (x, y) in pts if x0 <= x <= x1 and y0 <= y <= y1}
    items.append((x0, y0, x1, y1, col, pts))
items.sort(key=lambda t: (t[0] + t[2]) / 2)
out = [f'image={src} size={W}x{H} background={bg}', 'method=与主色 RGB 曼哈顿距离<=70 的像素（含抗锯齿边缘），按主色 4 字符槽位裁切；辅助目视，非 OCR']
for idx, (x0, y0, x1, y1, col, pts) in enumerate(items, 1):
    out += ['', f'--- char{idx} color={col} ink_pixels={len(pts)} crop=({x0},{y0})-({x1},{y1}) ---']
    for y in range(max(0, y0), min(H - 1, y1) + 1):
        out.append(''.join('#' if (x, y) in pts else ' ' for x in range(max(0, x0), min(W - 1, x1) + 1)))
open(dst, 'w', encoding='utf-8').write('\n'.join(out) + '\n')
print(f'wrote {dst}: {len(items)} chars')
