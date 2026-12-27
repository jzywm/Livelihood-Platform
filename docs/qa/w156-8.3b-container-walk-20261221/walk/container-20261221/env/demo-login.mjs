// W156 8.3b · 容器内演示登录：经容器网关 POST /api/v1/acc/auth/demo-login 登录 3 个演示账号，
// 用返回的会话发起业务请求验证会话可用。演示码运行时从 成果/06-启动包/docker-compose.demo.yml 读取，
// 不在脚本/证据中重复明文；所有 token 落盘前脱敏为 [REDACTED:length=N]。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/w156-8.3b-container-walk-20261221/walk/container-20261221/env`;
const API = 'http://127.0.0.1:18081/api/v1';
const COMPOSE_DEMO = `${ROOT}/成果/06-启动包/docker-compose.demo.yml`;
const at = () => new Date().toISOString();
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const JWT = String.fromCharCode(101, 121, 74);
const JWT_RE = new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g');
const JWT_ANY = new RegExp(`${JWT}[A-Za-z0-9_-]{8,}`, 'g');
const SENSITIVE = new Set(['accesstoken', 'refreshtoken', 'verifytoken', 'token', 'authorization', 'password', 'secret', 'apikey', 'sessionkey']);
function redactString(s) {
  return s.replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]')
    .replace(JWT_RE, '[REDACTED:jwt]').replace(JWT_ANY, '[REDACTED:jwt]')
    .replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey)=)[^&\s"]+/gi, '$1[REDACTED]');
}
function sanitize(v, key = '') {
  if (Array.isArray(v)) return v.map((x) => sanitize(x));
  if (v && typeof v === 'object') {
    const o = {};
    for (const [k, val] of Object.entries(v)) o[k] = sanitize(val, k);
    return o;
  }
  if (typeof v !== 'string') return v;
  const k = key.toLowerCase();
  if (k === 'authorization') return '[REDACTED]';
  if (SENSITIVE.has(k)) return v.startsWith('[REDACTED') ? v : `[REDACTED:length=${v.length}]`;
  return redactString(v);
}

// 读取演示码：仅运行时内存使用，不落盘；证据只记录来源行号与脱敏长度。
const composeLines = fs.readFileSync(COMPOSE_DEMO, 'utf8').split(/\r?\n/);
const idxCode = composeLines.findIndex((l) => /^\s*DEMO_LOGIN_CODE:\s*"/.test(l));
const idxMobiles = composeLines.findIndex((l) => /^\s*DEMO_LOGIN_MOBILES:\s*"/.test(l));
const idxEnabled = composeLines.findIndex((l) => /^\s*DEMO_LOGIN_ENABLED:\s*"/.test(l));
if (idxCode < 0) throw new Error('未找到 DEMO_LOGIN_CODE 行');
const m = composeLines[idxCode].match(/DEMO_LOGIN_CODE:\s*"([^"]*)"/);
const demoCode = m[1];
if (!demoCode) throw new Error('DEMO_LOGIN_CODE 为空');
const mobiles = ['13800001111', '13800002222', '13800003333'];

const out = {
  task: 'W156 8.3b 容器内演示登录（经网关 API）', api: API,
  entry: '无页面入口，经网关 API（前端源码检索未发现 demo-login 调用入口，见 frontend-entry-scan.json）',
  demoCodeSource: { file: '成果/06-启动包/docker-compose.demo.yml', line: idxCode + 1, key: 'DEMO_LOGIN_CODE', valueLength: demoCode.length, valueSha256: sha256(demoCode).slice(0, 16), enabledLine: idxEnabled + 1, mobilesLine: idxMobiles + 1 },
  startedAt: at(), accounts: [], sessionChecks: [],
  note: '本脚本经网关 18081 调用 API（非页面级）；页面级 01 常规验证码登录见 walk/01-login 与 h5/mp-walk.json。',
};
const reqLog = [];
async function call(label, method, url, { token, body } = {}) {
  const headers = { accept: 'application/json' };
  if (body !== undefined) headers['content-type'] = 'application/json';
  if (token) headers.authorization = `Bearer ${token}`;
  const started = Date.now();
  let status = null; let text = ''; let error = null;
  try {
    const res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    status = res.status; text = await res.text();
    const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    reqLog.push({ label, method, url, status, ms: Date.now() - started, requestBodyKeys: body ? Object.keys(body) : null, setCookieCount: setCookie.length, setCookieNames: setCookie.map((c) => c.split('=')[0]), responseBytes: text.length });
  } catch (e) { error = String((e && e.message) || e); reqLog.push({ label, method, url, error }); }
  let json = null; try { json = JSON.parse(text); } catch {}
  return { status, ms: Date.now() - started, json, textLength: text.length, error };
}

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 2500;
for (const mobile of mobiles) {
  const attempts = [];
  let success = null;
  for (let i = 1; i <= MAX_ATTEMPTS; i++) {
    const r = await call(`demo-login ${mobile} #${i}`, 'POST', `${API}/acc/auth/demo-login`, { body: { mobile, code: demoCode } });
    const data = r.json?.data ?? {};
    const accessToken = typeof data.accessToken === 'string' ? data.accessToken : null;
    const attempt = {
      attempt: i, at: at(), status: r.status, ms: r.ms, code: r.json?.code ?? null, message: r.json?.message ?? null,
      traceId: r.json?.traceId ? 'present' : null,
      accessToken: accessToken ? `[REDACTED:length=${accessToken.length}]` : null,
      tokenType: data.tokenType ?? null, expiresIn: data.expiresIn ?? null, accountId: data.accountId ?? null, role: data.role ?? null, mfa: data.mfa ?? null,
      refreshInBody: Object.prototype.hasOwnProperty.call(data, 'refreshToken') || Object.prototype.hasOwnProperty.call(data, 'refresh_token'),
      setCookie: reqLog[reqLog.length - 1].setCookieNames ?? [],
    };
    attempts.push(attempt);
    if (r.status === 200 && r.json?.code === 0 && accessToken) { success = { r, data, accessToken, attempt }; break; }
    if (i < MAX_ATTEMPTS) await new Promise((r2) => setTimeout(r2, RETRY_DELAY_MS));
  }
  const lastAttempt = attempts[attempts.length - 1];
  const r = success ? success.r : { status: lastAttempt.status, ms: lastAttempt.ms, json: { code: lastAttempt.code, message: lastAttempt.message } };
  const data = success ? success.data : {};
  const accessToken = success ? success.accessToken : null;
  const account = {
    mobile, attemptsCount: attempts.length, succeededOnAttempt: success ? success.attempt.attempt : null,
    attempts, status: r.status, ms: r.ms, ok: r.status === 200 && r.json?.code === 0, code: r.json?.code ?? null, message: r.json?.message ?? null,
    traceId: r.json?.traceId ? 'present' : null,
    session: {
      accessToken: accessToken ? `[REDACTED:length=${accessToken.length}]` : null,
      tokenType: data.tokenType ?? null, expiresIn: data.expiresIn ?? null, accountId: data.accountId ?? null, role: data.role ?? null, mfa: data.mfa ?? null,
      refreshInBody: Object.prototype.hasOwnProperty.call(data, 'refreshToken') || Object.prototype.hasOwnProperty.call(data, 'refresh_token'),
    },
    setCookie: (reqLog[reqLog.length - 1].setCookieNames ?? []),
  };
  out.accounts.push(account);
  if (accessToken) {
    const me = await call(`acc/me ${mobile}`, 'GET', `${API}/acc/me`, { token: accessToken });
    const meData = me.json?.data ?? null;
    const red = await call(`cred/redblack ${mobile}`, 'GET', `${API}/cred/redblack?type=MERCHANT&listType=RED&pageSize=5`, { token: accessToken });
    const redData = red.json?.data ?? null;
    out.sessionChecks.push({
      mobile, accountId: account.session.accountId, role: account.session.role,
      me: { status: me.status, ms: me.ms, code: me.json?.code ?? null, ok: me.status === 200 && me.json?.code === 0, fields: meData ? Object.keys(meData) : null, accountId: meData?.accountId ?? meData?.id ?? null, role: meData?.role ?? null, mobileMasked: typeof meData?.mobile === 'string' ? meData.mobile.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2') : (meData?.mobile ?? null) },
      business: { name: 'GET /cred/redblack?type=MERCHANT&listType=RED&pageSize=5', status: red.status, ms: red.ms, code: red.json?.code ?? null, ok: red.status === 200 && red.json?.code === 0, listCount: Array.isArray(redData?.list ?? redData?.items) ? (redData.list ?? redData.items).length : null, total: redData?.total ?? null },
    });
  }
  await new Promise((r2) => setTimeout(r2, 300));
}

// 前端入口扫描：H5 与小程序源码中是否存在 demo-login 调用/页面入口。
fs.mkdirSync(`${OUT}/demo-login`, { recursive: true });
function scanDir(dir, pattern, acc) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', 'dist', '.git', 'build'].includes(ent.name)) continue;
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) scanDir(p, pattern, acc);
    else if (/\.(ts|vue|js|json|wxml|wxs)$/.test(ent.name)) {
      let t = ''; try { t = fs.readFileSync(p, 'utf8'); } catch { continue; }
      if (pattern.test(t)) acc.push(path.relative(ROOT, p).replace(/\\/g, '/'));
    }
  }
}
const hits = [];
for (const d of ['apps/miniprogram/src', 'apps/pc/src', 'packages']) { try { scanDir(path.join(ROOT, d), /demo-login|demoLogin|demo_login/i, hits); } catch {} }
const scan = { at: at(), pattern: 'demo-login|demoLogin|demo_login', scope: ['apps/miniprogram/src', 'apps/pc/src', 'packages'], hits: [...new Set(hits)].sort(), conclusion: hits.length ? '存在引用，需人工核对是否为页面入口' : '前端无 demo-login 页面入口或调用；仅经网关 API' };
fs.writeFileSync(`${OUT}/demo-login/frontend-entry-scan.json`, JSON.stringify(scan, null, 2) + '\n');

out.requests = reqLog;
out.finishedAt = at();
fs.writeFileSync(`${OUT}/demo-login/demo-login.json`, JSON.stringify(sanitize(out), null, 2) + '\n');
fs.writeFileSync(`${OUT}/demo-login/requests-redacted.json`, JSON.stringify(sanitize(reqLog), null, 2) + '\n');
const lines = [
  `at=${out.startedAt}->${out.finishedAt}`,
  `api=${API}`,
  `demoCodeSource=${out.demoCodeSource.file}#L${out.demoCodeSource.line} (value length=${demoCode.length}, sha256_16=${out.demoCodeSource.valueSha256})`,
  `entry=${out.entry}`,
  ...out.accounts.map((a) => `account mobile=${a.mobile} status=${a.status} code=${a.code} ms=${a.ms} role=${a.session.role} accountId=${a.session.accountId} tokenType=${a.session.tokenType} expiresIn=${a.session.expiresIn} mfa=${a.session.mfa} accessToken=${a.session.accessToken} refreshInBody=${a.session.refreshInBody} setCookie=${JSON.stringify(a.setCookie)}`),
  ...out.accounts.flatMap((a) => a.attempts.map((t) => `  attempt mobile=${a.mobile} #${t.attempt} at=${t.at} status=${t.status} ms=${t.ms} code=${t.code} message=${t.message} role=${t.role} accountId=${t.accountId} accessToken=${t.accessToken} refreshInBody=${t.refreshInBody}`)),
  ...out.sessionChecks.map((c) => `session ${c.mobile} acc/me=${c.me.status}/${c.me.code} ok=${c.me.ok} role=${c.me.role}; cred/redblack=${c.business.status}/${c.business.code} ok=${c.business.ok} list=${c.business.listCount} total=${c.business.total}`),
  `frontendEntryHits=${JSON.stringify(scan.hits)} -> ${scan.conclusion}`,
  'requests:',
  ...reqLog.map((r, i) => `  #${i + 1} ${r.method} ${r.url} ${r.status ?? r.error ?? ''} ${r.ms ?? ''}ms setCookie=${JSON.stringify(r.setCookieNames ?? null)} bodyKeys=${JSON.stringify(r.requestBodyKeys ?? null)}`),
];
fs.writeFileSync(`${OUT}/demo-login/demo-login.txt`, lines.join('\n') + '\n');
console.log(lines.join('\n'));
