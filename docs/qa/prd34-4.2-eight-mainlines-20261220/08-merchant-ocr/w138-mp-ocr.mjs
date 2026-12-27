// W138 微信开发者工具 08 商户 OCR：真实点击「选择证照图片」→ 原生 chooseImage → 取证
// 不使用 stub、不改 uni.chooseImage、不伪造响应。
import { createRequire } from 'node:module';
import fs from 'node:fs';
const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/prd34-4.2-eight-mainlines-20261220/08-merchant-ocr`;
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LOG = `${ROOT}/.tmp/w138/w138-mp-ocr.log`;
fs.writeFileSync(LOG, '');
const log = (...a) => { const s = new Date().toISOString() + ' ' + a.map((x) => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); fs.appendFileSync(LOG, s + '\n'); console.log(s); };
const sanitize = (v) => {
  if (Array.isArray(v)) return v.map(sanitize);
  if (v && typeof v === 'object') { const o = {}; for (const [k, val] of Object.entries(v)) o[/^(access.?token|refresh.?token|token|authorization|password|secret|api.?key|session.?key)$/i.test(k) ? k : k] = /^(access.?token|refresh.?token|token|authorization|password|secret|api.?key|session.?key)$/i.test(k) ? '<redacted>' : sanitize(val); return o; }
  if (typeof v === 'string') return v.replace(/Signature=[^&\s"']+/gi, 'Signature=<redacted>').replace(/Bearer\s+[A-Za-z0-9._-]+/g, 'Bearer <redacted>');
  return v;
};
const res = { task: 'W138 08 商户 OCR 真实选图尝试（开发者工具 + automator）', client: 'wechat-devtools + miniprogram-automator', endpoint: 'ws://127.0.0.1:9420', startedAt: new Date().toISOString(), pages: [], attempts: [] };
const save = () => fs.writeFileSync(`${OUT}/mp-ocr.json`, JSON.stringify(res, null, 2));
let mp;
const guard = setTimeout(() => { log('GLOBAL TIMEOUT'); try { if (mp) mp.disconnect(); } catch {} process.exit(3); }, 330000);
try {
  mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
  log('connected');
  const rt = async () => mp.evaluate(() => { const ps = getCurrentPages(); return ps.length ? { route: ps[ps.length - 1].route, stack: ps.map((p) => p.route) } : { route: null, stack: [] }; });
  const textOf = async () => { try { const p = await mp.currentPage(); const el = await p.$('*'); return el ? await el.text() : ''; } catch (e) { return ''; } };
  const rawNet = async () => mp.evaluate(() => JSON.parse(JSON.stringify(globalThis.__w138Log || [])));
  const netAll = async () => sanitize(await rawNet());
  const resetProbe = () => mp.evaluate(() => {
    if (!globalThis.__w138Orig) globalThis.__w138Orig = { request: wx.request, uploadFile: wx.uploadFile };
    globalThis.__w138Log = [];
    const push = (rec) => { globalThis.__w138Log.push(rec); };
    const origReq = globalThis.__w138Orig.request;
    wx.request = function (opts) {
      const rec = { kind: 'request', method: (opts.method || 'GET').toUpperCase(), url: String(opts.url || ''), data: opts.data === undefined ? null : opts.data, startedAt: Date.now(), status: null, ok: null, resBody: null, fail: null, ms: null };
      push(rec);
      const done = (which, arg) => { rec.ms = Date.now() - rec.startedAt; rec.which = which; if (which === 'success') { rec.status = arg.statusCode; rec.ok = arg.statusCode >= 200 && arg.statusCode < 300; rec.resBody = arg.data === undefined ? null : arg.data; } else { rec.fail = arg && (arg.errMsg || String(arg)); } };
      return origReq.call(wx, Object.assign({}, opts, { success: (a) => { done('success', a); if (opts.success) opts.success(a); }, fail: (a) => { done('fail', a); if (opts.fail) opts.fail(a); } }));
    };
    const origUp = globalThis.__w138Orig.uploadFile;
    wx.uploadFile = function (opts) {
      const rec = { kind: 'uploadFile', method: 'POST', url: String(opts.url || ''), filePath: String(opts.filePath || ''), name: opts.name || null, formData: opts.formData || null, startedAt: Date.now(), status: null, ok: null, resBody: null, fail: null, ms: null };
      push(rec);
      const done = (which, arg) => { rec.ms = Date.now() - rec.startedAt; rec.which = which; if (which === 'success') { rec.status = arg.statusCode; rec.ok = arg.statusCode >= 200 && arg.statusCode < 300; rec.resBody = arg.data === undefined ? null : arg.data; } else { rec.fail = arg && (arg.errMsg || String(arg)); } };
      return origUp.call(wx, Object.assign({}, opts, { success: (a) => { done('success', a); if (opts.success) opts.success(a); }, fail: (a) => { done('fail', a); if (opts.fail) opts.fail(a); } }));
    };
    return true;
  });
  const route0 = await rt();
  log('initial route', route0);
  if (route0.route !== 'pages/merchant/ocr/index') throw new Error('当前不在 OCR 空闲页: ' + JSON.stringify(route0));
  await resetProbe();
  await sleep(900);
  const idleShot = 'PRD34-4.2-08-ocr-idle-MP.png';
  await mp.screenshot({ path: `${ROOT}/成果/03-测试截图/${idleShot}` });
  const idleText = await textOf();
  const idleEntry = { page: 'merchant-ocr-idle', at: new Date().toISOString(), route: route0, requests: await netAll(), textExcerpt: idleText.slice(0, 2000), screenshot: idleShot, notes: '商户 OCR 空闲页（未选择图片，未发起 OCR 请求）' };
  res.pages.push(idleEntry); save();
  log('idle text', idleText.slice(0, 600), 'reqs', idleEntry.requests.length);

  // 真实点击选择图片
  const p = await mp.currentPage();
  const pick = await p.$('.ocr-page__pick');
  if (!pick) throw new Error('未找到 .ocr-page__pick');
  await pick.tap();
  fs.writeFileSync(`${ROOT}/.tmp/w138/ocr-pick-clicked.txt`, new Date().toISOString());
  const attempt = { method: 'real UI tap on .ocr-page__pick (uni.chooseImage)', clickedAt: new Date().toISOString(), note: '等待 Windows 原生打开对话框选图；脚本只打点、不代选文件、不替换 uni.chooseImage', observed: [] };
  res.attempts.push(attempt); save();
  log('CLICKED pick; waiting for file selection / network');

  // 等待最多 240 秒，直到出现 /aicore/ocr 或 uploadFile；之后再多等 20 秒抓后续
  const start = Date.now();
  let triggeredAt = null;
  let lastLog = 0;
  while (Date.now() - start < 240000) {
    await sleep(1500);
    let raw = [];
    try { raw = await rawNet(); } catch (e) {}
    const interesting = raw.filter((r) => (typeof r.url === 'string' && (/\/aicore\/ocr(\?|$|\/)/.test(r.url) || /\/aicore\/ocr\/uploads/.test(r.url))) || r.kind === 'uploadFile');
    if (interesting.length > 0) { triggeredAt = Date.now(); break; }
    if (Date.now() - lastLog > 10000) { lastLog = Date.now(); log('waiting...', Math.round((Date.now() - start) / 1000) + 's'); }
  }
  if (triggeredAt) {
    log('OCR/upload traffic observed, wait 20s');
    await sleep(20000);
  } else {
    log('no OCR/upload traffic within 240s');
  }
  // 如果窗口里出现识别结果，也等 UI 稳态
  await sleep(1000);
  const attemptShot = 'PRD34-4.2-08-ocr-after-pick-MP.png';
  try { await mp.screenshot({ path: `${ROOT}/成果/03-测试截图/${attemptShot}` }); } catch (e) { log('post screenshot failed', String(e)); }
  const afterText = await textOf();
  const afterReqs = await netAll();
  attempt.afterTextExcerpt = afterText.slice(0, 2500);
  attempt.requests = afterReqs;
  attempt.screenshot = attemptShot;
  attempt.durationMs = Date.now() - start;
  attempt.requestsCount = afterReqs.length;
  attempt.uploads = afterReqs.filter((r) => r.kind === 'uploadFile' || (typeof r.url === 'string' && r.url.includes('/aicore/ocr/uploads')));
  attempt.ocrCalls = afterReqs.filter((r) => typeof r.url === 'string' && /\/aicore\/ocr(\?|$|\/)/.test(r.url) && !r.url.includes('/uploads'));
  attempt.uploadAttempts = afterReqs.filter((r) => r.kind === 'uploadFile');
  attempt.finishedAt = new Date().toISOString();
  res.finalRoute = await rt();
  res.finishedAt = new Date().toISOString();
  save();
  log('done', { route: res.finalRoute, count: afterReqs.length, uploads: attempt.uploads.length, ocrCalls: attempt.ocrCalls.length });
  clearTimeout(guard);
  await mp.disconnect();
  log('disconnected');
} catch (e) {
  log('ERROR', String((e && e.stack) || e));
  res.error = String((e && e.stack) || e);
  res.finishedAt = new Date().toISOString();
  save();
  clearTimeout(guard);
  try { if (mp) await mp.disconnect(); } catch {}
  process.exit(1);
}
