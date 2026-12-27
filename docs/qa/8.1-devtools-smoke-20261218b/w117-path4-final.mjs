// W117 路径④ 最终复跑：找好店（必要时用「筛选」重新拉取）→ m_2001 一店一档（价目表）→ 返回栈层
// 背景：首次请求冷/并发时经网关 1s 路由超时会 504/5002（页面落错误态）；本脚本按用户可用动作
//      （筛选重拉、返回后重进）重试，并把每次请求的状态/耗时完整留证。
// 用法: node w117-path4-final.mjs <label>
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const automator = require('C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator');
const OUT = 'C:/soft/progrom/Livelihood-Platform/docs/qa/8.1-devtools-smoke-20261218b';
const LABEL = process.argv[2] || 'final';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);
const res = { label: LABEL, startedAt: new Date().toISOString(), rounds: [] };

const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const route = () =>
  mp.evaluate(() => {
    const ps = getCurrentPages();
    const p = ps.slice(-1)[0];
    return { route: p ? p.route : null, options: p ? JSON.parse(JSON.stringify(p.options || {})) : {}, stack: ps.map((x) => x.route) };
  });
const textOf = async () => {
  const p = await mp.currentPage();
  const root = await p.$('*');
  if (!root) return '';
  const xml = await root.outerWxml();
  return xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
};
const cardsOf = async () => {
  const p = await mp.currentPage();
  const h = await p.$('*[u-i]');
  const cards = h ? await h.$$('.shop-card') : await p.$$('.shop-card');
  const out = [];
  for (const c of cards) out.push({ el: c, id: await c.attribute('data-merchant-id') });
  return out;
};
const shot = async (n) => {
  try { await mp.screenshot({ path: path.join(OUT, n) }); return true; } catch (e) { return false; }
};
const logsSince = (n) =>
  mp.evaluate((from) => JSON.parse(JSON.stringify((globalThis.__w117Log || []).slice(from))).map((r) => ({ method: r.method, url: String(r.url).replace('http://127.0.0.1:8081', ''), status: r.status, ms: r.ms, code: r.body && r.body.code, message: r.body && r.body.message })), n);

try {
  await mp.evaluate(() => {
    if (!globalThis.__w117Patched) {
      globalThis.__w117Patched = true;
      globalThis.__w117Log = [];
      const orig = wx.request;
      wx.request = function (opts) {
        const rec = { url: opts && opts.url, method: opts && opts.method, at: Date.now(), t: Date.now() };
        globalThis.__w117Log.push(rec);
        return orig.call(wx, Object.assign({}, opts, {
          success: function (r) {
            rec.status = r && r.statusCode; rec.ms = Date.now() - rec.t;
            try { rec.body = JSON.parse(JSON.stringify(r.data)); } catch (e) { rec.body = String((r && r.data) || '').slice(0, 200); }
            if (opts && opts.success) opts.success(r);
          },
          fail: function (e) { rec.fail = (e && e.errMsg) || 'fail'; rec.ms = Date.now() - rec.t; if (opts && opts.fail) opts.fail(e); },
        }));
      };
    }
    return true;
  });

  res.startRoute = await route();
  log('start', JSON.stringify(res.startRoute));
  res.tokenLen = await mp.evaluate(() => (wx.getStorageSync('msz.miniprogram.session.access-token') || '').length);

  // 1) 进入找好店页（若尚不在），直到列表出卡片；必要时以「筛选」重拉
  if (res.startRoute.route !== 'pages/shops/index') {
    await mp.reLaunch('/pages/shops/index');
    await sleep(2500);
  }
  let cards = await cardsOf();
  const shopsTries = [];
  for (let k = 0; k < 5 && cards.length === 0; k++) {
    const from = await mp.evaluate(() => (globalThis.__w117Log || []).length);
    const p = await mp.currentPage();
    const apply = await p.$('.shops-page__apply');
    const txt = await textOf();
    if (apply) { await apply.tap(); }
    await sleep(3500);
    cards = await cardsOf();
    shopsTries.push({ k, at: new Date().toISOString(), hadRetryBtn: !!(await p.$('.data-state__retry')), text: txt.slice(0, 160), afterCards: cards.length, net: await logsSince(from) });
  }
  res.shopsTries = shopsTries;
  res.cardCount = cards.length;
  res.cards = cards.map((c) => c.id);
  res.shotShops = await shot(`w117-path4-shops-${LABEL}.png`);
  log('cards', cards.length, res.cards.join(','));
  if (cards.length === 0) throw new Error('找好店列表始终为空');

  // 2) 点 m_2001 进详情；错误态时返回重进（最多 3 轮）
  let pass = false;
  for (let round = 1; round <= 3 && !pass; round++) {
    const cur = await route();
    if (cur.route !== 'pages/shops/index') {
      await mp.reLaunch('/pages/shops/index');
      await sleep(2500);
      cards = await cardsOf();
    }
    const target = cards.find((c) => c.id === 'm_2001');
    if (!target) throw new Error('无 m_2001 卡片；实际=' + cards.map((c) => c.id).join(','));
    const from = await mp.evaluate(() => (globalThis.__w117Log || []).length);
    await target.el.tap();
    await sleep(2500);
    let txt = '';
    let prices = [];
    let ok = false;
    for (let i = 0; i < 8; i++) {
      txt = await textOf();
      prices = txt.match(/¥\s?\d+(?:\.\d{1,2})?/g) || [];
      if (txt.includes('¥28.00') && txt.includes('¥18.00') && txt.includes('¥12.00')) { ok = true; break; }
      if (txt.includes('依赖超时') || txt.includes('服务暂时不可用')) break;
      await sleep(1200);
    }
    const rec = { round, at: new Date().toISOString(), route: await route(), text: txt.slice(0, 800), prices: prices.slice(0, 12), ok, net: await logsSince(from) };
    res.rounds.push(rec);
    log('round', round, 'ok', ok, 'prices', prices.length, 'route', rec.route.route);
    if (ok) { pass = true; break; }
    // 返回找好店，重进
    await mp.navigateBack();
    await sleep(2000);
  }

  // 3) 终读出参判据 + 返回栈层
  const finalTxt = await textOf();
  res.detail = await route();
  res.text = finalTxt.slice(0, 2500);
  res.priceTokens = (finalTxt.match(/¥\s?\d+(?:\.\d{1,2})?/g) || []).slice(0, 12);
  res.price28 = finalTxt.includes('¥28.00');
  res.price18 = finalTxt.includes('¥18.00');
  res.price12 = finalTxt.includes('¥12.00');
  res.shotDetail = await shot(`w117-path4-detail-${LABEL}.png`);
  if (res.detail.route === 'pages/shop/detail') {
    await mp.navigateBack();
    await sleep(2200);
  }
  res.afterBack = await route();
  res.afterBackText = (await textOf()).slice(0, 300);
  res.shotBack = await shot(`w117-path4-back-${LABEL}.png`);
  res.pass = res.detail.route === 'pages/shop/detail' && res.price28 && res.price18 && res.price12 && res.afterBack.route === 'pages/shops/index' && res.afterBack.stack.length === 1;
} catch (e) {
  res.error = e && e.message;
  log('ERROR', res.error);
}

res.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, `w117-path4-${LABEL}.json`), JSON.stringify(res, null, 2));
console.log(JSON.stringify({
  label: LABEL, pass: res.pass, cardCount: res.cardCount, cards: res.cards,
  shopsTries: (res.shopsTries || []).map((t) => ({ k: t.k, afterCards: t.afterCards, net: t.net.map((r) => `${r.url} ${r.status} ${r.ms}ms`) })),
  rounds: (res.rounds || []).map((r) => ({ round: r.round, ok: r.ok, prices: r.prices.slice(0, 4), net: r.net.map((x) => `${x.method} ${x.url} -> ${x.status} ${x.ms}ms ${x.code || ''}`) })),
  detail: res.detail, prices: res.priceTokens, afterBack: res.afterBack, error: res.error,
}, null, 2));
await mp.disconnect();
