import { createRequire } from 'node:module';
const ROOT='C:/soft/progrom/Livelihood-Platform';
const require=createRequire(import.meta.url);
const automator=require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const mp=await automator.connect({wsEndpoint:'ws://127.0.0.1:9420'});
const out=await mp.evaluate(()=>{
  const w=wx;
  const keys=Object.keys(w).filter(k=>/choose|image|media/i.test(k));
  const si=w.getSystemInfoSync();
  return {chooseImage:typeof w.chooseImage, chooseMedia:typeof w.chooseMedia, chooseMessageFile:typeof w.chooseMessageFile, keys, platform:si.platform, sdkVersion:si.SDKVersion};
});
console.log(JSON.stringify(out,null,2));
process.exit(0);
