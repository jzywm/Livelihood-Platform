import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const a=require('C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator');
const mp=await a.connect({wsEndpoint:'ws://127.0.0.1:9420'});
const page=await mp.currentPage();
const info=await mp.evaluate(()=>({route:getCurrentPages().slice(-1)[0].route, stack:getCurrentPages().map(p=>p.route), logLen:(globalThis.__w146&&globalThis.__w146.log||[]).length, phase:globalThis.__w146&&globalThis.__w146.phase, choose:typeof wx.chooseImage}));
console.log(JSON.stringify(info));
try { const e=await page.$('.ocr-result'); console.log('dollar .ocr-result', !!e); } catch(e){ console.log('dollar err', String(e.message||e).slice(0,300)); }
try { const e=await page.xpath('//*[contains(concat(" ",normalize-space(@class)," ")," ocr-result ")]'); console.log('xpath', !!e, e? await e.attribute('data-tier'):null); } catch(e){ console.log('xpath err', String(e.message||e).slice(0,300)); }
process.exit(0);
