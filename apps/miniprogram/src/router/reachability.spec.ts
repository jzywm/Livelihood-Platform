/**
 * 页面互达回归(任务 4.6;spec「页面互达」:14 个页面 MUST 全部可由页内入口到达,
 * MUST NOT 存在只能直开 URL 才能进入的页面)。
 *
 * 判定口径:**以 `PAGE_ROUTES` 为被检对象**,对每条非 tab 路由断言「至少有一个页面构造过该 path」。
 * 入口不另抄一份期望清单,而是从页面模块的真实入口实现上取——调用入口常量 / 入口函数,
 * 捕获它实际构造出来的 URL:
 * - 首页 `QUICK_ENTRIES` / `PRODUCT_ENTRIES`(纯导航常量,→ P-03/P-05/P-06/P-07/P-10/P-11);
 * - 找好店 / 红黑榜 / 首页摘要卡的 `merchantDetailUrl()`(→ P-04,带 `merchantId`);
 * - 「我的」页 `createMineController().openOrderList()`(→ P-13);
 * - P-13 详情区的 `openLogistics()` / `openReview()`(→ P-09 / P-14,带 `orderId`);
 * - P-10 的 `useItemDetail().purchase()`(→ P-12,带 `itemId` + `skuId`);
 * - 守卫 `buildLoginUrl()`(→ P-01)与 `resolvePostLoginRoute()[(null)]`(→ P-02 兜底)。
 *
 * 两条**特殊入口**显式登记在 `SPECIAL_ENTRY_SOURCES`,不静默跳过:
 * - P-01 登录页:没有「点进来」的入口,由 `router/guard.ts` 的守卫重定向构造 URL;
 * - P-08 证照上传:可选页,入口按角色落在「我的」页(tasks 4.5)。它的入口实现尚未落地时,
 *   本测试从页面模块源码里找「使用点」(PAGE_PATHS.merchantOcr / 字面路径),找不到即判失败。
 *
 * 若某条非 tab 路由没有任何页内入口,断言会以「缺入口的路由」列表失败并逐条指出路由名
 * (P-01 / P-08 会附上其特殊入口来源),而不是靠 router 里造假入口把用例刷绿。
 */

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import pagesJson from '../pages.json'
import { merchantDetailUrl as homeMerchantDetailUrl } from '../pages/home/detail-nav'
import { PRODUCT_ENTRIES, QUICK_ENTRIES } from '../pages/home/quick-entries'
import { useItemDetail } from '../pages/item/use-item-detail'
import type { ItemReviewPage, SkuList } from '../pages/item/data'
import { createMineController } from '../pages/mine/use-mine'
import { createOrderListController } from '../pages/order/list-controller'
import type { OrderApi } from '../pages/order/list-controller'
import type {
  AcceptResult,
  OrderDetailResult,
  OrderEventsResult,
  OrderItem,
  OrderPage,
  OrderStatus,
  OrderView,
} from '../pages/order/list-data'
import { merchantDetailUrl as rankingsMerchantDetailUrl } from '../pages/rankings/detail-nav'
import { merchantDetailUrl as shopsMerchantDetailUrl } from '../pages/shops/detail-nav'
import { buildLoginUrl, resolvePostLoginRoute } from './guard'
import { LOGIN_ROUTE, PAGE_PATHS, PAGE_ROUTES, findRoute, normalizePath } from './routes'

/** 探针用到的固定编号:只为了让入口函数构造出可断言的 URL,不代表业务数据 */
const MERCHANT_ID = 'merchant-reachability'
const SHIPPED_ORDER_ID = 'order-shipped'
const COMPLETED_ORDER_ID = 'order-completed'
const ITEM_ID = 'item-1'
const SKU_ID = 'sku-1'

/**
 * 两条特殊入口的来源(显式列出,由下面的用例与失败信息共同使用)。
 * 除这两条外,其余非 tab 路由必须由页面里的普通入口构造 URL。
 */
const SPECIAL_ENTRY_SOURCES: Readonly<Record<string, string>> = {
  'P-01': 'router/guard.ts#buildLoginUrl —— 未登录守卫重定向登录页(登录页没有「点进来」的入口)',
  'P-08': 'pages/mine/** —— 「我的」页经营角色入口(tasks 4.5;可选页,非经营角色不可见)',
}

/** 一条已经由页面入口构造出来的 URL + 它来自哪个入口(失败时能说清是谁构造的) */
interface ConstructedUrl {
  readonly url: string
  readonly source: string
}

/* ────────────────────────── P-13 页的取数替身(只提供探针要过的两条读出) ────────────────────────── */

const orderItem = (orderId: string, status: OrderStatus): OrderItem => ({
  orderId,
  itemName: `商品 ${orderId}`,
  counterpartName: '对方名称',
  totalAmount: 10,
  status,
  createdAt: '2026-09-01T10:00:00Z',
})

/** P-13 用到的五个 operation;只有 `list` / `detail` / `events` 会被可达性探针触发 */
const orderApiStub = (): OrderApi => ({
  list: async (): Promise<OrderPage> => ({
    list: [orderItem(COMPLETED_ORDER_ID, 'COMPLETED'), orderItem(SHIPPED_ORDER_ID, 'SHIPPED')],
    total: 2,
    page: 1,
    pageSize: 20,
  }),
  detail: async (): Promise<OrderDetailResult> => ({
    order: {
      orderId: SHIPPED_ORDER_ID,
      itemId: ITEM_ID,
      itemName: '在途商品',
      qty: 1,
      totalAmount: 10,
      status: 'SHIPPED',
      createdAt: '2026-09-01T10:00:00Z',
      shippedAt: '2026-09-02T10:00:00Z',
    },
  }),
  events: async (): Promise<OrderEventsResult> => ({ orderId: SHIPPED_ORDER_ID, events: [] }),
  cancel: async (): Promise<OrderView> => {
    throw new Error('可达性探针不触发取消')
  },
  accept: async (): Promise<AcceptResult> => {
    throw new Error('可达性探针不触发确认收货')
  },
})

/* ────────────────────────── P-10 页的取数替身 ────────────────────────── */

/** 一个服务端标记可售的规格:购买入口据此从「不可点」变「可点」 */
const SKU_LIST: SkuList = {
  itemId: ITEM_ID,
  skus: [{ skuId: SKU_ID, spec: '500g/袋', price: '9.90', stock: 10, available: true }],
}

const REVIEW_PAGE: ItemReviewPage = {
  itemId: ITEM_ID,
  reviewCount: 0,
  page: 1,
  pageSize: 20,
  total: 0,
  items: [],
}

/* ────────────────────────── P-08 使用点:页面模块源码扫描 ────────────────────────── */

/** 应用页面源码根(单包运行 cwd = apps/miniprogram,仓库根运行也适用) */
const findPagesRoot = (): string => {
  let dir = process.cwd()
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = join(dir, 'apps', 'miniprogram', 'src', 'pages')
    if (existsSync(candidate)) return candidate
    dir = dirname(dir)
  }
  throw new Error('未找到 apps/miniprogram/src/pages,无法核对入口使用点')
}

/** 页面模块源码(递归;排除单测——单测里的路径字符串不构成入口) */
const collectPageModuleSources = (dir: string, acc: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      collectPageModuleSources(full, acc)
      continue
    }
    const isSource = name.endsWith('.ts') || name.endsWith('.vue')
    const isSpec = name.endsWith('.spec.ts') || name.endsWith('.test.ts')
    if (isSource && !isSpec) acc.push(full)
  }
  return acc
}

/**
 * P-08 的入口使用点:页面模块里出现 `PAGE_PATHS.merchantOcr`(或字面路径)即视为
 * 「有页面在构造 P-08 的 URL」。排除 P-08 页自身目录:页面引用自己的路径只为挂守卫,
 * 不构成从别处进来的入口。tasks 4.5 落地后本探针自动从空变非空,无需改本测试。
 */
const merchantOcrEntryUsagePoints = (): readonly string[] => {
  const root = findPagesRoot()
  const selfDir = join('merchant', 'ocr')
  const needles = ['PAGE_PATHS.merchantOcr', PAGE_PATHS.merchantOcr]
  const points = collectPageModuleSources(root)
    .filter((file) => !file.includes(selfDir))
    .filter((file) => needles.some((needle) => readFileSync(file, 'utf8').includes(needle)))
    .map((file) => `pages/${relative(root, file).replace(/\\/g, '/')}`)
  return [...new Set(points)]
}

/* ────────────────────────── 入口收集 ────────────────────────── */

/**
 * 逐个调用页面入口(常量或入口函数),把它实际构造出的 URL 收进同一个清单。
 * 任何入口都不硬编码「应该跳哪个页面」——paths 由页面模块自己给出。
 */
const collectConstructedUrls = async (): Promise<readonly ConstructedUrl[]> => {
  // 「我的」→ P-13:注入 navigate 以捕获真实 URL(不依赖 uni 运行时)
  const mineUrls: string[] = []
  const mine = createMineController({ navigate: (url) => mineUrls.push(url) })
  mine.openOrderList()

  // P-13 详情区 → P-09 / P-14:先让列表与详情就绪,再触发两个入口
  const orderUrls: string[] = []
  const order = createOrderListController({
    api: orderApiStub(),
    navigate: (url) => orderUrls.push(url),
    demo: false,
  })
  await order.start()
  await order.toggleDetail(SHIPPED_ORDER_ID)
  order.openLogistics()
  order.openReview(COMPLETED_ORDER_ID)

  // P-10 → P-12:选中可售规格后才允许 purchase
  const itemUrls: string[] = []
  const item = useItemDetail({
    fetchDetail: async () => ({}),
    fetchSkus: async () => SKU_LIST,
    fetchReviews: async () => REVIEW_PAGE,
    navigateTo: (url) => itemUrls.push(url),
  })
  await item.load({ itemId: ITEM_ID, skuId: SKU_ID })
  item.purchase()

  return [
    ...QUICK_ENTRIES.map((entry) => ({
      url: entry.path,
      source: `pages/home/quick-entries.ts#QUICK_ENTRIES(${entry.key})`,
    })),
    ...PRODUCT_ENTRIES.map((entry) => ({
      url: entry.path,
      source: `pages/home/quick-entries.ts#PRODUCT_ENTRIES(${entry.key})`,
    })),
    {
      url: homeMerchantDetailUrl(MERCHANT_ID),
      source: 'pages/home/detail-nav.ts#merchantDetailUrl(摘要卡)',
    },
    {
      url: shopsMerchantDetailUrl(MERCHANT_ID),
      source: 'pages/shops/detail-nav.ts#merchantDetailUrl(列表项)',
    },
    {
      url: rankingsMerchantDetailUrl(MERCHANT_ID),
      source: 'pages/rankings/detail-nav.ts#merchantDetailUrl(榜单条目)',
    },
    ...mineUrls.map((url) => ({ url, source: 'pages/mine/use-mine.ts#openOrderList' })),
    ...orderUrls.map((url) => ({
      url,
      source: 'pages/order/list-controller.ts#openLogistics/openReview',
    })),
    ...itemUrls.map((url) => ({ url, source: 'pages/item/use-item-detail.ts#purchase' })),
    // 特殊入口:P-01 由守卫重定向构造;P-02 是登录后无有效来路的兜底落点
    { url: buildLoginUrl(PAGE_PATHS.mine), source: 'router/guard.ts#buildLoginUrl(→ P-01)' },
    {
      url: resolvePostLoginRoute(null),
      source: 'router/guard.ts#resolvePostLoginRoute(无来路 → P-02 兜底)',
    },
    // 特殊入口:P-08 的经营角色入口尚未落地时,只可能找到使用点
    ...merchantOcrEntryUsagePoints().map((file) => ({
      url: PAGE_PATHS.merchantOcr,
      source: `${file}#PAGE_PATHS.merchantOcr`,
    })),
  ]
}

/** 探针只跑一次(多个用例共用同一份收集结果) */
let pending: Promise<readonly ConstructedUrl[]> | null = null
const constructedUrls = (): Promise<readonly ConstructedUrl[]> => {
  pending ??= collectConstructedUrls()
  return pending
}

/** path → 构造过它的入口来源列表 */
const coverageOf = (entries: readonly ConstructedUrl[]): ReadonlyMap<string, readonly string[]> => {
  const map = new Map<string, string[]>()
  for (const entry of entries) {
    const path = normalizePath(entry.url)
    map.set(path, [...(map.get(path) ?? []), entry.source])
  }
  return map
}

/** 缺入口时逐条列出路由名;特殊入口附上其来源,便于判断是「没接线」还是「还没做」 */
const describeMissing = (route: { id: string; title: string; path: string }): string => {
  const special = SPECIAL_ENTRY_SOURCES[route.id]
  return special === undefined
    ? `${route.id} ${route.title} ${route.path}`
    : `${route.id} ${route.title} ${route.path}(特殊入口未落地:${special})`
}

const declaredQueryKeys = (url: string): readonly string[] => [
  ...new URLSearchParams(url.split('?')[1] ?? '').keys(),
]

describe('页面互达:14 条注册路由全部有页内入口(任务 4.6)', () => {
  it('每条非 tab 路由都至少被一个页面入口构造过 URL', async () => {
    const entries = await constructedUrls()
    const covered = coverageOf(entries)

    // 被检对象就是注册表本身:4 个 tab + 10 条非 tab
    expect(PAGE_ROUTES).toHaveLength(14)

    const missing = PAGE_ROUTES.filter(
      (route) => route.kind !== 'tab' && !covered.has(route.path),
    ).map(describeMissing)

    // 失败信息即「缺入口的路由名」清单;为空才算可达性回归通过
    expect(missing).toEqual([])
  })

  it('4 条 tab 路由由 tabBar 常驻进入(其中 P-02 另有守卫兜底)', async () => {
    const covered = coverageOf(await constructedUrls())
    const tabBarPaths = pagesJson.tabBar.list.map((item) => `/${item.pagePath}`)
    const missing = PAGE_ROUTES.filter(
      (route) =>
        route.kind === 'tab' && !tabBarPaths.includes(route.path) && !covered.has(route.path),
    ).map(describeMissing)

    expect(missing).toEqual([])
  })

  it('P-01 登录页是特殊入口:由守卫重定向构造,没有「点进来」的入口', async () => {
    const entries = await constructedUrls()
    const loginEntries = entries.filter((entry) =>
      entry.source.startsWith('router/guard.ts#buildLoginUrl'),
    )

    expect(loginEntries.length).toBeGreaterThan(0)
    for (const entry of loginEntries) {
      expect(normalizePath(entry.url)).toBe(LOGIN_ROUTE)
      expect(findRoute(entry.url)?.id).toBe('P-01')
    }
    // 特殊入口清单正是这两条;再多一条说明有人把「没入口」当成了旁路
    expect(Object.keys(SPECIAL_ENTRY_SOURCES).sort()).toEqual(['P-01', 'P-08'])
  })

  it('入口构造的 URL 全部落在注册路由内,query 名不越出该路由登记的契约参数', async () => {
    const entries = await constructedUrls()

    const invalid = entries
      .filter((entry) => {
        const route = findRoute(entry.url)
        if (route === undefined) return true
        return declaredQueryKeys(entry.url).some((key) => !route.queryParams.includes(key))
      })
      .map((entry) => `${entry.source} → ${entry.url}`)

    expect(invalid).toEqual([])
  })

  it('关键入口带上契约参数(P-04 merchantId、P-09/P-14 orderId、P-12 itemId+skuId)', async () => {
    const entries = await constructedUrls()
    const urlsFrom = (prefix: string): readonly string[] =>
      entries.filter((entry) => entry.source.startsWith(prefix)).map((entry) => entry.url)

    // 三处进 P-04 的入口都必须带 merchantId
    for (const source of ['pages/home/', 'pages/shops/', 'pages/rankings/']) {
      const target = urlsFrom(source).find((url) => normalizePath(url) === PAGE_PATHS.shopDetail)
      expect(target, `${source} 没有构造 P-04 的 URL`).toBe(
        `${PAGE_PATHS.shopDetail}?merchantId=${MERCHANT_ID}`,
      )
    }

    // P-13 → P-09 / P-14:各带该订单的 orderId
    const orderUrls = urlsFrom('pages/order/list-controller.ts')
    expect(
      orderUrls.some(
        (url) =>
          normalizePath(url) === PAGE_PATHS.logistics &&
          url.includes(`orderId=${SHIPPED_ORDER_ID}`),
      ),
    ).toBe(true)
    expect(
      orderUrls.some(
        (url) =>
          normalizePath(url) === PAGE_PATHS.review && url.includes(`orderId=${COMPLETED_ORDER_ID}`),
      ),
    ).toBe(true)

    // P-10 → P-12:itemId + skuId 都来自页面状态
    expect(urlsFrom('pages/item/use-item-detail.ts')).toEqual([
      `${PAGE_PATHS.orderConfirm}?itemId=${ITEM_ID}&skuId=${SKU_ID}`,
    ])
    // P-06 → P-13:纯导航,不带多余 query
    expect(urlsFrom('pages/mine/use-mine.ts')).toEqual([PAGE_PATHS.orderList])
  })
})
