// W141 H5 登录页第一步：只打开登录页、等图形验证码、点「换一张」，保存首张与第二张验证码图。
// 不填写答案、不调用 test-answer、不修改后端状态。
import fs from 'node:fs';
import path from 'node:path';
import { connectH5Page, redactHeaders, sha256 } from './cdp-lib.mjs';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const ROOT = path.resolve(OUT, '../../..');
const SHOTS = path.join(ROOT, '成果/03-测试截图');
fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const at = () => new Date().toISOString();

const c = await connectH5Page();
await c.send('Network.enable', { maxPostDataSize: 10 * 1024 * 1024 });
await c.send('Page.enable');
await c.send('Runtime.enable');
await c.send('DOM.enable');

const requests = [];
const requestById = new Map();
const pendingBodies = [];
let seq = 0;

function summarizeSensitive(value) {
  if (typeof value !== 'string') return value;
  return `[REDACTED:length=${value.length}]`;
}

function redactValue(value, key = '') {
  if (Array.isArray(value)) return value.map((v) => redactValue(v));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactValue(v, k);
    return out;
  }
  if (typeof value === 'string') {
    if (/^(access.?token|refresh.?token|verify.?token|token|captchaToken|authorization|password|secret|api.?key|session.?key)$/i.test(key)) {
      return summarizeSensitive(value);
    }
    if (/(^image$|Image$)/.test(key) && value.length > 500) {
      const m = value.match(/^data:image\/(\w+);base64,(.*)$/s);
      if (m) {
        const buf = Buffer.from(m[2], 'base64');
        return `[IMAGE:format=${m[1]};bytes=${buf.length};sha256=${sha256(buf)}]`;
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
  try {
    return JSON.stringify(redactValue(JSON.parse(text)));
  } catch {
    return text
      .replace(/("(?:accessToken|refreshToken|access_token|refresh_token|verifyToken|token|captchaToken)"\s*:\s*")[^"]*(")/g, '$1[REDACTED]$2')
      .replace(/Bearer\s+[A-Za-z0-9._~+\/=-]{10,}/gi, 'Bearer [REDACTED]')
      .replace(/Signature=[^&\s"']+/gi, 'Signature=[REDACTED]');
  }
}

c.on((msg) => {
  const p = msg.params;
  if (msg.method === 'Network.requestWillBeSent') {
    const r = p.request;
    if (!/\/api\/v1\//.test(r.url)) return;
    const rec = {
      seq: ++seq,
      requestId: p.requestId,
      url: r.url,
      method: r.method,
      headers: redactHeaders(r.headers),
      postData: redactText(r.postData ?? null),
      startedAt: at(),
    };
    requests.push(rec);
    requestById.set(p.requestId, rec);
  } else if (msg.method === 'Network.responseReceived') {
    const rec = requestById.get(p.requestId);
    if (rec) {
      rec.status = p.response.status;
      rec.mimeType = p.response.mimeType;
      rec.responseHeaders = redactHeaders(p.response.headers);
    }
  } else if (msg.method === 'Network.loadingFinished') {
    const rec = requestById.get(p.requestId);
    if (rec && rec.responseBody === undefined) {
      const job = c
        .send('Network.getResponseBody', { requestId: p.requestId })
        .then((b) => {
          rec.responseBodyRaw = b.body;
          rec.responseBodyBase64 = b.base64Encoded;
          rec.responseBody = redactText(b.body);
        })
        .catch((e) => {
          rec.responseBodyError = String((e && e.message) || e);
        });
      pendingBodies.push(job);
    }
  } else if (msg.method === 'Network.loadingFailed') {
    const rec = requestById.get(p.requestId);
    if (rec) {
      rec.failed = p.errorText;
    }
  }
});

const flush = async () => {
  await Promise.allSettled(pendingBodies);
};

const findCaptcha = async (afterSeq = 0) => {
  for (let i = 0; i < 80; i++) {
    const rec = requests.find(
      (r) =>
        r.seq > afterSeq &&
        /\/acc\/captcha\?/.test(r.url) &&
        r.method === 'GET' &&
        typeof r.responseBody === 'string',
    );
    if (rec) {
      try {
        const raw = JSON.parse(rec.responseBodyRaw);
        return { rec, json: raw };
      } catch {}
    }
    await sleep(250);
  }
  throw new Error('captcha response not captured after seq=' + afterSeq);
};

async function imageInfo() {
  const info = await c.evaluate(`(() => {
    const e = document.querySelector('.login__captcha-image');
    if (!e) return { found: false };
    const img = e.tagName === 'IMG' ? e : e.querySelector('img');
    const src = img ? (img.currentSrc || img.src) : null;
    const r = e.getBoundingClientRect();
    return {
      found: true,
      tag: e.tagName,
      innerImg: img ? { tag: img.tagName, complete: img.complete, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight } : null,
      src,
      rect: { x: r.left, y: r.top, width: r.width, height: r.height },
      text: e.innerText || '',
      visible: r.width > 0 && r.height > 0,
    };
  })()`);
  if (!info.found || !info.src) return info;
  let bytes;
  if (info.src.startsWith('data:')) {
    const m = info.src.match(/^data:image\/(\w+);base64,(.*)$/s);
    if (!m) throw new Error('unexpected captcha data URL');
    bytes = Buffer.from(m[2], 'base64');
  } else {
    const res = await fetch(info.src);
    bytes = Buffer.from(await res.arrayBuffer());
  }
  return { ...info, bytes };
}

async function saveCaptcha(tag) {
  // 等图片 onload 完成
  await c.waitFor(`(() => {
    const e = document.querySelector('.login__captcha-image');
    const img = e && (e.tagName === 'IMG' ? e : e.querySelector('img'));
    return img && img.complete && img.naturalWidth > 0;
  })()`, 15000);
  const info = await imageInfo();
  const rawFile = path.join(OUT, `h5-captcha-${tag}.original.png`);
  fs.writeFileSync(rawFile, info.bytes);
  const fullFile = path.join(SHOTS, `W140-CAPTCHA-H5-${tag === 'before' ? '01' : '03'}-login-${tag === 'before' ? 'idle' : 'refreshed'}.png`);
  await c.screenshot(fullFile);
  const sel = '.login__captcha-image';
  const r = await c.rectOf(sel);
  const zoomFile = path.join(
    SHOTS,
    `W140-CAPTCHA-H5-${tag === 'before' ? '02' : '04'}-captcha-${tag}-zoom.png`,
  );
  // 3 倍像素放大截取实际渲染区域（只做截图放大，不改图片内容）
  await c.screenshot(zoomFile, {
    clip: { x: r.x, y: r.y, width: r.width, height: r.height, scale: 3 },
    captureBeyondViewport: false,
  });
  return {
    rawFile,
    rawBytes: info.bytes.length,
    rawSha256: sha256(info.bytes),
    fullFile,
    fullSha256: sha256(fs.readFileSync(fullFile)),
    zoomFile,
    zoomSha256: sha256(fs.readFileSync(zoomFile)),
    rect: info.rect,
    innerImg: info.innerImg,
    pageUrl: await c.evaluate('location.href'),
    pageHash: await c.evaluate('location.hash'),
    imageSrcType: info.src.startsWith('data:') ? 'data-url' : 'http-url',
  };
}

// 打开登录页前清掉旧会话，直接进入裸登录页（无 redirect，按 W138 口径登录成功落首页）
await c.evaluate('localStorage.clear()');
await c.send('Page.navigate', { url: 'http://127.0.0.1:5173/#/pages/login/index' });
await c.waitFor("!!document.querySelector('.login__captcha-image')", 20000);

const first = await findCaptcha(0);
const before = await saveCaptcha('before');

const firstData = JSON.parse(first.rec.responseBodyRaw).data || {};
const firstId = firstData.captchaId || null;
const firstImage = firstData.image || firstData.backgroundImage || null;
const firstImageMeta = firstImage && firstImage.startsWith('data:')
  ? (() => {
      const m = firstImage.match(/^data:image\/(\w+);base64,(.*)$/s);
      const b = Buffer.from(m[2], 'base64');
      return { bytes: b.length, sha256: sha256(b) };
    })()
  : null;

// 点「换一张」，等第二个 captchaId / 图片
const beforeClickSeq = requests.length ? requests[requests.length - 1].seq : 0;
await c.clickElement('.login__ghost');
const second = await findCaptcha(beforeClickSeq);
await sleep(600);
const after = await saveCaptcha('after');
const secondData = JSON.parse(second.rec.responseBodyRaw).data || {};
const secondId = secondData.captchaId || null;
const secondImage = secondData.image || secondData.backgroundImage || null;
const secondImageMeta = secondImage && secondImage.startsWith('data:')
  ? (() => {
      const m = secondImage.match(/^data:image\/(\w+);base64,(.*)$/s);
      const b = Buffer.from(m[2], 'base64');
      return { bytes: b.length, sha256: sha256(b) };
    })()
  : null;

await sleep(400);
await flush();

const testAnswerCalls = requests.filter((r) => /test-answer/i.test(r.url));
const page = {
  url: await c.evaluate('location.href'),
  hash: await c.evaluate('location.hash'),
  viewport: await c.evaluate('({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio })'),
  text: await c.evaluate('document.body.innerText'),
  localStorageKeys: await c.evaluate('Object.keys(localStorage)'),
  hasSliderUi: await c.evaluate(`!!document.querySelector('.login [class*="slider"], .login [class*="slide"]')`),
};
fs.writeFileSync(path.join(OUT, 'h5-login-page-after-refresh.txt'), page.text);

const result = {
  task: 'W141 H5 01 登录 - 打开登录页与换一张',
  at: at(),
  account: '13800001111',
  viewer: 'H5 http://127.0.0.1:5173/ (CDP 5415)',
  testAnswerCalls: testAnswerCalls.length,
  captchaBefore: {
    requestSeq: first.rec.seq,
    requestMethod: first.rec.method,
    requestUrl: first.rec.url,
    status: first.rec.status,
    code: first.json.code,
    success: first.json.success,
    captchaId: firstId,
    imageField: firstData.image ? 'image' : firstData.backgroundImage ? 'backgroundImage' : null,
    imageBytes: firstImageMeta && firstImageMeta.bytes,
    imageSha256: firstImageMeta && firstImageMeta.sha256,
    image: firstData.image ? '[IMAGE saved: h5-captcha-before.original.png]' : undefined,
    backgroundImage: firstData.backgroundImage ? `[IMAGE saved: h5-captcha-before.original.png]` : undefined,
    screenshot: before,
  },
  captchaAfter: {
    requestSeq: second.rec.seq,
    requestMethod: second.rec.method,
    requestUrl: second.rec.url,
    status: second.rec.status,
    code: second.json.code,
    success: second.json.success,
    captchaId: secondId,
    imageField: secondData.image ? 'image' : secondData.backgroundImage ? 'backgroundImage' : null,
    imageBytes: secondImageMeta && secondImageMeta.bytes,
    imageSha256: secondImageMeta && secondImageMeta.sha256,
    screenshot: after,
  },
  changed: {
    captchaId: firstId !== secondId,
    imageSha256: !!firstImageMeta && !!secondImageMeta && firstImageMeta.sha256 !== secondImageMeta.sha256,
  },
  page,
  requests,
};

const jsonFile = path.join(OUT, 'h5-captcha-phase.json');
const text = JSON.stringify(result, null, 2);
fs.writeFileSync(jsonFile, text);
const lines = text.split(/\r?\n/);
const lineOfSeq = (n) => lines.findIndex((l) => l.trim() === `"seq": ${n},`) + 1;
const lineIndex = requests.map((r) => ({
  seq: r.seq,
  method: r.method,
  url: r.url,
  status: r.status ?? null,
  jsonLine: lineOfSeq(r.seq),
}));
fs.writeFileSync(path.join(OUT, 'h5-captcha-phase-lines.json'), JSON.stringify(lineIndex, null, 2));
fs.writeFileSync(
  path.join(OUT, 'h5-captcha-phase.txt'),
  [
    `at=${result.at}`,
    `pageUrl=${page.url}`,
    `testAnswerCalls=${result.testAnswerCalls}`,
    `captchaBefore: seq=${first.rec.seq} line=${lineOfSeq(first.rec.seq)} status=${first.rec.status} code=${first.json.code} success=${first.json.success} captchaId=${firstId} imageSha=${firstImageMeta && firstImageMeta.sha256} imageBytes=${firstImageMeta && firstImageMeta.bytes}`,
    `captchaAfter: seq=${second.rec.seq} line=${lineOfSeq(second.rec.seq)} status=${second.rec.status} code=${second.json.code} success=${second.json.success} captchaId=${secondId} imageSha=${secondImageMeta && secondImageMeta.sha256} imageBytes=${secondImageMeta && secondImageMeta.bytes}`,
    `changed: captchaId=${result.changed.captchaId} imageSha256=${result.changed.imageSha256}`,
    `screenshots: ${before.zoomFile}; ${after.zoomFile}`,
    '',
    'requests:',
    ...lineIndex.map((r) => `  line ${r.jsonLine}: seq=${r.seq} ${r.method} ${r.url} ${r.status ?? ''}`),
  ].join('\n') + '\n',
);
console.log(JSON.stringify({ result: 'captured', at: result.at, testAnswerCalls: result.testAnswerCalls, firstId, secondId, changed: result.changed, beforeZoom: before.zoomFile, afterZoom: after.zoomFile, pageHash: page.hash }, null, 2));
c.close();
