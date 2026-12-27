/**
 * 助手动作帧 → 页面跳转的唯一实现(任务 2.7;spec「助手独立页与跳转闭环」;design.md D4)。
 *
 * 三条硬约束:
 * 1. 只有 `NAVIGATE` 动作帧能触发跳转;其它类型的动作帧只做展示,不猜目标;
 * 2. 目标必须命中 `src/router/routes.ts` 的注册路由(路径 + query 参数名都对得上);
 *    未映射一律提示「没找到可跳转的页面，换个说法」,且绝不跳转;
 * 3. 动作帧自带 `route` 时直接用它,不再调 `/assist/navigate`;只有缺 `route` 时才按意图
 *    调接口,并把 `2002 / 403` 收成「无权限」、`3006 / 404` 收成「没找到可跳转的页面」。
 *
 * 本模块是「纯逻辑 + 注入依赖」:单测不打后端、不调 `uni` API,页面只负责把
 * `uni.showModal` / `uni.navigateTo` 装配进 `ActionFrameDeps`。
 */

import { ApiError } from '@minsheng/api-client'
import { PAGE_PATHS, findRoute, isRegisteredRoute, normalizePath, parseHref } from '../../router'
import { describeRequestError } from '../../request'

/**
 * 精确路径别名表:后端当前对所有端返回同一套语义路由,小程序没有对应页面时在此收敛。
 * 只处理**不带 query 的精确路径**;带 query 的 `/wallet?x=1` 不命中别名,继续按 fail closed 拒绝,
 * 不静默丢参数。未登记的路径不受影响,`isNavigableRoute` 的 `/pages/` 校验语义保持不变。
 */
const ROUTE_ALIASES: ReadonlyMap<string, string> = new Map([['/wallet', PAGE_PATHS.mine]])

/** 精确路径别名解析:命中返回注册路径,否则原样返回 */
const resolveRouteAlias = (route: string): string => ROUTE_ALIASES.get(route) ?? route

/** 对话应答里的一个结构化动作帧(契约 `services/assist/docs/openapi.yaml#/components/schemas/ChatAction`) */
export interface ChatActionFrame {
  /** 动作卡片类型:NAVIGATE / RECOMMEND / CLARIFY / OPERATE */
  readonly type: string
  /** 动作卡片标题(直接展示给用户) */
  readonly title: string
  /** NAVIGATE 的目标路由(白名单内;契约里为可选字段) */
  readonly route?: string
  /** 跳转前是否需要二次确认(防误跳) */
  readonly needConfirm?: boolean
  /**
   * 动作帧的附加入参(契约 `ChatAction.params`,见
   * `services/assist/docs/openapi.yaml#/components/schemas/ChatAction`)。
   *
   * 对话内推荐候选已改由 `ChatReply.recommendations` 直接下发,动作帧只作追问/入口;
   * 本页仅在应答**未携带** `recommendations` 的旧兼容路径下,才把 `type === 'RECOMMEND'`
   * 且含契约 `RecommendRequest` 字段的 `params` 当作推荐上下文去调 `POST /assist/recommend`,
   * 不带时按 design.md D6「无上下文不额外请求」处理。
   * 其它帧类型不读该字段(跳转目标仍只认 `route`,不从这里猜路径)。
   */
  readonly params?: Readonly<Record<string, unknown>>
}

/** 导航接口出参(契约 `NavigateResult`;字段与 openapi 保持 camelCase 同名) */
export interface NavigateResultLike {
  readonly route: string
  readonly needConfirm?: boolean
  readonly confirmText?: string
  readonly title?: string
}

/** 动作帧的上下文:应答里的意图键,只在动作帧缺 `route` 时用于调 `/assist/navigate` */
export interface ActionFrameContext {
  readonly intent?: string
}

/** 跳转副作用:全部可注入,页面用 `uni` 实现,单测用 spy 实现 */
export interface ActionFrameDeps {
  /** 按意图调 `POST /assist/navigate` 取白名单路由 */
  readonly resolveRoute: (intent: string) => Promise<NavigateResultLike>
  /** 二次确认:返回 true 才允许跳转 */
  readonly confirm: (content: string) => Promise<boolean>
  /** 真正执行跳转(`uni.navigateTo`) */
  readonly navigateTo: (url: string) => void
}

/** 未映射提示:与 spec / `navigate.py` 的 `UNMAPPED_MESSAGE` 同一口径 */
export const NAVIGATE_NOT_FOUND_MESSAGE = '没找到可跳转的页面，换个说法'

/** 越权提示:spec「越权不跳转」只要求提示无权限 */
export const NAVIGATE_FORBIDDEN_MESSAGE = '无权限访问该页面，已取消跳转'

/** 用户在二次确认里选择取消 */
export const NAVIGATE_CANCELLED_MESSAGE = '已取消跳转'

/** 一次动作帧执行的结果:页面只按 `message` 决定是否提示,按 `kind` 决定后续行为 */
export type ActionFrameOutcome =
  | { readonly kind: 'navigated'; readonly route: string; readonly message: null }
  | { readonly kind: 'ignored'; readonly route: null; readonly message: null }
  | {
      readonly kind: 'cancelled' | 'not-found' | 'forbidden' | 'failed'
      readonly route: null
      readonly message: string
    }

/** 非空字符串判定:空串 / 纯空白一律按「没有」处理,不拿空白去猜路径 */
const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== ''

/** 二次确认默认文案:与契约 `NavigateResult.confirmText` 的示例同句式 */
export const buildConfirmText = (title: string): string => {
  const name = title.trim()
  return name === '' ? '即将跳转到目标页面，确认前往？' : `即将前往「${name}」，确认跳转？`
}

/**
 * 目标是否可跳:
 * - 必须是 `/pages/` 下已注册的路径;
 * - query 参数名必须落在该路由登记的契约参数内(fail closed,不把未知参数带到页面);
 * - query 编码必须能正常解析。
 */
const isNavigableRoute = (route: string): boolean => {
  const path = normalizePath(route)
  if (!path.startsWith('/pages/') || !isRegisteredRoute(path)) return false
  const parsed = parseHref(route)
  if (parsed.malformed) return false
  const registered = findRoute(parsed.path)
  if (registered === undefined) return false
  return Object.keys(parsed.query).every((key) => registered.queryParams.includes(key))
}

/** 未映射的结局 */
const notFoundOutcome = (): ActionFrameOutcome => ({
  kind: 'not-found',
  route: null,
  message: NAVIGATE_NOT_FOUND_MESSAGE,
})

/**
 * 把导航接口的失败翻成三条分支里的两条:
 * - `2002 / 403` → 无权限(`NAVIGATE_FORBIDDEN_MESSAGE`)
 * - `3006 / 404` → 未映射(`NAVIGATE_NOT_FOUND_MESSAGE`)
 * 其余错误沿用请求层文案,不在这里另造一套业务码文案表。
 */
const failureOutcome = (cause: unknown): ActionFrameOutcome => {
  if (cause instanceof ApiError) {
    if (cause.code === 2002 || cause.kind === 'forbidden') {
      return { kind: 'forbidden', route: null, message: NAVIGATE_FORBIDDEN_MESSAGE }
    }
    if (cause.code === 3006 || cause.status === 404) {
      return notFoundOutcome()
    }
  }
  return { kind: 'failed', route: null, message: describeRequestError(cause).message }
}

/**
 * 执行一个动作帧。
 *
 * 顺序固定为「取目标 → 校验目标 → (必要时)二次确认 → 跳转」:
 * 未映射先于确认,确认先于跳转,任何一步不通过都不会调用 `navigateTo`。
 */
export const executeActionFrame = async (
  frame: ChatActionFrame,
  context: ActionFrameContext,
  deps: ActionFrameDeps,
): Promise<ActionFrameOutcome> => {
  if (frame.type !== 'NAVIGATE') return { kind: 'ignored', route: null, message: null }

  let target: { readonly route: string; readonly needConfirm: boolean; readonly confirmText: string }

  if (isNonEmptyString(frame.route)) {
    // 动作帧已带目标:直接使用,不再额外调 `/assist/navigate`
    target = {
      route: frame.route,
      needConfirm: frame.needConfirm === true,
      confirmText: buildConfirmText(frame.title),
    }
  } else if (isNonEmptyString(context.intent)) {
    let resolved: NavigateResultLike
    try {
      resolved = await deps.resolveRoute(context.intent)
    } catch (cause) {
      return failureOutcome(cause)
    }
    if (!isNonEmptyString(resolved.route)) return notFoundOutcome()
    target = {
      route: resolved.route,
      needConfirm: resolved.needConfirm === true,
      confirmText: isNonEmptyString(resolved.confirmText)
        ? resolved.confirmText
        : buildConfirmText(isNonEmptyString(resolved.title) ? resolved.title : frame.title),
    }
  } else {
    // 既没有目标也没有意图:不猜路径
    return notFoundOutcome()
  }

  // 先做精确路径别名解析,解析结果同时用于校验、跳转实参与 outcome.route;
  // 原始别名(如 `/wallet`)绝不会传给 navigateTo。
  const route = resolveRouteAlias(target.route)
  if (!isNavigableRoute(route)) return notFoundOutcome()

  if (target.needConfirm) {
    const confirmed = await deps.confirm(target.confirmText)
    if (!confirmed) {
      return { kind: 'cancelled', route: null, message: NAVIGATE_CANCELLED_MESSAGE }
    }
  }

  try {
    deps.navigateTo(route)
  } catch (cause) {
    return { kind: 'failed', route: null, message: describeRequestError(cause).message }
  }
  return { kind: 'navigated', route, message: null }
}
