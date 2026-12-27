// W146 H5 07 助手线第一步：打开 H5 登录页，保存页面实际渲染的图形验证码供 Bot 读图。
// 不输入答案、不调用 test-answer、不修改后端。
import fs from 'node:fs';
import path from 'node:path';
import { connectH5Page, redactHeaders, sha256 } from '../cdp-lib.mjs';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const WROOT = path.resolve(OUT, '..');
const SHOTS = path.join(WROOT, 'shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
fs.mkdirSync(SHOTS, { recursive: true });

const c = await connectH5Page();
await c.send('Network.enable', { maxPostDataSize: 10 * 1024 * 1024 });
await c.send('Page.enable');
await c.send('Runtime.enable');

const requests = [];
const byId = new Map();
const pending = [];
let seq = 0;
const redactText = (t) => {
  if (typeof t !== 'string') return t;
  return t
    .replace(/("(?:accessToken|refreshToken|access_token|refresh_token|verifyToken|token|captchaToken)"\s*:\s*")[^"]*(")/g, '$1[REDACTED]$2')
    .replace(/Bearer\s+[A-Za-z0-9._~+\/=-]{10,}/gi, 'Bearer [REDACTED]')
    .replace(/Signature=[^&\s"']+/gi, 'Signature=[REDACTED]')
    .replace(/("(?:password|secret|apiKey|sessionKey)"\s*:\s*")[^"]*(")/gi, '$1[REDACTED]$2');
};
c.on((msg) => {
  const p = msg.params;
  if (msg.method === 'Network.requestWillBeSent') {
    const r = p.request;
    if (!/\/api\/v1\//.test(r.url)) return;
    const rec = {
      seq: ++seq, requestId: p.requestId, url: r.url, method: r.method,
      headers: redactHeaders(r.headers), postData: redactText(r.postData ?? null), startedAt: at(),
    };
    requests.push(rec);
    byId.set(p.requestId, rec);
  } else if (msg.method === 'Network.responseReceived') {
    const rec = byId.get(p.requestId);
    if (rec) { rec.status = p.response.status; rec.mimeType = p.response.mimeType; rec.responseHeaders = redactHeaders(p.response.headers); }
  } else if (msg.method === 'Network.loadingFinished') {
    const rec = byId.get(p.requestId);
    if (rec && rec.responseBody === undefined) {
      pending.push(c.send('Network.getResponseBody', { requestId: p.requestId }).then((b) => {
        rec.responseBodyRaw = b.body;
        rec.responseBody = redactText(b.body);
      }).catch((e) => { rec.responseBodyError = String((e && e.message) || e); }));
    }
  } else if (msg.method === 'Network.loadingFailed') {
    const rec = byId.get(p.requestId);
    if (rec) rec.failed = p.errorText;
  }
});
const flush = async () => { await Promise.allSettled(pending); pending.length = 0; };

await c.evaluate('localStorage.clear()');
// 同一 hash 路由的 Page.navigate 不会触发文档重载；加一次性 query 强制新文档，确保重新取图。
await c.send('Page.navigate', { url: `http://127.0.0.1:5173/?_w146=${Date.now()}#/pages/login/index` });
await c.waitFor("!!document.querySelector('.login__captcha-image')", 25000);
await c.waitFor(`(() => {
  const e = document.querySelector('.login__captcha-image');
  const img = e && (e.tagName === 'IMG' ? e : e.querySelector('img'));
  return img && img.complete && img.naturalWidth > 0;
})()`, 20000);
await sleep(600);

let capRec = null;
for (let i = 0; i < 80; i++) {
  capRec = requests.find((r) => /\/acc\/captcha\?/.test(r.url) && r.method === 'GET' && typeof r.responseBody === 'string');
  if (capRec) break;
  await sleep(250);
}
if (!capRec) throw new Error('captcha response not captured');
await flush();

const image = await c.evaluate(`(() => {
  const e = document.querySelector('.login__captcha-image');
  const img = e && (e.tagName === 'IMG' ? e : e.querySelector('img'));
  const r = e.getBoundingClientRect();
  return {
    tag: e.tagName,
    innerImg: img ? { tag: img.tagName, complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight } : null,
    src: img ? (img.currentSrc || img.src) : null,
    rect: { x: r.left, y: r.top, width: r.width, height: r.height },
    visible: r.width > 0 && r.height > 0,
    pageText: document.body.innerText,
    url: location.href,
    hash: location.hash,
  };
})()`);
if (!image.src || !image.src.startsWith('data:')) throw new Error('captcha image is not data-url');
const m = image.src.match(/^data:image\/(\w+);base64,(.*)$/s);
if (!m) throw new Error('unexpected captcha data URL');
const imageBytes = Buffer.from(m[2], 'base64');
const imageFile = path.join(OUT, 'captcha-01.original.png');
fs.writeFileSync(imageFile, imageBytes);
const responseJson = JSON.parse(capRec.responseBodyRaw);
const captchaId = responseJson?.data?.captchaId ?? null;
const fullFile = path.join(SHOTS, 'W146-07-H5-01-login-captcha.png');
await c.screenshot(fullFile);
const zoomFile = path.join(SHOTS, 'W146-07-H5-02-captcha-zoom.png');
await c.screenshot(zoomFile, { clip: { x: image.rect.x, y: image.rect.y, width: image.rect.width, height: image.rect.height, scale: 3 }, captureBeyondViewport: false });
await c.screenshot(path.join(SHOTS, 'W146-07-H5-02b-login-page.png'));

const result = {
  task: 'W146 H5 07 助手线 - 登录页图形验证码取证（供 Bot 读图）',
  at: at(),
  image: {
    file: 'captcha-01.original.png', bytes: imageBytes.length, sha256: sha256(imageBytes),
    width: image.innerImg?.naturalWidth ?? null, height: image.innerImg?.naturalHeight ?? null,
    srcType: 'data-url', container: image.tag, innerImg: image.innerImg, rect: image.rect, visible: image.visible,
  },
  captchaId,
  requestSeq: capRec.seq,
  requestStatus: capRec.status,
  testAnswerCalls: requests.filter((r) => /test-answer/i.test(r.url)).length,
  page: { url: image.url, hash: image.hash },
  pageText: image.pageText,
  screenshots: [fullFile, zoomFile],
  requests,
};
fs.writeFileSync(path.join(OUT, 'captcha-phase.json'), JSON.stringify(result, null, 2));
fs.writeFileSync(path.join(OUT, 'captcha-page.txt'), image.pageText);
console.log(JSON.stringify({
  at: result.at, captchaId, image: result.image, testAnswerCalls: result.testAnswerCalls,
  page: result.page, requestStatus: capRec.status,
}, null, 2));
console.log('saved', imageFile, 'and', path.join(OUT, 'captcha-phase.json'));
c.close();
