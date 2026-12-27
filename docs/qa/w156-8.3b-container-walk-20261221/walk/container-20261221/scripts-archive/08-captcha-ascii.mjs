import fs from 'node:fs';
import { connectTarget, listTargets } from 'file:///C:/soft/progrom/Livelihood-Platform/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/cdp-lib.mjs';
const tabs=await listTargets(); const t=tabs.find(x=>x.type==='page'&&x.url.includes('15173')&&x.url.includes('login')); if(!t)throw new Error('no login tab'); const c=await connectTarget(t);
const out=await c.evaluate(`(()=>{
 const e=document.querySelector('.login__captcha-image'); const img=e&&(e.tagName==='IMG'?e:e.querySelector('img'));
 const cv=document.createElement('canvas'); cv.width=img.naturalWidth; cv.height=img.naturalHeight; const ctx=cv.getContext('2d'); ctx.drawImage(img,0,0);
 const W=cv.width,H=cv.height; const d=ctx.getImageData(0,0,W,H).data; const counts=new Map();
 for(let i=0;i<d.length;i+=4){const k=d[i]+','+d[i+1]+','+d[i+2]; counts.set(k,(counts.get(k)||0)+1);}
 const sorted=[...counts.entries()].sort((a,b)=>b[1]-a[1]); const bg=sorted[0][0]; const chars=sorted.slice(1).filter(([c,n])=>n>=40).slice(0,4);
 const items=chars.map(([col,cnt],idx)=>{const [r,g,b]=col.split(',').map(Number); const pts=new Set(); for(let y=0;y<H;y++)for(let x=0;x<W;x++){const i=(y*W+x)*4; if(d[i]===r&&d[i+1]===g&&d[i+2]===b)pts.add(x+','+y);} const xs=[...pts].map(p=>+p.split(',')[0]); const ys=[...pts].map(p=>+p.split(',')[1]); return {col,cnt,x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys),pts};});
 items.sort((a,b)=>(a.x0+a.x1)/2-(b.x0+b.x1)/2);
 let s='image='+W+'x'+H+' bg='+bg+' bgCount='+sorted[0][1]+'\\n'; let n=0;
 for(const it of items){ n++; s+='\\n--- char'+n+' color='+it.col+' pixels='+it.cnt+' bbox=('+it.x0+','+it.y0+')-('+it.x1+','+it.y1+') ---\\n'; for(let y=it.y0;y<=it.y1;y++){let row=''; for(let x=it.x0;x<=it.x1;x++) row+=it.pts.has(x+','+y)?'#':' '; s+=row+'\\n';}}
 return s;
})()`);
console.log(out);
fs.writeFileSync('C:/soft/progrom/Livelihood-Platform/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/08/h5/a-real-login/captcha-ascii.txt',out+'\n');
c.close();
