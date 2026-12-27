"""辅助核对：把页面 PNG 分离出的四个字形与本地字体模板做形状相似度比对。
仅用于交叉核对执行 Bot 的 ASCII 转写，不联网、非 OCR 服务、不读取服务端答案、不调用 test-answer。
"""
from PIL import Image, ImageDraw, ImageFont
from collections import Counter
import sys

src = sys.argv[1]
im = Image.open(src).convert('RGB'); W,H = im.size; px = im.load()
c = Counter(im.getdata()); bg = c.most_common(1)[0][0]
# 与 captcha-ascii-threshold.py 相同：取频次最高的 4 个前景色，用其精确像素框定槽位，再纳入邻近主色像素。
chars = [(col,cnt) for col,cnt in c.most_common(12) if col != bg and cnt >= 40][:4]
glyphs=[]
for col,cnt in chars:
    core={(x,y) for y in range(H) for x in range(W) if px[x,y]==col}
    xs=[x for x,_ in core]; ys=[y for _,y in core]
    x0,y0,x1,y1=min(xs)-2,min(ys)-2,max(xs)+2,max(ys)+2
    pts={(x,y) for y in range(max(0,y0),min(H-1,y1)+1) for x in range(max(0,x0),min(W-1,x1)+1)
         if sum(abs(a-b) for a,b in zip(px[x,y],col))<=70}
    m=Image.new('L',(x1-x0+1,y1-y0+1),0); mp=m.load()
    for x,y in pts: mp[x-x0,y-y0]=255
    glyphs.append((x0,y0,x1,y1,col,m))
glyphs.sort(key=lambda t:(t[0]+t[2])/2)
print(f'image={src} size={W}x{H} background={bg} glyphs={len(glyphs)}')

def norm(mask, size=64, target_h=48):
    w,h=mask.size; scale=target_h/h; nw=max(1,round(w*scale))
    m=mask.resize((nw,target_h),Image.Resampling.LANCZOS)
    out=Image.new('L',(size,size),0); out.paste(m,((size-nw)//2,(size-target_h)//2)); return out

fonts=['arialbd.ttf','arial.ttf','calibrib.ttf','calibri.ttf','verdanab.ttf','verdana.ttf','tahomabd.ttf','tahoma.ttf','consolab.ttf','consola.ttf']
CH='ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
templates={}
for font in fonts:
    try: f=ImageFont.truetype('C:/Windows/Fonts/'+font,160)
    except Exception: continue
    for ch in CH:
        t=Image.new('L',(240,240),0); d=ImageDraw.Draw(t); d.text((40,20),ch,font=f,fill=255)
        bb=t.getbbox()
        if not bb: continue
        t=t.crop(bb)
        for ang in (-15,-10,-6,-3,0,3,6,10,15):
            r=t.rotate(ang,expand=True,resample=Image.Resampling.BICUBIC,fillcolor=0) if ang else t
            n=norm(r); templates.setdefault((font,ch),[]).append((ang,n))

for idx,(x0,y0,x1,y1,col,m) in enumerate(glyphs,1):
    gn=norm(m); gp=gn.load(); ga=sum(1 for y in range(64) for x in range(64) if gp[x,y]>64)
    scores={}
    for (font,ch),l in templates.items():
        for ang,n in l:
            p=n.load(); ta=sum(1 for y in range(64) for x in range(64) if p[x,y]>64)
            inter=sum(1 for y in range(64) for x in range(64) if gp[x,y]>64 and p[x,y]>64)
            union=ga+ta-inter
            iou=inter/union if union else 0
            if iou>scores.get(ch,0): scores[ch]=iou
    top=sorted(scores.items(),key=lambda kv:-kv[1])[:8]
    print(f'char{idx} color={col} bbox=({x0},{y0})-({x1},{y1}) size={m.size}')
    print('  '+' '.join(f'{k}={v:.3f}' for k,v in top))
