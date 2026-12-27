// W156 H5 08 续轮：复用已登录 OCR 页面（target 9846…，R6 一次性登录后不重复登录），
// 显式点选默认证照类型后真实点击「提交 OCR 核验」，记录 POST /aicore/ocr 恰一次、任务轮询、终态与结果 DOM。
import fs from 'node:fs';
import path from 'node:path';
import { listTargets, connectTarget } from '../../docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/cdp-lib.mjs';
const OUT = path.resolve('docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221');
const DEST = path.join(OUT, '08', 'h5', 'submit-round');
const SHOTS = path.join(OUT, 'shots');
fs.mkdirSync(DEST, { recursive: true }); fs.mkdirSync(SHOTS, { recursive: true });
const TARGET = '9846E8499F413F9BC8BD45852D9392A2';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
const JWT = String.fromCharCode(101, 121, 74);
const JWT_RE = new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g');
const SENSITIVE = /^(access.?token|refresh.?token|verify.?token|id.?token|token|captchatoken|authorization|password|passwd|secret|api.?key|session.?key|sessionkey)$/i;
function redactValue(v, key = '') {
  if (Array.isArray(v)) return v.map((x) => redactValue(x));
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = redactValue(x, k); return o; }
  if (typeof v === 'string') {
    if (SENSITIVE.test(key)) return v.startsWith('[REDACTED') ? v : `[REDACTED:length=${v.length}]`;
    return v.replace(/Bearer\s+(?!\[REDACTED)[A-Za-z0-9._~+/=-]{10,}/g, 'Bearer [REDACTED]')
      .replace(JWT_RE, '[REDACTED:jwt]')
      .replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey|session_key)=)[^&"\s]+/gi, '$1[REDACTED]')
      .replace(/((?:Signature|X-Amz-Signature|OSSAccessKeyId|security-token)=)[^&\s"']+/gi, '$1[REDACTED]');
  }
  return v;
}
const redactUrl = (u) => String(u)
  .replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey|session_key)=)[^&]+/gi, '$1[REDACTED]')
  .replace(/([?&](?:Signature|X-Amz-Signature|OSSAccessKeyId|security-token)=)[^&]+/gi, '$1[REDACTED]');
function redactText(t) {
  if (typeof t !== 'string') return t;
  try { return JSON.stringify(redactValue(JSON.parse(t))); } catch {
    return t.replace(/("(?:accessToken|refreshToken|access_token|refresh_token|verifyToken|idToken|token|captchaToken|sessionKey)"\s*:\s*")((?:\\.|[^"\\])*)(")/gi, (m, k, v, e) => k + (v.startsWith('[REDACTED') ? v : `[REDACTED:length=${v.length}]`) + e)
      .replace(/Bearer\s+(?!\[REDACTED)[A-Za-z0-9._~+/=-]{10,}/g, 'Bearer [REDACTED]').replace(JWT_RE, '[REDACTED:jwt]');
  }
}

const targets = await listTargets();
const target = targets.find((t) => t.id === TARGET);
if (!target) throw new Error('target not found ' + TARGET);
const c = await connectTarget(target);
const requests = []; const pending = []; const consoleLogs = []; const exceptions = []; const seqState = { seq: 0 };
await c.send('Network.enable'); await c.send('Page.enable'); await c.send('Runtime.enable'); await c.send('Log.enable');
c.on((msg) => {
  const p = msg.params; if (!p) return;
  if (msg.method === 'Network.requestWillBeSent') {
    const req = { seq: ++seqState.seq, at: at(), method: p.request.method, url: p.request.url, rawUrlForMatch: p.request.url, postData: p.request.postData ?? null, headers: p.request.headers ?? {}, type: p.type, requestId: p.requestId };
    requests.push(req);
    if (p.request.postData) req.postData = redactText(p.request.postData);
    req.headers = redactValue(req.headers);
  } else if (msg.method === 'Network.responseReceived') {
    const req = requests.find((r) => r.requestId === p.requestId); if (!req) return;
    req.status = p.response.status; req.statusText = p.response.statusText;
    req.responseHeaders = redactValue(p.response.headers); req.mimeType = p.response.mimeType;
    req.remoteIPAddress = p.response.remoteIPAddress; req.remotePort = p.response.remotePort;
    req.responseUrl = redactUrl(p.response.url);
  } else if (msg.method === 'Network.loadingFinished') {
    const req = requests.find((r) => r.requestId === p.requestId);
    if (req && !req.responseBody) pending.push((async () => {
      try { const b = await c.send('Network.getResponseBody', { requestId: p.requestId }); req.responseBody = redactText(b.body); req.responseBodyBase64 = b.base64Encoded; } catch (e) { req.responseBodyError = String(e.message || e); }
    })());
  } else if (msg.method === 'Network.loadingFailed') {
    const req = requests.find((r) => r.requestId === p.requestId); if (req) { req.failed = p.errorText; req.canceled = p.canceled ?? false; }
  } else if (msg.method === 'Runtime.exceptionThrown') {
    exceptions.push({ at: at(), text: (p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || '').slice(0, 4000) });
  } else if (msg.method === 'Log.entryAdded') {
    const e = p.entry; if (e && ['error', 'warning'].includes(e.level)) consoleLogs.push({ at: at(), type: `log.${e.level}`, text: `${e.text} ${e.url || ''}`.slice(0, 4000) });
  }
});
const flush = async () => { await Promise.allSettled(pending); pending.length = 0; };
const domOf = async () => await c.evaluate(`(() => ({
  hash: location.hash, url: location.href,
  ocrPage: !!document.querySelector('.ocr-page'),
  docButtons: [...document.querySelectorAll('.ocr-page__doc')].map((b) => ({ type: b.getAttribute('data-doc-type'), text: b.innerText, active: b.className.includes('--active') })),
  pickText: document.querySelector('.ocr-page__pick')?.innerText ?? null,
  submitOuter: document.querySelector('.ocr-page__submit')?.outerHTML ?? null,
  submitDisabledProp: document.querySelector('.ocr-page__submit')?.disabled ?? null,
  submitAttrDisabled: document.querySelector('.ocr-page__submit')?.getAttribute('disabled') ?? null,
  submitAria: document.querySelector('.ocr-page__submit')?.getAttribute('aria-disabled') ?? null,
  hint: document.querySelector('.ocr-page__hint')?.innerText ?? null,
  errorText: [...document.querySelectorAll('.ocr-page [class*=error], .ocr-page [class*=alert], .ocr-page [role=alert]')].map((e) => e.innerText).filter(Boolean),
  resultPresent: !!document.querySelector('.ocr-result'),
  resultText: document.querySelector('.ocr-result')?.innerText ?? null,
  polling: !!document.querySelector('[data-region="polling"]'),
  bodyText: document.body.innerText,
}))()`);
const shot = async (file) => { const f = path.join(SHOTS, file); await c.screenshot(f); return f; };
const startedAt = at();
const before = await domOf();
fs.writeFileSync(path.join(DEST, 'before-dom.txt'), before.bodyText);
fs.writeFileSync(path.join(DEST, 'before-dom.html'), await c.evaluate('document.documentElement.outerHTML'));
await shot('W160-08-H5-07-ocr-before-submit.png');

// 显式点选默认证照类型「营业执照」（BUSINESS_LICENSE），触发 selectDocType；随后真实点击提交。
await c.clickElement('.ocr-page__doc[data-doc-type="BUSINESS_LICENSE"]');
await sleep(400);
const afterType = await domOf();
// 页面提交按钮是 uni-button 自定义元素，disabled 以属性/类体现，脚本直接按页面可点状态真实点击；
const clickable = await c.evaluate(`(() => { const b=document.querySelector('.ocr-page__submit'); if(!b) return null; return { tag:b.tagName, disabledAttr:b.hasAttribute('disabled'), cls:b.className, rect:(()=>{const r=b.getBoundingClientRect();return [r.x,r.y,r.width,r.height];})() }; })()`);
await c.clickElement('.ocr-page__submit');
const tStart = Date.now();
while (Date.now() - tStart < 15000 && !requests.some((r) => r.method === 'POST' && /\/api\/v1\/aicore\/ocr$/.test(new URL(r.rawUrlForMatch).pathname))) await sleep(200);
const submitReq = requests.find((r) => r.method === 'POST' && /\/api\/v1\/aicore\/ocr$/.test(new URL(r.rawUrlForMatch).pathname));
// 等响应与任务轮询；页面轮询到终态
const tWait = Date.now();
while (Date.now() - tWait < 60000) {
  await sleep(500);
  const st = await c.evaluate(`({ result: !!document.querySelector('.ocr-result'), polling: !!document.querySelector('[data-region="polling"]'), hint: document.querySelector('.ocr-page__hint')?.innerText ?? null, failed: !!document.querySelector('.ocr-page [class*=error], .ocr-page [role=alert]') })`);
  const terminal = requests.some((r) => r.responseBody && /"status"\s*:\s*"(SUCCEEDED|FAILED|EXPIRED|CANCELED|CANCELLED)"/.test(r.responseBody) && /\/api\/v1\/aicore\/ocr\//.test(new URL(r.rawUrlForMatch).pathname));
  if ((st.result && !st.polling) || st.failed || (terminal && requests.some((r) => r.responseBody && /"status"\s*:\s*"SUCCEEDED"/.test(r.responseBody)))) break;
}
await sleep(1500); await flush();
const after = await domOf();
fs.writeFileSync(path.join(DEST, 'after-submit-dom.txt'), after.bodyText);
fs.writeFileSync(path.join(DEST, 'after-submit-dom.html'), await c.evaluate('document.documentElement.outerHTML'));
const afterShot = await shot('W160-08-H5-08-ocr-result.png');
const endedAt = at();
const postOcr = requests.filter((r) => r.method === 'POST' && /\/api\/v1\/aicore\/ocr$/.test(new URL(r.rawUrlForMatch).pathname));
const polls = requests.filter((r) => /\/api\/v1\/aicore\/ocr\//.test(new URL(r.rawUrlForMatch).pathname) && !/uploads$/.test(new URL(r.rawUrlForMatch).pathname) && !/\/ocr$/.test(new URL(r.rawUrlForMatch).pathname));
const summary = {
  task: 'W156 H5 08 续轮：选证照类型 + 提交 OCR（复用 R6 一次性登录会话，不重复登录）', startedAt, endedAt,
  targetId: TARGET, pageUrl: target.url,
  session: { mode: 'R6 一次性页面验证码登录（上一轮 login-ok）+ 复用登录态', note: '本轮未重复走验证码登录循环；同一页面标签页、同一内存会话，未 reload、未重复登录' },
  before: { hash: before.hash, docButtons: before.docButtons, pickText: before.pickText, hint: before.hint, submitDisabledProp: before.submitDisabledProp, submitAttrDisabled: before.submitAttrDisabled, resultPresent: before.resultPresent, screenshot: 'shots/W160-08-H5-07-ocr-before-submit.png' },
  afterTypeClick: { docButtons: afterType.docButtons, hint: afterType.hint },
  submitButton: clickable,
  postOcrCount: postOcr.length,
  postOcr: postOcr.map((r) => ({ seq: r.seq, at: r.at, url: redactUrl(r.rawUrlForMatch), status: r.status, failed: r.failed ?? null, postData: r.postData, responseBody: r.responseBody ? r.responseBody.slice(0, 2000) : null, responseHeaders: r.responseHeaders ? { acao: r.responseHeaders['access-control-allow-origin'] ?? null, contentType: r.responseHeaders['content-type'] ?? null } : null })),
  polls: polls.map((r) => ({ seq: r.seq, at: r.at, method: r.method, url: redactUrl(r.rawUrlForMatch), status: r.status, failed: r.failed ?? null, responseBody: r.responseBody ? r.responseBody.slice(0, 2000) : null })),
  hostPorts: requests.reduce((m, r) => { try { const h = new URL(r.rawUrlForMatch); const k = h.host; m[k] = (m[k] || 0) + 1; } catch {} return m; }, {}),
  after: { hash: after.hash, docButtons: after.docButtons, hint: after.hint, resultPresent: after.resultPresent, resultText: after.resultText ? after.resultText.slice(0, 3000) : null, polling: after.polling, errorText: after.errorText, bodyText: after.bodyText.slice(0, 4000), screenshot: 'shots/W160-08-H5-08-ocr-result.png' },
  consoleErrorCount: consoleLogs.length, consoleErrors: consoleLogs.slice(-8), exceptionsCount: exceptions.length, exceptions: exceptions.slice(-5),
  requestCount: requests.length,
};
fs.writeFileSync(path.join(DEST, 'requests.json'), JSON.stringify(redactValue(requests.map(({ rawUrlForMatch, requestId, ...r }) => r)), null, 2) + '\n');
fs.writeFileSync(path.join(DEST, 'summary.json'), JSON.stringify(redactValue(summary), null, 2) + '\n');
fs.writeFileSync(path.join(DEST, 'console.json'), JSON.stringify(redactValue({ consoleLogs, exceptions }), null, 2) + '\n');
console.log(JSON.stringify({ startedAt, endedAt, postOcrCount: postOcr.length, postOcrStatus: postOcr.map((r) => r.status), polls: polls.length, afterHash: after.hash, resultPresent: after.resultPresent, resultText: after.resultText ? after.resultText.slice(0, 800) : null, hint: after.hint, hostPorts: summary.hostPorts }, null, 1));
c.close();
process.exit(0);
