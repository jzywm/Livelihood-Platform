/**
 * P-03 找好店页面状态机(任务 2.3;R8:逻辑放 TS,`.vue` 只装配)。
 *
 * 职责:
 * - 首次加载、筛选、清除筛选、重试、加载下一页的**唯一**入口(页面不各写一份);
 * - 四态映射:加载中 / 就绪 / 空结果(必须带「清除筛选」引导)/ 错误 / 无权限;
 * - 错误文案只用 `describeRequestError`,不在页面里另造业务码文案表;
 * - 分页:第 2 页请求携带 `page=2`;无更多数据(`page * pageSize >= total`)时不再发请求;
 * - 信用分降序是**服务端序**:`items` 原样保存接口返回顺序,本文件不排序、不改语义;
 * - 非法最低信用分:就地提示并阻止本次筛选,不发请求、不动列表(BUG-005);
 * - 加载更多失败:只写增量错误,保留已加载列表,重试仍请求 `page + 1`(BUG-015)。
 *
 * 依赖以 `fetchPage` 注入,单测用内存 loader 断言「发了哪些参数」,生产由页面接
 * `fetchMerchantsPage`(统一请求层)。
 */

import { computed, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { describeRequestError } from '../../request'
import { applyIfCurrent, createRequestSeq } from '../../utils/request-seq'
import type { MerchantListItem, MerchantsPageLoader } from './merchants'
import {
  DEFAULT_SHOPS_QUERY_PARAMS,
  buildMerchantsQuery,
  checkShopsMinScore,
  normalizeShopsParams,
} from './params'
import type { ShopsFilterInput, ShopsQueryParams } from './params'

/** 四态容器的状态名(与 `DataState.vue` 的 `DataStateName` 同值) */
export type ShopsPageStatus = 'loading' | 'ready' | 'empty' | 'error' | 'forbidden'

/** 错误态只区分「网络」与「服务」两类文案(与 `DataState` 的 `errorKind` 同值) */
export type ShopsErrorKind = 'network' | 'service'

/** 页面装配依赖 */
export interface ShopsPageDeps {
  readonly fetchPage: MerchantsPageLoader
}

/** 页面状态机的对外形状(refs 由页面解构后交给模板自动解包) */
export interface ShopsPage {
  readonly params: Ref<ShopsQueryParams>
  readonly items: Ref<MerchantListItem[]>
  readonly status: Ref<ShopsPageStatus>
  readonly errorKind: Ref<ShopsErrorKind>
  readonly errorMessage: Ref<string>
  readonly permissionReason: Ref<string>
  readonly total: Ref<number>
  readonly loadingMore: Ref<boolean>
  /** 最低信用分非法时的就地提示(非空即表示本次筛选被拦下,列表仍是原样) */
  readonly minScoreError: Ref<string>
  /** 加载更多的增量错误(非空即表示上一页失败;整页状态与已加载列表不受影响) */
  readonly loadMoreError: Ref<string>
  readonly hasMore: ComputedRef<boolean>
  /** 按当前参数加载第 1 页(首次进入 / 重试用) */
  readonly load: () => Promise<void>
  /** 加载下一页;无更多数据或正在加载时不发请求 */
  readonly loadMore: () => Promise<void>
  /** 增量失败后的重试:仍请求 `page + 1`,不回第 1 页 */
  readonly retryLoadMore: () => Promise<void>
  /** 应用一组筛选(内部归一并把页码归 1;最低信用分非法时只提示、不发请求) */
  readonly applyFilters: (input?: ShopsFilterInput) => Promise<void>
  /** 清除筛选:参数复位到默认并重新请求(空结果页的动作) */
  readonly clearFilters: () => Promise<void>
  /** 按当前筛选从第 1 页重试 */
  readonly retry: () => Promise<void>
}

interface ShopsErrorView {
  readonly state: 'error' | 'forbidden'
  readonly kind: ShopsErrorKind
  readonly message: string
  readonly permissionReason: string
}

/**
 * 异常 → 四态视图。
 * 文案一律取 `describeRequestError`(未认证 / 限流 / 服务端信封 message 同源);
 * 403 走无权限态,其余按网络 / 服务两档落错误态。
 */
const toErrorView = (error: unknown): ShopsErrorView => {
  const copy = describeRequestError(error)
  if (copy.kind === 'forbidden') {
    return {
      state: 'forbidden',
      kind: 'service',
      message: copy.message,
      permissionReason: copy.message,
    }
  }
  return {
    state: 'error',
    kind: copy.kind === 'network' || copy.kind === 'timeout' ? 'network' : 'service',
    message: copy.message,
    permissionReason: '',
  }
}

/** 一页的条数:契约 `list` 可选,缺字段按空数组兜底,不崩在渲染期 */
const listOf = (page: { list?: MerchantListItem[] }): MerchantListItem[] => page.list ?? []

/** 有更多页:优先用契约 `total`;`total` 缺失 / 为 0 时退回「本页是否满页」 */
const computeHasMore = (
  status: ShopsPageStatus,
  params: ShopsQueryParams,
  loaded: number,
  total: number,
): boolean => {
  if (status !== 'ready' || loaded === 0) return false
  if (total > 0) return params.page * params.pageSize < total
  return loaded >= params.pageSize
}

/**
 * 创建页面状态机。
 *
 * 并发口径(design D4):重载与加载更多共用**同一个** `guard`,每次请求开始时 `next()` 取号;
 * 旧响应到达时序号已变即整份丢弃——不写 `items`、不写 `page`、不写 `error`。
 */
export const createShopsPage = (deps: ShopsPageDeps): ShopsPage => {
  const params = ref<ShopsQueryParams>({ ...DEFAULT_SHOPS_QUERY_PARAMS })
  const items = ref<MerchantListItem[]>([])
  const status = ref<ShopsPageStatus>('loading')
  const errorKind = ref<ShopsErrorKind>('service')
  const errorMessage = ref('')
  const permissionReason = ref('')
  const total = ref(0)
  const loadingMore = ref(false)
  const minScoreError = ref('')
  const loadMoreError = ref('')

  /** 每份列表私有,不得提到模块级(design D4) */
  const guard = createRequestSeq()

  const applyError = (error: unknown): void => {
    const view = toErrorView(error)
    status.value = view.state
    errorKind.value = view.kind
    errorMessage.value = view.message
    permissionReason.value = view.permissionReason
  }

  /** 重载第 1 页(唯一会重置列表的入口) */
  const loadWith = async (next: ShopsQueryParams): Promise<void> => {
    params.value = next
    const token = guard.next()
    status.value = 'loading'
    loadingMore.value = false
    errorMessage.value = ''
    permissionReason.value = ''
    loadMoreError.value = ''
    // 重新筛选即离开上一轮输入错误;非法输入在 `applyFilters` 里提前返回,不会走到这里
    minScoreError.value = ''
    try {
      const page = await deps.fetchPage(buildMerchantsQuery(next))
      applyIfCurrent(guard, token, () => {
        // 顺序原样保存:信用分降序由服务端给出,这里不排序(口径 P-18 / spec「结果按信用分降序」)
        const list = listOf(page)
        items.value = list
        total.value = page.total
        status.value = list.length === 0 ? 'empty' : 'ready'
      })
    } catch (error) {
      applyIfCurrent(guard, token, () => applyError(error))
    }
  }

  const load = (): Promise<void> => loadWith(params.value)

  const retry = (): Promise<void> => loadWith({ ...params.value, page: DEFAULT_SHOPS_QUERY_PARAMS.page })

  const applyFilters = async (input: ShopsFilterInput = {}): Promise<void> => {
    // spec「非法信用分就地提示」/ BUG-005:非法值必须就地提示并阻止本次筛选,
    // MUST NOT 静默丢弃后照常请求(那会让用户以为按该下限筛过了)。不发请求也不动列表。
    const minScore = checkShopsMinScore(input.minScore)
    if (!minScore.ok) {
      minScoreError.value = minScore.message
      return
    }
    await loadWith(
      normalizeShopsParams({
        ...input,
        minScore: minScore.value,
        // 筛选变化必须回第 1 页:否则会拿旧页码请求新组合的第 N 页,可能直接落空页
        page: DEFAULT_SHOPS_QUERY_PARAMS.page,
        // 页面不提供页大小控件,沿用当前值(首次即契约默认 20)
        pageSize: input.pageSize ?? params.value.pageSize,
      }),
    )
  }

  const clearFilters = (): Promise<void> =>
    loadWith({ ...DEFAULT_SHOPS_QUERY_PARAMS })

  /**
   * 请求下一页(内部实现:`loadMore` 与 `retryLoadMore` 共用,保证重试仍取同一页)。
   * 失败只写 `loadMoreError`,不碰 `status` / `items`(design D5)。
   */
  const requestNextPage = async (): Promise<void> => {
    const nextPage = params.value.page + 1
    const token = guard.next()
    loadingMore.value = true
    loadMoreError.value = ''
    try {
      const page = await deps.fetchPage(buildMerchantsQuery({ ...params.value, page: nextPage }))
      applyIfCurrent(guard, token, () => {
        const list = listOf(page)
        if (list.length === 0) {
          // 空页:收敛「还有更多」,避免反复点「加载更多」空转
          total.value = items.value.length
          return
        }
        items.value = [...items.value, ...list]
        params.value = { ...params.value, page: nextPage }
        total.value = page.total
      })
    } catch (error) {
      applyIfCurrent(guard, token, () => {
        // 增量错误:整页仍是 ready,已加载的列表原样保留,底部就地给重试
        loadMoreError.value = describeRequestError(error).message
      })
    } finally {
      if (guard.isCurrent(token)) loadingMore.value = false
    }
  }

  const loadMore = async (): Promise<void> => {
    if (status.value !== 'ready' || loadingMore.value || !hasMore.value) return
    await requestNextPage()
  }

  /** 重试加载更多:跳过 `hasMore` 判断(失败时它仍为 true,但这里不依赖它),页码仍是 `page + 1` */
  const retryLoadMore = async (): Promise<void> => {
    if (status.value !== 'ready' || loadingMore.value) return
    await requestNextPage()
  }

  const hasMore = computed<boolean>(() =>
    computeHasMore(status.value, params.value, items.value.length, total.value),
  )

  return {
    params,
    items,
    status,
    errorKind,
    errorMessage,
    permissionReason,
    total,
    loadingMore,
    minScoreError,
    loadMoreError,
    hasMore,
    load,
    loadMore,
    retryLoadMore,
    applyFilters,
    clearFilters,
    retry,
  }
}
