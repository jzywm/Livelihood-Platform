import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const a=require('C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator');
const mp=await a.connect({wsEndpoint:'ws://127.0.0.1:9420'});
const page=await mp.currentPage();
const xp='//*[contains(concat(" ",normalize-space(@class)," ")," ocr-result ")]';
let e;
try { e=await page.xpath(xp); console.log('xpath ok', !!e); } catch(err){ console.log('xpath throw', String(err&&err.message||err).slice(0,300)); process.exit(0); }
for (const [label,fn] of [
 ['attr tier',()=>e.attribute('data-tier')],
 ['attr region',()=>e.attribute('data-region')],
 ['text',()=>e.text()],
]) { try { const v=await fn(); console.log(label,'=>', typeof v==='string'?v.slice(0,200):v); } catch(err){ console.log(label,'THROW',String(err&&err.message||err).slice(0,500)); } }
try { const t=await (await page.$('*')).text(); console.log('page text',t.slice(0,300)); } catch(err){ console.log('page text THROW',String(err&&err.message||err).slice(0,300)); }
process.exit(0);
