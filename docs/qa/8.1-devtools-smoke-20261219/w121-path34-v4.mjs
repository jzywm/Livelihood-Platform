// W121 验收官独立复跑 v4：路径③（4 入口，跳转用轮询而非固定等待）+ 路径④（首次进入严格记录，含失败后的补充观察）
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const automator = require('C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator');
const OUT = 'C:/soft/progrom/Livelihood-Platform/docs/qa/8.1-devtools-smoke-20261219';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => process.stdout.write(new Date().toISOString() + ' ' + a.map(String).join(' ') + '\n');

const res = { task: 'W121 路径③④（v4）', operator: '软件公司-验收官', startedAt: new Date().toISOString(), paths: {} };
const save = () => fs.writeFileSync(path.join(OUT, 'w121-path34-v4.json'), JSON.stringify(res, null, 2));

const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const rt = () => mp.evaluate(() => { const ps = getCurrentPages(); const p = ps.slice(-1)[0]; return { route: p && p.route, options: p && JSON.parse(JSON.stringify(p.options || {})), stack: ps.map((x) => x.route) }; });
const textOf = async () => { try { const p = await mp.currentPage(); const root = await p.$('*'); if (!root) return ''; const xml = await root.outerWxml(); return xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); } catch (e) { return ''; } };
const shot = async (n) => { try { await mp.screenshot({ path: path.join(OUT, n) }); return n; } catch (e) { return 'fail:' + e.message; } };
const getLogs = () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w121Log || []))));
const netSlice = async (from) => (await getLogs()).slice(from).map((r) => ({ method: r.method, url: String(r.url).replace('http://127.0.0.1:8081', ''), status: r.status, fail: r.fail, ms: r.ms, code: r.body && r.body.code }));
const waitFor = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) {} await sleep(500); } return null; };

const findAnywhere = async (selector, match) => {
  const p = await mp.currentPage();
  const hosts = [];
  try { const all = await p.$$('*[u-i]'); for (const h of all) hosts.push(h); } catch (e) {}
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
  await mp.evaluate(() => {
    if (globalThis.__w121Patched) return true;
    globalThis.__w121Patched = true;
    globalThis.__w121Log = globalThis.__w121Log || [];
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

  // ===== 路径③ =====
  const p3 = { items: [] };
  await goHome();
  p3.home = await rt();
  for (const key of ['shops', 'rankings', 'mine', 'assistant']) {
    const rec = { key };
    try {
      const from = (await getLogs()).length;
      const found = await waitFor(async () => { const f = await findAnywhere('.home-entry', async (el) => (await el.attribute('data-entry')) === key); return f.el ? f : null; }, 20000);
      if (!found) { rec.error = '未找到 .home-entry[data-entry=' + key + ']'; rec.pass = false; await goHome(); p3.items.push(rec); save(); log('path3', key, rec.error); continue; }
      rec.via = found.via;
      rec.homeEntryCount = (await findAnywhere('.home-entry', null)).el ? 'present' : 'absent';
      const t0 = Date.now();
      await found.el.tap();
      const moved = await waitFor(async () => { const r = await rt(); return r.route && r.route !== 'pages/home/index' ? r : null; }, 25000);
      rec.navMs = Date.now() - t0;
      rec.route = moved || (await rt());
      await sleep(1200);
      rec.text = (await textOf()).slice(0, 240);
      rec.net = await netSlice(from);
      rec.shot = await shot(`w121-path3-${key}.png`);
      rec.pass = !!rec.route.route && rec.route.route !== 'pages/home/index';
      log('path3', key, 'pass=', rec.pass, 'route=', rec.route.route, 'navMs=', rec.navMs, JSON.stringify((rec.net || []).map((r) => `${r.method} ${r.url} ${r.status}/${r.ms}`)));
    } catch (e) { rec.error = String((e && e.message) || e); rec.pass = false; }
    p3.items.push(rec); save();
    await goHome();
  }
  p3.pass = p3.items.length === 4 && p3.items.every((x) => x.pass === true);
  res.paths.path3 = p3; save();
  log('path3 pass=', p3.pass);

  // ===== 路径④ =====
  const p4 = { visits: [] };
  const enterShops = async (label) => {
    const v = { label, at: new Date().toISOString() };
    const home = await goHome();
    v.fromRoute = home.route;
    const from = (await getLogs()).length;
    const f = await waitFor(async () => { const r = await findAnywhere('.home-entry', async (el) => (await el.attribute('data-entry')) === 'shops'); return r.el ? r : null; }, 20000);
    if (!f) { v.error = '未找到找好店入口'; return v; }
    await f.el.tap();
    const moved = await waitFor(async () => { const r = await rt(); return r.route === 'pages/shops/index' ? r : null; }, 25000);
    v.route = moved || (await rt());
    const cards = await waitFor(async () => { const ids = await listCards(); return ids.length ? ids : null; }, 25000);
    v.cardIds = cards || (await listCards());
    v.cardCount = v.cardIds.length;
    v.text = (await textOf()).slice(0, 300);
    v.net = await netSlice(from);
    v.shot = await shot(`w121-path4-${label}-shops.png`);
    return v;
  };

  const first = await enterShops('first');
  p4.visits.push(first); save();
  log('path4 first visit cards=', first.cardCount, JSON.stringify(first.cardIds), 'net=', JSON.stringify((first.net || []).map((r) => `${r.method} ${r.url} ${r.status}/${r.ms}`)));

  let detailResult = null;
  let sourceVisit = null;
  if (first.cardCount > 0) { sourceVisit = first; }
  else {
    const second = await enterShops('second-supplement');
    p4.visits.push(second); save();
    log('path4 second visit cards=', second.cardCount, JSON.stringify(second.cardIds), 'net=', JSON.stringify((second.net || []).map((r) => `${r.method} ${r.url} ${r.status}/${r.ms}`)));
    if (second.cardCount > 0) sourceVisit = second;
  }
  p4.firstVisitFailed = first.cardCount === 0;
  if (sourceVisit) {
    const d = { sourceVisit: sourceVisit.label, at: new Date().toISOString() };
    const from = (await getLogs()).length;
    const target = await waitFor(async () => { const r = await findAnywhere('.shop-card', async (el) => (await el.attribute('data-merchant-id')) === 'm_2001'); return r.el ? r : null; }, 15000);
    if (!target) { d.error = '未找到 m_2001 卡片'; }
    else {
      await target.el.tap();
      const priceSeen = await waitFor(async () => { const t = await textOf(); return /¥28\.00/.test(t) && /¥18\.00/.test(t) && /¥12\.00/.test(t) ? t : null; }, 25000);
      d.priceSeen = !!priceSeen;
      d.detailRoute = await rt();
      d.detailText = (await textOf()).slice(0, 900);
      d.net = await netSlice(from);
      d.shot = await shot('w121-path4-detail.png');
      const merchantReq = (d.net || []).filter((r) => String(r.url).includes('/cred/merchants/m_2001'));
      d.merchantReq = merchantReq;
      d.checks = {
        merchantFirstEntryOk: merchantReq.length > 0 && merchantReq.every((r) => r.status === 200),
        stackOk: !!d.detailRoute && d.detailRoute.route === 'pages/shop/detail' && d.detailRoute.stack.length === 2 && d.detailRoute.stack[0] === 'pages/shops/index',
        optionsOk: !!d.detailRoute && d.detailRoute.options && d.detailRoute.options.merchantId === 'm_2001',
        priceSeen: d.priceSeen,
      };
      try { await mp.navigateBack({ delta: 1 }); await sleep(2500); d.backRoute = await rt(); d.backOk = !!d.backRoute && d.backRoute.route === 'pages/shops/index' && d.backRoute.stack.length === 1; await shot('w121-path4-back.png'); } catch (e) { d.backErr = e.message; }
      log('path4 detail checks', JSON.stringify(d.checks), 'net=', JSON.stringify((d.net || []).map((r) => `${r.method} ${r.url} ${r.status}/${r.ms}`)), 'backOk=', d.backOk);
    }
    detailResult = d;
  }
  // 判定：口径要求「首页商品卡首次进店即出数据」
  const strictOk = !p4.firstVisitFailed && !!detailResult && detailResult.checks && detailResult.checks.merchantFirstEntryOk && detailResult.checks.stackOk && detailResult.checks.optionsOk && detailResult.checks.priceSeen && detailResult.backOk === true && (p4.visits[0].cardCount === 8);
  p4.detail = detailResult;
  p4.strictPass = strictOk; save();
  log('path4 strictPass=', strictOk, 'firstVisitFailed=', p4.firstVisitFailed);
  res.paths.path4 = p4; save();
} catch (e) { res.error = String((e && e.stack) || e); log('FATAL', res.error); }
res.finishedAt = new Date().toISOString(); save();
console.log(JSON.stringify({ path3: res.paths.path3 && { pass: res.paths.path3.pass, items: res.paths.path3.items.map((i) => ({ k: i.key, pass: i.pass, route: i.route && i.route.route, navMs: i.navMs, err: i.error })) }, path4: res.paths.path4 && { strictPass: res.paths.path4.strictPass, visits: res.paths.path4.visits.map((v) => ({ label: v.label, cardCount: v.cardCount })), checks: res.paths.path4.detail && res.paths.path4.detail.checks, backOk: res.paths.path4.detail && res.paths.path4.detail.backOk }, error: res.error }, null, 2));
await mp.disconnect();
