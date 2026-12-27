// W121 验收官独立复跑 v3：路径③（4 快捷入口）+ 路径④（首次进入一店一档，严格不重试）
// 修正 v2 的选择器问题：mini-program 自定义组件内的节点需先取组件宿主节点（*[u-i]）再查询（W117 已记录该行为）。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const automator = require('C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator');
const OUT = 'C:/soft/progrom/Livelihood-Platform/docs/qa/8.1-devtools-smoke-20261219';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => process.stdout.write(new Date().toISOString() + ' ' + a.map(String).join(' ') + '\n');

const res = { task: 'W121 路径③④（v3）', operator: '软件公司-验收官', startedAt: new Date().toISOString(), paths: {} };
const save = () => fs.writeFileSync(path.join(OUT, 'w121-path34.json'), JSON.stringify(res, null, 2));

const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const rt = () => mp.evaluate(() => { const ps = getCurrentPages(); const p = ps.slice(-1)[0]; return { route: p && p.route, options: p && JSON.parse(JSON.stringify(p.options || {})), stack: ps.map((x) => x.route) }; });
const textOf = async () => { try { const p = await mp.currentPage(); const root = await p.$('*'); if (!root) return ''; const xml = await root.outerWxml(); return xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim(); } catch (e) { return ''; } };
const shot = async (n) => { try { await mp.screenshot({ path: path.join(OUT, n) }); return n; } catch (e) { return 'fail:' + e.message; } };
const getLogs = () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w121Log || []))));
const netSlice = async (from) => (await getLogs()).slice(from).map((r) => ({ method: r.method, url: String(r.url).replace('http://127.0.0.1:8081', ''), status: r.status, fail: r.fail, ms: r.ms, code: r.body && r.body.code }));
const waitFor = async (fn, ms) => { const end = Date.now() + ms; while (Date.now() < end) { try { const v = await fn(); if (v) return v; } catch (e) {} await sleep(500); } return null; };

// 在组件宿主节点里查节点（返回 {el, root, via}）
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
  return { el: null, hosts: hosts.length, pageLevel: list.length };
};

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

  // ===== 路径③ =====
  const p3 = { items: [] };
  await mp.switchTab('/pages/home/index');
  await sleep(4000);
  p3.home = await rt();
  for (const key of ['shops', 'rankings', 'mine', 'assistant']) {
    const rec = { key };
    try {
      const from = (await getLogs()).length;
      const found = await waitFor(async () => {
        const f = await findAnywhere('.home-entry', async (el) => (await el.attribute('data-entry')) === key);
        return f.el ? f : null;
      }, 20000);
      if (!found) { rec.error = '未找到 .home-entry[data-entry=' + key + ']'; rec.pass = false; p3.items.push(rec); save(); log('path3', key, rec.error); continue; }
      rec.via = found.via;
      await found.el.tap();
      await sleep(3200);
      rec.route = await rt(); rec.text = (await textOf()).slice(0, 260); rec.net = await netSlice(from); rec.shot = await shot(`w121-path3-${key}.png`);
      rec.pass = !!rec.route.route && rec.route.route !== 'pages/home/index';
      if (rec.pass) { await mp.switchTab('/pages/home/index'); await sleep(2800); }
    } catch (e) { rec.error = String((e && e.message) || e); rec.pass = false; }
    p3.items.push(rec); save();
    log('path3', key, 'pass=', rec.pass, 'route=', rec.route && rec.route.route, 'text=', (rec.text || '').slice(0, 60), rec.error || '');
  }
  p3.pass = p3.items.length === 4 && p3.items.every((x) => x.pass === true);
  res.paths.path3 = p3; save();
  log('path3 pass=', p3.pass);

  // ===== 路径④：首次进入一店一档（严格，无重试）=====
  const p4 = { steps: [] };
  await mp.switchTab('/pages/home/index');
  await sleep(3500);
  const p4from = (await getLogs()).length;
  // 1) 首页点「找好店」
  let f = await waitFor(async () => { const r = await findAnywhere('.home-entry', async (el) => (await el.attribute('data-entry')) === 'shops'); return r.el ? r : null; }, 20000);
  p4.steps.push({ step: 'enter-shops-entry', found: !!f });
  if (!f) { p4.pass = false; p4.error = '首页未找到找好店入口'; }
  else {
    await f.el.tap();
    await sleep(4000);
    p4.shopsRoute = await rt();
    p4.shopsText = (await textOf()).slice(0, 400);
    p4.shopsShot = await shot('w121-path4-shops-first.png');
    // 2) 等列表卡片（首屏）
    const cards = await waitFor(async () => { const r = await findAnywhere('.shop-card', null); return r.el ? r : null; }, 20000);
    p4.steps.push({ step: 'wait-shop-cards', found: !!cards });
    let ids = [];
    if (cards) {
      try {
        const p = await mp.currentPage();
        const hosts = await p.$$('*[u-i]');
        for (const h of hosts) { const list = await h.$$('.shop-card'); for (const c of list) { const id = await c.attribute('data-merchant-id'); if (id) ids.push(id); } }
        if (!ids.length) { const list = await p.$$('.shop-card'); for (const c of list) { const id = await c.attribute('data-merchant-id'); if (id) ids.push(id); } }
      } catch (e) { p4.idsErr = e.message; }
    }
    p4.cardIds = ids;
    p4.cardCount = ids.length;
    log('path4 cards', ids.length, JSON.stringify(ids));
    const target = await waitFor(async () => { const r = await findAnywhere('.shop-card', async (el) => (await el.attribute('data-merchant-id')) === 'm_2001'); return r.el ? r : null; }, 15000);
    p4.steps.push({ step: 'find-m_2001-card', found: !!target });
    if (!target) { p4.pass = false; p4.error = '列表未找到 m_2001 卡片'; }
    else {
      const detailFrom = (await getLogs()).length;
      await target.el.tap();
      // 3) 等详情页价目出现（首次进入，不重试）
      const priceSeen = await waitFor(async () => { const t = await textOf(); return /¥28\.00/.test(t) && /¥18\.00/.test(t) && /¥12\.00/.test(t) ? t : null; }, 25000);
      p4.detailRoute = await rt();
      p4.detailText = (await textOf()).slice(0, 800);
      p4.detailNet = await netSlice(detailFrom);
      p4.detailShot = await shot('w121-path4-detail-first.png');
      p4.priceSeen = !!priceSeen;
      p4.steps.push({ step: 'detail-prices', seen: !!priceSeen });
      log('path4 detail route', JSON.stringify(p4.detailRoute), 'priceSeen', p4.priceSeen);
      log('path4 detail net', JSON.stringify(p4.detailNet.map((r) => `${r.method} ${r.url} ${r.status}/${r.ms}`)));
      // 4) 核对首次取数状态
      const merchantReq = (p4.detailNet || []).filter((r) => String(r.url).includes('/cred/merchants/m_2001'));
      p4.merchantReq = merchantReq;
      const merchantOk = merchantReq.length > 0 && merchantReq.every((r) => r.status === 200);
      const stackOk = !!p4.detailRoute && p4.detailRoute.route === 'pages/shop/detail' && p4.detailRoute.stack.length === 2 && p4.detailRoute.stack[0] === 'pages/shops/index';
      const optionsOk = !!p4.detailRoute && p4.detailRoute.options && p4.detailRoute.options.merchantId === 'm_2001';
      p4.checks = { merchantOk, stackOk, optionsOk, priceSeen: p4.priceSeen, cardCount: p4.cardCount, allNet: (p4.detailNet || []).every((r) => r.status === 200) };
      // 5) 返回出栈
      await mp.navigateBack({ delta: 1 });
      await sleep(3000);
      p4.backRoute = await rt();
      p4.backOk = !!p4.backRoute && p4.backRoute.route === 'pages/shops/index' && p4.backRoute.stack.length === 1;
      p4.backShot = await shot('w121-path4-back-first.png');
      p4.finalWxml = (await textOf()).slice(0, 200);
      p4.pass = p4.checks.merchantOk && stackOk && optionsOk && p4.priceSeen && p4.backOk && p4.cardCount === 8;
      log('path4 checks', JSON.stringify(p4.checks), 'backOk', p4.backOk);
    }
  }
  p4.net = await netSlice(p4from);
  res.paths.path4 = p4; save();
  log('path4 pass=', p4.pass);
} catch (e) { res.error = String((e && e.stack) || e); log('FATAL', res.error); }
res.finishedAt = new Date().toISOString(); save();
console.log(JSON.stringify({ path3: res.paths.path3 && { pass: res.paths.path3.pass, items: res.paths.path3.items.map((i) => ({ k: i.key, pass: i.pass, route: i.route && i.route.route, via: i.via, err: i.error })) }, path4: res.paths.path4 && { pass: res.paths.path4.pass, checks: res.paths.path4.checks, cardCount: res.paths.path4.cardCount, priceSeen: res.paths.path4.priceSeen, backOk: res.paths.path4.backOk, detailRoute: res.paths.path4.detailRoute, backRoute: res.paths.path4.backRoute, error: res.paths.path4.error }, error: res.error }, null, 2));
await mp.disconnect();
