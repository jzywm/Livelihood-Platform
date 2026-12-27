// W121 验收官独立复跑 v2：路径①②③（最终实例 2026-12-19，devtools 重开 PID 12176 后）
// 变化：不搞多轮 churn；每步落盘；登录页来路判据同时取 outerWxml 文本与页面 data。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const automator = require('C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator');
const OUT = 'C:/soft/progrom/Livelihood-Platform/docs/qa/8.1-devtools-smoke-20261219';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => process.stdout.write(new Date().toISOString() + ' ' + a.map(String).join(' ') + '\n');

const res = { task: 'W121 路径①②③（v2）', operator: '软件公司-验收官', startedAt: new Date().toISOString(), paths: {} };
const save = () => fs.writeFileSync(path.join(OUT, 'w121-path123.json'), JSON.stringify(res, null, 2));

const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const rt = () => mp.evaluate(() => { const ps = getCurrentPages(); const p = ps.slice(-1)[0]; return { route: p && p.route, options: p && JSON.parse(JSON.stringify(p.options || {})), stack: ps.map((x) => x.route) }; });
const textOf = async () => {
  try { const p = await mp.currentPage(); const root = await p.$('*'); if (!root) return ''; const xml = await root.outerWxml(); return xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); } catch (e) { return ''; }
};
const dataOf = () => mp.evaluate(() => { const p = getCurrentPages().slice(-1)[0]; return JSON.parse(JSON.stringify(p && p.data || {})); });
const shot = async (n) => { try { await mp.screenshot({ path: path.join(OUT, n) }); return n; } catch (e) { return 'fail:' + e.message; } };
const getLogs = () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w121Log || []))));
const netSlice = async (from) => (await getLogs()).slice(from).map((r) => ({ method: r.method, url: String(r.url).replace('http://127.0.0.1:8081', ''), status: r.status, fail: r.fail, ms: r.ms, code: r.body && r.body.code, message: r.body && r.body.message }));
const waitFor = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) {} await sleep(500); } return null; };

try {
  await mp.evaluate(() => {
    if (globalThis.__w121Patched) return true;
    globalThis.__w121Patched = true;
    globalThis.__w121Log = [];
    const orig = wx.request;
    wx.request = function (opts) {
      const rec = { url: opts && opts.url, method: opts && opts.method, t: Date.now() };
      globalThis.__w121Log.push(rec);
      return orig.call(wx, Object.assign({}, opts, {
        success: function (r) { rec.status = r && r.statusCode; rec.ms = Date.now() - rec.t; try { rec.body = JSON.parse(JSON.stringify(r.data)); } catch (e) { rec.body = String((r && r.data) || '').slice(0, 200); } if (opts && opts.success) opts.success(r); },
        fail: function (e) { rec.fail = (e && e.errMsg) || 'fail'; rec.ms = Date.now() - rec.t; if (opts && opts.fail) opts.fail(e); },
      }));
    };
    return true;
  });
  log('probe installed');

  // ===== 路径① =====
  const p1 = { attempts: [] };
  await mp.evaluate(() => wx.clearStorageSync());
  log('storage cleared');
  await mp.reLaunch('/pages/home/index');
  await sleep(4000);
  p1.afterRelaunch = await rt();
  log('after reLaunch home', JSON.stringify(p1.afterRelaunch));
  for (let a = 1; a <= 2; a++) {
    await mp.switchTab('/pages/home/index');
    await sleep(2500);
    await mp.switchTab('/pages/mine/index');
    const landed = await waitFor(async () => { const r = await rt(); return r.route === 'pages/login/index' ? r : null; }, 20000);
    await sleep(1500);
    const txt = await textOf();
    const data = await dataOf();
    let inputCount = null;
    try { const p = await mp.currentPage(); inputCount = (await p.$$('.login__input')).length; } catch (e) {}
    const rec = { attempt: a, at: new Date().toISOString(), route: landed, redirect: landed && landed.options && landed.options.redirect, text: txt.slice(0, 320), pageDataHint: String(Object.values(data).filter((v) => typeof v === 'string' && v.includes('返回来路'))[0] || ''), decodedShown: /登录成功后将返回来路：\/pages\//.test(txt), inputCount };
    p1.attempts.push(rec);
    log('path1 attempt', a, JSON.stringify({ route: rec.route && rec.route.route, stack: rec.route && rec.route.stack, redirect: rec.redirect, decoded: rec.decodedShown, inputs: rec.inputCount, hint: rec.pageDataHint }));
    if (String(rec.redirect || '').includes('mine')) { p1.chosen = rec; break; }
  }
  if (!p1.chosen) p1.chosen = p1.attempts[p1.attempts.length - 1];
  p1.pass = !!p1.chosen && p1.chosen.route && p1.chosen.route.route === 'pages/login/index' && p1.chosen.route.stack.length === 1 && !!p1.chosen.redirect && p1.chosen.decodedShown === true;
  p1.shot = await shot('w121-path1-login.png');
  res.paths.path1 = p1; save();
  log('path1 pass=', p1.pass);

  // ===== 路径② =====
  const p2 = { rounds: [] };
  let landedMine = null;
  for (let round = 1; round <= 3 && !landedMine; round++) {
    let page = await mp.currentPage();
    let inputs = [];
    for (let w = 0; w < 10; w++) { page = await mp.currentPage(); try { inputs = await page.$$('.login__input'); } catch (e) { inputs = []; } if (inputs.length === 2) break; await sleep(700); }
    const from = (await getLogs()).length;
    const rec = { round, at: new Date().toISOString(), inputs: inputs.length };
    try { const ghost = await page.$('.login__ghost'); if (ghost) { await ghost.tap(); rec.tappedGhost = true; } } catch (e) { rec.ghostErr = e.message; }
    const capRec = await waitFor(async () => {
      const recs = (await getLogs()).filter((r) => typeof r.url === 'string' && r.url.includes('/acc/captcha') && r.method === 'GET');
      const last = recs[recs.length - 1];
      return last && last.status === 200 && last.body && last.body.data ? last : null;
    }, 25000);
    rec.captcha = capRec ? { status: capRec.status, ms: capRec.ms, hasImage: !!(capRec.body.data && (capRec.body.data.image || capRec.body.data.imageBase64)), keys: Object.keys((capRec.body.data) || {}) } : null;
    if (!capRec || inputs.length !== 2) { rec.error = !capRec ? 'captcha 未取到 200' : '输入框数量 ' + inputs.length; rec.net = await netSlice(from); p2.rounds.push(rec); save(); log('path2 round', round, rec.error, JSON.stringify(rec.captcha)); continue; }
    const captchaId = capRec.body.data.captchaId;
    const ansRes = await fetch(`http://127.0.0.1:8081/api/v1/acc/captcha/test-answer?captchaId=${encodeURIComponent(captchaId)}`);
    const ansJson = await ansRes.json();
    const answer = ansJson && ansJson.data && ansJson.data.answer;
    rec.captchaId = captchaId; rec.testAnswerHttp = ansRes.status; rec.testAnswer = answer;
    if (!answer) { rec.error = 'test-answer 无 answer'; rec.net = await netSlice(from); p2.rounds.push(rec); save(); log('path2 round', round, rec.error); continue; }
    await inputs[0].input('13800001111');
    await inputs[1].input(answer);
    rec.filled = [];
    try { rec.filled.push(await inputs[0].value()); rec.filled.push(await inputs[1].value()); } catch (e) {}
    const submit = await page.$('.login__submit');
    if (!submit) { rec.error = '未找到 .login__submit'; p2.rounds.push(rec); save(); continue; }
    const t0 = Date.now();
    await submit.tap();
    const got = await waitFor(async () => { const r = await rt(); return r.route === 'pages/mine/index' ? r : null; }, 30000);
    rec.loginMs = Date.now() - t0;
    rec.net = await netSlice(from);
    if (got) {
      landedMine = got; rec.ok = true; rec.landed = got;
      await sleep(2000);
      p2.after = await rt(); p2.afterText = (await textOf()).slice(0, 700); p2.shot = await shot('w121-path2-after-login.png');
    } else { rec.ok = false; rec.text = (await textOf()).slice(0, 500); rec.route = await rt(); }
    p2.rounds.push(rec); save();
    log('path2 round', round, 'ok=', rec.ok, 'ms=', rec.loginMs, JSON.stringify(rec.net.map((r) => `${r.method} ${r.url} ${r.status}/${r.ms}`)));
  }
  p2.pass = !!landedMine;
  res.paths.path2 = p2; save();
  log('path2 pass=', p2.pass);

  // ===== 路径③ =====
  const p3 = { items: [] };
  if (p2.pass) {
    await mp.switchTab('/pages/home/index');
    await sleep(3500);
    const home = await rt(); p3.home = home;
    for (const key of ['shops', 'rankings', 'mine', 'assistant']) {
      const rec = { key };
      try {
        const from = (await getLogs()).length;
        const entry = await waitFor(async () => { const p = await mp.currentPage(); const list = await p.$$('.home-entry'); for (const b of list) if ((await b.attribute('data-entry')) === key) return b; return null; }, 15000);
        if (!entry) { rec.error = '未找到 .home-entry[data-entry=' + key + ']'; rec.pass = false; p3.items.push(rec); save(); log('path3', key, 'entry missing'); continue; }
        await entry.tap();
        await sleep(3000);
        rec.route = await rt(); rec.text = (await textOf()).slice(0, 220); rec.net = await netSlice(from); rec.shot = await shot(`w121-path3-${key}.png`);
        rec.pass = !!rec.route.route && rec.route.route !== 'pages/home/index';
        if (rec.pass) { await mp.switchTab('/pages/home/index'); await sleep(2500); }
      } catch (e) { rec.error = String((e && e.message) || e); rec.pass = false; }
      p3.items.push(rec); save();
      log('path3', key, 'pass=', rec.pass, 'route=', rec.route && rec.route.route, rec.error || '');
    }
  } else { p3.skipped = '路径②未通过'; }
  p3.pass = p3.items.length === 4 && p3.items.every((x) => x.pass === true);
  res.paths.path3 = p3; save();
  log('path3 pass=', p3.pass);
} catch (e) { res.error = String((e && e.stack) || e); log('FATAL', res.error); }
res.finishedAt = new Date().toISOString(); save();
console.log(JSON.stringify({ path1: res.paths.path1 && { pass: res.paths.path1.pass, chosen: res.paths.path1.chosen }, path2: res.paths.path2 && { pass: res.paths.path2.pass }, path3: res.paths.path3 && { pass: res.paths.path3.pass }, error: res.error }, null, 2));
await mp.disconnect();
