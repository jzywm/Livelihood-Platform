import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const a=require('C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator');
const mp=await a.connect({wsEndpoint:'ws://127.0.0.1:9420'});
const r=await mp.evaluate(()=>{const ps=getCurrentPages(); const p=ps[ps.length-1]; return {route:p.route,stack:ps.map(x=>x.route),chooseImage:typeof wx.chooseImage,env:wx.env.USER_DATA_PATH};});
console.log(JSON.stringify(r));
const p=await mp.currentPage(); const el=await p.$('*'); console.log((await el.text()).slice(0,1500));
process.exit(0);
