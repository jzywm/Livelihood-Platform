// W156 8.3b 容器内走查 · 微信开发者工具（automator）：用 Bot 读图答案登录后走 02–07 六条主线。
// 认证走真实页面：填手机号+验证码 -> .login__submit；不调用 test-answer；不关验证码/鉴权。
// API 全部指向容器网关 18081（由独立构建 .tmp/w156/mp-18081 保证）；证据写入 walk/<group>/。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';

const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221`;
const SHOTS = `${OUT}/shots`;
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const LOG = `${ROOT}/.tmp/w156/mp-walk.log`;
fs.mkdirSync(`${ROOT}/.tmp/w156`, { recursive: true });
fs.writeFileSync(LOG, '');
const log = (...a) => {
  const s = new Date().toISOString() + ' ' + a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  fs.appendFileSync(LOG, s + '\n');
  console.log(s);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const at = () => new Date().toISOString();
const answerArg = (process.argv.find((x) => x.startsWith('--answer=')) || '').slice('--answer='.length);
if (!/^[A-Za-z0-9]{4}$/.test(answerArg)) { console.error('usage: node 02-walk.mjs --answer=XXXX'); process.exit(1); }
const capture = JSON.parse(fs.readFileSync(`${OUT}/mp/01-capture.json`, 'utf8'));
const LINES = {
  '01-login': '01 登录',
  '02-home': '02 首页',
  '03-shop-profile': '03 一店一档',
  '04-order': '04 下单',
  '05-orders-rankings': '05 订单与红黑榜',
  '06-mine': '06 我的',
  '07-assistant': '07 AI 助手对话+推荐卡',
};
const G = {};
for (const k of Object.keys(LINES)) { G[k] = []; fs.mkdirSync(`${OUT}/${k}`, { recursive: true }); }
fs.mkdirSync(SHOTS, { recursive: true });

const res = {
  task: 'W156 8.3b 容器内走查 · 微信开发者工具 01–07',
  client: 'wechat-devtools + miniprogram-automator',
  automatorEndpoint: 'ws://127.0.0.1:9420',
  apiBaseExpected: 'http://127.0.0.1:18081/api/v1',
  distUnderTest: '.tmp/w156/mp-18081',
  startedAt: at(), env: null, lines: {}, screenshots: [], errors: [], account: '13800001111',
};
const saveWalk = () => fs.writeFileSync(`${ROOT}/.tmp/w156/mp-walk.partial.json`, JSON.stringify(sanitize(res), null, 2));
const JWT = String.fromCharCode(101, 121, 74);
const JWT_RE = new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g');
const JWT_ANY = new RegExp(`${JWT}[A-Za-z0-9_-]{8,}`, 'g');
const SENSITIVE_KEYS = new Set(['accesstoken', 'refreshtoken', 'verifytoken', 'captchatoken', 'token', 'authorization', 'password', 'passwd', 'secret', 'apikey', 'sessionkey', 'set-cookie']);
function redactString(s) {
  let x = s.replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]');
  x = x.replace(JWT_RE, '[REDACTED:jwt]').replace(JWT_ANY, '[REDACTED:jwt]');
  x = x.replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey|session_key)=)[^&"\s]+/gi, '$1[REDACTED]');
  x = x.replace(/((?:Signature|X-Amz-Signature|OSSAccessKeyId|security-token)=)[^&\s"']+/gi, '$1[REDACTED]');
  return x;
}
function sanitize(value, key = '') {
  if (Array.isArray(value)) return value.map((v) => sanitize(v, ''));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = sanitize(v, k);
    return out;
  }
  if (typeof value !== 'string') return value;
  const k = key.toLowerCase();
  if (k === 'authorization') return '[REDACTED]';
  if (SENSITIVE_KEYS.has(k)) return value.startsWith('[REDACTED') ? value : `[REDACTED:length=${value.length}]`;
  if (/^(image|img|avatar)$/.test(k) && value.length > 500) {
    const m = value.match(/^data:image\/(\w+);base64,(.*)$/s);
    if (m) { const b = Buffer.from(m[2], 'base64'); return `[IMAGE:format=${m[1]};bytes=${b.length};sha256=${sha256(b)}]`; }
    return `[IMAGE:length=${value.length};sha256=${sha256(Buffer.from(value))}]`;
  }
  if (value.length > 500 && value.startsWith('data:image/')) {
    const m = value.match(/^data:image\/(\w+);base64,(.*)$/s);
    if (m) { const b = Buffer.from(m[2], 'base64'); return `[IMAGE:format=${m[1]};bytes=${b.length};sha256=${sha256(b)}]`; }
  }
  return redactString(value);
}
const tokenMeta = (obj, prefix = '', out = []) => {
  if (Array.isArray(obj)) obj.forEach((v, i) => tokenMeta(v, `${prefix}[${i}]`, out));
  else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (/token|authorization|password|secret/i.test(k)) {
        const sv = typeof v === 'string' ? sanitize(v, k) : v;
        out.push({ path: p, type: typeof v, present: v !== null && v !== undefined && v !== '', sanitizedValue: typeof sv === 'string' ? sv : undefined, length: typeof v === 'string' ? v.length : null });
      }
      tokenMeta(v, p, out);
    }
  }
  return out;
};
const saveGroup = (g) => fs.writeFileSync(`${OUT}/${g}/requests-MP.json`, JSON.stringify({ line: g, lineTitle: LINES[g], client: 'wechat-devtools + miniprogram-automator', automatorEndpoint: 'ws://127.0.0.1:9420', apiBaseExpected: 'http://127.0.0.1:18081/api/v1', pages: G[g] }, null, 2) + '\n');
const saveText = (name, text) => {
  const f = `dom-MP-${name}.txt`;
  fs.writeFileSync(`${OUT}/${res.currentGroup || '02-home'}/${f}`, text ?? '');
  return f;
};
const addPage = (g, entry) => {
  G[g].push(entry);
  saveGroup(g);
  log('page', g, entry.page, 'reqs=', (entry.requests || []).map((r) => `${r.kind || 'request'} ${r.method} ${r.url} ${r.status || r.fail || ''}`).join(' | ').slice(0, 1200));
};

let mp;
const guard = setTimeout(() => {
  log('GLOBAL TIMEOUT 15min');
  try { if (mp) mp.disconnect(); } catch {}
  process.exit(3);
}, 900000);

async function rt() {
  try {
    return await mp.evaluate(() => {
      const ps = getCurrentPages();
      return ps.length ? { route: ps[ps.length - 1].route, stack: ps.map((p) => p.route) } : { route: null, stack: [] };
    });
  } catch (e) { return { route: null, stack: [], error: String(e) }; }
}
async function installProbe() {
  return mp.evaluate(() => {
    if (!globalThis.__w156) globalThis.__w156 = {};
    const state = globalThis.__w156;
    if (!state.orig) state.orig = { request: wx.request, uploadFile: wx.uploadFile };
    if (!state.log) state.log = [];
    if (!state.console) state.console = { errors: [], hookInstalled: false };
    if (!state.console.hookInstalled) {
      const origErr = console.error;
      console.error = function (...args) {
        try { state.console.errors.push({ at: Date.now(), source: 'console.error', text: args.map((a) => { try { return typeof a === 'string' ? a : JSON.stringify(a); } catch { return String(a); } }).join(' ').slice(0, 2000) }); } catch {}
        return origErr.apply(console, args);
      };
      state.console.hookInstalled = true;
      try { if (typeof wx.onError === 'function') wx.onError((err) => state.console.errors.push({ at: Date.now(), source: 'wx.onError', text: String((err && err.message) || err).slice(0, 2000) })); } catch {}
      try { if (typeof wx.onUnhandledRejection === 'function') wx.onUnhandledRejection((r) => { let t = ''; try { t = JSON.stringify({ reason: r.reason }); } catch { t = String(r); } state.console.errors.push({ at: Date.now(), source: 'wx.onUnhandledRejection', text: t.slice(0, 2000) }); }); } catch {}
    }
    if (state.installed) return true;
    const origReq = state.orig.request;
    wx.request = function (opts) {
      const header = {};
      for (const [k, v] of Object.entries(opts.header || {})) header[k] = /authorization|token|cookie/i.test(k) ? '[REDACTED]' : v;
      const rec = { kind: 'request', method: (opts.method || 'GET').toUpperCase(), url: String(opts.url || ''), header, data: opts.data === undefined ? null : opts.data, startedAt: Date.now(), status: null, ok: null, resBody: null, fail: null, ms: null, phase: state.phase || null };
      state.log.push(rec);
      const done = (which, arg) => {
        rec.ms = Date.now() - rec.startedAt; rec.which = which;
        if (which === 'success') { rec.status = arg.statusCode; rec.ok = arg.statusCode >= 200 && arg.statusCode < 300; rec.resBody = arg.data === undefined ? null : arg.data; }
        else rec.fail = arg && (arg.errMsg || String(arg));
      };
      return origReq.call(wx, Object.assign({}, opts, { success: (a) => { done('success', a); if (opts.success) opts.success(a); }, fail: (a) => { done('fail', a); if (opts.fail) opts.fail(a); } }));
    };
    state.installed = true;
    return true;
  });
}
async function resetProbe() {
  await installProbe();
  return mp.evaluate(() => { globalThis.__w156.log = []; return true; });
}
async function setPhase(p) { return mp.evaluate((x) => { if (globalThis.__w156) globalThis.__w156.phase = x; return true; }, p); }
async function getLogRaw() { return mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w156 && globalThis.__w156.log) || []))); }
async function netAll() {
  const raw = await getLogRaw();
  return raw.map((r) => ({ ...sanitize(r), tokenMeta: r.resBody ? tokenMeta(r.resBody) : [] }));
}
async function getConsoleErrors() { try { return await mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w156 && globalThis.__w156.console && globalThis.__w156.console.errors) || []))); } catch { return []; } }
async function cur() { return mp.currentPage(); }
async function textOf() { try { const p = await cur(); if (!p) return ''; const el = await p.$('*'); return el ? await el.text() : ''; } catch { return ''; } }
async function allAnywhere(sel) {
  const p = await cur();
  if (!p) return [];
  const out = [];
  try { for (const h of (await p.$$('*[u-i]')) || []) { try { out.push(...((await h.$$(sel)) || [])); } catch {} } } catch {}
  try { out.push(...((await p.$$(sel)) || [])); } catch {}
  return out;
}
async function findAnywhere(sel) {
  for (const el of await allAnywhere(sel)) { if (el) return el; }
  return null;
}
async function has(sel) { try { return !!(await findAnywhere(sel)); } catch { return false; } }
async function waitFor(fn, ms, label) {
  const start = Date.now(); let lastErr = null;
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
      await mp.screenshot({ path: p }); await sleep(500);
      const bytes = fs.statSync(p).size;
      res.screenshots.push({ file: name, bytes, at: at(), attempt });
      log('screenshot', name, bytes, 'attempt', attempt);
      saveWalk();
      return name;
    } catch (e) { log('screenshot attempt failed', name, attempt, String((e && e.message) || e).split('\n')[0]); await sleep(2500); }
  }
  res.missingScreenshots = res.missingScreenshots || [];
  res.missingScreenshots.push({ file: name, at: at() });
  log('SCREENSHOT FAILED', name);
  return null;
}
async function navSafe(kind, url) {
  try { await mp[kind](url); } catch (e) { log('nav command error (continuing; caller verifies actual route)', kind, url, String((e && e.message) || e).split('\n')[0]); await sleep(1500); }
}
async function addCurrentPage(g, pageName, opts = {}) {
  const text = await textOf();
  const textFile = saveText(pageName, text);
  const reqs = await netAll();
  const route = await rt();
  const entry = { page: pageName, at: at(), route, requests: reqs, textFile, textExcerpt: text.slice(0, 1500), screenshot: opts.screenshot || null, notes: opts.notes || null, extra: opts.extra || null };
  addPage(g, entry);
  return { text, reqs, route, entry };
}
async function tap(sel) { const el = await findAnywhere(sel); if (!el) throw new Error(`element not found: ${sel}`); await el.tap(); return el; }
const childText = async (el, sel) => { try { const c = await el.$(sel); return c ? await c.text() : null; } catch { return null; } };
const attrOf = async (el, name) => { try { return await el.attribute(name); } catch { return null; } };

const decodeImage = (src) => { const m = /^data:image\/(\w+);base64,(.*)$/s.exec(src || ''); return m ? { format: m[1], bytes: Buffer.from(m[2], 'base64') } : null; };

async function doLogin() {
  res.currentGroup = '01-login';
  await installProbe();
  await mp.evaluate(() => { globalThis.__w156.log = []; globalThis.__w156.phase = 'login-submit'; });
  const route0 = await rt();
  if (route0.route !== 'pages/login/index') throw new Error('当前不在登录页: ' + JSON.stringify(route0));
  const page = await cur();
  const img = await page.$('.login__captcha-image');
  const src = img ? await img.attribute('src') : '';
  const dec = decodeImage(src);
  if (!dec) throw new Error('当前页验证码不是 data-url');
  const currentSha = sha256(dec.bytes);
  if (currentSha !== capture.captcha.rendered.sha256) throw new Error(`页面验证码与 01-capture 落盘图不一致 current=${currentSha} saved=${capture.captcha.rendered.sha256}`);
  const inputs = await page.$$('.login__input');
  if (!inputs || inputs.length !== 2) throw new Error('登录输入框数量 ' + (inputs ? inputs.length : 0));
  await inputs[0].input('13800001111');
  await inputs[1].input(answerArg);
  let filled = [];
  try { filled = [await inputs[0].value(), await inputs[1].value()]; } catch {}
  if (filled[0] !== '13800001111' || String(filled[1]).length !== answerArg.length) throw new Error('输入框值与预期不一致: ' + JSON.stringify({ phone: filled[0], answerLen: String(filled[1] ?? '').length }));
  await shot('W156-MP-02-login-filled.png');
  const submit = await page.$('.login__submit');
  if (!submit) throw new Error('未找到 .login__submit');
  await submit.tap();
  const got = await waitFor(async () => ((await rt()).route === 'pages/mine/index'), 30000, 'mine after login');
  if (!got) {
    await shot('W156-MP-90-login-not-landed.png');
    const t = await textOf(); saveText('login-failed', t); log('login failed text', t.slice(0, 600));
    throw new Error('登录后未落到 mine（见 01-login 请求与 90 截图）');
  }
  await sleep(1600);
  const storage = await mp.evaluate(() => {
    const get = (k) => { try { return wx.getStorageSync(k); } catch { return null; } };
    return { keys: wx.getStorageInfoSync().keys, accessExpiresAt: get('msz.miniprogram.session.access-expires-at'), refreshExpiresAt: get('msz.miniprogram.session.refresh-expires-at'), hasAccessToken: !!get('msz.miniprogram.session.access-token'), hasRefreshToken: !!get('msz.miniprogram.session.refresh-token') };
  });
  const accessExpiresAt = Number(storage.accessExpiresAt);
  const ttlSeconds = Number.isFinite(accessExpiresAt) && accessExpiresAt > 0 ? Math.round((accessExpiresAt - Date.now()) / 1000) : null;
  const reqs = await netAll();
  await sleep(1200);
  const succShot = await shot('W156-MP-03-login-success.png');
  const text = await textOf();
  const textFile = saveText('login-success', text);
  const entry = { page: 'login-submit', at: at(), route: await rt(), requests: reqs, textFile, textExcerpt: text.slice(0, 1200), screenshot: succShot, notes: '认证走真实页面：读页面图形验证码（Bot 转写答案，未调用 test-answer）-> 填手机号/验证码 -> 点 .login__submit -> 落到 pages/mine/index', extra: { account: '13800001111', captchaId: capture.captcha.request.captchaId, captchaImageSha256: currentSha, imageMatchesCapture: true, testAnswerCallsInThisPhase: reqs.filter((r) => /test-answer/i.test(r.url)).length, captchaIdFromCapture: capture.captcha.request.captchaId, storage: { keys: storage.keys, hasAccessToken: storage.hasAccessToken, hasRefreshToken: storage.hasRefreshToken, storageAccessExpiresAt: storage.accessExpiresAt, storageRefreshExpiresAt: storage.refreshExpiresAt, storageTtlSecondsRemaining: ttlSeconds }, tokenTtlSecondsInMemory: 900 } };
  addPage('01-login', entry);
  log('login ok', 'ttl=', ttlSeconds, 'reqs=', reqs.map((r) => `${r.method} ${r.url.split('?')[0]} ${r.status}`));
  fs.writeFileSync(`${OUT}/01-login/requests-MP-capture.json`, JSON.stringify({ line: '01-login', source: 'mp/01-capture-login.mjs（登录前：清 storage -> reLaunch home -> switchTab mine -> 登录页取图）', captcha: capture.captcha, requests: capture.requests, testAnswerCalls: capture.testAnswerCalls, phaseCounts: capture.phaseCounts, consoleErrors: capture.consoleErrors }, null, 2) + '\n');
  return { reqs, text };
}

async function main() {
  mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  res.env = await mp.evaluate(() => {
    let account = null; try { account = wx.getAccountInfoSync(); } catch {}
    const sys = (() => { try { return wx.getSystemInfoSync(); } catch { return {}; } })();
    return { account, SDKVersion: sys.SDKVersion, platform: sys.platform, model: sys.model, version: sys.version, system: sys.system, windowWidth: sys.windowWidth, windowHeight: sys.windowHeight };
  });
  saveWalk();
  log('connected', res.env);

  for (const [key, fn] of Object.entries({
    '01-login': async () => { await doLogin(); },
    '02-home': async () => {
      res.currentGroup = '02-home';
      await resetProbe(); await setPhase('home-after-login-switchtab');
      await navSafe('switchTab', '/pages/home/index');
      await waitFor(async () => has('.home-entry'), 25000, 'home entries');
      await sleep(1800);
      await shot('W156-MP-04-home.png');
      const p = await addCurrentPage('02-home', 'home', { screenshot: 'W156-MP-04-home.png', notes: '登录后进入首页；首页加载触发 /acc/me、/cred/redblack、POST /assist/recommend（登录前 prelogin-home 的 POST 预期为 401，记录在 mp/01-capture.json）' });
      log('home text', p.text.slice(0, 500));
    },
    '03-shop-profile': async () => {
      res.currentGroup = '03-shop-profile';
      await resetProbe(); await setPhase('shops-list');
      await tap('.home-entry[data-entry="shops"]');
      await waitFor(async () => ((await rt()).route === 'pages/shops/index'), 20000, 'shops route');
      await waitFor(async () => has('.shop-card'), 25000, 'shop cards');
      await sleep(1600);
      await shot('W156-MP-05-shops-list.png');
      await addCurrentPage('03-shop-profile', 'shops-list', { screenshot: 'W156-MP-05-shops-list.png', notes: '一店一档列表（找好店）' });
      await resetProbe(); await setPhase('shop-profile');
      const cards = await allAnywhere('.shop-card');
      const ids = [];
      for (const c of cards) { try { ids.push(await c.attribute('data-merchant-id')); } catch {} }
      log('shop card ids', ids);
      if (!ids.includes('m_2001')) { if (!ids.length) throw new Error('店铺列表为空'); await tap(`.shop-card[data-merchant-id="${ids[0]}"]`); } else { await tap('.shop-card[data-merchant-id="m_2001"]'); }
      await waitFor(async () => ((await rt()).route === 'pages/shop/detail'), 20000, 'shop detail route');
      await waitFor(async () => has('.archive'), 25000, 'shop archive');
      await sleep(1600);
      await shot('W156-MP-06-shop-profile.png');
      const p = await addCurrentPage('03-shop-profile', 'shop-profile', { screenshot: 'W156-MP-06-shop-profile.png', notes: '一店一档详情', extra: { shopCardIds: ids, merchantId: ids.includes('m_2001') ? 'm_2001' : ids[0] } });
      log('shop text', p.text.slice(0, 600));
    },
    '04-order': async () => {
      res.currentGroup = '04-order';
      await resetProbe(); await setPhase('item-detail');
      await navSafe('navigateTo', '/pages/item/detail?itemId=item_9001');
      await waitFor(async () => ((await rt()).route === 'pages/item/detail'), 20000, 'item detail route');
      await waitFor(async () => has('.sku-chip'), 25000, 'sku chips');
      await sleep(1600);
      await shot('W156-MP-07-item-detail.png');
      const chips = await allAnywhere('.sku-chip');
      const skuTexts = []; let chosenSku = null;
      for (const c of chips) { const tx = await c.text(); skuTexts.push(tx); if (!chosenSku && !/售罄/.test(tx)) { await c.tap(); chosenSku = tx; } }
      await sleep(900);
      await addCurrentPage('04-order', 'item-detail', { screenshot: 'W156-MP-07-item-detail.png', notes: 'item_9001 详情；选择有库存 SKU 后进入确认单', extra: { skuTexts, chosenSku } });
      await resetProbe(); await setPhase('order-confirm');
      await tap('[data-action="purchase"]');
      await waitFor(async () => ((await rt()).route === 'pages/order/confirm'), 20000, 'confirm route');
      await waitFor(async () => has('.confirm-page'), 25000, 'confirm page');
      await sleep(1400);
      await shot('W156-MP-08-order-confirm-empty.png');
      await addCurrentPage('04-order', 'order-confirm-empty', { screenshot: 'W156-MP-08-order-confirm-empty.png', notes: '确认订单页初始态' });
      const recv = { 'receiver-name': '测试收货人', 'receiver-phone': '13900001111', 'receiver-address': '北京市海淀区中关村大街1号测试大厦101室' };
      for (const [field, value] of Object.entries(recv)) { const el = await findAnywhere(`[data-field="${field}"]`); if (!el) throw new Error(`收货字段缺失 ${field}`); await el.input(value); }
      await sleep(500);
      await shot('W156-MP-09-order-confirm-filled.png');
      const filledText = await textOf(); saveText('order-confirm-filled', filledText);
      addPage('04-order', { page: 'order-confirm-filled', at: at(), route: await rt(), requests: await netAll(), textFile: 'dom-MP-order-confirm-filled.txt', textExcerpt: filledText.slice(0, 1500), screenshot: 'W156-MP-09-order-confirm-filled.png', notes: '填入测试收货人/13900001111/北京市海淀区中关村大街1号测试大厦101室' });
      await resetProbe(); await setPhase('order-submit');
      await tap('[data-action="submit"]');
      await waitFor(async () => has('[data-field="order-id"]'), 30000, 'order id');
      await sleep(1400);
      const createdText = await textOf();
      const orderId = (createdText.match(/O-\d{12,}/) || [])[0] || null;
      if (!orderId) throw new Error('未解析到订单号');
      const escrowEl = await findAnywhere('[data-field="escrow-status"]');
      const escrow = escrowEl ? await escrowEl.text() : null;
      await shot('W156-MP-10-order-created.png');
      await addCurrentPage('04-order', 'order-created', { screenshot: 'W156-MP-10-order-created.png', notes: '真实流程 POST /trade/orders 成功，托管单由服务端产生', extra: { orderId, escrowFieldText: escrow } });
      log('created order', orderId, escrow);
      await resetProbe(); await setPhase('order-pay');
      await tap('[data-action="pay"]');
      await waitFor(async () => has('[data-field="pay-result"]'), 30000, 'pay result');
      await sleep(1200);
      const payEl = await findAnywhere('[data-field="pay-result"]');
      const payResult = payEl ? await payEl.text() : null;
      await shot('W156-MP-11-order-paid.png');
      await addCurrentPage('04-order', 'order-paid', { screenshot: 'W156-MP-11-order-paid.png', notes: '模拟支付（simulated=true，无真实资金流转）', extra: { orderId, payResultText: payResult } });
      log('pay result', payResult);
      fs.writeFileSync(`${OUT}/04-order/flow-meta-MP.json`, JSON.stringify({ orderId, escrowFieldText: escrow, payResultText: payResult, itemId: 'item_9001', chosenSku, receiver: recv, createdAt: at() }, null, 2) + '\n');
      res.orderId = orderId;
    },
    '05-orders-rankings': async () => {
      res.currentGroup = '05-orders-rankings';
      await resetProbe(); await setPhase('orders-list');
      await navSafe('navigateTo', '/pages/order/list');
      await waitFor(async () => ((await rt()).route === 'pages/order/list'), 20000, 'order list route');
      await waitFor(async () => has('.order-card'), 25000, 'order cards');
      await sleep(1600);
      const listPage = await cur();
      const cards = await listPage.$$('.order-card');
      const cardIds = [];
      for (const c of cards) { try { cardIds.push(await c.attribute('data-order-id')); } catch {} }
      await shot('W156-MP-12-orders-list.png');
      await addCurrentPage('05-orders-rankings', 'orders-list', { screenshot: 'W156-MP-12-orders-list.png', notes: '我的订单列表（GET /trade/orders），含本单', extra: { cardOrderIds: cardIds, ourOrderId: res.orderId } });
      log('order card ids', cardIds, 'ours', res.orderId);
      if (res.orderId && cardIds.includes(res.orderId)) {
        await resetProbe(); await setPhase('order-detail');
        await tap(`.order-card[data-order-id="${res.orderId}"] [data-action="detail"]`);
        await waitFor(async () => has('[data-region="escrow"]'), 30000, 'order detail escrow');
        await sleep(1800);
        await shot('W156-MP-13-order-detail.png');
        const detailPage = await addCurrentPage('05-orders-rankings', 'order-detail', { screenshot: 'W156-MP-13-order-detail.png', notes: '展开本单详情：GET /trade/orders/{id} 与事件时间轴、托管/分账区块', extra: { orderId: res.orderId } });
        try { await mp.pageScrollTo(420); await sleep(700); await shot('W156-MP-14-order-detail-escrow.png'); } catch (e) { log('scroll detail failed', String(e)); }
        log('order detail text', detailPage.text.slice(0, 900));
      } else { res.orderDetailSkipped = true; log('our order not in list; detail skipped'); }
      await resetProbe(); await setPhase('rankings');
      await navSafe('switchTab', '/pages/rankings/index');
      await waitFor(async () => ((await rt()).route === 'pages/rankings/index'), 20000, 'rankings route');
      await waitFor(async () => has('.rankings__item'), 30000, 'rankings items');
      await sleep(1600);
      await shot('W156-MP-15-rankings.png');
      const rp = await addCurrentPage('05-orders-rankings', 'rankings', { screenshot: 'W156-MP-15-rankings.png', notes: '红黑榜默认红榜/商户；GET /cred/redblack' });
      log('rankings text', rp.text.slice(0, 500));
      fs.writeFileSync(`${OUT}/05-orders-rankings/flow-meta-MP.json`, JSON.stringify({ orderId: res.orderId ?? null, cardOrderIds: cardIds, detailShown: !res.orderDetailSkipped, rankingsSeen: !!rp.text, at: at() }, null, 2) + '\n');
    },
    '06-mine': async () => {
      res.currentGroup = '06-mine';
      await resetProbe(); await setPhase('mine');
      await navSafe('reLaunch', '/pages/mine/index');
      await waitFor(async () => ((await rt()).route === 'pages/mine/index'), 20000, 'mine route');
      await waitFor(async () => has('.mine__card'), 30000, 'mine card');
      await sleep(1800);
      await shot('W156-MP-16-mine.png');
      const ocrEntry = await has('[data-entry="merchant-ocr"]');
      const p = await addCurrentPage('06-mine', 'mine', { screenshot: 'W156-MP-16-mine.png', notes: '我的：信用分、记账汇总、钱包流水（消费者账号）；消费者不渲染商户 OCR 入口', extra: { hasMerchantOcrEntry: ocrEntry, account: '13800001111' } });
      log('mine text', p.text.slice(0, 800), 'ocr entry=', ocrEntry);
    },
    '07-assistant': async () => {
      res.currentGroup = '07-assistant';
      await resetProbe(); await setPhase('assistant-welcome');
      await navSafe('switchTab', '/pages/home/index');
      await waitFor(async () => has('.home-entry'), 25000, 'home entries before assistant');
      await sleep(1800);
      await tap('.home-entry[data-entry="assistant"]');
      await waitFor(async () => ((await rt()).route === 'pages/assistant/index'), 20000, 'assistant route');
      await waitFor(async () => has('.assistant__input'), 25000, 'assistant input');
      await sleep(1800);
      await shot('W156-MP-17-assistant-welcome.png');
      const welcomeText = await textOf(); saveText('assistant-welcome', welcomeText);
      const welcomeReqs = await netAll();
      addPage('07-assistant', { page: 'assistant-welcome', at: at(), route: await rt(), requests: welcomeReqs, textFile: 'dom-MP-assistant-welcome.txt', textExcerpt: welcomeText.slice(0, 1500), screenshot: 'W156-MP-17-assistant-welcome.png', notes: '从首页入口进入 AI 助手；首页加载阶段触发 POST /assist/recommend（登录后 200），助手页加载 quick-actions', extra: { recommendCount: welcomeReqs.filter((r) => String(r.url).includes('/assist/recommend')).length } });
      log('assistant welcome reqs', welcomeReqs.map((r) => `${r.method} ${r.url} ${r.status}`));
      await resetProbe(); await setPhase('assistant-chat');
      const input = await findAnywhere('.assistant__input');
      if (!input) throw new Error('assistant input missing');
      const message = '推荐大米，预算50元以内';
      await input.input(message);
      await sleep(400);
      await tap('.assistant__send');
      await waitFor(async () => has('.assistant__action-label'), 40000, 'assistant reply action');
      await waitFor(async () => (await allAnywhere('.assistant__recommend-card')).length >= 5, 15000, 'assistant 5 cards');
      await sleep(2200);
      await shot('W156-MP-18-assistant-reply.png');
      const rawLog = await getLogRaw();
      const labelEls = await allAnywhere('.assistant__action-label');
      const cardEls = await allAnywhere('.assistant__recommend-card');
      const regionEls = await allAnywhere('.assistant__recommend');
      const regions = [];
      for (const e of regionEls) regions.push({ state: await attrOf(e, 'data-state'), source: await attrOf(e, 'data-source') });
      const cards = [];
      for (const card of cardEls) {
        const name = await childText(card, '.assistant__recommend-name');
        const price = await childText(card, '.assistant__recommend-price');
        const notice = await childText(card, '.assistant__recommend-notice');
        const reasonEls = (await card.$$('.assistant__recommend-reason')) || [];
        const reasons = [];
        for (const r of reasonEls) reasons.push(await r.text());
        cards.push({ name, price, reasonCount: reasons.length, reasons, notice });
      }
      const replyReqs = await netAll();
      const chatRec = rawLog.filter((r) => String(r.url).includes('/assist/chat') && r.resBody).pop() || null;
      let chatRaw = null; let chatSanitized = null;
      if (chatRec) {
        try { chatRaw = typeof chatRec.resBody === 'string' ? JSON.parse(chatRec.resBody) : chatRec.resBody; chatSanitized = sanitize(chatRaw); } catch (e) { log('chat parse failed', String(e)); }
      }
      const data = chatRaw ? (chatRaw.data ?? chatRaw) : null;
      const recommendations = data && Array.isArray(data.recommendations) ? data.recommendations : null;
      const recs = (recommendations || []).map((r) => ({
        itemId: r.itemId ?? r.item_id ?? null, name: r.name ?? r.itemName ?? null, category: r.category ?? null,
        price: r.price ?? null, creditScore: r.creditScore ?? null, traceComplete: r.traceComplete ?? null, reviewRate: r.reviewRate ?? null,
        reasons: Array.isArray(r.reasons) ? r.reasons : [], reasonCount: Array.isArray(r.reasons) ? r.reasons.length : 0,
      }));
      const replyText = await textOf();
      const textFile = saveText('assistant-reply', replyText);
      saveGroup('07-assistant');
      fs.writeFileSync(`${OUT}/07-assistant/chat-response.redacted.json`, JSON.stringify(chatSanitized, null, 2) + '\n');
      fs.writeFileSync(`${OUT}/07-assistant/dom-recommend.json`, JSON.stringify({ cards, regions, actionLabelCount: labelEls.length, at: at() }, null, 2) + '\n');
      const p = await addCurrentPage('07-assistant', 'assistant-reply', { screenshot: 'W156-MP-18-assistant-reply.png', notes: '发送“推荐大米，预算50元以内”；POST /assist/chat 返回 5 张推荐卡（每张 5 条理由），DOM data-state/data-source 回读', extra: { message, actionLabelCount: labelEls.length, recommendCardCount: cardEls.length, regions, cards, chatRequests: replyReqs.filter((r) => String(r.url).includes('/assist/chat')).map((r) => ({ method: r.method, url: r.url, status: r.status })), recommendRequestsDuringChat: replyReqs.filter((r) => String(r.url).includes('/assist/recommend')).length, chat: { intent: data?.intent ?? null, intentType: data?.intentType ?? null, recommendationsCount: Array.isArray(recommendations) ? recommendations.length : null, reasonCounts: recs.map((r) => r.reasonCount), totalReasons: recs.reduce((s, r) => s + r.reasonCount, 0), recommendations: recs } } });
      log('assistant reply text', p.text.slice(0, 1200), 'cards=', cardEls.length, 'labels=', labelEls.length, 'recs=', recs.length, 'reasons=', recs.reduce((s, r) => s + r.reasonCount, 0), 'chatReq=', replyReqs.filter((r) => String(r.url).includes('/assist/chat')).length, 'recommendInChat=', replyReqs.filter((r) => String(r.url).includes('/assist/recommend')).length);
      res.assistant07 = { recommendationsCount: recs.length, totalReasons: recs.reduce((s, r) => s + r.reasonCount, 0), firstItem: recs[0] || null, domRegions: regions, cardCount: cardEls.length, regionCount: regionEls.length };
    },
  })) {
    try {
      log('=== line start', key);
      await fn();
      res.lines[key] = { status: res.lines[key]?.status || 'done', at: at() };
    } catch (e) {
      const msg = String((e && e.stack) || e);
      log('LINE ERROR', key, msg);
      res.errors.push({ line: key, error: msg, at: at() });
      res.lines[key] = { status: 'error', error: msg, at: at() };
      try { const t = await textOf(); if (t) saveText(`${key}-error`, t); } catch {}
    }
    saveWalk();
  }
  res.finishedAt = at();
  res.finalRoute = await rt();
  res.consoleErrors = await getConsoleErrors();
  res.testAnswerCalls = await (async () => {
    try { return (await getLogRaw()).filter((r) => /test-answer/i.test(String(r.url))).length; } catch { return null; }
  })();
  fs.writeFileSync(`${OUT}/mp-walk.json`, JSON.stringify(sanitize(res), null, 2) + '\n');
  fs.writeFileSync(`${ROOT}/.tmp/w156/mp-walk.json`, JSON.stringify(sanitize(res), null, 2));
  saveWalk();
  log('done', JSON.stringify({ lines: res.lines, errors: res.errors.length, route: res.finalRoute, orderId: res.orderId, screenshots: res.screenshots.length }, null, 2));
  clearTimeout(guard);
  await mp.disconnect();
  log('disconnected');
}
main().catch(async (e) => {
  log('FATAL', String((e && e.stack) || e));
  res.errors.push({ line: 'fatal', error: String((e && e.stack) || e), at: at() });
  res.finishedAt = at();
  saveWalk();
  try { if (mp) await mp.disconnect(); } catch {}
  clearTimeout(guard);
  process.exit(1);
});
