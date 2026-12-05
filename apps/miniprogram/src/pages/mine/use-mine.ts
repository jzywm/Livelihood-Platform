/**
 * 「我的」页(P-06)的状态机(任务 2.6;R8:逻辑在 `.ts`,`.vue` 只做装配)。
 *
 * 三个数据区**各自独立**的加载 / 就绪 / 错误 / 无权限态(验收「多数据区互不拖累」):
 * - 信用分:`/cred/score/mine`(只读本人,口径 P-24);
 * - 记账汇总:`/acc/wallet/summary`;
 * - 钱包流水:`/acc/wallet/flows`(分页;跨月复用同一 path,只改 query)。
 *
 * 另有两个**纯导航入口**,都不依赖上面三区的加载态(tasks 4.2 / 4.5):
 * - 我的订单 → P-13(`openOrderList`);
 * - 经营端证照上传 → P-08(`openMerchantOcr`,仅经营侧角色可见,非经营角色不渲染入口)。
 *
 * 错误文案统一走 `describeRequestError`(R8),不在页面里硬编码中文错误串;
 * 四态交给 `DataState.vue` 渲染,本文件只产出 `status` / `errorKind` / `message`。
 */

import { getPrimaryRole } from '@minsheng/shared'
import { reactive } from 'vue'
import { PAGE_PATHS, buildPageUrl } from '../../router'
import { describeRequestError } from '../../request'
import type { RequestErrorCopy } from '../../request'
import {
  FLOW_PAGE_SIZE,
  MONTH_COUNT,
  fetchScoreMine,
  fetchWalletFlows,
  fetchWalletSummary,
  formatMonthLabel,
  recentMonths,
  normalizePageSize,
} from './mine-data'
import type {
  MineDataDeps,
  MineRequest,
  MineRole,
  ScoreMineView,
  WalletFlowRow,
  WalletSummaryView,
} from './mine-data'
import { buildMerchantOcrUrl } from './merchant-entry'

/** 数据区状态:与 `DataState.vue` 的取值一致;空数据是「就绪但零行」,不占用独立状态 */
export type MineRegionStatus = 'loading' | 'ready' | 'error' | 'forbidden'

/** `DataState.vue` 只区分这两类错误 */
export type MineErrorKind = 'network' | 'service'

/** 一次取数失败落到页面上的三件事 */
export interface RegionFailure {
  readonly status: 'error' | 'forbidden'
  readonly errorKind: MineErrorKind
  readonly message: string
}

/**
 * 异常 → 数据区状态。
 * - `2002` 等无权限 → 无权限态,由 `DataState` 的 `permissionReason` 呈现原因;
 * - 传输层 / 超时 → 网络态;其余(业务码、HTTP 5xx 等)→ 服务态;
 * - 文案一律来自 `describeRequestError`,不在这里另起一套。
 */
export const toRegionFailure = (error: unknown): RegionFailure => {
  const copy: RequestErrorCopy = describeRequestError(error)
  if (copy.kind === 'forbidden') {
    return { status: 'forbidden', errorKind: 'service', message: copy.message }
  }
  const errorKind: MineErrorKind =
    copy.kind === 'network' || copy.kind === 'timeout' ? 'network' : 'service'
  return { status: 'error', errorKind, message: copy.message }
}

export interface ScoreRegion {
  status: MineRegionStatus
  errorKind: MineErrorKind
  message: string
  data: ScoreMineView | null
}

export interface SummaryRegion {
  status: MineRegionStatus
  errorKind: MineErrorKind
  message: string
  data: WalletSummaryView | null
}

export interface FlowsRegion {
  status: MineRegionStatus
  errorKind: MineErrorKind
  message: string
  /** 当前查询月份(`YYYY-MM`);切月只改这个值与 query,不改 path */
  month: string
  page: number
  pageSize: number
  total: number
  /** 是否还有下一页;由「已加载条数 < 总数」派生,无更多数据时不再发请求 */
  hasMore: boolean
  items: WalletFlowRow[]
  /** 翻页请求进行中(首屏加载用 `status`,翻页不打断已渲染列表) */
  loadingMore: boolean
  /** 翻页失败文案:保留已加载列表,只提示并允许重试 */
  loadMoreError: string
}

export interface MineMonthOption {
  readonly value: string
  readonly label: string
}

/**
 * P-08 入口的角色口径:**经营侧**才可见。
 * 只有 `MERCHANT` 进集合——`docs/api/04-接口文档.md:313`「经营端走 `manage` scope(角色 `MERCHANT`)」,
 * 六方角色的取值逐值照抄 `services/acc/docs/openapi.yaml` 的 `Role`。
 */
export const MERCHANT_ENTRY_ROLES: readonly MineRole[] = ['MERCHANT']

/** 六方角色全集(运行期收到契约外取值时按「无角色」处理,不猜) */
const MINE_ROLES: readonly MineRole[] = [
  'CONSUMER',
  'MERCHANT',
  'SUPPLIER',
  'WORKER',
  'REGULATOR',
  'OPERATOR',
]

/** 运行期取值 → 契约角色;非法 / 缺省一律 null(入口按不可见处理) */
export const toMineRole = (value: string | null | undefined): MineRole | null =>
  typeof value === 'string' && (MINE_ROLES as readonly string[]).includes(value)
    ? (value as MineRole)
    : null

/** 是否属于经营侧角色(P-08 入口的显隐判据) */
export const isMerchantEntryVisible = (role: MineRole | null): boolean =>
  role !== null && MERCHANT_ENTRY_ROLES.includes(role)

/**
 * 生产缺省的会话角色读取:读 `@minsheng/shared` 的内存会话(`getPrimaryRole`)。
 * 会话只持有令牌与角色、不落本地存储;契约里 `ClientSessionView.role` 就是该值的来源。
 */
const readSessionRole = (): MineRole | null => toMineRole(getPrimaryRole())

export interface MineController {
  readonly score: ScoreRegion
  readonly summary: SummaryRegion
  readonly flows: FlowsRegion
  readonly identity: IdentityRegion
  readonly monthOptions: readonly MineMonthOption[]
  /** 重新读一次会话角色(登录态变化后调用;纯读,不发请求) */
  refreshRole: () => void
  /** 「我的订单」入口(P-13):纯导航,不依赖本页三个数据区的加载态 */
  openOrderList: () => void
  /** 经营端证照入口(P-08):非经营角色直接返回(不跳转、不弹错) */
  openMerchantOcr: () => void
  /** 首屏三区并发加载;任一区失败只影响该区 */
  loadAll: () => Promise<void>
  reloadScore: () => Promise<void>
  reloadSummary: () => Promise<void>
  reloadFlows: () => Promise<void>
  selectMonth: (month: string) => Promise<void>
  loadMore: () => Promise<void>
}

/**
 * 入口可见性区:纯会话读,不发请求。
 * 用 `reactive` 而不是 `ref`:模板里 `controller.identity.merchantEntryVisible` 直接就是布尔值
 * (与 `score` / `summary` / `flows` 三个区同一取法)。
 */
export interface IdentityRegion {
  /** 当前会话角色;未知为 null */
  role: MineRole | null
  /** 经营端证照入口(P-08)是否可见:仅经营侧角色,未知 / 消费角色一律不可见 */
  merchantEntryVisible: boolean
}

export interface MineControllerOptions {
  /** 单测注入的请求实现;生产缺省走统一请求层 */
  readonly request?: MineRequest
  /** 单测固定「最近月份」的基准时刻 */
  readonly now?: () => number
  /** 跳转实现;缺省 `uni.navigateTo`(单测注入以断言 P-13 / P-08 落点) */
  readonly navigate?: (url: string) => void
  /** 会话角色读取器;缺省读 `@minsheng/shared` 的内存会话(单测注入固定角色) */
  readonly readRole?: () => MineRole | null
  readonly flowPageSize?: number
  readonly monthCount?: number
}

/**
 * 默认跳转:小程序页面栈页用 `uni.navigateTo`(tab 页才用 `switchTab`)。
 * P-13 / P-08 在 `src/router/routes.ts` 都注册为 `kind: 'stack'`,故走页面栈,不猜平台 API。
 */
const defaultNavigate = (url: string): void => {
  uni.navigateTo({ url })
}

/** 创建「我的」页状态机;返回的对象可直接交给 `MineView.vue` 装配 */
export const createMineController = (options: MineControllerOptions = {}): MineController => {
  const deps: MineDataDeps = options.request === undefined ? {} : { request: options.request }
  const navigate = options.navigate ?? defaultNavigate
  const pageSize = normalizePageSize(options.flowPageSize ?? FLOW_PAGE_SIZE)
  const monthValues = recentMonths((options.now ?? Date.now)(), options.monthCount ?? MONTH_COUNT)
  const monthOptions: readonly MineMonthOption[] = monthValues.map((value) => ({
    value,
    label: formatMonthLabel(value),
  }))

  const readRole = options.readRole ?? readSessionRole
  const identity = reactive<IdentityRegion>({
    role: readRole(),
    merchantEntryVisible: false,
  })
  /** 角色是纯会话读:同步一次即可决定 P-08 入口是否出现(未知 / 非经营一律不可见) */
  const refreshRole = (): void => {
    identity.role = readRole()
    identity.merchantEntryVisible = isMerchantEntryVisible(identity.role)
  }
  refreshRole()

  const score = reactive<ScoreRegion>({
    status: 'loading',
    errorKind: 'service',
    message: '',
    data: null,
  })
  const summary = reactive<SummaryRegion>({
    status: 'loading',
    errorKind: 'service',
    message: '',
    data: null,
  })
  const flows = reactive<FlowsRegion>({
    status: 'loading',
    errorKind: 'service',
    message: '',
    month: monthValues[0] ?? '',
    page: 1,
    pageSize,
    total: 0,
    hasMore: false,
    items: [],
    loadingMore: false,
    loadMoreError: '',
  })

  const reloadScore = async (): Promise<void> => {
    score.status = 'loading'
    score.message = ''
    try {
      score.data = await fetchScoreMine(deps)
      score.status = 'ready'
    } catch (error) {
      const failure = toRegionFailure(error)
      score.status = failure.status
      score.errorKind = failure.errorKind
      score.message = failure.message
    }
  }

  const reloadSummary = async (): Promise<void> => {
    summary.status = 'loading'
    summary.message = ''
    try {
      summary.data = await fetchWalletSummary(deps)
      summary.status = 'ready'
    } catch (error) {
      const failure = toRegionFailure(error)
      summary.status = failure.status
      summary.errorKind = failure.errorKind
      summary.message = failure.message
    }
  }

  /** 首屏 / 重试 / 切月共用:回到第 1 页并替换列表(一次请求) */
  const reloadFlows = async (): Promise<void> => {
    flows.status = 'loading'
    flows.message = ''
    flows.loadMoreError = ''
    flows.items = []
    flows.total = 0
    flows.hasMore = false
    flows.page = 1
    try {
      const page = await fetchWalletFlows(deps, {
        page: 1,
        pageSize: flows.pageSize,
        month: flows.month,
      })
      flows.items = [...page.items]
      flows.total = page.total
      flows.page = page.page
      flows.hasMore = page.items.length > 0 && page.items.length < page.total
      flows.status = 'ready'
    } catch (error) {
      const failure = toRegionFailure(error)
      flows.status = failure.status
      flows.errorKind = failure.errorKind
      flows.message = failure.message
    }
  }

  /** 切月:同一分页 path,只把 query 的 from/to 换成目标月份,页码回 1 */
  const selectMonth = async (month: string): Promise<void> => {
    if (month === flows.month && flows.status === 'loading') return
    flows.month = month
    await reloadFlows()
  }

  /** 翻页:page 递增;没有下一页时直接返回,不发请求 */
  const loadMore = async (): Promise<void> => {
    if (flows.status !== 'ready' || !flows.hasMore || flows.loadingMore) return
    flows.loadingMore = true
    flows.loadMoreError = ''
    const nextPage = flows.page + 1
    try {
      const page = await fetchWalletFlows(deps, {
        page: nextPage,
        pageSize: flows.pageSize,
        month: flows.month,
      })
      flows.items = [...flows.items, ...page.items]
      flows.total = page.total
      flows.page = page.page
      flows.hasMore = page.items.length > 0 && flows.items.length < page.total
    } catch (error) {
      flows.loadMoreError = describeRequestError(error).message
    } finally {
      flows.loadingMore = false
    }
  }

  const loadAll = async (): Promise<void> => {
    // 角色是纯会话读,不发请求:首屏顺带刷新一次,登录态变化后入口即时跟随
    refreshRole()
    await Promise.all([reloadScore(), reloadSummary(), reloadFlows()])
  }

  /**
   * 「我的」→ 我的订单(P-13)。
   * 落点只用 `src/router` 的注册路径、URL 由 `buildPageUrl` 生成(页面不手拼串);
   * 入口不读任何接口,三个数据区全部失败时仍可点(spec「页面互达」)。
   */
  const openOrderList = (): void => {
    navigate(buildPageUrl(PAGE_PATHS.orderList))
  }

  /**
   * 「我的」→ 经营端证照上传(P-08,可选页)。
   * 仅经营侧角色可见;非经营角色 / 角色未知时直接返回,**不跳转、不弹错**
   * (spec「不可进入的入口不可点」;入口本身在视图层也不渲染)。
   */
  const openMerchantOcr = (): void => {
    if (!identity.merchantEntryVisible) return
    navigate(buildMerchantOcrUrl())
  }

  return {
    score,
    summary,
    flows,
    identity,
    monthOptions,
    refreshRole,
    openOrderList,
    openMerchantOcr,
    loadAll,
    reloadScore,
    reloadSummary,
    reloadFlows,
    selectMonth,
    loadMore,
  }
}
