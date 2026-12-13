/**
 * 一店一档页(P-04,任务 2.4)的装配逻辑:把 `detail.ts` 的取数与视图模型接成页面状态。
 *
 * 两条独立链路:
 * - 主信息:一次 `GET /cred/merchants/{merchantId}`,成功即 `ready`,失败按 `3006/404`
 *   走专用「店不存在」,其余走错误态(文案 `describeRequestError`);链接缺 `merchantId`
 *   走专用「缺少店铺编号」态,不发请求、不冒充「店不存在」(BUG-010,design D6);
 * - 价目表:主信息成功后单独请求契约既有 `/price`,自己的 loading / empty / error 只影响
 *   价目表区,不回退主信息(R8「主信息一次取全、价目表独立加载」)。
 *
 * 请求序号用于丢弃过期响应:重试期间旧请求晚到不得覆盖新状态。
 */

import { computed, shallowRef } from 'vue'
import type { ComputedRef } from 'vue'
import type { RequestErrorCopy } from '../../request'
import type { RawQuery } from '../../router'
import { PAGE_PATHS, reLaunchTo } from '../../router'
import {
  describeShopError,
  fetchMerchantDetail,
  fetchPriceList,
  isEmptyArchive,
  isShopNotFound,
  parseShopQuery,
  toAgeGateText,
  toArchiveView,
  toCommitmentText,
  toDataErrorKind,
  toMainDataState,
  toPriceItemViews,
  toPriceVersionText,
} from './detail'
import type {
  MerchantDetail,
  PriceListQueryResult,
  ShopDetailModel,
  ShopMainState,
  ShopPriceState,
} from './detail'

/** 单测注入点;不注入时走真实端点与真实返回动作 */
export interface ShopDetailPageDeps {
  readonly fetchDetail?: (merchantId: string) => Promise<MerchantDetail>
  readonly fetchPrice?: (merchantId: string) => Promise<PriceListQueryResult>
  readonly goShops?: () => void
}

/** 页面可用的状态与动作(模板只从这里取值,不直接调端点) */
export interface ShopDetailPage {
  readonly model: ComputedRef<ShopDetailModel>
  readonly load: (query?: RawQuery) => Promise<void>
  readonly retryMain: () => Promise<void>
  readonly retryPrice: () => Promise<void>
  readonly goShops: () => void
}

/**
 * 建一个一店一档页控制器。
 *
 * `load` 只应由 `onLoad` 调一次;页面内重试走 `retryMain` / `retryPrice`,
 * 两者复用同一个 `merchantId`,不重新解析 query、不改参数名。
 */
export const useShopDetail = (deps: ShopDetailPageDeps = {}): ShopDetailPage => {
  const fetchDetail = deps.fetchDetail ?? fetchMerchantDetail
  const fetchPrice = deps.fetchPrice ?? fetchPriceList
  const goShops = deps.goShops ?? (() => reLaunchTo(PAGE_PATHS.shops))

  const merchantId = shallowRef<string | null>(null)
  const mainState = shallowRef<ShopMainState>('loading')
  const detail = shallowRef<MerchantDetail | null>(null)
  const mainError = shallowRef<unknown>(null)
  const priceState = shallowRef<ShopPriceState>('loading')
  const priceResult = shallowRef<PriceListQueryResult | null>(null)
  const priceError = shallowRef<unknown>(null)

  let requestSeq = 0
  let priceSeq = 0

  /** 价目表独立装载:只改价目表区状态,主信息区保持当前渲染 */
  const loadPrice = async (id: string): Promise<void> => {
    const seq = ++priceSeq
    priceState.value = 'loading'
    priceError.value = null
    try {
      const result = await fetchPrice(id)
      if (seq !== priceSeq) return
      priceResult.value = result
      priceState.value = toPriceItemViews(result.items).length === 0 ? 'empty' : 'ready'
    } catch (error) {
      if (seq !== priceSeq) return
      priceResult.value = null
      priceError.value = error
      priceState.value = 'error'
    }
  }

  /** 主信息一次取全;成功后触发独立的价目表装载 */
  const load = async (query: RawQuery = {}): Promise<void> => {
    const parsedMerchantId = parseShopQuery(query)
    const seq = ++requestSeq
    priceSeq += 1

    merchantId.value = parsedMerchantId
    detail.value = null
    mainError.value = null
    priceResult.value = null
    priceError.value = null
    priceState.value = 'loading'

    if (parsedMerchantId === null) {
      // 缺 merchantId(或用了非契约参数名 id):落专用「缺少店铺编号」态,
      // 不发档案请求、不白屏,也不与 3006「店不存在」共用面板(BUG-010)
      mainState.value = 'missing-param'
      priceState.value = 'empty'
      return
    }

    mainState.value = 'loading'
    try {
      const data = await fetchDetail(parsedMerchantId)
      if (seq !== requestSeq) return
      detail.value = data
      if (isEmptyArchive(data)) {
        mainState.value = 'empty'
        priceState.value = 'empty'
        return
      }
      mainState.value = 'ready'
      // 主信息已就绪后再装价目表:慢/失败的价目表请求不改变主信息区显示
      await loadPrice(parsedMerchantId)
    } catch (error) {
      if (seq !== requestSeq) return
      detail.value = null
      mainError.value = error
      priceState.value = 'empty'
      mainState.value = isShopNotFound(error) ? 'not-found' : 'error'
    }
  }

  const retryMain = async (): Promise<void> => {
    await load(merchantId.value === null ? {} : { merchantId: merchantId.value })
  }

  const retryPrice = async (): Promise<void> => {
    if (merchantId.value === null) return
    await loadPrice(merchantId.value)
  }

  const mainErrorCopy = computed<RequestErrorCopy | null>(() =>
    mainError.value === null ? null : describeShopError(mainError.value),
  )
  const priceErrorCopy = computed<RequestErrorCopy | null>(() =>
    priceError.value === null ? null : describeShopError(priceError.value),
  )
  const archive = computed(() =>
    mainState.value === 'ready' && detail.value !== null ? toArchiveView(detail.value) : null,
  )

  const model = computed<ShopDetailModel>(() => ({
    merchantId: merchantId.value,
    mainState: mainState.value,
    mainDataState: toMainDataState(mainState.value),
    errorKind: toDataErrorKind(mainErrorCopy.value),
    errorMessage: mainErrorCopy.value?.message ?? null,
    archive: archive.value,
    commitmentText: toCommitmentText(detail.value?.commitment),
    ageGateText: toAgeGateText(detail.value?.ageGate),
    priceState: priceState.value,
    priceItems: toPriceItemViews(priceResult.value?.items),
    priceVersionText: toPriceVersionText(priceResult.value),
    priceErrorMessage: priceErrorCopy.value?.message ?? null,
    priceErrorKind: toDataErrorKind(priceErrorCopy.value),
  }))

  return { model, load, retryMain, retryPrice, goShops }
}
