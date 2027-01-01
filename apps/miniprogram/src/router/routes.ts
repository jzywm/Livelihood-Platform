/**
 * 路由注册表(任务 1.5;spec「tabBar 与路由约定」;design.md D9;页面清单见 docs/01-页面清单与路由.md)。
 *
 * 三条硬约束(与 `src/pages.json` 必须一一对应,由 `routes.spec.ts` 断言):
 * 1. 4 个常驻 tab:首页 / 找好店 / 红黑榜 / 我的;其余 10 页一律以页面栈方式进入;
 * 2. 一页一路由:注册表里的 `path` MUST NOT 带查询串,也不得出现「同页多模式」路径;
 * 3. 参数只走 query,且参数名与后端契约一致(`type` / `listType` / `merchantId` / `orderId` 等,
 *    出处见 docs/02-页面接口映射.md 与各服务 openapi.yaml),页面内不得二次改名。
 *
 * 本模块是纯数据 + 纯函数,不读 `uni`、不依赖 Vue,便于单测(守卫见 `./guard`)。
 */

/** 页面形态:常驻 tab 或页面栈页面 */
export type RouteKind = 'tab' | 'stack'

/** 一条路由注册项 */
export interface PageRoute {
  /** 页面编号(docs/01 的 P-xx) */
  readonly id: string
  /** 页面路径,以 `/pages/` 开头,不含查询串 */
  readonly path: string
  /** 导航标题 */
  readonly title: string
  /** tab = 常驻 tab;stack = 页面栈页面 */
  readonly kind: RouteKind
  /** 是否必须登录才能进入(登录页为 false) */
  readonly requiresAuth: boolean
  /** 本页接受的 query 参数名(与契约同名,顺序即文档展示顺序) */
  readonly queryParams: readonly string[]
}

/** 首页路径(无有效来路时的兜底目标,spec「无有效来路时落首页」) */
export const HOME_ROUTE = '/pages/home/index'

/** 登录页路径(R4 固定值;与 `src/session/index.ts` 的 `LOGIN_ROUTE` 同值,由单测锁定) */
export const LOGIN_ROUTE = '/pages/login/index'

/** 页面路径常量表:页面文件与单测都引用这里,避免各处硬编码字符串 */
export const PAGE_PATHS = {
  home: HOME_ROUTE,
  shops: '/pages/shops/index',
  rankings: '/pages/rankings/index',
  mine: '/pages/mine/index',
  login: LOGIN_ROUTE,
  shopDetail: '/pages/shop/detail',
  assistant: '/pages/assistant/index',
  merchantOcr: '/pages/merchant/ocr/index',
  logistics: '/pages/logistics/index',
  itemDetail: '/pages/item/detail',
  itemList: '/pages/item/list',
  seckill: '/pages/seckill/index',
  orderConfirm: '/pages/order/confirm',
  orderList: '/pages/order/list',
  review: '/pages/review/index',
} as const

/**
 * 4 个常驻 tab(spec「四个 tab 常驻」)。
 * tab 页也要求登录:未登录点任一 tab 都会被守卫引导到登录页(来路 = 该 tab 页)。
 */
export const TAB_ROUTES: readonly PageRoute[] = [
  {
    id: 'P-02',
    path: PAGE_PATHS.home,
    title: '首页',
    kind: 'tab',
    requiresAuth: true,
    queryParams: [],
  },
  {
    id: 'P-03',
    path: PAGE_PATHS.shops,
    title: '找好店',
    kind: 'tab',
    requiresAuth: true,
    queryParams: ['keyword', 'category', 'minScore', 'page', 'pageSize'],
  },
  {
    id: 'P-05',
    path: PAGE_PATHS.rankings,
    title: '红黑榜',
    kind: 'tab',
    requiresAuth: true,
    queryParams: ['type', 'listType', 'page', 'pageSize'],
  },
  {
    id: 'P-06',
    path: PAGE_PATHS.mine,
    title: '我的',
    kind: 'tab',
    requiresAuth: true,
    queryParams: [],
  },
]

/**
 * 10 条非 tab 页面路径(spec「非 tab 页以页面栈打开」)。
 * 登录页是唯一的公开页面;其余 9 页都必须登录。
 * `redirect` 是登录页专用的守卫来路参数(不是后端契约参数),由 `./guard` 写入。
 */
export const NON_TAB_ROUTES: readonly PageRoute[] = [
  {
    id: 'P-01',
    path: PAGE_PATHS.login,
    title: '登录',
    kind: 'stack',
    requiresAuth: false,
    queryParams: ['redirect'],
  },
  {
    id: 'P-04',
    path: PAGE_PATHS.shopDetail,
    title: '一店一档',
    kind: 'stack',
    requiresAuth: true,
    queryParams: ['merchantId'],
  },
  {
    id: 'P-07',
    path: PAGE_PATHS.assistant,
    title: '助手',
    kind: 'stack',
    requiresAuth: true,
    queryParams: [],
  },
  {
    id: 'P-08',
    path: PAGE_PATHS.merchantOcr,
    title: '证照上传',
    kind: 'stack',
    requiresAuth: true,
    // `taskId` 是本页唯一的 query:重进(含守卫记录来路后回跳)时按它恢复任务,
    // 页面侧读法见 `pages/merchant/ocr/index.vue` 的 `onLoad`(`query.taskId` → `controller.resume`)。
    // 不登记在这里时,带 `taskId` 的来路会被守卫的白名单判为契约外参数,恢复入口即不可达。
    queryParams: ['taskId'],
  },
  {
    id: 'P-09',
    path: PAGE_PATHS.logistics,
    title: '实时物流',
    kind: 'stack',
    requiresAuth: true,
    queryParams: ['orderId'],
  },
  {
    id: 'P-10',
    path: PAGE_PATHS.itemDetail,
    title: '商品详情',
    kind: 'stack',
    requiresAuth: true,
    queryParams: ['itemId', 'skuId'],
  },
  {
    id: 'P-18',
    path: PAGE_PATHS.itemList,
    title: '商品列表',
    kind: 'stack',
    requiresAuth: true,
    queryParams: ['category'],
  },
  {
    id: 'P-11',
    path: PAGE_PATHS.seckill,
    title: '秒杀会场',
    kind: 'stack',
    requiresAuth: true,
    queryParams: ['actId'],
  },
  {
    id: 'P-12',
    path: PAGE_PATHS.orderConfirm,
    title: '下单确认',
    kind: 'stack',
    requiresAuth: true,
    queryParams: ['itemId', 'skuId', 'source'],
  },
  {
    id: 'P-13',
    path: PAGE_PATHS.orderList,
    title: '我的订单',
    kind: 'stack',
    requiresAuth: true,
    queryParams: ['status', 'page', 'pageSize'],
  },
  {
    id: 'P-14',
    path: PAGE_PATHS.review,
    title: '评价',
    kind: 'stack',
    requiresAuth: true,
    queryParams: ['orderId'],
  },
]

/** 全部 14 条注册路由(4 tab + 10 非 tab) */
export const PAGE_ROUTES: readonly PageRoute[] = [...TAB_ROUTES, ...NON_TAB_ROUTES]

/** 去掉查询串与 hash,只留路径 */
export const normalizePath = (url: string): string => url.split('#')[0]?.split('?')[0] ?? ''

/** 按路径(或带查询串的 URL)查注册项 */
export const findRoute = (pathOrUrl: string): PageRoute | undefined => {
  const path = normalizePath(pathOrUrl)
  return PAGE_ROUTES.find((route) => route.path === path)
}

/** 是否已注册的页面路径 */
export const isRegisteredRoute = (pathOrUrl: string): boolean =>
  findRoute(pathOrUrl) !== undefined

/** 是否常驻 tab 页 */
export const isTabRoute = (pathOrUrl: string): boolean => findRoute(pathOrUrl)?.kind === 'tab'

/**
 * 是否需要登录。
 * 未注册路径按「受保护」处理(fail closed):宁可多引导一次登录,也不放未登记页面裸奔。
 */
export const requiresAuth = (pathOrUrl: string): boolean => {
  const route = findRoute(pathOrUrl)
  if (route !== undefined) return route.requiresAuth
  return normalizePath(pathOrUrl) !== LOGIN_ROUTE
}

/** query 取值:字符串/数字/布尔按字符串写入,undefined 与空串丢弃 */
export type QueryInput = Readonly<Record<string, unknown>>

/** 拼页面 URL:同一份实现供守卫记录来路与页面跳转使用,保证两端编码一致 */
export const buildPageUrl = (path: string, query: QueryInput = {}): string => {
  const pairs: string[] = []
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') continue
    pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
  }
  const base = normalizePath(path)
  return pairs.length === 0 ? base : `${base}?${pairs.join('&')}`
}
