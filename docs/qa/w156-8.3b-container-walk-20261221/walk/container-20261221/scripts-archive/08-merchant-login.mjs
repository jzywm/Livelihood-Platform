import fs from 'node:fs';
import path from 'node:path';
import { connectTarget, listTargets, redactHeaders, sha256 } from 'file:///C:/soft/progrom/Livelihood-Platform/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/cdp-lib.mjs';
const OUT='C:/soft/progrom/Livelihood-Platform/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/08/h5/a-real-login';
const answer=process.argv[2]; if(!/^[A-Za-z0-9]{4}$/.test(answer||''))throw new Error('usage: node 08-merchant-login.mjs <4char>');
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms)); const at=()=>new Date().toISOString();
const tabs=await listTargets(); const t=tabs.find(x=>x.id==='B4E8E804E82F704B5FF971A1C6594578'); if(!t)throw new Error('capture tab gone'); const c=await connectTarget(t);
await c.send('Network.enable',{maxPostDataSize:10*1024*1024}); await c.send('Page.enable'); await c.send('Runtime.enable');
const JWT=String.fromCharCode(101,121,74); const JWT_RE=new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`,'g');
const SENSITIVE=/^(access.?token|refresh.?token|verify.?token|id.?token|token|captchatoken|authorization|password|passwd|secret|api.?key|session.?key|sessionkey)$/i;
function redactValue(v,key=''){if(Array.isArray(v))return v.map(x=>redactValue(x)); if(v&&typeof v==='object'){const o={};for(const[k,x]of Object.entries(v))o[k]=redactValue(x,k);return o;} if(typeof v==='string'){if(SENSITIVE.test(key))return v.startsWith('[REDACTED')?v:`[REDACTED:length=${v.length}]`;return v.replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`,'g'),'Bearer [REDACTED]').replace(JWT_RE,'[REDACTED:jwt]').replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey|session_key)=)[^&"\s]+/gi,'$1[REDACTED]');} return v;}
const redactText=(t)=>{if(typeof t!=='string')return t;try{return JSON.stringify(redactValue(JSON.parse(t)));}catch{return t.replace(/("(?:accessToken|refreshToken|verifyToken|token)"\s*:\s*")((?:\\.|[^"\\])*)(")/gi,(m,k,v,e)=>k+`[REDACTED:length=${v.length}]`+e).replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`,'g'),'Bearer [REDACTED]');}};
const res={task:'W156 08 商户正常登录（13800002222，一次性人工验证码，Bot 位图转写）',at:at(),targetId:t.id,answerLength:answer.length,requests:[],console:[]};
const reqs=[]; const byId=new Map(); const pending=[]; let seq=0;
c.on(msg=>{const p=msg.params;
 if(msg.method==='Network.requestWillBeSent'){const r=p.request;if(!/\/api\/v1\//.test(r.url))return;const rec={seq:++seq,requestId:p.requestId,url:String(r.url).replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey|session_key)=)[^&]+/gi,'$1[REDACTED]'),method:r.method,headers:redactHeaders(r.headers),postData:redactText(r.postData??null),startedAt:at()};reqs.push(rec);byId.set(p.requestId,rec);}
 else if(msg.method==='Network.responseReceived'){const rec=byId.get(p.requestId);if(rec){rec.status=p.response.status;rec.mimeType=p.response.mimeType;}}
 else if(msg.method==='Network.loadingFinished'){const rec=byId.get(p.requestId);if(rec&&rec.responseBody===undefined){pending.push(c.send('Network.getResponseBody',{requestId:p.requestId}).then(b=>{rec.responseBody=redactText(b.body);}).catch(e=>{rec.responseBodyError=String(e.message||e);}));}}
 else if(msg.method==='Network.loadingFailed'){const rec=byId.get(p.requestId);if(rec)rec.failed=p.errorText;}
 else if(msg.method==='Runtime.consoleAPICalled'&&['error','warning'].includes(p.type)){res.console.push({at:at(),type:p.type,text:p.args.map(a=>a.value??a.description).join(' ').slice(0,1000)});}
});
const flush=async()=>{await Promise.allSettled(pending);pending.length=0;};
await c.evaluate(`(()=>{const ins=document.querySelectorAll('.login__input input'); ins[0].focus(); ins[0].select(); return ins.length;})()`);
await c.typeInto(`document.querySelectorAll('.login__input input')[0]`,'13800002222');
await c.typeInto(`document.querySelectorAll('.login__input input')[1]`,answer);
const filled=await c.evaluate(`[...document.querySelectorAll('.login__input input')].map(e=>e.value.length)`);
res.filledLengths=filled; if(filled[0]!==11||filled[1]!==4)throw new Error('filled mismatch '+JSON.stringify(filled));
await c.screenshot(path.join(OUT,'login-filled.png'));
await c.clickElement('.login__submit');
let ok=false; for(let i=0;i<80;i++){const s=await c.evaluate(`(()=>({hash:location.hash,url:location.href,body:document.body.innerText.slice(0,500)}))()`); if(s.hash==='#/'||s.hash===''||/首页/.test(s.body)){ok=true;res.landed=s;break;} await sleep(250);}
await sleep(1500); await flush();
res.landed=res.landed||await c.evaluate(`(()=>({hash:location.hash,url:location.href,body:document.body.innerText.slice(0,500)}))()`);
res.loginOk=ok; res.requests=reqs.map(({responseBody,...r})=>r); res.requestBodies=Object.fromEntries(reqs.filter(r=>r.responseBody).map(r=>[r.seq,{url:r.url,status:r.status,responseBody:r.responseBody}]));
res.sessionKeys=await c.evaluate(`(()=>[...Object.keys(localStorage)].filter(k=>k.startsWith('msz.miniprogram.session.')).map(k=>k+':'+(localStorage.getItem(k)||'').length))()`);
await c.screenshot(path.join(OUT,'after-login.png'));
res.finishedAt=at();
fs.writeFileSync(path.join(OUT,'login-result.json'),JSON.stringify(res,null,2)+'\n');
console.log(JSON.stringify({at:res.at,loginOk:res.loginOk,landed:res.landed,filledLengths:res.filledLengths,sessionKeys:res.sessionKeys,requests:reqs.map(r=>({seq:r.seq,method:r.method,url:r.url,status:r.status,failed:r.failed})),console:res.console},null,2));
c.close();
