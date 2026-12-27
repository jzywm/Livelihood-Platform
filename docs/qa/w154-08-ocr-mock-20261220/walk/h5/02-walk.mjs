// W155 H5 08 商户 OCR mock 闭环页面走查：Bot 读图答案登录 → 首页 → 我的 → 商户 OCR →
// 页面选图（CDP fileChooser 拦截，文件为专用带声明测试 PNG）→ 页面直传本机 mock-oss →
// 页面提交 /aicore/ocr → 页面轮询 tasks → 页面渲染结果字段。
// 只取证，不改页面/接口、不 mock 响应、不调用 test-answer、不手工写库。
import fs from 'node:fs';
import path from 'node:path';
import { connectH5Page, redactHeaders, sha256 } from '../cdp-lib.mjs';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const SHOTS = path.resolve(OUT, '../shots');
const answer = process.argv[2];
if (!/^[A-Za-z0-9]{4}$/.test(answer || '')) throw new Error('usage: node 02-walk.mjs <4-char captcha>');
const capturePhase = JSON.parse(fs.readFileSync(path.join(OUT, 'captcha-phase.json'), 'utf8'));
const PNG = path.resolve(OUT, '../test-input/aicore-declared-20x20.png');
const PNG_BYTES = fs.statSync(PNG).size;
const PNG_SHA = sha256(fs.readFileSync(PNG));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
fs.mkdirSync(SHOTS, { recursive: true });
if (PNG_BYTES !== 143 || PNG_SHA !== '6f97e14978b454d0f4ded5372d261fbd6a9e6eb03d0b24ba679f459d095bf720') {
  throw new Error(`test input mismatch size=${PNG_BYTES} sha=${PNG_SHA}`);
}

const c = await connectH5Page();
await c.send('Network.enable', { maxPostDataSize: 10 * 1024 * 1024 });
await c.send('Page.enable');
await c.send('Runtime.enable');
await c.send('Log.enable').catch(() => {});
await c.send('Page.setInterceptFileChooserDialog', { enabled: true });
await c.send('DOM.enable').catch(() => {});

const requests = [];
const byId = new Map();
const pending = [];
const consoleLogs = [];
const exceptions = [];
const fileChooserEvents = [];
let fileChooserHandled = null;
let seq = 0;
const isRelevant = (u) => /\/api\/v1\//.test(u) || /127\.0\.0\.1:8083|localhost:8083/.test(u) || /oss\.example\.com/.test(u) || /test-answer/.test(u);
const trunc = (s) => (typeof s === 'string' && s.length > 500000 ? s.slice(0, 500000) + '…[TRUNCATED]' : s);
function redactValue(value, key = '') {
  if (Array.isArray(value)) return value.map((v) => redactValue(v));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactValue(v, k);
    return out;
  }
  if (typeof value === 'string') {
    if (/^(access.?token|refresh.?token|verify.?token|token|captchaToken|authorization|password|secret|api.?key|session.?key)$/i.test(key)) return `[REDACTED:length=${value.length}]`;
    if (/(^image$|Image$)/.test(key) && value.length > 500) {
      const m = value.match(/^data:image\/(\w+);base64,(.*)$/s);
      if (m) { const b = Buffer.from(m[2], 'base64'); return `[IMAGE:format=${m[1]};bytes=${b.length};sha256=${sha256(b)}]`; }
      return `[IMAGE:length=${value.length};sha256=${sha256(Buffer.from(value))}]`;
    }
    return value.replace(/Bearer\s+[A-Za-z0-9._~+\/=-]{10,}/gi, 'Bearer [REDACTED]').replace(/Signature=[^&\s"']+/gi, 'Signature=[REDACTED]');
  }
  return value;
}
function redactText(text) {
  if (typeof text !== 'string') return text;
  try { return JSON.stringify(redactValue(JSON.parse(text))); } catch {
    return text.replace(/("(?:accessToken|refreshToken|access_token|refresh_token|verifyToken|token|captchaToken)"\s*:\s*")[^"]*(")/g, '$1[REDACTED]$2')
      .replace(/Bearer\s+[A-Za-z0-9._~+\/=-]{10,}/gi, 'Bearer [REDACTED]').replace(/Signature=[^&\s"']+/gi, 'Signature=[REDACTED]');
  }
}
const redactUrl = (u) => String(u).replace(/([?&]Signature=)[^&]+/gi, '$1[REDACTED]');
c.on((msg) => {
  const p = msg.params;
  if (msg.method === 'Page.fileChooserOpened') {
    fileChooserEvents.push({ at: at(), backendNodeId: p.backendNodeId, mode: p.mode });
    fileChooserHandled = (async () => {
      await c.send('DOM.setFileInputFiles', { files: [PNG], backendNodeId: p.backendNodeId });
      return { backendNodeId: p.backendNodeId, files: [PNG], at: at() };
    })().catch((e) => ({ error: String((e && e.message) || e), backendNodeId: p.backendNodeId }));
    return;
  }
  if (msg.method === 'Network.requestWillBeSent') {
    const r = p.request;
    if (!isRelevant(r.url)) return;
    const rec = { seq: ++seq, requestId: p.requestId, url: redactUrl(r.url), rawUrlForMatch: r.url, method: r.method, headers: redactHeaders(r.headers), postData: redactText(r.postData ?? null), startedAt: at() };
    requests.push(rec);
    byId.set(p.requestId, rec);
  } else if (msg.method === 'Network.responseReceived') {
    const rec = byId.get(p.requestId);
    if (rec) { rec.status = p.response.status; rec.mimeType = p.response.mimeType; rec.responseHeaders = redactHeaders(p.response.headers); }
  } else if (msg.method === 'Network.loadingFinished') {
    const rec = byId.get(p.requestId);
    if (rec && rec.responseBody === undefined && rec.method !== 'OPTIONS') {
      pending.push(c.send('Network.getResponseBody', { requestId: p.requestId }).then((b) => {
        rec.responseBodyRaw = trunc(b.body); rec.responseBody = redactText(trunc(b.body));
      }).catch((e) => { rec.responseBodyError = String((e && e.message) || e); }));
    }
  } else if (msg.method === 'Network.loadingFailed') {
    const rec = byId.get(p.requestId); if (rec) { rec.failed = p.errorText; rec.blockedReason = p.blockedReason; }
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
const tryWait = async (expr, timeoutMs) => { try { return await c.waitFor(expr, timeoutMs); } catch { return false; } };
const shot = async (file, params = {}) => { const f = path.join(SHOTS, file); await c.screenshot(f, params); return f; };
const setNative = async (sel, value) => c.evaluate(`(() => {
  const e = document.querySelector(${JSON.stringify(sel)});
  if (!e) return 'missing';
  const input = e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' ? e : e.querySelector('input,textarea');
  if (!input) return 'no-inner-input';
  const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const s = Object.getOwnPropertyDescriptor(proto, 'value').set;
  s.call(input, ${JSON.stringify(value)});
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return input.value;
})()`);
const pathOf = (u) => { try { return new URL(u, 'http://127.0.0.1:8081').pathname; } catch { return ''; } };
const result = {
  task: 'W155 H5 08 商户 OCR mock 闭环页面级复走', startedAt: at(), account: '13800002222',
  testInput: { file: 'test-input/aicore-declared-20x20.png', size: PNG_BYTES, sha256: PNG_SHA },
  captchaRead: null, login: null, home: null, ocr: { entered: false }, failure: null,
};
const writeJson = (name, obj) => fs.writeFileSync(path.join(OUT, name), JSON.stringify(obj, null, 2));
const writeResult = (extra = {}) => writeJson('walk.json', { ...result, ...extra });

try {
  // 0) 页面图与第一步落盘图一致性
  const current = await c.evaluate(`(() => { const e = document.querySelector('.login__captcha-image'); const img = e && (e.tagName === 'IMG' ? e : e.querySelector('img')); return { src: img ? (img.currentSrc || img.src) : null, hash: location.hash }; })()`);
  if (!current.src || !current.src.startsWith('data:')) throw new Error('当前页不是图形验证码 data-url');
  const currentSha = sha256(Buffer.from(current.src.replace(/^data:image\/\w+;base64,/, ''), 'base64'));
  if (currentSha !== capturePhase.image.sha256) throw new Error(`页面验证码与落盘图不一致 current=${currentSha} saved=${capturePhase.image.sha256}`);
  result.captchaRead = { value: answer, sourceImageSha256: currentSha, captchaId: capturePhase.captchaId, source: '页面实际渲染的图形验证码（Bot 将 PNG 主色分离为 ASCII 位图后转写）', methodNote: '非 OCR；执行模型不支持图像输入；未调用 test-answer、未读取服务端日志。' };

  // 1) 登录
  const phone = '13800002222';
  await c.typeInto(`document.querySelectorAll('input')[0]`, phone);
  await c.typeInto(`document.querySelectorAll('input')[1]`, answer);
  const filled = await c.evaluate(`(() => [...document.querySelectorAll('input')].map((e) => e.value))()`);
  if (filled[0] !== phone || filled[1] !== answer) throw new Error('输入框值与预期不一致: ' + JSON.stringify(filled));
  await shot('W155-08-H5-03-login-filled.png');
  await c.clickElement('.login__submit');
  const verifyRec = await waitRec((r) => /\/acc\/captcha\/verify/.test(r.url), 20000);
  const loginRec = await waitRec((r) => /\/acc\/auth\/miniprogram\/login/.test(r.url), 25000);
  await flush();
  if (!verifyRec) throw new Error('未捕获 verify 请求');
  const verifyJson = verifyRec.responseBodyRaw ? redactValue(JSON.parse(verifyRec.responseBodyRaw)) : null;
  const loginJson = loginRec?.responseBodyRaw ? redactValue(JSON.parse(loginRec.responseBodyRaw)) : null;
  result.login = {
    captcha: { requestSeq: capturePhase.requestSeq, status: capturePhase.requestStatus, captchaId: capturePhase.captchaId, testAnswerCalls: capturePhase.testAnswerCalls },
    filledValues: filled,
    verify: { seq: verifyRec.seq, method: verifyRec.method, url: verifyRec.url, status: verifyRec.status, body: verifyJson },
    login: loginRec ? { seq: loginRec.seq, method: loginRec.method, url: loginRec.url, status: loginRec.status, body: loginJson } : null,
    testAnswerCallsThisPhase: requests.filter((r) => /test-answer/i.test(r.url)).length,
    note: '验证码为 Bot 颜色分离 ASCII 位图转写后输入，非真人手工读图、非 OCR。',
  };
  writeResult();
  if (!loginRec) throw new Error('未捕获 login 请求（verify 响应已保存）');
  const verifyOk = verifyJson && verifyJson.code === 0 && verifyJson.data && verifyJson.data.success === true;
  if (!verifyOk) throw new Error('verify 未通过: ' + JSON.stringify(verifyJson));
  await shot('W155-08-H5-04-login-landed.png');
  result.login.landedHash = await c.evaluate('location.hash');

  // 2) 首页 → 我的
  const homeOk = await tryWait("!!document.querySelector('.home-entry[data-entry=shops]')", 25000);
  await sleep(2000); await flush();
  const homeInfo = await c.evaluate(`(() => ({ hash: location.hash, url: location.href, entries: [...document.querySelectorAll('.home-entry')].map((e) => e.dataset.entry || null), bodyText: document.body.innerText }))()`);
  result.home = { landedOnHome: homeOk, ...homeInfo, screenshot: await shot('W155-08-H5-05-home.png') };
  fs.writeFileSync(path.join(OUT, 'home-dom.txt'), homeInfo.bodyText);
  writeResult();
  if (!homeOk) throw new Error('登录后未落到首页');
  const mineEntry = await c.evaluate("!!document.querySelector('.home-entry[data-entry=mine]')");
  if (mineEntry) await c.clickElement('.home-entry[data-entry=mine]'); else await c.evaluate("location.hash='#/pages/mine/index'");
  await tryWait("!!document.querySelector('.mine-page, [data-entry=\"orders\"]')", 20000);
  await sleep(1000);
  const mineInfo = await c.evaluate(`(() => ({ hash: location.hash, entries: [...document.querySelectorAll('[data-entry]')].map((e) => e.dataset.entry), bodyText: document.body.innerText }))()`);
  fs.writeFileSync(path.join(OUT, 'mine-dom.txt'), mineInfo.bodyText);
  await shot('W155-08-H5-06-mine.png');
  const ocrEntry = await c.evaluate("!!document.querySelector('[data-entry=\"merchant-ocr\"]')");
  result.ocr.entry = { mineEntryClicked: mineEntry, mineHash: mineInfo.hash, entries: mineInfo.entries, merchantOcrPresent: ocrEntry, mineScreenshot: path.join(SHOTS, 'W155-08-H5-06-mine.png') };
  writeResult();
  if (!ocrEntry) throw new Error('我的页未出现 [data-entry="merchant-ocr"]');
  await c.clickElement('[data-entry="merchant-ocr"]');
  const ocrPageOk = await tryWait("!!document.querySelector('.ocr-page__pick')", 20000);
  await sleep(800); await flush();
  const preInfo = await c.evaluate(`(() => ({ hash: location.hash, url: location.href, pickText: document.querySelector('.ocr-page__pick')?.innerText ?? null, submitDisabled: document.querySelector('.ocr-page__submit')?.disabled ?? null, hint: document.querySelector('.ocr-page__hint')?.innerText ?? null, bodyText: document.body.innerText }))()`);
  const preShot = await shot('W155-08-H5-07-ocr-before-upload.png');
  fs.writeFileSync(path.join(OUT, 'ocr-before-dom.txt'), preInfo.bodyText);
  fs.writeFileSync(path.join(OUT, 'ocr-before-dom.html'), await c.evaluate('document.documentElement.outerHTML'));
  result.ocr.entered = ocrPageOk;
  result.ocr.beforeUpload = { ...preInfo, screenshot: preShot };
  writeResult();
  if (!ocrPageOk) throw new Error('未进入商户 OCR 页面');

  // 3) 真实点击「选择证照图片」→ CDP fileChooser → 设专用 PNG
  await c.clickElement('.ocr-page__pick');
  const fcStart = Date.now();
  while (Date.now() - fcStart < 15000 && fileChooserEvents.length === 0) await sleep(150);
  if (fileChooserEvents.length === 0) {
    // 若页面改用静态 input，则直接设置；否则保留失败
    const inputCount = await c.evaluate("document.querySelectorAll('input[type=file]').length");
    if (inputCount > 0) {
      await c.evaluate(`(() => { const i = document.querySelector('input[type=file]'); i.style.display='block'; return true; })()`);
      const doc = await c.send('DOM.getDocument', { depth: -1 });
      const q = await c.send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: 'input[type=file]' });
      await c.send('DOM.setFileInputFiles', { files: [PNG], nodeId: q.nodeId });
    } else throw new Error('未观察到 Page.fileChooserOpened，也无 input[type=file]');
  }
  if (fileChooserHandled) result.ocr.fileChooser = await fileChooserHandled;
  result.ocr.fileChooserEvents = fileChooserEvents;
  writeResult();

  // 4) 等 uploads 200 与直传 mock-oss 200
  const uploadsRec = await waitRec((r) => r.method === 'POST' && /\/api\/v1\/aicore\/ocr\/uploads$/.test(pathOf(r.rawUrlForMatch)), 20000);
  const mockRec = await waitRec((r) => r.method === 'POST' && /\/aicore\/mock-oss\//.test(pathOf(r.rawUrlForMatch)), 25000);
  await sleep(800); await flush();
  const afterUploadInfo = await c.evaluate(`(() => ({ pickText: document.querySelector('.ocr-page__pick')?.innerText ?? null, submitDisabled: document.querySelector('.ocr-page__submit')?.disabled ?? null, hint: document.querySelector('.ocr-page__hint')?.innerText ?? null, bodyText: document.body.innerText }))()`);
  const afterUploadShot = await shot('W155-08-H5-08-ocr-after-upload.png');
  fs.writeFileSync(path.join(OUT, 'ocr-after-upload-dom.txt'), afterUploadInfo.bodyText);
  result.ocr.uploads = uploadsRec ? { seq: uploadsRec.seq, method: uploadsRec.method, url: uploadsRec.url, status: uploadsRec.status, request: uploadsRec.postData, response: uploadsRec.responseBody } : null;
  result.ocr.mockOss = mockRec ? { seq: mockRec.seq, method: mockRec.method, url: mockRec.url, status: mockRec.status, requestBytes: mockRec.postData ? mockRec.postData.length : null, response: mockRec.responseBody, failed: mockRec.failed ?? null } : null;
  result.ocr.mockOssCors = requests.filter((r) => /\/aicore\/mock-oss\//.test(pathOf(r.rawUrlForMatch))).map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status, failed: r.failed ?? null, acao: r.responseHeaders?.['access-control-allow-origin'] ?? null }));
  result.ocr.afterUpload = { ...afterUploadInfo, screenshot: afterUploadShot };
  writeResult();
  if (!uploadsRec) throw new Error('未捕获 POST /api/v1/aicore/ocr/uploads');
  if (!mockRec) throw new Error('未捕获到本机 http://127.0.0.1:8083/aicore/mock-oss/ 上传请求');
  if (mockRec.status !== 200) throw new Error(`mock-oss 上传未返回 200（实际 ${mockRec.status}）`);
  if (uploadsRec.status !== 200) throw new Error(`uploads 签发未返回 200（实际 ${uploadsRec.status}）`);

  // 5) 提交
  const disabledNow = await c.evaluate("document.querySelector('.ocr-page__submit')?.disabled ?? null");
  if (disabledNow === true) throw new Error('上传后提交按钮仍禁用');
  await c.clickElement('.ocr-page__submit');
  const submitRec = await waitRec((r) => r.method === 'POST' && /\/api\/v1\/aicore\/ocr$/.test(pathOf(r.rawUrlForMatch)), 20000);
  await flush();
  result.ocr.submit = submitRec ? { seq: submitRec.seq, method: submitRec.method, url: submitRec.url, status: submitRec.status, request: submitRec.postData, response: submitRec.responseBody } : null;
  writeResult();
  if (!submitRec) throw new Error('未捕获精确 POST /api/v1/aicore/ocr');
  if (![200, 202].includes(submitRec.status)) throw new Error(`提交 HTTP 状态非 200/202（实际 ${submitRec.status}）`);
  const submitJson = JSON.parse(submitRec.responseBodyRaw || '{}');
  if (submitJson.code !== 0) throw new Error('提交信封 code!=0: ' + JSON.stringify(submitJson));
  const taskId = submitJson.data?.taskId ?? null;
  if (!/^task_[0-9]{6}[0-9a-f]{21}$/.test(taskId || '')) throw new Error('taskId 形状不符: ' + taskId);
  result.ocr.taskId = taskId;
  writeResult();

  // 6) 轮询 tasks 到 SUCCEEDED
  const taskRec = await waitRec((r) => r.method === 'GET' && pathOf(r.rawUrlForMatch) === `/api/v1/aicore/tasks/${taskId}` && r.responseBodyRaw && JSON.parse(r.responseBodyRaw).data?.status === 'SUCCEEDED', 45000);
  await flush();
  if (!taskRec) throw new Error('未等到 tasks SUCCEEDED');
  const taskJson = JSON.parse(taskRec.responseBodyRaw);
  result.ocr.tasks = { seq: taskRec.seq, method: taskRec.method, url: taskRec.url, status: taskRec.status, responseSummary: { code: taskJson.code, status: taskJson.data?.status, taskId: taskJson.data?.taskId, progress: taskJson.data?.progress, fields: (taskJson.data?.result?.fields || []).map((f) => ({ fieldName: f.fieldName, value: f.value, confidence: f.confidence })) }, responseBodyRedacted: taskRec.responseBody };
  result.ocr.pollingRequests = requests.filter((r) => /\/aicore\/tasks\//.test(pathOf(r.rawUrlForMatch))).map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status }));

  // 7) 页面结果 DOM 回读
  const domOk = await tryWait("!!document.querySelector('.ocr-result')", 20000);
  await sleep(800);
  const dom = await c.evaluate(`(() => {
    const root = document.querySelector('.ocr-result');
    return {
      hash: location.hash,
      resultPresent: !!root,
      dataTier: root ? root.getAttribute('data-tier') : null,
      dataState: root ? root.getAttribute('data-state') : null,
      tierLabel: document.querySelector('.ocr-result__tier')?.innerText ?? null,
      confidence: document.querySelector('.ocr-result__confidence')?.innerText ?? null,
      fields: [...document.querySelectorAll('.ocr-result__field')].map((e) => ({
        field: e.getAttribute('data-field'), tier: e.getAttribute('data-field-tier'),
        name: e.querySelector('.ocr-result__field-name')?.innerText ?? null,
        value: e.querySelector('.ocr-result__field-value')?.innerText ?? null,
        confidence: e.querySelector('.ocr-result__field-confidence')?.innerText ?? null,
      })),
      suggestions: [...document.querySelectorAll('.ocr-result__suggestion')].map((e) => e.innerText),
      actions: [...document.querySelectorAll('.ocr-result__action')].map((e) => e.innerText),
      bodyText: document.body.innerText,
    };
  })()`);
  result.ocr.result = { screenshot: await shot('W155-08-H5-09-ocr-result.png'), ...dom, domPresent: domOk };
  fs.writeFileSync(path.join(OUT, 'ocr-result-dom.txt'), dom.bodyText);
  fs.writeFileSync(path.join(OUT, 'ocr-result-dom.html'), await c.evaluate('document.documentElement.outerHTML'));

  // 8) 收尾统计
  await flush();
  result.network = {
    requestCount: requests.length,
    rows: requests.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status ?? null, failed: r.failed ?? null })),
    uploadsCalls: requests.filter((r) => /\/api\/v1\/aicore\/ocr\/uploads$/.test(pathOf(r.rawUrlForMatch))).length,
    mockOssCalls: requests.filter((r) => /\/aicore\/mock-oss\//.test(pathOf(r.rawUrlForMatch))).length,
    exactOcrPostCalls: requests.filter((r) => r.method === 'POST' && /\/api\/v1\/aicore\/ocr$/.test(pathOf(r.rawUrlForMatch))).length,
    tasksGetCalls: requests.filter((r) => r.method === 'GET' && /\/api\/v1\/aicore\/tasks\//.test(pathOf(r.rawUrlForMatch))).length,
    ossExampleComCalls: requests.filter((r) => /oss\.example\.com/.test(r.rawUrlForMatch)).length,
    ossExampleComFailures: requests.filter((r) => /oss\.example\.com/.test(r.rawUrlForMatch) && (r.failed || (r.status && r.status >= 400))).length,
    testAnswerCalls: requests.filter((r) => /test-answer/.test(r.url)).length,
    testAnswerCallsAll: requests.filter((r) => /test-answer/.test(r.url)).length,
  };
  result.console = { errorOrWarn: consoleLogs, exceptionCount: exceptions.length, exceptions };
  result.finishedAt = at();
  writeJson('requests.json', requests);
  writeJson('console.json', result.console);
  result.finalScreenshot = await shot('W155-08-H5-10-ocr-final.png');
  writeResult();
  console.log(JSON.stringify({ exit: 'OK', taskId, uploads: result.ocr.uploads?.status, mockOss: result.ocr.mockOss?.status, submit: result.ocr.submit?.status, taskStatus: result.ocr.tasks?.responseSummary?.status, fieldsRendered: result.ocr.result?.fields?.length, fields: result.ocr.result?.fields, dataTier: result.ocr.result?.dataTier, tests: result.network }, null, 2));
} catch (e) {
  result.failure = { at: at(), message: String((e && e.stack) || e) };
  try {
    await flush();
    result.network = { requestCount: requests.length, rows: requests.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status ?? null, failed: r.failed ?? null })), uploadsCalls: requests.filter((r) => /\/api\/v1\/aicore\/ocr\/uploads$/.test(pathOf(r.rawUrlForMatch))).length, mockOssCalls: requests.filter((r) => /\/aicore\/mock-oss\//.test(pathOf(r.rawUrlForMatch))).length, exactOcrPostCalls: requests.filter((r) => r.method === 'POST' && /\/api\/v1\/aicore\/ocr$/.test(pathOf(r.rawUrlForMatch))).length, ossExampleComCalls: requests.filter((r) => /oss\.example\.com/.test(r.rawUrlForMatch)).length, ossExampleComFailures: requests.filter((r) => /oss\.example\.com/.test(r.rawUrlForMatch) && (r.failed || (r.status && r.status >= 400))).length, testAnswerCalls: requests.filter((r) => /test-answer/.test(r.url)).length };
    result.console = { errorOrWarn: consoleLogs, exceptionCount: exceptions.length, exceptions };
    writeJson('requests.json', requests);
    writeJson('console.json', result.console);
    await shot('W155-08-H5-99-failure.png');
    writeResult();
  } catch {}
  console.error('WALK_FAILED', result.failure.message);
  c.close();
  process.exit(1);
}
c.close();
