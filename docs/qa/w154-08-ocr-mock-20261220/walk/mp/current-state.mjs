import { createRequire } from 'node:module';
const ROOT='C:/soft/progrom/Livelihood-Platform';
const require=createRequire(import.meta.url);
const automator=require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const mp=await automator.connect({wsEndpoint:'ws://127.0.0.1:9420'});
const out=await mp.evaluate(()=>{
  const ps=getCurrentPages();
  const p=ps[ps.length-1];
  let keys=[]; try{keys=wx.getStorageInfoSync().keys;}catch{}
  const get=(k)=>{try{return wx.getStorageSync(k);}catch{return '';}};
  const a=get('msz.miniprogram.session.access-token');
  return {route:p?p.route:null, stack:ps.map(x=>x.route), keys, tokenPresent:!!a, tokenLength:typeof a==='string'?a.length:0, now:Date.now(), probe:!!globalThis.__w146};
});
console.log(JSON.stringify(out,null,2));
const page=await mp.currentPage();
console.log('text:', (await page.text()).slice(0,600));
process.exit(0);
