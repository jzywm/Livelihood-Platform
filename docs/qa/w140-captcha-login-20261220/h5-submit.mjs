// W141 H5 登录页第二步：输入人工读取的 4 位图形验证码与手机号，提交并核验 verify/login。
import fs from 'node:fs';
import path from 'node:path';
import { connectH5Page, redactHeaders, sha256 } from './cdp-lib.mjs';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(OUT, '../../..');
const SHOTS = path.join(ROOT, '成果/03-测试截图');
const answer = process.argv[2];
if (!/^[A-Za-z0-9]{4}$/.test(answer || '')) throw new Error('usage: node h5-submit.mjs <4-char captcha>');
const phase = JSON.parse(fs.readFileSync(path.join(OUT, 'h5-captcha-phase.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();

const c = await connectH5Page();
await c.send('Network.enable', { maxPostDataSize: 10 * 1024 * 1024 });
await c.send('Page.enable');
await c.send('Runtime.enable');

const requests = [];
const requestById = new Map();
const pendingBodies = [];
let seq = 0;
function redactValue(value, key = '') {
  if (Array.isArray(value)) return value.map((v) => redactValue(v));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactValue(v, k);
    return out;
  }
  if (typeof value === 'string') {
    if (/^(access.?token|refresh.?token|verify.?token|token|captchaToken|authorization|password|secret|api.?key|session.?key)$/i.test(key)) {
      return `[REDACTED:length=${value.length}]`;
    }
    if (/(^image$|Image$)/.test(key) && value.length > 500) return `[IMAGE:length=${value.length}]`;
    return value
      .replace(/Bearer\s+[A-Za-z0-9._~+\/=-]{10,}/gi, 'Bearer [REDACTED]')
      .replace(/Signature=[^&\s"']+/gi, 'Signature=[REDACTED]');
  }
  return value;
}
function redactText(text) {
  if (typeof text !== 'string') return text;
  try {
    return JSON.stringify(redactValue(JSON.parse(text)));
  } catch {
    return text
      .replace(/("(?:accessToken|refreshToken|access_token|refresh_token|verifyToken|token|captchaToken)"\s*:\s*")[^"]*(")/g, '$1[REDACTED]$2')
      .replace(/Bearer\s+[A-Za-z0-9._~+\/=-]{10,}/gi, 'Bearer [REDACTED]')
      .replace(/Signature=[^&\s"']+/gi, 'Signature=[REDACTED]');
  }
}
function metaPaths(obj, prefix = '', out = []) {
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => metaPaths(v, `${prefix}[${i}]`, out));
  } else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (/token|authorization|password|secret/i.test(k)) {
        out.push({ path: p, type: typeof v, present: v !== null && v !== undefined && v !== '', length: typeof v === 'string' ? v.length : null });
      }
      metaPaths(v, p, out);
    }
  }
  return out;
}
c.on((msg) => {
  const p = msg.params;
  if (msg.method === 'Network.requestWillBeSent') {
    const r = p.request;
    if (!/\/api\/v1\//.test(r.url)) return;
    const rec = { seq: ++seq, requestId: p.requestId, url: r.url, method: r.method, headers: redactHeaders(r.headers), postData: redactText(r.postData ?? null), startedAt: at() };
    requests.push(rec);
    requestById.set(p.requestId, rec);
  } else if (msg.method === 'Network.responseReceived') {
    const rec = requestById.get(p.requestId);
    if (rec) {
      rec.status = p.response.status;
      rec.responseHeaders = redactHeaders(p.response.headers);
    }
  } else if (msg.method === 'Network.loadingFinished') {
    const rec = requestById.get(p.requestId);
    if (rec && rec.responseBody === undefined) {
      pendingBodies.push(
        c.send('Network.getResponseBody', { requestId: p.requestId }).then((b) => {
          rec.responseBodyRaw = b.body;
          rec.responseBody = redactText(b.body);
          try {
            rec.tokenMeta = metaPaths(JSON.parse(b.body));
          } catch {}
        }).catch((e) => { rec.responseBodyError = String((e && e.message) || e); }),
      );
    }
  } else if (msg.method === 'Network.loadingFailed') {
    const rec = requestById.get(p.requestId);
    if (rec) rec.failed = p.errorText;
  }
});
const flush = async () => Promise.allSettled(pendingBodies);
const waitForRec = async (pattern, timeoutMs = 20000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const rec = requests.find((r) => pattern.test(r.url) && r.method === 'POST' && typeof r.responseBody === 'string');
    if (rec) return rec;
    await sleep(250);
  }
  throw new Error('response not captured: ' + pattern);
};

// 0) 当前页仍为登录页，且页面图 sha 与第一步保存的第二张图一致
const pageBefore = await c.evaluate(`(() => {
  const e = document.querySelector('.login__captcha-image');
  const img = e && (e.tagName === 'IMG' ? e : e.querySelector('img'));
  return { url: location.href, hash: location.hash, src: img ? (img.currentSrc || img.src) : null };
})()`);
if (!pageBefore.src || !pageBefore.src.startsWith('data:')) throw new Error('current captcha is not data-url: ' + pageBefore.url);
const currentImg = Buffer.from(pageBefore.src.replace(/^data:image\/\w+;base64,/, ''), 'base64');
const currentSha = sha256(currentImg);
if (currentSha !== phase.captchaAfter.imageSha256) {
  throw new Error(`displayed captcha changed: current=${currentSha} expected=${phase.captchaAfter.imageSha256}`);
}
const inputInfo = await c.evaluate(`(() => [...document.querySelectorAll('input')].map((e, i) => ({
  i, type: e.type, placeholder: e.placeholder, visible: !!(e.offsetWidth || e.offsetHeight), value: e.value
})))()`);

const operationStart = at();
const phone = '13800001111';
await c.typeInto(`document.querySelectorAll('input')[0]`, phone);
await c.typeInto(`document.querySelectorAll('input')[1]`, answer);
const filled = await c.evaluate(`(() => [...document.querySelectorAll('input')].map(e => e.value))()`);
if (filled[0] !== phone || filled[1] !== answer) throw new Error('input values mismatch: ' + JSON.stringify(filled));
await c.screenshot(path.join(SHOTS, 'W140-CAPTCHA-H5-05-login-filled.png'));
// 让验证码区域在截图中可核对
const captchaRect = await c.rectOf('.login__captcha-image');
await c.screenshot(path.join(SHOTS, 'W140-CAPTCHA-H5-06-captcha-filled-zoom.png'), {
  clip: { x: captchaRect.x, y: captchaRect.y, width: captchaRect.width, height: captchaRect.height, scale: 3 },
  captureBeyondViewport: false,
});

await c.clickElement('.login__submit');
const verifyRec = await waitForRec(/\/acc\/captcha\/verify/);
const loginRec = await waitForRec(/\/acc\/auth\/miniprogram\/login/);
await flush();
// 等落地页出现：不再停留在登录页
let lastHash = pageBefore.hash;
for (let i = 0; i < 60; i++) {
  lastHash = await c.evaluate('location.hash');
  if (!/#\/pages\/login\/index/.test(lastHash)) break;
  await sleep(250);
}
await sleep(1200);
const pageAfter = await c.evaluate(`({
  url: location.href,
  hash: location.hash,
  text: document.body.innerText,
  hasHomeShopEntry: !!document.querySelector('.home-entry[data-entry="shops"]'),
  hasMine: !!document.querySelector('.mine'),
})`);
const homeShot = path.join(SHOTS, 'W140-CAPTCHA-H5-07-login-success.png');
await c.screenshot(homeShot);
const verifyJson = JSON.parse(verifyRec.responseBodyRaw);
const loginJson = JSON.parse(loginRec.responseBodyRaw);
const verifyMeta = metaPaths(verifyJson);
const loginMeta = metaPaths(loginJson);
const testAnswerCalls = requests.filter((r) => /test-answer/i.test(r.url));
const result = {
  task: 'W141 H5 01 登录 - 手工输入验证码后 verify/login',
  at: at(),
  operationStart,
  account: phone,
  captchaRead: {
    value: answer,
    source: '页面实际渲染的第二张图形验证码（cap_128044160455282688）',
    sourceImageSha256: currentSha,
    sourceImageFile: 'h5-captcha-after.original.png',
    methodNote: '执行模型不支持图像输入；将页面图按字符主色分离为 ASCII 位图后由本 Bot 目视转写，未使用 OCR、test-answer 或其他 Bot。',
    currentCaptchaId: phase.captchaAfter.captchaId,
  },
  manualInput: {
    phone,
    captcha: answer,
    inputInfo,
    filledValues: filled,
    screenshots: [
      path.join(SHOTS, 'W140-CAPTCHA-H5-05-login-filled.png'),
      path.join(SHOTS, 'W140-CAPTCHA-H5-06-captcha-filled-zoom.png'),
    ],
  },
  verify: {
    requestSeq: verifyRec.seq,
    status: verifyRec.status,
    code: verifyJson.code,
    success: verifyJson.success,
    message: verifyJson.message,
    tokenMeta: verifyMeta,
    responseBody: verifyRec.responseBody,
  },
  login: {
    requestSeq: loginRec.seq,
    status: loginRec.status,
    code: loginJson.code,
    success: loginJson.success,
    message: loginJson.message,
    tokenMeta: loginMeta,
    responseBody: loginRec.responseBody,
  },
  finalPage: { url: pageAfter.url, hash: pageAfter.hash, hasHomeShopEntry: pageAfter.hasHomeShopEntry, hasMine: pageAfter.hasMine },
  landedOnHome: !/#\/pages\/login\/index/.test(pageAfter.hash) && pageAfter.hasHomeShopEntry,
  testAnswerCallsThisPhase: testAnswerCalls.length,
  testAnswerCallsTotalAcrossBothH5Phases: phase.testAnswerCalls + testAnswerCalls.length,
  requests,
};
fs.writeFileSync(path.join(OUT, 'h5-login-page-final.txt'), pageAfter.text);
fs.writeFileSync(path.join(OUT, 'h5-manual-input.json'), JSON.stringify({
  at: result.at, operationStart, answer, sourceImageSha256: currentSha, currentCaptchaId: phase.captchaAfter.captchaId,
  methodNote: result.captchaRead.methodNote, filled, screenshots: result.manualInput.screenshots,
}, null, 2));
const jsonFile = path.join(OUT, 'h5-login-phase.json');
const text = JSON.stringify(result, null, 2);
fs.writeFileSync(jsonFile, text);
const lines = text.split(/\r?\n/);
const lineOfSeq = (n) => lines.findIndex((l) => l.trim() === `"seq": ${n},`) + 1;
const lineIndex = requests.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status ?? null, jsonLine: lineOfSeq(r.seq) }));
fs.writeFileSync(path.join(OUT, 'h5-login-phase-lines.json'), JSON.stringify(lineIndex, null, 2));
fs.writeFileSync(
  path.join(OUT, 'h5-login-phase.txt'),
  [
    `at=${result.at}`,
    `answerRead=${answer} sourceImageSha256=${currentSha}`,
    `verify: seq=${verifyRec.seq} line=${lineOfSeq(verifyRec.seq)} status=${verifyRec.status} code=${verifyJson.code} success=${verifyJson.success}`,
    `login: seq=${loginRec.seq} line=${lineOfSeq(loginRec.seq)} status=${loginRec.status} code=${loginJson.code} success=${loginJson.success}`,
    `finalPage=${pageAfter.url}`,
    `hasHomeShopEntry=${pageAfter.hasHomeShopEntry}`,
    `testAnswerCallsThisPhase=${testAnswerCalls.length} total=${result.testAnswerCallsTotalAcrossBothH5Phases}`,
    '',
    'requests:',
    ...lineIndex.map((r) => `  line ${r.jsonLine}: seq=${r.seq} ${r.method} ${r.url} ${r.status ?? ''}`),
  ].join('\n') + '\n',
);
console.log(JSON.stringify({
  result: 'submitted', at: result.at, verify: { status: verifyRec.status, code: verifyJson.code, success: verifyJson.success, tokenMeta: verifyMeta },
  login: { status: loginRec.status, code: loginJson.code, success: loginJson.success, tokenMeta: loginMeta },
  finalPage: result.finalPage, landedOnHome: result.landedOnHome, testAnswerCallsThisPhase: testAnswerCalls.length,
}, null, 2));
c.close();
