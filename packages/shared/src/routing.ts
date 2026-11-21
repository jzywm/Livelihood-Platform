/**
 * 路径构造、查询串序列化与登录回跳安全
 * (openspec/changes/add-frontend-utils tasks 2.5、design.md D12)。
 *
 * 安全口径(apps/docs/06 §1「URL 跳转防 javascript: 协议」):
 * - 回跳只接受同源相对路径,拒绝脚本协议、协议相对地址(`//host`)、外域地址与反斜杠变体;
 * - 公共层只做同源路径判定与回跳净化;路由白名单由应用层注册表负责,本模块不持有路径清单;
 * - 本模块是纯函数,不执行跳转、不读 `location`/`history`。
 */

/** 回跳兜底:未给出或非法时回到根路径 */
export const DEFAULT_REDIRECT = '/'

/** 未登记路由的统一提示:由调用方展示,不得静默跳转 */
export const UNREGISTERED_ROUTE_HINT = '该跳转目标未登记，已取消跳转'

/** 控制字符(含换行/制表/空字节):可被用来绕过前缀判断,一律拒绝 */
const hasControlChar = (value: string): boolean => {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0
    if (code < 0x20 || code === 0x7f) return true
  }
  return false
}

/** `scheme:` 开头(含 javascript:/data:/https:)——同源相对路径不允许带协议 */
const SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/

/**
 * 是否同源相对路径:必须以单个 `/` 开头,且不含反斜杠、控制字符与协议前缀。
 * 说明:`//evil.com` 是协议相对地址,`/\evil.com` 在部分浏览器会被规整成 `//evil.com`,
 * 两者都必须拒绝(D12 举例的三类穿透)。
 */
export function isSameOriginPath(value: string | null | undefined): boolean {
  if (value === null || value === undefined) return false
  const raw = value.trim()
  if (raw === '' || !raw.startsWith('/')) return false
  if (raw.startsWith('//')) return false
  if (raw.includes('\\')) return false
  if (hasControlChar(raw)) return false
  if (SCHEME_PATTERN.test(raw)) return false
  return true
}

/**
 * 登录回跳目标净化:同源相对路径原样(去首尾空白)返回,否则返回 `fallback`;
 * `fallback` 自身不合法时回落到 `DEFAULT_REDIRECT`,保证返回值永远可安全跳转。
 */
export function safeRedirect(
  from: string | null | undefined,
  fallback: string = DEFAULT_REDIRECT,
): string {
  if (isSameOriginPath(from)) return (from as string).trim()
  if (isSameOriginPath(fallback)) return fallback.trim()
  return DEFAULT_REDIRECT
}

/** 模板参数:只接受可安全转成路径段的标量 */
export type PathParams = Readonly<Record<string, string | number>>

/**
 * 模板路径构造:`/manage/orders/{orderId}` + `{ orderId: 'a b' }` → `/manage/orders/a%20b`。
 * 模板中的同名占位符会被逐个替换;缺参数直接抛错(拼错路径属于开发期缺陷,不应静默产出坏 URL)。
 */
export function buildPath(template: string, params: PathParams = {}): string {
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_placeholder: string, name: string) => {
    const value = params[name]
    if (value === undefined) throw new Error(`buildPath 缺少模板参数：${name}`)
    return encodeURIComponent(String(value))
  })
}

/** 查询参数值:数组按重复键追加,`null`/`undefined` 表示「不带这个参数」 */
export type QueryValue =
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly (string | number)[]

/**
 * 查询串序列化:`{ page: 1, tag: ['a','b'], q: null }` → `?page=1&tag=a&tag=b`。
 * 空对象/全部被跳过时返回空串(而不是裸 `?`),便于直接拼在路径后。
 */
export function buildQuery(
  query: Readonly<Record<string, QueryValue>> | undefined,
): string {
  if (query === undefined) return ''

  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue
    if (Array.isArray(value)) {
      for (const item of value as readonly (string | number)[]) {
        params.append(key, String(item))
      }
      continue
    }
    params.append(key, String(value))
  }
  const text = params.toString()
  return text === '' ? '' : `?${text}`
}