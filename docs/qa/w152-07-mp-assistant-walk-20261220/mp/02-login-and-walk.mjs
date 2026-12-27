// W152 07 AI 助手线 · 微信开发者工具：提交已由执行 Bot 读出的验证码，登录后走首页与 AI 助手。
// 不调用 /acc/captcha/test-answer；答案只从命令行传入；不修改源码/服务；令牌全部脱敏。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';

const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/w152-07-mp-assistant-walk-20261220/mp`;
const SHOTS = `${ROOT}/docs/qa/w152-07-mp-assistant-walk-20261220/shots`;
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const arg = (name) => process.argv.find((x) => x.startsWith(`--${name}=`))?.slice(name.length + 3);
const answer = arg('answer');
const account = '13800001111';
const MESSAGE = '推荐大米，预算50元以内';
if (!answer) throw new Error('需要 --answer=<执行 Bot 从页面验证码图读出的 4 位答案>');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

const JWT = String.fromCharCode(101, 121, 74);
const JWT_RE = new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g');
const JWT_ANY = new RegExp(`${JWT}[A-Za-z0-9_-]{8,}`, 'g');
const SENSITIVE_KEYS = new Set(['accesstoken', 'refreshtoken', 'verifytoken', 'captchatoken', 'token', 'authorization', 'password', 'passwd', 'secret', 'apikey', 'sessionkey', 'set-cookie']);
function redactString(s) {
  let x = s.replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]');
  x = x.replace(JWT_RE, '[REDACTED:jwt]').replace(JWT_ANY, '[REDACTED:jwt]');
  // 登录请求体里的 captchaToken 藏在 JSON 字符串内，按键名脱敏覆盖不到。
  return x.replace(/\bct_[A-Za-z0-9]{6,}/g, '[REDACTED:captchaToken]');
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
      if (/token|authorization|password|secret/i.test(k)) out.push({ path: p, type: typeof v, present: v !== null && v !== undefined && v !== '', length: typeof v === 'string' ? v.length : null });
      tokenMeta(v, p, out);
    }
  }
  return out;
};
const imageHashFromDataUrl = (dataUrl) => {
  const m = /^data:image\/\w+;base64,(.*)$/s.exec(dataUrl || '');
  return m ? sha256(Buffer.from(m[1], 'base64')) : null;
};

const result = {
  task: 'W152 07 AI 助手线 · 微信开发者工具 · 02 登录、首页与 AI 助手',
  startedAt: at(),
  client: 'wechat-devtools + miniprogram-automator',
  automatorEndpoint: 'ws://127.0.0.1:9420',
  account,
  answerSource: '执行 Bot 从登录页实际渲染 PNG 的主色分离 ASCII 位图读出，经命令行 --answer 传入；未调用 /acc/captcha/test-answer，未从服务端日志/测试代码/其他 Bot 取答案。',
  answerFromTestAnswer: false,
  message: MESSAGE,
  screenshots: [],
  failure: null,
};
const log = (...a) => console.log(at(), ...a);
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
  const start = Date.now(); let last;
  while (Date.now() - start < ms) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = String((e && e.message) || e); }
    await sleep(300);
  }
  throw new Error(`timeout: ${label}${last ? ' ' + last : ''}`);
};
const getLog = async () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w146 && globalThis.__w146.log) || [])));
const getConsoleErrors = async () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w146 && globalThis.__w146.console && globalThis.__w146.console.errors) || [])));
const setPhase = (phase) => mp.evaluate((p) => { if (globalThis.__w146) globalThis.__w146.phase = p; }, phase);
const shot = async (name) => {
  const file = `${SHOTS}/${name}`;
  let last;
  for (let i = 1; i <= 4; i++) {
    try {
      await mp.screenshot({ path: file });
      await sleep(300);
      const item = { file: `shots/${name}`, bytes: fs.statSync(file).size, at: at(), attempt: i, inspectedByHuman: false, note: '未经人工目视核对' };
      result.screenshots.push(item);
      log('screenshot', name, item.bytes, 'attempt', i);
      return file;
    } catch (e) {
      last = e;
      log('screenshot failed', name, i, String((e && e.message) || e).split('\n')[0]);
      await sleep(2000);
    }
  }
  throw last;
};
const pageText = async () => {
  try { const p = await pageOfRoute(); const el = await p.$('*'); return el ? await el.text() : ''; } catch { return ''; }
};

try {
  const installed = await mp.evaluate(() => !!(globalThis.__w146 && globalThis.__w146.installed));
  if (!installed) throw new Error('探针未安装：请先运行 01-capture-login.mjs');
  result.env = await mp.evaluate(() => {
    const sys = (() => { try { return wx.getSystemInfoSync(); } catch { return {}; } })();
    let accountInfo = null; try { accountInfo = wx.getAccountInfoSync(); } catch {}
    return { SDKVersion: sys.SDKVersion, platform: sys.platform, model: sys.model, version: sys.version, windowWidth: sys.windowWidth, windowHeight: sys.windowHeight, accountInfo };
  });
  const routeBefore = await currentInfo();
  result.routeBefore = routeBefore;
  if (routeBefore.route !== 'pages/login/index') throw new Error('当前不在登录页: ' + JSON.stringify(routeBefore));
  const page = await pageOfRoute();
  const img = await page.$('.login__captcha-image');
  if (!img) throw new Error('未找到 .login__captcha-image');
  const src = await img.attribute('src');
  const currentSha = imageHashFromDataUrl(src);
  const savedSha = sha256(fs.readFileSync(`${OUT}/mp-captcha.original.png`));
  result.captchaCheck = { currentSha256: currentSha, savedSha256: savedSha, matchesRenderedReadImage: currentSha === savedSha };
  if (currentSha !== savedSha) throw new Error(`页面验证码与已读图片不一致: current=${currentSha} saved=${savedSha}`);
  const getRecs = (await getLog()).filter((r) => /\/acc\/captcha(\?|$)/.test(r.url) && r.method === 'GET' && r.status === 200 && r.resBody && r.resBody.data && r.resBody.data.captchaId);
  const matchGet = getRecs.find((r) => imageHashFromDataUrl(r.resBody.data.image) === currentSha);
  if (!matchGet) throw new Error('未找到与页面图匹配的 GET /acc/captcha 200 记录');
  result.captchaCheck.captchaId = matchGet.resBody.data.captchaId;
  result.captchaCheck.expireAt = matchGet.resBody.data.expireAt || null;
  result.captchaCheck.get200Count = getRecs.length;

  await setPhase('login-submit');
  const inputs = await page.$$('.login__input');
  if (!inputs || inputs.length !== 2) throw new Error('登录输入框数量 ' + (inputs ? inputs.length : 0));
  await inputs[0].input(account);
  await inputs[1].input(answer);
  let filled = [];
  try { filled = [await inputs[0].value(), await inputs[1].value()]; } catch {}
  result.manualInput = {
    at: at(), account, codeRead: answer, codeLength: answer.length,
    filledValuesMask: filled.map((v, i) => (i === 0 ? v : v === answer ? 'matched-read-answer' : '[mismatch]')),
    readEvidence: 'mp/mp-captcha-read.json', testAnswerUsed: false,
    note: '执行 Bot 读出后通过命令行参数传入；脚本只执行输入动作，不自动推断答案。',
  };
  result.filledScreenshot = await shot('W152-07-MP-02-login-filled.png');
  fs.writeFileSync(`${OUT}/02-login-page-filled.txt`, await pageText());
  const submit = await page.$('.login__submit');
  if (!submit) throw new Error('未找到 .login__submit');
  await submit.tap();

  const verifyRec = await waitFor(async () => {
    const list = (await getLog()).filter((r) => /\/acc\/captcha\/verify/.test(r.url) && r.method === 'POST' && r.phase === 'login-submit' && r.status !== null);
    return list.length ? list[list.length - 1] : null;
  }, 20000, 'verify response');
  fs.writeFileSync(`${OUT}/02-login-verify.redacted.json`, JSON.stringify(sanitize(verifyRec), null, 2));
  result.verify = {
    at: at(), method: verifyRec.method, url: verifyRec.url, status: verifyRec.status, ms: verifyRec.ms,
    code: verifyRec.resBody && verifyRec.resBody.code,
    dataSuccess: verifyRec.resBody && verifyRec.resBody.data && verifyRec.resBody.data.success,
    dataMessage: verifyRec.resBody && verifyRec.resBody.data && verifyRec.resBody.data.message,
    tokenMeta: verifyRec.resBody ? tokenMeta(verifyRec.resBody) : [],
  };
  if (!(verifyRec.status === 200 && verifyRec.resBody && verifyRec.resBody.code === 0 && verifyRec.resBody.data && verifyRec.resBody.data.success === true)) {
    fs.writeFileSync(`${OUT}/02-login-failure.txt`, await pageText());
    await shot('W152-07-MP-90-login-verify-failed.png');
    throw new Error('verify 未通过: ' + JSON.stringify(result.verify));
  }

  const loginRec = await waitFor(async () => {
    const list = (await getLog()).filter((r) => /\/acc\/auth\/miniprogram\/login/.test(r.url) && r.method === 'POST' && r.phase === 'login-submit' && r.status !== null);
    return list.length ? list[list.length - 1] : null;
  }, 20000, 'login response');
  fs.writeFileSync(`${OUT}/02-login-login.redacted.json`, JSON.stringify(sanitize(loginRec), null, 2));
  result.login = {
    at: at(), method: loginRec.method, url: loginRec.url, status: loginRec.status, ms: loginRec.ms,
    code: loginRec.resBody && loginRec.resBody.code,
    dataSuccess: loginRec.resBody && loginRec.resBody.data && loginRec.resBody.data.success,
    tokenMeta: loginRec.resBody ? tokenMeta(loginRec.resBody) : [],
  };
  await waitFor(async () => (await currentInfo()).route === 'pages/mine/index', 30000, 'landing pages/mine/index');
  await sleep(1200);
  result.routeAfterLogin = await currentInfo();
  result.landingText = await pageText();
  fs.writeFileSync(`${OUT}/02-mine-after-login.txt`, result.landingText);
  result.mineScreenshot = await shot('W152-07-MP-03-mine-after-login.png');
  result.storageAfterLogin = await mp.evaluate(() => {
    let keys = []; try { keys = wx.getStorageInfoSync().keys; } catch {}
    const get = (k) => { try { return wx.getStorageSync(k); } catch { return ''; } };
    const a = get('msz.miniprogram.session.access-token'); const r = get('msz.miniprogram.session.refresh-token');
    return { keys, accessTokenPresent: !!a, accessTokenLength: typeof a === 'string' ? a.length : null, refreshTokenPresent: !!r, refreshTokenLength: typeof r === 'string' ? r.length : null };
  });
  const readPath = `${OUT}/mp-captcha-read.json`;
  try {
    const read = JSON.parse(fs.readFileSync(readPath, 'utf8'));
    read.verifyAccepted = true; read.verifiedAt = at(); read.verifyHttp = result.verify.status; read.verifyCode = result.verify.code;
    fs.writeFileSync(readPath, JSON.stringify(read, null, 2));
  } catch (e) { log('update read json failed', String(e.message || e)); }

  // 首页：先 switchTab，若未触发首页 onLoad 的 recommend 请求，则回退 reLaunch 并如实记录。
  await setPhase('home-after-login-switchtab');
  let homeMethod = 'switchTab';
  let switchError = null;
  try { await mp.switchTab('/pages/home/index'); } catch (e) { switchError = String((e && e.message) || e); }
  const findHomeRecommend = async (phase) => {
    const list = (await getLog()).filter((r) => /\/assist\/recommend/.test(r.url) && r.method === 'POST' && r.phase === phase && r.status !== null);
    return list.length ? list[list.length - 1] : null;
  };
  let homeRec = null;
  const start = Date.now();
  while (Date.now() - start < 7000) {
    homeRec = await findHomeRecommend('home-after-login-switchtab');
    if (homeRec) break;
    await sleep(300);
  }
  result.home = { methodUsed: homeMethod, switchTabError: switchError, switchTabRecommend: homeRec ? { status: homeRec.status, code: homeRec.resBody && homeRec.resBody.code, ms: homeRec.ms } : null };
  if (!homeRec) {
    await setPhase('home-after-login-relaunch');
    homeMethod = 'switchTab-then-reLaunch';
    result.home.methodUsed = homeMethod;
    await mp.reLaunch('/pages/home/index');
    homeRec = await waitFor(async () => await findHomeRecommend('home-after-login-relaunch'), 15000, 'post-login home POST /assist/recommend');
  }
  result.home.recommend = {
    at: at(), method: homeRec.method, url: homeRec.url, status: homeRec.status, ms: homeRec.ms,
    code: homeRec.resBody && homeRec.resBody.code,
    dataKeys: homeRec.resBody && homeRec.resBody.data ? Object.keys(homeRec.resBody.data) : [],
    recommendationsCount: homeRec.resBody && homeRec.resBody.data && Array.isArray(homeRec.resBody.data.recommendations) ? homeRec.resBody.data.recommendations.length : null,
    phase: homeRec.phase,
  };
  fs.writeFileSync(`${OUT}/02-home-recommend.redacted.json`, JSON.stringify(sanitize(homeRec), null, 2));
  await waitFor(async () => (await currentInfo()).route === 'pages/home/index', 15000, 'home route');
  const homePage = await pageOfRoute();
  // W151 运行包的首页主体是自定义组件 <home-board>；本版本 automator 的 page.$ 不能穿透组件，
  // 组件内节点改用 XPath 读取（与 W146/W138 的旧页面结构不同，属取证方式调整，不改业务）。
  let homeSection = null;
  try {
    await waitFor(async () => !!(homeSection = await homePage.xpath('//*[contains(@class,"home-section--recommend")]')), 15000, 'home recommend section');
  } catch (e) { log('home recommend section not readable', String(e.message || e)); }
  await sleep(1500);
  const homeState = homeSection ? await homeSection.attribute('data-recommend-state') : null;
  let homeItemCount = 0;
  for (let i = 1; i <= 20; i++) {
    const item = await homePage.xpath(`(//*[@data-recommend-item])[${i}]`);
    if (!item) break;
    homeItemCount++;
  }
  result.home.dom = { recommendState: homeState, itemCount: homeItemCount };
  result.home.pageText = await pageText();
  try { await mp.evaluate(() => { if (typeof wx.pageScrollTo === 'function') wx.pageScrollTo({ scrollTop: 420, duration: 0 }); }); await sleep(600); } catch (e) { log('scroll home failed', String(e.message || e)); }
  result.homeScreenshot = await shot('W152-07-MP-04-home.png');

  // 进入 AI 助手页
  await setPhase('assistant-welcome');
  const assistantEntry = await waitFor(async () => {
    const p = await pageOfRoute();
    return await p.xpath('//button[contains(@class,"home-entry")][@data-entry="assistant"]');
  }, 10000, 'home-entry[data-entry=assistant]');
  await assistantEntry.tap();
  await waitFor(async () => (await currentInfo()).route === 'pages/assistant/index', 20000, 'assistant route');
  await sleep(1200);
  result.assistant = { route: await currentInfo(), welcomeText: await pageText() };
  fs.writeFileSync(`${OUT}/02-assistant-welcome.txt`, result.assistant.welcomeText);
  const quickRecs = (await getLog()).filter((r) => /\/assist\/quick-actions/.test(r.url) && r.method === 'GET' && r.status !== null);
  const lastQuick = quickRecs.length ? quickRecs[quickRecs.length - 1] : null;
  if (lastQuick) fs.writeFileSync(`${OUT}/02-quick-actions.redacted.json`, JSON.stringify(sanitize(lastQuick), null, 2));
  result.assistant.quickActions = lastQuick ? { status: lastQuick.status, code: lastQuick.resBody && lastQuick.resBody.code, keys: lastQuick.resBody && lastQuick.resBody.data && lastQuick.resBody.data.actions ? lastQuick.resBody.data.actions.map((a) => a.key) : null } : null;
  const assistantPage = await pageOfRoute();
  const quickEls = await assistantPage.$$('.assistant__quick-action');
  const quickLabels = [];
  for (const q of quickEls) quickLabels.push(await q.text());
  result.assistant.quickLabels = quickLabels;
  result.assistant.quickCount = quickEls.length;
  result.assistantWelcomeScreenshot = await shot('W152-07-MP-05-assistant-welcome.png');

  const inputEl = await assistantPage.$('.assistant__input');
  if (!inputEl) throw new Error('未找到 .assistant__input');
  await inputEl.input(MESSAGE);
  let inputValue = null;
  try { inputValue = await inputEl.value(); } catch (e) { log('input value read failed', String(e.message || e)); }
  result.assistant.inputValue = inputValue;
  result.assistantInputScreenshot = await shot('W152-07-MP-06-assistant-input.png');
  await setPhase('assistant-chat');
  const sendEl = await assistantPage.$('.assistant__send');
  if (!sendEl) throw new Error('未找到 .assistant__send');
  await sendEl.tap();
  const chatRec = await waitFor(async () => {
    const list = (await getLog()).filter((r) => /\/assist\/chat/.test(r.url) && r.method === 'POST' && r.phase === 'assistant-chat' && r.status !== null);
    return list.length ? list[list.length - 1] : null;
  }, 30000, 'POST /assist/chat response');
  fs.writeFileSync(`${OUT}/02-chat.redacted.json`, JSON.stringify(sanitize(chatRec), null, 2));
  const chatData = chatRec.resBody && chatRec.resBody.data;
  result.assistant.chat = {
    at: at(), method: chatRec.method, url: chatRec.url, status: chatRec.status, ms: chatRec.ms,
    code: chatRec.resBody && chatRec.resBody.code,
    intent: chatData && chatData.intent, intentType: chatData && chatData.intentType,
    reply: chatData && chatData.reply,
    recommendationsCount: chatData && Array.isArray(chatData.recommendations) ? chatData.recommendations.length : null,
    first: chatData && Array.isArray(chatData.recommendations) && chatData.recommendations[0] ? {
      itemId: chatData.recommendations[0].itemId, name: chatData.recommendations[0].name, price: chatData.recommendations[0].price,
      category: chatData.recommendations[0].category, reasons: chatData.recommendations[0].reasons,
      reasonTraceIds: chatData.recommendations[0].reasonTraceIds,
      actions: chatData.recommendations[0].actions === undefined ? null : chatData.recommendations[0].actions,
      keys: Object.keys(chatData.recommendations[0]),
    } : null,
    actions: chatData && chatData.actions,
  };
  const chatPhaseRecs = (await getLog()).filter((r) => r.phase === 'assistant-chat');
  result.assistant.chatPhaseRecommendPost = chatPhaseRecs.filter((r) => /\/assist\/recommend/.test(r.url) && r.method === 'POST' && r.status !== null).length;
  result.assistant.chatPhaseRecommendOptions = chatPhaseRecs.filter((r) => /\/assist\/recommend/.test(r.url) && r.method === 'OPTIONS').length;
  result.assistant.allRecommendPosts = (await getLog()).filter((r) => /\/assist\/recommend/.test(r.url) && r.method === 'POST' && r.status !== null).map((r) => ({ phase: r.phase, status: r.status, ms: r.ms }));
  await sleep(800);
  await waitFor(async () => {
    const p = await pageOfRoute();
    return (await p.$$('.assistant__recommend-card')).length > 0;
  }, 20000, 'assistant recommend cards');
  await sleep(1000);
  const chatPage = await pageOfRoute();
  const regions = await chatPage.$$('.assistant__recommend');
  const cards = await chatPage.$$('.assistant__recommend-card');
  const assistantCards = [];
  for (const card of cards) {
    const nameEl = await card.$('.assistant__recommend-name');
    const priceEl = await card.$('.assistant__recommend-price');
    const reasonsEls = await card.$$('.assistant__recommend-reason');
    const reasons = [];
    for (const r of reasonsEls) reasons.push(await r.text());
    assistantCards.push({ name: nameEl ? await nameEl.text() : null, price: priceEl ? await priceEl.text() : null, reasons });
  }
  const labelsEls = await chatPage.$$('.assistant__action-label');
  const actionLabels = [];
  for (const l of labelsEls) actionLabels.push(await l.text());
  const regionInfo = [];
  for (const reg of regions) regionInfo.push({ state: await reg.attribute('data-state'), source: await reg.attribute('data-source') });
  result.assistant.dom = {
    recommendRegions: regionInfo,
    cardCount: cards.length,
    cards: assistantCards,
    reasonCounts: assistantCards.map((c) => c.reasons.length),
    allReasonsCount: assistantCards.reduce((n, c) => n + c.reasons.length, 0),
    actionLabels,
    pageText: await pageText(),
  };
  fs.writeFileSync(`${OUT}/02-dom.json`, JSON.stringify(sanitize({ home: result.home.dom, assistant: result.assistant.dom }), null, 2));
  try { await mp.evaluate(() => { if (typeof wx.pageScrollTo === 'function') wx.pageScrollTo({ scrollTop: 100000, duration: 0 }); }); await sleep(800); } catch (e) { log('scroll assistant failed', String(e.message || e)); }
  result.assistantReplyScreenshot = await shot('W152-07-MP-07-assistant-reply.png');
  result.consoleErrors = await getConsoleErrors();
  result.consoleErrorsCount = result.consoleErrors.length;
  result.logRecordCount = (await getLog()).length;
} catch (e) {
  result.failure = { at: at(), message: String((e && e.message) || e), stack: String((e && e.stack) || '').slice(0, 2000) };
  result.consoleErrors = await getConsoleErrors().catch(() => []);
  result.consoleErrorsCount = result.consoleErrors.length;
  try { result.failureText = await pageText(); result.failureRoute = await currentInfo(); } catch {}
  try { result.failureScreenshot = await shot('W152-07-MP-90-walk-failed.png'); } catch {}
}
try {
  const allLog = await getLog();
  result.logRecordCount = allLog.length;
  result.testAnswerCalls = allLog.filter((r) => /\/acc\/captcha\/test-answer/.test(r.url)).length;
  result.testAnswerCallRecords = allLog
    .filter((r) => /\/acc\/captcha\/test-answer/.test(r.url))
    .map((r) => ({ method: r.method, url: r.url, status: r.status, phase: r.phase }));
  fs.writeFileSync(`${OUT}/02-all-requests.redacted.json`, JSON.stringify(sanitize(allLog), null, 2));
} catch (e) {
  result.allRequestsError = String((e && e.message) || e);
}
result.endedAt = at();
fs.writeFileSync(`${OUT}/02-walk.json`, JSON.stringify(sanitize(result), null, 2));
const lines = [];
const add = (k, v) => lines.push(`${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
add('task', result.task); add('startedAt', result.startedAt); add('endedAt', result.endedAt);
add('routeBefore', result.routeBefore); add('captchaCheck', result.captchaCheck); add('answerFromTestAnswer', result.answerFromTestAnswer);
if (result.verify) add('verify', result.verify);
if (result.login) add('login', result.login);
if (result.routeAfterLogin) add('routeAfterLogin', result.routeAfterLogin);
if (result.storageAfterLogin) add('storageAfterLogin', result.storageAfterLogin);
if (result.home) add('home', { methodUsed: result.home.methodUsed, recommend: result.home.recommend, dom: result.home.dom });
if (result.assistant) {
  add('assistant.quickCount', result.assistant.quickCount); add('assistant.quickLabels', result.assistant.quickLabels);
  add('assistant.chat', result.assistant.chat); add('assistant.chatPhaseRecommendPost', result.assistant.chatPhaseRecommendPost);
  add('assistant.chatPhaseRecommendOptions', result.assistant.chatPhaseRecommendOptions);
  add('assistant.allRecommendPosts', result.assistant.allRecommendPosts); add('assistant.dom', { recommendRegions: result.assistant.dom.recommendRegions, cardCount: result.assistant.dom.cardCount, reasonCounts: result.assistant.dom.reasonCounts, allReasonsCount: result.assistant.dom.allReasonsCount, cards: result.assistant.dom.cards, actionLabels: result.assistant.dom.actionLabels });
}
if (result.consoleErrorsCount !== undefined) add('consoleErrorsCount', result.consoleErrorsCount);
if (result.testAnswerCalls !== undefined) add('testAnswerCalls', result.testAnswerCalls);
if (result.logRecordCount !== undefined) add('logRecordCount', result.logRecordCount);
if (result.failure) add('failure', result.failure);
else add('result', 'completed');
fs.writeFileSync(`${OUT}/02-walk.txt`, lines.join('\n') + '\n');
console.log(lines.join('\n'));
try { await mp.disconnect(); } catch (e) { log('disconnect failed', String((e && e.message) || e)); }
if (result.failure) process.exit(1);
process.exit(0);
