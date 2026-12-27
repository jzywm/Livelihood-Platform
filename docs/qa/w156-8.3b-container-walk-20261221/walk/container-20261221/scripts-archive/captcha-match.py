import sys
from PIL import Image, ImageDraw, ImageFont, ImageOps
from collections import Counter
im = Image.open(sys.argv[1]).convert('RGB')
W,H=im.size; px=im.load(); c=Counter(im.getdata()); bg=c.most_common(1)[0][0]
cols=[col for col,cnt in c.most_common(20) if col!=bg and cnt>=100]
# cluster: keep dark candidates
cols=[col for col in cols if sum(col)<460]
# unique-ish and top 4
glyphcols=[]
for col in cols:
    if all(sum(abs(col[i]-g[i]) for i in range(3))>15 for g in glyphcols):
        glyphcols.append(col)
    if len(glyphcols)==4: break
glyphcols.sort(key=lambda col: min(x for y in range(H) for x in range(W) if px[x,y]==col))
print('bg',bg,'glyphcols',glyphcols)
ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
FONT='.tmp/w156/DejaVuSans-Bold.ttf'
def render(ch, ang):
    f=ImageFont.truetype(FONT,30)
    can=Image.new('L',(80,70),0); d=ImageDraw.Draw(can)
    d.text((20,10),ch,font=f,fill=255)
    if ang!=0:
        can=can.rotate(ang, resample=Image.BICUBIC, expand=False, center=(40,30))
    bb=can.getbbox()
    return can.crop(bb)
def norm(mask, size=(28,30)):
    # returns float mask resized preserving aspect
    bb=mask.getbbox(); m=mask.crop(bb)
    m.thumbnail(size, Image.LANCZOS)
    canvas=Image.new('L',(size[0]+8,size[1]+8),0)
    canvas.paste(m, ((canvas.width-m.width)//2, (canvas.height-m.height)//2))
    return canvas
def best_iou(gmask, tmask):
    ga=norm(gmask); ta=norm(tmask)
    ga=ga.point(lambda p: 1 if p>80 else 0); ta=ta.point(lambda p: 1 if p>80 else 0)
    gp=set(i for i,p in enumerate(ga.getdata()) if p); tp=set(i for i,p in enumerate(ta.getdata()) if p)
    best=0
    for dx in range(-3,4):
        for dy in range(-3,4):
            t2=set()
            w=ga.width
            for i in tp:
                x=i%w+dx; y=i//w+dy
                if 0<=x<w and 0<=y<ga.height: t2.add(y*w+x)
            inter=len(gp&t2); uni=len(gp|t2)
            if uni and inter/uni>best: best=inter/uni
    return best
for idx, col in enumerate(glyphcols):
    mask=Image.new('L',(W,H),0); mp=mask.load()
    for y in range(H):
        for x in range(W):
            p=px[x,y]
            ds=[sum((p[i]-g[i])**2 for i in range(3))**0.5 for g in glyphcols]
            k=min(range(4), key=lambda j: ds[j])
            x0=5+27*idx; x1=x0+27
            if x0<=x<x1 and k==idx and ds[k]<70: mp[x,y]=255
    bb=mask.getbbox()
    print(f'--- glyph{idx+1} color={col} bbox={bb} ink={sum(1 for p in mask.getdata() if p)} ---')
    scores=[]
    for ch in ALPHABET:
        bs=(-1,None)
        for ang in [a/2 for a in range(-28,29,2)]:
            t=render(ch,ang)
            s=best_iou(mask,t)
            if s>bs[0]: bs=(s,ang)
        scores.append((bs[0],ch,bs[1]))
    # aggregate by char (max)
    best={}
    for s,ch,ang in scores:
        if s>best.get(ch,(-1,None))[0]: best[ch]=(s,ang)
    top=sorted(((v[0],ch,v[1]) for ch,v in best.items()), reverse=True)[:6]
    print('  top:', ', '.join(f'{ch}={s:.3f}@{ang}' for s,ch,ang in top))
