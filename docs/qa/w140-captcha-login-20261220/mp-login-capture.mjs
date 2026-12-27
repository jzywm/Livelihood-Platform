// W141 微信开发者工具 01 登录第一步：进入登录页，确认图形验证码图片，点「换一张」，保存两张页面图。
// 不调用 test-answer；不自动填写；答案由执行 Bot 从页面实际渲染的 PNG 读取后通过命令行传入下一步。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/w140-captcha-login-20261220`;
const SHOTS = `${ROOT}/成果/03-测试截图`;
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const entry = process.argv.includes('--entry=mine') ? 'mine' : 'direct';
const tag = process.argv.find((x) => x.startsWith('--tag='))?.slice('--tag='.length) || (entry === 'direct' ? 'MP' : 'MP-W138ENTRY');
const prefix = process.argv.find((x) => x.startsWith('--prefix='))?.slice('--prefix='.length) || 'mp';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const logLines = [];
const log = (...a) => {
  const s = `${at()} ${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}`;
  logLines.push(s);
  console.log(s);
};
const res = {
  task: 'W141 微信开发者工具 01 登录 - 图形验证码与换一张',
  entry,
  tag,
  startedAt: at(),
  client: 'wechat-devtools + miniprogram-automator',
  automatorEndpoint: 'ws://127.0.0.1:9420',
};
const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const waitFor = async (fn, ms, label) => {
  const start = Date.now();
  let last;
  while (Date.now() - start < ms) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = String(e); }
    await sleep(400);
  }
  throw new Error(`timeout: ${label} ${last || ''}`);
};
const pageOfRoute = async () => {
  const ps = await mp.pageStack();
  return ps.length ? ps[ps.length - 1] : await mp.currentPage();
};
const getPage = async () => {
  const r = await mp.evaluate(() => {
    const ps = getCurrentPages();
    return ps.length ? { route: ps[ps.length - 1].route, stack: ps.map((p) => p.route) } : { route: null, stack: [] };
  });
  return r;
};
const textNow = async () => {
  try {
    const page = await pageOfRoute();
    const el = await page.$('*');
    return el ? await el.text() : '';
  } catch { return ''; }
};
const shot = async (name) => {
  const file = `${SHOTS}/${name}`;
  for (let i = 1; i <= 4; i++) {
    try {
      await mp.screenshot({ path: file });
      await sleep(300);
      res.screenshots = res.screenshots || [];
      res.screenshots.push({ file, bytes: fs.statSync(file).size, at: at(), attempt: i });
      log('screenshot', name, fs.statSync(file).size, 'attempt', i);
      return file;
    } catch (e) {
      log('screenshot failed', name, i, String((e && e.message) || e).split('\n')[0]);
      await sleep(2000);
    }
  }
  throw new Error('screenshot failed: ' + name);
};

async function installProbe() {
  return mp.evaluate(() => {
    if (!globalThis.__w141Orig) globalThis.__w141Orig = { request: wx.request, uploadFile: wx.uploadFile };
    if (!globalThis.__w141Log) globalThis.__w141Log = [];
    if (globalThis.__w141Installed) return true;
    const origReq = globalThis.__w141Orig.request;
    wx.request = function (opts) {
      const header = {};
      for (const [k, v] of Object.entries(opts.header || {})) header[k] = /authorization|token/i.test(k) ? '[REDACTED]' : v;
      const rec = {
        kind: 'request', method: (opts.method || 'GET').toUpperCase(), url: String(opts.url || ''),
        header, data: opts.data === undefined ? null : opts.data, startedAt: Date.now(), status: null, ok: null, resBody: null, fail: null, ms: null, phase: globalThis.__w141Phase || null,
      };
      globalThis.__w141Log.push(rec);
      const done = (which, arg) => {
        rec.ms = Date.now() - rec.startedAt;
        rec.which = which;
        if (which === 'success') {
          rec.status = arg.statusCode;
          rec.ok = arg.statusCode >= 200 && arg.statusCode < 300;
          rec.resBody = arg.data === undefined ? null : arg.data;
        } else rec.fail = arg && (arg.errMsg || String(arg));
      };
      return origReq.call(wx, Object.assign({}, opts, {
        success: (a) => { done('success', a); if (opts.success) opts.success(a); },
        fail: (a) => { done('fail', a); if (opts.fail) opts.fail(a); },
      }));
    };
    const origUp = globalThis.__w141Orig.uploadFile;
    wx.uploadFile = function (opts) {
      const rec = { kind: 'uploadFile', method: 'POST', url: String(opts.url || ''), filePath: String(opts.filePath || ''), name: opts.name || null, formData: opts.formData || null, startedAt: Date.now(), status: null, ok: null, resBody: null, fail: null, ms: null, phase: globalThis.__w141Phase || null };
      globalThis.__w141Log.push(rec);
      const done = (which, arg) => {
        rec.ms = Date.now() - rec.startedAt;
        rec.which = which;
        if (which === 'success') {
          rec.status = arg.statusCode; rec.ok = arg.statusCode >= 200 && arg.statusCode < 300;
          rec.resBody = arg.data === undefined ? null : arg.data;
        } else rec.fail = arg && (arg.errMsg || String(arg));
      };
      return origUp.call(wx, Object.assign({}, opts, {
        success: (a) => { done('success', a); if (opts.success) opts.success(a); },
        fail: (a) => { done('fail', a); if (opts.fail) opts.fail(a); },
      }));
    };
    globalThis.__w141Installed = true;
    return true;
  });
}
function sanitize(v, key = '') {
  if (Array.isArray(v)) return v.map((x) => sanitize(x));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, val] of Object.entries(v)) {
      if (/^(access.?token|refresh.?token|verify.?token|token|authorization|captchaToken|password|secret|api.?key|session.?key)$/i.test(k) && typeof val === 'string') o[k] = `[REDACTED:length=${val.length}]`;
      else if (/^header$/i.test(k)) o[k] = Object.fromEntries(Object.entries(val || {}).map(([hk, hv]) => [/authorization|token/i.test(hk) ? hk : hk, /authorization|token/i.test(hk) ? `REDACTED:length=${String(hv).length}` : hv]));
      else o[k] = sanitize(val, k);
    }
    return o;
  }
  if (typeof v === 'string') return v.replace(/Bearer\s+[A-Za-z0-9._~+\/=-]{10,}/g, 'Bearer [REDACTED]');
  return v;
}
const rawLog = async () => mp.evaluate(() => JSON.parse(JSON.stringify(globalThis.__w141Log || [])));
const tokenMeta = (obj, prefix = '', out = []) => {
  if (Array.isArray(obj)) obj.forEach((v, i) => tokenMeta(v, `${prefix}[${i}]`, out));
  else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (/token|authorization|password|secret/i.test(k)) out.push({ path: p, type: typeof v, present: v !== null && v !== undefined && v !== '', length: typeof v === 'string' ? v.length : null });
      tokenMeta(v, p, out);
    }
  }
  return out;
};
const decodeImage = (src) => {
  const m = /^data:image\/(\w+);base64,(.*)$/s.exec(src || '');
  if (!m) return null;
  const bytes = Buffer.from(m[2], 'base64');
  return { format: m[1], bytes };
};

try {
  res.env = await mp.evaluate(() => {
    let account = null;
    try { account = wx.getAccountInfoSync(); } catch {}
    const sys = (() => { try { return wx.getSystemInfoSync(); } catch { return {}; } })();
    const ps = getCurrentPages();
    return { account, SDKVersion: sys.SDKVersion, platform: sys.platform, model: sys.model, version: sys.version, system: sys.system, windowWidth: sys.windowWidth, windowHeight: sys.windowHeight, pixelRatio: sys.pixelRatio, route: ps.length ? ps[ps.length - 1].route : null, stack: ps.map((p) => p.route) };
  });
  log('connected', { entry, env: { platform: res.env.platform, model: res.env.model, SDKVersion: res.env.SDKVersion, windowWidth: res.env.windowWidth, windowHeight: res.env.windowHeight, pixelRatio: res.env.pixelRatio } });
  await mp.evaluate(() => wx.clearStorageSync());
  await installProbe();
  await mp.evaluate((phase) => { globalThis.__w141Phase = phase; globalThis.__w141Log = []; }, 'captcha-first');
  if (entry === 'mine') {
    await mp.reLaunch('/pages/home/index');
    await sleep(2500);
    await mp.switchTab('/pages/mine/index');
  } else {
    await mp.reLaunch('/pages/login/index');
  }
  await waitFor(async () => (await getPage()).route === 'pages/login/index', 25000, 'login route');
  await sleep(800);
  const firstRec = await waitFor(async () => (await rawLog()).find((r) => /\/acc\/captcha(\?|$)/.test(r.url) && r.method === 'GET' && r.status === 200 && r.resBody && r.resBody.data && r.resBody.data.captchaId), 30000, 'first captcha 200');
  await waitFor(async () => !!(await pageOfRoute()) && !!(await (await pageOfRoute()).$('.login__captcha-image')), 15000, 'captcha image element');
  const page1 = await pageOfRoute();
  const img1 = await page1.$('.login__captcha-image');
  const src1 = await img1.attribute('src');
  if (!src1 || !src1.startsWith('data:image/')) throw new Error('first captcha src is not data URL: ' + String(src1).slice(0, 80));
  const dec1 = decodeImage(src1);
  fs.writeFileSync(`${OUT}/${prefix}-captcha-first.original.png`, dec1.bytes);
  const text1 = await textNow();
  const route1 = await getPage();
  const geo1 = { offset: await img1.offset(), size: await img1.size(), pageWindow: { width: res.env.windowWidth, height: res.env.windowHeight } };
  res.first = {
    at: at(), route: route1, text: text1, textFile: `${prefix}-login-page-first.txt`,
    image: { srcType: 'data-url', format: dec1.format, bytes: dec1.bytes.length, sha256: sha256(dec1.bytes), file: `${prefix}-captcha-first.original.png`, geometry: geo1 },
    captchaId: firstRec.resBody.data.captchaId, imageFromResponseSame: false, requestStartedAt: firstRec.startedAt, expireAt: firstRec.resBody.data.expireAt ?? null, responseTokenMeta: tokenMeta(firstRec.resBody),
  };
  fs.writeFileSync(`${OUT}/${prefix}-login-page-first.txt`, text1);
  res.first.screenshot = await shot(`W140-CAPTCHA-${tag}-01-login-idle.png`);
  // 换一张
  await mp.evaluate(() => { globalThis.__w141Phase = 'captcha-refresh'; });
  const ghost = await page1.$('.login__ghost');
  if (!ghost) throw new Error('换一张按钮不存在');
  await ghost.tap();
  const secondRec = await waitFor(async () => {
    const list = (await rawLog()).filter((r) => /\/acc\/captcha(\?|$)/.test(r.url) && r.method === 'GET' && r.status === 200 && r.phase === 'captcha-refresh' && r.resBody && r.resBody.data && r.resBody.data.captchaId);
    return list.length ? list[list.length - 1] : null;
  }, 30000, 'second captcha 200');
  await sleep(800);
  const page2 = await pageOfRoute();
  let img2 = null;
  for (let i = 0; i < 40; i++) {
    img2 = await page2.$('.login__captcha-image');
    if (img2) {
      const s = await img2.attribute('src');
      if (s && s.startsWith('data:image/') && s !== src1) break;
    }
    await sleep(300);
  }
  const src2 = await img2.attribute('src');
  if (!src2 || !src2.startsWith('data:image/')) throw new Error('second captcha src missing');
  if (src2 === src1) throw new Error('换一张后 src 未变化');
  const dec2 = decodeImage(src2);
  fs.writeFileSync(`${OUT}/${prefix}-captcha-second.original.png`, dec2.bytes);
  const text2 = await textNow();
  const geo2 = { offset: await img2.offset(), size: await img2.size() };
  res.second = {
    at: at(), route: await getPage(), text: text2, textFile: `${prefix}-login-page-second.txt`,
    image: { format: dec2.format, bytes: dec2.bytes.length, sha256: sha256(dec2.bytes), file: `${prefix}-captcha-second.original.png`, geometry: geo2 },
    captchaId: secondRec.resBody.data.captchaId, expireAt: secondRec.resBody.data.expireAt ?? null, responseTokenMeta: tokenMeta(secondRec.resBody),
  };
  fs.writeFileSync(`${OUT}/${prefix}-login-page-second.txt`, text2);
  res.second.screenshot = await shot(`W140-CAPTCHA-${tag}-03-login-refreshed.png`);
  res.changed = { captchaId: res.first.captchaId !== res.second.captchaId, imageSha256: res.first.image.sha256 !== res.second.image.sha256, src: src1 !== src2 };
  // 请求日志：保留原始，仅序列化时脱敏；附 token 字段存在性
  const logRaw = await rawLog();
  res.requests = logRaw.map((r) => {
    const meta = r.resBody ? tokenMeta(r.resBody) : [];
    return { ...r, tokenMeta: meta };
  }).map((r) => sanitize(r));
  res.testAnswerCalls = logRaw.filter((r) => /test-answer/i.test(r.url)).length;
  res.testAnswerCallRecords = logRaw.filter((r) => /test-answer/i.test(r.url)).map((r) => ({ url: r.url, method: r.method, status: r.status }));
  res.finishedAt = at();
  res.firstRequestRaw = undefined;
  fs.writeFileSync(`${OUT}/${prefix}-captcha-phase.json`, JSON.stringify(res, null, 2));
  fs.writeFileSync(`${OUT}/${prefix}-captcha-phase.txt`, [
    `at=${res.startedAt} entry=${entry}`,
    `env platform=${res.env.platform} model=${res.env.model} SDKVersion=${res.env.SDKVersion} window=${res.env.windowWidth}x${res.env.windowHeight} pixelRatio=${res.env.pixelRatio}`,
    `firstCaptchaId=${res.first.captchaId} imageSha256=${res.first.image.sha256} bytes=${res.first.image.bytes} expireAt=${res.first.expireAt}`,
    `secondCaptchaId=${res.second.captchaId} imageSha256=${res.second.image.sha256} bytes=${res.second.image.bytes} expireAt=${res.second.expireAt}`,
    `changed.captchaId=${res.changed.captchaId} changed.imageSha256=${res.changed.imageSha256}`,
    `text1=${text1}`,
    `text2=${text2}`,
    `testAnswerCalls=${res.testAnswerCalls}`,
    'requests:',
    ...res.requests.map((r, i) => `  #${i + 1} ${r.method} ${r.url} ${r.status ?? r.fail ?? ''}`),
  ].join('\n') + '\n');
  console.log(JSON.stringify({
    entry, tag, changed: res.changed, first: { captchaId: res.first.captchaId, image: res.first.image, expireAt: res.first.expireAt },
    second: { captchaId: res.second.captchaId, image: res.second.image, expireAt: res.second.expireAt },
    text1, text2, testAnswerCalls: res.testAnswerCalls,
  }, null, 2));
} finally {
  try { await mp.disconnect(); } catch {}
}
