// W146 H5 07 助手线第二步：用 Bot 读出的验证码登录，记录首页加载 recommend，
// 再经首页入口进入 AI 助手，真实 UI 发送推荐问句，采集 chat 响应、DOM 渲染、console 与请求日志。
// 不调用 test-answer；不手工制造 /assist/recommend 请求。
import fs from 'node:fs';
import path from 'node:path';
import { connectH5Page, redactHeaders, sha256 } from '../cdp-lib.mjs';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const WROOT = path.resolve(OUT, '..');
const SHOTS = path.join(WROOT, 'shots');
const answer = process.argv[2];
if (!/^[A-Za-z0-9]{4}$/.test(answer || '')) throw new Error('usage: node 02-walk.mjs <4-char captcha>');
const capturePhase = JSON.parse(fs.readFileSync(path.join(OUT, 'captcha-phase.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
fs.mkdirSync(SHOTS, { recursive: true });

const c = await connectH5Page();
await c.send('Network.enable', { maxPostDataSize: 10 * 1024 * 1024 });
await c.send('Page.enable');
await c.send('Runtime.enable');
await c.send('Log.enable').catch(() => {});

const requests = [];
const byId = new Map();
const pending = [];
const consoleLogs = [];
const exceptions = [];
let seq = 0;
const trunc = (s) => (typeof s === 'string' && s.length > 500000 ? s.slice(0, 500000) + '…[TRUNCATED]' : s);
function redactValue(value, key = '') {
  if (Array.isArray(value)) return value.map((v) => redactValue(v));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactValue(v, k);
    return out;
  }
  if (typeof value === 'string') {
    if (/^(access.?token|refresh.?token|verify.?token|token|captchaToken|authorization|password|secret|api.?key|session.?key)$/i.test(key)) {
      return `[REDACTED:length=${value.length}]`;
    }
    if (/(^image$|Image$)/.test(key) && value.length > 500) {
      const m = value.match(/^data:image\/(\w+);base64,(.*)$/s);
      if (m) {
        const b = Buffer.from(m[2], 'base64');
        return `[IMAGE:format=${m[1]};bytes=${b.length};sha256=${sha256(b)}]`;
      }
      return `[IMAGE:length=${value.length};sha256=${sha256(Buffer.from(value))}]`;
    }
    return value
      .replace(/Bearer\s+[A-Za-z0-9._~+\/=-]{10,}/gi, 'Bearer [REDACTED]')
      .replace(/Signature=[^&\s"']+/gi, 'Signature=[REDACTED]');
  }
  return value;
}
function redactText(text) {
  if (typeof text !== 'string') return text;
  try { return JSON.stringify(redactValue(JSON.parse(text))); } catch {
    return text
      .replace(/("(?:accessToken|refreshToken|access_token|refresh_token|verifyToken|token|captchaToken)"\s*:\s*")[^"]*(")/g, '$1[REDACTED]$2')
      .replace(/Bearer\s+[A-Za-z0-9._~+\/=-]{10,}/gi, 'Bearer [REDACTED]')
      .replace(/Signature=[^&\s"']+/gi, 'Signature=[REDACTED]');
  }
}
const redactUrl = (u) => String(u).replace(/([?&]Signature=)[^&]+/gi, '$1[REDACTED]');
c.on((msg) => {
  const p = msg.params;
  if (msg.method === 'Network.requestWillBeSent') {
    const r = p.request;
    if (!/\/api\/v1\//.test(r.url)) return;
    const rec = {
      seq: ++seq, requestId: p.requestId, url: redactUrl(r.url), method: r.method,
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
        rec.responseBodyRaw = trunc(b.body);
        rec.responseBody = redactText(trunc(b.body));
      }).catch((e) => { rec.responseBodyError = String((e && e.message) || e); }));
    }
  } else if (msg.method === 'Network.loadingFailed') {
    const rec = byId.get(p.requestId);
    if (rec) rec.failed = p.errorText;
  } else if (msg.method === 'Runtime.consoleAPICalled') {
    if (['error', 'warning', 'assert'].includes(p.type)) {
      consoleLogs.push({ at: at(), type: p.type, text: p.args?.map((a) => a.value ?? a.description).join(' ').slice(0, 4000) });
    }
  } else if (msg.method === 'Runtime.exceptionThrown') {
    exceptions.push({ at: at(), text: (p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || '').slice(0, 4000) });
  } else if (msg.method === 'Log.entryAdded') {
    const e = p.entry;
    if (e && ['error', 'warning'].includes(e.level)) consoleLogs.push({ at: at(), type: `log.${e.level}`, text: `${e.text} ${e.url || ''}`.slice(0, 4000) });
  }
});
const flush = async () => { await Promise.allSettled(pending); pending.length = 0; };
const waitRec = async (pattern, timeoutMs = 20000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const rec = requests.find((r) => pattern.test(r.url) && typeof r.responseBody === 'string');
    if (rec) return rec;
    await sleep(250);
  }
  return null;
};
const tryWait = async (expr, timeoutMs) => {
  try { return await c.waitFor(expr, timeoutMs); } catch { return false; }
};
const shot = async (file, params = {}) => {
  const f = path.join(SHOTS, file);
  await c.screenshot(f, params);
  return f;
};
const textOf = (sel) => c.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});return e?e.innerText:null})()`);
const setNative = async (sel, value) => c.evaluate(`(() => {
  const e = document.querySelector(${JSON.stringify(sel)});
  if (!e) return 'missing';
  const input = e.tagName === 'INPUT' || e.tagName === 'TEXTAREA' ? e : e.querySelector('input,textarea');
  if (!input) return 'no-inner-input';
  const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const s = Object.getOwnPropertyDescriptor(proto, 'value').set;
  s.call(input, ${JSON.stringify(value)});
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
  return input.value;
})()`);

const result = {
  task: 'W146 H5 07 AI 助手线复走',
  startedAt: at(),
  account: '13800001111',
  message: '推荐大米，预算50元以内',
  captchaRead: null,
  login: null,
  home: null,
  assistant: null,
  network: null,
  console: null,
};
const writeResult = (extra = {}) => fs.writeFileSync(path.join(OUT, 'walk.json'), JSON.stringify({ ...result, ...extra }, null, 2));

try {
  // 0) 页面图与第一步落盘图一致性
  const current = await c.evaluate(`(() => {
    const e = document.querySelector('.login__captcha-image');
    const img = e && (e.tagName === 'IMG' ? e : e.querySelector('img'));
    return { src: img ? (img.currentSrc || img.src) : null, hash: location.hash };
  })()`);
  if (!current.src || !current.src.startsWith('data:')) throw new Error('当前页不是图形验证码 data-url');
  const currentBytes = Buffer.from(current.src.replace(/^data:image\/\w+;base64,/, ''), 'base64');
  const currentSha = sha256(currentBytes);
  if (currentSha !== capturePhase.image.sha256) {
    throw new Error(`页面验证码与落盘图不一致 current=${currentSha} saved=${capturePhase.image.sha256}`);
  }
  result.captchaRead = {
    value: answer, sourceImageSha256: currentSha, captchaId: capturePhase.captchaId,
    source: '页面实际渲染的图形验证码（Bot 将 PNG 主色分离为 ASCII 位图后转写）',
    methodNote: '非 OCR；执行模型不支持图像输入；未调用 test-answer、未读取服务端日志。',
  };

  // 1) 填手机号和验证码，真实点击提交
  const phone = '13800001111';
  await c.typeInto(`document.querySelectorAll('input')[0]`, phone);
  await c.typeInto(`document.querySelectorAll('input')[1]`, answer);
  const filled = await c.evaluate(`(() => [...document.querySelectorAll('input')].map((e) => e.value))()`);
  if (filled[0] !== phone || filled[1] !== answer) throw new Error('输入框值与预期不一致: ' + JSON.stringify(filled));
  await shot('W146-07-H5-03-login-filled.png');
  await c.clickElement('.login__submit');

  const verifyRec = await waitRec(/\/acc\/captcha\/verify/, 20000);
  const loginRec = await waitRec(/\/acc\/auth\/miniprogram\/login/, 25000);
  await flush();
  if (!verifyRec) throw new Error('未捕获 verify 请求');
  const verifyJson = redactValue(JSON.parse(verifyRec.responseBodyRaw));
  const loginJson = loginRec ? redactValue(JSON.parse(loginRec.responseBodyRaw)) : null;
  result.login = {
    captcha: { requestSeq: capturePhase.requestSeq, status: capturePhase.requestStatus, captchaId: capturePhase.captchaId, testAnswerCalls: capturePhase.testAnswerCalls },
    filledValues: filled,
    verify: { seq: verifyRec.seq, method: verifyRec.method, url: verifyRec.url, status: verifyRec.status, body: verifyJson },
    login: loginRec ? { seq: loginRec.seq, method: loginRec.method, url: loginRec.url, status: loginRec.status, body: loginJson } : null,
    testAnswerCallsThisPhase: requests.filter((r) => /test-answer/i.test(r.url)).length,
  };
  writeResult();
  if (!loginRec) throw new Error('未捕获 login 请求（verify 响应已保存）');

  // 2) 等登录落到首页
  const homeOk = await tryWait("!!document.querySelector('.home-entry[data-entry=shops]')", 25000);
  await sleep(3500);
  await flush();
  const homeInfo = await c.evaluate(`(() => {
    const entries = [...document.querySelectorAll('.home-entry')].map((e) => e.dataset.entry || e.dataset.goodsEntry || null);
    const recommendRegion = document.querySelector('.home__recommend, [data-recommend-item]');
    return { hash: location.hash, url: location.href, entries, bodyText: document.body.innerText, recommendNodes: document.querySelectorAll('[data-recommend-item]').length };
  })()`);
  const homeShot = await shot('W146-07-H5-04-home.png');
  const homeHtml = await c.evaluate('document.documentElement.outerHTML');
  fs.writeFileSync(path.join(OUT, 'home-dom.html'), homeHtml);
  fs.writeFileSync(path.join(OUT, 'home-dom.txt'), homeInfo.bodyText);
  const homeRequests = requests.filter((r) => r.seq > loginRec.seq);
  const homeRecommend = homeRequests.filter((r) => /\/assist\/recommend/.test(r.url));
  result.home = {
    landedOnHome: homeOk,
    ...homeInfo,
    screenshot: homeShot,
    recommendRequests: homeRecommend.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status, postData: r.postData })),
    recommendCount: homeRecommend.length,
    note: '首页加载阶段触发；本阶段请求均来自页面，未用 curl 或手工调用接口制造。',
  };
  writeResult();

  // 3) 从首页入口进入 AI 助手
  const assistantEntrySeq = seq;
  await c.clickElement('.home-entry[data-entry=assistant]');
  const assistantOk = await tryWait("!!document.querySelector('.assistant__input')", 20000);
  await sleep(2500);
  await flush();
  const welcomeInfo = await c.evaluate(`(() => ({
    hash: location.hash,
    quickActions: [...document.querySelectorAll('.assistant__quick-action')].map((e) => ({ key: e.dataset.quickKey || null, text: e.innerText })),
    messageCount: document.querySelectorAll('.assistant__message').length,
    welcomeText: document.querySelector('.assistant__welcome') ? document.querySelector('.assistant__welcome').innerText : null,
    inputValue: document.querySelector('.assistant__input')?.value ?? null,
    bodyText: document.body.innerText,
  }))()`);
  const welcomeShot = await shot('W146-07-H5-05-assistant-welcome.png');
  fs.writeFileSync(path.join(OUT, 'assistant-welcome-dom.txt'), welcomeInfo.bodyText);
  fs.writeFileSync(path.join(OUT, 'assistant-welcome-dom.html'), await c.evaluate('document.documentElement.outerHTML'));
  result.assistant = { entered: assistantOk, welcome: { ...welcomeInfo, screenshot: welcomeShot } };
  writeResult();

  // 4) 发送推荐问句
  const message = '推荐大米，预算50元以内';
  await setNative('.assistant__input', message);
  await sleep(400);
  const inputValue = await c.evaluate("document.querySelector('.assistant__input')?.value ?? null");
  await shot('W146-07-H5-06-assistant-input.png');
  const chatStartSeq = seq;
  await c.clickElement('.assistant__send');
  const chatRec = await waitRec(/\/assist\/chat/, 30000);
  await flush();
  if (!chatRec) {
    await sleep(1000);
    const errShot = await shot('W146-07-H5-90-no-chat-response.png');
    throw new Error('未捕获 /assist/chat 请求/响应；截图 ' + errShot);
  }
  // 等响应内容渲染到页面（给足 20 秒；超时不抛错，保留实际 DOM）
  await tryWait("(!document.querySelector('.assistant__typing')) && document.querySelectorAll('.assistant__message').length >= 2", 15000);
  await sleep(3000);
  await flush();

  const chatJsonRaw = JSON.parse(chatRec.responseBodyRaw);
  const chatJson = redactValue(chatJsonRaw);
  const data = chatJsonRaw?.data ?? chatJsonRaw;
  const recommendations = Array.isArray(data?.recommendations) ? data.recommendations : null;
  const firstRec = recommendations && recommendations.length
    ? {
        itemId: recommendations[0].itemId ?? recommendations[0].item_id ?? null,
        name: recommendations[0].name ?? recommendations[0].itemName ?? null,
        price: recommendations[0].price ?? null,
        actions: recommendations[0].actions ?? null,
        reasons: recommendations[0].reasons ?? null,
        reasonCount: Array.isArray(recommendations[0].reasons) ? recommendations[0].reasons.length : (recommendations[0].reasons ? 1 : 0),
        keys: Object.keys(recommendations[0]),
      }
    : null;
  const chatActions = data?.actions ?? data?.action ?? null;
  const dom = await c.evaluate(`(() => {
    const cards = [...document.querySelectorAll('.assistant__recommend-card')];
    const regions = [...document.querySelectorAll('.assistant__recommend')].map((e) => ({ state: e.dataset.state ?? null, source: e.dataset.source ?? null, className: e.className }));
    return {
      hash: location.hash,
      cardCount: cards.length,
      cards: cards.map((e) => ({
        name: e.querySelector('.assistant__recommend-name')?.innerText ?? null,
        price: e.querySelector('.assistant__recommend-price')?.innerText ?? null,
        reasonCount: e.querySelectorAll('.assistant__recommend-reason').length,
        reasons: [...e.querySelectorAll('.assistant__recommend-reason')].map((r) => r.innerText),
        notice: e.querySelector('.assistant__recommend-notice')?.innerText ?? null,
        text: e.innerText,
      })),
      regions,
      actionLabels: [...document.querySelectorAll('.assistant__action-label')].map((e) => e.innerText),
      navigationActions: [...document.querySelectorAll('.assistant__action')].map((e) => e.innerText),
      messages: [...document.querySelectorAll('.assistant__message')].map((e) => ({ className: e.className, text: (e.querySelector('.assistant__text')?.innerText ?? e.innerText).slice(0, 5000) })),
      bodyText: document.body.innerText,
      recommendAreaText: document.querySelector('.assistant__recommend')?.innerText ?? null,
      hasTyping: !!document.querySelector('.assistant__typing'),
    };
  })()`);
  const replyShot = await shot('W146-07-H5-07-assistant-reply.png');
  const replyHtml = await c.evaluate('document.documentElement.outerHTML');
  fs.writeFileSync(path.join(OUT, 'assistant-reply-dom.html'), replyHtml);
  fs.writeFileSync(path.join(OUT, 'assistant-reply-dom.txt'), dom.bodyText);
  let areaShot = null;
  if (dom.regions.length && dom.cardCount > 0) {
    try {
      const rect = await c.rectOf('.assistant__recommend');
      const clip = { x: rect.x, y: rect.y, width: rect.width, height: Math.min(rect.height, 3000) };
      areaShot = await shot('W146-07-H5-08-recommend-area.png', { clip, captureBeyondViewport: true });
    } catch (e) {
      areaShot = { error: String((e && e.message) || e) };
    }
  }
  const waitNav = [...requests].filter((r) => r.seq > assistantEntrySeq);
  const chatRequests = waitNav.filter((r) => /\/assist\/chat/.test(r.url));
  const chatRecommendRequests = waitNav.filter((r) => /\/assist\/recommend/.test(r.url));
  await flush();
  result.assistant = {
    ...result.assistant,
    message,
    inputValueBeforeSend: inputValue,
    chatStartSeq,
    response: {
      seq: chatRec.seq, method: chatRec.method, url: chatRec.url, status: chatRec.status,
      body: chatJson,
      rawBodyBytes: chatRec.responseBodyRaw.length,
    },
    chat: {
      requestCountInAssistantStage: chatRequests.length,
      requestSeqs: chatRequests.map((r) => r.seq),
      responseRecommendationsCount: recommendations ? recommendations.length : null,
      firstRecommendation: firstRec,
      actions: chatActions,
      recommendationsFieldPresent: Array.isArray(data?.recommendations),
      recommendationsShapeNote: 'data.recommendations 为数组时按数组计数；null 表示响应未返回该字段或字段不是数组。',
    },
    recommendInAssistantStage: {
      count: chatRecommendRequests.length,
      requests: chatRecommendRequests.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status })),
      note: '进入助手后的聊天阶段；预期为 0。首页阶段 recommend 见 home.recommendRequests。',
    },
    dom: {
      screenshot: replyShot,
      areaScreenshot: areaShot,
      cardCount: dom.cardCount,
      cards: dom.cards,
      regions: dom.regions,
      actionLabels: dom.actionLabels,
      navigationActions: dom.navigationActions,
      messages: dom.messages,
      hasTyping: dom.hasTyping,
      recommendedAreaText: dom.recommendAreaText,
      sourceDomExpected: 'data-state="ready" / data-source="chat-reply"',
    },
    bodyText: dom.bodyText,
  };
  result.console = { errorsAndWarnings: consoleLogs, exceptions };
  writeResult();

  // 5) 请求分组与摘要
  const loginSeq = loginRec.seq;
  const stageOf = (r) => (r.seq <= loginSeq ? 'login' : r.seq <= assistantEntrySeq ? 'home' : 'assistant');
  for (const r of requests) r.stage = stageOf(r);
  result.network = {
    assistantEntrySeq,
    chatStartSeq,
    totalRequests: requests.length,
    byStage: {
      login: requests.filter((r) => r.stage === 'login').length,
      home: requests.filter((r) => r.stage === 'home').length,
      assistant: requests.filter((r) => r.stage === 'assistant').length,
    },
    homeRecommendCount: requests.filter((r) => r.stage === 'home' && /\/assist\/recommend/.test(r.url)).length,
    assistantRecommendCount: requests.filter((r) => r.stage === 'assistant' && /\/assist\/recommend/.test(r.url)).length,
    assistantChatCount: requests.filter((r) => r.stage === 'assistant' && /\/assist\/chat/.test(r.url)).length,
    testAnswerCallsTotal: requests.filter((r) => /test-answer/i.test(r.url)).length,
  };
  const files = { requests: 'requests.json', summary: 'requests-summary.txt' };
  fs.writeFileSync(path.join(OUT, files.requests), JSON.stringify(requests, null, 2));
  const summary = requests.map((r) => `${r.seq}\t${r.stage}\t${r.method}\t${r.status ?? ''}\t${r.url}\tpost=${r.postData ? String(r.postData).slice(0, 300) : ''}`);
  fs.writeFileSync(path.join(OUT, files.summary), summary.join('\n') + '\n');
  result.network.files = files;
  writeResult();
  console.log(JSON.stringify({
    login: {
      verify: { seq: verifyRec.seq, status: verifyRec.status, code: verifyJson.code, success: verifyJson.success, dataSuccess: verifyVerify(verifyJson) },
      login: { seq: loginRec.seq, status: loginRec.status, code: loginJson.code, tokenMeta: tokenMeta(loginJson) },
    },
    home: { landed: homeOk, hash: homeInfo.hash, entries: homeInfo.entries, recommendCount: homeRecommend.length, recommendSeqs: homeRecommend.map((r) => r.seq) },
    assistant: {
      entered: assistantOk,
      chatStatus: chatRec.status,
      recommendations: recommendations ? recommendations.length : null,
      first: firstRec,
      chatActions,
      domCardCount: dom.cardCount,
      domReasons: dom.cards.map((c) => c.reasonCount),
      regions: dom.regions,
      assistantStageChatCount: chatRequests.length,
      assistantStageRecommendCount: chatRecommendRequests.length,
      homeStageRecommendCount: result.network.homeRecommendCount,
      consoleErrors: consoleLogs.length,
      exceptions: exceptions.length,
    },
    files: { walk: path.join(OUT, 'walk.json'), requests: path.join(OUT, 'requests.json') },
  }, null, 2));
} catch (e) {
  result.error = String((e && e.stack) || e);
  try { result.console = { errorsAndWarnings: consoleLogs, exceptions }; } catch {}
  try {
    fs.writeFileSync(path.join(OUT, 'requests-failure.json'), JSON.stringify(requests, null, 2));
    const sum = requests.map((r) => `${r.seq}\t${r.method}\t${r.status ?? ''}\t${r.url}\tpost=${r.postData ? String(r.postData).slice(0, 300) : ''}`);
    fs.writeFileSync(path.join(OUT, 'requests-summary-failure.txt'), sum.join('\n') + '\n');
  } catch {}
  writeResult({ failedAt: at() });
  try { await shot('W146-07-H5-99-failure.png'); } catch {}
  console.error('WALK FAILED', result.error);
  c.close();
  process.exitCode = 1;
} finally {
  try { c.close(); } catch {}
}

function verifyVerify(j) { return j?.data?.success ?? j?.data?.verified ?? null; }
function tokenMeta(j) {
  const out = [];
  const walk = (v, k = '') => {
    if (Array.isArray(v)) v.forEach((x) => walk(x));
    else if (v && typeof v === 'object') for (const [kk, vv] of Object.entries(v)) {
      if (/token/i.test(kk)) out.push({ key: kk, present: vv !== null && vv !== undefined && vv !== '', length: typeof vv === 'string' ? vv.length : null });
      walk(vv, kk);
    }
  };
  walk(j);
  return out;
}
