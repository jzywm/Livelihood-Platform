"""把图形验证码 PNG 做精确主色分离，输出每个字符的 ASCII 位图。

仅辅助执行 Bot 目视转写：不做 OCR、不联网、不调用 test-answer。
来源：参照 docs/qa/w140-captcha-login-20261220/mp-captcha-ascii.py 的离线做法。
"""
from collections import Counter
import sys

from PIL import Image

src = sys.argv[1] if len(sys.argv) > 1 else 'captcha-1005.png'
dst = sys.argv[2] if len(sys.argv) > 2 else 'captcha-1005-ascii.txt'
im = Image.open(src).convert('RGB')
W, H = im.size
px = im.load()
c = Counter(im.getdata())
bg, bgcount = c.most_common(1)[0]
chars = [(col, cnt) for col, cnt in c.most_common(12)
         if col != bg and cnt >= 40][:4]
items = []
for col, cnt in chars:
    pts = set()
    for y in range(H):
        for x in range(W):
            if px[x, y] == col:
                pts.add((x, y))
    xs = [x for x, _ in pts]
    ys = [y for _, y in pts]
    items.append(((min(xs), min(ys), max(xs), max(ys)), col, cnt, pts))
items.sort(key=lambda t: (t[0][0] + t[0][2]) / 2)
out = []
out.append(f'image={src} size={W}x{H} background={bg} bgPixels={bgcount}')
out.append('method=按精确主色分离（每字符一种颜色，噪声点因不满足颜色/计数阈值被忽略）；执行 Bot 目视转写，非 OCR')
for idx, (bbox, col, cnt, pts) in enumerate(items, 1):
    x0, y0, x1, y1 = bbox
    out.append('')
    out.append(f'--- char{idx} color={col} pixels={cnt} bbox=({x0},{y0})-({x1},{y1}) size={x1-x0+1}x{y1-y0+1} ---')
    for y in range(y0, y1 + 1):
        out.append(''.join('#' if (x, y) in pts else ' ' for x in range(x0, x1 + 1)))
open(dst, 'w', encoding='utf-8').write('\n'.join(out) + '\n')
print(f'wrote {dst}: {len(items)} chars')
