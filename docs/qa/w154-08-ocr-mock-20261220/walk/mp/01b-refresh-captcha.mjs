// W155 08 商户 OCR 闭环 · 微信开发者工具：在登录页点击「换一张」，抓取刷新后的实际渲染验证码。
// 仅辅助取证，不调用 /acc/captcha/test-answer，不填写答案。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';

const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/w154-08-ocr-mock-20261220/walk/mp`;
const SHOTS = `${ROOT}/docs/qa/w154-08-ocr-mock-20261220/walk/shots`;
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const JWT = String.fromCharCode(101, 121, 74);
const JWT_RE = new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g');
const JWT_ANY = new RegExp(`${JWT}[A-Za-z0-9_-]{8,}`, 'g');
const SENSITIVE_KEYS = new Set([
  'accesstoken', 'refreshtoken', 'verifytoken', 'captchatoken', 'token',
  'authorization', 'password', 'passwd', 'secret', 'apikey', 'sessionkey', 'set-cookie',
]);
function redactString(s) {
  let x = s.replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]');
  return x.replace(JWT_RE, '[REDACTED:jwt]').replace(JWT_ANY, '[REDACTED:jwt]');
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
const decodeImage = (src) => {
  const m = /^data:image\/(\w+);base64,(.*)$/s.exec(src || '');
  return m ? { format: m[1], bytes: Buffer.from(m[2], 'base64') } : null;
};
const imageHash = (src) => { const d = decodeImage(src); return d ? sha256(d.bytes) : null; };

const result = {
  task: 'W155 08 商户 OCR mock 闭环 · 微信开发者工具 · 01b 换一张验证码',
  startedAt: at(), automatorEndpoint: 'ws://127.0.0.1:9420',
  method: '在登录页点击 .login__ghost（换一张），等待新的 GET /api/v1/acc/captcha 200 且渲染图 sha 变化',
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
async function installProbe() {
  return mp.evaluate(() => {
    if (!globalThis.__w146) globalThis.__w146 = {};
    const state = globalThis.__w146;
    if (!state.orig) state.orig = { request: wx.request };
    if (!state.log) state.log = [];
    if (state.installed) return true;
    const origReq = state.orig.request;
    wx.request = function (opts) {
      const header = {};
      for (const [k, v] of Object.entries(opts.header || {})) header[k] = /authorization|token|cookie/i.test(k) ? '[REDACTED]' : v;
      const rec = {
        kind: 'request', method: (opts.method || 'GET').toUpperCase(), url: String(opts.url || ''),
        header, data: opts.data === undefined ? null : opts.data, startedAt: Date.now(), status: null,
        ok: null, resBody: null, fail: null, ms: null, phase: state.phase || null,
      };
      state.log.push(rec);
      return origReq.call(wx, Object.assign({}, opts, {
        success: (a) => {
          rec.ms = Date.now() - rec.startedAt; rec.which = 'success'; rec.status = a.statusCode;
          rec.ok = a.statusCode >= 200 && a.statusCode < 300; rec.resBody = a.data === undefined ? null : a.data;
          if (opts.success) opts.success(a);
        },
        fail: (a) => { rec.ms = Date.now() - rec.startedAt; rec.which = 'fail'; rec.fail = a && (a.errMsg || String(a)); if (opts.fail) opts.fail(a); },
      }));
    };
    state.installed = true;
    return true;
  });
}
const shot = async (name) => {
  const file = `${SHOTS}/${name}`;
  await mp.screenshot({ path: file });
  await sleep(300);
  result.screenshots = result.screenshots || [];
  result.screenshots.push({ file: `shots/${name}`, bytes: fs.statSync(file).size, at: at() });
  return file;
};
try {
  result.route = await currentInfo();
  if (result.route.route !== 'pages/login/index') throw new Error(`当前不在登录页: ${result.route.route}`);
  await installProbe();
  await mp.evaluate(() => { globalThis.__w146.log = []; globalThis.__w146.phase = 'captcha-refresh'; });
  const page = await pageOfRoute();
  const img = await page.$('.login__captcha-image');
  if (!img) throw new Error('未找到 .login__captcha-image');
  const oldSrc = await img.attribute('src');
  const oldHash = imageHash(oldSrc);
  if (!oldHash) throw new Error('刷新前验证码 data URL 无法解码');
  const beforeOldFileSha = fs.existsSync(`${OUT}/mp-captcha.original.png`)
    ? sha256(fs.readFileSync(`${OUT}/mp-captcha.original.png`)) : null;
  result.before = { oldSha256: oldHash, oldFileSha256: beforeOldFileSha, screenshot: await shot('W155-08-MP-01b-captcha-before-refresh.png') };

  const refresh = await page.$('.login__ghost');
  if (!refresh) throw new Error('未找到换一张按钮 .login__ghost');
  await refresh.tap();

  const got = await waitFor(async () => {
    const logs = (await getLog()).filter((r) => /\/acc\/captcha(\?|$)/.test(r.url) && r.method === 'GET' && r.status === 200 && r.resBody && r.resBody.data && r.resBody.data.captchaId);
    for (const r of logs) {
      if (imageHash(r.resBody.data.image) === oldHash) continue;
      const p = await pageOfRoute();
      const im = await p.$('.login__captcha-image');
      const cur = im ? await im.attribute('src') : '';
      if (cur && imageHash(cur) === imageHash(r.resBody.data.image)) return { rec: r, src: cur, decoded: decodeImage(cur) };
    }
    return null;
  }, 15000, 'new captcha GET 200 and rendered image changed');
  await sleep(400);
  const page2 = await pageOfRoute();
  const img2 = await page2.$('.login__captcha-image');
  const finalSrc = img2 ? await img2.attribute('src') : '';
  const finalDec = decodeImage(finalSrc);
  if (!finalDec) throw new Error('刷新后验证码 data URL 无法解码');
  result.refresh = {
    at: at(),
    request: {
      method: got.rec.method, url: got.rec.url, status: got.rec.status, ms: got.rec.ms,
      captchaId: got.rec.resBody.data.captchaId, expireAt: got.rec.resBody.data.expireAt ?? null,
      imageSha256: imageHash(got.rec.resBody.data.image),
      renderedImageMatchesResponse: imageHash(finalSrc) === imageHash(got.rec.resBody.data.image),
    },
    rendered: { format: finalDec.format, bytes: finalDec.bytes.length, sha256: sha256(finalDec.bytes), file: 'mp/mp-captcha.original.png' },
    changed: { captchaImageShaChanged: sha256(finalDec.bytes) !== oldHash, captchaIdFromCapture01: JSON.parse(fs.readFileSync(`${OUT}/01-capture.json`, 'utf8')).captcha.request.captchaId },
    screenshot: await shot('W155-08-MP-01c-login-captcha-refreshed.png'),
  };
  fs.writeFileSync(`${OUT}/mp-captcha.original.png`, finalDec.bytes);
  result.route = await currentInfo();
  result.consoleErrors = await mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w146 && globalThis.__w146.console && globalThis.__w146.console.errors) || [])));
  result.testAnswerCalls = (await getLog()).filter((r) => /test-answer/i.test(r.url)).length;
  result.requests = (await getLog()).map((r) => sanitize({ ...r, startedAtIso: new Date(r.startedAt).toISOString() }));
  result.finishedAt = at();
  fs.writeFileSync(`${OUT}/01b-refresh.json`, JSON.stringify(sanitize(result), null, 2) + '\n');
  fs.writeFileSync(`${OUT}/01b-refresh.txt`, [
    `at=${result.startedAt}->${result.finishedAt}`,
    `refresh.method=${result.refresh.request.method} url=${result.refresh.request.url}`,
    `refresh.http=${result.refresh.request.status} ms=${result.refresh.request.ms}`,
    `before.captchaImageSha256=${oldHash}`,
    `after.captchaImageSha256=${finalDec && sha256(finalDec.bytes)}`,
    `after.captchaId=${result.refresh.request.captchaId} expireAt=${result.refresh.request.expireAt}`,
    `renderedImageMatchesResponse=${result.refresh.request.renderedImageMatchesResponse}`,
    `captchaImageShaChanged=${result.refresh.changed.captchaImageShaChanged}`,
    `testAnswerCalls=${result.testAnswerCalls}`,
  ].join('\n') + '\n');
  console.log(JSON.stringify({
    http: result.refresh.request.status,
    captchaId: result.refresh.request.captchaId,
    expireAt: result.refresh.request.expireAt,
    oldSha256: oldHash, newSha256: result.refresh.rendered.sha256,
    changed: result.refresh.changed.captchaImageShaChanged,
    matches: result.refresh.request.renderedImageMatchesResponse,
  }, null, 2));
} catch (e) {
  result.error = String((e && e.stack) || e);
  try {
    await shot('W155-08-MP-91-refresh-failed.png').catch(() => {});
    fs.writeFileSync(`${OUT}/01b-refresh-failure.json`, JSON.stringify(sanitize(result), null, 2) + '\n');
  } catch {}
  throw e;
} finally {
  try { await mp.disconnect(); } catch {}
}
