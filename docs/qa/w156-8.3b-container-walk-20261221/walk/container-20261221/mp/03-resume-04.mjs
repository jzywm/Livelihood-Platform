// W156 · MP 04 下单失败轮后取证：复用已登录态（R6，不重走验证码），
// 读取 02-walk 注入的 wx.request 探针残留日志（提交阶段），保存页面 DOM 与截图。
// 只读设备状态 + 落盘证据，不重新登录、不重试下单。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';

const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221`;
const DEST = `${OUT}/resume-mp-04`;
fs.mkdirSync(DEST, { recursive: true });
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const at = () => new Date().toISOString();
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const JWT = String.fromCharCode(101, 121, 74);
const JWT_RE = new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g');
const JWT_ANY = new RegExp(`${JWT}[A-Za-z0-9_-]{8,}`, 'g');
const SENSITIVE_KEYS = new Set(['accesstoken', 'refreshtoken', 'verifytoken', 'captchatoken', 'token', 'authorization', 'password', 'passwd', 'secret', 'apikey', 'sessionkey', 'set-cookie']);
function redactString(s) {
  let x = s.replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]');
  x = x.replace(JWT_RE, '[REDACTED:jwt]').replace(JWT_ANY, '[REDACTED:jwt]');
  x = x.replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey|session_key)=)[^&"\s]+/gi, '$1[REDACTED]');
  x = x.replace(/((?:Signature|X-Amz-Signature|OSSAccessKeyId|security-token)=)[^&\s"']+/gi, '$1[REDACTED]');
  return x;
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
  if (/^(image|img|avatar)$/.test(k) && value.length > 500) {
    const m = value.match(/^data:image\/(\w+);base64,(.*)$/s);
    if (m) { const b = Buffer.from(m[2], 'base64'); return `[IMAGE:format=${m[1]};bytes=${b.length};sha256=${sha256(b)}]`; }
    return `[IMAGE:length=${value.length};sha256=${sha256(Buffer.from(value))}]`;
  }
  if (value.length > 500 && value.startsWith('data:image/')) {
    const m = value.match(/^data:image\/(\w+);base64,(.*)$/s);
    if (m) { const b = Buffer.from(m[2], 'base64'); return `[IMAGE:format=${m[1]};bytes=${b.length};sha256=${sha256(b)}]`; }
  }
  return redactString(value);
}

(async () => {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  const route = await mp.evaluate(() => {
    const ps = getCurrentPages();
    return ps.length ? { route: ps[ps.length - 1].route, stack: ps.map((p) => p.route) } : { route: null, stack: [] };
  });
  const page = await mp.currentPage();
  let text = '';
  try { const el = await page.$('*'); text = el ? await el.text() : ''; } catch {}
  const raw = await mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w156 && globalThis.__w156.log) || [])));
  const phase = await mp.evaluate(() => (globalThis.__w156 && globalThis.__w156.phase) || null);
  const consoleErrors = await mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w156 && globalThis.__w156.console && globalThis.__w156.console.errors) || [])));
  const reqs = raw.map((r) => sanitize(r));
  const shotFile = 'W156-MP-10-order-submit-result.png';
  let shot = null;
  try {
    await mp.screenshot({ path: `${OUT}/shots/${shotFile}` });
    const b = fs.readFileSync(`${OUT}/shots/${shotFile}`);
    shot = { file: shotFile, bytes: b.length, sha256: sha256(b) };
  } catch (e) { shot = { file: shotFile, error: String((e && e.message) || e) }; }
  const dump = {
    line: '04-order (resume after failure)',
    at: at(),
    source: 'mp/03-resume-04.mjs: reused logged-in MP session (R6; no captcha re-solve), read residual __w156 probe log from the submit phase',
    route, phase, probePhase: phase, requests: reqs, consoleErrors,
    requestSummary: reqs.map((r) => `${r.method} ${r.url} status=${r.status} ok=${r.ok} fail=${r.fail} ms=${r.ms}`),
    textFile: 'dom-MP-04-order-submit-result.txt',
    textExcerpt: text.slice(0, 1500),
    screenshot: shot,
  };
  fs.writeFileSync(`${DEST}/requests-MP-submit.json`, JSON.stringify(dump, null, 2) + '\n');
  fs.writeFileSync(`${DEST}/dom-MP-04-order-submit-result.txt`, text);
  fs.writeFileSync(`${DEST}/meta.json`, JSON.stringify({ at: at(), route, probePhase: phase, requestCount: reqs.length, requestSummary: dump.requestSummary, screenshot: shot, consoleErrorCount: consoleErrors.length }, null, 2) + '\n');
  console.log(JSON.stringify({ route, probePhase: phase, requestCount: reqs.length, requestSummary: dump.requestSummary, screenshot: shot, consoleErrorCount: consoleErrors.length }, null, 2));
  await mp.disconnect();
})().catch((e) => { console.error('FAILED', String((e && e.stack) || e)); process.exit(1); });
