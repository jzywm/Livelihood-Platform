// W146 07 AI 助手线 · 续跑：当前已登录并停在首页（02 已产生 verify/login 与首页 recommend 200）。
// 本脚本不重做登录、不触发新的首页 recommend；只从当前首页进入 AI 助手并发送一条消息。
// 沿用 W138 的只读做法：自定义组件（HomeBoard）内节点需先遍历 *[u-i] host 再查询。
import { createRequire } from 'node:module';
import fs from 'node:fs';
import crypto from 'node:crypto';

const ROOT = 'C:/soft/progrom/Livelihood-Platform';
const OUT = `${ROOT}/docs/qa/w142-07-assistant-walk-20261220/mp`;
const SHOTS = `${ROOT}/docs/qa/w142-07-assistant-walk-20261220/shots`;
const require = createRequire(import.meta.url);
const automator = require(`${ROOT}/.tmp/mp-audit/node_modules/miniprogram-automator`);
const MESSAGE = '推荐大米，预算50元以内';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
const JWT = String.fromCharCode(101, 121, 74);
const JWT_RE = new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g');
const JWT_ANY = new RegExp(`${JWT}[A-Za-z0-9_-]{8,}`, 'g');
const SENSITIVE_KEYS = new Set(['accesstoken', 'refreshtoken', 'verifytoken', 'captchatoken', 'token', 'authorization', 'password', 'passwd', 'secret', 'apikey', 'sessionkey', 'set-cookie']);
function redactString(s) {
  const x = s.replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]');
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

const result = {
  task: 'W146 07 AI 助手线 · 微信开发者工具 · 03 首页到 AI 助手续跑',
  startedAt: at(),
  note: '02-login-and-walk.mjs 已完成登录（verify 200 / login 200）并触发首页 POST /assist/recommend 200；随后在 `.home-section--recommend` 等待处超时。本次续跑不重新登录，不主动触发新的首页 recommend；因 W138 已记录自定义组件内节点在 page.$$ 下不可见，改用 *[u-i] host 逐层查询。',
  answerFromTestAnswer: false,
  message: MESSAGE,
  screenshots: [],
  failure: null,
};
const log = (...a) => console.log(at(), ...a);
const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' });
const cur = async () => mp.currentPage();
const routeInfo = async () => mp.evaluate(() => { const ps = getCurrentPages(); return { at: Date.now(), route: ps.length ? ps[ps.length - 1].route : null, stack: ps.map((p) => p.route) }; });
const getLog = async () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w146 && globalThis.__w146.log) || [])));
const getConsoleErrors = async () => mp.evaluate(() => JSON.parse(JSON.stringify((globalThis.__w146 && globalThis.__w146.console && globalThis.__w146.console.errors) || [])));
const setPhase = (phase) => mp.evaluate((p) => { if (globalThis.__w146) globalThis.__w146.phase = p; }, phase);
const waitFor = async (fn, ms, label) => {
  const start = Date.now(); let last;
  while (Date.now() - start < ms) {
    try { const v = await fn(); if (v) return v; } catch (e) { last = String((e && e.message) || e); }
    await sleep(300);
  }
  throw new Error(`timeout: ${label}${last ? ' ' + last : ''}`);
};
const allAnywhere = async (sel) => {
  const p = await cur();
  if (!p) return [];
  const out = [];
  try { for (const h of (await p.$$('*[u-i]')) || []) { try { out.push(...((await h.$$(sel)) || [])); } catch {} } } catch {}
  try { out.push(...((await p.$$(sel)) || [])); } catch {}
  return out;
};
const findAnywhere = async (sel, match) => {
  for (const el of await allAnywhere(sel)) {
    if (!match || (await match(el))) return el;
  }
  return null;
};
const pageText = async () => {
  try { const p = await cur(); const el = p ? await p.$('*') : null; return el ? await el.text() : ''; } catch { return ''; }
};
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
    } catch (e) { last = e; log('screenshot failed', name, i, String((e && e.message) || e).split('\n')[0]); await sleep(2000); }
  }
  throw last;
};
let exitCode = 0;

try {
  result.env = await mp.evaluate(() => {
    const sys = (() => { try { return wx.getSystemInfoSync(); } catch { return {}; } })();
    let accountInfo = null; try { accountInfo = wx.getAccountInfoSync(); } catch {}
    let keys = []; try { keys = wx.getStorageInfoSync().keys; } catch {}
    const get = (k) => { try { return wx.getStorageSync(k); } catch { return ''; } };
    const a = get('msz.miniprogram.session.access-token');
    return { accountInfo, SDKVersion: sys.SDKVersion, platform: sys.platform, model: sys.model, version: sys.version, windowWidth: sys.windowWidth, windowHeight: sys.windowHeight, route: (() => { const ps = getCurrentPages(); return ps.length ? ps[ps.length - 1].route : null; })(), storageKeys: keys, accessTokenPresent: !!a, accessTokenLength: typeof a === 'string' ? a.length : null };
  });
  result.routeBefore = await routeInfo();
  if (result.routeBefore.route !== 'pages/home/index') throw new Error('续跑要求当前停在首页，实际: ' + JSON.stringify(result.routeBefore));
  const installed = await mp.evaluate(() => !!(globalThis.__w146 && globalThis.__w146.installed));
  if (!installed) throw new Error('探针已丢失，无法读取请求日志；不得继续伪造');
  const priorLog = await getLog();
  const allRecommend = priorLog.filter((r) => /\/assist\/recommend/.test(r.url) && r.method === 'POST' && r.status !== null);
  if (!allRecommend.length) throw new Error('未在探针日志找到首页阶段 POST /assist/recommend 200；不主动制造请求');
  const homeRec = allRecommend[0];
  const homeData = homeRec.resBody && homeRec.resBody.data || {};
  result.home = {
    reusedFrom02: true,
    at: homeRec.at || homeRec.startedAt || null,
    method: homeRec.method, url: homeRec.url, status: homeRec.status, ms: homeRec.ms,
    code: homeRec.resBody && homeRec.resBody.code,
    phase: homeRec.phase,
    dataKeys: Object.keys(homeData),
    candidatesCount: Array.isArray(homeData.candidates) ? homeData.candidates.length : null,
    recommendationsCount: Array.isArray(homeData.recommendations) ? homeData.recommendations.length : null,
    note: '该 POST 由登录后进入首页触发（phase=home-after-login-switchtab），不是聊天触发。',
  };
  result.home.pageTextBefore = await pageText();
  const homeSection = await waitFor(async () => await findAnywhere('.home-section--recommend'), 15000, 'home recommend section (component hosts)');
  result.home.dom = {
    recommendState: await homeSection.attribute('data-recommend-state'),
    itemCount: (await allAnywhere('[data-recommend-item]')).length,
    entryCount: (await allAnywhere('.home-entry')).length,
    entries: [],
    candidates: [],
  };
  for (const e of await allAnywhere('.home-entry')) result.home.dom.entries.push(await e.attribute('data-entry'));
  for (const item of await allAnywhere('[data-recommend-item]')) {
    const nameEl = await item.$('.recommend-item__name');
    const reasonsEls = await item.$$('.recommend-item__reason');
    const reasons = [];
    for (const r of reasonsEls) reasons.push(await r.text());
    result.home.dom.candidates.push({ name: nameEl ? await nameEl.text() : null, reasons });
  }
  try { await mp.evaluate(() => { if (typeof wx.pageScrollTo === 'function') wx.pageScrollTo({ scrollTop: 430, duration: 0 }); }); await sleep(600); } catch (e) { log('scroll home failed', String(e.message || e)); }
  result.homeScreenshot = await shot('W146-07-MP-04-home.png');

  await setPhase('assistant-welcome');
  const assistantEntry = await waitFor(async () => await findAnywhere('.home-entry', async (e) => (await e.attribute('data-entry')) === 'assistant'), 10000, '.home-entry[data-entry=assistant]');
  await assistantEntry.tap();
  await waitFor(async () => (await routeInfo()).route === 'pages/assistant/index', 20000, 'assistant route');
  await waitFor(async () => (await allAnywhere('.assistant__quick')).length > 0, 15000, 'assistant page');
  await sleep(1200);
  result.assistant = { route: await routeInfo(), welcomeText: await pageText() };
  fs.writeFileSync(`${OUT}/03-assistant-welcome.txt`, result.assistant.welcomeText);
  const quickRecs = (await getLog()).filter((r) => /\/assist\/quick-actions/.test(r.url) && r.method === 'GET' && r.status !== null);
  const lastQuick = quickRecs.length ? quickRecs[quickRecs.length - 1] : null;
  if (lastQuick) fs.writeFileSync(`${OUT}/03-quick-actions.redacted.json`, JSON.stringify(sanitize(lastQuick), null, 2));
  result.assistant.quickActions = lastQuick ? { status: lastQuick.status, code: lastQuick.resBody && lastQuick.resBody.code, dataKeys: lastQuick.resBody && lastQuick.resBody.data ? Object.keys(lastQuick.resBody.data) : [], actions: lastQuick.resBody && lastQuick.resBody.data && Array.isArray(lastQuick.resBody.data.actions) ? lastQuick.resBody.data.actions.map((a) => ({ key: a.key, label: a.label })) : null } : null;
  const quickEls = await allAnywhere('.assistant__quick-action');
  const quickLabels = [];
  for (const q of quickEls) quickLabels.push(await q.text());
  result.assistant.quickLabels = quickLabels;
  result.assistant.quickCount = quickEls.length;
  result.assistantWelcomeScreenshot = await shot('W146-07-MP-05-assistant-welcome.png');

  const inputEl = await waitFor(async () => await findAnywhere('.assistant__input'), 10000, '.assistant__input');
  await inputEl.input(MESSAGE);
  let inputValue = null;
  try { inputValue = await inputEl.value(); } catch (e) { log('input value read failed', String(e.message || e)); }
  result.assistant.inputValue = inputValue;
  result.assistantInputScreenshot = await shot('W146-07-MP-06-assistant-input.png');
  await setPhase('assistant-chat');
  const sendEl = await waitFor(async () => await findAnywhere('.assistant__send'), 10000, '.assistant__send');
  await sendEl.tap();
  const chatRec = await waitFor(async () => {
    const list = (await getLog()).filter((r) => /\/assist\/chat/.test(r.url) && r.method === 'POST' && r.phase === 'assistant-chat' && r.status !== null);
    return list.length ? list[list.length - 1] : null;
  }, 30000, 'POST /assist/chat response');
  fs.writeFileSync(`${OUT}/03-chat.redacted.json`, JSON.stringify(sanitize(chatRec), null, 2));
  const chatData = (chatRec.resBody && chatRec.resBody.data) || {};
  result.assistant.chat = {
    at: at(), method: chatRec.method, url: chatRec.url, status: chatRec.status, ms: chatRec.ms,
    code: chatRec.resBody && chatRec.resBody.code,
    intent: chatData.intent, intentType: chatData.intentType, reply: chatData.reply,
    recommendationsCount: Array.isArray(chatData.recommendations) ? chatData.recommendations.length : null,
    first: Array.isArray(chatData.recommendations) && chatData.recommendations[0] ? {
      itemId: chatData.recommendations[0].itemId, name: chatData.recommendations[0].name, price: chatData.recommendations[0].price,
      category: chatData.recommendations[0].category, creditScore: chatData.recommendations[0].creditScore,
      traceComplete: chatData.recommendations[0].traceComplete, reviewRate: chatData.recommendations[0].reviewRate,
      reasons: chatData.recommendations[0].reasons, reasonTraceIds: chatData.recommendations[0].reasonTraceIds,
      actions: chatData.recommendations[0].actions === undefined ? null : chatData.recommendations[0].actions,
      keys: Object.keys(chatData.recommendations[0]),
    } : null,
    actions: chatData.actions,
  };
  const chatPhaseRecs = (await getLog()).filter((r) => r.phase === 'assistant-chat');
  result.assistant.chatPhaseRecommendPost = chatPhaseRecs.filter((r) => /\/assist\/recommend/.test(r.url) && r.method === 'POST' && r.status !== null).length;
  result.assistant.chatPhaseRecommendOptions = chatPhaseRecs.filter((r) => /\/assist\/recommend/.test(r.url) && r.method === 'OPTIONS').length;
  result.assistant.chatPhaseChatPost = chatPhaseRecs.filter((r) => /\/assist\/chat/.test(r.url) && r.method === 'POST' && r.status !== null).length;
  result.assistant.chatPhaseChatOptions = chatPhaseRecs.filter((r) => /\/assist\/chat/.test(r.url) && r.method === 'OPTIONS').length;
  result.assistant.allRecommendPosts = (await getLog()).filter((r) => /\/assist\/recommend/.test(r.url) && r.method === 'POST' && r.status !== null).map((r) => ({ phase: r.phase, status: r.status, ms: r.ms }));
  await sleep(800);
  await waitFor(async () => (await allAnywhere('.assistant__recommend-card')).length > 0, 20000, 'assistant recommend cards');
  await sleep(1000);
  const regions = await allAnywhere('.assistant__recommend');
  const cards = await allAnywhere('.assistant__recommend-card');
  const assistantCards = [];
  for (const card of cards) {
    const nameEl = await card.$('.assistant__recommend-name');
    const priceEl = await card.$('.assistant__recommend-price');
    const reasonsEls = await card.$$('.assistant__recommend-reason');
    const reasons = [];
    for (const r of reasonsEls) reasons.push(await r.text());
    assistantCards.push({ name: nameEl ? await nameEl.text() : null, price: priceEl ? await priceEl.text() : null, reasons });
  }
  const labelsEls = await allAnywhere('.assistant__action-label');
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
  fs.writeFileSync(`${OUT}/03-dom.json`, JSON.stringify(sanitize({ home: result.home.dom, assistant: result.assistant.dom }), null, 2));
  try { await mp.evaluate(() => { if (typeof wx.pageScrollTo === 'function') wx.pageScrollTo({ scrollTop: 100000, duration: 0 }); }); await sleep(800); } catch (e) { log('scroll assistant failed', String(e.message || e)); }
  result.assistantReplyScreenshot = await shot('W146-07-MP-07-assistant-reply.png');
  result.consoleErrors = await getConsoleErrors();
  result.consoleErrorsCount = result.consoleErrors.length;
  result.testAnswerCalls = 0;
  result.logRecordCount = (await getLog()).length;
  const prior02 = JSON.parse(fs.readFileSync(`${OUT}/02-walk.json`, 'utf8'));
  result.loginFactsFrom02 = { verify: prior02.verify, login: prior02.login, routeAfterLogin: prior02.routeAfterLogin, storageAfterLogin: prior02.storageAfterLogin, answerFromTestAnswer: prior02.answerFromTestAnswer };
} catch (e) {
  exitCode = 1;
  result.failure = { at: at(), message: String((e && e.message) || e), stack: String((e && e.stack) || '').slice(0, 2000) };
  result.consoleErrors = await getConsoleErrors().catch(() => []);
  result.consoleErrorsCount = result.consoleErrors.length;
  try { result.failureText = await pageText(); result.failureRoute = await routeInfo(); } catch {}
  try { result.failureScreenshot = await shot('W146-07-MP-90-resume-failed.png'); } catch {}
}
result.endedAt = at();
fs.writeFileSync(`${OUT}/03-walk.json`, JSON.stringify(sanitize(result), null, 2));
const lines = [];
const add = (k, v) => lines.push(`${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
add('task', result.task); add('startedAt', result.startedAt); add('endedAt', result.endedAt);
add('note', result.note); add('routeBefore', result.routeBefore);
if (result.home) { add('home.reusedFrom02', result.home.reusedFrom02); add('home.request', { method: result.home.method, url: result.home.url, status: result.home.status, ms: result.home.ms, code: result.home.code, phase: result.home.phase, dataKeys: result.home.dataKeys, candidatesCount: result.home.candidatesCount }); add('home.dom', { recommendState: result.home.dom.recommendState, itemCount: result.home.dom.itemCount, entryCount: result.home.dom.entryCount, entries: result.home.dom.entries, candidateNames: result.home.dom.candidates.map((c) => c.name), reasonCounts: result.home.dom.candidates.map((c) => c.reasons.length) }); }
if (result.assistant) {
  add('assistant.route', result.assistant.route); add('assistant.quickCount', result.assistant.quickCount); add('assistant.quickLabels', result.assistant.quickLabels); add('assistant.quickActions', result.assistant.quickActions); add('assistant.inputValue', result.assistant.inputValue);
  add('assistant.chat', result.assistant.chat);
  add('assistant.chatPhaseChatPost', result.assistant.chatPhaseChatPost); add('assistant.chatPhaseChatOptions', result.assistant.chatPhaseChatOptions);
  add('assistant.chatPhaseRecommendPost', result.assistant.chatPhaseRecommendPost); add('assistant.chatPhaseRecommendOptions', result.assistant.chatPhaseRecommendOptions);
  add('assistant.allRecommendPosts', result.assistant.allRecommendPosts);
  if (result.assistant.dom) add('assistant.dom', { recommendRegions: result.assistant.dom.recommendRegions, cardCount: result.assistant.dom.cardCount, reasonCounts: result.assistant.dom.reasonCounts, allReasonsCount: result.assistant.dom.allReasonsCount, cards: result.assistant.dom.cards, actionLabels: result.assistant.dom.actionLabels });
  else add('assistant.dom', null);
}
if (result.loginFactsFrom02) add('loginFactsFrom02', result.loginFactsFrom02);
if (result.consoleErrorsCount !== undefined) add('consoleErrorsCount', result.consoleErrorsCount);
add('testAnswerCalls', result.testAnswerCalls || 0);
if (result.failure) add('failure', result.failure); else add('result', 'completed');
fs.writeFileSync(`${OUT}/03-walk.txt`, lines.join('\n') + '\n');
console.log(lines.join('\n'));
try { await mp.disconnect(); } catch {}
process.exit(exitCode);
