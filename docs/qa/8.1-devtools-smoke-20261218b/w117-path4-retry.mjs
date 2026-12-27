// W117 路径④ 单路径复跑：首页→找好店→m_2001 一店一档（价目表）→返回栈层
// 背景：22:12:58 首轮四路径在路径④ 未取到 .shop-card；同期网络记录含 17 条 504/5002
//      （gateway 路由级 1s 超时：acc/cred 冷启动期）。本脚本单独复跑路径④并逐项记录每次尝试。
// 用法：node w117-path4-retry.mjs <label>   → w117-path4-<label>.json + w117-path4-*-<label>.png
// 只写入 docs/qa/8.1-devtools-smoke-20261218b/ 内文件。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const automator = require('C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator');
const OUT = 'C:/soft/progrom/Livelihood-Platform/docs/qa/8.1-devtools-smoke-20261218b';
const LABEL = process.argv[2] || 'retry';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const res = {
  label: LABEL,
  startedAt: new Date().toISOString(),
  note: 'path4 retry: first full run hit transient 504/5002 burst (gateway route timeout 1s) so .shop-card was empty',
  attempts: [],
};

const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const getRoute = () =>
  mp.evaluate(() => {
    const ps = getCurrentPages();
    const p = ps.slice(-1)[0];
    return { route: p ? p.route : null, options: p ? JSON.parse(JSON.stringify(p.options || {})) : {}, stack: ps.map((x) => x.route) };
  });
const pageText = async (page) => {
  try {
    const root = await page.$('*');
    if (!root) return '';
    const xml = await root.outerWxml();
    return xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  } catch (e) {
    return '';
  }
};
const getLogs = () => mp.evaluate(() => JSON.parse(JSON.stringify(globalThis.__w117Log || [])));
const shot = async (n) => {
  try {
    await mp.screenshot({ path: path.join(OUT, n) });
    return true;
  } catch (e) {
    return false;
  }
};

await mp.evaluate(() => {
  if (!globalThis.__w117Patched) {
    globalThis.__w117Patched = true;
    globalThis.__w117Log = [];
    const orig = wx.request;
    wx.request = function (opts) {
      const rec = { url: opts && opts.url, method: opts && opts.method, at: Date.now(), t: Date.now() };
      globalThis.__w117Log.push(rec);
      return orig.call(
        wx,
        Object.assign({}, opts, {
          success: function (r) {
            rec.status = r && r.statusCode;
            rec.ms = Date.now() - rec.t;
            try {
              rec.body = JSON.parse(JSON.stringify(r.data));
            } catch (e) {
              rec.body = String((r && r.data) || '').slice(0, 200);
            }
            if (opts && opts.success) opts.success(r);
          },
          fail: function (e) {
            rec.fail = (e && e.errMsg) || 'fail';
            rec.ms = Date.now() - rec.t;
            if (opts && opts.fail) opts.fail(e);
          },
        }),
      );
    };
  }
  return (globalThis.__w117Log || []).length;
});

// 确保登录态
let cur = await getRoute();
res.startRoute = cur;
if (!['pages/mine/index', 'pages/shops/index', 'pages/shop/detail', 'pages/home/index'].includes(cur.route)) {
  await mp.reLaunch('/pages/login/index');
  await sleep(2200);
  let page = await mp.currentPage();
  let inputs = [];
  for (let i = 0; i < 12; i++) {
    page = await mp.currentPage();
    try {
      inputs = await page.$$('.login__input');
    } catch (e) {
      inputs = [];
    }
    if (inputs.length === 2) break;
    await sleep(500);
  }
  let capRec = null;
  for (let k = 0; k < 8 && !capRec; k++) {
    const logs = await getLogs();
    const recs = logs.filter((r) => typeof r.url === 'string' && r.url.includes('/acc/captcha?') && r.method === 'GET');
    const last = recs[recs.length - 1];
    if (last && last.status === 200 && last.body?.data?.captchaId) capRec = last;
    else {
      try {
        const g = await page.$('.login__ghost');
        if (g) await g.tap();
      } catch (e) {}
      await sleep(1500);
      page = await mp.currentPage();
    }
  }
  if (!capRec) throw new Error('登录复跑：取不到 captcha 200');
  const captchaId = capRec.body.data.captchaId;
  const ansRes = await fetch(`http://127.0.0.1:8081/api/v1/acc/captcha/test-answer?captchaId=${encodeURIComponent(captchaId)}`);
  const answer = (await ansRes.json())?.data?.answer;
  let li = [];
  for (let i = 0; i < 12; i++) {
    page = await mp.currentPage();
    try {
      li = await page.$$('.login__input');
    } catch (e) {}
    if (li.length === 2) break;
    await sleep(400);
  }
  await li[0].input('13800001111');
  await li[1].input(answer);
  const submit = await page.$('.login__submit');
  await submit.tap();
  for (let i = 0; i < 40; i++) {
    cur = await getRoute();
    if (cur.route !== 'pages/login/index') break;
    await sleep(500);
  }
  res.relogin = { landed: cur };
}

// ---- 首页 → 找好店 ----
await mp.reLaunch('/pages/home/index');
await sleep(2600);
let pg = await mp.currentPage();
const host = await pg.$('*[u-i]');
const entries = host ? await host.$$('.home-entry') : await pg.$$('.home-entry');
let shopBtn = null;
for (const b of entries) if ((await b.attribute('data-entry')) === 'shops') shopBtn = b;
if (!shopBtn) throw new Error('未找到 shops 快捷入口');
await shopBtn.tap();
await sleep(1500);

const polls = [];
let cards = [];
let ids = [];
for (let i = 0; i < 10; i++) {
  pg = await mp.currentPage();
  const h = await pg.$('*[u-i]');
  cards = h ? await h.$$('.shop-card') : await pg.$$('.shop-card');
  ids = [];
  for (const c of cards) ids.push(await c.attribute('data-merchant-id'));
  const txt = (await pageText(pg)).slice(0, 200);
  polls.push({ i, at: new Date().toISOString(), cardCount: cards.length, ids: ids.slice(0, 5), text: txt });
  if (cards.length > 0) break;
  await sleep(2000);
}
res.polls = polls;
res.cardCount = cards.length;
res.cards = ids;
res.shopsRoute = await getRoute();
res.shotShops = await shot(`w117-path4-shops-${LABEL}.png`);

if (cards.length === 0) {
  res.pass = false;
  const logs = await getLogs();
  res.network = logs.slice(-25).map((r) => ({
    method: r.method,
    url: String(r.url).replace('http://127.0.0.1:8081', ''),
    status: r.status,
    ms: r.ms,
    code: r.body && r.body.code,
    message: r.body && r.body.message,
  }));
} else {
  let target = null;
  for (const c of cards) if ((await c.attribute('data-merchant-id')) === 'm_2001') target = c;
  if (!target) throw new Error('卡片存在但无 m_2001；实际=' + ids.join(','));
  const logBefore = (await getLogs()).length;
  await target.tap();
  await sleep(2500);

  // 等主信息 + 价目表；若落错误态，记录并按页面「重新加载」重试一次（每次都留痕）
  const detailTries = [];
  let ok = false;
  for (let round = 1; round <= 3 && !ok; round++) {
    let txt = '';
    let prices = [];
    for (let i = 0; i < 8; i++) {
      pg = await mp.currentPage();
      txt = await pageText(pg);
      prices = txt.match(/¥\s?\d+(?:\.\d{1,2})?/g) || [];
      if (txt.includes('¥28.00') && txt.includes('¥18.00') && txt.includes('¥12.00')) {
        ok = true;
        break;
      }
      await sleep(1500);
    }
    const rec = {
      round,
      at: new Date().toISOString(),
      route: await getRoute(),
      text: txt.slice(0, 800),
      prices: prices.slice(0, 12),
      isErrorState: txt.includes('服务暂时不可用') || txt.includes('依赖超时'),
    };
    detailTries.push(rec);
    if (ok) break;
    // 错误态：点「重新加载」
    try {
      const reload = await pg.$('.data-state__retry, .error-retry, .retry');
      if (reload) {
        rec.tappedReload = true;
        await reload.tap();
        await sleep(2500);
      }
    } catch (e) {}
  }
  res.detailTries = detailTries;
  pg = await mp.currentPage();

  // 最终读数（以最后一次页面文本为准）
  const finalTxt = await pageText(pg);
  res.detail = await getRoute();
  res.text = finalTxt.slice(0, 2500);
  res.priceTokens = (finalTxt.match(/¥\s?\d+(?:\.\d{1,2})?/g) || []).slice(0, 12);
  res.price28 = finalTxt.includes('¥28.00');
  res.price18 = finalTxt.includes('¥18.00');
  res.price12 = finalTxt.includes('¥12.00');
  res.shotDetail = await shot(`w117-path4-detail-${LABEL}.png`);
  const logsAfter = await getLogs();
  res.detailNetwork = logsAfter.slice(logBefore).map((r) => ({
    method: r.method,
    url: String(r.url).replace('http://127.0.0.1:8081', ''),
    status: r.status,
    ms: r.ms,
    code: r.body && r.body.code,
    message: r.body && r.body.message,
  }));

  await mp.navigateBack();
  await sleep(2000);
  const backPage = await mp.currentPage();
  res.afterBack = await getRoute();
  res.afterBackText = (await pageText(backPage)).slice(0, 300);
  res.shotBack = await shot(`w117-path4-back-${LABEL}.png`);
  res.pass =
    res.detail.route === 'pages/shop/detail' &&
    res.price28 && res.price18 && res.price12 &&
    res.afterBack.route === 'pages/shops/index' &&
    res.afterBack.stack.length === 1;
}

res.finishedAt = new Date().toISOString();
fs.writeFileSync(path.join(OUT, `w117-path4-${LABEL}.json`), JSON.stringify(res, null, 2));
console.log(
  JSON.stringify(
    {
      label: LABEL,
      pass: res.pass,
      cardCount: res.cardCount,
      polls: (res.polls || []).map((p) => ({ i: p.i, n: p.cardCount, ids: p.ids })),
      detailTries: (res.detailTries || []).map((d) => ({ round: d.round, route: d.route.route, err: d.isErrorState, prices: d.prices.slice(0, 4), reload: d.tappedReload })),
      detail: res.detail && { route: res.detail.route, options: res.detail.options, stack: res.detail.stack },
      prices: res.priceTokens,
      detailNetwork: (res.detailNetwork || []).map((r) => `${r.method} ${r.url} -> ${r.status} ${r.ms}ms ${r.code || ''}`),
      afterBack: res.afterBack,
      failText: res.network ? res.polls[res.polls.length - 1].text.slice(0, 120) : undefined,
    },
    null,
    2,
  ),
);
await mp.disconnect();
