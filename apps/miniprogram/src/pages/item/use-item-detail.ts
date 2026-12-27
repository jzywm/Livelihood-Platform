/**
 * P-10 商品详情页装配逻辑(任务 2.8;R8:逻辑在本文件,`.vue` 只装配)。
 *
 * 三条链路**独立装载、互不拖累**:
 * - 主信息:`GET /prod/items/{itemId}`;
 * - SKU 与库存:`GET /prod/items/{itemId}/skus`;
 * - 评价摘要 + 列表:`GET /prod/items/{itemId}/reviews`。
 *
 * 任一链路失败只把自己的区块置为错误态(文案一律来自 `describeRequestError`),
 * 其余区块照常 `ready`;重试也只重载本区。
 *
 * 购买入口:全部 SKU 均不可售(服务端派生 `available` 全为 false)时按钮 `disabled`,
 * `purchase()` 直接返回,不产生任何跳转副作用。本期**不扣库存**、下单只读商品(口径 P-33),
 * 因此页面没有「扣减 / 回补」类动作或文案。
 */

import { computed, shallowRef } from 'vue'
import type { ComputedRef } from 'vue'
import type { RequestErrorCopy } from '../../request'
import { describeRequestError } from '../../request'
import { PAGE_PATHS, buildPageUrl, reLaunchTo } from '../../router'
import type { RawQuery } from '../../router'
import { tryRuntime } from '../../runtime/uni'
import {
  fetchItemDetail,
  fetchItemReviews,
  fetchItemSkus,
  type ItemDetailResult,
  type ItemReviewPage,
  type SkuList,
} from './data'
import {
  isAllSoldOut,
  selectInitialSku,
  toItemMainView,
  toReviewItemViews,
  toReviewSummaryView,
  toSkuOptionViews,
} from './detail'
import type {
  DataErrorKind,
  ItemMainView,
  ReviewItemView,
  ReviewSummaryView,
  SectionState,
  SkuOptionView,
} from './detail'
import { parseItemDetailQuery } from './params'

/** 页面可用的状态与动作(模板只从这里取值,不直接调端点) */
export interface ItemDetailModel {
  /** 缺参时 null:页面呈现「缺少商品参数」,不发请求、不白屏 */
  readonly itemId: string | null
  readonly missingParam: boolean
  readonly mainState: SectionState
  readonly mainErrorKind: DataErrorKind
  readonly mainErrorMessage: string | null
  readonly main: ItemMainView | null
  readonly skuState: SectionState
  readonly skuErrorKind: DataErrorKind
  readonly skuErrorMessage: string | null
  readonly skus: readonly SkuOptionView[]
  readonly selectedSkuId: string | null
  readonly selectedSku: SkuOptionView | null
  /** 全部规格均被服务端标记为不可售 */
  readonly allSoldOut: boolean
  /** 选中的规格可售才为 true(全售罄 → false → 购买入口 disabled) */
  readonly canPurchase: boolean
  readonly reviewState: SectionState
  readonly reviewErrorKind: DataErrorKind
  readonly reviewErrorMessage: string | null
  readonly reviewSummary: ReviewSummaryView | null
  readonly reviews: readonly ReviewItemView[]
}

/** 单测注入点;不注入时走真实端点与真实跳转 */
export interface ItemDetailPageDeps {
  readonly fetchDetail?: (itemId: string) => Promise<ItemDetailResult>
  readonly fetchSkus?: (itemId: string) => Promise<SkuList>
  readonly fetchReviews?: (itemId: string) => Promise<ItemReviewPage>
  readonly navigateTo?: (url: string) => void
  readonly goHome?: () => void
}

/** 页面控制器 */
export interface ItemDetailPage {
  readonly model: ComputedRef<ItemDetailModel>
  readonly load: (query?: RawQuery) => Promise<void>
  readonly retryMain: () => Promise<void>
  readonly retrySku: () => Promise<void>
  readonly retryReviews: () => Promise<void>
  readonly selectSku: (skuId: string) => void
  readonly purchase: () => void
  readonly goHome: () => void
}

/** 小程序运行时的 `uni.navigateTo`(jsdom 下单测没有 `uni`,按可选读) */
interface MiniProgramRuntime {
  navigateTo?: (options: { url: string }) => unknown
}

const readRuntime = (): MiniProgramRuntime | undefined =>
  tryRuntime<MiniProgramRuntime>('pages/item/use-item-detail') ?? undefined

/** 缺省跳转:目标页已在 `router` 注册(P-12),失败不改变页面状态 */
const navigateToRoute = (url: string): void => {
  const navigate = readRuntime()?.navigateTo
  if (navigate === undefined) return
  try {
    navigate({ url })
  } catch {
    // 跳转失败不改写页面状态:购买入口仍在原位,用户可重试
  }
}

/** 错误 → 四态容器的两档文案档位:只有网络 / 超时算网络错误 */
const toDataErrorKind = (copy: RequestErrorCopy | null): DataErrorKind =>
  copy?.kind === 'network' || copy?.kind === 'timeout' ? 'network' : 'service'

const toErrorCopy = (error: unknown): RequestErrorCopy | null =>
  error === null ? null : describeRequestError(error)

/**
 * 建一个商品详情页控制器。
 *
 * `load` 只应由 `onLoad` 调一次;页内重试走 `retryMain` / `retrySku` / `retryReviews`,
 * 复用同一个 `itemId`,不重新解析 query、不改参数名。
 */
export const useItemDetail = (deps: ItemDetailPageDeps = {}): ItemDetailPage => {
  const fetchDetail = deps.fetchDetail ?? fetchItemDetail
  const fetchSkus = deps.fetchSkus ?? fetchItemSkus
  const fetchReviews = deps.fetchReviews ?? fetchItemReviews
  const navigate = deps.navigateTo ?? navigateToRoute
  const goHomeAction = deps.goHome ?? (() => reLaunchTo(PAGE_PATHS.home))

  const itemId = shallowRef<string | null>(null)
  const requestedSkuId = shallowRef<string | null>(null)
  const missingParam = shallowRef(false)

  const mainState = shallowRef<SectionState>('loading')
  const mainData = shallowRef<ItemMainView | null>(null)
  const mainError = shallowRef<unknown>(null)

  const skuState = shallowRef<SectionState>('loading')
  const skuList = shallowRef<readonly SkuOptionView[]>([])
  const selectedSkuId = shallowRef<string | null>(null)
  const skuError = shallowRef<unknown>(null)

  const reviewState = shallowRef<SectionState>('loading')
  const reviewSummary = shallowRef<ReviewSummaryView | null>(null)
  const reviewItems = shallowRef<readonly ReviewItemView[]>([])
  const reviewError = shallowRef<unknown>(null)

  let mainSeq = 0
  let skuSeq = 0
  let reviewSeq = 0

  /** 主信息独立装载:失败只改主信息区 */
  const loadMain = async (id: string): Promise<void> => {
    const seq = ++mainSeq
    mainState.value = 'loading'
    mainError.value = null
    try {
      const result = await fetchDetail(id)
      if (seq !== mainSeq) return
      const view = toItemMainView(result)
      mainData.value = view
      mainState.value = view === null ? 'empty' : 'ready'
    } catch (error) {
      if (seq !== mainSeq) return
      mainData.value = null
      mainError.value = error
      mainState.value = 'error'
    }
  }

  /** SKU 独立装载:可售状态只取服务端 `available`,不按 `stock` 重算 */
  const loadSkus = async (id: string, preferredSkuId: string | null): Promise<void> => {
    const seq = ++skuSeq
    skuState.value = 'loading'
    skuError.value = null
    try {
      const result = await fetchSkus(id)
      if (seq !== skuSeq) return
      const rawSkus = result.skus ?? []
      const views = toSkuOptionViews(rawSkus)
      skuList.value = views
      selectedSkuId.value = selectInitialSku(rawSkus, preferredSkuId)?.skuId ?? null
      skuState.value = views.length === 0 ? 'empty' : 'ready'
    } catch (error) {
      if (seq !== skuSeq) return
      skuList.value = []
      selectedSkuId.value = null
      skuError.value = error
      skuState.value = 'error'
    }
  }

  /** 评价独立装载:摘要与列表同一响应;列表为空是空态,摘要仍渲染 */
  const loadReviews = async (id: string): Promise<void> => {
    const seq = ++reviewSeq
    reviewState.value = 'loading'
    reviewError.value = null
    try {
      const page = await fetchReviews(id)
      if (seq !== reviewSeq) return
      reviewSummary.value = toReviewSummaryView(page)
      reviewItems.value = toReviewItemViews(page)
      reviewState.value = reviewItems.value.length === 0 ? 'empty' : 'ready'
    } catch (error) {
      if (seq !== reviewSeq) return
      reviewSummary.value = null
      reviewItems.value = []
      reviewError.value = error
      reviewState.value = 'error'
    }
  }

  /** 一次解析 query,三条链路并发独立装载(单个失败不影响其余 Promise) */
  const load = async (query: RawQuery = {}): Promise<void> => {
    const parsed = parseItemDetailQuery(query)

    // 先作废上一轮所有在途请求,避免晚到的旧响应覆盖新一轮状态
    mainSeq += 1
    skuSeq += 1
    reviewSeq += 1

    mainData.value = null
    mainError.value = null
    skuList.value = []
    selectedSkuId.value = null
    skuError.value = null
    reviewSummary.value = null
    reviewItems.value = []
    reviewError.value = null

    if (parsed === null) {
      // 缺 itemId:不发任何请求,落专用缺参态(不白屏、不猜商品)
      itemId.value = null
      requestedSkuId.value = null
      missingParam.value = true
      mainState.value = 'empty'
      skuState.value = 'empty'
      reviewState.value = 'empty'
      return
    }

    missingParam.value = false
    itemId.value = parsed.itemId
    requestedSkuId.value = parsed.skuId
    mainState.value = 'loading'
    skuState.value = 'loading'
    reviewState.value = 'loading'

    await Promise.all([
      loadMain(parsed.itemId),
      loadSkus(parsed.itemId, parsed.skuId),
      loadReviews(parsed.itemId),
    ])
  }

  const retryMain = async (): Promise<void> => {
    if (itemId.value === null) return
    await loadMain(itemId.value)
  }

  const retrySku = async (): Promise<void> => {
    if (itemId.value === null) return
    await loadSkus(itemId.value, requestedSkuId.value)
  }

  const retryReviews = async (): Promise<void> => {
    if (itemId.value === null) return
    await loadReviews(itemId.value)
  }

  /** 切换规格:服务端标记不可售的规格不可选(spec「不可售 SKU 呈不可选态」) */
  const selectSku = (skuId: string): void => {
    const target = skuList.value.find((sku) => sku.skuId === skuId)
    if (target === undefined || target.available !== true) return
    selectedSkuId.value = target.skuId
  }

  const selectedSku = computed<SkuOptionView | null>(
    () => skuList.value.find((sku) => sku.skuId === selectedSkuId.value) ?? null,
  )

  const allSoldOut = computed<boolean>(() => isAllSoldOut(skuList.value))

  /** 购买入口可点 = 选中规格存在且被服务端标记可售;全售罄时必然 false */
  const canPurchase = computed<boolean>(() => selectedSku.value?.available === true)

  /**
   * 购买入口:只在可售时跳 P-12 下单确认页(P-12 query = `itemId` + `skuId`)。
   * 不可售时直接返回,无任何跳转副作用。本期不扣库存(口径 P-33),本动作只读商品。
   */
  const purchase = (): void => {
    const id = itemId.value
    const sku = selectedSku.value
    if (!canPurchase.value || id === null || sku === null) return
    navigate(buildPageUrl(PAGE_PATHS.orderConfirm, { itemId: id, skuId: sku.skuId }))
  }

  const goHome = (): void => {
    goHomeAction()
  }

  const mainErrorCopy = computed<RequestErrorCopy | null>(() => toErrorCopy(mainError.value))
  const skuErrorCopy = computed<RequestErrorCopy | null>(() => toErrorCopy(skuError.value))
  const reviewErrorCopy = computed<RequestErrorCopy | null>(() => toErrorCopy(reviewError.value))

  const model = computed<ItemDetailModel>(() => ({
    itemId: itemId.value,
    missingParam: missingParam.value,
    mainState: mainState.value,
    mainErrorKind: toDataErrorKind(mainErrorCopy.value),
    mainErrorMessage: mainErrorCopy.value?.message ?? null,
    main: mainData.value,
    skuState: skuState.value,
    skuErrorKind: toDataErrorKind(skuErrorCopy.value),
    skuErrorMessage: skuErrorCopy.value?.message ?? null,
    skus: skuList.value,
    selectedSkuId: selectedSkuId.value,
    selectedSku: selectedSku.value,
    allSoldOut: allSoldOut.value,
    canPurchase: canPurchase.value,
    reviewState: reviewState.value,
    reviewErrorKind: toDataErrorKind(reviewErrorCopy.value),
    reviewErrorMessage: reviewErrorCopy.value?.message ?? null,
    reviewSummary: reviewSummary.value,
    reviews: reviewItems.value,
  }))

  return { model, load, retryMain, retrySku, retryReviews, selectSku, purchase, goHome }
}
