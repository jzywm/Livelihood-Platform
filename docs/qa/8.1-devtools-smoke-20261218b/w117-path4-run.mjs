// W117 路径④ 复跑（健壮版）：需要登录态；首页→找好店→m_2001 一店一档→返回栈层
// 用法: node w117-path4-run.mjs <label>
// 输出: w117-path4-<label>.json / w117-path4-*-<label>.png / 逐步日志打到 stdout
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const automator = require('C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator');
const OUT = 'C:/soft/progrom/Livelihood-Platform/docs/qa/8.1-devtools-smoke-20261218b';
const LABEL = process.argv[2] || 'run';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString(), ...a);
const res = { label: LABEL, startedAt: new Date().toISOString(), steps: [], attempts: [] };

const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const route = () =>
  mp.evaluate(() => {
    const ps = getCurrentPages();
    const p = ps.slice(-1)[0];
    return { route: p ? p.route : null, options: p ? JSON.parse(JSON.stringify(p.options || {})) : {}, stack: ps.map((x) => x.route) };
  });
const textOf = async () => {
  const page = await mp.currentPage();
  try {
    const root = await page.$('*');
    if (!root) return '';
    const xml = await root.outerWxml();
    return xml.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  } catch (e) {
    return '';
  }
};
const shot = async (n) => {
  try {
    await mp.screenshot({ path: path.join(OUT, n) });
    return true;
  } catch (e) {
    log('screenshot fail', n, e.message);
    return false;
  }
};
const waitFor = async (fn, timeoutMs = 20000, every = 800) => {
  const t0 = Date.now();
  let last = null;
  while (Date.now() - t0 < timeoutMs) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = null;
    }
    await sleep(every);
  }
  return last;
};

const save = () => fs.writeFileSync(path.join(OUT, `w117-path4-${LABEL}.json`), JSON.stringify(res, null, 2));

try {
  // 复用网络记录器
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
              try { rec.body = JSON.parse(JSON.stringify(r.data)); } catch (e) { rec.body = String((r && r.data) || '').slice(0, 200); }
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
    return true;
  });

  // ---- 登录态准备 ----
  let cur = await route();
  res.startRoute = cur;
  log('start route', JSON.stringify(cur));
  const tokenLen = await mp.evaluate(() => (wx.getStorageSync('msz.miniprogram.session.access-token') || '').length);
  res.tokenLenAtStart = tokenLen;
  if (cur.route === 'pages/login/index' || tokenLen === 0) {
    if (cur.route !== 'pages/login/index') {
      await mp.reLaunch('/pages/login/index');
      await waitFor(async () => (await route()).route === 'pages/login/index', 8000);
    }
    const inputsOk = await waitFor(async () => {
      const page = await mp.currentPage();
      if (!page) return false;
      try {
        const ins = await page.$$('.login__input');
        return ins.length === 2 ? ins : false;
      } catch (e) {
        return false;
      }
    }, 15000);
    if (!inputsOk) throw new Error('登录页输入框未就绪');
    // 触发取验证码，从网络日志拿 captchaId，再用测试模式取答案
    let capRec = null;
    const page = await mp.currentPage();
    for (let k = 0; k < 10 && !capRec; k++) {
      const logs = await mp.evaluate(() => JSON.parse(JSON.stringify(globalThis.__w117Log || [])));
      const recs = logs.filter((r) => typeof r.url === 'string' && r.url.includes('/acc/captcha?') && r.method === 'GET');
      const last = recs[recs.length - 1];
      if (last && last.status === 200 && last.body?.data?.captchaId) capRec = last;
      else {
        try {
          const g = await page.$('.login__ghost');
          if (g) { await g.tap(); await sleep(1500); }
        } catch (e) {}
      }
    }
    if (!capRec) throw new Error('未取到 captcha 200');
    const captchaId = capRec.body.data.captchaId;
    const ansRes = await fetch(`http://127.0.0.1:8081/api/v1/acc/captcha/test-answer?captchaId=${encodeURIComponent(captchaId)}`);
    const answer = (await ansRes.json())?.data?.answer;
    const ins = await mp.evaluate(() => getCurrentPages().slice(-1)[0].$vm && 1);
    const p2 = await mp.currentPage();
    const fields = await p2.$$('.login__input');
    await fields[0].input('13800001111');
    await fields[1].input(answer);
    const submit = await p2.$('.login__submit');
    await submit.tap();
    const landed = await waitFor(async () => {
      const r = await route();
      return r.route !== 'pages/login/index' ? r : null;
    }, 25000);
    res.login = { captchaId, answer, landed };
    log('login landed', JSON.stringify(landed));
    if (!landed) throw new Error('登录后仍停在登录页');
  }

  // ---- 首页 → 找好店 ----
  const gotoHome = async () => {
    for (let k = 0; k < 3; k++) {
      try {
        await mp.reLaunch('/pages/home/index');
        const ok = await waitFor(async () => (await route()).route === 'pages/home/index', 10000);
        if (ok) return true;
      } catch (e) {
        log('reLaunch home err', k, e.message);
      }
      await sleep(2000);
    }
    return false;
  };
  const homeOk = await gotoHome();
  res.homeOk = homeOk;
  await sleep(2500);
  const entry = await waitFor(async () => {
    const p = await mp.currentPage();
    const h = await p.$('*[u-i]');
    const list = h ? await h.$$('.home-entry') : await p.$$('.home-entry');
    for (const b of list) if ((await b.attribute('data-entry')) === 'shops') return b;
    return null;
  }, 15000);
  if (!entry) {
    // 兜底：直接进找好店页（仍记录入口未点到）
    res.fallbackToShopsRoute = true;
    await mp.reLaunch('/pages/shops/index');
    await sleep(2500);
  } else {
    await entry.tap();
    await sleep(1800);
  }

  const polls = [];
  let cards = [];
  let ids = [];
  for (let i = 0; i < 10; i++) {
    const p = await mp.currentPage();
    const h = await p.$('*[u-i]');
    cards = h ? await h.$$('.shop-card') : await p.$$('.shop-card');
    ids = [];
    for (const c of cards) ids.push(await c.attribute('data-merchant-id'));
    const txt = (await textOf()).slice(0, 200);
    polls.push({ i, at: new Date().toISOString(), cardCount: cards.length, ids: ids.slice(0, 5), text: txt });
    if (cards.length > 0) break;
    await sleep(2000);
    // 列表落错误态（504/5002）时点「重新加载」再取，逐次留痕
    if (i === 2 || i === 5 || i === 8) {
      try {
        const p2 = await mp.currentPage();
        const reload = await p2.$('.data-state__retry, .error-retry, .retry');
        if (reload) { polls[polls.length - 1].tappedReload = true; await reload.tap(); await sleep(2600); }
      } catch (e) {}
    }
  }
  res.shopsReloads = polls.filter((p) => p.tappedReload).length;
  res.polls = polls;
  res.cardCount = cards.length;
  res.cards = ids;
  res.shopsRoute = await route();
  res.shotShops = await shot(`w117-path4-shops-${LABEL}.png`);
  log('cards', cards.length, ids.join(','));

  if (cards.length === 0) {
    res.pass = false;
    const logs = await mp.evaluate(() => JSON.parse(JSON.stringify(globalThis.__w117Log || [])));
    res.network = logs.slice(-30).map((r) => ({ method: r.method, url: String(r.url).replace('http://127.0.0.1:8081', ''), status: r.status, ms: r.ms, code: r.body && r.body.code, message: r.body && r.body.message }));
  } else {
    const logBefore = (await mp.evaluate(() => (globalThis.__w117Log || []).length));
    let target = null;
    for (const c of cards) if ((await c.attribute('data-merchant-id')) === 'm_2001') target = c;
    if (!target) throw new Error('无 m_2001 卡片；实际=' + ids.join(','));
    await target.tap();
    await sleep(2500);
    log('tapped m_2001, route', JSON.stringify(await route()));

    let ok = false;
    const tries = [];
    for (let round = 1; round <= 4 && !ok; round++) {
      let txt = '';
      let prices = [];
      for (let i = 0; i < 8; i++) {
        txt = await textOf();
        prices = txt.match(/¥\s?\d+(?:\.\d{1,2})?/g) || [];
        if (txt.includes('¥28.00') && txt.includes('¥18.00') && txt.includes('¥12.00')) { ok = true; break; }
        if (txt.includes('依赖超时') || txt.includes('服务暂时不可用')) break;
        await sleep(1200);
      }
      tries.push({ round, at: new Date().toISOString(), route: await route(), text: txt.slice(0, 600), prices: prices.slice(0, 12), err: txt.includes('依赖超时') || txt.includes('服务暂时不可用') });
      if (ok) break;
      log('detail round', round, 'err', tries[tries.length - 1].err, 'prices', prices.length);
      // 错误态：点「重新加载」再等
      try {
        const p = await mp.currentPage();
        const reload = await p.$('.data-state__retry, .error-retry, .retry');
        if (reload) { tries[tries.length - 1].tappedReload = true; await reload.tap(); await sleep(2600); }
      } catch (e) {}
    }
    res.detailTries = tries;
    const finalTxt = await textOf();
    res.detail = await route();
    res.text = finalTxt.slice(0, 2500);
    res.priceTokens = (finalTxt.match(/¥\s?\d+(?:\.\d{1,2})?/g) || []).slice(0, 12);
    res.price28 = finalTxt.includes('¥28.00');
    res.price18 = finalTxt.includes('¥18.00');
    res.price12 = finalTxt.includes('¥12.00');
    res.shotDetail = await shot(`w117-path4-detail-${LABEL}.png`);
    const logs = await mp.evaluate(() => JSON.parse(JSON.stringify(globalThis.__w117Log || [])));
    res.detailNetwork = logs.slice(logBefore).map((r) => ({ method: r.method, url: String(r.url).replace('http://127.0.0.1:8081', ''), status: r.status, ms: r.ms, code: r.body && r.body.code, message: r.body && r.body.message }));
    await mp.navigateBack();
    await sleep(2200);
    res.afterBack = await route();
    res.afterBackText = (await textOf()).slice(0, 300);
    res.shotBack = await shot(`w117-path4-back-${LABEL}.png`);
    res.pass = res.detail.route === 'pages/shop/detail' && res.price28 && res.price18 && res.price12 && res.afterBack.route === 'pages/shops/index' && res.afterBack.stack.length === 1;
  }
} catch (e) {
  res.error = { message: e && e.message, stack: e && String(e.stack).slice(0, 800) };
  log('ERROR', e && e.message);
}

res.finishedAt = new Date().toISOString();
save();
console.log(
  JSON.stringify(
    {
      label: LABEL,
      pass: res.pass,
      cardCount: res.cardCount,
      polls: (res.polls || []).map((p) => ({ i: p.i, n: p.cardCount, ids: p.ids })),
      detailTries: (res.detailTries || []).map((d) => ({ round: d.round, err: d.err, prices: d.prices.slice(0, 4), reload: d.tappedReload })),
      detail: res.detail && { route: res.detail.route, options: res.detail.options, stack: res.detail.stack },
      prices: res.priceTokens,
      detailNetwork: (res.detailNetwork || []).map((r) => `${r.method} ${r.url} -> ${r.status} ${r.ms}ms ${r.code || ''}`),
      afterBack: res.afterBack,
      error: res.error && res.error.message,
    },
    null,
    2,
  ),
);
await mp.disconnect();
