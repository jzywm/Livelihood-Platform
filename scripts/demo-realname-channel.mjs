#!/usr/bin/env node
/**
 * 演示用实名通道替身（仅本地演示、非生产）。
 *
 * ⚠️ 这不是真实第三方实名：只用于「可演示的注册」，
 *    在本地模拟 ACC 注册流程依赖的实名通道，不得部署到生产或任何共享环境。
 *
 * 实现的通道契约（与 services/acc/.../RealnameChannelGateway.java 对齐）：
 *   POST /realname/authorize           受理 {bizId, mobile, role}，返回 200 后异步回传 ACC 回调
 *   GET  /realname/result/{bizId}      回查 {openId, name, idNo, pass}（供 queryResult）
 *   GET  /health                       探活
 *
 * 回调契约（与 RealnameController#callback / RealnameCallbackFlow 对齐）：
 *   端点 POST {ACC_BASE_URL}/acc/realname/callback
 *   头   X-Internal-Token: ${ACC_INTERNAL_TOKEN}
 *   体   {bizId, openId, name, idNo, pass, timestamp, nonce, sign}
 *   签名 规范化串 bizId|openId|name|idNo|pass|timestamp|nonce（pass 为 Java Boolean.toString 小写）
 *        HMAC-SHA256(secret=${ACC_CALLBACK_SECRET})，小写十六进制
 *   校验 timestamp 为 epoch 秒（ACC 窗口 ±300s）、nonce 长度 8~64
 * 口径来源：perf/sign-callback.mjs、RealnameCallbackFlow、RealnameController。
 *
 * 环境变量：
 *   PORT                  监听端口，默认 9999（ACC acc.channel.realname-base-url 缺省 http://localhost:9999）
 *   HOST                  监听地址，默认 127.0.0.1（容器内由编排注入 0.0.0.0）
 *   ACC_BASE_URL          ACC 基址（不含 /acc 前缀），默认 http://127.0.0.1:8080
 *   ACC_INTERNAL_TOKEN    内部调用令牌（必填，不打印）
 *   ACC_CALLBACK_SECRET   回调签名密钥（必填，不打印）
 *
 * 零依赖：仅用 Node 内置模块（http、crypto、fetch）。
 *
 * 用法：node scripts/demo-realname-channel.mjs
 */
import http from 'node:http'
import { createHmac, randomBytes } from 'node:crypto'

const DEMO_ONLY_NOTE = '仅本地演示、非生产（非真实第三方实名）'

/** Java 侧 RealnameCallbackFlow 的时间戳窗口（秒）与 nonce 长度边界。 */
const TIMESTAMP_WINDOW_SECONDS = 300
const NONCE_MIN_LENGTH = 8
const NONCE_MAX_LENGTH = 64

/** 回调重试：先等注册事务提交，再按 700ms 间隔重试，最多 20 次（约 14 秒）。 */
const CALLBACK_FIRST_DELAY_MS = 400
const CALLBACK_RETRY_INTERVAL_MS = 700
const CALLBACK_MAX_ATTEMPTS = 20
const CALLBACK_REQUEST_TIMEOUT_MS = 5000

const PORT = Number(process.env.PORT || 9999)
const HOST = process.env.HOST || '127.0.0.1'
const ACC_BASE_URL = String(process.env.ACC_BASE_URL || 'http://127.0.0.1:8080').replace(/\/+$/, '')
const INTERNAL_TOKEN = process.env.ACC_INTERNAL_TOKEN || ''
const CALLBACK_SECRET = process.env.ACC_CALLBACK_SECRET || ''

const log = (...args) => console.log(`[demo-realname-channel] ${new Date().toISOString()}`, ...args)

if (!Number.isInteger(PORT) || PORT <= 0 || PORT > 65535) {
  console.error('[demo-realname-channel] PORT 非法：', process.env.PORT)
  process.exit(1)
}
if (!INTERNAL_TOKEN || !CALLBACK_SECRET) {
  console.error(
    '[demo-realname-channel] 缺少环境变量 ACC_INTERNAL_TOKEN / ACC_CALLBACK_SECRET（本脚本不打印密钥值）。',
  )
  process.exit(1)
}

/** bizId -> 演示单（仅内存，重启即清空；仅本地演示用）。 */
const intents = new Map()

/** 日志脱敏：手机号只保留前 3 后 4。 */
function maskMobile(mobile) {
  const text = String(mobile || '')
  return text.replace(/^(\d{3})\d{4}(\d{4})$/, '$1****$2')
}

/** 由 bizId 派生的 18 位演示证件号（GB 11643 校验位正确；非法仅供演示）。 */
function demoIdNoOf(bizId) {
  const digest = createHmac('sha256', 'demo-realname-idno').update(String(bizId)).digest('hex')
  const seq = String((parseInt(digest.slice(0, 6), 16) % 999) + 1).padStart(3, '0')
  const body = `11010119900101${seq}`
  const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2]
  const checkChars = ['1', '0', 'X', '9', '8', '7', '6', '5', '4', '3', '2']
  let sum = 0
  for (let i = 0; i < 17; i += 1) sum += Number(body[i]) * weights[i]
  return body + checkChars[sum % 11]
}

/** 演示单的确定性字段：同一 bizId 恒得同一 openId/name/idNo（openId ≤ 64 且唯一）。 */
function demoIdentityOf(bizId) {
  return {
    openId: `demo_open_${bizId}`,
    name: '演示用户',
    idNo: demoIdNoOf(bizId),
  }
}

function signCallback(payload, secret) {
  return createHmac('sha256', secret).update(payload, 'utf8').digest('hex')
}

/** 回调报文：每次重试都取当前时间戳与新 nonce，重新签名。 */
function buildCallbackBody(intent) {
  const timestamp = Math.floor(Date.now() / 1000)
  const nonce = randomBytes(16).toString('hex')
  const pass = true
  const canonical = [
    intent.bizId,
    intent.openId,
    intent.name,
    intent.idNo,
    String(pass),
    String(timestamp),
    nonce,
  ].join('|')
  return {
    bizId: intent.bizId,
    openId: intent.openId,
    name: intent.name,
    idNo: intent.idNo,
    pass,
    timestamp,
    nonce,
    sign: signCallback(canonical, CALLBACK_SECRET),
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * 异步向 ACC 回传实名结果（带重试）。只记录状态与响应码，不打印令牌/密钥/签名。
 * 成功标准：HTTP 2xx 且响应 Envelope.code === 0。
 */
async function deliverCallback(intent) {
  if (intent.callbackState === 'ACCEPTED') return
  intent.callbackState = 'PENDING'
  const url = `${ACC_BASE_URL}/acc/realname/callback`
  for (let attempt = 1; attempt <= CALLBACK_MAX_ATTEMPTS; attempt += 1) {
    const body = buildCallbackBody(intent)
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Token': INTERNAL_TOKEN,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(CALLBACK_REQUEST_TIMEOUT_MS),
      })
      const text = await response.text()
      let envelope = null
      try {
        envelope = JSON.parse(text)
      } catch {
        envelope = null
      }
      if (response.ok && envelope && envelope.code === 0) {
        const data = envelope.data || {}
        intent.callbackState = 'ACCEPTED'
        intent.callbackAt = new Date().toISOString()
        intent.callbackResult = {
          status: data.status ?? null,
          accountId: data.accountId ?? null,
        }
        log(
          `回调已受理 bizId=${intent.bizId} 第 ${attempt} 次尝试 status=${data.status ?? '-'} accountId=${data.accountId ?? '-'}`,
        )
        return
      }
      intent.lastCallbackError = `HTTP ${response.status} code=${envelope?.code ?? '-'} message=${envelope?.message ?? '-'}`
      log(
        `回调未受理 bizId=${intent.bizId} 第 ${attempt} 次尝试 ${intent.lastCallbackError}，稍后重试`,
      )
    } catch (error) {
      intent.lastCallbackError = `请求异常：${error?.name || 'Error'} ${error?.message || ''}`.trim()
      log(
        `回调请求异常 bizId=${intent.bizId} 第 ${attempt} 次尝试 ${error?.name || 'Error'}，稍后重试`,
      )
    }
    if (attempt < CALLBACK_MAX_ATTEMPTS) await sleep(CALLBACK_RETRY_INTERVAL_MS)
  }
  intent.callbackState = 'FAILED'
  log(`回调重试耗尽 bizId=${intent.bizId}，最后错误：${intent.lastCallbackError}`)
}

/** 首次回传延后一小会儿，避开「注册事务尚未提交」的窗口。 */
function scheduleCallback(intent) {
  if (intent.callbackState === 'PENDING' || intent.callbackState === 'ACCEPTED') return
  intent.callbackState = 'SCHEDULED'
  setTimeout(() => {
    deliverCallback(intent).catch((error) => {
      intent.callbackState = 'FAILED'
      intent.lastCallbackError = String(error?.message || error)
      log(`回调调度异常 bizId=${intent.bizId}：${intent.lastCallbackError}`)
    })
  }, CALLBACK_FIRST_DELAY_MS)
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
  })
  res.end(payload)
}

function readJsonBody(req, limitBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limitBytes) {
        reject(Object.assign(new Error('请求体过大'), { statusCode: 413 }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (size === 0) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(Object.assign(new Error('请求体不是合法 JSON'), { statusCode: 400 }))
      }
    })
    req.on('error', reject)
  })
}

/** 受理实名授权：缺失 bizId → 400；同 bizId 幂等（已受理直接返回 200）。 */
async function handleAuthorize(req, res) {
  let body
  try {
    body = await readJsonBody(req)
  } catch (error) {
    sendJson(res, error.statusCode || 400, { code: error.statusCode || 400, message: error.message })
    return
  }
  const bizId = typeof body?.bizId === 'string' ? body.bizId.trim() : ''
  if (!bizId) {
    sendJson(res, 400, { code: 400, message: 'bizId 缺失' })
    return
  }
  if (bizId.length > 32) {
    sendJson(res, 400, { code: 400, message: 'bizId 超过 32 字符（realname_record.biz_id 列约束）' })
    return
  }
  let intent = intents.get(bizId)
  if (!intent) {
    const identity = demoIdentityOf(bizId)
    intent = {
      bizId,
      mobile: typeof body.mobile === 'string' ? body.mobile : '',
      role: typeof body.role === 'string' ? body.role : '',
      ...identity,
      acceptedAt: new Date().toISOString(),
      callbackState: 'NONE',
      callbackResult: null,
      lastCallbackError: null,
    }
    intents.set(bizId, intent)
    log(
      `已受理实名授权 bizId=${bizId} mobile=${maskMobile(intent.mobile)} role=${intent.role || '-'}（${DEMO_ONLY_NOTE}）`,
    )
    scheduleCallback(intent)
  } else {
    log(`重复受理 bizId=${bizId}，按幂等请求处理`)
    if (intent.callbackState === 'FAILED') scheduleCallback(intent)
  }
  sendJson(res, 200, {
    bizId,
    status: 'ACCEPTED',
    demoOnly: true,
    callbackState: intent.callbackState,
  })
}

function handleResult(res, bizId) {
  const intent = intents.get(bizId)
  if (!intent) {
    sendJson(res, 404, { code: 404, message: '演示单不存在', demoOnly: true })
    return
  }
  sendJson(res, 200, {
    bizId: intent.bizId,
    openId: intent.openId,
    name: intent.name,
    idNo: intent.idNo,
    // 回调未被 ACC 受理前按「未通过」返回，避免回查口径比回调更乐观。
    pass: intent.callbackState === 'ACCEPTED',
    callbackState: intent.callbackState,
    callbackResult: intent.callbackResult,
    demoOnly: true,
  })
}

const server = http.createServer((req, res) => {
  const method = req.method || 'GET'
  const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`)
  const pathname = url.pathname.replace(/\/+$/, '') || '/'

  if (method === 'GET' && pathname === '/health') {
    sendJson(res, 200, { status: 'UP', service: 'realname-demo', demoOnly: true })
    return
  }
  if (method === 'POST' && pathname === '/realname/authorize') {
    handleAuthorize(req, res).catch((error) => {
      log(`受理异常：${error?.message || error}`)
      if (!res.headersSent) sendJson(res, 500, { code: 500, message: '受理失败' })
    })
    return
  }
  if (method === 'GET' && pathname.startsWith('/realname/result/')) {
    let bizId = ''
    try {
      bizId = decodeURIComponent(pathname.slice('/realname/result/'.length))
    } catch {
      bizId = ''
    }
    if (!bizId) {
      sendJson(res, 400, { code: 400, message: 'bizId 缺失' })
      return
    }
    handleResult(res, bizId)
    return
  }
  sendJson(res, 404, { code: 404, message: 'not found', demoOnly: true })
})

server.on('error', (error) => {
  console.error(`[demo-realname-channel] 监听失败：${error?.message || error}`)
  process.exit(1)
})

server.listen(PORT, HOST, () => {
  log('==============================================================')
  log(`演示实名通道替身已启动：http://${HOST}:${PORT}  （${DEMO_ONLY_NOTE}）`)
  log(`回调目标：${ACC_BASE_URL}/acc/realname/callback`)
  log(`令牌与签名密钥：${INTERNAL_TOKEN ? '已注入' : '缺失'} / ${CALLBACK_SECRET ? '已注入' : '缺失'}（不打印值）`)
  log(`时间戳窗口 ${TIMESTAMP_WINDOW_SECONDS}s，nonce 长度 ${NONCE_MIN_LENGTH}~${NONCE_MAX_LENGTH}`)
  log('==============================================================')
})

function shutdown(signal) {
  log(`收到 ${signal}，关闭演示实名通道替身 ...`)
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 2000).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
