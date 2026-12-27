// W121 验收官独立复跑：fix-miniprogram-uni-runtime 8.1 微信开发者工具四路径冒烟
// 前提：微信开发者工具已打开 apps/miniprogram/dist/build/mp-weixin，automation 端口 9420；
//       本机 9 个后端全开（gateway 8081 已路由）；ACC_CAPTCHA_TEST_MODE=true。
// 只读业务源码；仅写入本证据目录内的 JSON / PNG。脚本自行实现，未复用旧运行结果。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const automator = require('C:/soft/progrom/Livelihood-Platform/.tmp/mp-audit/node_modules/miniprogram-automator');
const OUT = 'C:/soft/progrom/Livelihood-Platform/docs/qa/8.1-devtools-smoke-20261219';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STAMP = new Date().toISOString();
const result = {
  task: 'W121 / fix-miniprogram-uni-runtime 8.1 devtools smoke（最终实例）',
  operator: '软件公司-验收官 (independent rerun)',
  startedAt: STAMP,
  devtools: { wsEndpoint: 'ws://127.0.0.1:9420', project: 'apps/miniprogram/dist/build/mp-weixin' },
  paths: {},
  markers: {},
};

const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });

const getRoute = () =>
  mp.evaluate(() => {
    const pages = getCurrentPages();
    const p = pages.slice(-1)[0];
    return {
      route: p ? p.route : null,
      options: p ? JSON.parse(JSON.stringify(p.options || {})) : {},
      stack: pages.map((x) => x.route),
    };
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

const waitRoute = async (notThis, ms) => {
  const started = Date.now();
  while (Date.now() - started < ms) {
    const cur = await getRoute();
    if (cur.route && cur.route !== notThis) return cur;
    await sleep(300);
  }
  return null;
};

const shot = async (name) => {
  try {
    await mp.screenshot({ path: path.join(OUT, name) });
    return true;
  } catch (e) {
    return false;
  }
};

try {
  // ---- 安装网络记录器（wx.request 包装），并做运行时探针 ----
  result.markers.installed = await mp.evaluate(() => {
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
                rec.body = String((r && r.data) || '').slice(0, 300);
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
    return { patched: true, existingLogLength: (globalThis.__w117Log || []).length };
  });

  // URLSearchParams 运行时探针（三次）
  result.markers.urlSearchParams = [];
  for (let i = 0; i < 3; i++) {
    const v = await mp.evaluate(() => typeof globalThis.URLSearchParams);
    result.markers.urlSearchParams.push(v);
    await sleep(400);
  }
  // globalThis.uni 运行时探针（P0 主题）
  result.markers.uniRuntime = await mp.evaluate(() => ({
    typeofGlobalThisUni: typeof globalThis.uni,
    hasOwn: Object.prototype.hasOwnProperty.call(globalThis, 'uni'),
    uniKeys: globalThis.uni && typeof globalThis.uni === 'object' ? Object.keys(globalThis.uni).length : 0,
  }));

  // ================= 路径①：未登录点「我的」→ 登录页，返回来路正确 =================
  const p1 = { attempts: [] };
  try {
    p1.clearStorage = await mp.callWxMethod('clearStorageSync');
    await mp.reLaunch('/pages/home/index');
    await sleep(1800);
    p1.homeAfterReload = await getRoute();
    for (let attempt = 1; attempt <= 4; attempt++) {
      await mp.switchTab('/pages/mine/index');
      await sleep(1500);
      let route = await getRoute();
      if (route.route !== 'pages/login/index') {
        await sleep(1500);
        route = await getRoute();
      }
      let page = await mp.currentPage();
      const text = await pageText(page);
      let inputs = [];
      try {
        inputs = await page.$$('.login__input');
      } catch (e) {
        inputs = [];
      }
      const rec = {
        attempt,
        route,
        inputCount: inputs.length,
        text: text.slice(0, 400),
        expectedMine: '返回来路：/pages/mine/index',
        mineReturnVisible: text.includes('返回来路：/pages/mine/index'),
      };
      p1.attempts.push(rec);
      if (route.route === 'pages/login/index' && rec.mineReturnVisible) {
        p1.route = route;
        p1.text = text.slice(0, 600);
        p1.redirectRaw = route.options && route.options.redirect;
        p1.redirectDecoded = (route.options && route.options.redirect) || '';
        p1.stackLength = route.stack.length;
        p1.shot = await shot('w121-path1-login.png');
        p1.pass = true;
        break;
      }
      await sleep(1200);
    }
  } catch (e) {
    p1.error = String((e && e.stack) || e);
  }
  if (p1.pass !== true) {
    p1.pass = false;
    try {
      p1.route = await getRoute();
      p1.shot = await shot('w121-path1-login.png');
    } catch (e) {}
  }
  result.paths.path1 = p1;

  // ================= 路径②：测试号登录 → 回到「我的」 =================
  const p2 = { rounds: [] };
  try {
    let landed = null;
    for (let round = 1; round <= 4 && !landed; round++) {
      let cur = await getRoute();
      if (cur.route !== 'pages/login/index') {
        await mp.reLaunch('/pages/login/index');
        await sleep(1600);
      }
      let page = await mp.currentPage();
      let inputs = [];
      for (let w = 0; w < 8; w++) {
        page = await mp.currentPage();
        try {
          inputs = await page.$$('.login__input');
        } catch (e) {
          inputs = [];
        }
        if (inputs.length === 2) break;
        await sleep(500);
      }
      // 从网络记录里取最近一次 200 的 captcha
      let capRec = null;
      for (let k = 0; k < 6 && !capRec; k++) {
        const logs = await getLogs();
        const recs = logs.filter(
          (r) => typeof r.url === 'string' && r.url.includes('/acc/captcha?') && r.method === 'GET',
        );
        const last = recs[recs.length - 1];
        if (last && last.status === 200 && last.body && last.body.data && last.body.data.captchaId) capRec = last;
        else {
          try {
            const ghost = await page.$('.login__ghost');
            if (ghost) await ghost.tap();
          } catch (e) {}
          await sleep(1300);
          page = await mp.currentPage();
          try {
            inputs = await page.$$('.login__input');
          } catch (e) {
            inputs = [];
          }
        }
      }
      if (!capRec) {
        p2.rounds.push({ round, error: 'captcha 未取到 200', inputs: inputs.length });
        continue;
      }
      const captchaId = capRec.body.data.captchaId;
      const ansRes = await fetch(
        `http://127.0.0.1:8081/api/v1/acc/captcha/test-answer?captchaId=${encodeURIComponent(captchaId)}`,
      );
      const ansJson = await ansRes.json();
      const answer = ansJson && ansJson.data && ansJson.data.answer;
      const roundRec = {
        round,
        captchaId,
        captchaStatus: capRec.status,
        testAnswerHttp: ansRes.status,
        testAnswer: answer,
        inputs: inputs.length,
      };
      if (!answer || inputs.length !== 2) {
        roundRec.error = !answer ? 'test-answer 无 answer' : '输入框数量 ' + inputs.length;
        p2.rounds.push(roundRec);
        continue;
      }
      await inputs[0].input('13800001111');
      await inputs[1].input(answer);
      roundRec.filled = [];
      try {
        roundRec.filled.push(await inputs[0].value());
        roundRec.filled.push(await inputs[1].value());
      } catch (e) {}
      const logBefore = (await getLogs()).length;
      const submit = await page.$('.login__submit');
      if (!submit) {
        roundRec.error = '未找到 .login__submit';
        p2.rounds.push(roundRec);
        continue;
      }
      const t0 = Date.now();
      await submit.tap();
      const got = await waitRoute('pages/login/index', 20000);
      roundRec.loginMs = Date.now() - t0;
      const logsAfter = await getLogs();
      roundRec.network = logsAfter.slice(logBefore).map((r) => ({
        method: r.method,
        url: String(r.url).replace('http://127.0.0.1:8081', ''),
        status: r.status,
        fail: r.fail,
        ms: r.ms,
        code: r.body && r.body.code,
        message: r.body && r.body.message,
      }));
      if (got) {
        landed = got;
        roundRec.ok = true;
        roundRec.landed = got;
        await sleep(1200);
        const afterPage = await mp.currentPage();
        p2.after = await getRoute();
        p2.afterText = (await pageText(afterPage)).slice(0, 600);
        p2.shot = await shot('w121-path2-after-login.png');
      } else {
        roundRec.ok = false;
        const pg = await mp.currentPage();
        roundRec.text = (await pageText(pg)).slice(0, 400);
      }
      p2.rounds.push(roundRec);
    }
    p2.landed = landed;
    p2.pass = !!landed && landed.route === 'pages/mine/index';
  } catch (e) {
    p2.error = String((e && e.stack) || e);
    p2.pass = false;
    try {
      await shot('w121-path2-after-login.png');
    } catch (e) {}
  }
  result.paths.path2 = p2;

  // ================= 路径③：首页 4 个快捷入口 =================
  const p3 = { items: [] };
  for (const key of ['shops', 'rankings', 'mine', 'assistant']) {
    const rec = { key };
    try {
      await mp.reLaunch('/pages/home/index');
      await sleep(2600);
      let pg = await mp.currentPage();
      rec.homeRoute = (await getRoute()).route;
      const host = await pg.$('*[u-i]');
      const entries = host ? await host.$$('.home-entry') : await pg.$$('.home-entry');
      rec.entryCount = entries.length;
      let target = null;
      for (const b of entries) if ((await b.attribute('data-entry')) === key) target = b;
      if (!target) throw new Error('未找到 home-entry: ' + key);
      rec.tappedText = await target.text();
      await target.tap();
      await sleep(2800);
      pg = await mp.currentPage();
      rec.landed = await getRoute();
      rec.text = (await pageText(pg)).slice(0, 300);
      rec.shot = await shot(`w121-path3-${key}.png`);
      rec.pass = !!rec.landed.route && rec.landed.route.includes(key);
      if (key === 'assistant') rec.pass = !!rec.landed.route && rec.landed.route.includes('assistant');
    } catch (e) {
      rec.error = String((e && e.message) || e);
      rec.pass = false;
      try {
        await shot(`w121-path3-${key}.png`);
      } catch (e2) {}
    }
    p3.items.push(rec);
  }
  p3.pass = p3.items.every((x) => x.pass);
  result.paths.path3 = p3;

  // ================= 路径④：一店一档（价目表）+ 出栈 =================
  const p4 = {};
  try {
    await mp.reLaunch('/pages/home/index');
    await sleep(2600);
    let pg = await mp.currentPage();
    const host = await pg.$('*[u-i]');
    const entries = host ? await host.$$('.home-entry') : await pg.$$('.home-entry');
    let shopBtn = null;
    for (const b of entries) if ((await b.attribute('data-entry')) === 'shops') shopBtn = b;
    if (!shopBtn) throw new Error('未找到 shops 入口');
    await shopBtn.tap();
    await sleep(3000);
    pg = await mp.currentPage();
    p4.shopsRoute = await getRoute();
    const shopsHost = await pg.$('*[u-i]');
    const cards = shopsHost ? await shopsHost.$$('.shop-card') : await pg.$$('.shop-card');
    const ids = [];
    let target = null;
    for (const c of cards) {
      const id = await c.attribute('data-merchant-id');
      ids.push(id);
      if (id === 'm_2001') target = c;
    }
    p4.cards = ids;
    if (!target) throw new Error('未找到 m_2001 卡片；实际=' + ids.join(','));
    await target.tap();
    await sleep(3200);
    pg = await mp.currentPage();
    p4.detail = await getRoute();
    p4.text = (await pageText(pg)).slice(0, 2000);
    p4.priceTokens = (p4.text.match(/¥\s?\d+(?:\.\d{1,2})?/g) || []).slice(0, 12);
    p4.price28 = p4.text.includes('¥28.00');
    p4.price18 = p4.text.includes('¥18.00');
    p4.price12 = p4.text.includes('¥12.00');
    p4.shotDetail = await shot('w121-path4-detail.png');
    await mp.navigateBack();
    await sleep(1800);
    const backPage = await mp.currentPage();
    p4.afterBack = await getRoute();
    p4.afterBackText = (await pageText(backPage)).slice(0, 300);
    p4.shotBack = await shot('w121-path4-back.png');
    p4.pass =
      p4.detail.route === 'pages/shop/detail' &&
      p4.price28 && p4.price18 && p4.price12 &&
      p4.afterBack.route === 'pages/shops/index' &&
      p4.afterBack.stack.length === 1;
  } catch (e) {
    p4.error = String((e && e.stack) || e);
    p4.pass = false;
    try {
      await shot('w121-path4-detail.png');
    } catch (e2) {}
  }
  result.paths.path4 = p4;

  // ---- 收尾：整体网络记录统计 ----
  const all = await getLogs();
  result.network = {
    total: all.length,
    byStatus: all.reduce((acc, r) => {
      const k = String(r.status || (r.fail ? 'FAIL:' + r.fail : 'NO_STATUS'));
      acc[k] = (acc[k] || 0) + 1;
      return acc;
    }, {}),
    non200: all
      .filter((r) => r.status !== 200)
      .map((r) => ({
        method: r.method,
        url: String(r.url).replace('http://127.0.0.1:8081', ''),
        status: r.status,
        fail: r.fail,
        code: r.body && r.body.code,
        message: r.body && r.body.message,
      })),
  };
  // 登录后「我的」页面已加载，最后再取一次 URLSearchParams 探针（排除登录页特例）
  result.markers.urlSearchParamsAfterLogin = await mp.evaluate(() => typeof globalThis.URLSearchParams);
  result.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(OUT, 'w121-smoke.json'), JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify(
      {
        startedAt: result.startedAt,
        finishedAt: result.finishedAt,
        markers: result.markers,
        path1: { pass: p1.pass, route: p1.route && p1.route.route, redirect: p1.redirectRaw, visible: p1.attempts[p1.attempts.length - 1] && p1.attempts[p1.attempts.length - 1].mineReturnVisible, stack: p1.route && p1.route.stack, attempts: p1.attempts.length },
        path2: { pass: p2.pass, landed: p2.landed && p2.landed.route, rounds: p2.rounds.length, network: p2.rounds[0] && p2.rounds[0].network, text: p2.afterText && p2.afterText.slice(0, 200) },
        path3: p3.items.map((x) => ({ key: x.key, pass: x.pass, landed: x.landed && x.landed.route, err: x.error })),
        path4: { pass: p4.pass, detail: p4.detail && p4.detail.route, stack: p4.detail && p4.detail.stack, prices: p4.priceTokens, afterBack: p4.afterBack, err: p4.error },
        network: result.network,
      },
      null,
      2,
    ),
  );
} catch (e) {
  result.fatal = String((e && e.stack) || e);
  fs.writeFileSync(path.join(OUT, 'w121-smoke.json'), JSON.stringify(result, null, 2));
  console.log('FATAL', result.fatal);
  process.exitCode = 2;
} finally {
  try {
    await mp.disconnect();
  } catch (e) {}
}
