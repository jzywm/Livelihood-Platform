// W135 验收官独立复跑：路径③④（新证据目录 8.1-devtools-smoke-20261220-final）
// 路径④ 严格要求：每个页面用「新页面实例」（reLaunch 销毁栈后重新进入），且每个页面进入前重装探针并清空日志，
// 使 net 只包含该页实例自己发起的请求；不接受累计/残留状态。token 过期（>15min）的轮次标 void，不用于判定。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const automator = require('C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator');
const OUT = 'C:/soft/progrom/Livelihood-Platform/docs/qa/8.1-devtools-smoke-20261220-final';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => process.stdout.write(new Date().toISOString() + ' ' + a.map(String).join(' ') + '\n');

const res = { task: 'W135 路径③④（20261220-final）', operator: '软件公司-验收官', startedAt: new Date().toISOString(), paths: {} };
const save = () => fs.writeFileSync(path.join(OUT, 'w122-path34.json'), JSON.stringify(res, null, 2));

// token 有效期（从路径①②结果读取，只读本目录文件）
try {
  const prev = JSON.parse(fs.readFileSync(path.join(OUT, 'w122-path123.json'), 'utf8'));
  res.token = prev.token || null;
} catch (e) { res.tokenReadError = e.message; }
const tokenExpiresAt = res.token && res.token.expiresAt ? Date.parse(res.token.expiresAt) : null;
const tokenState = () => ({ now: new Date().toISOString(), expiresAt: res.token && res.token.expiresAt, expired: tokenExpiresAt ? Date.now() > tokenExpiresAt : null, remainingSec: tokenExpiresAt ? Math.round((tokenExpiresAt - Date.now()) / 1000) : null });

const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const rt = () => mp.evaluate(() => { const ps = getCurrentPages(); const p = ps.slice(-1)[0]; return { route: p && p.route, options: p && JSON.parse(JSON.stringify(p.options || {})), stack: ps.map((x) => x.route) }; });
const textOf = async () => { try { const p = await mp.currentPage(); const root = await p.$('*'); if (!root) return ''; const xml = await root.outerWxml(); return xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); } catch (e) { return ''; } };
const shot = async (n) => { try { await mp.screenshot({ path: path.join(OUT, n) }); return n; } catch (e) { return 'fail:' + e.message; } };
const waitFor = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) {} await sleep(500); } return null; };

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

const findAnywhere = async (selector, match) => {
  const p = await mp.currentPage();
  const hosts = [];
  try { for (const h of await p.$$('*[u-i]')) hosts.push(h); } catch (e) {}
  for (const h of hosts) {
    let list = [];
    try { list = await h.$$(selector); } catch (e) { list = []; }
    for (const el of list) { if (!match || (await match(el))) return { el, via: 'host' }; }
  }
  let list = [];
  try { list = await p.$$(selector); } catch (e) {}
  for (const el of list) { if (!match || (await match(el))) return { el, via: 'page' }; }
  return { el: null };
};
const listCards = async () => {
  const p = await mp.currentPage();
  const out = [];
  const hosts = [];
  try { for (const h of await p.$$('*[u-i]')) hosts.push(h); } catch (e) {}
  for (const h of hosts) { try { for (const c of await h.$$('.shop-card')) { const id = await c.attribute('data-merchant-id'); if (id) out.push(id); } } catch (e) {} }
  if (!out.length) { try { for (const c of await p.$$('.shop-card')) { const id = await c.attribute('data-merchant-id'); if (id) out.push(id); } } catch (e) {} }
  return out;
};
const goHome = async () => { await mp.switchTab('/pages/home/index'); await sleep(2500); return rt(); };

try {
  // ===== 路径③ 4 个快捷入口 =====
  const p3 = { items: [], token: tokenState() };
  res.paths.path3 = p3; save();
  await resetProbe();
  await goHome();
  p3.home = await rt();
  p3.homeNet = await netAll();
  for (const key of ['shops', 'rankings', 'mine', 'assistant']) {
    const rec = { key, at: new Date().toISOString(), token: tokenState() };
    try {
      await resetProbe(); // 每个入口单独重装探针
      const found = await waitFor(async () => { const f = await findAnywhere('.home-entry', async (el) => (await el.attribute('data-entry')) === key); return f.el ? f : null; }, 20000);
      if (!found) { rec.error = '未找到 .home-entry[data-entry=' + key + ']'; rec.pass = false; p3.items.push(rec); save(); log('path3', key, rec.error); continue; }
      rec.via = found.via;
      const t0 = Date.now();
      await found.el.tap();
      const moved = await waitFor(async () => { const r = await rt(); return r.route && r.route !== 'pages/home/index' ? r : null; }, 25000);
      rec.navMs = Date.now() - t0;
      rec.route = moved || (await rt());
      await sleep(1200);
      rec.text = (await textOf()).slice(0, 240);
      rec.net = await netAll();
      rec.pageHadRequests = (rec.net || []).length > 0;
      rec.shot = await shot(`w122-path3-${key}.png`);
      rec.pass = !!rec.route.route && rec.route.route !== 'pages/home/index';
      log('path3', key, 'pass=', rec.pass, 'route=', rec.route.route, 'navMs=', rec.navMs, 'net=', JSON.stringify((rec.net || []).map((r) => `${r.method} ${r.url} ${r.status}/${r.ms}`)));
    } catch (e) { rec.error = String((e && e.message) || e); rec.pass = false; }
    p3.items.push(rec); save();
    await goHome();
  }
  p3.pass = p3.items.length === 4 && p3.items.every((x) => x.pass === true);
  save();
  log('path3 pass=', p3.pass);

  // ===== 路径④ 首页商品卡 → 一店一档有数据（严格：新页面实例 + 每页新接口记录）=====
  const p4 = { visits: [], criteria: '首次进入(新实例)列表卡片>0 且 点 m_2001 详情首屏接口200/价目三项/route+options+stack 正确/返回栈正确；每页有该实例自己的接口记录' };
  res.paths.path4 = p4; save();
  const enterShopsStrict = async (label) => {
    const v = { label, at: new Date().toISOString(), token: tokenState(), instance: {} };
    // 1) 新 home 实例：reLaunch 销毁全部页面栈
    await resetProbe();
    await mp.reLaunch('/pages/home/index');
    await sleep(3000);
    v.instance.homeReLaunchedAt = new Date().toISOString();
    v.homeRoute = await rt();
    v.homeStackLen = v.homeRoute && v.homeRoute.stack ? v.homeRoute.stack.length : null;
    v.homeNet = await netAll();
    v.homeHadRequests = v.homeNet.length > 0;
    if (!v.homeRoute || v.homeRoute.route !== 'pages/home/index') { v.error = 'reLaunch 后未落在 home: ' + JSON.stringify(v.homeRoute); return v; }
    // 2) 新 shops 实例：清空日志后点击入口
    await resetProbe();
    const f = await waitFor(async () => { const r = await findAnywhere('.home-entry', async (el) => (await el.attribute('data-entry')) === 'shops'); return r.el ? r : null; }, 20000);
    if (!f) { v.error = '未找到找好店入口'; return v; }
    v.via = f.via;
    await f.el.tap();
    const moved = await waitFor(async () => { const r = await rt(); return r.route === 'pages/shops/index' ? r : null; }, 25000);
    v.route = moved || (await rt());
    v.shopsStackLen = v.route && v.route.stack ? v.route.stack.length : null;
    const cards = await waitFor(async () => { const ids = await listCards(); return ids.length ? ids : null; }, 25000);
    v.cardIds = cards || (await listCards());
    v.cardCount = v.cardIds.length;
    await sleep(800);
    v.text = (await textOf()).slice(0, 400);
    v.net = await netAll();
    v.pageHadRequests = v.net.length > 0;
    v.shot = await shot(`w122-path4-${label}-shops.png`);
    return v;
  };

  const first = await enterShopsStrict('visit1');
  p4.visits.push(first); save();
  log('path4 visit1 cards=', first.cardCount, JSON.stringify(first.cardIds), 'stackLen=', first.shopsStackLen, 'net=', JSON.stringify((first.net || []).map((r) => `${r.method} ${r.url} ${r.status}/${r.ms}`)));

  let detail = null;
  let source = first.cardCount > 0 ? first : null;
  if (!source) {
    const second = await enterShopsStrict('visit2');
    p4.visits.push(second); save();
    log('path4 visit2 cards=', second.cardCount, JSON.stringify(second.cardIds), 'net=', JSON.stringify((second.net || []).map((r) => `${r.method} ${r.url} ${r.status}/${r.ms}`)));
    if (second.cardCount > 0) source = second;
  }
  p4.firstVisitFailed = first.cardCount === 0;
  p4.firstVisitHadRequests = first.pageHadRequests === true;

  if (source) {
    const d = { sourceVisit: source.label, at: new Date().toISOString(), token: tokenState() };
    await resetProbe(); // 详情页自己的探针窗口
    const target = await waitFor(async () => { const r = await findAnywhere('.shop-card', async (el) => (await el.attribute('data-merchant-id')) === 'm_2001'); return r.el ? r : null; }, 15000);
    const firstCard = target.el ? null : await waitFor(async () => { const r = await findAnywhere('.shop-card', null); return r.el ? r : null; }, 8000);
    const clicked = target.el || (firstCard && firstCard.el);
    d.clickedMerchant = target.el ? 'm_2001' : (firstCard ? (await firstCard.el.attribute('data-merchant-id')) : null);
    if (!clicked) { d.error = '未找到可点击商品卡'; }
    else {
      await clicked.tap();
      const moved = await waitFor(async () => { const r = await rt(); return r.route === 'pages/shop/detail' ? r : null; }, 25000);
      d.detailRoute = moved || (await rt());
      const priceSeen = await waitFor(async () => { const t = await textOf(); return /¥28\.00/.test(t) && /¥18\.00/.test(t) && /¥12\.00/.test(t) ? t : null; }, 25000);
      await sleep(800);
      d.priceSeen = !!priceSeen;
      d.detailText = (await textOf()).slice(0, 900);
      d.net = await netAll();
      d.pageHadRequests = d.net.length > 0;
      d.shot = await shot('w122-path4-detail.png');
      const merchantReq = (d.net || []).filter((r) => String(r.url).includes('/cred/merchants/' + d.clickedMerchant));
      d.merchantReq = merchantReq;
      d.checks = {
        merchantFirstEntryOk: merchantReq.length > 0 && merchantReq.every((r) => r.status === 200),
        routeOk: !!d.detailRoute && d.detailRoute.route === 'pages/shop/detail',
        stackOk: !!d.detailRoute && d.detailRoute.stack.length === 3 && d.detailRoute.stack[0] === 'pages/home/index' && d.detailRoute.stack[1] === 'pages/shops/index' && d.detailRoute.stack[2] === 'pages/shop/detail',
        optionsOk: !!d.detailRoute && d.detailRoute.options && d.detailRoute.options.merchantId === d.clickedMerchant,
        priceSeen: d.priceSeen,
      };
      try {
        await mp.navigateBack({ delta: 1 }); await sleep(2500);
        d.backRoute = await rt(); d.backOk = !!d.backRoute && d.backRoute.route === 'pages/shops/index';
        d.cardsAfterBack = (await listCards()).length;
        d.backShot = await shot('w122-path4-back.png');
      } catch (e) { d.backErr = e.message; }
      log('path4 detail checks', JSON.stringify(d.checks), 'clicked=', d.clickedMerchant, 'net=', JSON.stringify((d.net || []).map((r) => `${r.method} ${r.url} ${r.status}/${r.ms}`)), 'backOk=', d.backOk);
    }
    detail = d;
  }
  p4.detail = detail;
  p4.strictPass = !p4.firstVisitFailed && !!detail && !!detail.checks && detail.checks.merchantFirstEntryOk && detail.checks.routeOk && detail.checks.stackOk && detail.checks.optionsOk && detail.checks.priceSeen && detail.backOk === true && p4.firstVisitHadRequests === true;
  save();
  log('path4 strictPass=', p4.strictPass, 'firstVisitFailed=', p4.firstVisitFailed, 'firstVisitHadRequests=', p4.firstVisitHadRequests);
} catch (e) { res.error = String((e && e.stack) || e); log('FATAL', res.error); }
res.finishedAt = new Date().toISOString(); save();
console.log(JSON.stringify({
  path3: res.paths.path3 && { pass: res.paths.path3.pass, items: res.paths.path3.items.map((i) => ({ k: i.key, pass: i.pass, route: i.route && i.route.route, navMs: i.navMs, net: (i.net || []).length, err: i.error })) },
  path4: res.paths.path4 && { strictPass: res.paths.path4.strictPass, firstVisitFailed: res.paths.path4.firstVisitFailed, firstVisitHadRequests: res.paths.path4.firstVisitHadRequests, visits: res.paths.path4.visits.map((v) => ({ label: v.label, cardCount: v.cardCount, stackLen: v.shopsStackLen, homeHadRequests: v.homeHadRequests, net: (v.net || []).map((n) => `${n.status}/${n.ms} ${n.url}`), text: (v.text || '').slice(0, 120) })), detail: res.paths.path4.detail && { clicked: res.paths.path4.detail.clickedMerchant, checks: res.paths.path4.detail.checks, backOk: res.paths.path4.detail.backOk, net: (res.paths.path4.detail.net || []).map((n) => `${n.status}/${n.ms} ${n.url}`), detailText: (res.paths.path4.detail.detailText || '').slice(0, 200) } },
  token: res.token, error: res.error,
}, null, 2));
await mp.disconnect();
