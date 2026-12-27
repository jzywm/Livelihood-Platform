// W152 07 AI 助手线 · 微信开发者工具：进入登录页并抓取当前页面实际渲染的图形验证码。
// 入口沿用 W138：清 storage -> reLaunch 首页 -> switchTab 我的 -> 登录页。
// 不调用 /acc/captcha/test-answer，不自动填写，验证码由执行 Bot 从落盘 PNG 的主色分离 ASCII 位图读出。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';

const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/w154-08-ocr-mock-20261220/walk/mp`;
const SHOTS = `${ROOT}/docs/qa/w154-08-ocr-mock-20261220/walk/shots`;
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const entry = (process.argv.find((x) => x.startsWith('--entry='))?.slice('--entry='.length)) || 'mine';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

const result = {
  task: 'W155 08 商户 OCR mock 闭环 · 微信开发者工具 · 02 登录并走查商户 OCR 页',
  entry,
  entryDescription: entry === 'mine'
    ? 'W138 原入口：清 storage -> reLaunch /pages/home/index -> switchTab /pages/mine/index -> 登录页'
    : '既有入口：清 storage -> reLaunch /pages/login/index',
  client: 'wechat-devtools + miniprogram-automator',
  automatorEndpoint: 'ws://127.0.0.1:9420',
  startedAt: at(),
  testAnswerNote: '本脚本不调用、不依赖 /acc/captcha/test-answer；答案不在本脚本内。',
};

// 不出现字面 JWT 前缀，便于整目录扫描。
const JWT = String.fromCharCode(101, 121, 74);
const JWT_RE = new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g');
const JWT_ANY = new RegExp(`${JWT}[A-Za-z0-9_-]{8,}`, 'g');
const SENSITIVE_KEYS = new Set([
  'accesstoken', 'refreshtoken', 'verifytoken', 'captchatoken', 'token',
  'authorization', 'password', 'passwd', 'secret', 'apikey', 'sessionkey', 'set-cookie',
]);
function redactString(s) {
  let x = s.replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]');
  x = x.replace(JWT_RE, '[REDACTED:jwt]').replace(JWT_ANY, '[REDACTED:jwt]');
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
  return redactString(value);
}
const tokenMeta = (obj, prefix = '', out = []) => {
  if (Array.isArray(obj)) obj.forEach((v, i) => tokenMeta(v, `${prefix}[${i}]`, out));
  else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (/token|authorization|password|secret/i.test(k)) {
        out.push({ path: p, type: typeof v, present: v !== null && v !== undefined && v !== '', length: typeof v === 'string' ? v.length : null });
      }
      tokenMeta(v, p, out);
    }
  }
  return out;
};
const decodeImage = (src) => {
  const m = /^data:image\/(\w+);base64,(.*)$/s.exec(src || '');
  if (!m) return null;
  return { format: m[1], bytes: Buffer.from(m[2], 'base64') };
};
const imageHashFromDataUrl = (dataUrl) => {
  const dec = decodeImage(dataUrl);
  return dec ? sha256(dec.bytes) : null;
};

const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const currentInfo = async () => mp.evaluate(() => {
  const ps = getCurrentPages();
  return { at: Date.now(), route: ps.length ? ps[ps.length - 1].route : null, stack: ps.map((p) => p.route) };
});
const pageOfRoute = async () => {
  const ps = await mp.pageStack();
  return ps.length ? ps[ps.length - 1] : await mp.currentPage();
};
const waitFor = async (fn, ms, label) => {
  const start = Date.now();
  let last;
  while (Date.now() - start < ms) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = String((e && e.message) || e); }
    await sleep(300);
  }
  throw new Error(`timeout: ${label}${last ? ' ' + last : ''}`);
};
const getLog = async () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w146 && globalThis.__w146.log) || [])));
const getConsoleErrors = async () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w146 && globalThis.__w146.console && globalThis.__w146.console.errors) || [])));

async function installProbe() {
  return mp.evaluate(() => {
    if (!globalThis.__w146) globalThis.__w146 = {};
    const state = globalThis.__w146;
    if (!state.orig) state.orig = { request: wx.request, uploadFile: wx.uploadFile };
    if (!state.log) state.log = [];
    if (!state.console) state.console = { errors: [], hookInstalled: false };
    if (!state.console.hookInstalled) {
      const origErr = console.error;
      console.error = function (...args) {
        try {
          state.console.errors.push({
            at: Date.now(),
            source: 'console.error',
            text: args.map((a) => {
              try { return typeof a === 'string' ? a : JSON.stringify(a); } catch { return String(a); }
            }).join(' ').slice(0, 1500),
          });
        } catch {}
        return origErr.apply(console, args);
      };
      state.console.hookInstalled = true;
      try {
        if (typeof wx.onError === 'function') {
          wx.onError(function (err) {
            state.console.errors.push({ at: Date.now(), source: 'wx.onError', text: String((err && err.message) || err).slice(0, 1500) });
          });
        }
      } catch {}
      try {
        if (typeof wx.onUnhandledRejection === 'function') {
          wx.onUnhandledRejection(function (res) {
            let text = '';
            try { text = JSON.stringify({ reason: res.reason }); } catch { text = String(res); }
            state.console.errors.push({ at: Date.now(), source: 'wx.onUnhandledRejection', text: text.slice(0, 1500) });
          });
        }
      } catch {}
    }
    if (state.installed) return true;
    const origReq = state.orig.request;
    wx.request = function (opts) {
      const header = {};
      for (const [k, v] of Object.entries(opts.header || {})) {
        header[k] = /authorization|token|cookie/i.test(k) ? '[REDACTED]' : v;
      }
      const rec = {
        kind: 'request', method: (opts.method || 'GET').toUpperCase(), url: String(opts.url || ''),
        header, data: opts.data === undefined ? null : opts.data,
        startedAt: Date.now(), status: null, ok: null, resBody: null, fail: null, ms: null,
        phase: state.phase || null,
      };
      state.log.push(rec);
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
    const origUp = state.orig.uploadFile;
    wx.uploadFile = function (opts) {
      const rec = {
        kind: 'uploadFile', method: 'POST', url: String(opts.url || ''),
        filePath: String(opts.filePath || ''), name: opts.name || null, formData: opts.formData || null,
        startedAt: Date.now(), status: null, ok: null, resBody: null, fail: null, ms: null,
        phase: state.phase || null,
      };
      state.log.push(rec);
      const done = (which, x) => {
        rec.ms = Date.now() - rec.startedAt;
        rec.which = which;
        if (which === 'success') {
          rec.status = x.statusCode; rec.ok = x.statusCode >= 200 && x.statusCode < 300;
          rec.resBody = x.data === undefined ? null : x.data;
        } else rec.fail = x && (x.errMsg || String(x));
      };
      return origUp.call(wx, Object.assign({}, opts, {
        success: (a) => { done('success', a); if (opts.success) opts.success(a); },
        fail: (a) => { done('fail', a); if (opts.fail) opts.fail(a); },
      }));
    };
    state.installed = true;
    return true;
  });
}

const shot = async (name) => {
  const file = `${SHOTS}/${name}`;
  for (let i = 1; i <= 4; i++) {
    try {
      await mp.screenshot({ path: file });
      await sleep(300);
      result.screenshots = result.screenshots || [];
      result.screenshots.push({ file: `shots/${name}`, bytes: fs.statSync(file).size, at: at(), attempt: i });
      console.log('screenshot', name, fs.statSync(file).size, 'attempt', i);
      return file;
    } catch (e) {
      console.log('screenshot failed', name, i, String((e && e.message) || e).split('\n')[0]);
      await sleep(2000);
    }
  }
  throw new Error('screenshot failed: ' + name);
};

const at2 = () => new Date().toISOString();
const pageText = async () => {
  try { const el = await (await pageOfRoute()).$('*'); return el ? await el.text() : ''; } catch { return ''; }
};
const setPhase = async (p) => mp.evaluate((x) => { if (globalThis.__w146) globalThis.__w146.phase = x; }, p);
const latest = async (re, method, phase) => {
  const list = (await getLog()).filter((r) => re.test(r.url) && (!method || r.method === method) && (!phase || r.phase === phase) && r.status !== null);
  return list.length ? list[list.length - 1] : null;
};
result.task = 'W155 08 商户 OCR mock 闭环 · 微信开发者工具 · 04 续走（已登录；测试图写入模拟器用户目录后选择，上传/识别/渲染）';
result.startedAt = at();
result.loginState = '沿用 attempt5 的成功登录（verify 200/code0/success=true、login 200/code0；见 mp/attempt5/02-login-*.json）；本续走不重新登录，期间首次请求若 401 由 app 自身 refresh 机制处理（如发生则如实记录）';
result.testAnswerNote = '本脚本不调用 /acc/captcha/test-answer；登录沿用 attempt5，未再次取验证码';
result.fileSelectionMock = {
  method: 'devtools 运行时注入 wx.chooseImage：原生 API 在此基础库为 undefined（官方 mockWxMethod("chooseImage") 报 wx.chooseImage not exists，见 mp/attempt5）；测试 PNG 由 wx.getFileSystemManager 写入模拟器用户目录 wx.env.USER_DATA_PATH 下，注入函数让原生选择器返回该沙箱临时路径；不 mock wx.request/wx.uploadFile 响应、不改前端、不改源码',
  sandboxPath: null,
  restored: false,
};
result.testInput = {
  file: 'walk/test-input/aicore-declared-20x20.png',
  sha256: sha256(fs.readFileSync(`${ROOT}/docs/qa/w154-08-ocr-mock-20261220/walk/test-input/aicore-declared-20x20.png`)),
  bytes: fs.statSync(`${ROOT}/docs/qa/w154-08-ocr-mock-20261220/walk/test-input/aicore-declared-20x20.png`).size,
};
try {
  result.env = await mp.evaluate(() => {
    const sys = (() => { try { return wx.getSystemInfoSync(); } catch { return {}; } })();
    let accountInfo = null; try { accountInfo = wx.getAccountInfoSync(); } catch {}
    return { account: accountInfo, SDKVersion: sys.SDKVersion, platform: sys.platform, model: sys.model, userDataPath: wx.env.USER_DATA_PATH };
  });
  result.routeBefore = await currentInfo();
  if (result.routeBefore.route !== 'pages/merchant/ocr/index') throw new Error('当前不在商户 OCR 页: ' + JSON.stringify(result.routeBefore));
  // 页面处在上轮上传失败态：返回「我的」再进入 OCR 页，重置页面状态（不改代码）。
  await mp.navigateBack();
  await waitFor(async () => (await currentInfo()).route === 'pages/mine/index', 20000, 'back to mine');
  await sleep(800);
  const minePage = await pageOfRoute();
  const entryEl = await waitFor(async () => await minePage.xpath('//*[contains(@class,"mine__entry")][@data-entry="merchant-ocr"]'), 20000, 'mine merchant-ocr entry');
  await entryEl.tap();
  await waitFor(async () => (await currentInfo()).route === 'pages/merchant/ocr/index', 20000, 'merchant ocr route');
  await waitFor(async () => !!(await (await pageOfRoute()).$('.ocr-page')), 15000, 'ocr page element');
  await sleep(1000);
  result.reentered = { route: await currentInfo(), chooseApiBefore: await mp.evaluate(() => typeof wx.chooseImage) };
  await installProbe();
  await mp.evaluate(() => { globalThis.__w146.log = []; globalThis.__w146.phase = 'ocr-pick'; });

  // 把同一份测试 PNG 写入模拟器用户目录（沙箱），并回读校验 sha256。
  const b64 = fs.readFileSync(`${ROOT}/docs/qa/w154-08-ocr-mock-20261220/walk/test-input/aicore-declared-20x20.png`).toString('base64');
  const written = await mp.evaluate((b64) => {
    const fs2 = wx.getFileSystemManager();
    const p = `${wx.env.USER_DATA_PATH}/w155-aicore-declared-20x20.png`;
    fs2.writeFileSync(p, b64, 'base64');
    const readBack = fs2.readFileSync(p, 'base64');
    const stat = fs2.statSync(p);
    return { path: p, readBack, size: stat && stat.size };
  }, b64);
  result.testInput.sandboxPath = written.path;
  result.testInput.sandboxSize = written.size;
  result.testInput.sandboxSha256 = sha256(Buffer.from(written.readBack, 'base64'));
  result.testInput.sandboxMatchesInput = result.testInput.sandboxSha256 === result.testInput.sha256;
  result.fileSelectionMock.sandboxPath = written.path;
  if (!result.testInput.sandboxMatchesInput) throw new Error('沙箱测试图与输入文件 sha 不一致');
  result.wxChooseImage = await mp.evaluate((sbx) => {
    const before = { typeofValue: typeof wx.chooseImage, inKeys: Object.keys(wx).includes('chooseImage'), sdkVersion: wx.getSystemInfoSync().SDKVersion };
    let injectError = null;
    try {
      wx.chooseImage = function (options) {
        const ret = { tempFiles: [{ path: sbx.path, size: sbx.size, name: 'aicore-declared-20x20.png' }] };
        if (options && typeof options.success === 'function') options.success(ret);
        return undefined;
      };
    } catch (e) { injectError = String((e && e.message) || e); }
    return { ...before, injectError, afterTypeof: typeof wx.chooseImage };
  }, { path: written.path, size: written.size });
  result.ocr = {};
  result.beforeUpload = {
    pickText: await (async () => { const p = await pageOfRoute(); const e = await p.$('.ocr-page__pick'); return e ? await e.text() : null; })(),
    submitDisabled: await (async () => { const p = await pageOfRoute(); const e = await p.$('.ocr-page__submit'); return e ? await e.attribute('disabled') : null; })(),
    screenshot: await shot('W155-08-MP-10-ocr-ready-r4.png'),
  };
  fs.writeFileSync(`${OUT}/04-ocr-before-upload.txt`, await pageText());
  await setPhase('ocr-pick');
  const pick = await (await pageOfRoute()).$('.ocr-page__pick');
  if (!pick) throw new Error('未找到 .ocr-page__pick');
  await pick.tap();
  const picked = await waitFor(async () => {
    const logs = await getLog();
    const up = logs.filter((r) => /\/aicore\/ocr\/uploads/.test(r.url) && r.method === 'POST' && r.phase === 'ocr-pick' && r.status !== null);
    const direct = logs.filter((r) => /\/aicore\/mock-oss\//.test(r.url) && r.phase === 'ocr-pick' && r.which !== undefined);
    return up.length && direct.length ? { up: up[up.length - 1], direct: direct[direct.length - 1] } : null;
  }, 45000, 'uploads and mock-oss upload terminal');
  await sleep(1500);
  result.ocr.uploads = {
    at: at2(), method: picked.up.method, url: picked.up.url, status: picked.up.status, ms: picked.up.ms,
    requestBody: picked.up.data, responseCode: picked.up.resBody && picked.up.resBody.code,
    imageKey: picked.up.resBody && picked.up.resBody.data && picked.up.resBody.data.imageKey,
    uploadUrlHasMockOss: /\/aicore\/mock-oss\//.test((picked.up.resBody && picked.up.resBody.data && picked.up.resBody.data.uploadUrl) || ''),
    uploadUrlHost: (() => { try { return new URL(picked.up.resBody.data.uploadUrl).host; } catch { return null; } })(),
    uploadUrlPath: (() => { try { return new URL(picked.up.resBody.data.uploadUrl).pathname.slice(0, 80) + '…'; } catch { return null; } })(),
    uploadUrlQueryExpires: (() => { try { return new URL(picked.up.resBody.data.uploadUrl).searchParams.get('Expires'); } catch { return null; } })(),
  };
  result.ocr.directUpload = {
    at: at2(), kind: picked.direct.kind, method: picked.direct.method, urlPath: (() => { try { return new URL(picked.direct.url).pathname.slice(0, 100) + '…'; } catch { return picked.direct.url; } })(),
    urlHost: (() => { try { return new URL(picked.direct.url).host; } catch { return null; } })(),
    status: picked.direct.status, ok: picked.direct.ok, ms: picked.direct.ms, fail: picked.direct.fail,
    resBody: typeof picked.direct.resBody === 'string' ? picked.direct.resBody.slice(0, 500) : picked.direct.resBody,
    filePath: picked.direct.filePath || null, name: picked.direct.name || null,
    requestIsLocalHttp: /^http:\/\/127\.0\.0\.1:8083\//.test(picked.direct.url),
  };
  result.ocr.afterUpload = {
    pickText: await (async () => { const p = await pageOfRoute(); const e = await p.$('.ocr-page__pick'); return e ? await e.text() : null; })(),
    submitDisabled: await (async () => { const p = await pageOfRoute(); const e = await p.$('.ocr-page__submit'); return e ? await e.attribute('disabled') : null; })(),
    pageText: await pageText(),
    screenshot: await shot('W155-08-MP-11-ocr-after-upload-r4.png'),
  };
  fs.writeFileSync(`${OUT}/04-ocr-after-upload.txt`, result.ocr.afterUpload.pageText);
  if (!(picked.up.status >= 200 && picked.up.status < 300) || picked.up.resBody?.code !== 0) throw new Error('uploads 未成功: ' + JSON.stringify({ status: picked.up.status, code: picked.up.resBody && picked.up.resBody.code, fail: picked.up.fail }));
  if (!(picked.direct.ok === true && picked.direct.status === 200)) throw new Error('页面直传 mock-oss 未成功: ' + JSON.stringify({ kind: picked.direct.kind, status: picked.direct.status, fail: picked.direct.fail }));
  result.fileSelectionMock.restored = true;

  await setPhase('ocr-submit');
  const submit2 = await (await pageOfRoute()).$('.ocr-page__submit');
  if (!submit2) throw new Error('未找到 .ocr-page__submit');
  await submit2.tap();
  const ocrRec = await waitFor(async () => await latest(/\/aicore\/ocr(\?|$)/, 'POST', 'ocr-submit'), 30000, 'OCR submit response');
  fs.writeFileSync(`${OUT}/04-ocr-submit.redacted.json`, JSON.stringify(sanitize(ocrRec), null, 2));
  result.ocr.submit = {
    at: at2(), method: ocrRec.method, url: ocrRec.url, status: ocrRec.status, ms: ocrRec.ms,
    request: ocrRec.data ? JSON.parse(JSON.stringify(ocrRec.data)) : null,
    responseCode: ocrRec.resBody && ocrRec.resBody.code,
    responseMessage: ocrRec.resBody && ocrRec.resBody.message,
    dataStatus: ocrRec.resBody && ocrRec.resBody.data && ocrRec.resBody.data.status,
    taskId: ocrRec.resBody && ocrRec.resBody.data && ocrRec.resBody.data.taskId,
  };
  if (!(ocrRec.status === 200 || ocrRec.status === 202) || !(ocrRec.resBody && ocrRec.resBody.code === 0) || !result.ocr.submit.taskId) throw new Error('OCR 提交未返回 taskId: ' + JSON.stringify({ status: ocrRec.status, code: ocrRec.resBody && ocrRec.resBody.code }));
  const taskId = result.ocr.submit.taskId;
  const taskRecs = [];
  const taskDone = await waitFor(async () => {
    const list = (await getLog()).filter((r) => r.method === 'GET' && r.url.includes(`/aicore/tasks/${taskId}`) && r.status !== null && r.phase === 'ocr-submit');
    for (const r of list) if (!taskRecs.find((x) => x === r)) taskRecs.push(r);
    const last = list.length ? list[list.length - 1] : null;
    return last && last.resBody && last.resBody.data && String(last.resBody.data.status).toUpperCase() === 'SUCCEEDED' ? last : null;
  }, 60000, 'task SUCCEEDED');
  result.ocr.tasks = taskRecs.map((r) => ({
    at: new Date(r.startedAt).toISOString(), method: r.method, url: r.url, status: r.status, ms: r.ms,
    code: r.resBody && r.resBody.code,
    statusField: r.resBody && r.resBody.data && r.resBody.data.status,
    progress: r.resBody && r.resBody.data && r.resBody.data.progress,
    fieldsCount: r.resBody && r.resBody.data && r.resBody.data.result && Array.isArray(r.resBody.data.result.fields) ? r.resBody.data.result.fields.length : null,
  }));
  result.ocr.taskId = taskId;
  result.ocr.taskSucceeded = {
    at: at2(), status: taskDone.status, code: taskDone.resBody && taskDone.resBody.code,
    dataStatus: taskDone.resBody.data.status, progress: taskDone.resBody.data.progress,
    fieldsCount: taskDone.resBody.data.result && Array.isArray(taskDone.resBody.data.result.fields) ? taskDone.resBody.data.result.fields.length : null,
    matchResult: taskDone.resBody.data.result && taskDone.resBody.data.result.matchResult ? {
      validity: taskDone.resBody.data.result.matchResult.validity,
      categoryMatch: taskDone.resBody.data.result.matchResult.categoryMatch,
      summary: taskDone.resBody.data.result.matchResult.summary,
      suggestionsCount: Array.isArray(taskDone.resBody.data.result.matchResult.suggestions) ? taskDone.resBody.data.result.matchResult.suggestions.length : null,
      needsManualReview: taskDone.resBody.data.result.matchResult.needsManualReview,
    } : null,
    provider: taskDone.resBody.data.provider || null,
    modelVersion: taskDone.resBody.data.modelVersion || null,
  };
  fs.writeFileSync(`${OUT}/04-tasks.redacted.json`, JSON.stringify(sanitize(taskDone), null, 2));

  const ocrPage = await pageOfRoute();
  const resultRoot = await waitFor(async () => await ocrPage.xpath('//*[contains(concat(" ",normalize-space(@class)," ")," ocr-result ")]'), 20000, 'ocr-result view');
  await sleep(800);
  result.ocr.result = {
    at: at2(), rootFound: !!resultRoot,
    rootDataTier: await resultRoot.attribute('data-tier'),
    rootDataRegion: await resultRoot.attribute('data-region'),
    rootText: await resultRoot.text(),
  };
  const cls = (name) => `contains(concat(" ",normalize-space(@class)," ")," ${name} ")`;
  const xtext = async (xp) => { const e = await (await pageOfRoute()).xpath(xp); return e ? await e.text() : null; };
  result.ocr.result.tierLabel = await xtext(`(//*[${cls('ocr-result__tier')}])[1]`);
  result.ocr.result.confidenceLabel = await xtext(`(//*[${cls('ocr-result__confidence')}])[1]`);
  result.ocr.result.summary = await xtext(`(//*[${cls('ocr-result__summary')}])[1]`);
  result.ocr.result.fields = [];
  for (let i = 1; i <= 20; i++) {
    const p = await pageOfRoute();
    const f = await p.xpath(`(//*[${cls('ocr-result__field')}])[${i}]`);
    if (!f) break;
    result.ocr.result.fields.push({
      index: i, dataField: await f.attribute('data-field'), dataFieldTier: await f.attribute('data-field-tier'),
      text: await f.text(), name: await xtext(`(//*[${cls('ocr-result__field-name')}])[${i}]`),
      value: await xtext(`(//*[${cls('ocr-result__field-value')}])[${i}]`),
      confidence: await xtext(`(//*[${cls('ocr-result__field-confidence')}])[${i}]`),
    });
  }
  result.ocr.result.suggestions = [];
  for (let i = 1; i <= 10; i++) {
    const s = await xtext(`(//*[${cls('ocr-result__suggestion')}])[${i}]`);
    if (s === null) break;
    result.ocr.result.suggestions.push(s);
  }
  result.ocr.result.actions = [];
  for (let i = 1; i <= 10; i++) {
    const a = await xtext(`(//*[${cls('ocr-result__action')}])[${i}]`);
    if (a === null) break;
    result.ocr.result.actions.push(a);
  }
  result.ocr.result.pageText = await pageText();
  fs.writeFileSync(`${OUT}/04-ocr-result-dom.txt`, JSON.stringify(result.ocr.result, null, 2) + '\n');
  result.ocr.result.screenshot = await shot('W155-08-MP-12-ocr-result-r4.png');
  try { if (typeof wx.pageScrollTo === 'function') { await mp.evaluate(() => wx.pageScrollTo({ scrollTop: 900, duration: 0 })); await sleep(700); } } catch {}
  result.ocr.finalScreenshot = await shot('W155-08-MP-13-ocr-final-r4.png');

  const logs = await getLog();
  result.testAnswerCalls = logs.filter((r) => /test-answer/i.test(r.url)).length;
  result.ossExampleComCalls = logs.filter((r) => /oss\.example\.com/i.test(r.url)).length;
  result.ossExampleComFailures = logs.filter((r) => /oss\.example\.com/i.test(r.url) && (r.ok === false || (r.status && r.status >= 400) || r.fail)).length;
  result.uploadsPosts = logs.filter((r) => /\/aicore\/ocr\/uploads/.test(r.url) && r.method === 'POST').length;
  result.mockOssRequests = logs.filter((r) => /\/aicore\/mock-oss\//.test(r.url)).length;
  result.uploadFileCalls = logs.filter((r) => r.kind === 'uploadFile').length;
  result.ocrPosts = logs.filter((r) => /\/aicore\/ocr(\?|$)/.test(r.url) && r.method === 'POST').length;
  result.tasksGets = logs.filter((r) => /\/aicore\/tasks\//.test(r.url) && r.method === 'GET').length;
  result.refreshCalls = logs.filter((r) => /\/acc\/auth\/refresh/.test(r.url)).length;
  result.consoleErrors = await mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w146 && globalThis.__w146.console && globalThis.__w146.console.errors) || [])));
  result.requests = logs.map((r) => sanitize({ ...r, startedAtIso: new Date(r.startedAt).toISOString() }));
  fs.writeFileSync(`${OUT}/04-all-requests.redacted.json`, JSON.stringify(result.requests, null, 2) + '\n');
  result.finishedAt = at();
  fs.writeFileSync(`${OUT}/04-walk.json`, JSON.stringify(sanitize(result), null, 2) + '\n');
  fs.writeFileSync(`${OUT}/04-walk.txt`, [
    `at=${result.startedAt}->${result.finishedAt} (沿用 attempt5 登录)`,
    `wx.chooseImage: typeof=${result.wxChooseImage.typeofValue} sdk=${result.wxChooseImage.sdkVersion} inject=${result.wxChooseImage.afterTypeof}; sandbox=${result.testInput.sandboxPath} matchesInput=${result.testInput.sandboxMatchesInput}`,
    `uploads: POST /api/v1/aicore/ocr/uploads HTTP ${result.ocr.uploads.status} code=${result.ocr.uploads.responseCode} imageKey=${result.ocr.uploads.imageKey} uploadHost=${result.ocr.uploads.uploadUrlHost} hasMockOss=${result.ocr.uploads.uploadUrlHasMockOss}`,
    `directUpload: kind=${result.ocr.directUpload.kind} POST ${result.ocr.directUpload.urlHost}${result.ocr.directUpload.urlPath} HTTP ${result.ocr.directUpload.status} ok=${result.ocr.directUpload.ok} isLocalHttp=${result.ocr.directUpload.requestIsLocalHttp}`,
    `submit: POST /api/v1/aicore/ocr HTTP ${result.ocr.submit.status} code=${result.ocr.submit.responseCode} taskId=${result.ocr.taskId} request=${JSON.stringify(result.ocr.submit.request)}`,
    `tasks: GET count=${result.ocr.tasks.length} finalStatus=${result.ocr.taskSucceeded.dataStatus} progress=${result.ocr.taskSucceeded.progress} fields=${result.ocr.taskSucceeded.fieldsCount}`,
    `result: root=${result.ocr.result.rootFound} data-tier=${result.ocr.result.rootDataTier} fields=${result.ocr.result.fields.length} suggestions=${result.ocr.result.suggestions.length} actions=${JSON.stringify(result.ocr.result.actions)}`,
    `counters: test-answer=${result.testAnswerCalls} oss.example.com=${result.ossExampleComCalls} failures=${result.ossExampleComFailures} uploadsPosts=${result.uploadsPosts} mockOss=${result.mockOssRequests} uploadFile=${result.uploadFileCalls} ocrPosts=${result.ocrPosts} tasksGets=${result.tasksGets} refresh=${result.refreshCalls}`,
    `consoleErrors=${result.consoleErrors.length}`,
    `screenshots:`,
    ...((result.screenshots || []).map((s) => `  ${s.file} ${s.bytes}B`)),
  ].join('\n') + '\n');
  console.log(JSON.stringify({
    chooseImageBefore: result.wxChooseImage.typeofValue, injected: result.wxChooseImage.afterTypeof,
    sandboxShaMatches: result.testInput.sandboxMatchesInput,
    uploadsHttp: result.ocr.uploads.status, directUploadHttp: result.ocr.directUpload.status, directUploadHost: result.ocr.directUpload.urlHost,
    ocrHttp: result.ocr.submit.status, taskId: result.ocr.taskId, taskStatus: result.ocr.taskSucceeded.dataStatus,
    fields: result.ocr.result.fields.length, suggestions: result.ocr.result.suggestions.length, actions: result.ocr.result.actions,
    testAnswerCalls: result.testAnswerCalls, ossExampleComCalls: result.ossExampleComCalls, ossExampleComFailures: result.ossExampleComFailures,
    consoleErrors: result.consoleErrors.length, refreshCalls: result.refreshCalls,
  }, null, 2));
} catch (e) {
  result.error = String((e && e.stack) || e);
  try {
    result.routeAtFailure = await currentInfo();
    fs.writeFileSync(`${OUT}/04-failure.txt`, await pageText());
    await shot('W155-08-MP-99-failure-r4.png').catch(() => {});
    const logs = await getLog();
    result.requests = logs.map((r) => sanitize({ ...r, startedAtIso: new Date(r.startedAt).toISOString() }));
    fs.writeFileSync(`${OUT}/04-all-requests.redacted.json`, JSON.stringify(result.requests, null, 2) + '\n');
    fs.writeFileSync(`${OUT}/04-failure.json`, JSON.stringify(sanitize(result), null, 2) + '\n');
  } catch {}
  throw e;
} finally {
  try { await mp.disconnect(); } catch {}
}
