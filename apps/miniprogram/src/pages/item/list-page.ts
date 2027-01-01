/**
 * P-18 商品列表页状态机:GET /prod/items/recommended 分页、品类重置与去重。
 * 口径:固定 pageSize=10;品类只允许 全部 / 农资 / 食材;traceComplete 恒 false。
 */
import { computed, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type { prod } from '@minsheng/api-client'
import { describeRequestError, request } from '../../request'
import { PAGE_PATHS } from '../../router'
import { applyIfCurrent, createRequestSeq } from '../../utils/request-seq'

export type RecommendedItem = prod.components['schemas']['MarketItem']
export type RecommendedPage = prod.components['schemas']['MarketPage']

export interface RecommendedQuery {
  readonly page: number
  readonly pageSize: number
  readonly category?: string
}

export type RecommendedPageLoader = (
  query: RecommendedQuery,
  signal?: AbortSignal,
) => Promise<RecommendedPage>

export const ITEM_LIST_PAGE_SIZE = 10
export const ITEM_CATEGORIES = ['全部', '农资', '食材'] as const
export type ItemCategory = (typeof ITEM_CATEGORIES)[number]

/** 列表卡片 → 商品详情(P-10,P-10 需要的唯一参数是 itemId) */
export const itemDetailUrl = (itemId: string): string =>
  `${PAGE_PATHS.itemDetail}?itemId=${encodeURIComponent(itemId)}`

export const fetchRecommendedPage: RecommendedPageLoader = (query, signal) =>
  request<RecommendedPage>('/prod/items/recommended', {
    method: 'GET',
    query: {
      page: query.page,
      pageSize: query.pageSize,
      ...(query.category === undefined ? {} : { category: query.category }),
    },
    signal,
  })

export type ItemListStatus = 'loading' | 'ready' | 'empty' | 'error' | 'forbidden'
export type ItemListErrorKind = 'network' | 'service'

export interface ItemListPage {
  readonly category: Ref<ItemCategory>
  readonly items: Ref<RecommendedItem[]>
  readonly status: Ref<ItemListStatus>
  readonly errorKind: Ref<ItemListErrorKind>
  readonly errorMessage: Ref<string>
  readonly permissionReason: Ref<string>
  readonly total: Ref<number>
  readonly page: Ref<number>
  readonly loadingMore: Ref<boolean>
  readonly loadMoreError: Ref<string>
  readonly hasMore: ComputedRef<boolean>
  readonly load: () => Promise<void>
  readonly loadMore: () => Promise<void>
  readonly retryLoadMore: () => Promise<void>
  readonly retry: () => Promise<void>
  readonly setCategory: (category: ItemCategory) => Promise<void>
}

export function createItemListPage(deps: { fetchPage: RecommendedPageLoader }): ItemListPage {
  const category = ref<ItemCategory>('全部')
  const items = ref<RecommendedItem[]>([])
  const status = ref<ItemListStatus>('loading')
  const errorKind = ref<ItemListErrorKind>('service')
  const errorMessage = ref('')
  const permissionReason = ref('')
  const total = ref(0)
  const page = ref(1)
  const loadingMore = ref(false)
  const loadMoreError = ref('')
  const seq = createRequestSeq()

  const hasMore = computed(() => items.value.length < total.value)

  const queryFor = (targetPage: number): RecommendedQuery => ({
    page: targetPage,
    pageSize: ITEM_LIST_PAGE_SIZE,
    ...(category.value === '全部' ? {} : { category: category.value }),
  })

  const appendUnique = (next: RecommendedItem[]): void => {
    const existing = new Set(items.value.map((item) => item.itemId))
    items.value = [...items.value, ...next.filter((item) => !existing.has(item.itemId))]
  }

  const load = async (): Promise<void> => {
    const ticket = seq.next()
    status.value = 'loading'
    errorMessage.value = ''
    permissionReason.value = ''
    loadMoreError.value = ''
    items.value = []
    page.value = 1
    try {
      const data = await deps.fetchPage(queryFor(1))
      applyIfCurrent(seq, ticket, () => {
        const list = data.list ?? []
        items.value = list
        total.value = data.total ?? list.length
        status.value = list.length === 0 ? 'empty' : 'ready'
      })
    } catch (error) {
      applyIfCurrent(seq, ticket, () => {
        const copy = describeRequestError(error)
        if (copy.kind === 'forbidden') {
          status.value = 'forbidden'
          permissionReason.value = copy.message
          errorMessage.value = copy.message
        } else {
          status.value = 'error'
          errorKind.value = copy.kind === 'network' ? 'network' : 'service'
          errorMessage.value = copy.message
        }
      })
    }
  }

  const loadMore = async (): Promise<void> => {
    if (loadingMore.value || status.value !== 'ready' || !hasMore.value) return
    const nextPage = page.value + 1
    const ticket = seq.next()
    loadingMore.value = true
    loadMoreError.value = ''
    try {
      const data = await deps.fetchPage(queryFor(nextPage))
      applyIfCurrent(seq, ticket, () => {
        appendUnique(data.list ?? [])
        total.value = data.total ?? total.value
        page.value = nextPage
      })
    } catch (error) {
      applyIfCurrent(seq, ticket, () => {
        const copy = describeRequestError(error)
        loadMoreError.value = copy.message
      })
    } finally {
      applyIfCurrent(seq, ticket, () => {
        loadingMore.value = false
      })
    }
  }

  const retryLoadMore = (): Promise<void> => loadMore()
  const retry = (): Promise<void> => load()
  const setCategory = (next: ItemCategory): Promise<void> => {
    category.value = next
    return load()
  }

  return {
    category,
    items,
    status,
    errorKind,
    errorMessage,
    permissionReason,
    total,
    page,
    loadingMore,
    loadMoreError,
    hasMore,
    load,
    loadMore,
    retryLoadMore,
    retry,
    setCategory,
  }
}
