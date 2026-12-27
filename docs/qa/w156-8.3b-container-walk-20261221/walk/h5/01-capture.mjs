// W156 H5 01 登录：新建独立标签页打开 15173 登录页，保存页面实际渲染的图形验证码 PNG，
// 供执行 Bot 用颜色分离位图转写。不输入答案、不调用 test-answer、不修改后端或页面。
import fs from 'node:fs';
import path from 'node:path';
import { openH5Tab, connectTarget, listTargets, redactHeaders, sha256 } from '../cdp-lib.mjs';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const SHOTS = path.resolve(OUT, '../shots');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
const BASE = 'http://127.0.0.1:15173';
fs.mkdirSync(SHOTS, { recursive: true });

const JWT = String.fromCharCode(101, 121, 74);
const JWT_RE = new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g');
const redactText = (t) => typeof t === 'string' ? t
  .replace(/("(?:accessToken|refreshToken|access_token|refresh_token|verifyToken|idToken|captchaToken|token|sessionKey|session_key)"\s*:\s*")((?:\\.|[^"\\])*)(")/gi, (m, k, v, e) => k + (v.startsWith('[REDACTED') ? v : `[REDACTED:length=${v.length}]`) + e)
  .replace(/("(?:password|passwordHash|secret|apiKey)"\s*:\s*")((?:\\.|[^"\\])*)(")/gi, (m, k, v, e) => k + '[REDACTED]' + e)
  .replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]')
  .replace(JWT_RE, '[REDACTED:jwt]')
  .replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey|session_key)=)[^&"\s]+/gi, '$1[REDACTED]')
  .replace(/((?:Signature|X-Amz-Signature|OSSAccessKeyId|security-token)=)[^&\s"']+/gi, '$1[REDACTED]')
  : t;
const redactUrl = (u) => String(u)
  .replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey|session_key)=)[^&]+/gi, '$1[REDACTED]')
  .replace(/([?&](?:Signature|X-Amz-Signature|OSSAccessKeyId|security-token)=)[^&]+/gi, '$1[REDACTED]');

const tabsBefore = (await listTargets()).map((t) => ({ type: t.type, url: t.url, id: t.id }));
const target = await openH5Tab('about:blank');
const c = await connectTarget(target);
await c.send('Network.enable', { maxPostDataSize: 10 * 1024 * 1024 });
await c.send('Page.enable');
await c.send('Runtime.enable');
await c.send('Page.navigate', { url: `${BASE}/?pre=capture` });
await sleep(1500);
await c.evaluate('localStorage.clear()');

const requests = [];
const byId = new Map();
const pending = [];
let seq = 0;
c.on((msg) => {
  const p = msg.params;
  if (msg.method === 'Network.requestWillBeSent') {
    const r = p.request;
    if (!/\/api\/v1\//.test(r.url) && !/\/acc\/captcha/.test(r.url)) return;
    const rec = { seq: ++seq, requestId: p.requestId, url: redactUrl(r.url), method: r.method, headers: redactHeaders(r.headers), postData: redactText(r.postData ?? null), startedAt: at() };
    requests.push(rec);
    byId.set(p.requestId, rec);
  } else if (msg.method === 'Network.responseReceived') {
    const rec = byId.get(p.requestId);
    if (rec) { rec.status = p.response.status; rec.mimeType = p.response.mimeType; rec.responseHeaders = redactHeaders(p.response.headers); }
  } else if (msg.method === 'Network.loadingFinished') {
    const rec = byId.get(p.requestId);
    if (rec && rec.responseBody === undefined) {
      pending.push(c.send('Network.getResponseBody', { requestId: p.requestId }).then((b) => {
        rec.responseBodyRaw = b.body; rec.responseBody = redactText(b.body);
      }).catch((e) => { rec.responseBodyError = String((e && e.message) || e); }));
    }
  } else if (msg.method === 'Network.loadingFailed') {
    const rec = byId.get(p.requestId); if (rec) rec.failed = p.errorText;
  }
});
const flush = async () => { await Promise.allSettled(pending); pending.length = 0; };

await c.send('Page.navigate', { url: `${BASE}/?_w156=${Date.now()}#/pages/login/index` });
await c.waitFor("!!document.querySelector('.login__captcha-image')", 30000);
await c.waitFor(`(() => {
  const e = document.querySelector('.login__captcha-image');
  const img = e && (e.tagName === 'IMG' ? e : e.querySelector('img'));
  return img && img.complete && img.naturalWidth > 0;
})()`, 20000);
await sleep(600);
let capRec = null;
for (let i = 0; i < 80; i++) {
  capRec = requests.find((r) => /\/acc\/captcha\?/.test(r.url) && r.method === 'GET' && typeof r.responseBodyRaw === 'string');
  if (capRec) break;
  await sleep(250);
}
if (!capRec) throw new Error('captcha response not captured');
await flush();
const image = await c.evaluate(`(() => {
  const e = document.querySelector('.login__captcha-image');
  const img = e && (e.tagName === 'IMG' ? e : e.querySelector('img'));
  const r = e.getBoundingClientRect();
  return { tag: e.tagName, innerImg: img ? { tag: img.tagName, complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight } : null, src: img ? (img.currentSrc || img.src) : null, rect: { x: r.left, y: r.top, width: r.width, height: r.height }, visible: r.width > 0 && r.height > 0, pageText: document.body.innerText, url: location.href, hash: location.hash };
})()`);
if (!image.src || !image.src.startsWith('data:')) throw new Error('captcha image is not data-url');
const m = image.src.match(/^data:image\/(\w+);base64,(.*)$/s);
if (!m) throw new Error('unexpected captcha data URL');
const imageBytes = Buffer.from(m[2], 'base64');
const imageFile = path.join(OUT, 'captcha-01.original.png');
fs.writeFileSync(imageFile, imageBytes);
const responseJson = JSON.parse(capRec.responseBodyRaw);
const captchaId = responseJson?.data?.captchaId ?? null;
const fullFile = path.join(SHOTS, 'W156-H5-01-login-captcha.png');
await c.screenshot(fullFile);
const zoomFile = path.join(SHOTS, 'W156-H5-02-captcha-zoom.png');
await c.screenshot(zoomFile, { clip: { x: image.rect.x, y: image.rect.y, width: image.rect.width, height: image.rect.height, scale: 3 }, captureBeyondViewport: false });
const tabsAfter = (await listTargets()).map((t) => ({ type: t.type, url: t.url, id: t.id }));
const hosts = {};
for (const r of requests) { try { const u = new URL(r.url.replace(/\[REDACTED[^\]]*\]/g, 'x')); const k = u.host; hosts[k] = (hosts[k] || 0) + 1; } catch {} }
const result = {
  task: 'W156 H5 01 登录页图形验证码取证（供 Bot 读图）', at: at(),
  base: BASE, targetId: target.id, browserEndpoint: 'http://127.0.0.1:5415',
  image: { file: 'h5/captcha-01.original.png', bytes: imageBytes.length, sha256: sha256(imageBytes), width: image.innerImg?.naturalWidth ?? null, height: image.innerImg?.naturalHeight ?? null, srcType: 'data-url', container: image.tag, innerImg: image.innerImg, rect: image.rect, visible: image.visible },
  captchaId, requestSeq: capRec.seq, requestStatus: capRec.status,
  testAnswerCalls: requests.filter((r) => /test-answer/i.test(r.url)).length,
  page: { url: image.url, hash: image.hash }, pageText: image.pageText,
  screenshots: ['shots/W156-H5-01-login-captcha.png', 'shots/W156-H5-02-captcha-zoom.png'],
  requests: requests.map(({ responseBodyRaw, ...r }) => r), requestHosts: hosts,
  tabsBefore, tabsAfter,
  note: '本脚本只取图并落盘，不输入答案；答案由执行 Bot 读 ASCII 位图后经 argv 传给 02-walk。tabsBefore/After 用于核对已有 5173 宿主标签未被导航。',
};
fs.writeFileSync(path.join(OUT, 'captcha-phase.json'), JSON.stringify(result, null, 2));
fs.writeFileSync(path.join(OUT, 'captcha-page.txt'), image.pageText);
console.log(JSON.stringify({ at: result.at, targetId: target.id, captchaId, image: result.image, testAnswerCalls: result.testAnswerCalls, page: result.page, requestStatus: capRec.status, hosts }, null, 2));
console.log('saved', imageFile, 'and', path.join(OUT, 'captcha-phase.json'));
c.close();
