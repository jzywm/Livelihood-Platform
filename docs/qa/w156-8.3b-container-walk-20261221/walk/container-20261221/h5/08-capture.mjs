// W156 H5 08 前置：为取得经营侧（MERCHANT）内存角色，按 R6「一次性登录 + 复用登录态」，
// 在新建独立标签页完成一次 13800002222 的页面验证码登录准备。本脚本只打开 15173、清 storage、
// 保存页面实际渲染的图形验证码 PNG，供执行 Bot 颜色分离位图转写；不输入答案、不调用 test-answer。
import fs from 'node:fs';
import path from 'node:path';
import { openH5Tab, connectTarget, sha256 } from '../cdp-lib.mjs';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const WROOT = path.resolve(OUT, '..');
const DEST = path.join(WROOT, '08', 'h5');
fs.mkdirSync(DEST, { recursive: true });
const BASE = 'http://127.0.0.1:15173';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();

const target = await openH5Tab('about:blank');
const c = await connectTarget(target);
await c.send('Network.enable', { maxPostDataSize: 10 * 1024 * 1024 });
await c.send('Page.enable');
await c.send('Runtime.enable');
const captchaReq = { seen: false };
let captchaBody = null;
let acceptCaptcha = false; // 只接受 reload 之后页面实际渲染的那张验证码
await c.send('Page.navigate', { url: `${BASE}/?w160=08&t=${Date.now()}` });
await sleep(1800);
await c.evaluate('localStorage.clear()');
captchaReq.seen = false; captchaBody = null; acceptCaptcha = true;
await c.send('Page.reload');
c.on((msg) => {
  if (!acceptCaptcha) return;
  if (msg.method === 'Network.responseReceived' && /\/acc\/captcha(\?|$)/.test(msg.params.response.url) && msg.params.response.status === 200) {
    captchaReq.seen = true;
  }
  if (msg.method === 'Network.loadingFinished' && captchaReq.seen && !captchaBody) {
    // 取最后一个 200 captcha 的响应体
    c.send('Network.getResponseBody', { requestId: msg.params.requestId }).then((b) => {
      try {
        const j = JSON.parse(b.body);
        if (j?.data?.captchaId && j?.data?.image) captchaBody = { requestId: msg.params.requestId, json: j, bodyRaw: b.body };
      } catch {}
    }).catch(() => {});
  }
});
const start = Date.now();
while (!captchaBody && Date.now() - start < 25000) await sleep(300);
if (!captchaBody) {
  console.log(JSON.stringify({ error: '未捕获 GET /acc/captcha 响应', targetId: target.id }, null, 2));
  process.exit(1);
}
const imgData = captchaBody.json.data.image;
const m = imgData.match(/^data:image\/(\w+);base64,(.*)$/s);
const png = Buffer.from(m[2], 'base64');
const pngPath = path.join(DEST, 'captcha.png');
fs.writeFileSync(pngPath, png);
await sleep(500);
const page = await c.evaluate(`(() => ({
  hash: location.hash, url: location.href,
  loginSubmit: !!document.querySelector('.login__submit'),
  captchaImgPresent: !!document.querySelector('.login__captcha-image'),
  demoButtonPresent: !!document.querySelector('.login__demo'),
  demoHintPresent: !!document.querySelector('.login__demo-hint'),
  inputCount: document.querySelectorAll('input').length,
  bodyText: document.body.innerText,
}))()`);
fs.writeFileSync(path.join(DEST, 'captcha-page.txt'), page.bodyText);
const meta = {
  at: at(), base: BASE, targetId: target.id, wsUrl: target.webSocketDebuggerUrl,
  captcha: { source: '页面实际渲染的图形验证码（GET /acc/captcha data.image）', captchaId: captchaBody.json.data.captchaId, type: captchaBody.json.data.type, imageBytes: png.length, imageSha256: sha256(png), png: '08/h5/captcha.png' },
  page: { hash: page.hash, loginSubmit: page.loginSubmit, captchaImgPresent: page.captchaImgPresent, demoButtonPresent: page.demoButtonPresent, demoHintPresent: page.demoHintPresent, inputCount: page.inputCount },
  note: 'R6：08 为取得 MERCHANT 内存角色，执行一次性页面验证码登录（13800002222）；本脚本不调用 test-answer、不关闭验证码。',
};
fs.writeFileSync(path.join(DEST, 'capture-meta.json'), JSON.stringify(meta, null, 2) + '\n');
console.log(JSON.stringify({ targetId: target.id, captchaId: meta.captcha.captchaId, imageSha256: meta.captcha.imageSha256, page: meta.page }, null, 2));
process.exit(0);
