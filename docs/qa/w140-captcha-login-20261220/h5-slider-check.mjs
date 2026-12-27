// W141 SLIDER 接口证据：GET /api/v1/acc/captcha（不带 type），解码 backgroundImage/sliderImage。
// 只验证接口下发与图片可解码；H5 登录页当前固定 type=IMAGE，未呈现滑块 UI。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const OUT = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const url = 'http://127.0.0.1:8081/api/v1/acc/captcha';
const at = () => new Date().toISOString();
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const requestAt = at();
const res = await fetch(url, { method: 'GET', headers: { Accept: 'application/json' } });
const text = await res.text();
fs.writeFileSync(path.join(OUT, 'h5-slider-response.raw.json'), text);
let json;
try { json = JSON.parse(text); } catch (e) { throw new Error('non-JSON response: ' + text.slice(0, 300)); }
const data = json.data || {};
const decodeDataUrl = (s) => {
  if (typeof s !== 'string') return null;
  const m = s.match(/^data:image\/(\w+);base64,(.*)$/s);
  if (!m) return null;
  return { format: m[1], bytes: Buffer.from(m[2], 'base64') };
};
const bg = decodeDataUrl(data.backgroundImage);
const piece = decodeDataUrl(data.sliderImage);
function pngSize(buf) {
  if (!buf || buf.length < 24 || buf.slice(0, 8).toString('hex') !== '89504e470d0a1a0a') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
const bgSize = pngSize(bg && bg.bytes);
const pieceSize = pngSize(piece && piece.bytes);
if (bg) fs.writeFileSync(path.join(OUT, 'h5-slider-background.png'), bg.bytes);
if (piece) fs.writeFileSync(path.join(OUT, 'h5-slider-piece.png'), piece.bytes);
const summary = {
  task: 'W141 SLIDER 接口下发与图片解码（H5 登录页无滑块 UI）',
  at: at(),
  requestAt,
  request: { method: 'GET', url, withType: false },
  httpStatus: res.status,
  code: json.code,
  message: json.message,
  dataKeys: Object.keys(data),
  captchaId: data.captchaId ?? null,
  type: data.type ?? null,
  expireAt: data.expireAt ?? null,
  backgroundImage: bg ? {
    format: bg.format, bytes: bg.bytes.length, sha256: sha256(bg.bytes), size: bgSize,
    file: 'h5-slider-background.png',
  } : null,
  sliderImage: piece ? {
    format: piece.format, bytes: piece.bytes.length, sha256: sha256(piece.bytes), size: pieceSize,
    file: 'h5-slider-piece.png',
  } : null,
  nonEmpty: {
    backgroundImage: !!(data.backgroundImage && data.backgroundImage.length > 0),
    sliderImage: !!(data.sliderImage && data.sliderImage.length > 0),
  },
  imageDecodeOk: !!(bg && piece && bgSize && pieceSize),
  h5LoginPageUi: 'H5 登录页当前只呈现 type=IMAGE 图形验证码（h5-captcha-phase.json page.hasSliderUi=false），无滑块 UI；本文件只提供接口与解码证据，不表示滑块 UI 通过。',
  testAnswerCalls: 0,
};
fs.writeFileSync(path.join(OUT, 'h5-slider-summary.json'), JSON.stringify(summary, null, 2));
fs.writeFileSync(path.join(OUT, 'h5-slider-summary.txt'), [
  `at=${summary.at}`,
  `GET ${url} (without type) -> HTTP ${res.status}, code=${json.code}, message=${json.message}`,
  `captchaId=${summary.captchaId} type=${summary.type} expireAt=${summary.expireAt}`,
  `backgroundImage nonempty=${summary.nonEmpty.backgroundImage} bytes=${bg && bg.bytes.length} sha256=${bg && sha256(bg.bytes)} size=${bgSize ? bgSize.width + 'x' + bgSize.height : 'n/a'}`,
  `sliderImage nonempty=${summary.nonEmpty.sliderImage} bytes=${piece && piece.bytes.length} sha256=${piece && sha256(piece.bytes)} size=${pieceSize ? pieceSize.width + 'x' + pieceSize.height : 'n/a'}`,
  `imageDecodeOk=${summary.imageDecodeOk}`,
  `H5 login page slider UI: false (fixed type=IMAGE)`,
  `testAnswerCalls=${summary.testAnswerCalls}`,
].join('\n') + '\n');
console.log(JSON.stringify(summary, null, 2));
