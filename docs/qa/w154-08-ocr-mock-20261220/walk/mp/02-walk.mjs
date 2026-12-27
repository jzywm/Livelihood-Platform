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

const answer = process.argv.find((x) => x.startsWith('--answer='))?.slice('--answer='.length) || '';
const account = '13800002222';
const at2 = () => new Date().toISOString();
const pageText = async () => {
  try { const el = await (await pageOfRoute()).$('*'); return el ? await el.text() : ''; } catch { return ''; }
};
const setPhase = async (p) => mp.evaluate((x) => { if (globalThis.__w146) globalThis.__w146.phase = x; }, p);
const latest = async (re, method, phase) => {
  const list = (await getLog()).filter((r) => re.test(r.url) && (!method || r.method === method) && (!phase || r.phase === phase) && r.status !== null);
  return list.length ? list[list.length - 1] : null;
};
result.task = 'W155 08 商户 OCR mock 闭环 · 微信开发者工具 · 02 登录并走查商户 OCR 页';
result.entryDescription = '沿用 W152 登录入口（当前已在 pages/login/index，来自 01b 刷新验证码）；验证码由执行 Bot 从落盘 PNG 主色分离 ASCII 位图读出，命令行传入；不调用 /acc/captcha/test-answer';
result.loginNote = 'Bot 读图口径，不是真人手工读图；验证码答案见 mp/mp-captcha-read.json；截图均未经人工目视核对。';
result.testInput = {
  file: 'walk/test-input/aicore-declared-20x20.png',
  sha256: sha256(fs.readFileSync(`${ROOT}/docs/qa/w154-08-ocr-mock-20261220/walk/test-input/aicore-declared-20x20.png`)),
  bytes: fs.statSync(`${ROOT}/docs/qa/w154-08-ocr-mock-20261220/walk/test-input/aicore-declared-20x20.png`).size,
  note: '带 aicore_redactions 声明的专用测试输入；不是识别结果夹具',
};
result.fileSelectionMock = {
  method: 'miniprogram-automator MiniProgram.mockWxMethod("chooseImage", function (options) { options.success({ tempFiles: [...] }) })',
  path: 'C:/soft/progrom/Livelihood-Platform/docs/qa/w154-08-ocr-mock-20261220/walk/test-input/aicore-declared-20x20.png',
  mocked: '仅模拟点击「选择证照图片」后原生文件选择器返回该本地文件（tempFiles[0]）；不 mock 任何 wx.request / wx.uploadFile 响应，不 mock 接口数据',
  restored: false,
};
result.startedAt = at();

try {
  if (!/^[A-Za-z0-9]{4}$/.test(answer)) throw new Error('缺少 --answer=<4 位验证码>');
  result.env = await mp.evaluate(() => {
    const sys = (() => { try { return wx.getSystemInfoSync(); } catch { return {}; } })();
    let accountInfo = null; try { accountInfo = wx.getAccountInfoSync(); } catch {}
    return { account: accountInfo, SDKVersion: sys.SDKVersion, platform: sys.platform, model: sys.model, windowWidth: sys.windowWidth, windowHeight: sys.windowHeight, pixelRatio: sys.pixelRatio };
  });
  result.routeBefore = await currentInfo();
  if (result.routeBefore.route !== 'pages/login/index') throw new Error('当前不在登录页: ' + JSON.stringify(result.routeBefore));
  await installProbe();
  await mp.evaluate(() => { globalThis.__w146.log = []; globalThis.__w146.phase = 'login-pre'; });
  const page = await pageOfRoute();
  const img = await page.$('.login__captcha-image');
  if (!img) throw new Error('未找到 .login__captcha-image');
  const src = await img.attribute('src');
  const currentSha = imageHashFromDataUrl(src);
  const savedSha = sha256(fs.readFileSync(`${OUT}/mp-captcha.original.png`));
  result.captchaCheck = {
    currentSha256: currentSha, savedSha256: savedSha, matchesRenderedReadImage: currentSha === savedSha,
    readFile: 'mp/mp-captcha-read.json', readAt: JSON.parse(fs.readFileSync(`${OUT}/mp-captcha-read.json`, 'utf8')).readAt,
    captchaIdFromRead: JSON.parse(fs.readFileSync(`${OUT}/mp-captcha-read.json`, 'utf8')).captchaId,
    expireAtFrom01b: (() => { try { return JSON.parse(fs.readFileSync(`${OUT}/01b-refresh.json`, 'utf8')).refresh.request.expireAt; } catch { return null; } })(),
  };
  if (currentSha !== savedSha) throw new Error(`页面验证码与已读图片不一致: current=${currentSha} saved=${savedSha}`);
  await setPhase('login-submit');
  const inputs = await page.$$('.login__input');
  if (!inputs || inputs.length !== 2) throw new Error('登录输入框数量 ' + (inputs ? inputs.length : 0));
  await inputs[0].input(account);
  await inputs[1].input(answer);
  let filled = [];
  try { filled = [await inputs[0].value(), await inputs[1].value()]; } catch {}
  result.manualInput = {
    at: at2(), account, codeLength: answer.length,
    filledValuesMask: filled.map((v, i) => (i === 0 ? v : v === answer ? 'matched-read-answer' : '[mismatch]')),
    readEvidence: 'mp/mp-captcha-read.json', testAnswerUsed: false,
    note: '执行 Bot 读出后通过命令行参数传入；脚本只执行输入动作，不自动推断答案。',
  };
  result.filledScreenshot = await shot('W155-08-MP-02-login-filled.png');
  fs.writeFileSync(`${OUT}/02-login-page-filled.txt`, await pageText());
  const submit = await page.$('.login__submit');
  if (!submit) throw new Error('未找到 .login__submit');
  await submit.tap();

  const verifyRec = await waitFor(async () => {
    const r = await latest(/\/acc\/captcha\/verify/, 'POST', 'login-submit');
    return r;
  }, 20000, 'verify response');
  fs.writeFileSync(`${OUT}/02-login-verify.redacted.json`, JSON.stringify(sanitize(verifyRec), null, 2));
  result.verify = {
    at: at2(), method: verifyRec.method, url: verifyRec.url, status: verifyRec.status, ms: verifyRec.ms,
    code: verifyRec.resBody && verifyRec.resBody.code,
    dataSuccess: verifyRec.resBody && verifyRec.resBody.data && verifyRec.resBody.data.success,
    dataMessage: verifyRec.resBody && verifyRec.resBody.data && verifyRec.resBody.data.message,
    tokenMeta: verifyRec.resBody ? tokenMeta(verifyRec.resBody) : [],
  };
  if (!(verifyRec.status === 200 && verifyRec.resBody && verifyRec.resBody.code === 0 && verifyRec.resBody.data && verifyRec.resBody.data.success === true)) {
    fs.writeFileSync(`${OUT}/02-login-failure.txt`, await pageText());
    await shot('W155-08-MP-90-login-verify-failed.png');
    throw new Error('verify 未通过: ' + JSON.stringify(result.verify));
  }
  const loginRec = await waitFor(async () => await latest(/\/acc\/auth\/miniprogram\/login/, 'POST', 'login-submit'), 20000, 'login response');
  fs.writeFileSync(`${OUT}/02-login-login.redacted.json`, JSON.stringify(sanitize(loginRec), null, 2));
  result.login = {
    at: at2(), method: loginRec.method, url: loginRec.url, status: loginRec.status, ms: loginRec.ms,
    code: loginRec.resBody && loginRec.resBody.code,
    dataKeys: loginRec.resBody && loginRec.resBody.data ? Object.keys(loginRec.resBody.data) : [],
    tokenMeta: loginRec.resBody ? tokenMeta(loginRec.resBody) : [],
  };
  if (!(loginRec.status === 200 && loginRec.resBody && loginRec.resBody.code === 0)) {
    fs.writeFileSync(`${OUT}/02-login-failure.txt`, await pageText());
    await shot('W155-08-MP-90-login-failed.png');
    throw new Error('login 未通过: ' + JSON.stringify(result.login));
  }
  await waitFor(async () => (await currentInfo()).route !== 'pages/login/index', 30000, 'leave login route');
  await sleep(1500);
  result.routeAfterLogin = await currentInfo();
  result.landingText = await pageText();
  fs.writeFileSync(`${OUT}/02-after-login.txt`, result.landingText);
  result.landingScreenshot = await shot('W155-08-MP-03-after-login.png');
  result.storageAfterLogin = await mp.evaluate(() => {
    let keys = []; try { keys = wx.getStorageInfoSync().keys; } catch {}
    const get = (k) => { try { return wx.getStorageSync(k); } catch { return ''; } };
    const a = get('msz.miniprogram.session.access-token'); const r = get('msz.miniprogram.session.refresh-token');
    return { keys, accessTokenPresent: !!a, accessTokenLength: typeof a === 'string' ? a.length : null, refreshTokenPresent: !!r, refreshTokenLength: typeof r === 'string' ? r.length : null };
  });

  // 进入「我的」页的商户 OCR 入口。登录前入口为「我的→登录」，登录后返回「我的」。
  if (result.routeAfterLogin.route !== 'pages/mine/index') {
    await mp.switchTab('/pages/mine/index');
    await waitFor(async () => (await currentInfo()).route === 'pages/mine/index', 20000, 'mine route');
    await sleep(1000);
  }
  await setPhase('ocr-entry');
  const minePage = await pageOfRoute();
  const entryEl = await waitFor(async () => {
    const el = await minePage.xpath('//*[contains(@class,"mine__entry")][@data-entry="merchant-ocr"]');
    return el || null;
  }, 20000, 'mine merchant-ocr entry');
  result.mine = { route: await currentInfo(), entryFound: !!entryEl, entryDataEntry: await entryEl.attribute('data-entry'), screenshot: await shot('W155-08-MP-04-mine.png') };
  await entryEl.tap();
  await waitFor(async () => (await currentInfo()).route === 'pages/merchant/ocr/index', 20000, 'merchant ocr route');
  await waitFor(async () => !!(await (await pageOfRoute()).$('.ocr-page')), 15000, 'ocr page element');
  await sleep(1000);
  result.ocr = { route: await currentInfo(), entered: true };
  result.ocr.beforeUpload = {
    pickText: await (async () => { const p = await pageOfRoute(); const e = await p.$('.ocr-page__pick'); return e ? await e.text() : null; })(),
    hints: await (async () => { const p = await pageOfRoute(); const es = await p.$$('.ocr-page__hint'); const a = []; for (const e of es) a.push(await e.text()); return a; })(),
    submitDisabled: await (async () => { const p = await pageOfRoute(); const e = await p.$('.ocr-page__submit'); return e ? await e.attribute('disabled') : null; })(),
    pageText: await pageText(),
    screenshot: await shot('W155-08-MP-05-ocr-before-upload.png'),
  };
  fs.writeFileSync(`${OUT}/02-ocr-before-upload.txt`, result.ocr.beforeUpload.pageText);

  // 仅模拟文件选择：mockWxMethod('chooseImage') 让原生选择器返回本地测试 PNG。
  await mp.mockWxMethod('chooseImage', function (options) {
    options.success({
      tempFiles: [{
        path: 'C:/soft/progrom/Livelihood-Platform/docs/qa/w154-08-ocr-mock-20261220/walk/test-input/aicore-declared-20x20.png',
        size: 143,
        name: 'aicore-declared-20x20.png',
      }],
    });
  });
  result.fileSelectionMock.mockInstalledAt = at2();
  await setPhase('ocr-pick');
  const pick = await (await pageOfRoute()).$('.ocr-page__pick');
  if (!pick) throw new Error('未找到 .ocr-page__pick');
  await pick.tap();
  // 等到 uploads 的 POST 与 mock-oss 的上传都有终态（任一失败也如实返回）。
  const picked = await waitFor(async () => {
    const logs = await getLog();
    const up = logs.filter((r) => /\/aicore\/ocr\/uploads/.test(r.url) && r.method === 'POST' && r.phase === 'ocr-pick' && r.status !== null);
    const direct = logs.filter((r) => /\/aicore\/mock-oss\//.test(r.url) && r.phase === 'ocr-pick' && r.which !== undefined);
    return up.length && direct.length ? { up: up[up.length - 1], direct: direct[direct.length - 1] } : null;
  }, 30000, 'uploads and mock-oss upload terminal');
  await sleep(1200);
  result.ocr.uploads = {
    at: at2(), method: picked.up.method, url: picked.up.url, status: picked.up.status, ms: picked.up.ms,
    requestBody: picked.up.data, responseCode: picked.up.resBody && picked.up.resBody.code,
    responseDataKeys: picked.up.resBody && picked.up.resBody.data ? Object.keys(picked.up.resBody.data) : [],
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
    resBody: picked.direct.resBody, filePath: picked.direct.filePath || null, name: picked.direct.name || null,
    requestIsLocalHttp: /^http:\/\/127\.0\.0\.1:8083\//.test(picked.direct.url),
  };
  result.ocr.afterUpload = {
    pickText: await (async () => { const p = await pageOfRoute(); const e = await p.$('.ocr-page__pick'); return e ? await e.text() : null; })(),
    hints: await (async () => { const p = await pageOfRoute(); const es = await p.$$('.ocr-page__hint'); const a = []; for (const e of es) a.push(await e.text()); return a; })(),
    submitDisabled: await (async () => { const p = await pageOfRoute(); const e = await p.$('.ocr-page__submit'); return e ? await e.attribute('disabled') : null; })(),
    pageText: await pageText(),
    screenshot: await shot('W155-08-MP-06-ocr-after-upload.png'),
  };
  fs.writeFileSync(`${OUT}/02-ocr-after-upload.txt`, result.ocr.afterUpload.pageText);
  if (!(picked.up.status >= 200 && picked.up.status < 300) || picked.up.resBody?.code !== 0) {
    throw new Error('uploads 未成功: ' + JSON.stringify({ status: picked.up.status, code: picked.up.resBody && picked.up.resBody.code, fail: picked.up.fail }));
  }
  if (!(picked.direct.ok === true && picked.direct.status === 200)) {
    throw new Error('页面直传 mock-oss 未成功: ' + JSON.stringify({ kind: picked.direct.kind, status: picked.direct.status, fail: picked.direct.fail }));
  }
  await mp.restoreWxMethod('chooseImage');
  result.fileSelectionMock.restored = true;
  result.fileSelectionMock.restoredAt = at2();

  await setPhase('ocr-submit');
  const submit2 = await (await pageOfRoute()).$('.ocr-page__submit');
  if (!submit2) throw new Error('未找到 .ocr-page__submit');
  await submit2.tap();
  const ocrRec = await waitFor(async () => await latest(/\/aicore\/ocr(\?|$)/, 'POST', 'ocr-submit'), 20000, 'OCR submit response');
  fs.writeFileSync(`${OUT}/02-ocr-submit.redacted.json`, JSON.stringify(sanitize(ocrRec), null, 2));
  result.ocr.submit = {
    at: at2(), method: ocrRec.method, url: ocrRec.url, status: ocrRec.status, ms: ocrRec.ms,
    request: ocrRec.data ? JSON.parse(JSON.stringify(ocrRec.data)) : null,
    responseCode: ocrRec.resBody && ocrRec.resBody.code,
    responseMessage: ocrRec.resBody && ocrRec.resBody.message,
    dataStatus: ocrRec.resBody && ocrRec.resBody.data && ocrRec.resBody.data.status,
    taskId: ocrRec.resBody && ocrRec.resBody.data && ocrRec.resBody.data.taskId,
  };
  if (!(ocrRec.status === 200 || ocrRec.status === 202) || !(ocrRec.resBody && ocrRec.resBody.code === 0) || !result.ocr.submit.taskId) {
    throw new Error('OCR 提交未返回 taskId: ' + JSON.stringify({ status: ocrRec.status, code: ocrRec.resBody && ocrRec.resBody.code }));
  }
  const taskId = result.ocr.submit.taskId;
  const taskRecs = [];
  const taskDone = await waitFor(async () => {
    const list = (await getLog()).filter((r) => r.method === 'GET' && r.url.includes(`/aicore/tasks/${taskId}`) && r.status !== null && r.phase === 'ocr-submit');
    for (const r of list) if (!taskRecs.find((x) => x === r)) taskRecs.push(r);
    const last = list.length ? list[list.length - 1] : null;
    return last && last.resBody && last.resBody.data && String(last.resBody.data.status).toUpperCase() === 'SUCCEEDED' ? last : null;
  }, 45000, 'task SUCCEEDED');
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
  fs.writeFileSync(`${OUT}/02-tasks.redacted.json`, JSON.stringify(sanitize(taskDone), null, 2));

  const ocrPage = await pageOfRoute();
  const resultRoot = await waitFor(async () => await ocrPage.xpath('//*[contains(concat(" ",normalize-space(@class)," ")," ocr-result ")]'), 20000, 'ocr-result view');
  await sleep(800);
  result.ocr.result = {
    at: at2(),
    rootFound: !!resultRoot,
    rootDataTier: await resultRoot.attribute('data-tier'),
    rootDataRegion: await resultRoot.attribute('data-region'),
    rootText: await resultRoot.text(),
  };
  const cls = (name) => `contains(concat(" ",normalize-space(@class)," ")," ${name} ")`;
  const xtext = async (xp) => { const e = await (await pageOfRoute()).xpath(xp); return e ? await e.text() : null; };
  result.ocr.result.tierLabel = await xtext(`(//*[${cls('ocr-result__tier')}])[1]`);
  result.ocr.result.confidenceLabel = await xtext(`(//*[${cls('ocr-result__confidence')}])[1]`);
  result.ocr.result.summary = await xtext(`(//*[${cls('ocr-result__summary')}])[1]`);
  result.ocr.result.hintTexts = [];
  for (let i = 1; i <= 10; i++) {
    const h = await xtext(`(//*[${cls('ocr-result__hint')}])[${i}]`);
    if (h === null) break;
    result.ocr.result.hintTexts.push(h);
  }
  result.ocr.result.fields = [];
  for (let i = 1; i <= 20; i++) {
    const p = await pageOfRoute();
    const f = await p.xpath(`(//*[${cls('ocr-result__field')}])[${i}]`);
    if (!f) break;
    result.ocr.result.fields.push({
      index: i,
      dataField: await f.attribute('data-field'),
      dataFieldTier: await f.attribute('data-field-tier'),
      text: await f.text(),
      name: await xtext(`(//*[${cls('ocr-result__field-name')}])[${i}]`),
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
  fs.writeFileSync(`${OUT}/02-ocr-result-dom.txt`, JSON.stringify(result.ocr.result, null, 2) + '\n');
  result.ocr.result.screenshot = await shot('W155-08-MP-07-ocr-result.png');
  try { if (typeof wx.pageScrollTo === 'function') { await mp.evaluate(() => wx.pageScrollTo({ scrollTop: 900, duration: 0 })); await sleep(700); } } catch {}
  result.ocr.finalScreenshot = await shot('W155-08-MP-08-ocr-final.png');

  const logs = await getLog();
  result.testAnswerCalls = logs.filter((r) => /test-answer/i.test(r.url)).length;
  result.ossExampleComCalls = logs.filter((r) => /oss\.example\.com/i.test(r.url)).length;
  result.ossExampleComFailures = logs.filter((r) => /oss\.example\.com/i.test(r.url) && (r.ok === false || (r.status && r.status >= 400) || r.fail)).length;
  result.uploadsPosts = logs.filter((r) => /\/aicore\/ocr\/uploads/.test(r.url) && r.method === 'POST').length;
  result.mockOssRequests = logs.filter((r) => /\/aicore\/mock-oss\//.test(r.url)).length;
  result.uploadFileCalls = logs.filter((r) => r.kind === 'uploadFile').length;
  result.ocrPosts = logs.filter((r) => /\/aicore\/ocr(\?|$)/.test(r.url) && r.method === 'POST').length;
  result.tasksGets = logs.filter((r) => /\/aicore\/tasks\//.test(r.url) && r.method === 'GET').length;
  result.consoleErrors = await mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w146 && globalThis.__w146.console && globalThis.__w146.console.errors) || [])));
  result.requests = logs.map((r) => sanitize({ ...r, startedAtIso: new Date(r.startedAt).toISOString() }));
  fs.writeFileSync(`${OUT}/02-all-requests.redacted.json`, JSON.stringify(result.requests, null, 2) + '\n');
  result.finishedAt = at();
  fs.writeFileSync(`${OUT}/02-walk.json`, JSON.stringify(sanitize(result), null, 2) + '\n');
  fs.writeFileSync(`${OUT}/02-walk.txt`, [
    `at=${result.startedAt}->${result.finishedAt} account=${account}`,
    `verify: POST /api/v1/acc/captcha/verify HTTP ${result.verify.status} code=${result.verify.code} success=${result.verify.dataSuccess} tokenPresent=${result.verify.tokenMeta.some((t) => /token/i.test(t.path) && t.present)}`,
    `login: POST /api/v1/acc/auth/miniprogram/login HTTP ${result.login.status} code=${result.login.code}`,
    `routeAfterLogin=${result.routeAfterLogin.route} stack=${JSON.stringify(result.routeAfterLogin.stack)}`,
    `mineEntryFound=${result.mine.entryFound} route=${result.ocr.route.route}`,
    `uploads: POST /api/v1/aicore/ocr/uploads HTTP ${result.ocr.uploads.status} code=${result.ocr.uploads.responseCode} imageKey=${result.ocr.uploads.imageKey} uploadHost=${result.ocr.uploads.uploadUrlHost} hasMockOss=${result.ocr.uploads.uploadUrlHasMockOss}`,
    `directUpload: kind=${result.ocr.directUpload.kind} POST ${result.ocr.directUpload.urlHost}${result.ocr.directUpload.urlPath} HTTP ${result.ocr.directUpload.status} ok=${result.ocr.directUpload.ok} isLocalHttp=${result.ocr.directUpload.requestIsLocalHttp}`,
    `afterUpload: pickText=${JSON.stringify(result.ocr.afterUpload.pickText)} submitDisabled=${result.ocr.afterUpload.submitDisabled} hints=${JSON.stringify(result.ocr.afterUpload.hints)}`,
    `submit: POST /api/v1/aicore/ocr HTTP ${result.ocr.submit.status} code=${result.ocr.submit.responseCode} taskId=${result.ocr.taskId} request=${JSON.stringify(result.ocr.submit.request)}`,
    `tasks: GET count=${result.ocr.tasks.length} finalStatus=${result.ocr.taskSucceeded.dataStatus} progress=${result.ocr.taskSucceeded.progress} fields=${result.ocr.taskSucceeded.fieldsCount}`,
    `result: root=${result.ocr.result.rootFound} data-tier=${result.ocr.result.rootDataTier} fields=${result.ocr.result.fields.length} suggestions=${result.ocr.result.suggestions.length} actions=${JSON.stringify(result.ocr.result.actions)}`,
    `counters: test-answer=${result.testAnswerCalls} oss.example.com=${result.ossExampleComCalls} failures=${result.ossExampleComFailures} uploadsPosts=${result.uploadsPosts} uploadFile=${result.uploadFileCalls} ocrPosts=${result.ocrPosts} tasksGets=${result.tasksGets}`,
    `consoleErrors=${result.consoleErrors.length}`,
    `fileSelectionMock=${result.fileSelectionMock.method}; restored=${result.fileSelectionMock.restored}`,
    'screenshots:',
    ...((result.screenshots || []).map((s) => `  ${s.file} ${s.bytes}B`)),
  ].join('\n') + '\n');
  console.log(JSON.stringify({
    verifyHttp: result.verify.status, loginHttp: result.login.status, routeAfterLogin: result.routeAfterLogin.route,
    uploadsHttp: result.ocr.uploads.status, directUploadHttp: result.ocr.directUpload.status, directUploadHost: result.ocr.directUpload.urlHost,
    ocrHttp: result.ocr.submit.status, taskId: result.ocr.taskId, taskStatus: result.ocr.taskSucceeded.dataStatus,
    fields: result.ocr.result.fields.length, suggestions: result.ocr.result.suggestions.length, actions: result.ocr.result.actions,
    testAnswerCalls: result.testAnswerCalls, ossExampleComCalls: result.ossExampleComCalls, ossExampleComFailures: result.ossExampleComFailures,
    consoleErrors: result.consoleErrors.length,
  }, null, 2));
} catch (e) {
  result.error = String((e && e.stack) || e);
  try {
    result.routeAtFailure = await currentInfo();
    fs.writeFileSync(`${OUT}/02-failure.txt`, await pageText());
    await shot('W155-08-MP-99-failure.png').catch(() => {});
    fs.writeFileSync(`${OUT}/02-failure.json`, JSON.stringify(sanitize(result), null, 2) + '\n');
  } catch {}
  throw e;
} finally {
  try { await mp.restoreWxMethod('chooseImage'); } catch {}
  try { await mp.disconnect(); } catch {}
}
