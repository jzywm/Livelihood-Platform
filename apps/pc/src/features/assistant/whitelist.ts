/**
 * 助手「问一问」J-02 跳转白名单（tasks 3.2，IA §4.5 `:373-374`、design.md D5、裁决 R9）。
 *
 * 口径（IA:374 + design.md D5）：白名单 = PC 主线 ∩ 注册表标注可跳 ∩ 当前用户可进入。
 * 因此本模块**不另建第二份清单**：候选集一律取自 `routes/registry.ts` 的
 * `assistantWhitelistFor(roles)`（= 注册表 `delivery === 'in-scope'` 且 `assistantWhitelist === true`
 * 且 `path !== null` 且 `canEnterScope(roles, scope)` 的条目），本文件只在其上做
 * 「平台内路径判定」与「跳转前二次确认」两件事。技术底座（`base`）与非 PC 承载条目一律不在白名单内。
 *
 * 边界（IA:375「仅平台内页、不对外链」）：
 * - 本文件是**纯函数**层：不 import React、不 import 路由环境、不调用 `navigate`/`history`，
 *   也不执行跳转——跳转由消费方在拿到 `true` 后自己发起（design.md D1 之外的 D7 分层口径）；
 * - 外部链接（含 `://` 的绝对地址、`//host` 协议相对地址、脚本协议）一律不可作为助手目标。
 */
import { isSameOriginPath } from '@minsheng/shared'
import type { Role } from '@minsheng/shared'
import { assistantWhitelistFor, isPcDelivered } from '../../routes/registry'
import type { RouteEntry } from '../../routes/registry'

/**
 * 助手可跳转目标：注册表白名单条目 ∩ 当前用户 `canEnterScope`（IA:374、design.md D5）。
 * 直接返回注册表选择器（已含 `delivery === 'in-scope'` 过滤）的结果，不复制、不缓存、不追加静态条目
 * （spec「路由元数据以注册表为单一事实源」）。
 */
export function assistantTargets(roles: readonly Role[]): readonly RouteEntry[] {
  return assistantWhitelistFor(roles)
}

/** 助手可跳转目标的路径模板集合（消费方批量展示或做集合判定时用；条目顺序同注册表） */
export function assistantTargetPaths(roles: readonly Role[]): readonly string[] {
  return assistantTargets(roles).flatMap((entry) => (entry.path === null ? [] : [entry.path]))
}

/** 模板动态段：`/shops/:id` 的 `:id`（与注册表 `path` 写法一致） */
const PARAM_SEGMENT_PATTERN = /^:[A-Za-z0-9_]+$/

/** 编译结果缓存：白名单模板是常量集合，反复判定同一目标时避免重复构造正则 */
const PATH_PATTERN_CACHE = new Map<string, RegExp>()

/**
 * 把注册表 `path` 模板编译成锚定正则：动态段匹配**单个**路径段，其余部分按字面量转义。
 * 于是 `/shops/:id` 接受 `/shops/shop_1`，但不接受 `/shops/shop_1/prices`（后者不是白名单页）。
 */
function toPathPattern(template: string): RegExp {
  const cached = PATH_PATTERN_CACHE.get(template)
  if (cached !== undefined) return cached

  const source = template
    .split('/')
    .map((segment) =>
      PARAM_SEGMENT_PATTERN.test(segment)
        ? '[^/]+'
        : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    )
    .join('/')
  const pattern = new RegExp(`^${source}$`)
  PATH_PATTERN_CACHE.set(template, pattern)
  return pattern
}

/**
 * 待判定路径的规整：先去查询串与哈希、去尾斜杠（与路由匹配同口径），
 * 非平台内路径（外部 URL、协议相对地址、非 `/` 开头、含反斜杠或控制字符）一律 `null`。
 * 复用 `@minsheng/shared` 的 `isSameOriginPath`，不在此重写一份安全判定。
 */
function normalizePlatformPath(path: string): string | null {
  if (!isSameOriginPath(path)) return null
  const raw = path.trim()
  const withoutHash = raw.split('#')[0]
  const withoutQuery = withoutHash.split('?')[0]
  if (withoutQuery.length > 1 && withoutQuery.endsWith('/')) {
    return withoutQuery.replace(/\/+$/, '')
  }
  return withoutQuery
}

/**
 * 按目标路径反查白名单条目（design.md D4「白名单反查」）：
 * 命中则返回注册表里那条 `RouteEntry`（页面名、编号、`path` 均取自注册表），未命中返回 `null`。
 *
 * 口径（与 `isAssistantTarget` 完全一致，只是多返回条目本身）：
 * - 候选集一律来自 `assistantTargets(roles)`（= 注册表 `assistantWhitelistFor`），不另建清单；
 * - 待判路径先按 `normalizePlatformPath` 规整（去查询串、哈希与尾斜杠），再与注册表 `path` 模板
 *   逐条做**整条**匹配（`toPathPattern`：动态段匹配单个路径段）。因此具体形态 `/shops/shop_1`
 *   能命中模板 `/shops/:id`，而 `/shops/shop_1/prices` 不命中任何条目；
 * - 外部链接（含 `://` 的绝对地址、`//host` 协议相对地址、脚本协议、非 `/` 开头）一律 `null`
 *   （IA:375「不对外链」）；越权目标已被角色过滤，同样查不到（spec「无权限目标被过滤」）；
 * - 只做反查、不做确认、不导航：拿到条目后由消费方交给 `confirmAssistantJump`（design.md D4 的唯一确认实现）。
 */
export function findAssistantTarget(path: string, roles: readonly Role[]): RouteEntry | null {
  const normalized = normalizePlatformPath(path)
  if (normalized === null) return null
  for (const entry of assistantTargets(roles)) {
    // `assistantWhitelistFor` 已过滤 `path === null`，此处收窄类型并防御后续选择器变化
    if (entry.path === null) continue
    if (toPathPattern(entry.path).test(normalized)) return entry
  }
  return null
}

/**
 * 该路径在当前角色集合下是否是助手可跳转目标（平台内路径精确匹配，按注册表 `path` 模板比较）。
 * - 模板形态（`/shops/:id`）与具体形态（`/shops/shop_1`）都命中同一条目；
 * - 只做整条路径匹配，不做前缀匹配（`/shops/shop_1/prices` 不是白名单页，返回 false）；
 * - 外部链接一律 false（IA:375「不对外链」），越权目标过滤后同样不可达（spec「无权限目标被过滤」）。
 *
 * 实现委托 `findAssistantTarget`：两者判定口径 MUST 保持同一份代码，避免布尔判定与条目反查漂移。
 */
export function isAssistantTarget(path: string, roles: readonly Role[]): boolean {
  return findAssistantTarget(path, roles) !== null
}

/** 二次确认文案：必须含目标页名（IA:375「跳转前二次确认」；R3 口径示例「即将前往『工资代付』，是否继续？」） */
function confirmMessageOf(entry: RouteEntry): string {
  return `即将前往「${entry.name}」，是否继续？`
}

/**
 * 跳转前二次确认（IA:375）：唯一实现，消费方 MUST 在真正跳转前调用本函数。
 *
 * 规则（按顺序，任一不满足即 `false` 且**不调用** `confirm`）：
 * 1. 条目必须是白名单条目（`delivery === 'in-scope'`、`assistantWhitelist === true` 且 `path !== null`）——
 *    调用方传错条目（如技术底座的 S-01 `/shops` 或 S-02 `/shops/:id`）时不得弹出确认，
 *    否则「白名单 = PC 主线 ∩ 可进入」形同虚设（IA:374、design.md D5）；
 * 2. 目标必须是平台内路径（拒外部 URL、`//host` 协议相对地址、脚本协议与非 `/` 开头，IA:375「不对外链」）；
 * 3. 以含目标页名的文案调用 `confirm`，并原样返回其结果（`false` 表示用户取消，调用方不得跳转）。
 *
 * 本函数只做判定与确认，不导航：`true` 时跳转由调用方发起（纯函数便于单测与复用）。
 */
export function confirmAssistantJump(
  entry: RouteEntry,
  confirm: (message: string) => boolean = (message) => window.confirm(message),
): boolean {
  if (!isPcDelivered(entry) || !entry.assistantWhitelist || entry.path === null) return false
  if (!isSameOriginPath(entry.path)) return false
  return confirm(confirmMessageOf(entry))
}