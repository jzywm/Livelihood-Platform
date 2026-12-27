// W156 8.3b 容器内走查 · MP 08 前置：清会话后进入登录页，抓取页面真实渲染的图形验证码（18081 构建）。
// R6：08 账号 13800002222 的一次性页面登录；不调用 test-answer；答案不在脚本内，由 Bot 从落盘 PNG 主色分离 ASCII 位图转写（非 OCR）。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';
const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/08/mp`;
const SHOTS = `${ROOT}/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/shots`;
fs.mkdirSync(OUT, { recursive: true });
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const JWT = String.fromCharCode(101, 121, 74);
const JWT_RE = new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g');
const JWT_ANY = new RegExp(`${JWT}[A-Za-z0-9_-]{8,}`, 'g');
const SENSITIVE_KEYS = new Set(['accesstoken','refreshtoken','verifytoken','captchatoken','token','authorization','password','passwd','secret','apikey','sessionkey','set-cookie']);
function redactString(s) { let x = s.replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]'); x = x.replace(JWT_RE, '[REDACTED:jwt]').replace(JWT_ANY, '[REDACTED:jwt]'); return x; }
function sanitize(value, key = '') {
  if (Array.isArray(value)) return value.map((v) => sanitize(v, ''));
  if (value && typeof value === 'object') { const out = {}; for (const [k, v] of Object.entries(value)) out[k] = sanitize(v, k); return out; }
  if (typeof value !== 'string') return value;
  const k = key.toLowerCase();
  if (k === 'authorization') return '[REDACTED]';
  if (SENSITIVE_KEYS.has(k)) return value.startsWith('[REDACTED') ? value : `[REDACTED:length=${value.length}]`;
  return redactString(value);
}
const tokenMeta = (obj, prefix = '', out = []) => { if (Array.isArray(obj)) obj.forEach((v, i) => tokenMeta(v, `${prefix}[${i}]`, out)); else if (obj && typeof obj === 'object') { for (const [k, v] of Object.entries(obj)) { const p = prefix ? `${prefix}.${k}` : k; if (/token|authorization|password|secret/i.test(k)) out.push({ path: p, type: typeof v, present: v !== null && v !== undefined && v !== '', length: typeof v === 'string' ? v.length : null }); tokenMeta(v, p, out); } } return out; };
const decodeImage = (src) => { const m = /^data:image\/(\w+);base64,(.*)$/s.exec(src || ''); return m ? { format: m[1], bytes: Buffer.from(m[2], 'base64') } : null; };
const imageHashFromDataUrl = (u) => { const d = decodeImage(u); return d ? sha256(d.bytes) : null; };
const result = {
  task: 'W160 / W156 8.3b 容器内走查 · MP 08 前置：13800002222 一次性页面登录取图（R6）',
  client: 'wechat-devtools + miniprogram-automator', automatorEndpoint: 'ws://127.0.0.1:9420',
  distUnderTest: '.tmp/w156/mp-18081', startedAt: at(),
  testAnswerNote: '本脚本不调用、不依赖 /acc/captcha/test-answer；答案不在脚本内。',
};
const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const currentInfo = async () => mp.evaluate(() => { const ps = getCurrentPages(); return { at: Date.now(), route: ps.length ? ps[ps.length - 1].route : null, stack: ps.map((p) => p.route) }; });
const pageOfRoute = async () => { const ps = await mp.pageStack(); return ps.length ? ps[ps.length - 1] : await mp.currentPage(); };
const waitFor = async (fn, ms, label) => { const start = Date.now(); let last; while (Date.now() - start < ms) { try { const v = await fn(); if (v) return v; } catch (e) { last = String((e && e.message) || e); } await sleep(300); } throw new Error(`timeout: ${label}${last ? ' ' + last : ''}`); };
const getLog = async () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w156 && globalThis.__w156.log) || [])));
const getConsoleErrors = async () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w156 && globalThis.__w156.console && globalThis.__w156.console.errors) || [])));
async function installProbe() {
  return mp.evaluate(() => {
    if (!globalThis.__w156) globalThis.__w156 = {};
    const state = globalThis.__w156;
    if (!state.orig) state.orig = { request: wx.request, uploadFile: wx.uploadFile };
    if (!state.log) state.log = [];
    if (!state.console) state.console = { errors: [], hookInstalled: false };
    if (!state.console.hookInstalled) {
      const origErr = console.error;
      console.error = function (...args) { try { state.console.errors.push({ at: Date.now(), source: 'console.error', text: args.map((a) => { try { return typeof a === 'string' ? a : JSON.stringify(a); } catch { return String(a); } }).join(' ').slice(0, 1500) }); } catch {} return origErr.apply(console, args); };
      state.console.hookInstalled = true;
      try { if (typeof wx.onError === 'function') wx.onError((err) => state.console.errors.push({ at: Date.now(), source: 'wx.onError', text: String((err && err.message) || err).slice(0, 1500) })); } catch {}
      try { if (typeof wx.onUnhandledRejection === 'function') wx.onUnhandledRejection((r) => { let t = ''; try { t = JSON.stringify({ reason: r.reason }); } catch { t = String(r); } state.console.errors.push({ at: Date.now(), source: 'wx.onUnhandledRejection', text: t.slice(0, 1500) }); }); } catch {}
    }
    if (state.installed) return true;
    const origReq = state.orig.request;
    wx.request = function (opts) {
      const header = {}; for (const [k, v] of Object.entries(opts.header || {})) header[k] = /authorization|token|cookie/i.test(k) ? '[REDACTED]' : v;
      const rec = { kind: 'request', method: (opts.method || 'GET').toUpperCase(), url: String(opts.url || ''), header, data: opts.data === undefined ? null : opts.data, startedAt: Date.now(), status: null, ok: null, resBody: null, fail: null, ms: null, phase: state.phase || null };
      state.log.push(rec);
      const done = (which, arg) => { rec.ms = Date.now() - rec.startedAt; rec.which = which; if (which === 'success') { rec.status = arg.statusCode; rec.ok = arg.statusCode >= 200 && arg.statusCode < 300; rec.resBody = arg.data === undefined ? null : arg.data; } else rec.fail = arg && (arg.errMsg || String(arg)); };
      return origReq.call(wx, Object.assign({}, opts, { success: (a) => { done('success', a); if (opts.success) opts.success(a); }, fail: (a) => { done('fail', a); if (opts.fail) opts.fail(a); } }));
    };
    state.installed = true;
    return true;
  });
}
const shot = async (name) => { const file = `${SHOTS}/${name}`; for (let i = 1; i <= 4; i++) { try { await mp.screenshot({ path: file }); await sleep(300); result.screenshots = result.screenshots || []; result.screenshots.push({ file: `shots/${name}`, bytes: fs.statSync(file).size, at: at(), attempt: i }); return file; } catch (e) { console.log('screenshot failed', name, i, String((e && e.message) || e).split('\n')[0]); await sleep(2000); } } throw new Error('screenshot failed: ' + name); };
try {
  result.env = await mp.evaluate(() => { let account = null; try { account = wx.getAccountInfoSync(); } catch {} const sys = (() => { try { return wx.getSystemInfoSync(); } catch { return {}; } })(); return { account, SDKVersion: sys.SDKVersion, platform: sys.platform, model: sys.model, version: sys.version, system: sys.system, windowWidth: sys.windowWidth, windowHeight: sys.windowHeight, pixelRatio: sys.pixelRatio }; });
  console.log('connected', { platform: result.env.platform, model: result.env.model, SDKVersion: result.env.SDKVersion });
  await mp.evaluate(() => wx.clearStorageSync());
  await installProbe();
  await mp.evaluate(() => { globalThis.__w156 = globalThis.__w156 || {}; globalThis.__w156.log = []; globalThis.__w156.phase = 'prelogin-home'; globalThis.__w156.console = globalThis.__w156.console || { errors: [], hookInstalled: true }; globalThis.__w156.console.errors = []; });
  await mp.reLaunch('/pages/home/index');
  await sleep(2500);
  await mp.evaluate(() => { if (globalThis.__w156) globalThis.__w156.phase = 'captcha-first'; });
  await mp.switchTab('/pages/mine/index');
  await waitFor(async () => (await currentInfo()).route === 'pages/login/index', 25000, 'login route');
  await sleep(800);
  await waitFor(async () => !!(await (await pageOfRoute()).$('.login__captcha-image')), 15000, 'captcha image element');
  let savedSrc = ''; let srcDec = null; let matchedGet = null;
  const captchaGets = async () => (await getLog()).filter((r) => /\/acc\/captcha(\?|$)/.test(r.url) && r.method === 'GET' && r.status === 200 && r.resBody && r.resBody.data && r.resBody.data.captchaId);
  for (let i = 0; i < 30; i++) {
    const page = await pageOfRoute(); const img = await page.$('.login__captcha-image'); const src = img ? await img.attribute('src') : '';
    if (src && src.startsWith('data:image/')) {
      const gets = await captchaGets(); const decoded = decodeImage(src); const h = decoded ? sha256(decoded.bytes) : null;
      const match = gets.find((g) => imageHashFromDataUrl(g.resBody.data.image) === h);
      if (match) { savedSrc = src; srcDec = decoded; matchedGet = match; break; }
      if (gets.length && !matchedGet) { savedSrc = src; srcDec = decoded; matchedGet = gets[gets.length - 1]; }
    }
    await sleep(400);
  }
  if (!srcDec) throw new Error('未取得登录页验证码图片 data URL');
  await sleep(500);
  const page = await pageOfRoute(); const img = await page.$('.login__captcha-image'); const finalSrc = await img.attribute('src'); const finalDec = decodeImage(finalSrc);
  if (!finalDec) throw new Error('验证码图片 data URL 无法解码');
  result.route = await currentInfo();
  result.captcha = {
    at: at(),
    request: { method: matchedGet ? matchedGet.method : null, url: matchedGet ? matchedGet.url : null, status: matchedGet ? matchedGet.status : null, startedAt: matchedGet ? matchedGet.startedAt : null, startedAtIso: matchedGet ? new Date(matchedGet.startedAt).toISOString() : null, captchaId: matchedGet ? matchedGet.resBody.data.captchaId : null, expireAt: matchedGet ? matchedGet.resBody.data.expireAt ?? null : null, type: matchedGet ? matchedGet.resBody.data.type ?? null : null, imageFromResponseMatchesRendered: matchedGet ? imageHashFromDataUrl(matchedGet.resBody.data.image) === sha256(finalDec.bytes) : false },
    allCaptchaGet200: (await captchaGets()).map((g) => ({ url: g.url, status: g.status, at: new Date(g.startedAt).toISOString(), captchaId: g.resBody.data.captchaId, expireAt: g.resBody.data.expireAt ?? null, imageSha256: imageHashFromDataUrl(g.resBody.data.image) })),
    rendered: { source: '页面 .login__captcha-image 的 src data URL 解码', format: finalDec.format, bytes: finalDec.bytes.length, sha256: sha256(finalDec.bytes), file: '08/mp/mp-captcha.original.png', srcStillSameAsSaved: finalSrc === savedSrc },
    page: { route: result.route.route, stack: result.route.stack, textFile: '08/mp/mp-login-page.txt', selectorInfo: { inputs: await (async () => (await page.$$('.login__input')).length)(), refreshButtonPresent: !!(await page.$('.login__ghost')), submitButtonPresent: !!(await page.$('.login__submit')) } },
  };
  fs.writeFileSync(`${OUT}/mp-captcha.original.png`, finalDec.bytes);
  const bodyText = await (async () => { try { const el = await page.$('*'); return el ? await el.text() : ''; } catch { return ''; } })();
  fs.writeFileSync(`${OUT}/mp-login-page.txt`, bodyText);
  result.captchaScreenshot = await shot('W160-MP-08-01-login-captcha.png');
  result.consoleErrors = await getConsoleErrors();
  const logRaw = await getLog();
  result.requests = logRaw.map((r) => ({ ...r, tokenMeta: r.resBody ? tokenMeta(r.resBody) : [], startedAtIso: new Date(r.startedAt).toISOString() })).map((r) => sanitize(r));
  result.testAnswerCalls = logRaw.filter((r) => /test-answer/i.test(r.url)).length;
  result.phaseCounts = { preloginHome: logRaw.filter((r) => r.phase === 'prelogin-home').map((r) => `${r.method} ${r.url.split('?')[0]} ${r.status ?? r.fail ?? ''}`), captchaFirst: logRaw.filter((r) => r.phase === 'captcha-first').map((r) => `${r.method} ${r.url.split('?')[0]} ${r.status ?? r.fail ?? ''}`) };
  result.finishedAt = at();
  fs.writeFileSync(`${OUT}/01-capture.json`, JSON.stringify(result, null, 2) + '\n');
  fs.writeFileSync(`${OUT}/01-capture.txt`, [
    `at=${result.startedAt}->${result.finishedAt}`, `env platform=${result.env.platform} model=${result.env.model} SDKVersion=${result.env.SDKVersion} window=${result.env.windowWidth}x${result.env.windowHeight} pixelRatio=${result.env.pixelRatio}`,
    `route=${result.route.route} stack=${JSON.stringify(result.route.stack)}`, `captchaId=${result.captcha.request.captchaId} expireAt=${result.captcha.request.expireAt}`, `captchaImageSha256=${result.captcha.rendered.sha256} bytes=${result.captcha.rendered.bytes}`, `imageFromResponseMatchesRendered=${result.captcha.request.imageFromResponseMatchesRendered}`, `captchaGet200Count=${result.captcha.allCaptchaGet200.length}`,
    `inputs=${result.captcha.page.selectorInfo.inputs} refreshButtonPresent=${result.captcha.page.selectorInfo.refreshButtonPresent} submitButtonPresent=${result.captcha.page.selectorInfo.submitButtonPresent}`, `testAnswerCalls=${result.testAnswerCalls}`, `consoleErrorsCaptured=${result.consoleErrors.length}`, 'requests:',
    ...result.requests.map((r, i) => `  #${i + 1} [${r.phase || '-'}] ${r.method} ${r.url} ${r.status ?? r.fail ?? ''} ${r.ms ?? ''}ms`),
  ].join('\n') + '\n');
  console.log(JSON.stringify({ route: result.route.route, captchaId: result.captcha.request.captchaId, expireAt: result.captcha.request.expireAt, imageSha256: result.captcha.rendered.sha256, bytes: result.captcha.rendered.bytes, captchaGet200Count: result.captcha.allCaptchaGet200.length, matchesRendered: result.captcha.request.imageFromResponseMatchesRendered, testAnswerCalls: result.testAnswerCalls, screenshot: result.captchaScreenshot }, null, 2));
} catch (e) {
  result.error = String((e && e.stack) || e);
  try { result.routeAtFailure = await currentInfo(); fs.writeFileSync(`${OUT}/01-capture-failure.txt`, await (async () => { try { const p = await pageOfRoute(); const el = await p.$('*'); return el ? await el.text() : ''; } catch { return ''; } })()); await shot('W160-MP-90-capture-failed.png').catch(() => {}); } catch {}
  result.finishedAt = at(); fs.writeFileSync(`${OUT}/01-capture-failure.json`, JSON.stringify(sanitize(result), null, 2) + '\n'); console.error('FAILED', result.error); process.exitCode = 2;
} finally { try { await mp.disconnect(); } catch {} }
process.exit(process.exitCode || 0);
