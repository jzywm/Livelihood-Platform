// W156 8.3b 容器内走查 · 微信开发者工具（automator）：用 Bot 读图答案登录后走 02–07 六条主线。
// 认证走真实页面：填手机号+验证码 -> .login__submit；不调用 test-answer；不关验证码/鉴权。
// API 全部指向容器网关 18081（由独立构建 .tmp/w156/mp-18081 保证）；证据写入 walk/<group>/。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';

const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/resume-mp-04b`;
const SHOTS = `${ROOT}/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/shots`;
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const LOG = `${ROOT}/.tmp/w156/mp-04-resume.log`;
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
const capture = JSON.parse(fs.readFileSync(`${ROOT}/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/mp/01-capture.json`, 'utf8'));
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


async function main() {
  mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  log('resume-04 start route', await rt());
  await resetProbe(); await setPhase('item-detail');
  await navSafe('navigateTo', '/pages/item/detail?itemId=item_9001');
  await waitFor(async () => ((await rt()).route === 'pages/item/detail'), 20000, 'item detail route');
  await waitFor(async () => has('.sku-chip'), 25000, 'sku chips');
  await sleep(1500);
  const chips = await allAnywhere('.sku-chip');
  const skuTexts = []; let chosenSku = null;
  for (const c of chips) { const tx = await c.text(); skuTexts.push(tx); if (!chosenSku && !/售罄/.test(tx)) { await c.tap(); chosenSku = tx; } }
  await sleep(900);
  await resetProbe(); await setPhase('order-confirm');
  await tap('[data-action="purchase"]');
  await waitFor(async () => ((await rt()).route === 'pages/order/confirm'), 20000, 'confirm route');
  await waitFor(async () => has('.confirm-page'), 25000, 'confirm page');
  await sleep(1400);
  const recv = { 'receiver-name': '测试收货人', 'receiver-phone': '13900001111', 'receiver-address': '北京市海淀区中关村大街1号测试大厦101室' };
  for (const [field, value] of Object.entries(recv)) { const el = await findAnywhere(`[data-field="${field}"]`); if (!el) throw new Error(`收货字段缺失 ${field}`); await el.input(value); }
  await sleep(500);
  await resetProbe(); await setPhase('order-submit');
  const t0 = Date.now();
  await tap('[data-action="submit"]');
  await sleep(32000);
  const reqs = await netAll();
  const text = await textOf();
  const route = await rt();
  const summary = reqs.map((r) => `${r.method} ${r.url} status=${r.status} ok=${r.ok} fail=${r.fail} ms=${r.ms}`);
  fs.writeFileSync(`${OUT}/requests-04-submit.json`, JSON.stringify({ at: at(), route, phase: 'order-submit', requests: reqs, summary, domText: text }, null, 2) + '\n');
  fs.writeFileSync(`${OUT}/dom-04-submit.txt`, text);
  const shotFile = await shot('W160-MP-04b-submit-result.png');
  console.log(JSON.stringify({ route, ms: Date.now() - t0, summary, shotFile, textHead: text.slice(0, 300) }, null, 2));
  await mp.disconnect();
}
main().catch((e) => { console.error('FAILED', String((e && e.stack) || e)); process.exit(1); });
