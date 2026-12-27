import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/prd34-4.2-eight-mainlines-20261220`;
const SHOTS = `${ROOT}/成果/03-测试截图`;
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const LOG = `${ROOT}/.tmp/w138/w138-mp.log`;
fs.writeFileSync(LOG, '');
const log = (...a) => {
  const s = new Date().toISOString() + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  fs.appendFileSync(LOG, s + '\n');
  console.log(s);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LINES = {
  '01-login': '01 登录',
  '02-home': '02 首页',
  '03-shop-profile': '03 一店一档',
  '04-order': '04 下单',
  '05-orders-rankings': '05 订单与红黑榜',
  '06-mine': '06 我的',
  '07-assistant': '07 AI 助手对话+推荐卡',
  '08-merchant-ocr': '08 商户 OCR 上传+识别结果',
};
const G = {};
for (const k of Object.keys(LINES)) G[k] = [];
for (const k of Object.keys(LINES)) fs.mkdirSync(`${OUT}/${k}`, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });

const res = {
  task: 'W138 PRD34 4.2 微信开发者工具八条主线走查',
  client: 'wechat-devtools + miniprogram-automator',
  automatorEndpoint: 'ws://127.0.0.1:9420',
  startedAt: new Date().toISOString(),
  env: null,
  token: null,
  lines: {},
  screenshots: [],
  errors: [],
};
const saveWalk = () => fs.writeFileSync(`${ROOT}/.tmp/w138/mp-walk.partial.json`, JSON.stringify(res, null, 2));
saveWalk();
const sanitize = (v) => {
  if (Array.isArray(v)) return v.map(sanitize);
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, val] of Object.entries(v)) {
      if (/^(access.?token|refresh.?token|token|authorization|password|secret|api.?key|session.?key)$/i.test(k)) o[k] = '<redacted>';
      else o[k] = sanitize(val);
    }
    return o;
  }
  if (typeof v === 'string') return v.replace(/Signature=[^&\s"']+/gi, 'Signature=<redacted>').replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer <redacted>');
  return v;
};
const saveGroup = (g) => fs.writeFileSync(`${OUT}/${g}/requests-MP.json`, JSON.stringify({ line: g, lineTitle: LINES[g], client: 'wechat-devtools + miniprogram-automator', automatorEndpoint: 'ws://127.0.0.1:9420', pages: G[g] }, null, 2));
const saveText = (name, text) => {
  const f = `dom-MP-${name}.txt`;
  fs.writeFileSync(`${OUT}/${res.currentGroup || '02-home'}/${f}`, text);
  return f;
};
const addPage = (g, entry) => {
  G[g].push(entry);
  saveGroup(g);
  log('page', g, entry.page, 'reqs=', (entry.requests || []).map((r) => `${r.kind || 'request'} ${r.method} ${r.url} ${r.status || r.fail || ''}`).join(' | '));
};

let mp;
const guard = setTimeout(() => {
  log('GLOBAL TIMEOUT 12min');
  try { if (mp) mp.disconnect(); } catch {}
  process.exit(3);
}, 720000);

async function rt() {
  try {
    return await mp.evaluate(() => {
      const ps = getCurrentPages();
      return ps.length ? { route: ps[ps.length - 1].route, stack: ps.map((p) => p.route) } : { route: null, stack: [] };
    });
  } catch (e) { return { route: null, stack: [], error: String(e) }; }
}
async function resetProbe() {
  return mp.evaluate(() => {
    if (!globalThis.__w138Orig) globalThis.__w138Orig = { request: wx.request, uploadFile: wx.uploadFile };
    globalThis.__w138Log = [];
    const push = (rec) => { globalThis.__w138Log.push(rec); };
    const origReq = globalThis.__w138Orig.request;
    wx.request = function (opts) {
      const rec = {
        kind: 'request', method: (opts.method || 'GET').toUpperCase(), url: String(opts.url || ''),
        data: opts.data === undefined ? null : opts.data, startedAt: Date.now(), status: null, ok: null,
        resBody: null, fail: null, ms: null,
      };
      push(rec);
      const done = (which, arg) => {
        rec.ms = Date.now() - rec.startedAt;
        rec.which = which;
        if (which === 'success') {
          rec.status = arg.statusCode; rec.ok = arg.statusCode >= 200 && arg.statusCode < 300;
          rec.resBody = arg.data === undefined ? null : arg.data;
        } else { rec.fail = arg && (arg.errMsg || String(arg)); }
      };
      return origReq.call(wx, Object.assign({}, opts, { success: (a) => { done('success', a); if (opts.success) opts.success(a); }, fail: (a) => { done('fail', a); if (opts.fail) opts.fail(a); } }));
    };
    const origUp = globalThis.__w138Orig.uploadFile;
    wx.uploadFile = function (opts) {
      const rec = {
        kind: 'uploadFile', method: 'POST', url: String(opts.url || ''), filePath: String(opts.filePath || ''),
        name: opts.name || null, formData: opts.formData || null, startedAt: Date.now(), status: null, ok: null,
        resBody: null, fail: null, ms: null,
      };
      push(rec);
      const done = (which, arg) => {
        rec.ms = Date.now() - rec.startedAt;
        rec.which = which;
        if (which === 'success') {
          rec.status = arg.statusCode; rec.ok = arg.statusCode >= 200 && arg.statusCode < 300;
          rec.resBody = arg.data === undefined ? null : arg.data;
        } else { rec.fail = arg && (arg.errMsg || String(arg)); }
      };
      return origUp.call(wx, Object.assign({}, opts, { success: (a) => { done('success', a); if (opts.success) opts.success(a); }, fail: (a) => { done('fail', a); if (opts.fail) opts.fail(a); } }));
    };
    return true;
  });
}
async function netAll() {
  try {
    const raw = await mp.evaluate(() => JSON.parse(JSON.stringify(globalThis.__w138Log || [])));
    return sanitize(raw);
  } catch (e) { return [{ error: 'netAll failed: ' + String(e) }]; }
}
async function cur() { return mp.currentPage(); }
async function textOf() {
  try {
    const p = await cur();
    if (!p) return '';
    const el = await p.$('*');
    return el ? await el.text() : '';
  } catch (e) { return ''; }
}
async function allAnywhere(sel) {
  const p = await cur();
  if (!p) return [];
  const out = [];
  // 自定义组件内的节点在 page.$$ 下不可见，先逐 host 查，最后查页面直属节点。
  try {
    for (const h of (await p.$$('*[u-i]')) || []) {
      try { out.push(...((await h.$$(sel)) || [])); } catch (e) {}
    }
  } catch (e) {}
  try { out.push(...((await p.$$(sel)) || [])); } catch (e) {}
  return out;
}
async function findAnywhere(sel, match) {
  for (const el of await allAnywhere(sel)) {
    if (!match || (await match(el))) return el;
  }
  return null;
}
async function has(sel) {
  try { return !!(await findAnywhere(sel)); } catch (e) { return false; }
}
async function waitFor(fn, ms, label) {
  const start = Date.now();
  let lastErr = null;
  while (Date.now() - start < ms) {
    try { const v = await fn(); if (v) return v; } catch (e) { lastErr = String(e); }
    await sleep(400);
  }
  log('wait timeout', label || '', lastErr || '');
  return null;
}
async function shot(name) {
  const p = `${SHOTS}/${name}`;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      await mp.screenshot({ path: p });
      await sleep(500);
      const bytes = fs.statSync(p).size;
      res.screenshots.push({ file: name, bytes, at: new Date().toISOString(), attempt });
      log('screenshot', name, bytes, 'attempt', attempt);
      saveWalk();
      return name;
    } catch (e) {
      log('screenshot attempt failed', name, attempt, String((e && e.message) || e).split('\n')[0]);
      await sleep(2500);
    }
  }
  res.missingScreenshots = res.missingScreenshots || [];
  res.missingScreenshots.push({ file: name, at: new Date().toISOString() });
  log('SCREENSHOT FAILED', name);
  saveWalk();
  return null;
}
async function navSafe(kind, url) {
  try {
    await mp[kind](url);
  } catch (e) {
    log('nav command error (continuing; caller verifies actual route)', kind, url, String((e && e.message) || e).split('\n')[0]);
    await sleep(1500);
  }
}
async function addCurrentPage(g, pageName, opts = {}) {
  const text = await textOf();
  const textFile = saveText(pageName, text);
  const reqs = await netAll();
  const route = await rt();
  const entry = {
    page: pageName, at: new Date().toISOString(), route,
    requests: reqs,
    textFile, textExcerpt: text.slice(0, 1500),
    screenshot: opts.screenshot || null,
    notes: opts.notes || null,
    extra: opts.extra || null,
  };
  addPage(g, entry);
  return { text, reqs, route, entry };
}
async function tap(sel) {
  const el = await findAnywhere(sel);
  if (!el) throw new Error(`element not found: ${sel}`);
  await el.tap();
  return el;
}

async function doLogin(account, group, opts = {}) {
  res.currentGroup = group;
  await mp.evaluate(() => wx.clearStorageSync());
  await resetProbe();
  await navSafe('reLaunch', '/pages/home/index');
  await sleep(2500);
  await navSafe('switchTab', '/pages/mine/index');
  const landed = await waitFor(async () => ((await rt()).route === 'pages/login/index'), 25000, 'login route');
  if (!landed) throw new Error('未进入登录页');
  await sleep(800);
  await resetProbe();
  const page = await cur();
  const inputs = await page.$$('.login__input');
  if (!inputs || inputs.length !== 2) throw new Error('登录输入框数量 ' + (inputs ? inputs.length : 0));
  if (opts.idleShot) {
    const text = await textOf();
    const textFile = saveText(`${opts.prefix || 'login'}-idle`, text);
    await shot(opts.idleShot);
    addPage(group, { page: `${opts.prefix || 'login'}-idle`, at: new Date().toISOString(), route: await rt(), requests: await netAll(), textFile, textExcerpt: text.slice(0, 1500), screenshot: opts.idleShot, notes: '登录页空闲态（未发起人机验证请求）', extra: null });
  }
  await tap('.login__ghost');
  const cap = await waitFor(async () => {
    const recs = (await netAll()).filter((r) => typeof r.url === 'string' && r.url.includes('/acc/captcha') && r.method === 'GET' && r.status === 200);
    return recs.length ? recs[recs.length - 1] : null;
  }, 30000, 'captcha 200');
  if (!cap) throw new Error('captcha 未取到 200');
  let captchaId = null;
  try { captchaId = cap.resBody && cap.resBody.data && cap.resBody.data.captchaId; } catch (e) {}
  if (!captchaId) {
    const raw = await mp.evaluate(() => { const rs = (globalThis.__w138Log || []).filter((r) => typeof r.url === 'string' && r.url.includes('/acc/captcha') && r.method === 'GET'); const r = rs[rs.length - 1]; return r ? r.resBody : null; });
    captchaId = raw && raw.data && raw.data.captchaId;
  }
  if (!captchaId) throw new Error('captchaId 缺失');
  const ansRes = await fetch(`http://127.0.0.1:8081/api/v1/acc/captcha/test-answer?captchaId=${encodeURIComponent(captchaId)}`);
  const ansJson = await ansRes.json();
  const answer = ansJson && ansJson.data && ansJson.data.answer;
  if (!answer) throw new Error('test-answer 无 answer');
  await inputs[0].input(account);
  await inputs[1].input(String(answer));
  let filled = [];
  try { filled = [await inputs[0].value(), await inputs[1].value()]; } catch (e) {}
  const submit = await page.$('.login__submit');
  if (!submit) throw new Error('未找到 .login__submit');
  await submit.tap();
  const got = await waitFor(async () => ((await rt()).route === 'pages/mine/index'), 30000, 'mine after login');
  if (!got) {
    const text = await textOf();
    saveText(`${opts.prefix || 'login'}-failed`, text);
    log('login failed text', text.slice(0, 600));
    throw new Error('登录后未落到 mine');
  }
  await sleep(1600);
  const storage = await mp.evaluate(() => {
    const get = (k) => { try { return wx.getStorageSync(k); } catch (e) { return null; } };
    return {
      keys: wx.getStorageInfoSync().keys,
      accessExpiresAt: get('msz.miniprogram.session.access-expires-at'),
      refreshExpiresAt: get('msz.miniprogram.session.refresh-expires-at'),
      hasAccessToken: !!get('msz.miniprogram.session.access-token'),
      hasRefreshToken: !!get('msz.miniprogram.session.refresh-token'),
    };
  });
  const accessExpiresAt = Number(storage.accessExpiresAt);
  // accessExpiresAt 是小程序本地会话存储的毫秒时间戳（见 apps/miniprogram/src/session/index.ts）
  const ttlSeconds = Number.isFinite(accessExpiresAt) && accessExpiresAt > 0 ? Math.round((accessExpiresAt - Date.now()) / 1000) : null;
  const token = { issuedAt: new Date().toISOString(), account, ttlSecondsInMemory: 900, storageTtlSecondsRemaining: ttlSeconds, storageKeys: storage.keys, hasAccessToken: storage.hasAccessToken, hasRefreshToken: storage.hasRefreshToken, storageAccessExpiresAt: storage.accessExpiresAt, storageRefreshExpiresAt: storage.refreshExpiresAt };
  if (account === '13800001111') res.token = token;
  const shotName = opts.successShot || null;
  if (shotName) await shot(shotName);
  const text = await textOf();
  const textFile = saveText(`${opts.prefix || 'login'}-success`, text);
  const reqs = await netAll();
  addPage(group, { page: `${opts.prefix || 'login'}-submit`, at: new Date().toISOString(), route: await rt(), requests: reqs, textFile, textExcerpt: text.slice(0, 1500), screenshot: shotName, notes: opts.notes || '登录流程：GET captcha -> GET test-answer -> POST verify -> POST login', extra: { account, captchaId, testAnswerHttp: ansRes.status, filledValues: opts.idleShot ? filled : undefined, token } });
  log('login ok', account, 'ttl=', ttlSeconds, 'reqs=', reqs.length);
  return { token, text };
}

async function main() {
  mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  res.env = await mp.evaluate(() => {
    let account = null;
    try { account = wx.getAccountInfoSync(); } catch (e) {}
    const sys = (() => { try { return wx.getSystemInfoSync(); } catch (e) { return {}; } })();
    const ps = getCurrentPages();
    return { account, SDKVersion: sys.SDKVersion, platform: sys.platform, model: sys.model, version: sys.version, system: sys.system, windowWidth: sys.windowWidth, windowHeight: sys.windowHeight, route: ps.length ? ps[ps.length - 1].route : null, stack: ps.map((p) => p.route) };
  });
  saveWalk();
  log('connected', res.env);

  for (const [key, fn] of Object.entries({
    '01-login': async () => {
      await doLogin('13800001111', '01-login', { idleShot: 'PRD34-4.2-01-login-MP.png', successShot: 'PRD34-4.2-01-login-success-MP.png', prefix: 'login-consumer', notes: '消费者账号 13800001111；token TTL 900s（只记录存储到期值与键名，不记录 token 明文）' });
    },
    '02-home': async () => {
      res.currentGroup = '02-home';
      await resetProbe();
      await navSafe('switchTab', '/pages/home/index');
      await waitFor(async () => has('.home-entry'), 25000, 'home entries');
      await sleep(1800);
      await shot('PRD34-4.2-02-home-MP.png');
      const p = await addCurrentPage('02-home', 'home', { screenshot: 'PRD34-4.2-02-home-MP.png', notes: '首页八入口、红榜、推荐区；进入首页触发 /acc/me、/cred/redblack、POST /assist/recommend' });
      log('home text', p.text.slice(0, 500));
    },
    '03-shop-profile': async () => {
      res.currentGroup = '03-shop-profile';
      await resetProbe();
      await tap('.home-entry[data-entry="shops"]');
      await waitFor(async () => ((await rt()).route === 'pages/shops/index'), 20000, 'shops route');
      await waitFor(async () => has('.shop-card'), 25000, 'shop cards');
      await sleep(1600);
      await shot('PRD34-4.2-03-shops-list-MP.png');
      await addCurrentPage('03-shop-profile', 'shops-list', { screenshot: 'PRD34-4.2-03-shops-list-MP.png', notes: '一店一档列表（找好店），按信用分降序' });
      await resetProbe();
      const cards = await allAnywhere('.shop-card');
      const ids = [];
      for (const c of cards) { try { ids.push(await c.attribute('data-merchant-id')); } catch (e) {} }
      log('shop card ids', ids);
      await tap('.shop-card[data-merchant-id="m_2001"]');
      await waitFor(async () => ((await rt()).route === 'pages/shop/detail'), 20000, 'shop detail route');
      await waitFor(async () => has('.archive'), 25000, 'shop archive');
      await sleep(1600);
      await shot('PRD34-4.2-03-shop-profile-MP.png');
      const p = await addCurrentPage('03-shop-profile', 'shop-profile', { screenshot: 'PRD34-4.2-03-shop-profile-MP.png', notes: 'm_2001 演示·安康面馆一店一档', extra: { shopCardIds: ids, merchantId: 'm_2001' } });
      log('shop text', p.text.slice(0, 600));
    },
    '04-order': async () => {
      res.currentGroup = '04-order';
      await resetProbe();
      await navSafe('navigateTo', '/pages/item/detail?itemId=item_9001');
      await waitFor(async () => ((await rt()).route === 'pages/item/detail'), 20000, 'item detail route');
      await waitFor(async () => has('.sku-chip'), 25000, 'sku chips');
      await sleep(1600);
      await shot('PRD34-4.2-04-item-detail-MP.png');
      const chips = await allAnywhere('.sku-chip');
      const skuTexts = [];
      let chosenSku = null;
      for (const c of chips) {
        const tx = await c.text();
        skuTexts.push(tx);
        if (!chosenSku && !/售罄/.test(tx)) { await c.tap(); chosenSku = tx; }
      }
      await sleep(900);
      await addCurrentPage('04-order', 'item-detail', { screenshot: 'PRD34-4.2-04-item-detail-MP.png', notes: 'item_9001 详情；选择有库存 SKU 后进入确认单', extra: { skuTexts, chosenSku } });
      await resetProbe();
      await tap('[data-action="purchase"]');
      await waitFor(async () => ((await rt()).route === 'pages/order/confirm'), 20000, 'confirm route');
      await waitFor(async () => has('.confirm-page'), 25000, 'confirm page');
      await sleep(1400);
      await shot('PRD34-4.2-04-order-confirm-empty-MP.png');
      await addCurrentPage('04-order', 'order-confirm-empty', { screenshot: 'PRD34-4.2-04-order-confirm-empty-MP.png', notes: '确认订单页初始态（收货信息为空）' });
      const cp = await cur();
      const recv = {
        'receiver-name': '测试收货人', 'receiver-phone': '13900001111', 'receiver-address': '北京市海淀区中关村大街1号测试大厦101室',
      };
      for (const [field, value] of Object.entries(recv)) {
        const el = await findAnywhere(`[data-field="${field}"]`);
        if (!el) throw new Error(`收货字段缺失 ${field}`);
        await el.input(value);
      }
      await sleep(500);
      await shot('PRD34-4.2-04-order-confirm-filled-MP.png');
      const filledText = await textOf();
      saveText('order-confirm-filled', filledText);
      addPage('04-order', { page: 'order-confirm-filled', at: new Date().toISOString(), route: await rt(), requests: await netAll(), textFile: 'dom-MP-order-confirm-filled.txt', textExcerpt: filledText.slice(0, 1500), screenshot: 'PRD34-4.2-04-order-confirm-filled-MP.png', notes: '填入测试收货人/13900001111/北京市海淀区中关村大街1号测试大厦101室' });
      await resetProbe();
      await tap('[data-action="submit"]');
      await waitFor(async () => has('[data-field="order-id"]'), 30000, 'order id');
      await sleep(1400);
      const createdText = await textOf();
      const orderId = (createdText.match(/O-\d{12,}/) || [])[0] || null;
      if (!orderId) throw new Error('未解析到订单号');
      const escrow = await (async () => { const el = await findAnywhere('[data-field="escrow-status"]'); return el ? await el.text() : null; })();
      await shot('PRD34-4.2-04-order-created-MP.png');
      const created = await addCurrentPage('04-order', 'order-created', { screenshot: 'PRD34-4.2-04-order-created-MP.png', notes: '真实流程 POST /trade/orders 成功，托管单由服务端产生', extra: { orderId, escrowFieldText: escrow } });
      log('created order', orderId, escrow);
      await resetProbe();
      await tap('[data-action="pay"]');
      await waitFor(async () => has('[data-field="pay-result"]'), 30000, 'pay result');
      await sleep(1200);
      const payResult = await (async () => { const el = await findAnywhere('[data-field="pay-result"]'); return el ? await el.text() : null; })();
      const paidText = await textOf();
      await shot('PRD34-4.2-04-order-paid-MP.png');
      const paid = await addCurrentPage('04-order', 'order-paid', { screenshot: 'PRD34-4.2-04-order-paid-MP.png', notes: '模拟支付（simulated=true，无真实资金流转）', extra: { orderId, payResultText: payResult } });
      log('pay result', payResult);
      fs.writeFileSync(`${OUT}/04-order/flow-meta-MP.json`, JSON.stringify({ orderId, escrowFieldText: escrow, payResultText: payResult, itemId: 'item_9001', chosenSku, receiver: recv, createdAt: new Date().toISOString() }, null, 2));
      res.orderId = orderId;
    },
    '05-orders-rankings': async () => {
      res.currentGroup = '05-orders-rankings';
      await resetProbe();
      await navSafe('navigateTo', '/pages/order/list');
      await waitFor(async () => ((await rt()).route === 'pages/order/list'), 20000, 'order list route');
      await waitFor(async () => has('.order-card'), 25000, 'order cards');
      await sleep(1600);
      const listPage = await cur();
      const cards = await listPage.$$('.order-card');
      const cardIds = [];
      for (const c of cards) { try { cardIds.push(await c.attribute('data-order-id')); } catch (e) {} }
      await shot('PRD34-4.2-05-orders-list-MP.png');
      await addCurrentPage('05-orders-rankings', 'orders-list', { screenshot: 'PRD34-4.2-05-orders-list-MP.png', notes: '我的订单列表（GET /trade/orders），含本单', extra: { cardOrderIds: cardIds, ourOrderId: res.orderId } });
      log('order card ids', cardIds);
      if (!res.orderId || !cardIds.includes(res.orderId)) throw new Error('本单未出现在订单列表: ' + res.orderId);
      await resetProbe();
      const card = await tap(`.order-card[data-order-id="${res.orderId}"] [data-action="detail"]`);
      await waitFor(async () => has('[data-region="escrow"]'), 30000, 'order detail escrow');
      await sleep(1800);
      await shot('PRD34-4.2-05-order-detail-MP.png');
      const detailPage = await addCurrentPage('05-orders-rankings', 'order-detail', { screenshot: 'PRD34-4.2-05-order-detail-MP.png', notes: '展开本单详情：GET /trade/orders/{id} 与事件时间轴、托管/分账区块；物流按钮 disabled', extra: { orderId: res.orderId } });
      try {
        await mp.pageScrollTo(420);
        await sleep(700);
        await shot('PRD34-4.2-05-order-detail-escrow-MP.png');
      } catch (e) { log('scroll detail failed', String(e)); }
      log('order detail text', detailPage.text.slice(0, 900));
      await resetProbe();
      await navSafe('switchTab', '/pages/rankings/index');
      await waitFor(async () => ((await rt()).route === 'pages/rankings/index'), 20000, 'rankings route');
      await waitFor(async () => has('.rankings__item'), 30000, 'rankings items');
      await sleep(1600);
      await shot('PRD34-4.2-05-rankings-MP.png');
      const rp = await addCurrentPage('05-orders-rankings', 'rankings', { screenshot: 'PRD34-4.2-05-rankings-MP.png', notes: '红黑榜默认红榜/商户；GET /cred/redblack' });
      log('rankings text', rp.text.slice(0, 500));
    },
    '06-mine': async () => {
      res.currentGroup = '06-mine';
      await resetProbe();
      // 小程序 tab 页会被缓存，switchTab 不重新触发 onMounted；用 reLaunch 取一次新的 mine 首屏请求。
      await navSafe('reLaunch', '/pages/mine/index');
      await waitFor(async () => ((await rt()).route === 'pages/mine/index'), 20000, 'mine route');
      await waitFor(async () => has('.mine__card'), 30000, 'mine card');
      await sleep(1800);
      await shot('PRD34-4.2-06-mine-MP.png');
      const ocrEntry = await has('[data-entry="merchant-ocr"]');
      const p = await addCurrentPage('06-mine', 'mine', { screenshot: 'PRD34-4.2-06-mine-MP.png', notes: '我的：信用分、记账汇总、钱包流水（消费者账号）；消费者不渲染商户 OCR 入口', extra: { hasMerchantOcrEntry: ocrEntry } });
      log('mine text', p.text.slice(0, 800), 'ocr entry=', ocrEntry);
    },
    '07-assistant': async () => {
      res.currentGroup = '07-assistant';
      await resetProbe();
      await navSafe('switchTab', '/pages/home/index');
      await waitFor(async () => has('.home-entry'), 25000, 'home entries before assistant');
      await sleep(1800);
      await tap('.home-entry[data-entry="assistant"]');
      await waitFor(async () => ((await rt()).route === 'pages/assistant/index'), 20000, 'assistant route');
      await waitFor(async () => has('.assistant__input'), 25000, 'assistant input');
      await sleep(1800);
      await shot('PRD34-4.2-07-assistant-welcome-MP.png');
      const welcomeText = await textOf();
      saveText('assistant-welcome', welcomeText);
      const welcomeReqs = await netAll();
      addPage('07-assistant', { page: 'assistant-welcome', at: new Date().toISOString(), route: await rt(), requests: welcomeReqs, textFile: 'dom-MP-assistant-welcome.txt', textExcerpt: welcomeText.slice(0, 1500), screenshot: 'PRD34-4.2-07-assistant-welcome-MP.png', notes: '从首页入口进入 AI 助手；首页加载阶段触发 POST /assist/recommend，随后助手页 GET /assist/quick-actions', extra: { recommendCount: welcomeReqs.filter((r) => String(r.url).includes('/assist/recommend')).length } });
      log('assistant welcome reqs', welcomeReqs.map((r) => `${r.method} ${r.url} ${r.status}`));
      await resetProbe();
      const input = await findAnywhere('.assistant__input');
      if (!input) throw new Error('assistant input missing');
      await input.input('推荐大米，预算50元以内');
      await sleep(400);
      await tap('.assistant__send');
      await waitFor(async () => has('.assistant__action-label'), 40000, 'assistant reply action');
      await sleep(2200);
      await shot('PRD34-4.2-07-assistant-reply-MP.png');
      const labelEls = await allAnywhere('.assistant__action-label');
      const cardEls = await allAnywhere('.assistant__recommend-card');
      const replyReqs = await netAll();
      const p = await addCurrentPage('07-assistant', 'assistant-reply', { screenshot: 'PRD34-4.2-07-assistant-reply-MP.png', notes: '发送“推荐大米，预算50元以内”；POST /assist/chat 的 RECOMMEND 动作帧若无上下文参数则仅展示 title，不触发 /assist/recommend', extra: { actionLabelCount: labelEls.length, recommendCardCount: cardEls.length, chatRequests: replyReqs.filter((r) => String(r.url).includes('/assist/chat')).length, recommendRequestsInChat: replyReqs.filter((r) => String(r.url).includes('/assist/recommend')).length } });
      log('assistant reply text', p.text.slice(0, 1000), 'cards=', cardEls.length, 'labels=', labelEls.length);
    },
    '08-merchant-ocr': async () => {
      res.currentGroup = '08-merchant-ocr';
      await doLogin('13800002222', '08-merchant-ocr', { prefix: 'merchant-login', notes: '商户账号 13800002222；登录成功落 mine', successShot: null });
      await sleep(1200);
      const mineText = await textOf();
      await shot('PRD34-4.2-08-merchant-mine-MP.png');
      const ocrEntry = await has('[data-entry="merchant-ocr"]');
      await addCurrentPage('08-merchant-ocr', 'merchant-mine', { screenshot: 'PRD34-4.2-08-merchant-mine-MP.png', notes: '商户“我的”页，存在 merchant-ocr 入口', extra: { hasMerchantOcrEntry: ocrEntry, account: '13800002222' } });
      log('merchant mine text', mineText.slice(0, 800), 'ocr entry=', ocrEntry);
      if (!ocrEntry) throw new Error('商户 mine 无 OCR 入口');
      await resetProbe();
      await tap('[data-entry="merchant-ocr"]');
      await waitFor(async () => ((await rt()).route === 'pages/merchant/ocr/index'), 20000, 'ocr route');
      await waitFor(async () => has('.ocr-page__pick'), 25000, 'ocr pick');
      await sleep(1600);
      await shot('PRD34-4.2-08-ocr-upload-idle-MP.png');
      const p = await addCurrentPage('08-merchant-ocr', 'ocr-idle', { screenshot: 'PRD34-4.2-08-ocr-upload-idle-MP.png', notes: '商户 OCR 页空闲态，尚未选择图片；下一步需通过原生 chooseImage 选图后才会 POST /aicore/ocr/uploads，再由页面直传签发 URL 后 POST /aicore/ocr' });
      log('ocr idle text', p.text.slice(0, 800));
      res.ocrIdleAt = new Date().toISOString();
    },
  })) {
    try {
      log('=== line start', key);
      await fn();
      res.lines[key] = { status: 'done', at: new Date().toISOString() };
    } catch (e) {
      const msg = String((e && e.stack) || e);
      log('LINE ERROR', key, msg);
      res.errors.push({ line: key, error: msg, at: new Date().toISOString() });
      res.lines[key] = { status: 'error', error: msg, at: new Date().toISOString() };
      try { const t = await textOf(); if (t) saveText(`${key}-error`, t); } catch (e2) {}
    }
    saveWalk();
  }
  res.finishedAt = new Date().toISOString();
  const finalRoute = await rt();
  res.finalRoute = finalRoute;
  fs.writeFileSync(`${ROOT}/.tmp/w138/mp-walk.json`, JSON.stringify(res, null, 2));
  fs.writeFileSync(`${OUT}/mp-walk.json`, JSON.stringify(res, null, 2));
  saveWalk();
  log('done', JSON.stringify({ lines: res.lines, errors: res.errors.length, route: finalRoute, orderId: res.orderId, screenshots: res.screenshots.length }, null, 2));
  clearTimeout(guard);
  await mp.disconnect();
  log('disconnected');
}
main().catch(async (e) => {
  log('FATAL', String((e && e.stack) || e));
  res.errors.push({ line: 'fatal', error: String((e && e.stack) || e), at: new Date().toISOString() });
  res.finishedAt = new Date().toISOString();
  saveWalk();
  try { if (mp) await mp.disconnect(); } catch {}
  clearTimeout(guard);
  process.exit(1);
});
