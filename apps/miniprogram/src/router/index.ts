/**
 * 路由与守卫的唯一出口(任务 1.5)。
 *
 * 页面只从这里取路径常量、守卫与 query 解析,不各自硬编码字符串:
 * - 注册表 / 路径常量 / 鉴权判定:`./routes`;
 * - query 归一(`type` / `listType` / `merchantId` 等契约名):`./query`;
 * - 登录守卫与来路回退:`./guard`。
 */

export {
  HOME_ROUTE,
  LOGIN_ROUTE,
  NON_TAB_ROUTES,
  PAGE_PATHS,
  PAGE_ROUTES,
  TAB_ROUTES,
  buildPageUrl,
  findRoute,
  isRegisteredRoute,
  isTabRoute,
  normalizePath,
  requiresAuth,
} from './routes'
export type { PageRoute, QueryInput, RouteKind } from './routes'
export {
  DEFAULT_PAGE_SIZE,
  FIRST_PAGE,
  PAGE_SIZE_MAX,
  RED_BLACK_DEFAULT_LIST_TYPE,
  RED_BLACK_DEFAULT_TYPE,
  RED_BLACK_LIST_TYPES,
  SCORE_SUBJECT_TYPES,
  parseMerchantDetailQuery,
  parseRedBlackQuery,
} from './query'
export type { MerchantDetailQuery, RawQuery, RedBlackListType, RedBlackQuery, ScoreSubjectType } from './query'
export {
  LOGIN_REDIRECT_PARAM,
  buildLoginUrl,
  createAuthGuard,
  currentRouteTarget,
  guardCurrentRoute,
  hasSession,
  installRouteGuard,
  isValidReturnTo,
  parseHref,
  readRecordedReturnTo,
  readReturnToFromQuery,
  reLaunchTo,
  redirectToLoginWithReturn,
  resolvePostLoginRoute,
} from './guard'
export type { AuthGuard, AuthGuardDeps, GuardDecision, ParsedHref, RouteTarget } from './guard'
