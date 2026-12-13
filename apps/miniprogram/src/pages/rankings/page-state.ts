/**
 * P-05 红黑榜页面状态(任务 2.5;R8:逻辑在本文件,`.vue` 只装配)。
 *
 * 职责只有四件:
 * 1. 持有筛选 / 分页状态,并把它们归一成契约查询参数(见 `params.ts`);
 * 2. 通过 `fetchPage`(生产为 `data.ts` 的 `request()` 通道)取一页;
 * 3. 把结果映射成 `DataState.vue` 认的四态:`loading` / `ready` / `empty` / `error` / `forbidden`;
 * 4. 错误文案只走 `describeRequestError()`,本文件不自拟第二份业务码文案表。
 *
 * 口径:
 * - 切换红黑榜 / 切换主体类型 / 改品类 / 翻页都回归到同一份查询状态,**筛选变化回到第 1 页**
 *   (spec「红黑榜切换」:切到黑榜后以黑榜口径重新加载并回到第一页);
 * - 非法参数在 `start()` 内被归一回默认,不抛错、不告警,照常发请求(spec「非法参数回退」);
 * - 四个契约参数之外的键不会出现在请求上(口径 P-14);队列 / 分流一类的值契约没有,不参与
 *   状态(口径 P-19);
 * - 后发请求覆盖先发请求:过期响应按序号丢弃,避免快速切换时旧榜单回填。
 */

import { formatDate } from '@minsheng/shared'
import { computed, ref } from 'vue'
import { describeRequestError } from '../../request'
import type { RequestErrorCopy } from '../../request'
import { FIRST_PAGE } from '../../router'
import { createRequestSeq } from '../../utils/request-seq'
import { fetchRedBlackPage } from './data'
import type { RankingsFetcher, RedBlackItem } from './data'
import {
  LIST_TYPE_LABELS,
  normalizeCategory,
  normalizeRankingsQuery,
  otherListType,
} from './params'
import type { RankingsQuery, RawQuery, RedBlackListType, ScoreSubjectType } from './params'

/** `DataState.vue` 认的五个状态名 */
export type RankingsDataState = 'loading' | 'ready' | 'empty' | 'error' | 'forbidden'

/** `DataState.vue` 的错误态只分网络与服务两类 */
export type RankingsErrorKind = 'network' | 'service'

/** 控制器装配项:单测注入 `fetchPage` 替身,生产用默认的契约取数 */
export interface RankingsControllerOptions {
  /** `onLoad` 收到的原始 query;缺省为空(全部走默认值) */
  readonly rawQuery?: RawQuery
  /** 取一页的实现;缺省 `fetchRedBlackPage` */
  readonly fetchPage?: RankingsFetcher
}

/**
 * 契约 `updatedAt`(date-time)只展示日期部分,但 MUST 按 `Asia/Shanghai` 换算后再取日期。
 *
 * spec「时间展示口径」:所有面向用户的服务端时间统一按东八区展示,MUST NOT 直接截取 UTC
 * 字面量(`2026-01-15T22:30:00Z` 是东八区的 `2026-01-16`)。口径与订单 / 商品 / 我的 /
 * 物流同源,统一走 `@minsheng/shared` 的 `formatDate`(design D2)。
 *
 * 空值保持空串(模板 `v-if` 据此隐藏该行),非法值按公约落占位符 `—`。
 */
export const formatUpdatedAt = (updatedAt: string | undefined): string => {
  if (updatedAt === undefined) return ''
  return formatDate(updatedAt)
}

/** 建一个红黑榜页控制器;页面与单测共用同一份实现 */
export const createRankingsController = (options: RankingsControllerOptions = {}) => {
  const initial = normalizeRankingsQuery(options.rawQuery ?? {})
  const fetchPage = options.fetchPage ?? fetchRedBlackPage

  const listType = ref<RedBlackListType>(initial.listType)
  const subjectType = ref<ScoreSubjectType>(initial.type)
  const category = ref<string | undefined>(initial.category)
  const page = ref(initial.page)
  const pageSize = ref(initial.pageSize)

  const state = ref<RankingsDataState>('loading')
  const items = ref<RedBlackItem[]>([])
  const total = ref(0)
  const errorCopy = ref<RequestErrorCopy | null>(null)

  /**
   * 列表并发守卫(D4 / 任务 1.3 的公约):每次请求换新号,旧响应整份丢弃。
   * 实例必须是本控制器私有的闭包状态,不得放模块级变量,否则两个榜单会互相作废在途请求。
   */
  const requestSeq = createRequestSeq()

  /** 当前查询:键集合与契约五参数一致,`category` 无筛选时不出现 */
  const query = computed<RankingsQuery>(() =>
    category.value === undefined
      ? { page: page.value, pageSize: pageSize.value, type: subjectType.value, listType: listType.value }
      : {
          page: page.value,
          pageSize: pageSize.value,
          type: subjectType.value,
          listType: listType.value,
          category: category.value,
        },
  )

  const totalPages = computed(() =>
    Math.max(FIRST_PAGE, Math.ceil(total.value / Math.max(FIRST_PAGE, pageSize.value))),
  )
  const canPrev = computed(() => page.value > FIRST_PAGE)
  const canNext = computed(() => page.value < totalPages.value)
  const errorKind = computed<RankingsErrorKind>(() =>
    errorCopy.value?.kind === 'network' || errorCopy.value?.kind === 'timeout'
      ? 'network'
      : 'service',
  )
  const permissionReason = computed(
    () => errorCopy.value?.message ?? '当前账号无权查看该榜单，请联系管理员开通权限。',
  )

  /** 空态引导:切到另一榜(spec「空态必带引导动作」) */
  const emptyActionText = computed(
    () => `看看${LIST_TYPE_LABELS[otherListType(listType.value)]}`,
  )
  const emptyAction = (): Promise<void> => switchListType()

  /** 取当前查询对应的一页并写四态 */
  const load = async (): Promise<void> => {
    const token = requestSeq.next()
    state.value = 'loading'
    errorCopy.value = null
    try {
      const result = await fetchPage(query.value)
      // 旧响应到达:不写 items / total / state,整份丢弃(design D4)
      if (!requestSeq.isCurrent(token)) return
      items.value = result.list ?? []
      total.value = result.total ?? 0
      state.value = items.value.length === 0 ? 'empty' : 'ready'
    } catch (error) {
      // 旧响应失败同样丢弃:不写 errorCopy,也不改四态
      if (!requestSeq.isCurrent(token)) return
      const copy = describeRequestError(error)
      errorCopy.value = copy
      state.value = copy.kind === 'forbidden' ? 'forbidden' : 'error'
    }
  }

  /** 重试:沿用当前查询 */
  const retry = (): Promise<void> => load()

  /** `onLoad` 入口:归一 query(非法值回退默认、不报错)后取第一页 */
  const start = async (raw: RawQuery = {}): Promise<void> => {
    const normalized = normalizeRankingsQuery(raw)
    listType.value = normalized.listType
    subjectType.value = normalized.type
    category.value = normalized.category
    page.value = normalized.page
    pageSize.value = normalized.pageSize
    await load()
  }

  /** 切红黑榜:重新加载并回到第 1 页 */
  const switchListType = async (next?: RedBlackListType): Promise<void> => {
    listType.value = next ?? otherListType(listType.value)
    page.value = FIRST_PAGE
    await load()
  }

  /** 切主体类型:重新加载并回到第 1 页 */
  const selectSubjectType = async (next: ScoreSubjectType): Promise<void> => {
    subjectType.value = next
    page.value = FIRST_PAGE
    await load()
  }

  /**
   * 改品类:去空白后重新加载并回到第 1 页(口径 P-21:自由文本,不校验码表)。
   *
   * BUG-003:`confirm` 与 `blur` 是同一个提交动作的两条触发路径,页面会把同一次提交收到
   * 两次。这里按「值比对」去重——归一后与上次已提交值相同就不再发请求;不做时间窗去抖,
   * 免得把用户正常的重试也吞掉。超长值由 `normalizeCategory` 按契约 `maxLength` 截断,
   * 不会原样进 query(BUG-004)。
   */
  const setCategory = async (next: string): Promise<void> => {
    const normalized = normalizeCategory(next)
    if (normalized === category.value) return
    category.value = normalized
    page.value = FIRST_PAGE
    await load()
  }

  /** 翻页:夹在 [1, totalPages] 内再取数 */
  const goToPage = async (target: number): Promise<void> => {
    if (!Number.isFinite(target)) return
    const next = Math.min(Math.max(Math.trunc(target), FIRST_PAGE), totalPages.value)
    if (next === page.value) return
    page.value = next
    await load()
  }

  return {
    query,
    listType,
    subjectType,
    category,
    page,
    pageSize,
    state,
    items,
    total,
    totalPages,
    canPrev,
    canNext,
    errorKind,
    permissionReason,
    emptyActionText,
    emptyAction,
    start,
    load,
    retry,
    switchListType,
    selectSubjectType,
    setCategory,
    goToPage,
  }
}

export type RankingsController = ReturnType<typeof createRankingsController>
