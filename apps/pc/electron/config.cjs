'use strict'

/**
 * 桌面端运行时配置读取(openspec/changes/add-electron-desktop-packaging 任务 1.1、design 决策 3)。
 *
 * 为什么配置在安装包外面
 *   渲染层的接口基址在构建期被固化(`apps/pc/.env.production` 里是相对前缀 `/api/v1`),
 *   主进程据此把页面请求转发到「哪个网关」必须能在**运行时**决定 —— 否则换环境就要重打包,
 *   必然出现「测试包连不上生产」或「生产包不敢发」这类事故。所以网关地址放在
 *   `app.getPath('userData')/config.json`(Windows 即 `%APPDATA%/民生甄选/config.json`),
 *   启动时读一次;改完配置重启客户端即生效,不重新打包。
 *
 * 为什么本文件不 require('electron')
 *   任务 1.1 的验证手段是 `node -e`(纯 node,没有 electron 运行时),任务 3.2 的路由顺序检查
 *   也要在纯 node 下跑。因此这里只做「给定目录 → 配置对象」的纯函数,userData 目录由调用方
 *   (main.cjs 传 `app.getPath('userData')`)注入,便于离线验证。
 *
 * 解析口径(不猜、不兜到半截)
 *   - `apiBaseUrl` 必须是**带路径段**的 http(s) 绝对地址:网关路由是 `/api/v1/**`,
 *     `http://localhost:8081` 这种没有路径段的写法无法确定转发前缀,按「不可解析」处理。
 *   - 不可解析 / 缺失 / 文件读不了 → 一律回落到 `DEFAULT_API_BASE_URL` 并标记 `source: 'default'`,
 *     同时在 `problem` 里写明原因,供主进程弹可读提示(spec「配置缺失或不可解析时 MUST 以可读提示说明」)。
 *   - 任何情况下都不返回 `undefined`:主进程拿到的一定是可用的 `{ origin, prefix }`,避免
 *     「配置坏了 → 反代没有目标 → 页面所有接口 500」这种更难排查的状态。
 */

const fs = require('node:fs')
const path = require('node:path')

/** 配置文件名(userData 目录下) */
const CONFIG_FILE_NAME = 'config.json'

/**
 * 配置缺失时的默认网关地址。
 * 出处:`docs/联调口径/env.md` E-09(网关缺省端口 8081,验收基地址 `http://localhost:8081/api/v1`)。
 */
const DEFAULT_API_BASE_URL = 'http://localhost:8081/api/v1'

/**
 * 渲染层构建期固化的接口前缀(`apps/pc/.env.production` 的 `VITE_API_BASE_URL`)。
 * 主进程用它判断配置前缀是否与页面实际请求前缀一致 —— 不一致时页面请求不会被转发,
 * 必须给出可读告警,而不是让人对着 200 的 index.html 猜。
 */
const RENDERER_API_PREFIX = '/api/v1'

/**
 * 解析一个 apiBaseUrl 文本。
 * @param {unknown} raw 配置里读到的原值
 * @returns {{ apiBaseUrl: string, origin: string, prefix: string } | null} 不可解析时返回 null
 */
function parseApiBaseUrl(raw) {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (trimmed === '') return null

  let parsed
  try {
    parsed = new URL(trimmed)
  } catch {
    return null // 相对地址或非法文本:没有可转发的 origin
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  // 带查询串/锚点的基地址不是「接口前缀」,不替用户猜怎么裁剪
  if (parsed.search !== '' || parsed.hash !== '') return null

  const prefix = parsed.pathname.replace(/\/+$/, '')
  if (prefix === '') return null // 无路径段:无法确定转发前缀

  return { apiBaseUrl: `${parsed.origin}${prefix}`, origin: parsed.origin, prefix }
}

/**
 * 配置文件的绝对路径。
 * @param {string} userDataDir `app.getPath('userData')`
 * @returns {string}
 */
function resolveConfigPath(userDataDir) {
  return path.join(userDataDir, CONFIG_FILE_NAME)
}

/** Windows 记事本保存的 UTF-8 可能带 BOM,JSON.parse 不认,统一剥掉 */
function stripBom(text) {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

/**
 * 读取并校验运行时配置。
 *
 * @param {string} userDataDir `app.getPath('userData')`;纯 node 下可传任意目录做验证
 * @returns {{
 *   apiBaseUrl: string,
 *   origin: string,
 *   prefix: string,
 *   source: 'file' | 'default',
 *   configPath: string,
 *   problem: null | 'missing' | 'unreadable' | 'invalid-json' | 'invalid-api-base-url',
 *   detail: string
 * }} 恒返回可用的 origin/prefix;`problem` 非 null 时 `source` 必为 `default`
 */
function loadConfig(userDataDir) {
  const configPath = resolveConfigPath(userDataDir)

  /** 回落对象:默认地址 + 明确的失败原因 */
  const fallback = (problem, detail) => {
    const parsed = parseApiBaseUrl(DEFAULT_API_BASE_URL)
    // DEFAULT_API_BASE_URL 是本文件里写死的常量,解析失败只可能是改坏常量,直接抛出比静默更安全
    if (parsed === null) throw new Error(`内置默认地址不可解析:${DEFAULT_API_BASE_URL}`)
    return {
      apiBaseUrl: parsed.apiBaseUrl,
      origin: parsed.origin,
      prefix: parsed.prefix,
      source: 'default',
      configPath,
      problem,
      detail,
    }
  }

  let text
  try {
    text = fs.readFileSync(configPath, 'utf8')
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined
    if (code === 'ENOENT') return fallback('missing', `未找到配置文件:${configPath}`)
    return fallback('unreadable', `配置文件无法读取(${String(code ?? '未知错误')}):${configPath}`)
  }

  let document
  try {
    document = JSON.parse(stripBom(text))
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return fallback('invalid-json', `配置文件不是合法 JSON:${reason}`)
  }

  if (document === null || typeof document !== 'object' || Array.isArray(document)) {
    return fallback('invalid-json', '配置文件顶层必须是 JSON 对象')
  }

  const parsed = parseApiBaseUrl(document.apiBaseUrl)
  if (parsed === null) {
    return fallback(
      'invalid-api-base-url',
      `apiBaseUrl 必须是带路径段的 http(s) 绝对地址(例如 ${DEFAULT_API_BASE_URL}),` +
        `当前值:${JSON.stringify(document.apiBaseUrl ?? null)}`,
    )
  }

  return {
    apiBaseUrl: parsed.apiBaseUrl,
    origin: parsed.origin,
    prefix: parsed.prefix,
    source: 'file',
    configPath,
    problem: null,
    detail: `已读取配置文件:${configPath}`,
  }
}

module.exports = {
  CONFIG_FILE_NAME,
  DEFAULT_API_BASE_URL,
  RENDERER_API_PREFIX,
  loadConfig,
  parseApiBaseUrl,
  resolveConfigPath,
}
