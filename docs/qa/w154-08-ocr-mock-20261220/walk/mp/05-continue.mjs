// W152 07 AI 助手线 · 微信开发者工具：进入登录页并抓取当前页面实际渲染的图形验证码。
// 入口沿用 W138：清 storage -> reLaunch 首页 -> switchTab 我的 -> 登录页。
// 不调用 /acc/captcha/test-answer，不自动填写，验证码由执行 Bot 从落盘 PNG 的主色分离 ASCII 位图读出。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';

const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/w154-08-ocr-mock-20261220/walk/mp`;
const SHOTS = `${ROOT}/docs/qa/w154-08-ocr-mock-20261220/walk/shots`;
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const entry = (process.argv.find((x) => x.startsWith('--entry='))?.slice('--entry='.length)) || 'mine';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

const result = {
  task: 'W155 08 商户 OCR mock 闭环 · 微信开发者工具 · 02 登录并走查商户 OCR 页',
  entry,
  entryDescription: entry === 'mine'
    ? 'W138 原入口：清 storage -> reLaunch /pages/home/index -> switchTab /pages/mine/index -> 登录页'
    : '既有入口：清 storage -> reLaunch /pages/login/index',
  client: 'wechat-devtools + miniprogram-automator',
  automatorEndpoint: 'ws://127.0.0.1:9420',
  startedAt: at(),
  testAnswerNote: '本脚本不调用、不依赖 /acc/captcha/test-answer；答案不在本脚本内。',
};

// 不出现字面 JWT 前缀，便于整目录扫描。
const JWT = String.fromCharCode(101, 121, 74);
const JWT_RE = new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g');
const JWT_ANY = new RegExp(`${JWT}[A-Za-z0-9_-]{8,}`, 'g');
const SENSITIVE_KEYS = new Set([
  'accesstoken', 'refreshtoken', 'verifytoken', 'captchatoken', 'token',
  'authorization', 'password', 'passwd', 'secret', 'apikey', 'sessionkey', 'set-cookie',
]);
function redactString(s) {
  let x = s.replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]');
  x = x.replace(JWT_RE, '[REDACTED:jwt]').replace(JWT_ANY, '[REDACTED:jwt]');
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
  return redactString(value);
}
const tokenMeta = (obj, prefix = '', out = []) => {
  if (Array.isArray(obj)) obj.forEach((v, i) => tokenMeta(v, `${prefix}[${i}]`, out));
  else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      const p = prefix ? `${prefix}.${k}` : k;
      if (/token|authorization|password|secret/i.test(k)) {
        out.push({ path: p, type: typeof v, present: v !== null && v !== undefined && v !== '', length: typeof v === 'string' ? v.length : null });
      }
      tokenMeta(v, p, out);
    }
  }
  return out;
};
const decodeImage = (src) => {
  const m = /^data:image\/(\w+);base64,(.*)$/s.exec(src || '');
  if (!m) return null;
  return { format: m[1], bytes: Buffer.from(m[2], 'base64') };
};
const imageHashFromDataUrl = (dataUrl) => {
  const dec = decodeImage(dataUrl);
  return dec ? sha256(dec.bytes) : null;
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
const getConsoleErrors = async () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w146 && globalThis.__w146.console && globalThis.__w146.console.errors) || [])));

async function installProbe() {
  return mp.evaluate(() => {
    if (!globalThis.__w146) globalThis.__w146 = {};
    const state = globalThis.__w146;
    if (!state.orig) state.orig = { request: wx.request, uploadFile: wx.uploadFile };
    if (!state.log) state.log = [];
    if (!state.console) state.console = { errors: [], hookInstalled: false };
    if (!state.console.hookInstalled) {
      const origErr = console.error;
      console.error = function (...args) {
        try {
          state.console.errors.push({
            at: Date.now(),
            source: 'console.error',
            text: args.map((a) => {
              try { return typeof a === 'string' ? a : JSON.stringify(a); } catch { return String(a); }
            }).join(' ').slice(0, 1500),
          });
        } catch {}
        return origErr.apply(console, args);
      };
      state.console.hookInstalled = true;
      try {
        if (typeof wx.onError === 'function') {
          wx.onError(function (err) {
            state.console.errors.push({ at: Date.now(), source: 'wx.onError', text: String((err && err.message) || err).slice(0, 1500) });
          });
        }
      } catch {}
      try {
        if (typeof wx.onUnhandledRejection === 'function') {
          wx.onUnhandledRejection(function (res) {
            let text = '';
            try { text = JSON.stringify({ reason: res.reason }); } catch { text = String(res); }
            state.console.errors.push({ at: Date.now(), source: 'wx.onUnhandledRejection', text: text.slice(0, 1500) });
          });
        }
      } catch {}
    }
    if (state.installed) return true;
    const origReq = state.orig.request;
    wx.request = function (opts) {
      const header = {};
      for (const [k, v] of Object.entries(opts.header || {})) {
        header[k] = /authorization|token|cookie/i.test(k) ? '[REDACTED]' : v;
      }
      const rec = {
        kind: 'request', method: (opts.method || 'GET').toUpperCase(), url: String(opts.url || ''),
        header, data: opts.data === undefined ? null : opts.data,
        startedAt: Date.now(), status: null, ok: null, resBody: null, fail: null, ms: null,
        phase: state.phase || null,
      };
      state.log.push(rec);
      const done = (which, arg) => {
        rec.ms = Date.now() - rec.startedAt;
        rec.which = which;
        if (which === 'success') {
          rec.status = arg.statusCode;
          rec.ok = arg.statusCode >= 200 && arg.statusCode < 300;
          rec.resBody = arg.data === undefined ? null : arg.data;
        } else rec.fail = arg && (arg.errMsg || String(arg));
      };
      return origReq.call(wx, Object.assign({}, opts, {
        success: (a) => { done('success', a); if (opts.success) opts.success(a); },
        fail: (a) => { done('fail', a); if (opts.fail) opts.fail(a); },
      }));
    };
    const origUp = state.orig.uploadFile;
    wx.uploadFile = function (opts) {
      const rec = {
        kind: 'uploadFile', method: 'POST', url: String(opts.url || ''),
        filePath: String(opts.filePath || ''), name: opts.name || null, formData: opts.formData || null,
        startedAt: Date.now(), status: null, ok: null, resBody: null, fail: null, ms: null,
        phase: state.phase || null,
      };
      state.log.push(rec);
      const done = (which, x) => {
        rec.ms = Date.now() - rec.startedAt;
        rec.which = which;
        if (which === 'success') {
          rec.status = x.statusCode; rec.ok = x.statusCode >= 200 && x.statusCode < 300;
          rec.resBody = x.data === undefined ? null : x.data;
        } else rec.fail = x && (x.errMsg || String(x));
      };
      return origUp.call(wx, Object.assign({}, opts, {
        success: (a) => { done('success', a); if (opts.success) opts.success(a); },
        fail: (a) => { done('fail', a); if (opts.fail) opts.fail(a); },
      }));
    };
    state.installed = true;
    return true;
  });
}

const shot = async (name) => {
  const file = `${SHOTS}/${name}`;
  for (let i = 1; i <= 4; i++) {
    try {
      await mp.screenshot({ path: file });
      await sleep(300);
      result.screenshots = result.screenshots || [];
      result.screenshots.push({ file: `shots/${name}`, bytes: fs.statSync(file).size, at: at(), attempt: i });
      console.log('screenshot', name, fs.statSync(file).size, 'attempt', i);
      return file;
    } catch (e) {
      console.log('screenshot failed', name, i, String((e && e.message) || e).split('\n')[0]);
      await sleep(2000);
    }
  }
  throw new Error('screenshot failed: ' + name);
};

const at2 = () => new Date().toISOString();
const sleep2 = (ms) => new Promise((r) => setTimeout(r, ms));
const safe = async (label, fn) => {
  let lastErr = null;
  for (let i = 0; i < 3; i++) {
    try { return { ok: true, value: await fn() }; } catch (e) { lastErr = String((e && e.message) || e); await sleep2(300); }
  }
  result.readErrors.push({ label, error: lastErr });
  return { ok: false, value: null };
};
result.task = 'W155 08 商户 OCR mock 闭环 · 微信开发者工具 · 05 结果页 DOM 回读与收尾（不重新登录、不重新上传、不产生新业务请求）';
result.startedAt = at();
result.note = '承接 04：04 已完成登录态沿用、uploads 200、页面直传本机 mock-oss HTTP 200、OCR 提交 202 生成 taskId、tasks 轮询 SUCCEEDED 且页面显示结果；但 04 在读取 .ocr-result 时 automator 连接抛出 [object Object]，未生成 04-walk.json（04 失败轮已保留在 mp/attempt7/）。本 05 只读当前已渲染结果并收尾，不重发任何上传/识别请求。';
result.readErrors = [];
try {
  result.route = await currentInfo();
  result.wxChooseImageBeforeRestore = await mp.evaluate(() => typeof wx.chooseImage);
  result.pageTaskRefs = await safe('page data taskIds', async () => mp.evaluate(() => {
    const ps = getCurrentPages();
    const p = ps[ps.length - 1];
    const d = (p && p.data) || {};
    let json = '';
    try { json = JSON.stringify(d); } catch { json = ''; }
    const ids = [];
    const re = /task_[a-z0-9]+/g;
    let m;
    while ((m = re.exec(json)) !== null) if (!ids.includes(m[0])) ids.push(m[0]);
    return { route: p && p.route, dataKeys: Object.keys(d), taskIds: ids, dataJsonBytes: json.length };
  }));
  result.screenshotResult = await shot('W155-08-MP-12-ocr-result-r5.png');
  const page = await pageOfRoute();
  const cls = (name) => `contains(concat(" ",normalize-space(@class)," ")," ${name} ")`;
  const rootX = `//*[${cls('ocr-result')}]`;
  const root = await safe('root xpath', async () => await page.xpath(rootX));
  if (!root.ok || !root.value) throw new Error('未找到 .ocr-result：' + JSON.stringify(result.readErrors));
  const rootEl = root.value;
  const attr = async (name) => (await safe('root attr ' + name, async () => await rootEl.attribute(name))).value;
  const xtext = async (label, xp) => (await safe(label, async () => { const e = await (await pageOfRoute()).xpath(xp); return e ? await e.text() : null; })).value;
  const xtexts = async (label, xpTpl, max) => {
    const out = [];
    for (let i = 1; i <= max; i++) {
      const r = await safe(`${label}[${i}]`, async () => { const e = await (await pageOfRoute()).xpath(xpTpl.replace('__I__', String(i))); return e ? await e.text() : null; });
      if (!r.ok) break;
      if (r.value === null) break;
      out.push(r.value);
    }
    return out;
  };
  result.ocrResult = {
    at: at2(),
    dataTier: await attr('data-tier'),
    dataRegion: await attr('data-region'),
    rootText: await (await safe('root text', async () => await rootEl.text())).value,
    tierLabel: await xtext('tier label', `(//*[${cls('ocr-result__tier')}])[1]`),
    confidenceLabel: await xtext('confidence label', `(//*[${cls('ocr-result__confidence')}])[1]`),
    hints: await xtexts('hint', `(//*[${cls('ocr-result__hint')}])[__I__]`, 10),
    summaries: await xtexts('summary', `(//*[${cls('ocr-result__summary')}])[__I__]`, 10),
    fields: [],
    suggestions: await xtexts('suggestion', `(//*[${cls('ocr-result__suggestion')}])[__I__]`, 10),
    actions: await xtexts('action', `(//*[${cls('ocr-result__action')}])[__I__]`, 10),
    redline: await xtext('redline', `(//*[${cls('ocr-result__redline')}])[1]`),
    handled: await xtext('handled', `(//*[${cls('ocr-result__handled')}])[1]`),
  };
  for (let i = 1; i <= 20; i++) {
    const f = await safe(`field[${i}]`, async () => await (await pageOfRoute()).xpath(`(//*[${cls('ocr-result__field')}])[${i}]`));
    if (!f.ok || !f.value) break;
    const el = f.value;
    result.ocrResult.fields.push({
      index: i,
      dataField: await (await safe(`field[${i}].data-field`, async () => await el.attribute('data-field'))).value,
      dataFieldTier: await (await safe(`field[${i}].data-field-tier`, async () => await el.attribute('data-field-tier'))).value,
      text: await (await safe(`field[${i}].text`, async () => await el.text())).value,
      name: await xtext(`field[${i}].name`, `(//*[${cls('ocr-result__field-name')}])[${i}]`),
      value: await xtext(`field[${i}].value`, `(//*[${cls('ocr-result__field-value')}])[${i}]`),
      confidence: await xtext(`field[${i}].confidence`, `(//*[${cls('ocr-result__field-confidence')}])[${i}]`),
    });
  }
  result.ocrResult.pageText = await (await safe('page text', async () => await (await (await pageOfRoute()).$('*')).text())).value;
  fs.writeFileSync(`${OUT}/05-ocr-result-dom.txt`, JSON.stringify(result.ocrResult, null, 2) + '\n');
  try { await mp.evaluate(() => wx.pageScrollTo({ scrollTop: 900, duration: 0 })); await sleep2(600); } catch (e) { result.scrollError = String((e && e.message) || e); }
  result.screenshotFinal = await shot('W155-08-MP-13-ocr-final-r5.png');
  const logs = await getLog();
  result.requests = logs.map((r) => sanitize({ ...r, startedAtIso: new Date(r.startedAt).toISOString() }));
  fs.writeFileSync(`${OUT}/05-all-requests.redacted.json`, JSON.stringify(result.requests, null, 2) + '\n');
  result.requestCount = logs.length;
  result.counters = {
    uploadsPosts: logs.filter((r) => /\/aicore\/ocr\/uploads/.test(r.url) && r.method === 'POST').length,
    mockOssRequests: logs.filter((r) => /\/aicore\/mock-oss\//.test(r.url)).length,
    ocrPosts: logs.filter((r) => /\/aicore\/ocr(\?|$)/.test(r.url) && r.method === 'POST').length,
    tasksGets: logs.filter((r) => /\/aicore\/tasks\//.test(r.url) && r.method === 'GET').length,
    testAnswerCalls: logs.filter((r) => /test-answer/i.test(r.url)).length,
    ossExampleComCalls: logs.filter((r) => /oss\.example\.com/i.test(r.url)).length,
    ossExampleComFailures: logs.filter((r) => /oss\.example\.com/i.test(r.url) && (r.ok === false || (r.status && r.status >= 400) || r.fail)).length,
    refreshCalls: logs.filter((r) => /\/acc\/auth\/refresh/.test(r.url)).length,
  };
  result.consoleErrors = await mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w146 && globalThis.__w146.console && globalThis.__w146.console.errors) || [])));
  // 恢复：注入前 wx.chooseImage 的值为 undefined（自有属性，configurable/writable），此处恢复为 undefined 而非删除属性。
  result.wxChooseImageRestore = await mp.evaluate(() => {
    let err = null;
    try { wx.chooseImage = undefined; } catch (e) { err = String((e && e.message) || e); }
    return { err, typeofNow: typeof wx.chooseImage };
  });
  result.finishedAt = at();
  fs.writeFileSync(`${OUT}/05-walk.json`, JSON.stringify(sanitize(result), null, 2) + '\n');
  fs.writeFileSync(`${OUT}/05-walk.txt`, [
    `at=${result.startedAt}->${result.finishedAt}`,
    `route=${result.route && result.route.route} stack=${JSON.stringify(result.route && result.route.stack)}`,
    `wx.chooseImage beforeRestore=${result.wxChooseImageBeforeRestore} afterRestore=${result.wxChooseImageRestore && result.wxChooseImageRestore.typeofNow}`,
    `pageTaskRefs=${JSON.stringify(result.pageTaskRefs && result.pageTaskRefs.value)}`,
    `ocrResult: data-tier=${result.ocrResult.dataTier} tierLabel=${result.ocrResult.tierLabel} confidence=${result.ocrResult.confidenceLabel} fields=${result.ocrResult.fields.length} hints=${result.ocrResult.hints.length} suggestions=${result.ocrResult.suggestions.length} actions=${JSON.stringify(result.ocrResult.actions)}`,
    `fields=${JSON.stringify(result.ocrResult.fields.map((f) => ({ f: f.dataField, tier: f.dataFieldTier, name: f.name, value: f.value, confidence: f.confidence })))}`,
    `hints=${JSON.stringify(result.ocrResult.hints)}`,
    `summaries=${JSON.stringify(result.ocrResult.summaries)}`,
    `suggestions=${JSON.stringify(result.ocrResult.suggestions)}`,
    `redline=${result.ocrResult.redline}`,
    `requests=${result.requestCount} counters=${JSON.stringify(result.counters)}`,
    `consoleErrors=${(result.consoleErrors || []).length}`,
    `readErrors=${JSON.stringify(result.readErrors)}`,
    `screenshots:`,
    ...((result.screenshots || []).map((s) => `  ${s.file} ${s.bytes}B`)),
  ].join('\n') + '\n');
  console.log(JSON.stringify({
    fields: result.ocrResult.fields.length,
    tier: result.ocrResult.dataTier, tierLabel: result.ocrResult.tierLabel, confidence: result.ocrResult.confidenceLabel,
    hints: result.ocrResult.hints, summaries: result.ocrResult.summaries, suggestions: result.ocrResult.suggestions, actions: result.ocrResult.actions,
    redline: result.ocrResult.redline,
    counters: result.counters, consoleErrors: (result.consoleErrors || []).length, readErrors: result.readErrors,
    chooseAfterRestore: result.wxChooseImageRestore,
  }, null, 2));
} catch (e) {
  result.error = String((e && e.stack) || e);
  try {
    result.routeAtFailure = await currentInfo();
    fs.writeFileSync(`${OUT}/05-failure.txt`, await (async () => { try { return await (await (await pageOfRoute()).$('*')).text(); } catch { return ''; } })());
    await shot('W155-08-MP-99-failure-r5.png').catch(() => {});
    fs.writeFileSync(`${OUT}/05-failure.json`, JSON.stringify(sanitize(result), null, 2) + '\n');
  } catch {}
  throw e;
} finally {
  try { await mp.disconnect(); } catch {}
}
