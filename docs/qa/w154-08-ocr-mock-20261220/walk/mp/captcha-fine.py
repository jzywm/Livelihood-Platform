from PIL import Image, ImageDraw, ImageFont
from collections import Counter
import sys, os
src=sys.argv[1]
im=Image.open(src).convert('RGB'); W,H=im.size; px=im.load()
c=Counter(im.getdata()); bg=c.most_common(1)[0][0]
chars=[(col,cnt) for col,cnt in c.most_common(14) if col!=bg and cnt>=40][:4]
glyphs=[]
for col,cnt in chars:
    core={(x,y) for y in range(H) for x in range(W) if px[x,y]==col}
    xs=[x for x,_ in core]; ys=[y for _,y in core]
    x0,y0,x1,y1=min(xs)-2,min(ys)-2,max(xs)+2,max(ys)+2
    pts={(x,y) for y in range(max(0,y0),min(H-1,y1)+1) for x in range(max(0,x0),min(W-1,x1)+1)
         if sum(abs(a-b) for a,b in zip(px[x,y],col))<=110}
    m=Image.new('L',(x1-x0+1,y1-y0+1),0); mp=m.load()
    for x,y in pts: mp[x-x0,y-y0]=255
    glyphs.append((x0,col,m))
glyphs.sort(key=lambda t:t[0])
print('bg',bg)
def norm(mask, size=64, target_h=48):
    w,h=mask.size; scale=target_h/h; nw=max(1,round(w*scale))
    m=mask.resize((nw,target_h),Image.Resampling.LANCZOS)
    out=Image.new('L',(size,size),0); out.paste(m,((size-nw)//2,(size-target_h)//2)); return out
fonts=['arialbd.ttf','arial.ttf','segoeuib.ttf','segoeui.ttf','msyhbd.ttc','msyh.ttc','calibrib.ttf','calibri.ttf','verdanab.ttf','verdana.ttf','tahomabd.ttf','tahoma.ttf','consolab.ttf','consola.ttf','trebucbd.ttf','trebuc.ttf','micross.ttf']
CH='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
templates={}
for font in fonts:
    try: f=ImageFont.truetype('C:/Windows/Fonts/'+font,30)
    except Exception: continue
    for ch in CH:
        t=Image.new('L',(120,120),0); d=ImageDraw.Draw(t); d.text((30,30),ch,font=f,fill=255)
        bb=t.getbbox()
        if not bb: continue
        t=t.crop(bb)
        for ang in range(-16,17,2):
            r=t.rotate(ang,expand=True,resample=Image.Resampling.BICUBIC,fillcolor=0) if ang else t
            n=norm(r); templates.setdefault((font,ch),[]).append((ang,n))
for idx,(x0,col,m) in enumerate(glyphs,1):
    gn=norm(m); gp=gn.load(); ga=sum(1 for y in range(64) for x in range(64) if gp[x,y]>64)
    scores={}
    for (font,ch),l in templates.items():
        for ang,n in l:
            p=n.load(); ta=sum(1 for y in range(64) for x in range(64) if p[x,y]>64)
            inter=sum(1 for y in range(64) for x in range(64) if gp[x,y]>64 and p[x,y]>64)
            union=ga+ta-inter
            iou=inter/union if union else 0
            if iou>scores.get(ch,0): scores[ch]=iou
    top=sorted(scores.items(),key=lambda kv:-kv[1])[:12]
    print(f'char{idx} col={col} size={m.size}')
    print('  '+' '.join(f'{k}={v:.3f}' for k,v in top))
