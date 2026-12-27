import fs from 'node:fs';
import path from 'node:path';
import { openH5Tab, connectTarget, listTargets, redactHeaders, sha256 } from 'file:///C:/soft/progrom/Livelihood-Platform/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/cdp-lib.mjs';
const OUT='C:/soft/progrom/Livelihood-Platform/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/08/h5/a-real-login';
const BASE='http://127.0.0.1:15173';
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const at=()=>new Date().toISOString();
const JWT=String.fromCharCode(101,121,74);
const JWT_RE=new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`,'g');
const redactText=(t)=>typeof t==='string'?t
 .replace(/("(?:accessToken|refreshToken|access_token|refresh_token|verifyToken|idToken|captchaToken|token|sessionKey|session_key)"\s*:\s*")((?:\\.|[^"\\])*)(")/gi,(m,k,v,e)=>k+(v.startsWith('[REDACTED')?v:`[REDACTED:length=${v.length}]`)+e)
 .replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`,'g'),'Bearer [REDACTED]')
 .replace(JWT_RE,'[REDACTED:jwt]'):t;
const redactUrl=(u)=>String(u).replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey|session_key)=)[^&]+/gi,'$1[REDACTED]');
const tabsBefore=(await listTargets()).map(t=>({type:t.type,url:t.url,id:t.id}));
const target=await openH5Tab('about:blank');
const c=await connectTarget(target);
await c.send('Network.enable',{maxPostDataSize:10*1024*1024});
await c.send('Page.enable'); await c.send('Runtime.enable');
await c.send('Page.navigate',{url:`${BASE}/?pre=w156-08-${Date.now()}`});
await sleep(1200);
await c.evaluate('localStorage.clear()');
const requests=[]; const byId=new Map(); const pending=[]; let seq=0;
c.on(msg=>{const p=msg.params;
 if(msg.method==='Network.requestWillBeSent'){const r=p.request; if(!/\/api\/v1\//.test(r.url))return; const rec={seq:++seq,requestId:p.requestId,url:redactUrl(r.url),method:r.method,headers:redactHeaders(r.headers),postData:redactText(r.postData??null),startedAt:at()}; requests.push(rec); byId.set(p.requestId,rec);}
 else if(msg.method==='Network.responseReceived'){const rec=byId.get(p.requestId); if(rec){rec.status=p.response.status;rec.mimeType=p.response.mimeType;}}
 else if(msg.method==='Network.loadingFinished'){const rec=byId.get(p.requestId); if(rec&&rec.responseBody===undefined){pending.push(c.send('Network.getResponseBody',{requestId:p.requestId}).then(b=>{rec.responseBodyRaw=b.body;rec.responseBody=redactText(b.body);}).catch(e=>{rec.responseBodyError=String(e.message||e);}));}}
 else if(msg.method==='Network.loadingFailed'){const rec=byId.get(p.requestId); if(rec)rec.failed=p.errorText;}
});
const flush=async()=>{await Promise.allSettled(pending);pending.length=0;};
await c.send('Page.navigate',{url:`${BASE}/?pre=w156-08-${Date.now()}#/pages/login/index`});
await c.waitFor("!!document.querySelector('.login__captcha-image')",30000);
await c.waitFor(`(()=>{const e=document.querySelector('.login__captcha-image');const img=e&&(e.tagName==='IMG'?e:e.querySelector('img'));return img&&img.complete&&img.naturalWidth>0;})()`,20000);
await sleep(600);
let capRec=null; for(let i=0;i<80;i++){capRec=requests.find(r=>/\/acc\/captcha\?/.test(r.url)&&r.method==='GET'&&typeof r.responseBodyRaw==='string'); if(capRec)break; await sleep(250);}
if(!capRec) throw new Error('captcha response not captured');
await flush();
const image=await c.evaluate(`(()=>{const e=document.querySelector('.login__captcha-image');const img=e&&(e.tagName==='IMG'?e:e.querySelector('img'));const r=e.getBoundingClientRect();return {tag:e.tagName,innerImg:img?{tag:img.tagName,complete:img.complete,naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight}:null,src:img?(img.currentSrc||img.src):null,rect:{x:r.left,y:r.top,width:r.width,height:r.height},visible:r.width>0&&r.height>0,pageText:document.body.innerText,url:location.href,hash:location.hash,localStorageKeys:[...Object.keys(localStorage)]};})()`);
const m=image.src.match(/^data:image\/(\w+);base64,(.*)$/s); if(!m)throw new Error('captcha not data url');
const imageBytes=Buffer.from(m[2],'base64'); const imageFile=path.join(OUT,'captcha.original.png'); fs.writeFileSync(imageFile,imageBytes);
const responseJson=JSON.parse(capRec.responseBodyRaw);
const full=path.join(OUT,'login-page.png'); await c.screenshot(full);
const zoom=path.join(OUT,'captcha-zoom.png'); await c.screenshot(zoom,{clip:{x:image.rect.x,y:image.rect.y,width:image.rect.width,height:image.rect.height,scale:3},captureBeyondViewport:false});
const rec={task:'W156 08 前置：商户账号 13800002222 一次性正常登录（验证码）',at:at(),base:BASE,targetId:target.id,image:{file:'captcha.original.png',bytes:imageBytes.length,sha256:sha256(imageBytes),width:image.innerImg?.naturalWidth,height:image.innerImg?.naturalHeight,rect:image.rect},captchaId:responseJson?.data?.captchaId??null,requestStatus:capRec.status,testAnswerCalls:requests.filter(r=>/test-answer/i.test(r.url)).length,page:{url:image.url,hash:image.hash,text:image.pageText},localStorageKeys:image.localStorageKeys,requests:requests.map(({responseBodyRaw,...r})=>r),tabsBefore};
fs.writeFileSync(path.join(OUT,'capture-phase.json'),JSON.stringify(rec,null,2)+'\n');
console.log(JSON.stringify({at:rec.at,targetId:target.id,captchaId:rec.captchaId,image:rec.image,page:rec.page,testAnswerCalls:rec.testAnswerCalls,requests:requests.map(r=>({seq:r.seq,method:r.method,url:r.url,status:r.status,failed:r.failed}))},null,2));
c.close();
