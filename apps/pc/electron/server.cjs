'use strict'

/**
 * 桌面端本地承载服务(openspec/changes/add-electron-desktop-packaging 任务 1.2、design 决策 1)。
 *
 * 为什么要有这一层
 *   渲染层是按「同源 http 页面」设计的:`apps/pc/src/App.tsx` 用 `BrowserRouter`(history 模式),
 *   会话 Cookie 是 `SameSite=Lax` 且 ACC 的 `OriginValidator` 只对**同源**直通放行。
 *   一旦用 `file://` 载入 dist,协议、Origin、Cookie 归属、接口基址四处同时坏掉。所以主进程
 *   自己起一个回环 http 服务:页面看到的 origin 与它发请求的 origin 完全相同,渲染层与后端
 *   校验逻辑零改动(设计与取舍见 change 的 design.md 决策 1)。
 *
 * 请求处理顺序(固定,不得调整 —— 任务 3.2 把它做成了机器检查)
 *   1. 命中接口前缀(默认 `/api/v1`)→ 反向代理到配置的网关;
 *   2. 命中 dist 下的静态文件 → 直接回文件;
 *   3. 其余一律回落到入口页 `index.html`(SPA 深链刷新不 404;未注册路由交给前端兜底页)。
 *   顺序颠倒的后果是「接口请求被回落成 200 的 index.html」,页面拿到 HTML 当 JSON 解析失败,
 *   表现成「所有接口都挂」且没有任何一行错误指向承载层。
 *
 * 反代的来源口径(与 `apps/pc/vite.config.ts:77` 的 dev 代理同语义,不得自行发明)
 *   - 显式把 `Host` 设为 `127.0.0.1:17321`:ACC 的 `AuthController#requestOrigin()` 在没有
 *     `X-Forwarded-Proto` / `X-Forwarded-Host` 时取 `Scheme + ServerName + ServerPort`,
 *     也就是 Java 侧看到的 Host。Host 与页面 origin 一致,`OriginValidator` 的同源直通分支才命中。
 *   - **不注入** `X-Forwarded-Proto` / `X-Forwarded-Host`(并清掉页面可能带来的转发头):
 *     否则 origin 会被算成别的东西,refresh/logout 被判跨源 401。
 *   - 方法、请求体、响应状态码与响应头原样回传,不做路径改写。
 *
 * 本文件不 require('electron'),纯 node 可跑,供任务 3.2 的自动化检查直接实例化。
 */

const fs = require('node:fs')
const http = require('node:http')
const https = require('node:https')
const path = require('node:path')

/** 承载监听地址:回环,不对外 */
const DESKTOP_HOST = '127.0.0.1'

/**
 * 承载端口固定 17321(design 决策 2)。
 * Cookie 与 localStorage 按 origin 归属,**端口一变即丢登录态**,所以这里不做「被占用就换端口」,
 * 被占用时由 main.cjs 弹可读提示并退出 —— 悄悄换端口比启动失败更难排查。
 */
const DESKTOP_PORT = 17321

/** 转发时对上游声明的 Host(与页面 origin 逐字一致) */
const CANONICAL_HOST_HEADER = `${DESKTOP_HOST}:${DESKTOP_PORT}`

/** 入口页文件名 */
const ENTRY_FILE_NAME = 'index.html'

/** 上游超时:超过即按 504 回给页面,而不是让请求永远挂着 */
const UPSTREAM_TIMEOUT_MS = 30000

/** 逐跳头:按 RFC 7230,代理必须剥掉,不能透传 */
const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
])

/** 客户端带来的转发来源头:一律剥掉,保证服务端只看到「页面 → 承载 → 上游」这一条来源 */
const FORWARDED_SOURCE_HEADERS = [
  'forwarded',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-port',
  'x-forwarded-proto',
  'x-real-ip',
]

/** 静态文件 MIME:只登记 dist 里真实会出现的类型(含构建产物 .map/.txt) */
const MIME_TYPES = {
  '.avif': 'image/avif',
  '.css': 'text/css; charset=utf-8',
  '.eot': 'application/vnd.ms-fontobject',
  '.gif': 'image/gif',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.mp4': 'video/mp4',
  '.otf': 'font/otf',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

/**
 * dist 静态根:打包后位于 `resources/app.asar/dist`,与 `electron/` 同级。
 * 用 `__dirname` 相对定位,不依赖 `process.cwd()`(双击启动时 cwd 可能是任意目录)。
 * @returns {string}
 */
function resolveStaticRoot() {
  return path.join(__dirname, '..', 'dist')
}

/** 空实现日志:纯 node 检查脚本可不传 logger */
const NOOP_LOGGER = { info() {}, warn() {}, error() {} }

/**
 * 把 URL 路径解析成 dist 下的相对路径;目录式路径(以 `/` 结尾)、非法编码、越界路径一律
 * 返回 null(交由调用方回落到入口页)。真正的「是不是目录」在这里不查文件系统 ——
 * 读文件时拿到 EISDIR 同样会回落,这里只挡掉不需要尝试的形态。
 * @param {string} pathname 例如 `/assets/index-abc.js`
 * @returns {string | null}
 */
function toStaticRelativePath(pathname) {
  let decoded
  try {
    decoded = decodeURIComponent(pathname)
  } catch {
    return null // 非法百分号编码
  }
  if (!decoded.startsWith('/')) return null
  if (decoded.length > 1 && decoded.endsWith('/')) return null // 目录式 URL → 入口页

  const segments = decoded.split('/').filter((segment) => segment !== '')
  if (segments.length === 0) return null // 根路径 → 入口页
  // `.` / `..` / 反斜杠 / 盘符冒号:一律不当作能读的文件,避免以任何形式读到 dist 之外
  if (segments.some((segment) => segment === '.' || segment === '..' || segment.includes('\\') || segment.includes(':'))) {
    return null
  }
  return segments.join('/')
}

/**
 * @param {string} filePath
 * @returns {string} Content-Type
 */
function contentTypeOf(filePath) {
  return MIME_TYPES[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream'
}

/**
 * 缓存策略:入口页与普通文件不缓存(否则更新后仍跑旧版);`/assets/` 下带 hash 的产物长期缓存。
 * @param {string} relativePath
 */
function cacheControlOf(relativePath) {
  if (relativePath === ENTRY_FILE_NAME) return 'no-store'
  return relativePath.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
}

/**
 * 写一个可读的承载层错误响应。
 * 用 JSON 而不是 HTML:接口请求拿到 HTML 会被前端当成「返回了页面」,定位成本极高。
 * @param {http.ServerResponse} res
 * @param {number} status
 * @param {string} message
 */
function sendError(res, status, message) {
  if (res.headersSent) {
    res.destroy()
    return
  }
  const body = Buffer.from(JSON.stringify({ code: status, message }, null, 2), 'utf8')
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(body.byteLength),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  res.end(body)
}

/**
 * 判断某路径是否属于要转发的接口前缀。
 * `/api/v1` 与 `/api/v1/xxx` 命中;`/api/v10` 这类「前缀相同但段不同」的路径不命中。
 * @param {string} pathname
 * @param {string} prefix
 */
function matchesApiPrefix(pathname, prefix) {
  return pathname === prefix || pathname.startsWith(`${prefix}/`)
}

/**
 * 反向代理一次请求到网关。
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {{ upstreamOrigin: string, logger: { info: Function, warn: Function, error: Function } }} deps
 */
function proxyToUpstream(req, res, deps) {
  const { upstreamOrigin, logger } = deps

  let target
  try {
    target = new URL(req.url ?? '/', upstreamOrigin)
  } catch (error) {
    logger.error(`转发失败:请求路径无法解析为上游 URL(${req.method} ${req.url})`)
    sendError(res, 500, '请求路径无法解析')
    return
  }

  /** @type {Record<string, string | string[] | undefined>} */
  const headers = { ...req.headers }
  for (const name of Object.keys(headers)) {
    if (HOP_BY_HOP_HEADERS.has(name)) delete headers[name]
  }
  for (const name of FORWARDED_SOURCE_HEADERS) delete headers[name]
  // 关键:Host 必须是页面 origin 的那个 Host,不是网关地址(见文件头的来源口径)
  headers.host = CANONICAL_HOST_HEADER

  const transport = target.protocol === 'https:' ? https : http
  const upstreamReq = transport.request(
    {
      protocol: target.protocol,
      hostname: target.hostname,
      port: target.port === '' ? undefined : Number(target.port),
      method: req.method,
      // 路径不改写:页面经代理发出的路径与直连网关时逐字一致
      path: `${target.pathname}${target.search}`,
      headers,
    },
    (upstreamRes) => {
      const responseHeaders = { ...upstreamRes.headers }
      for (const name of Object.keys(responseHeaders)) {
        if (HOP_BY_HOP_HEADERS.has(name)) delete responseHeaders[name]
      }
      res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.statusMessage, responseHeaders)
      upstreamRes.pipe(res)
    },
  )

  /** 超时:主动 destroy 并把「超时」与「连不上」区分成 504 / 502 */
  let timedOut = false
  upstreamReq.setTimeout(UPSTREAM_TIMEOUT_MS, () => {
    timedOut = true
    upstreamReq.destroy(new Error(`上游 ${UPSTREAM_TIMEOUT_MS}ms 未响应`))
  })

  upstreamReq.on('error', (error) => {
    const reason = error instanceof Error ? error.message : String(error)
    // 只记录方法、路径、目标与原因;Cookie / Authorization 等敏感头一律不进日志
    logger.error(`转发失败:${req.method} ${req.url} → ${target.origin}(${reason})`)
    if (res.headersSent) {
      res.destroy()
      return
    }
    sendError(res, timedOut ? 504 : 502, `无法访问已配置的服务地址(目标 ${target.origin})`)
  })

  req.on('aborted', () => upstreamReq.destroy())
  req.pipe(upstreamReq)
}

/**
 * 提供 dist 下的静态文件。
 *
 * 注意(踩过两次的坑,原因已实测):**asar 里的文件不能走 `fs.createReadStream`**。
 * 打包后用 Electron 33 实测(同一个路径):
 *   `fs.statSync(f)` → 1257;`fs.readFileSync(f)` → 1257;`fs.createReadStream(f)` → `ERR ENOENT`
 * 也就是说 asar 的 fs 补丁覆盖了 stat/readFile,但读流在归档内会失败。表现是**打包态所有
 * `/assets/*` 静态资源 404**(dev 与 `--preview` 因为读的是磁盘目录,一切正常,极易漏测),
 * 而没装 'error' 监听时更会以未捕获异常把主进程带走、弹
 * 「A JavaScript error occurred in the main process」。
 * 因此这里统一用 `fs.readFileSync` 读进内存再 `end`:dist 的全部产物只有 1.4 MB 量级
 * (`app.asar` 实测 1453782 字节),桌面壳不承担大文件分发,内存与延迟都可接受;
 * 换来的是「disk 与 asar 只有一条读写路径」,不会再出现只在打包态复现的问题。
 *
 * @param {{ warn: (message: string) => void }} logger
 * @returns {boolean} 是否已响应(未命中返回 false,由调用方回落入口页)
 */
function serveStatic(req, res, relativePath, staticRoot, logger = NOOP_LOGGER) {
  const filePath = path.join(staticRoot, relativePath)
  // 二次确认:拼出来的路径必须在静态根之内(防路径拼接意外越界)
  const rootPrefix = staticRoot.endsWith(path.sep) ? staticRoot : `${staticRoot}${path.sep}`
  if (!filePath.startsWith(rootPrefix)) return false

  let stat
  try {
    stat = fs.statSync(filePath)
  } catch {
    return false
  }
  if (!stat.isFile()) return false

  const headers = {
    'Content-Type': contentTypeOf(filePath),
    'Content-Length': String(stat.size),
    'Cache-Control': cacheControlOf(relativePath),
    'X-Content-Type-Options': 'nosniff',
  }

  let body
  try {
    body = fs.readFileSync(filePath)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    logger.warn(`静态资源读取失败:${relativePath}(${reason})`)
    sendError(res, 404, `静态资源不可读:${relativePath}(${reason})`)
    return true
  }

  res.writeHead(200, { ...headers, 'Content-Length': String(body.byteLength) })
  if (req.method === 'HEAD') {
    res.end()
    return true
  }
  res.end(body)
  return true
}

/**
 * 回落入口页(SPA 深链)。
 * @param {string} entryPath
 */
function serveEntry(req, res, entryPath) {
  let body
  try {
    body = fs.readFileSync(entryPath)
  } catch (error) {
    // 主进程启动时已校验过入口资源,走到这里说明文件在运行中被删/被改,仍要给出可读原因
    const reason = error instanceof Error ? error.message : String(error)
    sendError(res, 503, `入口资源不可用(${ENTRY_FILE_NAME}):${reason}`)
    return
  }
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': String(body.byteLength),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  if (req.method === 'HEAD') {
    res.end()
    return
  }
  res.end(body)
}

/**
 * 创建承载服务(不监听)。
 *
 * @param {{
 *   staticRoot?: string,
 *   prefix?: string,
 *   upstreamOrigin: string,
 *   logger?: { info: Function, warn: Function, error: Function }
 * }} options `staticRoot` 默认 `apps/pc/dist`;`prefix` 由 config.cjs 的 `prefix` 传入
 * @returns {http.Server}
 */
function createDesktopServer(options) {
  const {
    staticRoot = resolveStaticRoot(),
    prefix = '/api/v1',
    upstreamOrigin,
    logger = NOOP_LOGGER,
  } = options

  if (typeof upstreamOrigin !== 'string' || upstreamOrigin.trim() === '') {
    throw new Error('createDesktopServer 需要 upstreamOrigin(配置里的网关 origin)')
  }
  // 非法 origin 在启动阶段就炸掉,而不是等到第一个接口请求才 502
  new URL(upstreamOrigin)

  const entryPath = path.join(staticRoot, ENTRY_FILE_NAME)

  const server = http.createServer((req, res) => {
    const pathname = (req.url ?? '/').split('?')[0]

    // 顺序 1:接口前缀优先转发(不得落在回落之后)
    if (matchesApiPrefix(pathname, prefix)) {
      proxyToUpstream(req, res, { upstreamOrigin, logger })
      return
    }

    // 顺序 2:dist 下的真实文件
    if (req.method === 'GET' || req.method === 'HEAD') {
      const relativePath = toStaticRelativePath(pathname)
      if (relativePath !== null && serveStatic(req, res, relativePath, staticRoot, logger)) return
    }

    // 顺序 3:其余一律回落入口页
    if (req.method === 'GET' || req.method === 'HEAD') {
      serveEntry(req, res, entryPath)
      return
    }

    sendError(res, 405, `不支持的请求方法:${req.method ?? '未知'}`)
  })

  // 承载层自身异常(如客户端提前断开)不能让主进程崩掉
  server.on('clientError', (error, socket) => {
    logger.warn(`承载层客户端异常:${error instanceof Error ? error.message : String(error)}`)
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')
  })

  return server
}

/**
 * 监听承载端口(失败即 reject,不重试、不换端口)。
 * @param {http.Server} server
 * @param {{ host?: string, port?: number }} [options]
 * @returns {Promise<import('node:net').AddressInfo | string | null>}
 */
function startDesktopServer(server, options = {}) {
  const { host = DESKTOP_HOST, port = DESKTOP_PORT } = options
  return new Promise((resolvePromise, rejectPromise) => {
    const onError = (error) => {
      server.removeListener('listening', onListening)
      rejectPromise(error)
    }
    const onListening = () => {
      server.removeListener('error', onError)
      resolvePromise(server.address())
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, host)
  })
}

module.exports = {
  CANONICAL_HOST_HEADER,
  DESKTOP_HOST,
  DESKTOP_PORT,
  ENTRY_FILE_NAME,
  createDesktopServer,
  matchesApiPrefix,
  resolveStaticRoot,
  startDesktopServer,
  toStaticRelativePath,
}
