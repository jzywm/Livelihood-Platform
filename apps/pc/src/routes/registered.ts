/**
 * 平台内路径判定：`ROUTE_REGISTRY`（`path !== null`）∪ `INFRA_ROUTES`（tasks 1.2、design.md D1/D2）。
 *
 * 用途：把「这条跳转目标是不是平台内的已登记路由」从公共工具层收回应用层，路径清单只有
 * `routes/registry.ts` 一处（spec「唯一路径清单与基础设施路由」）。判定口径：
 * - 页面条目 110 条（`path !== null`；111 条中 G-10 不是独立路由）与
 *   基础设施路由 2 条（`/login` 别名、`/supervise/data-demo` demo）都是平台内路径；
 * - **交付归属不影响本判定**：非 PC 承载（`out-of-scope`）的已登记路径仍是平台内路径——
 *   兜底页要靠它区分「已登记但由其他载体承载」与「完全未登记」（spec「非 PC 承载路径呈现承载说明」）；
 *   是否挂载页面本体由 `registry.ts` 的 `routableRoutes()` 决定，本文件不复制该结论；
 * - 模板动态段（`:id`、`:code`）匹配**单个**路径段：`/shops/s_1` 命中 `/shops/:id`，
 *   但不会因为前缀相同就放行 `/shops/s_1/reviews`（该路径未登记；`/shops/s_1/prices`
 *   命中的是 S-03 自己的模板 `/shops/:id/prices`，不是 `/shops/:id`）；
 * - `*` 是全站兜底段，按定义不是路径；外部 URL、`//host` 协议相对地址、反斜杠、控制字符与
 *   脚本协议一律 false（复用 `@minsheng/shared` 的 `isSameOriginPath`，不在此重写安全判定）。
 *
 * 本文件是纯函数 + 模板缓存：不 import React、不读 `location`/`history`、不执行跳转。
 */
import { isSameOriginPath } from '@minsheng/shared'
import { INFRA_ROUTES, ROUTE_REGISTRY } from './registry'

/** 模板动态段：`/shops/:id` 的 `:id`（与注册表 `path` 写法一致） */
const PARAM_SEGMENT_PATTERN = /^:[A-Za-z0-9_]+$/

/** 正则元字符转义：模板中的静态段必须按字面量比较（`/me/account` 里的 `.` 不能当通配） */
const REGEXP_SPECIAL_CHARS = /[.*+?^${}()|[\]\\]/g

/**
 * 模板 → 锚定正则的缓存。注册表模板是常量集合，反复判定同一目标时避免重复构造正则；
 * 键是模板本身，且只缓存成功编译的结果（编译抛错时不写入，下次仍会显式失败）。
 */
const PATH_PATTERN_CACHE = new Map<string, RegExp>()

/** 把模板拆成路径段并编译成锚定正则：动态段 `[^/]+`，其余段字面量转义 */
function toPathPattern(template: string): RegExp {
  const cached = PATH_PATTERN_CACHE.get(template)
  if (cached !== undefined) return cached

  const source = template
    .split('/')
    .map((segment) =>
      PARAM_SEGMENT_PATTERN.test(segment)
        ? '[^/]+'
        : segment.replace(REGEXP_SPECIAL_CHARS, '\\$&'),
    )
    .join('/')
  const pattern = new RegExp(`^${source}$`)
  PATH_PATTERN_CACHE.set(template, pattern)
  return pattern
}

/**
 * 待判定路径的规整：先去首尾空白，再去查询串与哈希、去尾斜杠（根路径 `/` 保留），
 * 非平台内路径（外部 URL、协议相对地址、非 `/` 开头、含反斜杠或控制字符、脚本协议）一律 `null`。
 * 与 `isSameOriginPath` 的分工：安全边界由它判定，本函数只做路由匹配所需的形态归一。
 */
function normalizePlatformPath(path: string): string | null {
  if (!isSameOriginPath(path)) return null
  const withoutHash = path.trim().split('#')[0]
  const withoutQuery = withoutHash.split('?')[0]
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.replace(/\/+$/, '')
  }
  return withoutQuery
}

/**
 * 具体路径是否命中某条已登记路径模板。
 *
 * 与 `isPlatformRoute` 共用同一套模板匹配与规整口径（安全边界 + 查询串/哈希/尾斜杠归一 + 动态段单段匹配），
 * 供注册表判定「已登记的路径实例」用（`outOfScopeRoute`），例如 `/manage/batches/b_1` 命中
 * M-21 的模板 `/manage/batches/:id`。注册表侧的路径模板匹配统一走这里，新增调用方不要另写一份。
 */
export function matchesPathTemplate(template: string, path: string): boolean {
  const normalized = normalizePlatformPath(path)
  if (normalized === null) return false
  return toPathPattern(template).test(normalized)
}

/**
 * 是否是平台内已登记路由（`isSameOriginPath` → 规整 → 基础设施精确匹配 → 注册表模板匹配）。
 * 只做整条路径匹配，不做前缀匹配；`*` 与所有外部目标返回 false（不抛错，便于守卫与白名单直接消费）。
 */
export function isPlatformRoute(path: string): boolean {
  const normalized = normalizePlatformPath(path)
  if (normalized === null || normalized === '*') return false
  if (INFRA_ROUTES.some((route) => route.path === normalized)) return true
  return ROUTE_REGISTRY.some(
    (entry) => entry.path !== null && toPathPattern(entry.path).test(normalized),
  )
}