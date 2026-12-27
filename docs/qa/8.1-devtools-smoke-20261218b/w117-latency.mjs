// W117 诊断：同一网关端点「Node 直连」与「微信开发者工具 wx.request」时延对比
// 目的：定位路径④ 一店一档 504/5002 的来源（gateway 路由级 1s 超时 vs 开发者工具链路开销）
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const automator = require('C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator');
const OUT = 'C:/soft/progrom/Livelihood-Platform/docs/qa/8.1-devtools-smoke-20261218b';
const BASE = 'http://127.0.0.1:8081/api/v1';
const res = { startedAt: new Date().toISOString(), base: BASE, nodeFetch: {}, devtools: {} };

const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });

const devSide = await mp.evaluate(async () => {
  const base = 'http://127.0.0.1:8081/api/v1';
  const token = wx.getStorageSync('msz.miniprogram.session.access-token');
  const req = (url, headers) =>
    new Promise((resolve) => {
      const t0 = Date.now();
      wx.request({
        url,
        method: 'GET',
        header: headers || {},
        success: (r) => resolve({ status: r.statusCode, ms: Date.now() - t0, code: r.data && r.data.code, message: r.data && r.data.message }),
        fail: (e) => resolve({ status: 0, ms: Date.now() - t0, fail: e && e.errMsg }),
      });
    });
  const series = async (u, h, n) => {
    const out = [];
    for (let i = 0; i < n; i++) out.push(await req(u, h));
    return out;
  };
  const captcha = await series(`${base}/acc/captcha?type=IMAGE`, null, 8);
  const cred = token ? await series(`${base}/cred/merchants/m_2001`, { authorization: `Bearer ${token}` }, 8) : [];
  return { hasToken: !!token, tokenLen: token ? String(token).length : 0, captcha, cred };
});
res.devtools = devSide;

// Node 直连同端点基线（与开发者工具同一时刻）
const stats = (arr) => {
  const ms = arr.map((x) => x.ms).sort((a, b) => a - b);
  return { n: arr.length, p50: ms[Math.floor(ms.length / 2)], min: ms[0], max: ms[ms.length - 1], statuses: arr.map((x) => x.status) };
};
const nodeCaptcha = [];
for (let i = 0; i < 8; i++) {
  const t0 = Date.now();
  const r = await fetch(`${BASE}/acc/captcha?type=IMAGE`);
  await r.text();
  nodeCaptcha.push({ status: r.status, ms: Date.now() - t0 });
}
const nodeCred = [];
if (devSide.hasToken) {
  const token = await mp.evaluate(() => wx.getStorageSync('msz.miniprogram.session.access-token'));
  for (let i = 0; i < 8; i++) {
    const t0 = Date.now();
    const r = await fetch(`${BASE}/cred/merchants/m_2001`, { headers: { authorization: `Bearer ${token}` } });
    await r.text();
    nodeCred.push({ status: r.status, ms: Date.now() - t0 });
  }
}
res.nodeFetch = { captcha: nodeCaptcha, cred: nodeCred };
res.summary = { nodeCaptcha: stats(nodeCaptcha), devCaptcha: stats(devSide.captcha), nodeCred: stats(nodeCred), devCred: stats(devSide.cred) };
res.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, 'w117-latency.json'), JSON.stringify(res, null, 2));
console.log(JSON.stringify(res.summary, null, 2));
console.log('devCaptcha raw', JSON.stringify(devSide.captcha.map((x) => x.status + ':' + x.ms)));
console.log('devCred raw', JSON.stringify(devSide.cred.map((x) => x.status + ':' + x.ms + ':' + (x.code || ''))));
await mp.disconnect();
