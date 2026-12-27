// W163 tasks 1.3：宿主环境 1005 账号 PC 登录链（/acc/captcha → /acc/captcha/verify → /acc/auth/login → /acc/me）
// 不修改任何业务代码/配置，不使用 /acc/captcha/test-answer；验证码由执行 Bot 读取 PNG 的 ASCII 位图后手工传入。
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const ROOT = process.cwd()
const EVID = path.join(ROOT, 'docs/qa/merchant-item-chain-20261221/01-data')
const TMP = path.join(ROOT, '.tmp/w163')
const BASE = 'http://127.0.0.1:8081/api/v1'
const MOBILE = '13800005555'
const STATE_FILE = path.join(TMP, 'login-state.json')
const CAPTCHA_IMAGE = path.join(EVID, 'captcha-1005.png')

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const now = () => new Date().toISOString()

const TOKEN_KEYS = /^(access.?token|refresh.?token|verify.?token|token|captcha.?token|authorization|password|passwd|secret|api.?key|session.?key|cookie|set-cookie)$/i

function redactValue(value, key = '') {
  if (Array.isArray(value)) return value.map((v) => redactValue(v))
  if (value && typeof value === 'object') {
    const out = {}
    for (const [k, v] of Object.entries(value)) out[k] = redactValue(v, k)
    return out
  }
  if (typeof value === 'string') {
    if (TOKEN_KEYS.test(key)) return `[REDACTED:length=${value.length}]`
    if (/image$/i.test(key) && value.startsWith('data:image/')) {
      return `[IMAGE:dataUrl;length=${value.length};sha256=${sha256(Buffer.from(value.split(',')[1], 'base64'))}]`
    }
    return value
      .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED]')
      .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[JWT REDACTED]')
      .replace(/("?(?:accessToken|refreshToken|access_token|refresh_token|verifyToken|captchaToken|token|password|secret)"?\s*[:=]\s*"?)[^"\s,}]+/gi, '$1[REDACTED]')
  }
  return value
}

const redactHeaders = (headers) => {
  const out = {}
  for (const [k, v] of Object.entries(headers)) {
    out[k] = TOKEN_KEYS.test(k) ? `[REDACTED:length=${String(v).length}]` : redactValue(String(v), k)
  }
  return out
}

async function call(seq, method, pathName, { body, headers = {} } = {}) {
  const url = `${BASE}${pathName}`
  const startedAt = now()
  const t0 = Date.now()
  const reqHeaders = { accept: 'application/json', ...headers }
  if (body !== undefined) reqHeaders['content-type'] = 'application/json'
  const res = await fetch(url, {
    method,
    headers: reqHeaders,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
    signal: AbortSignal.timeout(20000),
  })
  const durationMs = Date.now() - t0
  const rawText = await res.text()
  const responseHeaders = {}
  res.headers.forEach((value, key) => { responseHeaders[key] = value })
  let json = null
  try { json = JSON.parse(rawText) } catch {}
  const rec = {
    seq,
    method,
    url,
    startedAt,
    durationMs,
    requestHeaders: redactHeaders(reqHeaders),
    requestBody: redactValue(body ?? null),
    status: res.status,
    responseHeaders: redactHeaders(responseHeaders),
    responseBody: redactValue(json ?? rawText),
  }
  return { rec, json, rawText, res }
}

function writeLog(actions, summary) {
  const lines = []
  const starts = []
  lines.push('# W163 tasks 1.3 · 1005 账号 PC 登录链请求日志（token / password / cookie 已脱敏；captcha 为图形验证码答案，非密钥）')
  lines.push(`# base=${BASE} mobile=${MOBILE} account=acc_1005 generatedAt=${summary.generatedAt}`)
  lines.push('')
  for (const a of actions) {
    // 按拼接后的物理行计数；responseBody 为多行 JSON 字符串，不能用数组条数代替
    starts.push(lines.join('\n').split('\n').length + 1)
    lines.push(`===== [${a.seq}] ${a.method} ${a.url} =====`)
    lines.push(`time: ${a.startedAt}  durationMs: ${a.durationMs}`)
    lines.push(`requestHeaders: ${JSON.stringify(a.requestHeaders)}`)
    lines.push(`requestBody: ${JSON.stringify(a.requestBody)}`)
    lines.push(`HTTP ${a.status}  responseHeaders: ${JSON.stringify(a.responseHeaders)}`)
    lines.push('responseBody(redacted):')
    lines.push(JSON.stringify(a.responseBody, null, 2))
    lines.push('')
  }
  const base = {}
  lines.push('===== summary =====')
  for (let i = 0; i < actions.length; i++) {
    const a = actions[i]
    base[`request${i + 1}StartLine`] = starts[i]
    lines.push(`request${i + 1}: startLine=${starts[i]} method=${a.method} path=${new URL(a.url).pathname} httpStatus=${a.status} code=${a.responseBody && a.responseBody.code}`)
  }
  lines.push(`requestCount=${actions.length}`)
  for (const [k, v] of Object.entries(summary)) {
    if (typeof v !== 'object' || v === null) lines.push(`${k}=${v}`)
  }
  fs.writeFileSync(path.join(EVID, 'login-chain.log'), lines.join('\n') + '\n')
  const lineCount = lines.join('\n').split('\n').length
  return { base, lineCount }
}

function prettySummary(actions, checks) {
  const summary = {
    task: 'W163 tasks 1.3：1005 账号（演示账号）PC 登录链',
    generatedAt: now(),
    baseUrl: BASE,
    mobile: MOBILE,
    expectedAccountId: 'acc_1005',
    accountType: '演示账号（account_id=1005，MERCHANT/REALNAMED/ACTIVE）',
    requestCount: actions.length,
    requests: actions.map((a) => ({
      seq: a.seq,
      method: a.method,
      url: a.url,
      httpStatus: a.status,
      code: a.responseBody && typeof a.responseBody === 'object' ? a.responseBody.code : null,
      message: a.responseBody && typeof a.responseBody === 'object' ? a.responseBody.message : null,
      durationMs: a.durationMs,
    })),
    checks,
    testAnswerCalls: 0,
    note: '验证码由执行 Bot 将 PNG 转 ASCII 位图后目视转写并手工传入；verify 返回的 verifyToken 作为 login 的 captchaToken；accessToken 仅用于随后的 /acc/me，日志中均已脱敏。',
  }
  return summary
}

async function fetchCaptcha() {
  let lastError = null
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const { rec, json } = await call(1, 'GET', '/acc/captcha?type=IMAGE', {
        headers: { origin: 'http://127.0.0.1:5173', referer: 'http://127.0.0.1:5173/' },
      })
      if (rec.status === 200 && json && json.code === 0 && json.data && json.data.type === 'IMAGE') {
        const dataUrl = json.data.image
        if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/png;base64,')) {
          throw new Error('captcha response image is not PNG data URL')
        }
        const buf = Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64')
        fs.writeFileSync(CAPTCHA_IMAGE, buf)
        const imageSha = sha256(buf)
        const state = {
          fetchedAt: now(),
          captchaId: json.data.captchaId,
          expireAt: json.data.expireAt,
          imageSha256: imageSha,
          imageFile: CAPTCHA_IMAGE,
          captchaRecord: rec,
          attempts: attempt,
        }
        fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2))
        fs.writeFileSync(path.join(EVID, 'captcha-response.json'), JSON.stringify({
          generatedAt: now(),
          request: rec,
          captchaId: json.data.captchaId,
          expireAt: json.data.expireAt,
          imageFile: 'captcha-1005.png',
          imageSha256: imageSha,
          imageBytes: buf.length,
          testAnswerCalls: 0,
        }, null, 2) + '\n')
        return rec.status
      }
      lastError = new Error(`captcha HTTP ${rec.status} code=${json && json.code} message=${json && json.message}`)
    } catch (e) {
      lastError = e
    }
    if (attempt < 3) await sleep(1000)
  }
  throw lastError ?? new Error('captcha failed')
}

async function submit(code) {
  if (!/^[0-9A-Za-z]{4}$/.test(code)) throw new Error('captcha code must be 4 chars')
  const state = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'))
  const imageBuf = fs.readFileSync(state.imageFile)
  if (sha256(imageBuf) !== state.imageSha256) throw new Error('captcha image changed since fetch')
  const actions = [state.captchaRecord]

  const verifyCall = await call(2, 'POST', '/acc/captcha/verify', {
    body: { captchaId: state.captchaId, code },
    headers: { origin: 'http://127.0.0.1:5173', referer: 'http://127.0.0.1:5173/' },
  })
  actions.push(verifyCall.rec)
  const verifyJson = verifyCall.json
  const verifyToken = verifyJson?.data?.verifyToken
  const verifyOk = verifyCall.rec.status === 200 && verifyJson?.code === 0 && verifyJson?.data?.success === true && typeof verifyToken === 'string' && verifyToken.length > 0

  const loginCall = await call(3, 'POST', '/acc/auth/login', {
    body: { mobile: MOBILE, captchaToken: verifyToken ?? '' },
    headers: { origin: 'http://127.0.0.1:5173', referer: 'http://127.0.0.1:5173/' },
  })
  actions.push(loginCall.rec)
  const loginJson = loginCall.json
  const accessToken = loginJson?.data?.accessToken
  const loginOk = loginCall.rec.status === 200 && loginJson?.code === 0 && typeof accessToken === 'string' && accessToken.length > 0
    && loginJson?.data?.accountId === 'acc_1005' && loginJson?.data?.role === 'MERCHANT'

  const meCall = await call(4, 'GET', '/acc/me', {
    headers: { authorization: `Bearer ${accessToken ?? ''}`, origin: 'http://127.0.0.1:5173', referer: 'http://127.0.0.1:5173/' },
  })
  actions.push(meCall.rec)
  const meJson = meCall.json
  const meOk = meCall.rec.status === 200 && meJson?.code === 0 && meJson?.data?.accountId === 'acc_1005'
    && meJson?.data?.role === 'MERCHANT' && meJson?.data?.realNameStatus === 'REALNAMED' && meJson?.data?.walletStatus === 'ACTIVE'

  const checks = {
    captcha: { http200: state.captchaRecord.status === 200, code0: state.captchaRecord.responseBody?.code === 0, type: state.captchaRecord.responseBody?.data?.type, captchaId: state.captchaId, imageSha256: state.imageSha256 },
    verify: { http200: verifyCall.rec.status === 200, code0: verifyJson?.code === 0, dataSuccess: verifyJson?.data?.success === true, verifyTokenPresent: typeof verifyToken === 'string' && verifyToken.length > 0, verifyTokenLength: typeof verifyToken === 'string' ? verifyToken.length : 0 },
    login: { http200: loginCall.rec.status === 200, code0: loginJson?.code === 0, accountId: loginJson?.data?.accountId, role: loginJson?.data?.role, tokenType: loginJson?.data?.tokenType, mfa: loginJson?.data?.mfa, accessTokenPresent: typeof accessToken === 'string' && accessToken.length > 0, accessTokenLength: typeof accessToken === 'string' ? accessToken.length : 0, refreshCookiePresent: Boolean(loginCall.res.headers.get('set-cookie')) },
    me: { http200: meCall.rec.status === 200, code0: meJson?.code === 0, accountId: meJson?.data?.accountId, role: meJson?.data?.role, realNameStatus: meJson?.data?.realNameStatus, walletStatus: meJson?.data?.walletStatus },
    allPassed: Boolean(verifyOk && loginOk && meOk),
    testAnswerCalls: 0,
  }
  const summary = prettySummary(actions, checks)
  const { base, lineCount } = writeLog(actions, summary)
  summary.logFile = 'login-chain.log'
  summary.logLineCount = lineCount
  summary.logLineNumbers = base
  summary.generatedAt = now()
  fs.writeFileSync(path.join(EVID, 'login-chain.json'), JSON.stringify({ summary, actions }, null, 2) + '\n')
  fs.writeFileSync(path.join(EVID, 'login-summary.json'), JSON.stringify(summary, null, 2) + '\n')
  console.log(JSON.stringify(summary, null, 2))
  if (!checks.allPassed) {
    process.exitCode = 1
  }
}

const mode = process.argv[2]
if (mode === 'fetch') {
  const status = await fetchCaptcha()
  console.log(`captcha fetched HTTP ${status}; image saved; state=${STATE_FILE}`)
} else if (mode === 'submit') {
  await submit(process.argv[3] ?? '')
} else {
  console.error('usage: node login-walk.mjs fetch | submit <code>')
  process.exit(2)
}
