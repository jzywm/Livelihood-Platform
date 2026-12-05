#!/usr/bin/env node
/**
 * 实名回调签名 / 独立校验 / 自证（OpenSpec add-load-test-harness task 3.6，design D5）
 *
 * 本脚本是「签名怎么算」的可执行说明；口径全部来自 ACC 代码，不自行发明：
 *
 * | 口径            | 事实来源（代码位置）                                                        |
 * | --------------- | --------------------------------------------------------------------------- |
 * | 端点            | `RealnameController#callback` → `POST /acc/realname/callback`               |
 * | 鉴权头          | `ControllerSupport.INTERNAL_TOKEN_HEADER` = `X-Internal-Token`，值为          |
 * |                 | `acc.internal-token`（`AccProperties` 默认 `acc-internal-test-token`）       |
 * | 规范化签名串    | `RealnameCallbackFlow#canonicalPayload`：                                    |
 * |                 | `bizId|openId|name|idNo|pass|timestamp|nonce`                               |
 * | 算法 / 编码     | `HmacSignatureVerifier`：HMAC-SHA256(secret=acc.callback-secret)，            |
 * |                 | 输出**小写十六进制**（`HexFormat.of().formatHex`），验签按字节常数时间比较     |
 * | timestamp       | epoch 秒；服务端窗口 ±300s（`RealnameCallbackFlow` ①，超窗 1003）             |
 * | nonce           | 长度 8~64（`RealnameCallbackFlow` ②，非法 1003；Java `String.length` 与 JS    |
 * |                 | `.length` 同按 UTF-16 码元计，故边界一致）                                     |
 * | 报文必填        | `openapi.yaml` x-external-interfaces 声明 bizId/openId/name/idNo/pass/sign；  |
 * |                 | 实现另要求 timestamp/nonce（`RealnameController#callback` 逐个判空）           |
 *
 * 注意：ACC 回调**没有独立的签名头**——`sign` 是报文体内的必填字段；唯一的头是
 * `X-Internal-Token`。因此 `--curl` 输出的是「两个头 + 已签名报文」。
 *
 * 用法：
 *   node perf/sign-callback.mjs                                # 打印可直接 -d 的报文（JSON）
 *   node perf/sign-callback.mjs --pretty                      # 同上，缩进输出
 *   node perf/sign-callback.mjs --curl                        # 打印完整 curl 命令
 *   node perf/sign-callback.mjs --verify --body-file a.json    # 独立校验（重算并比对）
 *   printf '%s' "$BODY" | node perf/sign-callback.mjs --verify  # 从 stdin 校验
 *   node perf/sign-callback.mjs --self-test                   # 固定向量自证（exit 0 = 全过）
 *
 * 常用参数：
 *   --biz-id --open-id --name --id-no --pass --timestamp --nonce
 *   --secret（默认 env ACC_CALLBACK_SECRET 或 acc-callback-test-secret）
 *   --internal-token（默认 env ACC_INTERNAL_TOKEN 或 acc-internal-test-token）
 *   --template（默认 testdata/fixtures/callback-template.json）
 *   --url（默认 http://localhost:8080，仅 --curl 使用）
 *   --strict-window（--verify 时把 ±300s 超窗也算失败）
 *
 * 退出码：0 成功/校验通过；1 校验失败；2 用法或 IO 错误。
 */

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..');

/** 默认回调报文模板（tasks 3.6 指定位置）。 */
const DEFAULT_TEMPLATE = resolve(REPO_ROOT, 'testdata', 'fixtures', 'callback-template.json');
/** `AccProperties#callbackSecret` 默认值（测试口径）。 */
const DEFAULT_SECRET = 'acc-callback-test-secret';
/** `AccProperties#internalToken` 默认值（测试口径）。 */
const DEFAULT_INTERNAL_TOKEN = 'acc-internal-test-token';
/** 本机 ACC 直连基址；`--curl` 只拼 `/acc/realname/callback`。 */
const DEFAULT_BASE_URL = 'http://localhost:8080';
const CALLBACK_PATH = '/acc/realname/callback';
const INTERNAL_TOKEN_HEADER = 'X-Internal-Token';

/** `RealnameCallbackFlow#TIMESTAMP_WINDOW_SECONDS`。 */
const TIMESTAMP_WINDOW_SECONDS = 300;
/** `RealnameCallbackFlow#NONCE_MIN_LENGTH` / `NONCE_MAX_LENGTH`。 */
const NONCE_MIN_LENGTH = 8;
const NONCE_MAX_LENGTH = 64;

/** openapi 声明（required）+ 实现要求（timestamp/nonce），顺序即规范串顺序。 */
const CONTRACT_FIELDS = ['bizId', 'openId', 'name', 'idNo', 'pass', 'sign', 'timestamp', 'nonce'];
/** openapi 里声明为 required 的 6 个字段（实现另加 timestamp/nonce）。 */
const OPENAPI_REQUIRED_FIELDS = ['bizId', 'openId', 'name', 'idNo', 'pass', 'sign'];

class UsageError extends Error {}

// ---------------------------------------------------------------------------
// 签名核心（与 HmacSignatureVerifier / RealnameCallbackFlow 逐字对齐）
// ---------------------------------------------------------------------------

/**
 * 规范化签名串：`bizId|openId|name|idNo|pass|timestamp|nonce`。
 *
 * 与 `RealnameCallbackFlow#canonicalPayload` 一致；`pass` 取 Java `Boolean.toString`
 * 口径（`true`/`false` 小写），`timestamp` 为十进制秒数。
 */
function canonicalPayload(fields) {
  const pass = normalizePass(fields.pass);
  const timestamp = normalizeTimestamp(fields.timestamp);
  return [
    requireText(fields.bizId, 'bizId'),
    requireText(fields.openId, 'openId'),
    requireText(fields.name, 'name'),
    requireText(fields.idNo, 'idNo'),
    String(pass),
    String(timestamp),
    requireText(fields.nonce, 'nonce'),
  ].join('|');
}

/**
 * HMAC-SHA256 → 小写十六进制（`HmacSignatureVerifier#sign` 同口径）。
 *
 * @param {string} secret 回调密钥（`acc.callback-secret`）
 * @param {string} canonical 规范化签名串
 * @returns {string} 64 字符小写十六进制
 */
function signPayload(secret, canonical) {
  return createHmac('sha256', secret).update(canonical, 'utf8').digest('hex');
}

/**
 * 独立验签（`--verify` 专用）：**不复用** `canonicalPayload` / `signPayload`，而是另写一段
 * 字段取值 + 显式拼接 + HMAC + 字节比对，避免「签名与校验共用同一实现」的自证循环：
 * 若 canonical 拼错顺序或密钥用法写错，两条路径必须同时错到一处才会误判通过。
 *
 * 与服务端同口径：`pass` 取布尔真值、`timestamp` 取十进制秒数、十六进制不分大小写
 * （`HexFormat.of().parseHex`），验签按字节常数时间比较。
 *
 * @param {object} body 回调报文（已 JSON.parse）
 * @param {string} secret 回调密钥
 * @returns {{payload: string, expectedHex: string, ok: boolean}}
 */
function independentVerify(body, secret) {
  const text = (value) => (value === null || value === undefined ? '' : String(value));
  const pass =
    body.pass === true || String(body.pass).trim().toLowerCase() === 'true' ? 'true' : 'false';
  const timestamp =
    typeof body.timestamp === 'number'
      ? String(body.timestamp)
      : String(Number(String(body.timestamp).trim()));

  // 手写拼接顺序：bizId|openId|name|idNo|pass|timestamp|nonce（sign 不参与）。
  const payload = [
    text(body.bizId),
    text(body.openId),
    text(body.name),
    text(body.idNo),
    pass,
    timestamp,
    text(body.nonce),
  ].join('|');

  const expected = createHmac('sha256', secret).update(payload, 'utf8').digest();

  const given = text(body.sign).trim();
  let ok = false;
  if (/^[0-9a-fA-F]{64}$/.test(given)) {
    const givenBytes = Buffer.from(given, 'hex');
    ok = givenBytes.length === expected.length && timingSafeEqual(givenBytes, expected);
  }
  return { payload, expectedHex: expected.toString('hex'), ok };
}

/**
 * nonce 生成：16 字节随机 → 32 位十六进制，落在 8~64 区间。
 */
function randomNonce() {
  return randomBytes(16).toString('hex');
}

// ---------------------------------------------------------------------------
// 校验（服务端同口径的静态判定）
// ---------------------------------------------------------------------------

function requireText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${field} 缺失或不是非空字符串`);
  }
  return value;
}

/**
 * `pass` 归一化为布尔：接受 JSON 布尔，或字符串 `true`/`false`（大小写与首尾空白宽松，
 * 对齐 Jackson 的 String→Boolean 反序列化）。
 */
function normalizePass(value) {
  if (typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') {
      return true;
    }
    if (normalized === 'false') {
      return false;
    }
  }
  throw new Error('pass 必须是布尔 true/false');
}

/** `timestamp` 归一化为整数秒（接受 JSON 数字或纯数字字符串，对齐 Jackson Long 反序列化）。 */
function normalizeTimestamp(value) {
  if (typeof value === 'number') {
    if (!Number.isInteger(value)) {
      throw new Error('timestamp 必须是整数秒');
    }
    return value;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return Number(value.trim());
  }
  throw new Error('timestamp 必须是 epoch 秒整数');
}

function isWithinTimestampWindow(timestamp, nowSeconds = Math.floor(Date.now() / 1000)) {
  return Math.abs(nowSeconds - timestamp) <= TIMESTAMP_WINDOW_SECONDS;
}

function nonceLengthProblem(nonce) {
  if (typeof nonce !== 'string') {
    return 'nonce 缺失或不是字符串';
  }
  if (nonce.length < NONCE_MIN_LENGTH || nonce.length > NONCE_MAX_LENGTH) {
    return `nonce 长度 ${nonce.length} 不在 ${NONCE_MIN_LENGTH}~${NONCE_MAX_LENGTH}`;
  }
  return null;
}

/**
 * 结构校验（不碰签名）：返回问题列表，空数组表示结构与 openapi/实现要求一致。
 */
function structuralProblems(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return ['报文必须是 JSON 对象'];
  }
  const problems = [];
  for (const field of ['bizId', 'openId', 'name', 'idNo']) {
    if (typeof body[field] !== 'string' || body[field].trim() === '') {
      problems.push(`${field} 缺失或为空`);
    }
  }
  try {
    normalizePass(body.pass);
  } catch (error) {
    problems.push(error.message);
  }
  if (typeof body.sign !== 'string' || body.sign.trim() === '') {
    problems.push('sign 缺失');
  } else if (!/^[0-9a-fA-F]{64}$/.test(body.sign.trim())) {
    // 服务端 HexFormat.of().parseHex 只接受十六进制；其余一律验签失败。
    problems.push('sign 不是 64 位十六进制（HMAC-SHA256）');
  }
  try {
    normalizeTimestamp(body.timestamp);
  } catch (error) {
    problems.push(error.message);
  }
  const nonceProblem = nonceLengthProblem(body.nonce);
  if (nonceProblem) {
    problems.push(nonceProblem);
  }
  return problems;
}

/**
 * 独立校验：结构 → 独立拼接规范化串 → 独立 HMAC 复算 → 字节比对，并给出时间戳窗口状态。
 *
 * 签名复算走 {@link independentVerify}，**不复用**签名路径的 `canonicalPayload` / `signPayload`，
 * 两条实现互为对照，避免自证循环。
 *
 * @param {object} body 回调报文（已 JSON.parse）
 * @param {string} secret 回调密钥
 * @param {{nowSeconds?: number}} [options]
 */
function verifyCallbackBody(body, secret, options = {}) {
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const problems = structuralProblems(body);
  const result = {
    problems,
    canonical: null,
    expected: null,
    signatureOk: false,
    windowOk: null,
    ageSeconds: null,
  };
  if (problems.length > 0) {
    return result;
  }
  const independent = independentVerify(body, secret);
  result.canonical = independent.payload;
  result.expected = independent.expectedHex;
  result.signatureOk = independent.ok;
  if (!independent.ok) {
    result.problems.push('签名不匹配（规范化串或密钥与服务端口径不一致）');
  }
  result.ageSeconds = nowSeconds - normalizeTimestamp(body.timestamp);
  // 超窗不并入 problems：服务端会拒（1003），但校验器默认只报告状态，由 --strict-window 决定是否算失败。
  result.windowOk = Math.abs(result.ageSeconds) <= TIMESTAMP_WINDOW_SECONDS;
  return result;
}

// ---------------------------------------------------------------------------
// 报文模板渲染
// ---------------------------------------------------------------------------

/**
 * 读取模板文件（JSON）。相对路径按当前工作目录解析。
 */
function readTemplate(path) {
  const target = isAbsolute(path) ? path : resolve(process.cwd(), path);
  try {
    return JSON.parse(decodeText(readFileSync(target)));
  } catch (error) {
    throw new UsageError(`模板不可用：${target}（${error.message}）`);
  }
}

/**
 * 文本解码：识别 UTF-8 / UTF-16LE / UTF-16BE BOM。
 *
 * Windows PowerShell 的 `>` 与 `Set-Content -Encoding utf8` 分别写 UTF-16LE 与 UTF-8 BOM，
 * 这里统一兜住，避免「明明生成了报文却读不进来」。
 */
function decodeText(buffer) {
  if (!Buffer.isBuffer(buffer)) {
    return stripBom(String(buffer));
  }
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return buffer.subarray(3).toString('utf8');
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return buffer.subarray(2).toString('utf16le');
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    const swapped = Buffer.from(buffer.subarray(2));
    swapped.swap16();
    return swapped.toString('utf16le');
  }
  return stripBom(buffer.toString('utf8'));
}

function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/**
 * 占位符替换：`${key}` 整体命中时保留原类型（布尔/数字），嵌在字符串里时转字符串。
 * 未解析的占位符直接报错，避免把 `${timestamp}` 当字面量发出去。
 */
function renderTemplate(template, values) {
  const unresolved = new Set();

  const substituteString = (text) => {
    const whole = /^\$\{([A-Za-z0-9_]+)\}$/.exec(text);
    if (whole) {
      const key = whole[1];
      if (!(key in values)) {
        unresolved.add(key);
        return text;
      }
      return values[key];
    }
    return text.replace(/\$\{([A-Za-z0-9_]+)\}/g, (match, key) => {
      if (!(key in values)) {
        unresolved.add(key);
        return match;
      }
      return String(values[key]);
    });
  };

  const walk = (node) => {
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (node !== null && typeof node === 'object') {
      return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, walk(value)]));
    }
    return typeof node === 'string' ? substituteString(node) : node;
  };

  const rendered = walk(template);
  if (unresolved.size > 0) {
    throw new UsageError(`模板存在无法解析的占位符：${[...unresolved].join(', ')}`);
  }
  return rendered;
}

/**
 * 用模板生成报文：先算签名，再渲染模板（签名本身也走 `${signature}` 占位符）。
 */
function buildCallbackBody(template, fields, secret) {
  const canonical = canonicalPayload(fields);
  const signature = signPayload(secret, canonical);
  const body = renderTemplate(template, { ...fields, signature });
  const problems = structuralProblems(body);
  if (problems.length > 0) {
    throw new UsageError(`模板渲染结果不满足回调契约：${problems.join('；')}`);
  }
  return { body, canonical, signature };
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

const FIELD_FLAGS = new Map([
  ['--biz-id', 'bizId'],
  ['--open-id', 'openId'],
  ['--name', 'name'],
  ['--id-no', 'idNo'],
  ['--pass', 'pass'],
  ['--timestamp', 'timestamp'],
  ['--nonce', 'nonce'],
]);

function parseArgs(argv) {
  const options = {
    mode: 'sign',
    fields: {},
    secret: process.env.ACC_CALLBACK_SECRET || DEFAULT_SECRET,
    internalToken: process.env.ACC_INTERNAL_TOKEN || DEFAULT_INTERNAL_TOKEN,
    template: DEFAULT_TEMPLATE,
    baseUrl: DEFAULT_BASE_URL,
    pretty: false,
    curl: false,
    strictWindow: false,
    body: undefined,
    bodyFile: undefined,
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      const value = argv[index + 1];
      if (value === undefined) {
        throw new UsageError(`${arg} 缺少取值`);
      }
      index += 1;
      return value;
    };

    if (FIELD_FLAGS.has(arg)) {
      const field = FIELD_FLAGS.get(arg);
      const raw = next();
      if (field === 'pass') {
        try {
          options.fields.pass = normalizePass(raw);
        } catch {
          throw new UsageError('--pass 只接受 true|false');
        }
      } else if (field === 'timestamp') {
        try {
          options.fields.timestamp = normalizeTimestamp(raw);
        } catch {
          throw new UsageError(`--timestamp 需要 epoch 秒整数：${raw}`);
        }
      } else {
        options.fields[field] = raw;
      }
      continue;
    }

    switch (arg) {
      case '--secret':
        options.secret = next();
        break;
      case '--internal-token':
        options.internalToken = next();
        break;
      case '--template':
        options.template = next();
        break;
      case '--url':
        options.baseUrl = next().replace(/\/+$/, '');
        break;
      case '--body':
        options.body = next();
        break;
      case '--body-file':
        options.bodyFile = next();
        break;
      case '--verify':
        options.mode = 'verify';
        break;
      case '--self-test':
        options.mode = 'self-test';
        break;
      case '--curl':
        options.curl = true;
        break;
      case '--pretty':
        options.pretty = true;
        break;
      case '--strict-window':
        options.strictWindow = true;
        break;
      case '--help':
      case '-h':
        options.help = true;
        break;
      default:
        throw new UsageError(`未知参数：${arg}`);
    }
  }

  return options;
}

function usage() {
  return [
    '实名回调签名 / 独立校验（ACC POST /acc/realname/callback）',
    '',
    '  node perf/sign-callback.mjs [--biz-id ..] [--open-id ..] [--name ..] [--id-no ..]',
    '                             [--pass true|false] [--timestamp <epoch秒>] [--nonce <8~64位>]',
    '                             [--secret ..] [--internal-token ..] [--template ..]',
    '                             [--pretty | --curl [--url <基址>]]',
    '  node perf/sign-callback.mjs --verify (--body-file <path> | --body <json> | stdin)',
    '                             [--secret ..] [--strict-window]',
    '  node perf/sign-callback.mjs --self-test',
    '',
    `规范化串：bizId|openId|name|idNo|pass|timestamp|nonce；HMAC-SHA256 小写十六进制，`,
    `timestamp 窗口 ±${TIMESTAMP_WINDOW_SECONDS}s，nonce ${NONCE_MIN_LENGTH}~${NONCE_MAX_LENGTH} 位。`,
    '密钥默认取 env ACC_CALLBACK_SECRET，否则 acc-callback-test-secret（AccProperties 默认值）。',
  ].join('\n');
}

function readVerifyBody(options) {
  if (options.body !== undefined) {
    return stripBom(options.body);
  }
  if (options.bodyFile !== undefined) {
    const target = isAbsolute(options.bodyFile)
      ? options.bodyFile
      : resolve(process.cwd(), options.bodyFile);
    try {
      return decodeText(readFileSync(target));
    } catch (error) {
      throw new UsageError(`读取报文失败：${target}（${error.message}）`);
    }
  }
  if (!process.stdin.isTTY) {
    return decodeText(readFileSync(0));
  }
  throw new UsageError('--verify 需要 --body-file、--body 或 stdin');
}

function buildCurl(options, body) {
  const payload = JSON.stringify(body);
  const quoted = payload.replace(/'/g, "'\\''");
  return [
    `curl -sS -X POST '${options.baseUrl}${CALLBACK_PATH}' \\`,
    `  -H 'Content-Type: application/json; charset=utf-8' \\`,
    `  -H '${INTERNAL_TOKEN_HEADER}: ${options.internalToken}' \\`,
    `  --data-raw '${quoted}'`,
  ].join('\n');
}

function runSign(options) {
  const fields = {
    bizId: options.fields.bizId ?? 'rz_1001',
    openId: options.fields.openId ?? 'openid-1',
    name: options.fields.name ?? '张三丰',
    idNo: options.fields.idNo ?? '130123199001011234',
    pass: options.fields.pass ?? true,
    timestamp: options.fields.timestamp ?? Math.floor(Date.now() / 1000),
    nonce: options.fields.nonce ?? randomNonce(),
  };
  const nonceProblem = nonceLengthProblem(fields.nonce);
  if (nonceProblem) {
    throw new UsageError(nonceProblem);
  }
  const template = readTemplate(options.template);
  const { body } = buildCallbackBody(template, fields, options.secret);
  if (options.curl) {
    console.log(buildCurl(options, body));
    return;
  }
  console.log(options.pretty ? JSON.stringify(body, null, 2) : JSON.stringify(body));
}

function runVerify(options) {
  const raw = readVerifyBody(options);
  let body;
  try {
    body = JSON.parse(raw);
  } catch (error) {
    console.error(`result: INVALID\n问题: 报文不是合法 JSON（${error.message}）`);
    return 1;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const verdict = verifyCallbackBody(body, options.secret, { nowSeconds });
  const windowOk = verdict.windowOk;
  const signatureOk = verdict.signatureOk;
  const failed =
    verdict.problems.length > 0 || (options.strictWindow && verdict.windowOk === false);

  console.log(`payload:    ${verdict.canonical ?? '<未能规范化>'}`);
  console.log(
    `signature:  ${signatureOk ? 'OK' : 'MISMATCH'}（HMAC-SHA256 / 小写十六进制，secret=${options.secret}）`,
  );
  if (verdict.expected) {
    console.log(`expected:   ${verdict.expected}`);
    console.log(`actual:     ${String(body?.sign ?? '').toLowerCase()}`);
  }
  if (verdict.ageSeconds !== null) {
    console.log(
      `timestamp:  ${body.timestamp}（age=${verdict.ageSeconds}s，` +
        `${windowOk ? `在 ±${TIMESTAMP_WINDOW_SECONDS}s 窗口内` : `超出 ±${TIMESTAMP_WINDOW_SECONDS}s 窗口`}）`,
    );
  }
  if (typeof body?.nonce === 'string') {
    console.log(`nonce:      ${body.nonce}（${body.nonce.length} 位，区间 ${NONCE_MIN_LENGTH}~${NONCE_MAX_LENGTH}）`);
  }
  if (verdict.problems.length > 0) {
    for (const problem of verdict.problems) {
      console.log(`problem:    ${problem}`);
    }
  }
  console.log(`result: ${failed ? 'INVALID' : 'VALID'}`);
  return failed ? 1 : 0;
}

/**
 * 固定向量自证：算法、编码、边界、模板、独立校验路径各一条。
 * 固定向量的期望值由 Java 实现（`HmacSignatureVerifier#sign`）交叉核对，见 EVIDENCE。
 */
function runSelfTest() {
  const checks = [];
  const check = (name, fn) => {
    try {
      fn();
      checks.push({ name, ok: true });
    } catch (error) {
      checks.push({ name, ok: false, detail: error.message });
    }
  };
  const eq = (actual, expected, label = '值') => {
    if (actual !== expected) {
      throw new Error(`${label}不一致：期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
    }
  };
  const throws = (fn, label) => {
    try {
      fn();
    } catch {
      return;
    }
    throw new Error(`${label}应当报错但没有`);
  };
  const ok = (condition, label) => {
    if (!condition) {
      throw new Error(label);
    }
  };

  const SECRET = DEFAULT_SECRET;
  const FIXED_FIELDS = {
    bizId: 'rz_1001',
    openId: 'openid-1',
    name: '张三丰',
    idNo: '130123199001011234',
    pass: true,
    timestamp: 1767225600,
    nonce: 'nonce1234',
  };
  const FIXED_CANONICAL = 'rz_1001|openid-1|张三丰|130123199001011234|true|1767225600|nonce1234';
  // 由 ACC 的 HmacSignatureVerifier（Java）对同一条规范化串签出，Node 侧必须逐字相同。
  const FIXED_SIGN = '9691ed4533af761536d3d8c29b068a89bbff92478d7af533cfdcc481f56ca4f1';

  check('规范化串 = bizId|openId|name|idNo|pass|timestamp|nonce', () => {
    eq(canonicalPayload(FIXED_FIELDS), FIXED_CANONICAL);
  });

  check('HMAC-SHA256 固定向量 = Java HmacSignatureVerifier 输出', () => {
    eq(signPayload(SECRET, FIXED_CANONICAL), FIXED_SIGN);
    ok(/^[0-9a-f]{64}$/.test(FIXED_SIGN), '签名必须是 64 位小写十六进制');
  });

  check('signPayload 输出小写十六进制 64 位且可复现', () => {
    const signed = signPayload(SECRET, 'hello');
    ok(/^[0-9a-f]{64}$/.test(signed), 'sign("hello") 不是小写 64 位十六进制');
    eq(signed, signPayload(SECRET, 'hello'));
  });

  check('校验器接受固定向量', () => {
    const verdict = verifyCallbackBody(
      { ...FIXED_FIELDS, sign: FIXED_SIGN },
      SECRET,
      { nowSeconds: FIXED_FIELDS.timestamp },
    );
    eq(verdict.problems.join('；'), '', '固定向量不应有问题');
    ok(verdict.signatureOk, '固定向量验签失败');
    ok(verdict.windowOk, '固定向量应在时间戳窗口内');
  });

  check('类型归一化：pass 字符串与 timestamp 数字串按 Jackson 口径接受', () => {
    eq(normalizePass('true'), true, 'pass="true"');
    eq(normalizePass(' FALSE '), false, 'pass=" FALSE "');
    eq(normalizeTimestamp('1767225600'), 1767225600, 'timestamp="1767225600"');
    throws(() => normalizePass('maybe'), 'pass="maybe" 应拒绝');
    throws(() => normalizeTimestamp(1.5), 'timestamp=1.5 应拒绝');
  });

  check('篡改 payload（pass 改 false）→ 签名不匹配', () => {
    const verdict = verifyCallbackBody(
      { ...FIXED_FIELDS, pass: false, sign: FIXED_SIGN },
      SECRET,
      { nowSeconds: FIXED_FIELDS.timestamp },
    );
    ok(!verdict.signatureOk, '篡改后仍被判为有效');
  });

  check('错误密钥 → 签名不匹配', () => {
    const wrong = signPayload('wrong-secret', FIXED_CANONICAL);
    const verdict = verifyCallbackBody(
      { ...FIXED_FIELDS, sign: wrong },
      SECRET,
      { nowSeconds: FIXED_FIELDS.timestamp },
    );
    ok(!verdict.signatureOk, '错误密钥仍被判为有效');
  });

  check('大写十六进制签名按字节比对通过（HexFormat 口径）', () => {
    const verdict = verifyCallbackBody(
      { ...FIXED_FIELDS, sign: FIXED_SIGN.toUpperCase() },
      SECRET,
      { nowSeconds: FIXED_FIELDS.timestamp },
    );
    ok(verdict.signatureOk, '大写签名应被接受');
  });

  check('nonce 边界：7/65 拒绝，8/9/63/64 通过', () => {
    ok(nonceLengthProblem('a'.repeat(7)) !== null, '7 位 nonce 应拒绝');
    eq(nonceLengthProblem('a'.repeat(8)), null, '8 位 nonce 应通过');
    eq(nonceLengthProblem('a'.repeat(9)), null, '9 位 nonce 应通过');
    eq(nonceLengthProblem('a'.repeat(63)), null, '63 位 nonce 应通过');
    eq(nonceLengthProblem('a'.repeat(64)), null, '64 位 nonce 应通过');
    ok(nonceLengthProblem('a'.repeat(65)) !== null, '65 位 nonce 应拒绝');
  });

  check('默认 nonce 为 8~64 位且每次不同', () => {
    const first = randomNonce();
    const second = randomNonce();
    eq(nonceLengthProblem(first), null, '默认 nonce 长度不合法');
    ok(first !== second, '两次生成的 nonce 相同');
    ok(/^[0-9a-f]+$/.test(first), '默认 nonce 不是十六进制');
  });

  check('时间戳窗口 ±300s：300 通过、301 拒绝（两侧）', () => {
    const now = 1767225600;
    ok(isWithinTimestampWindow(now - 300, now), 'now-300 应通过');
    ok(isWithinTimestampWindow(now + 300, now), 'now+300 应通过');
    ok(!isWithinTimestampWindow(now - 301, now), 'now-301 应拒绝');
    ok(!isWithinTimestampWindow(now + 301, now), 'now+301 应拒绝');
  });

  check('报文模板字段与契约一致（8 个；键序不参与签名）', () => {
    const template = readTemplate(DEFAULT_TEMPLATE);
    const expectedFields = [...CONTRACT_FIELDS].sort();
    eq(Object.keys(template).sort().join(','), expectedFields.join(','), '模板字段集合');
    for (const field of OPENAPI_REQUIRED_FIELDS) {
      ok(field in template, `模板缺少 openapi required 字段 ${field}`);
    }
    for (const field of ['timestamp', 'nonce']) {
      ok(field in template, `模板缺少实现必需字段 ${field}`);
    }
  });

  const template = readTemplate(DEFAULT_TEMPLATE);

  check('模板渲染：pass/timestamp 保留类型，无残留下划线占位符', () => {
    const { body } = buildCallbackBody(template, FIXED_FIELDS, SECRET);
    eq(typeof body.pass, 'boolean', 'pass 类型');
    eq(typeof body.timestamp, 'number', 'timestamp 类型');
    eq(body.sign, FIXED_SIGN);
    eq(Object.keys(body).length, CONTRACT_FIELDS.length);
    ok(!JSON.stringify(body).includes('${'), '渲染结果仍有未替换的占位符');
  });

  check('签名 → 报文 → 独立校验 闭环成立', () => {
    const { body } = buildCallbackBody(template, { ...FIXED_FIELDS, nonce: randomNonce() }, SECRET);
    const parsed = JSON.parse(JSON.stringify(body));
    const verdict = verifyCallbackBody(parsed, SECRET, { nowSeconds: parsed.timestamp });
    ok(verdict.signatureOk, '闭环验签失败');
    eq(verdict.problems.join('；'), '', '闭环校验不应有问题');
  });

  check('独立验签（--verify 路径）与签名路径的 HMAC 一致（两段实现交叉验证）', () => {
    const { body } = buildCallbackBody(template, { ...FIXED_FIELDS, nonce: randomNonce() }, SECRET);
    const independent = independentVerify(body, SECRET);
    const viaSignPath = signPayload(SECRET, canonicalPayload(body));
    eq(independent.expectedHex, viaSignPath, '两条实现的 HMAC');
    ok(independent.ok, '独立验签应通过');
  });

  check('规范化串顺序被打乱 → 独立验签拒绝（顺序敏感）', () => {
    const { body } = buildCallbackBody(template, FIXED_FIELDS, SECRET);
    const shuffled = [body.nonce, body.timestamp, body.pass, body.idNo, body.name, body.openId, body.bizId].join('|');
    const wrongSign = createHmac('sha256', SECRET).update(shuffled, 'utf8').digest('hex');
    const verdict = verifyCallbackBody(
      { ...body, sign: wrongSign },
      SECRET,
      { nowSeconds: FIXED_FIELDS.timestamp },
    );
    ok(!verdict.signatureOk, '乱序签名仍被接受');
    ok(verdict.problems.some((p) => p.includes('签名不匹配')), '应报告签名不匹配');
  });

  check('缺少 sign / nonce 时结构校验能指出问题', () => {
    const { body } = buildCallbackBody(template, FIXED_FIELDS, SECRET);
    const withoutSign = { ...body };
    delete withoutSign.sign;
    ok(structuralProblems(withoutSign).some((p) => p.includes('sign')), '应指出 sign 缺失');
    const shortNonce = { ...body, nonce: 'short' };
    ok(structuralProblems(shortNonce).some((p) => p.includes('nonce')), '应指出 nonce 长度');
  });

  for (const item of checks) {
    console.log(`[self-test] ${item.ok ? 'PASS' : 'FAIL'}  ${item.name}${item.ok ? '' : `  -> ${item.detail}`}`);
  }
  const failed = checks.filter((item) => !item.ok);
  if (failed.length > 0) {
    console.error(`SELFTEST FAILED (${failed.length}/${checks.length} checks failed)`);
    return 1;
  }
  console.log(`SELFTEST OK (${checks.length} checks)`);
  return 0;
}

function main(argv) {
  let options;
  try {
    options = parseArgs(argv);
  } catch (error) {
    console.error(error.message);
    console.error('');
    console.error(usage());
    return 2;
  }

  if (options.help) {
    console.log(usage());
    return 0;
  }

  if (options.mode === 'self-test') {
    return runSelfTest();
  }
  if (options.mode === 'verify') {
    return runVerify(options);
  }

  try {
    runSign(options);
    return 0;
  } catch (error) {
    if (error instanceof UsageError) {
      console.error(`错误：${error.message}`);
      return 2;
    }
    console.error(error.stack ?? String(error));
    return 2;
  }
}

process.exitCode = main(process.argv.slice(2));