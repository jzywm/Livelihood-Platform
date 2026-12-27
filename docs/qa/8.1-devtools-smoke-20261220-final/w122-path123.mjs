// W135 验收官独立复跑：路径①②（新证据目录 8.1-devtools-smoke-20261220-final）
// 与 W121 同口径；差异：每轮/每页重装探针并清空日志（net 只含本轮请求），记录 token 签发时刻与 15 分钟有效期。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const automator = require('C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator');
const OUT = 'C:/soft/progrom/Livelihood-Platform/docs/qa/8.1-devtools-smoke-20261220-final';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => process.stdout.write(new Date().toISOString() + ' ' + a.map(String).join(' ') + '\n');

const res = { task: 'W135 路径①②（20261220-final）', operator: '软件公司-验收官', startedAt: new Date().toISOString(), paths: {} };
const save = () => fs.writeFileSync(path.join(OUT, 'w122-path123.json'), JSON.stringify(res, null, 2));

const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const rt = () => mp.evaluate(() => { const ps = getCurrentPages(); const p = ps.slice(-1)[0]; return { route: p && p.route, options: p && JSON.parse(JSON.stringify(p.options || {})), stack: ps.map((x) => x.route) }; });
const textOf = async () => {
  try { const p = await mp.currentPage(); const root = await p.$('*'); if (!root) return ''; const xml = await root.outerWxml(); return xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); } catch (e) { return ''; }
};
const dataOf = () => mp.evaluate(() => { const p = getCurrentPages().slice(-1)[0]; return JSON.parse(JSON.stringify(p && p.data || {})); });
const shot = async (n) => { try { await mp.screenshot({ path: path.join(OUT, n) }); return n; } catch (e) { return 'fail:' + e.message; } };
const waitFor = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) {} await sleep(500); } return null; };

// 探针：每次调用都“重装守卫 + 清空日志”，保证 net 只包含从本次清空之后发起的请求（不接受累计残留）
const resetProbe = () => mp.evaluate(() => {
  if (!globalThis.__w122Orig) globalThis.__w122Orig = wx.request;
  globalThis.__w122Patched = true;
  globalThis.__w122Log = [];
  const orig = globalThis.__w122Orig;
  wx.request = function (opts) {
    const rec = { url: opts && opts.url, method: opts && opts.method, t: Date.now() };
    globalThis.__w122Log.push(rec);
    return orig.call(wx, Object.assign({}, opts, {
      success: function (r) { rec.status = r && r.statusCode; rec.ms = Date.now() - rec.t; try { rec.body = JSON.parse(JSON.stringify(r.data)); } catch (e) { rec.body = String((r && r.data) || '').slice(0, 200); } if (opts && opts.success) opts.success(r); },
      fail: function (e) { rec.fail = (e && e.errMsg) || 'fail'; rec.ms = Date.now() - rec.t; if (opts && opts.fail) opts.fail(e); },
    }));
  };
  return true;
});
const netAll = async () => (await mp.evaluate(() => JSON.parse(JSON.stringify(globalThis.__w122Log || [])))).map((r) => ({
  method: r.method, url: String(r.url).replace('http://127.0.0.1:8081', ''), status: r.status, fail: r.fail, ms: r.ms,
  code: r.body && r.body.code, message: r.body && r.body.message,
}));

res.env = await mp.evaluate(() => ({ wxVersion: (wx.getAccountInfoSync && (wx.getAccountInfoSync().miniProgram || {}).appId) || null, sdk: (wx.getSystemInfoSync ? wx.getSystemInfoSync().SDKVersion : null) })).catch(() => null);

try {
  // ===== 路径① 未登录点「我的」→ 登录页 + 返回来路 =====
  const p1 = { attempts: [] };
  await resetProbe();
  await mp.evaluate(() => wx.clearStorageSync());
  log('storage cleared');
  await mp.reLaunch('/pages/home/index');
  await sleep(4000);
  p1.afterRelaunch = await rt();
  log('after reLaunch home', JSON.stringify(p1.afterRelaunch));
  for (let a = 1; a <= 2; a++) {
    await resetProbe();
    try { await mp.switchTab('/pages/home/index'); } catch (e) { log('switchTab home warn', e.message); }
    await sleep(2500);
    await mp.switchTab('/pages/mine/index');
    const landed = await waitFor(async () => { const r = await rt(); return r.route === 'pages/login/index' ? r : null; }, 20000);
    await sleep(1500);
    const txt = await textOf();
    const data = await dataOf();
    let inputCount = null;
    try { const p = await mp.currentPage(); inputCount = (await p.$$('.login__input')).length; } catch (e) {}
    const rec = {
      attempt: a, at: new Date().toISOString(), route: landed,
      redirect: landed && landed.options && landed.options.redirect,
      text: txt.slice(0, 320),
      pageDataHint: String(Object.values(data).filter((v) => typeof v === 'string' && v.includes('返回来路'))[0] || ''),
      decodedShown: /登录成功后将返回来路：\/pages\//.test(txt), inputCount,
    };
    p1.attempts.push(rec);
    log('path1 attempt', a, JSON.stringify({ route: rec.route && rec.route.route, stack: rec.route && rec.route.stack, redirect: rec.redirect, decoded: rec.decodedShown, inputs: rec.inputCount, hint: rec.pageDataHint }));
    if (String(rec.redirect || '').includes('mine')) { p1.chosen = rec; break; }
  }
  if (!p1.chosen) p1.chosen = p1.attempts[p1.attempts.length - 1];
  p1.pass = !!p1.chosen && p1.chosen.route && p1.chosen.route.route === 'pages/login/index' && p1.chosen.route.stack.length === 1 && !!p1.chosen.redirect && p1.chosen.decodedShown === true;
  p1.shot = await shot('w122-path1-login.png');
  res.paths.path1 = p1; save();
  log('path1 pass=', p1.pass);

  // ===== 路径② 两个 POST 均 200 且落 mine =====
  const p2 = { rounds: [] };
  let landedMine = null;
  for (let round = 1; round <= 3 && !landedMine; round++) {
    await resetProbe();
    let page = await mp.currentPage();
    let inputs = [];
    for (let w = 0; w < 10; w++) { page = await mp.currentPage(); try { inputs = await page.$$('.login__input'); } catch (e) { inputs = []; } if (inputs.length === 2) break; await sleep(700); }
    const rec = { round, at: new Date().toISOString(), inputs: inputs.length };
    try { const ghost = await page.$('.login__ghost'); if (ghost) { await ghost.tap(); rec.tappedGhost = true; } } catch (e) { rec.ghostErr = e.message; }
    const capRec = await waitFor(async () => {
      const recs = (await netAll()).filter((r) => typeof r.url === 'string' && r.url.includes('/acc/captcha') && r.method === 'GET');
      const last = recs[recs.length - 1];
      return last && last.status === 200 ? last : null;
    }, 25000);
    rec.captcha = capRec ? { status: capRec.status, ms: capRec.ms } : null;
    if (!capRec || inputs.length !== 2) { rec.error = !capRec ? 'captcha 未取到 200' : '输入框数量 ' + inputs.length; rec.net = await netAll(); p2.rounds.push(rec); save(); log('path2 round', round, rec.error, JSON.stringify(rec.captcha)); continue; }
    let captchaId = null;
    try {
      const body = (await mp.evaluate(() => { const rs = (globalThis.__w122Log || []).filter((r) => typeof r.url === 'string' && r.url.includes('/acc/captcha') && r.method === 'GET'); return rs.length ? JSON.parse(JSON.stringify(rs[rs.length - 1].body || {})) : null; }));
      captchaId = body && body.data && body.data.captchaId;
    } catch (e) { rec.captchaBodyErr = e.message; }
    if (!captchaId) { rec.error = 'captchaId 缺失'; rec.net = await netAll(); p2.rounds.push(rec); save(); log('path2 round', round, rec.error); continue; }
    const ansRes = await fetch(`http://127.0.0.1:8081/api/v1/acc/captcha/test-answer?captchaId=${encodeURIComponent(captchaId)}`);
    const ansJson = await ansRes.json();
    const answer = ansJson && ansJson.data && ansJson.data.answer;
    rec.captchaId = captchaId; rec.testAnswerHttp = ansRes.status;
    if (!answer) { rec.error = 'test-answer 无 answer'; rec.net = await netAll(); p2.rounds.push(rec); save(); log('path2 round', round, rec.error); continue; }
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
    rec.net = await netAll();
    const loginReq = (rec.net || []).filter((r) => String(r.url).includes('/acc/auth/miniprogram/login'));
    rec.loginReq = loginReq[loginReq.length - 1] || null;
    if (got) {
      landedMine = got; rec.ok = true; rec.landed = got;
      rec.tokenIssuedAt = new Date().toISOString();
      rec.tokenTtlSeconds = 900;
      rec.tokenExpiresAt = new Date(Date.now() + 900 * 1000).toISOString();
      res.token = { issuedAt: rec.tokenIssuedAt, ttlSeconds: 900, expiresAt: rec.tokenExpiresAt, source: 'AccProperties.java:196 accessTokenTtlSeconds=900L' };
      await sleep(2000);
      p2.after = await rt(); p2.afterText = (await textOf()).slice(0, 700); p2.shot = await shot('w122-path2-after-login.png');
    } else { rec.ok = false; rec.text = (await textOf()).slice(0, 500); rec.route = await rt(); }
    p2.rounds.push(rec); save();
    log('path2 round', round, 'ok=', rec.ok, 'ms=', rec.loginMs, 'loginReq=', JSON.stringify(rec.loginReq), 'net=', JSON.stringify(rec.net.map((r) => `${r.method} ${r.url} ${r.status}/${r.ms}`)));
  }
  p2.pass = !!landedMine;
  p2.postsBoth200 = (p2.rounds.find((r) => r.ok) ? (() => {
    const cs = (p2.rounds.find((r) => r.ok).net || []).filter((r) => String(r.url).includes('/acc/captcha/verify'));
    const lg = (p2.rounds.find((r) => r.ok).net || []).filter((r) => String(r.url).includes('/acc/auth/miniprogram/login'));
    return cs.length > 0 && cs.every((x) => x.status === 200) && lg.length > 0 && lg.every((x) => x.status === 200);
  })() : false);
  res.paths.path2 = p2; save();
  log('path2 pass=', p2.pass, 'postsBoth200=', p2.postsBoth200);
} catch (e) { res.error = String((e && e.stack) || e); log('FATAL', res.error); }
res.finishedAt = new Date().toISOString(); save();
console.log(JSON.stringify({
  path1: res.paths.path1 && { pass: res.paths.path1.pass, chosen: res.paths.path1.chosen && { route: res.paths.path1.chosen.route, stack: res.paths.path1.chosen.route && res.paths.path1.chosen.route.stack, redirect: res.paths.path1.chosen.redirect, decodedShown: res.paths.path1.chosen.decodedShown, inputCount: res.paths.path1.chosen.inputCount } },
  path2: res.paths.path2 && { pass: res.paths.path2.pass, postsBoth200: res.paths.path2.postsBoth200, rounds: res.paths.path2.rounds.map((r) => ({ round: r.round, ok: r.ok, loginMs: r.loginMs, statuses: (r.net || []).map((n) => `${n.method} ${n.url} ${n.status}/${n.ms}`) })) },
  token: res.token, error: res.error,
}, null, 2));
await mp.disconnect();
