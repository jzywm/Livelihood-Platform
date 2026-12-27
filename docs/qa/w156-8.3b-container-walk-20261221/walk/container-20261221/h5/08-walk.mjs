// W156 H5 08 商户 OCR mock 链路页面级走查（容器 H5 15173 → 容器网关 18081 → mock-oss 18083）。
// 登录：按 R6「一次性登录 + 复用登录态」，在本标签页用页面真实流程完成 13800002222（MERCHANT）一次验证码登录
// （答案由执行 Bot 从 capture.png 颜色分离 ASCII 位图转写，非 OCR、非 test-answer、不关验证码）；
// 之后全程复用该页面内存会话，不重复登录、不 reload（H5 会话角色只在内存，reload 会丢角色）。
// 仅取证：记录浏览器实际发出的 OPTIONS/POST、响应头（含 ACAO）、XHR 失败、console 报错、页面 DOM 与截图。
// 若 CORS 阻断导致上传失败，则原样记录，不绕过、不换 Origin、不改用宿主 aicore。
import fs from 'node:fs';
import path from 'node:path';
import { connectTarget, listTargets, sha256 } from '../cdp-lib.mjs';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const WROOT = path.resolve(OUT, '..');
const SHOTS = path.join(WROOT, 'shots');
const DEST = path.join(WROOT, '08', 'h5');
fs.mkdirSync(DEST, { recursive: true });
fs.mkdirSync(SHOTS, { recursive: true });
const answer = process.argv[2];
if (!/^[A-Za-z0-9]{4}$/.test(answer || '')) throw new Error('usage: node 08-walk.mjs <4-char captcha>');
const BASE = 'http://127.0.0.1:15173';
const API = 'http://127.0.0.1:18081/api/v1';
const MOBILE = '13800002222';
const PNG = path.join(WROOT, 'test-input', 'aicore-declared-20x20.png');
const PNG_BYTES = fs.statSync(PNG).size;
const PNG_SHA = sha256(fs.readFileSync(PNG));
if (PNG_BYTES !== 143 || PNG_SHA !== '6f97e14978b454d0f4ded5372d261fbd6a9e6eb03d0b24ba679f459d095bf720') {
  throw new Error(`test input mismatch size=${PNG_BYTES} sha=${PNG_SHA}`);
}
const meta = JSON.parse(fs.readFileSync(path.join(DEST, 'capture-meta.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();

// 脱敏工具（token 不入证据）。
const JWT = String.fromCharCode(101, 121, 74);
const JWT_RE = new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g');
const JWT_ANY = new RegExp(`${JWT}[A-Za-z0-9_-]{8,}`, 'g');
const SENSITIVE = /^(access.?token|refresh.?token|verify.?token|id.?token|token|captchatoken|authorization|password|passwd|secret|api.?key|session.?key|sessionkey)$/i;
function redactValue(value, key = '') {
  if (Array.isArray(value)) return value.map((v) => redactValue(v));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactValue(v, k);
    return out;
  }
  if (typeof value === 'string') {
    if (SENSITIVE.test(key)) return value.startsWith('[REDACTED') ? value : `[REDACTED:length=${value.length}]`;
    return value
      .replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]')
      .replace(JWT_RE, '[REDACTED:jwt]').replace(JWT_ANY, '[REDACTED:jwt]')
      .replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey|session_key)=)[^&"\s]+/gi, '$1[REDACTED]')
      .replace(/((?:Signature|X-Amz-Signature|OSSAccessKeyId|security-token)=)[^&\s"']+/gi, '$1[REDACTED]');
  }
  return value;
}
function redactText(text) {
  if (typeof text !== 'string') return text;
  try { return JSON.stringify(redactValue(JSON.parse(text))); } catch {
    return text
      .replace(/("(?:accessToken|refreshToken|access_token|refresh_token|verifyToken|idToken|token|captchaToken|sessionKey)"\s*:\s*")((?:\\.|[^"\\])*)(")/gi, (m, k, v, e) => k + (v.startsWith('[REDACTED') ? v : `[REDACTED:length=${v.length}]`) + e)
      .replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]')
      .replace(JWT_RE, '[REDACTED:jwt]').replace(JWT_ANY, '[REDACTED:jwt]');
  }
}
const redactUrl = (u) => String(u)
  .replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey|session_key)=)[^&]+/gi, '$1[REDACTED]')
  .replace(/([?&](?:Signature|X-Amz-Signature|OSSAccessKeyId|security-token)=)[^&]+/gi, '$1[REDACTED]');
const redactHeaders = (headers = {}) => Object.fromEntries(Object.entries(headers).map(([k, v]) => {
  if (/^(authorization|cookie|set-cookie)$/i.test(k)) return [k, '[REDACTED]'];
  return [k, redactValue(String(v), k)];
}));
const trunc = (s) => (typeof s === 'string' && s.length > 500000 ? s.slice(0, 500000) + '…[TRUNCATED]' : s);

const result = {
  task: 'W156 H5 08 商户 OCR mock 链路容器内页面级走查', base: BASE, api: API, account: MOBILE,
  startedAt: at(), browserEndpoint: 'http://127.0.0.1:5415', targetId: meta.targetId,
  png: { path: 'test-input/aicore-declared-20x20.png', bytes: PNG_BYTES, sha256: PNG_SHA, declared: 'aicore_redactions 声明测试图' },
  env: { entry: '容器 H5 nginx 15173（响应改写 API base 到 18081）', mockObjectStore: '容器 AICORE_MOCK_OBJECT_STORE_BASE_URL=http://127.0.0.1:18083（窗口期临时注入，容器内转发到宿主 8083 发布行）', note: '不向宿主 8083 直接发请求；走查请求由页面发出 → 容器 18081/18083' },
  session: { mode: 'R6 一次性页面验证码登录 + 复用登录态', account: MOBILE, note: 'H5 角色只在内存会话（@minsheng/shared getPrimaryRole），仅注入 localStorage 不会回填角色（见 attempt1-token-inject-role-missing：经营入口 fail-closed 隐藏）；故在页面完成一次 13800002222 验证码登录，随后全程复用该页面。未调用 test-answer，未关闭验证码。' },
  captchaRead: { value: answer, sourceImageSha256: meta.captcha.imageSha256, captchaId: meta.captcha.captchaId, source: '页面实际渲染的图形验证码（capture.png，Bot 颜色分离 ASCII 位图转写）', methodNote: '非 OCR、非真人手工读图；未调用 test-answer、未读取服务端日志。' },
  login: null, home: null, ocr: { entered: false },
};

const targets = await listTargets();
const target = targets.find((t) => t.id === meta.targetId);
if (!target) throw new Error(`capture tab ${meta.targetId} 不存在`);
const c = await connectTarget(target);
await c.send('Network.enable', { maxPostDataSize: 10 * 1024 * 1024 });
await c.send('Page.enable');
await c.send('Runtime.enable');
await c.send('Log.enable').catch(() => {});
await c.send('DOM.enable').catch(() => {});
await c.send('Page.setInterceptFileChooserDialog', { enabled: true });

const requests = [];
const byId = new Map();
const pending = [];
const consoleLogs = [];
const exceptions = [];
const fileChooserEvents = [];
let fileChooserHandled = null;
let seq = 0;
const pathOf = (u) => { try { return new URL(u).pathname; } catch { return ''; } };
const isRelevant = (u) => /\/api\/v1\//.test(u) || /127\.0\.0\.1:18083|localhost:18083|127\.0\.0\.1:8083|localhost:8083/.test(u) || /mock-oss/.test(u) || /oss\.example\.com/.test(u) || /test-answer/.test(u);
c.on((msg) => {
  const p = msg.params;
  if (msg.method === 'Page.fileChooserOpened') {
    fileChooserEvents.push({ at: at(), backendNodeId: p.backendNodeId, mode: p.mode });
    fileChooserHandled = (async () => {
      await c.send('DOM.setFileInputFiles', { files: [PNG], backendNodeId: p.backendNodeId });
      return { backendNodeId: p.backendNodeId, files: ['test-input/aicore-declared-20x20.png'], at: at() };
    })().catch((e) => ({ error: String((e && e.message) || e), backendNodeId: p.backendNodeId }));
    return;
  }
  if (msg.method === 'Network.requestWillBeSent') {
    const r = p.request;
    if (!isRelevant(r.url)) return;
    const rec = { seq: ++seq, requestId: p.requestId, url: redactUrl(r.url), rawUrlForMatch: r.url, method: r.method, headers: redactHeaders(r.headers), origin: r.headers?.Origin ?? r.headers?.origin ?? null, postData: redactText(r.postData ?? null), startedAt: at() };
    requests.push(rec);
    byId.set(p.requestId, rec);
  } else if (msg.method === 'Network.responseReceived') {
    const rec = byId.get(p.requestId);
    if (rec) {
      rec.status = p.response.status; rec.mimeType = p.response.mimeType;
      rec.responseHeaders = redactHeaders(p.response.headers);
      rec.acao = p.response.headers?.['access-control-allow-origin'] ?? p.response.headers?.['Access-Control-Allow-Origin'] ?? null;
      rec.corsError = p.response?.corsErrorStatus?.corsError ?? null;
      rec.corsErrorReason = p.response?.corsErrorStatus?.reason ?? null;
    }
  } else if (msg.method === 'Network.loadingFinished') {
    const rec = byId.get(p.requestId);
    if (rec && rec.method !== 'OPTIONS' && rec.responseBody === undefined) {
      pending.push(c.send('Network.getResponseBody', { requestId: p.requestId }).then((b) => {
        rec.responseBodyRaw = trunc(b.body); rec.responseBody = redactText(trunc(b.body)); rec.finishedAt = at();
      }).catch((e) => { rec.responseBodyError = String((e && e.message) || e); }));
    }
  } else if (msg.method === 'Network.loadingFailed') {
    const rec = byId.get(p.requestId); if (rec) { rec.failed = p.errorText; rec.blockedReason = p.blockedReason; rec.failedAt = at(); }
  } else if (msg.method === 'Runtime.consoleAPICalled') {
    if (['error', 'warning', 'assert'].includes(p.type)) consoleLogs.push({ at: at(), type: p.type, text: p.args?.map((a) => a.value ?? a.description).join(' ').slice(0, 4000) });
  } else if (msg.method === 'Runtime.exceptionThrown') {
    exceptions.push({ at: at(), text: (p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || '').slice(0, 4000) });
  } else if (msg.method === 'Log.entryAdded') {
    const e = p.entry;
    if (e && ['error', 'warning'].includes(e.level)) consoleLogs.push({ at: at(), type: `log.${e.level}`, text: `${e.text} ${e.url || ''}`.slice(0, 4000) });
  }
});
const flush = async () => { await Promise.allSettled(pending); pending.length = 0; };
const waitRec = async (fn, timeoutMs = 20000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const rec = requests.find((r) => fn(r) && typeof r.responseBody === 'string');
    if (rec) return rec;
    await sleep(200);
  }
  return null;
};
const waitUntil = async (fn, timeoutMs) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) { if (fn()) return true; await sleep(250); }
  return false;
};
const tryWait = async (expr, timeoutMs) => { try { return await c.waitFor(expr, timeoutMs); } catch { return false; } };
const shot = async (file, params = {}) => { const f = path.join(SHOTS, file); await c.screenshot(f, params); return f; };
const domOf = async () => await c.evaluate(`(() => ({
  hash: location.hash, url: location.href,
  ocrPage: !!document.querySelector('.ocr-page'),
  pickText: document.querySelector('.ocr-page__pick')?.innerText ?? null,
  submitDisabled: document.querySelector('.ocr-page__submit')?.disabled ?? null,
  submitText: document.querySelector('.ocr-page__submit')?.innerText ?? null,
  hint: document.querySelector('.ocr-page__hint')?.innerText ?? null,
  errorText: [...document.querySelectorAll('.ocr-page [class*=error], .ocr-page [class*=alert], .ocr-page [role=alert]')].map((e) => e.innerText).filter(Boolean),
  resultPresent: !!document.querySelector('.ocr-result'),
  bodyText: document.body.innerText,
}))()`);
const serializeRequests = () => requests.map(({ rawUrlForMatch, responseBodyRaw, ...r }) => r);
const writeOut = () => {
  fs.writeFileSync(path.join(DEST, 'result.json'), JSON.stringify(redactValue(result), null, 2) + '\n');
  fs.writeFileSync(path.join(DEST, 'requests.json'), JSON.stringify(redactValue(serializeRequests()), null, 2) + '\n');
  fs.writeFileSync(path.join(DEST, 'console.json'), JSON.stringify(redactValue({ consoleLogs, exceptions }), null, 2) + '\n');
};
const guard = setTimeout(() => {
  result.fatal = result.fatal || 'global-guard-360s';
  try { fs.writeFileSync(path.join(DEST, 'result.json'), JSON.stringify(redactValue(result), null, 2) + '\n'); fs.writeFileSync(path.join(DEST, 'requests.json'), JSON.stringify(redactValue(serializeRequests()), null, 2) + '\n'); } catch {}
  process.exit(2);
}, 360000);

try {
  // 0) 页面验证码与落盘图一致性
  const current = await c.evaluate(`(() => { const e = document.querySelector('.login__captcha-image'); const img = e && (e.tagName === 'IMG' ? e : e.querySelector('img')); return { src: img ? (img.currentSrc || img.src) : null, hash: location.hash, demoButtonPresent: !!document.querySelector('.login__demo') }; })()`);
  if (!current.src || !current.src.startsWith('data:')) throw new Error('当前页不是图形验证码 data-url');
  const currentSha = sha256(Buffer.from(current.src.replace(/^data:image\/\w+;base64,/, ''), 'base64'));
  if (currentSha !== meta.captcha.imageSha256) throw new Error(`页面验证码与落盘图不一致 current=${currentSha} saved=${meta.captcha.imageSha256}`);
  result.captchaRead.currentPageSha256 = currentSha;
  result.login = { hashBefore: current.hash, demoButtonPresent: current.demoButtonPresent, captcha: { sha256: currentSha, captchaId: meta.captcha.captchaId } };

  // 1) 页面真实流程登录：手机号 + 验证码 → verify → login（13800002222，MERCHANT）
  await c.typeInto(`document.querySelectorAll('.login__input input')[0]`, MOBILE);
  await c.typeInto(`document.querySelectorAll('.login__input input')[1]`, answer);
  const filled = await c.evaluate(`(() => [...document.querySelectorAll('.login__input input')].map((e) => e.value.length))()`);
  if (filled[0] !== 11 || filled[1] !== answer.length) throw new Error('输入框长度与预期不一致: ' + JSON.stringify(filled));
  await shot('W160-08-H5-01-login-filled.png');
  const seqBeforeLogin = seq;
  await c.clickElement('.login__submit');
  const verifyRec = await waitRec((r) => r.seq > seqBeforeLogin && /\/acc\/captcha\/verify/.test(r.url), 20000);
  const loginRec = await waitRec((r) => r.seq > seqBeforeLogin && /\/acc\/auth\/miniprogram\/login/.test(r.url), 25000);
  await flush();
  if (!verifyRec) throw new Error('未捕获 verify 请求');
  const verifyJson = verifyRec.responseBodyRaw ? redactValue(JSON.parse(verifyRec.responseBodyRaw)) : null;
  const loginJson = loginRec?.responseBodyRaw ? redactValue(JSON.parse(loginRec.responseBodyRaw)) : null;
  result.login.filledValueLengths = filled;
  result.login.verify = { seq: verifyRec.seq, method: verifyRec.method, url: verifyRec.url, status: verifyRec.status, body: verifyJson };
  result.login.login = loginRec ? { seq: loginRec.seq, method: loginRec.method, url: loginRec.url, status: loginRec.status, body: loginJson } : null;
  result.login.testAnswerCallsThisPhase = requests.filter((r) => /test-answer/i.test(r.url)).length;
  result.login.note = '验证码为 Bot 颜色分离 ASCII 位图转写后输入，非真人手工读图、非 OCR；未调用 test-answer。';
  writeOut();
  if (!loginRec) throw new Error('未捕获 login 请求（verify 响应已保存）');
  const verifyOk = verifyJson && verifyJson.code === 0 && verifyJson.data && verifyJson.data.success === true;
  if (!verifyOk) throw new Error('verify 未通过: ' + JSON.stringify(verifyJson));
  await shot('W160-08-H5-02-login-landed.png');
  result.login.landedHash = await c.evaluate('location.hash');

  // 2) 首页
  const homeOk = await tryWait("!!document.querySelector('.home-entry[data-entry=shops]')", 25000);
  await sleep(2000); await flush();
  const homeInfo = await c.evaluate(`(() => ({ hash: location.hash, url: location.href, entries: [...document.querySelectorAll('.home-entry')].map((e) => e.dataset.entry || null), bodyText: document.body.innerText }))()`);
  fs.writeFileSync(path.join(DEST, 'home-dom.txt'), homeInfo.bodyText);
  fs.writeFileSync(path.join(DEST, 'home-dom.html'), await c.evaluate('document.documentElement.outerHTML'));
  result.home = { landedOnHome: homeOk, hash: homeInfo.hash, entries: homeInfo.entries, bodyExcerpt: homeInfo.bodyText.slice(0, 1200), screenshot: await shot('W160-08-H5-03-home.png') };
  writeOut();
  if (!homeOk) throw new Error('登录后未落到首页');

  // 3) 我的 → 商户 OCR（此时经营入口应因 MERCHANT 内存角色可见）
  const mineEntry = await c.evaluate("!!document.querySelector('.home-entry[data-entry=mine]')");
  if (mineEntry) await c.clickElement('.home-entry[data-entry=mine]'); else await c.evaluate("location.hash='#/pages/mine/index'");
  await tryWait("!!document.querySelector('.mine-page, [data-entry=\"orders\"]')", 20000);
  await sleep(1200); await flush();
  const mineInfo = await c.evaluate(`(() => ({ hash: location.hash, entries: [...document.querySelectorAll('[data-entry]')].map((e) => e.dataset.entry), bodyText: document.body.innerText }))()`);
  fs.writeFileSync(path.join(DEST, 'mine-dom.txt'), mineInfo.bodyText);
  const ocrEntry = await c.evaluate("!!document.querySelector('[data-entry=\"merchant-ocr\"]')");
  result.mine = { hash: mineInfo.hash, entries: mineInfo.entries, merchantOcrPresent: ocrEntry, screenshot: await shot('W160-08-H5-04-mine.png') };
  writeOut();
  if (!ocrEntry) throw new Error('我的页未出现 [data-entry="merchant-ocr"]');
  await c.clickElement('[data-entry="merchant-ocr"]');
  const ocrPageOk = await tryWait("!!document.querySelector('.ocr-page__pick')", 20000);
  await sleep(1000); await flush();
  const beforeUpload = await domOf();
  fs.writeFileSync(path.join(DEST, 'ocr-before-dom.txt'), beforeUpload.bodyText);
  fs.writeFileSync(path.join(DEST, 'ocr-before-dom.html'), await c.evaluate('document.documentElement.outerHTML'));
  result.ocr.entered = ocrPageOk;
  result.ocr.beforeUpload = { ...beforeUpload, bodyText: beforeUpload.bodyText.slice(0, 1500), screenshot: await shot('W160-08-H5-05-ocr-before-upload.png') };
  writeOut();
  if (!ocrPageOk) throw new Error('未进入商户 OCR 页面（.ocr-page__pick 不可见）');

  // 4) 真实点击「选择证照图片」→ CDP fileChooser → 设专用带声明测试 PNG
  const seqBeforePick = seq;
  await c.clickElement('.ocr-page__pick');
  const fcStart = Date.now();
  while (Date.now() - fcStart < 15000 && fileChooserEvents.length === 0) await sleep(150);
  if (fileChooserEvents.length === 0) {
    const inputCount = await c.evaluate("document.querySelectorAll('input[type=file]').length");
    if (inputCount > 0) {
      await c.evaluate(`(() => { const i = document.querySelector('input[type=file]'); i.style.display='block'; return true; })()`);
      const doc = await c.send('DOM.getDocument', { depth: -1 });
      const q = await c.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' });
      await c.send('DOM.setFileInputFiles', { files: [PNG], nodeId: q.nodeId });
    } else {
      result.ocr.pickError = '未观察到 Page.fileChooserOpened，也无 input[type=file]';
    }
  }
  result.ocr.fileChooserEvents = fileChooserEvents;
  result.ocr.fileChooserHandled = await (fileChooserHandled ?? Promise.resolve(null));
  writeOut();

  // 5) 等待页面发起 uploads 签发与直传 mock-oss（给足 25s），无论成功失败都取证
  await waitUntil(() => requests.some((r) => r.seq > seqBeforePick && r.method === 'POST' && /\/api\/v1\/aicore\/ocr\/uploads$/.test(pathOf(r.rawUrlForMatch))), 20000);
  await waitUntil(() => requests.some((r) => r.seq > seqBeforePick && /mock-oss/.test(r.rawUrlForMatch)), 20000);
  await sleep(2500); await flush();
  const afterUpload = await domOf();
  fs.writeFileSync(path.join(DEST, 'ocr-after-upload-dom.txt'), afterUpload.bodyText);
  fs.writeFileSync(path.join(DEST, 'ocr-after-upload-dom.html'), await c.evaluate('document.documentElement.outerHTML'));
  result.ocr.afterUploadAttempt = { ...afterUpload, bodyText: afterUpload.bodyText.slice(0, 2000), screenshot: await shot('W160-08-H5-06-ocr-after-upload-attempt.png') };

  // 6) 尝试提交（仅当页面把提交按钮放开时；若仍禁用则记录禁用，不强行触发）
  const submitDisabledNow = await c.evaluate("document.querySelector('.ocr-page__submit')?.disabled ?? null");
  result.ocr.submitDisabledAfterUpload = submitDisabledNow;
  if (submitDisabledNow === false) {
    await c.clickElement('.ocr-page__submit');
    await waitUntil(() => requests.some((r) => r.seq > seqBeforePick && r.method === 'POST' && /\/api\/v1\/aicore\/ocr$/.test(pathOf(r.rawUrlForMatch))), 12000);
    await sleep(1500); await flush();
    const afterSubmit = await domOf();
    fs.writeFileSync(path.join(DEST, 'ocr-after-submit-dom.txt'), afterSubmit.bodyText);
    result.ocr.afterSubmitAttempt = { ...afterSubmit, bodyText: afterSubmit.bodyText.slice(0, 2000), screenshot: await shot('W160-08-H5-07-ocr-after-submit.png') };
  } else {
    result.ocr.afterSubmitAttempt = { attempted: false, reason: '上传未成功/页面保持禁用，未触发提交；页面表现见 afterUploadAttempt' };
  }
  writeOut();

  // 7) 汇总
  await flush();
  const mockOss = requests.filter((r) => /mock-oss/.test(r.rawUrlForMatch));
  const uploads = requests.filter((r) => /\/api\/v1\/aicore\/ocr\/uploads$/.test(pathOf(r.rawUrlForMatch)));
  const ocrPosts = requests.filter((r) => r.method === 'POST' && /\/api\/v1\/aicore\/ocr$/.test(pathOf(r.rawUrlForMatch)));
  const ocrTasks = requests.filter((r) => /\/api\/v1\/aicore\/tasks\//.test(pathOf(r.rawUrlForMatch)));
  const hostPorts = {};
  for (const r of requests) { try { const u = new URL(r.rawUrlForMatch); const k = u.host; hostPorts[k] = (hostPorts[k] || 0) + 1; } catch {} }
  result.network = {
    requestCount: requests.length,
    hostPorts,
    uploadsCalls: uploads.length,
    uploads: uploads.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status ?? null, failed: r.failed ?? null, acao: r.acao ?? null, postData: r.postData, responseBody: r.responseBody, corsError: r.corsError ?? null })),
    mockOssCalls: mockOss.length,
    mockOssDetails: mockOss.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status ?? null, failed: r.failed ?? null, blockedReason: r.blockedReason ?? null, acao: r.acao ?? null, corsError: r.corsError ?? null, corsErrorReason: r.corsErrorReason ?? null, origin: r.origin, postDataBytes: r.postData ? r.postData.length : null, responseBody: r.responseBody ?? null, finishedAt: r.finishedAt ?? null, failedAt: r.failedAt ?? null })),
    preflights: requests.filter((r) => r.method === 'OPTIONS').map((r) => ({ seq: r.seq, url: r.url, status: r.status ?? null, failed: r.failed ?? null, origin: r.origin, acao: r.acao ?? null, allowMethods: r.responseHeaders?.['access-control-allow-methods'] ?? null, allowHeaders: r.responseHeaders?.['access-control-allow-headers'] ?? null, corsError: r.corsError ?? null, corsErrorReason: r.corsErrorReason ?? null })),
    exactOcrPostCalls: ocrPosts.length,
    ocrPosts: ocrPosts.map((r) => ({ seq: r.seq, status: r.status ?? null, body: r.responseBody ?? null })),
    tasksGetCalls: ocrTasks.length,
    ossExampleComCalls: requests.filter((r) => /oss\.example\.com/.test(r.rawUrlForMatch)).length,
    ossExampleComFailures: requests.filter((r) => /oss\.example\.com/.test(r.rawUrlForMatch) && (r.failed || (r.status && r.status >= 400))).length,
    testAnswerCalls: requests.filter((r) => /test-answer/.test(r.rawUrlForMatch)).length,
    host8083DirectCalls: requests.filter((r) => /:8083\//.test(r.rawUrlForMatch)).length,
    rows: requests.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status ?? null, failed: r.failed ?? null, acao: r.acao ?? null, origin: r.origin ?? null })),
  };
  result.console = { errorOrWarn: consoleLogs, exceptionCount: exceptions.length, exceptions };
  result.outcome = {
    uploadSucceeded: uploads.some((r) => r.status === 200) && mockOss.some((r) => r.status === 200 && r.method === 'POST'),
    note: 'H5 08 走查结果以页面实际表现为准：mock-oss scoped CORS 白名单仅 5173；若 18083 响应无 ACAO=15173 则 XHR 读不到响应 → 页面报上传失败。服务器是否命中以容器 aicore 日志为准。',
  };
  result.finishedAt = at();
  writeOut();
  clearTimeout(guard);
  const summary = {
    at: result.finishedAt, outcome: result.outcome, login: { verifyStatus: result.login?.verify?.status, loginStatus: result.login?.login?.status, verifyOk: result.login?.verify?.body?.data?.success, role: result.login?.login?.body?.data?.role, accountId: result.login?.login?.body?.data?.accountId, landsOn: result.login?.landedHash },
    home: result.home?.landedOnHome, mineEntries: result.mine?.entries, ocrEntered: result.ocr?.entered,
    uploadsCalls: result.network.uploadsCalls, mockOssCalls: result.network.mockOssCalls, exactOcrPostCalls: result.network.exactOcrPostCalls,
    hostPorts: result.network.hostPorts, preflights: result.network.preflights,
    mockOssDetails: result.network.mockOssDetails.map((m) => ({ seq: m.seq, method: m.method, url: m.url, status: m.status, failed: m.failed, acao: m.acao, corsError: m.corsError, corsErrorReason: m.corsErrorReason, origin: m.origin })),
    uploads: result.network.uploads.map((m) => ({ seq: m.seq, status: m.status, failed: m.failed, acao: m.acao })),
    afterUpload: { pickText: result.ocr.afterUploadAttempt?.pickText, submitDisabled: result.ocr.afterUploadAttempt?.submitDisabled, hint: result.ocr.afterUploadAttempt?.hint, errorText: result.ocr.afterUploadAttempt?.errorText },
    afterSubmitAttempted: result.ocr.afterSubmitAttempt?.attempted, consoleErrorCount: consoleLogs.length, consoleErrors: consoleLogs.slice(-8),
  };
  fs.writeFileSync(path.join(DEST, 'summary.json'), JSON.stringify(redactValue(summary), null, 2) + '\n');
  console.log(JSON.stringify(redactValue(summary), null, 2));
  process.exit(0);
} catch (e) {
  result.error = String((e && e.stack) || e);
  result.finishedAt = at();
  try { writeOut(); } catch {}
  console.log(JSON.stringify({ error: result.error, requests: requests.length, consoleErrors: consoleLogs.slice(-5) }, null, 2));
  clearTimeout(guard);
  process.exit(1);
}
