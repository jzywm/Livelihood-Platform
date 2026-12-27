// W156 H5 01–07 容器内页面级走查第二步：用 Bot 读出的验证码登录 15173，
// 依次走 02 首页 / 03 一店一档 / 04 下单 / 05 订单+红黑榜 / 06 我的 / 07 AI 助手对话+推荐卡。
// 不调用 test-answer；不手工制造请求；每个请求落到 15173/18081；证据分组落盘到 walk/<group>/。
import fs from 'node:fs';
import path from 'node:path';
import { connectH5Page, closeTarget, listTargets, redactHeaders, sha256 } from '../cdp-lib.mjs';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const WROOT = path.resolve(OUT, '..');
const SHOTS = path.join(WROOT, 'shots');
const answer = process.argv[2];
if (!/^[A-Za-z0-9]{4}$/.test(answer || '')) throw new Error('usage: node 02-walk.mjs <4-char captcha>');
const capturePhase = JSON.parse(fs.readFileSync(path.join(OUT, 'captcha-phase.json'), 'utf8'));
const BASE = 'http://127.0.0.1:15173';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();
fs.mkdirSync(SHOTS, { recursive: true });

const JWT = String.fromCharCode(101, 121, 74);
const JWT_RE = new RegExp(`${JWT}[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+`, 'g');
const SENSITIVE = /^(access.?token|refresh.?token|verify.?token|id.?token|token|captchatoken|authorization|password|passwd|secret|api.?key|session.?key|sessionkey)$/i;
function redactValue(value, key = '') {
  if (Array.isArray(value)) return value.map((v) => redactValue(v));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactValue(v, k);
    return out;
  }
  if (typeof value === 'string') {
    if (SENSITIVE.test(key)) return value.startsWith('[REDACTED') ? value : `[REDACTED:length=${value.length}]`;
    if (/(^image$|Image$)/.test(key) && value.length > 500) {
      const m = value.match(/^data:image\/(\w+);base64,(.*)$/s);
      if (m) { const b = Buffer.from(m[2], 'base64'); return `[IMAGE:format=${m[1]};bytes=${b.length};sha256=${sha256(b)}]`; }
      return `[IMAGE:length=${value.length};sha256=${sha256(Buffer.from(value))}]`;
    }
    return value
      .replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]')
      .replace(JWT_RE, '[REDACTED:jwt]')
      .replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey|session_key)=)[^&"\s]+/gi, '$1[REDACTED]')
      .replace(/((?:Signature|X-Amz-Signature|OSSAccessKeyId|security-token)=)[^&\s"']+/gi, '$1[REDACTED]');
  }
  return value;
}
function redactText(text) {
  if (typeof text !== 'string') return text;
  try { return JSON.stringify(redactValue(JSON.parse(text))); } catch {
    return text
      .replace(/("(?:accessToken|refreshToken|access_token|refresh_token|verifyToken|token|captchaToken|idToken|sessionKey)"\s*:\s*")((?:\\.|[^"\\])*)(")/gi, (m, k, v, e) => k + (v.startsWith('[REDACTED') ? v : `[REDACTED:length=${v.length}]`) + e)
      .replace(new RegExp(`Bearer\\s+(?!\\[REDACTED)[A-Za-z0-9._~+/=-]{10,}`, 'g'), 'Bearer [REDACTED]')
      .replace(JWT_RE, '[REDACTED:jwt]');
  }
}
const redactUrl = (u) => String(u)
  .replace(/([?&](?:token|access_token|refresh_token|verifyToken|captchaToken|sessionKey|session_key)=)[^&]+/gi, '$1[REDACTED]')
  .replace(/([?&](?:Signature|X-Amz-Signature|OSSAccessKeyId|security-token)=)[^&]+/gi, '$1[REDACTED]');
const trunc = (s) => (typeof s === 'string' && s.length > 500000 ? s.slice(0, 500000) + '…[TRUNCATED]' : s);

const c = await connectH5Page('http://127.0.0.1:15173');
await c.send('Network.enable', { maxPostDataSize: 10 * 1024 * 1024 });
await c.send('Page.enable');
await c.send('Runtime.enable');
await c.send('Log.enable').catch(() => {});

let group = '01-login';
const setGroup = (g) => { group = g; };
const requests = [];
const rawBodies = new Map();
const byId = new Map();
const pending = [];
const consoleLogs = [];
const exceptions = [];
let seq = 0;
c.on((msg) => {
  const p = msg.params;
  if (msg.method === 'Network.requestWillBeSent') {
    const r = p.request;
    if (!/\/api\/v1\//.test(r.url) && !/\/acc\/captcha/.test(r.url)) return;
    const rec = { seq: ++seq, group, requestId: p.requestId, url: redactUrl(r.url), method: r.method, headers: redactHeaders(r.headers), postData: redactText(r.postData ?? null), startedAt: at() };
    requests.push(rec);
    byId.set(p.requestId, rec);
  } else if (msg.method === 'Network.responseReceived') {
    const rec = byId.get(p.requestId);
    if (rec) { rec.status = p.response.status; rec.mimeType = p.response.mimeType; rec.responseHeaders = redactHeaders(p.response.headers); }
  } else if (msg.method === 'Network.loadingFinished') {
    const rec = byId.get(p.requestId);
    if (rec && rec.responseBody === undefined) {
      pending.push(c.send('Network.getResponseBody', { requestId: p.requestId }).then((b) => {
        rawBodies.set(p.requestId, trunc(b.body));
        rec.responseBody = redactText(trunc(b.body));
        rec.responseBodyBase64 = b.base64Encoded;
      }).catch((e) => { rec.responseBodyError = String((e && e.message) || e); }));
    }
  } else if (msg.method === 'Network.loadingFailed') {
    const rec = byId.get(p.requestId);
    if (rec) { rec.failed = p.errorText; }
  } else if (msg.method === 'Runtime.consoleAPICalled') {
    if (['error', 'warning', 'assert'].includes(p.type)) consoleLogs.push({ at: at(), type: p.type, text: p.args?.map((a) => a.value ?? a.description).join(' ').slice(0, 4000) });
  } else if (msg.method === 'Runtime.exceptionThrown') {
    exceptions.push({ at: at(), text: (p.exceptionDetails?.exception?.description || p.exceptionDetails?.text || '').slice(0, 4000) });
  } else if (msg.method === 'Log.entryAdded') {
    const e = p.entry;
    if (e && ['error', 'warning'].includes(e.level)) consoleLogs.push({ at: at(), type: `log.${e.level}`, text: `${e.text} ${e.url || ''}`.slice(0, 4000) });
  }
});
const flush = async () => { await Promise.allSettled(pending); pending.length = 0; };
const waitRec = async (pattern, timeoutMs = 20000, sinceSeq = 0) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const rec = requests.find((r) => r.seq > sinceSeq && pattern.test(r.url) && typeof r.responseBody === 'string');
    if (rec) return rec;
    await sleep(250);
  }
  return null;
};
const tryWait = async (expr, timeoutMs) => { try { return await c.waitFor(expr, timeoutMs); } catch { return false; } };
const shot = async (file, params = {}) => { const f = path.join(SHOTS, file); await c.screenshot(f, params); return f; };
const textOf = (sel) => c.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});return e?e.innerText:null})()`);
const exists = (sel) => c.evaluate(`!!document.querySelector(${JSON.stringify(sel)})`);
const click = async (sel) => {
  try { await c.clickElement(sel); return 'mouse'; } catch { const r = await c.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return 'missing';e.click();return 'dom-click'})()`); return r; }
};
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
const goto = async (hash, waitSel, timeout = 15000) => {
  await c.evaluate(`location.hash = ${JSON.stringify(hash)}`);
  if (waitSel) await c.waitFor(`!!document.querySelector(${JSON.stringify(waitSel)})`, timeout);
  await sleep(1200);
};
const saveGroup = async (g) => {
  await flush();
  const list = requests.filter((r) => r.group === g).map(({ responseBodyBase64, ...r }) => r);
  fs.mkdirSync(path.join(WROOT, g), { recursive: true });
  fs.writeFileSync(path.join(WROOT, g, 'requests-H5.json'), JSON.stringify(list, null, 2) + '\n');
  return list;
};

const result = {
  task: 'W156 H5 01–07 容器内页面级走查', base: BASE, startedAt: at(),
  account: '13800001111', message: '推荐大米，预算50元以内',
  browserEndpoint: 'http://127.0.0.1:5415', targetId: capturePhase.targetId,
  captchaRead: null, groups: {}, notes: [],
  screenshotsNote: '本目录下全部截图为程序自动抓取，未经人工目视核对。',
};
const note = (step, data) => {
  result.notes.push({ at: at(), step, ...data });
  console.log(step, JSON.stringify(data).slice(0, 500));
};
const blocked = [];

async function step(groupName, name, fn) {
  setGroup(groupName);
  try { await fn(); } catch (e) {
    blocked.push({ group: groupName, step: name, error: String((e && e.message) || e), at: at() });
    console.log('BLOCKED', groupName, name, String((e && e.message) || e));
    try { await shot(`W156-H5-90-blocked-${groupName}-${name}.png`); } catch {}
  }
}

try {
  // 0) 页面验证码与 01-capture 落盘图一致
  const current = await c.evaluate(`(() => {
    const e = document.querySelector('.login__captcha-image');
    const img = e && (e.tagName === 'IMG' ? e : e.querySelector('img'));
    return { src: img ? (img.currentSrc || img.src) : null, hash: location.hash, url: location.href };
  })()`);
  if (!current.src || !current.src.startsWith('data:')) throw new Error('当前页不是图形验证码 data-url');
  const currentBytes = Buffer.from(current.src.replace(/^data:image\/\w+;base64,/, ''), 'base64');
  const currentSha = sha256(currentBytes);
  if (currentSha !== capturePhase.image.sha256) throw new Error(`页面验证码与落盘图不一致 current=${currentSha} saved=${capturePhase.image.sha256}`);
  result.captchaRead = {
    sourceImageSha256: currentSha, captchaId: capturePhase.captchaId,
    source: '页面实际渲染的图形验证码（Bot 将 PNG 主色分离为 ASCII 位图后转写，答案仅经 argv 传入、不落盘）',
    methodNote: '非 OCR；未调用 test-answer、未读取服务端日志。',
  };

  // 1) 填手机号与验证码，真实点击提交
  const phoneInputs = await c.evaluate("[...document.querySelectorAll('.login__input input')].length");
  if (phoneInputs < 2) throw new Error('登录页输入框数量异常: ' + phoneInputs);
  await c.typeInto(`document.querySelectorAll('.login__input input')[0]`, '13800001111');
  await c.typeInto(`document.querySelectorAll('.login__input input')[1]`, answer);
  const filled = await c.evaluate(`(() => [...document.querySelectorAll('.login__input input')].map((e) => e.value.length))()`);
  if (filled[0] !== 11 || filled[1] !== answer.length) throw new Error('输入框长度与预期不一致: ' + JSON.stringify(filled));
  await shot('W156-H5-03-login-filled.png');
  const clickMethod = await click('.login__submit');
  const loginOk = await tryWait("!!document.querySelector('.home-entry[data-entry=shops]')", 30000);
  await sleep(1500);
  await flush();
  if (!loginOk) {
    await shot('W156-H5-90-login-not-landed.png');
    throw new Error('登录后未落到首页入口（见 90-login-not-landed 截图与 01-login 请求）');
  }
  const loginRequests = await saveGroup('01-login');
  fs.writeFileSync(path.join(WROOT, '01-login', 'requests-H5-captcha.json'), JSON.stringify(capturePhase.requests, null, 2) + '\n');
  result.groups['01-login'] = {
    loginOk: true, clickMethod, filledLengths: filled,
    note: '验证码 GET 见 01-login/requests-H5-captcha.json（h5/01-capture.mjs 采集）；本组仅记登录阶段 verify/login 等请求。',
    requests: loginRequests.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status })),
    hash: await c.evaluate('location.hash'),
  };

  // 2) 02 首页
  await step('02-home', 'home', async () => {
    await c.send('Page.reload');
    await c.waitFor("!!document.querySelector('.home-entry[data-entry=shops]')", 25000);
    await sleep(2500);
    await flush();
    const s = await shot('W156-H5-04-home.png');
    const info = await c.evaluate(`(() => ({
      hash: location.hash,
      entries: [...document.querySelectorAll('.home-entry')].map((e) => e.dataset.entry || e.dataset.goodsEntry || null),
      recommendNodes: document.querySelectorAll('[data-recommend-item]').length,
      bodyText: document.body.innerText,
    }))()`);
    fs.writeFileSync(path.join(WROOT, '02-home', 'dom.txt'), info.bodyText);
    fs.writeFileSync(path.join(WROOT, '02-home', 'dom.html'), await c.evaluate('document.documentElement.outerHTML'));
    const list = await saveGroup('02-home');
    result.groups['02-home'] = {
      screenshot: s, hash: info.hash, entries: info.entries, recommendNodes: info.recommendNodes,
      requests: list.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status })),
      recommend: list.filter((r) => /\/assist\/recommend/.test(r.url)).map((r) => ({ seq: r.seq, method: r.method, status: r.status, postData: r.postData })),
    };
  });

  // 3) 03 一店一档
  await step('03-shop-profile', 'shop-profile', async () => {
    await click('.home-entry[data-entry=shops]');
    await c.waitFor("!!document.querySelector('.shop-card')", 20000);
    await sleep(1800);
    const sList = await shot('W156-H5-05-shops-list.png');
    const shopsText = await textOf('body');
    fs.writeFileSync(path.join(WROOT, '03-shop-profile', 'shops-list-dom.txt'), shopsText);
    const shopIds = await c.evaluate("[...document.querySelectorAll('.shop-card')].map(e=>e.dataset.merchantId)");
    const chosen = shopIds.includes('m_2001') ? 'm_2001' : shopIds[0];
    if (!chosen) throw new Error('店铺列表为空');
    await click(`.shop-card[data-merchant-id="${chosen}"]`);
    await c.waitFor("document.body.innerText.includes('店铺编号')", 20000);
    await sleep(1800);
    const sDetail = await shot('W156-H5-06-shop-profile.png');
    const detailText = await textOf('body');
    fs.writeFileSync(path.join(WROOT, '03-shop-profile', 'profile-dom.txt'), detailText);
    fs.writeFileSync(path.join(WROOT, '03-shop-profile', 'profile-dom.html'), await c.evaluate('document.documentElement.outerHTML'));
    const list = await saveGroup('03-shop-profile');
    result.groups['03-shop-profile'] = {
      shopsShot: sList, detailShot: sDetail, shopIdsTop: shopIds.slice(0, 10), chosenMerchantId: chosen,
      hash: await c.evaluate('location.hash'), excerpt: detailText?.slice(0, 700),
      requests: list.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status })),
    };
  });

  // 4) 05 红黑榜
  await step('05-orders-rankings', 'rankings', async () => {
    await goto('#/pages/rankings/index', '.rankings__item', 20000);
    await sleep(1200);
    const s = await shot('W156-H5-07-rankings.png');
    const text = await textOf('body');
    fs.writeFileSync(path.join(WROOT, '05-orders-rankings', 'rankings-dom.txt'), text);
    const items = await c.evaluate("[...document.querySelectorAll('.rankings__item')].slice(0,10).map(e=>({id:e.dataset.subjectId,clickable:e.dataset.clickable,text:e.innerText.replace(/\\n/g,' | ')}))");
    const list = await saveGroup('05-orders-rankings');
    result.groups['05-rankings'] = {
      screenshot: s, summary: await textOf('.rankings__summary'), items,
      requests: list.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status })),
    };
  });

  // 5) 04 下单
  let orderId = null;
  await step('04-order', 'order', async () => {
    await goto('#/pages/item/detail?itemId=item_9001', '[data-action=purchase]', 20000);
    await sleep(1500);
    const itemShot = await shot('W156-H5-08-item-detail.png');
    const itemText = await textOf('body');
    fs.writeFileSync(path.join(WROOT, '04-order', 'item-detail-dom.txt'), itemText);
    const purchaseDisabled = await c.evaluate("document.querySelector('[data-action=purchase]')?.disabled");
    await click('[data-action=purchase]');
    await c.waitFor("!!document.querySelector('.confirm-page__submit')", 20000);
    await sleep(1800);
    const confirmShot1 = await shot('W156-H5-09-order-confirm-empty.png');
    fs.writeFileSync(path.join(WROOT, '04-order', 'confirm-before-dom.txt'), await textOf('body'));
    for (const [field, value] of [['receiver-name', '测试收货人'], ['receiver-phone', '13900001111'], ['receiver-address', '北京市海淀区中关村大街1号测试大厦101室']]) {
      const r = await setNative(`[data-field="${field}"] input, input[data-field="${field}"]`, value);
      if (r === 'missing' || r === 'no-inner-input') {
        await c.evaluate(`(()=>{const w=document.querySelector('[data-field="${field}"]');const e=w?.querySelector('input')||w;if(!e)return;const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;s.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
      }
    }
    await sleep(500);
    const confirmShot2 = await shot('W156-H5-10-order-confirm-filled.png');
    const inputs = await c.evaluate("[...document.querySelectorAll('input')].map(i=>({v:i.value,ph:i.placeholder}))");
    const submitClick = await click('[data-action="submit"]');
    const created = await tryWait("!!document.querySelector('[data-field=\"order-id\"]')", 25000);
    await sleep(2500);
    if (!created) throw new Error('提交订单后未出现 order-id：' + (await textOf('[data-field="submit-error"]')));
    const orderIdText = await textOf('[data-field="order-id"]');
    orderId = (orderIdText || '').replace(/^订单号[:：]/, '').trim();
    const escrowText = await textOf('[data-field="escrow-status"]');
    const createdShot = await shot('W156-H5-11-order-created.png');
    fs.writeFileSync(path.join(WROOT, '04-order', 'order-created-dom.html'), await c.evaluate('document.documentElement.outerHTML'));
    await click('[data-action="pay"]');
    await c.waitFor("!!document.querySelector('[data-field=\"pay-result\"]') || !!document.querySelector('[data-field=\"pay-error\"]')", 20000);
    await sleep(1200);
    const paidShot = await shot('W156-H5-12-order-paid.png');
    const payResult = await textOf('[data-field="pay-result"]');
    const payError = await textOf('[data-field="pay-error"]');
    const list = await saveGroup('04-order');
    result.groups['04-order'] = {
      itemShot, purchaseDisabled, confirmShot1, confirmShot2, inputs, submitClick, createdShot, paidShot,
      orderId, orderIdText, escrowText, payResult, payError,
      requests: list.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status })),
    };
  });
  result.orderId = orderId;

  // 6) 05 订单列表+详情
  await step('05-orders-rankings', 'orders', async () => {
    await goto('#/pages/order/list', '.order-card', 25000);
    await sleep(2000);
    const listShot = await shot('W156-H5-13-orders-list.png');
    const listText = await textOf('body');
    fs.writeFileSync(path.join(WROOT, '05-orders-rankings', 'orders-list-dom.txt'), listText);
    const cardCount = await c.evaluate("document.querySelectorAll('.order-card').length");
    const hasOrder = orderId ? await c.evaluate(`!!document.querySelector('.order-card[data-order-id="${orderId}"]')`) : false;
    let detailShot = null; let escrowRegion = null; let timelineRegion = null; let detailRegion = null;
    if (hasOrder) {
      await click(`.order-card[data-order-id="${orderId}"] [data-action="detail"]`);
      await c.waitFor(`!!document.querySelector('.order-card[data-order-id="${orderId}"] [data-region="detail-body"]')`, 20000);
      await sleep(2500);
      detailShot = await shot('W156-H5-14-order-detail.png');
      detailRegion = await textOf(`.order-card[data-order-id="${orderId}"] [data-region="detail"]`);
      escrowRegion = await textOf(`.order-card[data-order-id="${orderId}"] [data-region="escrow"]`);
      timelineRegion = await textOf(`.order-card[data-order-id="${orderId}"] [data-region="timeline"]`);
      if (detailRegion) fs.writeFileSync(path.join(WROOT, '05-orders-rankings', 'order-detail-dom.txt'), detailRegion);
    }
    const list = await saveGroup('05-orders-rankings');
    result.groups['05-orders'] = {
      listShot, detailShot, cardCount, hasOrder, hasNewOrderInList: orderId ? !!listText?.includes(orderId) : false,
      escrowRegion, timelineRegion, detailExcerpt: detailRegion?.slice(0, 1200),
      requests: list.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status })),
    };
  });

  // 7) 06 我的
  await step('06-mine', 'mine', async () => {
    await goto('#/pages/mine/index', '[data-entry="orders"]', 20000);
    await sleep(2500);
    const s = await shot('W156-H5-15-mine.png');
    const text = await textOf('body');
    fs.writeFileSync(path.join(WROOT, '06-mine', 'mine-dom.txt'), text);
    fs.writeFileSync(path.join(WROOT, '06-mine', 'mine-dom.html'), await c.evaluate('document.documentElement.outerHTML'));
    const flowIds = await c.evaluate("[...document.querySelectorAll('[data-flow-id]')].map(e=>e.dataset.flowId)");
    const hasMerchantEntry = await exists('[data-entry="merchant-ocr"]');
    const list = await saveGroup('06-mine');
    result.groups['06-mine'] = {
      screenshot: s, flowCount: flowIds.length, flowIdsSample: flowIds.slice(0, 10), hasMerchantEntry,
      textExcerpt: text?.slice(0, 900),
      requests: list.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status })),
    };
  });

  // 8) 07 AI 助手
  await step('07-assistant', 'assistant', async () => {
    await goto('#/pages/home/index', '.home-entry[data-entry=assistant]', 20000);
    await sleep(1000);
    await click('.home-entry[data-entry=assistant]');
    await c.waitFor("!!document.querySelector('.assistant__input')", 20000);
    await sleep(2500);
    const welcomeShot = await shot('W156-H5-16-assistant-welcome.png');
    const welcomeText = await textOf('body');
    fs.writeFileSync(path.join(WROOT, '07-assistant', 'assistant-welcome-dom.txt'), welcomeText);
    const quickCount = await c.evaluate("document.querySelectorAll('.assistant__quick-action').length");
    const quickActions = await c.evaluate("[...document.querySelectorAll('.assistant__quick-action')].map(e=>e.innerText)");
    const seqBeforeChat = seq;
    const message = '推荐大米，预算50元以内';
    await setNative('.assistant__input', message);
    await sleep(400);
    const inputValue = await c.evaluate("document.querySelector('.assistant__input')?.value ?? null");
    await shot('W156-H5-17-assistant-input.png');
    await click('.assistant__send');
    const chatRec = await waitRec(/\/assist\/chat/, 45000, seqBeforeChat);
    if (!chatRec) throw new Error('未捕获 /assist/chat 请求/响应');
    await tryWait("(!document.querySelector('.assistant__typing')) && document.querySelectorAll('.assistant__message').length >= 2", 20000);
    await tryWait("document.querySelectorAll('.assistant__recommend-card').length >= 5", 20000);
    await sleep(3000);
    await flush();
    const chatRaw = rawBodies.get(chatRec.requestId);
    let chatJsonRaw = null; let chatJson = null;
    try { chatJsonRaw = JSON.parse(chatRaw); chatJson = redactValue(chatJsonRaw); } catch { chatJsonRaw = null; }
    const data = chatJsonRaw?.data ?? chatJsonRaw;
    const recommendations = Array.isArray(data?.recommendations) ? data.recommendations : null;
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
        })),
        regions,
        actionLabels: [...document.querySelectorAll('.assistant__action-label')].map((e) => e.innerText),
        messages: [...document.querySelectorAll('.assistant__message')].map((e) => ({ className: e.className, text: (e.querySelector('.assistant__text')?.innerText ?? e.innerText).slice(0, 5000) })),
        bodyText: document.body.innerText,
        hasTyping: !!document.querySelector('.assistant__typing'),
      };
    })()`);
    const replyShot = await shot('W156-H5-18-assistant-reply.png');
    fs.writeFileSync(path.join(WROOT, '07-assistant', 'assistant-reply-dom.txt'), dom.bodyText);
    fs.writeFileSync(path.join(WROOT, '07-assistant', 'assistant-reply-dom.html'), await c.evaluate('document.documentElement.outerHTML'));
    fs.writeFileSync(path.join(WROOT, '07-assistant', 'chat-response.redacted.json'), JSON.stringify(chatJson, null, 2) + '\n');
    const list = await saveGroup('07-assistant');
    const chatReqs = requests.filter((r) => r.seq > seqBeforeChat && /\/assist\/chat/.test(r.url));
    const recReqs = requests.filter((r) => r.seq > seqBeforeChat && /\/assist\/recommend/.test(r.url));
    const recs = (recommendations || []).map((r) => ({
      itemId: r.itemId ?? r.item_id ?? null, name: r.name ?? r.itemName ?? null, category: r.category ?? null,
      price: r.price ?? null, creditScore: r.creditScore ?? null, traceComplete: r.traceComplete ?? null, reviewRate: r.reviewRate ?? null,
      reasons: Array.isArray(r.reasons) ? r.reasons : [], reasonCount: Array.isArray(r.reasons) ? r.reasons.length : 0,
    }));
    result.groups['07-assistant'] = {
      welcomeShot, replyShot, quickCount, quickActions, inputValue, message,
      chat: chatReqs.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status })),
      recommendTotalDuringChat: recReqs.length,
      intent: data?.intent ?? null, intentType: data?.intentType ?? null,
      recommendationsCount: Array.isArray(recommendations) ? recommendations.length : null,
      reasonCounts: recs.map((r) => r.reasonCount), totalReasons: recs.reduce((s, r) => s + r.reasonCount, 0),
      recommendations: recs,
      dom: { hash: dom.hash, cardCount: dom.cardCount, regions: dom.regions, actionLabels: dom.actionLabels, messages: dom.messages, hasTyping: dom.hasTyping,
        cards: dom.cards.map((x) => ({ name: x.name, price: x.price, reasonCount: x.reasonCount, notice: x.notice })) },
      requests: list.map((r) => ({ seq: r.seq, method: r.method, url: r.url, status: r.status })),
    };
  });
} catch (e) {
  blocked.push({ group, step: 'fatal', error: String((e && e.message) || e), at: at() });
  console.log('FATAL', String((e && e.message) || e));
} finally {
  await flush().catch(() => {});
  // 统一落盘
  const all = [...capturePhase.requests.map((r) => ({ ...r, seq: `cap-${r.seq}`, capturedIn: 'h5/01-capture.mjs', group: '01-login' })), ...requests.filter((r) => r.group !== '01-login').map((r) => ({ ...r, capturedIn: 'h5/02-walk.mjs' })), ...requests.filter((r) => r.group === '01-login').map((r) => ({ ...r, capturedIn: 'h5/02-walk.mjs' }))];
  const cleanAll = all.map(({ responseBodyBase64, ...r }) => r);
  const hostCounts = {};
  for (const r of cleanAll) { try { const h = new URL(r.url.replace(/\[REDACTED[^\]]*\]/g, 'x')).host; hostCounts[h] = (hostCounts[h] || 0) + 1; } catch {} }
  const summaryByGroup = {};
  for (const r of cleanAll) {
    summaryByGroup[r.group] = summaryByGroup[r.group] || { total: 0, byStatus: {}, byMethod: {}, hosts: {} };
    const g = summaryByGroup[r.group]; g.total++;
    g.byStatus[String(r.status ?? (r.failed ? 'FAILED' : 'NO_STATUS'))] = (g.byStatus[String(r.status ?? (r.failed ? 'FAILED' : 'NO_STATUS'))] || 0) + 1;
    g.byMethod[r.method] = (g.byMethod[r.method] || 0) + 1;
    try { const h = new URL(r.url.replace(/\[REDACTED[^\]]*\]/g, 'x')).host; g.hosts[h] = (g.hosts[h] || 0) + 1; } catch {}
  }
  const finishedAt = at();
  const tabs = (await listTargets()).map((t) => ({ type: t.type, url: t.url, id: t.id }));
  let closeInfo = null;
  try { closeInfo = await closeTarget(capturePhase.targetId); } catch (e) { closeInfo = { error: String((e && e.message) || e) }; }
  c.close();
  await sleep(800);
  const tabsAfterClose = (await listTargets()).map((t) => ({ type: t.type, url: t.url, id: t.id })).filter((t) => t.type === 'page');
  const final = {
    ...result, finishedAt, blocked,
    testAnswerCalls: cleanAll.filter((r) => /test-answer/i.test(r.url)).length,
    hostCounts, groupSummary: summaryByGroup,
    console: { errorOrWarnCount: consoleLogs.length, errorOrWarn: consoleLogs, exceptionCount: exceptions.length, exceptions },
    requestsTotal: cleanAll.length,
    tabsBeforeClose: tabs, closeTarget: closeInfo, tabsAfterClose,
    passNote: '本文件只记录实测结果，不替代验收官判定；截图未经人工目视核对。',
  };
  fs.writeFileSync(path.join(OUT, 'h5-walk.json'), JSON.stringify(final, null, 2) + '\n');
  fs.writeFileSync(path.join(OUT, 'h5-requests-all.json'), JSON.stringify(cleanAll, null, 2) + '\n');
  // 失败/阻断时补写最后已保存的组汇总（各 saveGroup 已写）
  console.log('DONE orderId=' + (result.orderId ?? null) + ' blocked=' + blocked.length + ' requests=' + cleanAll.length + ' hosts=' + JSON.stringify(hostCounts));
  console.log('tabsAfterClose=' + JSON.stringify(tabsAfterClose.map((t) => t.url)));
  if (blocked.length) process.exitCode = 2;
}
