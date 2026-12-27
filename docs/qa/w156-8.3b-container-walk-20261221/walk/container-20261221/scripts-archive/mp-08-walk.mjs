// W156 8.3b 容器内走查 · MP 08：13800002222 一次性页面验证码登录（R6），进入商户 OCR 页完成 mock 闭环。
// 原生 wx.chooseImage 在基础库 3.18.2 不可用（W154 记录），故运行时注入 wx.chooseImage 返回沙箱测试图；不 mock 网络响应、不改源码。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';
const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/08/mp`;
const SHOTS = `${ROOT}/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/shots`;
const INPUT = `${ROOT}/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/test-input/aicore-declared-20x20.png`;
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const ANSWER = process.argv[2] || '';
if (!/^[A-Z0-9]{4}$/.test(ANSWER)) { console.error('bad answer'); process.exit(64); }
const CAPTURE = JSON.parse(fs.readFileSync(`${OUT}/01-capture.json`, 'utf8'));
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
const result = {
  task: 'W160 / W156 8.3b 容器内走查 · MP 08 商户 OCR（13800002222 一次性页面验证码登录，R6）',
  client: 'wechat-devtools + miniprogram-automator', automatorEndpoint: 'ws://127.0.0.1:9420',
  distUnderTest: '.tmp/w156/mp-18081', apiBaseExpected: 'http://127.0.0.1:18081/api/v1', startedAt: at(),
  capture: { captchaId: CAPTURE.captcha.request.captchaId, imageSha256: CAPTURE.captcha.rendered.sha256, at: CAPTURE.captcha.at, expireAt: CAPTURE.captcha.request.expireAt },
  r6: 'R6：本轮仅做一次页面验证码登录（账号 13800002222），登录后 OCR 选取/上传/提交/轮询复用同一会话，不重复解验证码；验证码为 Bot 主色分离 ASCII 位图目视转写（非 OCR、非真人目视），未调用 test-answer。',
  fileSelectionMock: { method: '运行时注入 wx.chooseImage 返回沙箱测试图路径；原生 API 在 3.18.2 为 undefined（W154 记录）；不 mock wx.request/wx.uploadFile 响应、不改前端、不改源码', inputFile: 'test-input/aicore-declared-20x20.png', sha256: sha256(fs.readFileSync(INPUT)), bytes: fs.statSync(INPUT).size },
  testAnswerNote: '不调用 /acc/captcha/test-answer。', answerNotRecorded: true,
};
const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const currentInfo = async () => mp.evaluate(() => { const ps = getCurrentPages(); return { at: Date.now(), route: ps.length ? ps[ps.length - 1].route : null, stack: ps.map((p) => p.route) }; });
const pageOfRoute = async () => { const ps = await mp.pageStack(); return ps.length ? ps[ps.length - 1] : await mp.currentPage(); };
const waitFor = async (fn, ms, label) => { const start = Date.now(); let last; while (Date.now() - start < ms) { try { const v = await fn(); if (v) return v; } catch (e) { last = String((e && e.message) || e); } await sleep(300); } throw new Error(`timeout: ${label}${last ? ' ' + last : ''}`); };
const getLog = async () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w156 && globalThis.__w156.log) || [])));
const getConsoleErrors = async () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w156 && globalThis.__w156.console && globalThis.__w156.console.errors) || [])));
const setPhase = async (p) => mp.evaluate((x) => { if (globalThis.__w156) globalThis.__w156.phase = x; return true; }, p);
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
    const origUp = state.orig.uploadFile;
    wx.uploadFile = function (opts) {
      const rec = { kind: 'uploadFile', method: 'POST', url: String(opts.url || ''), filePath: String(opts.filePath || ''), name: opts.name || null, formData: opts.formData || null, startedAt: Date.now(), status: null, ok: null, resBody: null, fail: null, ms: null, phase: state.phase || null };
      state.log.push(rec);
      const done = (which, x) => { rec.ms = Date.now() - rec.startedAt; rec.which = which; if (which === 'success') { rec.status = x.statusCode; rec.ok = x.statusCode >= 200 && x.statusCode < 300; rec.resBody = x.data === undefined ? null : x.data; } else rec.fail = x && (x.errMsg || String(x)); };
      return origUp.call(wx, Object.assign({}, opts, { success: (a) => { done('success', a); if (opts.success) opts.success(a); }, fail: (a) => { done('fail', a); if (opts.fail) opts.fail(a); } }));
    };
    state.installed = true;
    return true;
  });
}
const shot = async (name) => { const file = `${SHOTS}/${name}`; for (let i = 1; i <= 4; i++) { try { await mp.screenshot({ path: file }); await sleep(300); result.screenshots = result.screenshots || []; result.screenshots.push({ file: `shots/${name}`, bytes: fs.statSync(file).size, at: at(), attempt: i }); return name; } catch (e) { console.log('screenshot failed', name, i, String((e && e.message) || e).split('\n')[0]); await sleep(2000); } } throw new Error('screenshot failed: ' + name); };
const curPageText = async () => { try { const p = await pageOfRoute(); const el = await p.$('*'); return el ? await el.text() : ''; } catch (e) { return ''; } };
const allAnywhere = async (sel) => { const p = await pageOfRoute(); if (!p) return []; const out = []; try { for (const h of (await p.$$('*[u-i]')) || []) { try { out.push(...((await h.$$(sel)) || [])); } catch {} } } catch {} try { out.push(...((await p.$$(sel)) || [])); } catch {} return out; };
const findAnywhere = async (sel) => { for (const el of await allAnywhere(sel)) if (el) return el; return null; };
const has = async (sel) => !!(await findAnywhere(sel));
const tap = async (sel) => { const el = await findAnywhere(sel); if (!el) throw new Error('element not found: ' + sel); await el.tap(); return el; };
const latest = async (re, method, phase) => { const logs = await getLog(); const f = logs.filter((r) => re.test(r.url) && (!method || r.method === method) && (!phase || r.phase === phase) && r.which !== undefined); return f.length ? f[f.length - 1] : null; };
const saveWalk = () => { if (!fs.existsSync(OUT)) return; fs.writeFileSync(`${OUT}/walk.partial.json`, JSON.stringify(sanitize(result), null, 2) + '\n'); };
try {
  result.env = await mp.evaluate(() => { let account = null; try { account = wx.getAccountInfoSync(); } catch {} const sys = (() => { try { return wx.getSystemInfoSync(); } catch { return {}; } })(); return { account, SDKVersion: sys.SDKVersion, platform: sys.platform, model: sys.model, version: sys.version, system: sys.system }; });
  await installProbe();
  await mp.evaluate(() => { globalThis.__w156.log = []; globalThis.__w156.phase = 'login'; globalThis.__w156.console.errors = []; });
  // ---- 01 登录（仅此一次页面验证码）----
  const route0 = await currentInfo();
  if (route0.route !== 'pages/login/index') throw new Error('当前不在登录页: ' + JSON.stringify(route0));
  const page = await pageOfRoute();
  const img = await page.$('.login__captcha-image'); const src = img ? await img.attribute('src') : '';
  const dec = decodeImage(src);
  if (!dec) throw new Error('当前验证码不是 data-url');
  const currentSha = sha256(dec.bytes);
  result.login = { at: at(), routeBefore: route0, captchaRenderedSha256: currentSha, matchesCapture: currentSha === CAPTURE.captcha.rendered.sha256, captchaIdFromCapture: CAPTURE.captcha.request.captchaId };
  if (currentSha !== CAPTURE.captcha.rendered.sha256) {
    fs.writeFileSync(`${OUT}/02-login-captcha-mismatch.png`, dec.bytes);
    throw new Error(`页面验证码与 01-capture 落盘图不一致 current=${currentSha} saved=${CAPTURE.captcha.rendered.sha256}`);
  }
  const inputs = await page.$$('.login__input');
  if (!inputs || inputs.length !== 2) throw new Error('登录输入框数量 ' + (inputs ? inputs.length : 0));
  await inputs[0].input('13800002222'); await inputs[1].input(ANSWER);
  const filled = [await inputs[0].value(), await inputs[1].value()];
  if (filled[0] !== '13800002222' || String(filled[1]).length !== 4) throw new Error('输入框值与预期不一致');
  result.login.phone = '13800002222'; result.login.answerLength = 4; result.login.answerNotRecorded = true;
  await shot('W160-MP-08-02-login-filled.png');
  const submit = await page.$('.login__submit'); if (!submit) throw new Error('未找到 .login__submit');
  await submit.tap();
  const landed = await waitFor(async () => { const r = await currentInfo(); return r.route === 'pages/mine/index' ? r : null; }, 25000, 'mine after login');
  await sleep(1200);
  result.login.routeAfter = landed; result.login.landedMine = true;
  result.login.requests = (await getLog()).filter((r) => r.phase === 'login').map((r) => ({ method: r.method, url: r.url, status: r.status, ok: r.ok, fail: r.fail, ms: r.ms, data: r.data ? sanitize(r.data) : null, resBody: r.resBody ? sanitize(r.resBody) : null, tokenMeta: r.resBody ? tokenMeta(r.resBody) : [], startedAtIso: new Date(r.startedAt).toISOString() }));
  await shot('W160-MP-08-03-mine-after-login.png');
  result.login.storage = await mp.evaluate(() => { const g = (k) => { try { return wx.getStorageSync(k); } catch { return null; } }; return { keys: wx.getStorageInfoSync().keys, hasAccessToken: !!g('msz.miniprogram.session.access-token'), hasRefreshToken: !!g('msz.miniprogram.session.refresh-token'), accessExpiresAt: g('msz.miniprogram.session.access-expires-at') }; });
  result.login.verifyCall = result.login.requests.find((r) => /\/acc\/captcha\/verify/.test(r.url));
  result.login.loginCall = result.login.requests.find((r) => /\/acc\/auth\/miniprogram\/login/.test(r.url));
  fs.writeFileSync(`${OUT}/02-login-requests.json`, JSON.stringify(sanitize(result.login), null, 2) + '\n');
  console.log('LOGIN OK', JSON.stringify({ route: result.login.routeAfter.route, verifyStatus: result.login.verifyCall?.status, verifyBody: result.login.verifyCall?.resBody, loginStatus: result.login.loginCall?.status, loginBody: result.login.loginCall?.resBody, requests: result.login.requests.map((r) => `${r.method} ${r.url.split('?')[0]} ${r.status ?? r.fail}`) }));
  // ---- 进入商户 OCR ----
  await mp.evaluate(() => { globalThis.__w156.phase = 'ocr-enter'; });
  await sleep(1200);
  const enterEl = await findAnywhere('[data-entry="merchant-ocr"]');
  if (!enterEl) { const t = await curPageText(); fs.writeFileSync(`${OUT}/03-mine-no-ocr.txt`, t); throw new Error('我的页未找到商户 OCR 入口'); }
  await enterEl.tap();
  await waitFor(async () => (await currentInfo()).route === 'pages/merchant/ocr/index', 20000, 'merchant ocr route');
  await waitFor(async () => has('.ocr-page'), 15000, 'ocr page element');
  await sleep(1200);
  result.ocrEnter = { at: at(), route: await currentInfo(), chooseApiBefore: await mp.evaluate(() => typeof wx.chooseImage), pageText: (await curPageText()).slice(0, 2000), screenshot: await shot('W160-MP-08-04-ocr-before-pick.png') };
  fs.writeFileSync(`${OUT}/03-ocr-before-pick.txt`, await curPageText());
  // ---- 测试图写入沙箱 + 注入 chooseImage ----
  const b64 = fs.readFileSync(INPUT).toString('base64');
  const written = await mp.evaluate((b64) => { const f = wx.getFileSystemManager(); const p = `${wx.env.USER_DATA_PATH}/w160-aicore-declared-20x20.png`; f.writeFileSync(p, b64, 'base64'); const back = f.readFileSync(p, 'base64'); const st = f.statSync(p); return { path: p, readBack: back, size: st && st.size }; }, b64);
  const sandboxSha = sha256(Buffer.from(written.readBack, 'base64'));
  result.fileSelectionMock.sandboxPath = written.path; result.fileSelectionMock.sandboxSize = written.size; result.fileSelectionMock.sandboxSha256 = sandboxSha; result.fileSelectionMock.sandboxMatchesInput = sandboxSha === result.fileSelectionMock.sha256;
  if (!result.fileSelectionMock.sandboxMatchesInput) throw new Error('沙箱测试图与输入文件 sha 不一致');
  result.wxChooseImage = await mp.evaluate((sbx) => { const before = { typeofValue: typeof wx.chooseImage, inKeys: Object.keys(wx).includes('chooseImage'), sdkVersion: wx.getSystemInfoSync().SDKVersion }; let injectError = null; try { wx.chooseImage = function (options) { const ret = { tempFiles: [{ path: sbx.path, size: sbx.size, name: 'aicore-declared-20x20.png' }] }; if (options && typeof options.success === 'function') options.success(ret); return undefined; }; } catch (e) { injectError = String((e && e.message) || e); } return { ...before, injectError, afterTypeof: typeof wx.chooseImage }; }, { path: written.path, size: written.size });
  await mp.evaluate(() => { globalThis.__w156.phase = 'ocr-pick'; });
  await sleep(300);
  const pick = await findAnywhere('.ocr-page__pick'); if (!pick) throw new Error('未找到 .ocr-page__pick');
  await pick.tap();
  const picked = await waitFor(async () => { const logs = await getLog(); const up = logs.filter((r) => /\/aicore\/ocr\/uploads/.test(r.url) && r.method === 'POST' && r.phase === 'ocr-pick' && r.status !== null); const direct = logs.filter((r) => /\/aicore\/mock-oss\//.test(r.url) && r.phase === 'ocr-pick' && r.which !== undefined); return up.length && direct.length ? { up: up[up.length - 1], direct: direct[direct.length - 1] } : null; }, 45000, 'uploads and mock-oss terminal');
  await sleep(1500);
  const at2 = at();
  result.ocr = { at: at2, uploads: { method: picked.up.method, url: picked.up.url, status: picked.up.status, ms: picked.up.ms, requestBody: picked.up.data, responseCode: picked.up.resBody && picked.up.resBody.code, imageKey: picked.up.resBody && picked.up.resBody.data && picked.up.resBody.data.imageKey, uploadUrlHost: (() => { try { return new URL(picked.up.resBody.data.uploadUrl).host; } catch { return null; } })(), uploadUrlPath: (() => { try { return new URL(picked.up.resBody.data.uploadUrl).pathname; } catch { return null; } })() }, directUpload: { kind: picked.direct.kind, method: picked.direct.method, url: picked.direct.url, urlHost: (() => { try { return new URL(picked.direct.url).host; } catch { return null; } })(), status: picked.direct.status, ok: picked.direct.ok, ms: picked.direct.ms, fail: picked.direct.fail, resBody: typeof picked.direct.resBody === 'string' ? picked.direct.resBody.slice(0, 500) : picked.direct.resBody, filePath: picked.direct.filePath || null, name: picked.direct.name || null }, afterUpload: { pickText: await (async () => { const e = await findAnywhere('.ocr-page__pick'); return e ? await e.text() : null; })(), submitDisabledAttr: await (async () => { const e = await findAnywhere('.ocr-page__submit'); return e ? await e.attribute('disabled') : null; })(), pageText: await curPageText(), screenshot: await shot('W160-MP-08-05-ocr-after-upload.png') } };
  fs.writeFileSync(`${OUT}/04-ocr-after-upload.txt`, await curPageText());
  if (!(picked.up.status >= 200 && picked.up.status < 300) || picked.up.resBody?.code !== 0) throw new Error('uploads 未成功: ' + JSON.stringify({ status: picked.up.status, code: picked.up.resBody && picked.up.resBody.code, fail: picked.up.fail }));
  if (!(picked.direct.ok === true && picked.direct.status === 200)) throw new Error('页面直传 mock-oss 未成功: ' + JSON.stringify({ kind: picked.direct.kind, status: picked.direct.status, fail: picked.direct.fail }));
  // ---- 提交 OCR（恰一次）----
  await setPhase('ocr-submit');
  const submit2 = await findAnywhere('.ocr-page__submit'); if (!submit2) throw new Error('未找到 .ocr-page__submit');
  await submit2.tap();
  const ocrRec = await waitFor(async () => await latest(/\/aicore\/ocr(\?|$)/, 'POST', 'ocr-submit'), 30000, 'OCR submit response');
  result.ocr.submit = { at: at(), method: ocrRec.method, url: ocrRec.url, status: ocrRec.status, ms: ocrRec.ms, request: ocrRec.data ? sanitize(ocrRec.data) : null, responseCode: ocrRec.resBody && ocrRec.resBody.code, responseMessage: ocrRec.resBody && ocrRec.resBody.message, dataStatus: ocrRec.resBody && ocrRec.resBody.data && ocrRec.resBody.data.status, taskId: ocrRec.resBody && ocrRec.resBody.data && ocrRec.resBody.data.taskId };
  if (!(ocrRec.status === 200 || ocrRec.status === 202) || !(ocrRec.resBody && ocrRec.resBody.code === 0) || !result.ocr.submit.taskId) throw new Error('OCR 提交未返回 taskId');
  const taskId = result.ocr.submit.taskId;
  const taskDone = await waitFor(async () => { const logs = await getLog(); const f = logs.filter((r) => new RegExp(`/aicore/(tasks|ocr/tasks)/${taskId}`).test(r.url) && r.method === 'GET' && r.resBody && r.resBody.data && ['SUCCEEDED', 'FAILED', 'EXPIRED', 'CANCELED'].includes(r.resBody.data.status)); return f.length ? f[f.length - 1] : null; }, 45000, 'task terminal');
  result.ocr.task = { at: at(), method: taskDone.method, url: taskDone.url, status: taskDone.status, dataStatus: taskDone.resBody.data.status, response: sanitize(taskDone.resBody) };
  await waitFor(async () => has('.ocr-result'), 20000, 'ocr result element');
  await sleep(1500);
  const resultText = await curPageText();
  result.ocr.result = { at: at(), route: await currentInfo(), text: resultText, screenshot: await shot('W160-MP-08-06-ocr-result.png') };
  fs.writeFileSync(`${OUT}/05-ocr-result.txt`, resultText);
  // ---- 汇总 ----
  const logs = await getLog();
  result.requests = logs.map((r) => ({ ...sanitize(r), startedAtIso: new Date(r.startedAt).toISOString(), tokenMeta: r.resBody ? tokenMeta(r.resBody) : [] }));
  result.counters = { requestCalls: logs.filter((r) => r.kind === 'request').length, uploadFileCalls: logs.filter((r) => r.kind === 'uploadFile').length, uploadsPosts: logs.filter((r) => r.method === 'POST' && /\/aicore\/ocr\/uploads/.test(r.url)).length, mockOssCalls: logs.filter((r) => /\/aicore\/mock-oss\//.test(r.url)).length, exactOcrPostCalls: logs.filter((r) => r.method === 'POST' && /\/aicore\/ocr(\?|$)/.test(r.url)).length, tasksGets: logs.filter((r) => r.method === 'GET' && new RegExp(`/aicore/(tasks|ocr/tasks)/${taskId}`).test(r.url)).length, ossExampleComCalls: logs.filter((r) => /oss\.example\.com/i.test(r.url)).length, ossExampleComFailures: logs.filter((r) => /oss\.example\.com/i.test(r.url) && r.which !== 'success').length, testAnswerCalls: logs.filter((r) => /test-answer/i.test(r.url)).length, refreshCalls: logs.filter((r) => /\/acc\/auth\/refresh/.test(r.url)).length };
  result.hostPorts = logs.reduce((m, r) => { try { const h = new URL(r.url); const k = h.host; m[k] = (m[k] || 0) + 1; } catch {} return m; }, {});
  result.consoleErrors = await getConsoleErrors();
  result.finishedAt = at();
  result.verdicts = { ocrPostsExactlyOne: result.counters.exactOcrPostCalls === 1, postStatus202or200: [200, 202].includes(ocrRec.status), codeZero: ocrRec.resBody && ocrRec.resBody.code === 0, taskTerminalSucceeded: result.ocr.task.dataStatus === 'SUCCEEDED', resultPresent: /识别完成|确认无误|置信度/.test(resultText), ossExampleComZero: result.counters.ossExampleComCalls === 0 && result.counters.ossExampleComFailures === 0, testAnswerZero: result.counters.testAnswerCalls === 0 };
  fs.writeFileSync(`${OUT}/walk.json`, JSON.stringify(sanitize(result), null, 2) + '\n');
  fs.writeFileSync(`${OUT}/requests.json`, JSON.stringify(sanitize(result.requests), null, 2) + '\n');
  fs.writeFileSync(`${OUT}/walk.txt`, [
    `at=${result.startedAt}->${result.finishedAt}`, `login route=${route0.route}->${landed.route} phone=13800002222 (answer not recorded)`, `login verify=${result.login.verifyCall?.status} login=${result.login.loginCall?.status}`, `ocr route=${result.ocrEnter.route.route}`, `uploads POST=${result.counters.uploadsPosts} status=${picked.up.status} imageKey=${result.ocr.uploads.imageKey}`, `mock-oss host=${result.ocr.directUpload.urlHost} status=${picked.direct.status}`, `OCR POST=${result.counters.exactOcrPostCalls} status=${ocrRec.status} code=${ocrRec.resBody && ocrRec.resBody.code} taskId=${taskId}`, `tasks GET=${result.counters.tasksGets} terminal=${result.ocr.task.dataStatus}`, `counters=${JSON.stringify(result.counters)}`, `hostPorts=${JSON.stringify(result.hostPorts)}`, `verdicts=${JSON.stringify(result.verdicts)}`, `resultText:\n${resultText}`, `consoleErrors=${result.consoleErrors.length}`, ...result.consoleErrors.map((e) => `  ${e.source}: ${e.text}`),
  ].join('\n') + '\n');
  console.log(JSON.stringify({ login: { verify: result.login.verifyCall?.status, login: result.login.loginCall?.status, routeAfter: landed.route }, counters: result.counters, uploads: { status: picked.up.status, imageKey: result.ocr.uploads.imageKey, uploadUrlHost: result.ocr.uploads.uploadUrlHost }, mockOss: { host: result.ocr.directUpload.urlHost, status: picked.direct.status }, submit: result.ocr.submit, task: result.ocr.task.dataStatus, verdicts: result.verdicts, hostPorts: result.hostPorts, resultText: resultText.slice(0, 700), consoleErrors: result.consoleErrors.length }, null, 1));
} catch (e) {
  result.error = String((e && e.stack) || e);
  try { result.routeAtFailure = await currentInfo(); fs.writeFileSync(`${OUT}/walk-failure.txt`, await curPageText()); await shot('W160-MP-90-walk-failed.png').catch(() => {}); result.consoleErrors = await getConsoleErrors(); } catch {}
  result.finishedAt = at(); fs.writeFileSync(`${OUT}/walk-failure.json`, JSON.stringify(sanitize(result), null, 2) + '\n'); console.error('FAILED', result.error); process.exitCode = 2;
} finally { try { await mp.disconnect(); } catch {} }
process.exit(process.exitCode || 0);
