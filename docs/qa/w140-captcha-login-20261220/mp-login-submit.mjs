// W141 微信开发者工具 01 登录第二步：用执行 Bot 从页面实际渲染 PNG 读出的验证码手工提交。
// 答案只来自命令行参数（人工读取后传入），不调用 test-answer，不读取任何服务端答案。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';

const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/w140-captcha-login-20261220`;
const SHOTS = `${ROOT}/成果/03-测试截图`;
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const arg = (name, dflt = null) => process.argv.find((x) => x.startsWith(`--${name}=`))?.slice(name.length + 3) || dflt;
const answer = arg('answer');
const tag = arg('tag', 'MP');
const prefix = arg('prefix', 'mp');
const expectRoute = arg('expect', 'pages/home/index');
const account = '13800001111';
if (!answer) throw new Error('status=BLOCKED 需要 --answer=<人工从页面图读出的验证码>');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const logLines = [];
const log = (...a) => {
  const s = `${at()} ${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}`;
  logLines.push(s); console.log(s);
};
const res = {
  task: 'W141 微信开发者工具 01 登录 - 手工验证码 verify/login 与落地',
  tag, startedAt: at(), account, expectedRoute: expectRoute,
  answerSource: '执行 Bot 从页面实际渲染 PNG 的主色分离 ASCII 位图目视转写，并从命令行手工传入',
  answerFromTestAnswer: false,
  client: 'wechat-devtools + miniprogram-automator', automatorEndpoint: 'ws://127.0.0.1:9420',
};
const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const sleepUntil = async (fn, ms, label) => {
  const start = Date.now(); let last = null;
  while (Date.now() - start < ms) {
    try { const v = await fn(); if (v) return v; last = null; } catch (e) { last = String((e && e.message) || e); }
    await sleep(300);
  }
  throw new Error(`timeout ${label}${last ? ' ' + last : ''}`);
};
const currentInfo = async () => mp.evaluate(() => {
  const ps = getCurrentPages();
  return { route: ps.length ? ps[ps.length - 1].route : null, stack: ps.map((p) => p.route) };
});
const textNow = async () => {
  try {
    const p = await mp.currentPage();
    const el = await p.$('*');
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
async function ensureProbe() {
  return mp.evaluate(() => {
    if (!globalThis.__w141Orig) globalThis.__w141Orig = { request: wx.request, uploadFile: wx.uploadFile };
    if (!globalThis.__w141Log) globalThis.__w141Log = [];
    if (globalThis.__w141Installed) return true;
    const origReq = globalThis.__w141Orig.request;
    wx.request = function (opts) {
      const header = {};
      for (const [k, v] of Object.entries(opts.header || {})) header[k] = /authorization|token/i.test(k) ? '[REDACTED]' : v;
      const rec = { kind: 'request', method: (opts.method || 'GET').toUpperCase(), url: String(opts.url || ''), header, data: opts.data === undefined ? null : opts.data, startedAt: Date.now(), status: null, ok: null, resBody: null, fail: null, ms: null, phase: globalThis.__w141Phase || null };
      globalThis.__w141Log.push(rec);
      const done = (which, x) => {
        rec.ms = Date.now() - rec.startedAt; rec.which = which;
        if (which === 'success') { rec.status = x.statusCode; rec.ok = x.statusCode >= 200 && x.statusCode < 300; rec.resBody = x.data === undefined ? null : x.data; }
        else rec.fail = x && (x.errMsg || String(x));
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
      const done = (which, x) => {
        rec.ms = Date.now() - rec.startedAt; rec.which = which;
        if (which === 'success') { rec.status = x.statusCode; rec.ok = x.statusCode >= 200 && x.statusCode < 300; rec.resBody = x.data === undefined ? null : x.data; }
        else rec.fail = x && (x.errMsg || String(x));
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
const rawLog = async () => mp.evaluate(() => JSON.parse(JSON.stringify(globalThis.__w141Log || [])));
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

let failure = null;
try {
  res.env = await mp.evaluate(() => {
    let account = null; try { account = wx.getAccountInfoSync(); } catch {}
    const sys = (() => { try { return wx.getSystemInfoSync(); } catch { return {}; } })();
    return { account, SDKVersion: sys.SDKVersion, platform: sys.platform, model: sys.model, version: sys.version, system: sys.system, windowWidth: sys.windowWidth, windowHeight: sys.windowHeight, pixelRatio: sys.pixelRatio };
  });
  await ensureProbe();
  res.routeBefore = await currentInfo();
  if (res.routeBefore.route !== 'pages/login/index') throw new Error('当前不在登录页: ' + JSON.stringify(res.routeBefore));
  const page = await mp.currentPage();
  const img = await page.$('.login__captcha-image');
  if (!img) throw new Error('当前页没有验证码图片');
  const src = await img.attribute('src');
  const m = /^data:image\/(\w+);base64,(.*)$/s.exec(src || '');
  if (!m) throw new Error('验证码 src 不是 data URL');
  const bytes = Buffer.from(m[2], 'base64');
  const currentSha = sha256(bytes);
  const savedSha = sha256(fs.readFileSync(`${OUT}/${prefix}-captcha-second.original.png`));
  if (currentSha !== savedSha) throw new Error(`当前验证码不是人工读取的第二张: current=${currentSha} saved=${savedSha}`);
  res.currentCaptcha = { bytes: bytes.length, sha256: currentSha, sameAsReadImage: true };
  const inputs = await page.$$('.login__input');
  if (!inputs || inputs.length !== 2) throw new Error('登录输入框数量 ' + (inputs ? inputs.length : 0));
  await mp.evaluate(() => { globalThis.__w141Phase = 'login-submit'; });
  await inputs[0].input(account);
  await inputs[1].input(answer);
  let filled = [];
  try { filled = [await inputs[0].value(), await inputs[1].value()]; } catch {}
  res.manualInput = {
    at: at(), account, codeRead: answer, codeLength: answer.length, filledValuesMask: filled.map((v, i) => i === 0 ? v : v === answer ? answer : '[mismatch]'),
    readMethod: '执行 Bot 从页面实际渲染 PNG 的主色分离 ASCII 位图目视转写',
    readEvidence: `${prefix}-captcha-ascii.txt`, source: '页面实际渲染的 PNG（120×44），非 test-answer，非服务端日志，非其他 Bot',
    testAnswerUsed: false, scriptAutoFilled: false,
    note: '答案由执行 Bot 读出后通过命令行参数传入，脚本仅执行输入动作；未调用 test-answer。'
  };
  fs.writeFileSync(`${OUT}/${prefix}-manual-input.json`, JSON.stringify(res.manualInput, null, 2));
  const textFilled = await textNow();
  fs.writeFileSync(`${OUT}/${prefix}-login-page-filled.txt`, textFilled);
  res.filledScreenshot = await shot(`W140-CAPTCHA-${tag}-05-login-filled.png`);
  const submit = await page.$('.login__submit');
  if (!submit) throw new Error('未找到 .login__submit');
  await submit.tap();
  const verifyRec = await sleepUntil(async () => {
    const list = (await rawLog()).filter((r) => /\/acc\/captcha\/verify/.test(r.url) && r.method === 'POST' && r.phase === 'login-submit' && r.status !== null);
    return list.length ? list[list.length - 1] : null;
  }, 20000, 'verify response');
  res.verify = {
    at: at(), method: verifyRec.method, url: verifyRec.url, status: verifyRec.status, ms: verifyRec.ms,
    code: verifyRec.resBody && verifyRec.resBody.code,
    dataSuccess: verifyRec.resBody && verifyRec.resBody.data && verifyRec.resBody.data.success,
    dataMessage: verifyRec.resBody && verifyRec.resBody.data && verifyRec.resBody.data.message,
    tokenMeta: verifyRec.resBody ? tokenMeta(verifyRec.resBody) : [],
  };
  fs.writeFileSync(`${OUT}/${prefix}-login-verify.redacted.json`, JSON.stringify(sanitize(verifyRec), null, 2));
  if (!(verifyRec.status === 200 && verifyRec.resBody && verifyRec.resBody.code === 0 && verifyRec.resBody.data && verifyRec.resBody.data.success === true)) {
    fs.writeFileSync(`${OUT}/${prefix}-login-failure.txt`, await textNow());
    await shot(`W140-CAPTCHA-${tag}-90-login-verify-failed.png`);
    throw new Error('verify 未通过: ' + JSON.stringify(res.verify));
  }
  const loginRec = await sleepUntil(async () => {
    const list = (await rawLog()).filter((r) => /\/acc\/auth\/miniprogram\/login/.test(r.url) && r.method === 'POST' && r.phase === 'login-submit' && r.status !== null);
    return list.length ? list[list.length - 1] : null;
  }, 15000, 'login response');
  res.login = {
    at: at(), method: loginRec.method, url: loginRec.url, status: loginRec.status, ms: loginRec.ms,
    code: loginRec.resBody && loginRec.resBody.code,
    dataSuccess: loginRec.resBody && loginRec.resBody.data && loginRec.resBody.data.success,
    tokenMeta: loginRec.resBody ? tokenMeta(loginRec.resBody) : [],
  };
  fs.writeFileSync(`${OUT}/${prefix}-login-login.redacted.json`, JSON.stringify(sanitize(loginRec), null, 2));
  await sleepUntil(async () => (await currentInfo()).route === expectRoute, 30000, `landing ${expectRoute}`);
  await sleep(1500);
  res.routeAfter = await currentInfo();
  if ((res.routeAfter.route) !== expectRoute) throw new Error('落地路由不符: ' + JSON.stringify(res.routeAfter));
  res.successScreenshot = await shot(`W140-CAPTCHA-${tag}-07-login-success.png`);
  const textSuccess = await textNow();
  fs.writeFileSync(`${OUT}/${prefix}-login-page-success.txt`, textSuccess);
  res.landing = { at: at(), route: res.routeAfter.route, stack: res.routeAfter.stack, text: textSuccess, screenshot: res.successScreenshot, expectedRoute: expectRoute, matched: true };
  res.storage = await mp.evaluate(() => {
    const get = (k) => { try { return wx.getStorageSync(k); } catch (e) { return null; } };
    return {
      keys: wx.getStorageInfoSync().keys,
      hasAccessToken: !!get('msz.miniprogram.session.access-token'),
      hasRefreshToken: !!get('msz.miniprogram.session.refresh-token'),
      accessExpiresAt: get('msz.miniprogram.session.access-expires-at'),
      refreshExpiresAt: get('msz.miniprogram.session.refresh-expires-at'),
    };
  });
  const accessExpiresAt = Number(res.storage.accessExpiresAt);
  res.storage.ttlSecondsRemaining = Number.isFinite(accessExpiresAt) && accessExpiresAt > 0 ? Math.round((accessExpiresAt - Date.now()) / 1000) : null;
  const logRaw = await rawLog();
  res.requestCount = logRaw.length;
  res.testAnswerCalls = logRaw.filter((r) => /test-answer/i.test(r.url)).length;
  res.testAnswerCallRecords = logRaw.filter((r) => /test-answer/i.test(r.url)).map((r) => ({ url: r.url, method: r.method, status: r.status }));
  res.requests = logRaw.map((r) => ({ ...r, tokenMeta: r.resBody ? tokenMeta(r.resBody) : [] })).map((r) => sanitize(r));
  res.finishedAt = at();
  res.status = 'PASS';
  fs.writeFileSync(`${OUT}/${prefix}-login-phase.json`, JSON.stringify(res, null, 2));
  fs.writeFileSync(`${OUT}/${prefix}-login-phase.txt`, [
    `status=${res.status} at=${res.startedAt}->${res.finishedAt} tag=${tag}`,
    `env platform=${res.env.platform} model=${res.env.model} SDKVersion=${res.env.SDKVersion}`,
    `captchaSha256=${currentSha} bytes=${bytes.length}`,
    `manualInput account=${account} code=${answer} codeSource=page-rendered-PNG-ascii-read`,
    `verify status=${res.verify.status} code=${res.verify.code} data.success=${res.verify.dataSuccess} tokenMeta=${JSON.stringify(res.verify.tokenMeta)}`,
    `login status=${res.login.status} code=${res.login.code} data.success=${res.login.dataSuccess} tokenMeta=${JSON.stringify(res.login.tokenMeta)}`,
    `landing route=${res.routeAfter.route} expected=${expectRoute}`,
    `storage keys=${JSON.stringify(res.storage.keys)} hasAccessToken=${res.storage.hasAccessToken} hasRefreshToken=${res.storage.hasRefreshToken} ttlSecondsRemaining=${res.storage.ttlSecondsRemaining}`,
    `testAnswerCalls=${res.testAnswerCalls}`,
    'requests:',
    ...res.requests.map((r, i) => `  #${i + 1} [${r.phase || '-'}] ${r.method} ${r.url} ${r.status ?? r.fail ?? ''} ${r.ms ?? ''}ms`),
  ].join('\n') + '\n');
  console.log(JSON.stringify({
    status: res.status, verify: res.verify, login: { ...res.login, tokenMeta: res.login.tokenMeta }, landing: res.landing,
    storage: res.storage, testAnswerCalls: res.testAnswerCalls, requestCount: res.requestCount,
  }, null, 2));
} catch (e) {
  failure = String((e && e.stack) || e);
  try {
    res.status = 'FAIL';
    res.error = failure;
    res.routeAtFailure = await currentInfo().catch(() => null);
    fs.writeFileSync(`${OUT}/${prefix}-login-page-failure.txt`, await textNow());
    const logRaw = await rawLog().catch(() => []);
    res.testAnswerCalls = logRaw.filter((r) => /test-answer/i.test(r.url)).length;
    res.requests = logRaw.map((r) => ({ ...r, tokenMeta: r.resBody ? tokenMeta(r.resBody) : [] })).map((r) => sanitize(r));
    fs.writeFileSync(`${OUT}/${prefix}-login-phase.json`, JSON.stringify(res, null, 2));
    await shot(`W140-CAPTCHA-${tag}-90-login-failed.png`).catch(() => {});
  } catch {}
  throw e;
} finally {
  try { await mp.disconnect(); } catch {}
}
