/**
 * 店铺动态流取数单测(openspec/changes/add-shop-detail-page · 任务 1.2)。
 *
 * 覆盖 spec「店铺动态流独立取数」的四条硬约束 + D5 的实现口径:
 * - 请求参数:`civic.listPosts({ merchantId, page: 1, pageSize: 5 })`,只传契约定义的三个参数;
 * - 查询键:必须带 `merchantId`,不同商户不共享缓存;
 * - 只取已发布:`REVIEWING` / `REJECTED` 被防御性过滤,只留 `PUBLISHED`;
 * - `mediaKeys` 原值透传,不拼成可访问地址。
 *
 * 另补两条四态用例:无已发布动态是空态;请求失败抛错交错误态,不被吞成空数组。
 * 取数走 `civic.listPosts` 真实端点函数,网络层用 `setTransportAdapter` 注入内存适配器
 * (与 packages/api-client 的端点用例同一注入点),不访问真实网络。
 *
 * 夹具形态同 `apps/pc/src/query/useApiQuery.test.tsx`:用探针组件把 hook 返回值暴露给断言,
 * 每个用例独立查询客户端并关闭自动重试,避免用例间共享缓存与重试计数。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { API_CODE_SUCCESS, ApiError, setTransportAdapter } from '@minsheng/api-client'
import { createQueryClient } from '../../../query/client'
import { SHOP_POSTS_PAGE_SIZE, isPublishedPost, shopPostsKey, useShopPosts } from './posts'
import type { MerchantPostItem } from './posts'
import type { UseApiQueryResult } from '../../../query/useApiQuery'

const MERCHANT_ID = 'mer_202601001'

/**
 * 首条用例要等 axios 动态加载(`transport/axios-client.ts` 按需 import),冷启动首请求
 * 可能 >1s;并行跑测试 / 机器负载高时 5s 仍会偶发失败,故等待上限取 15s。
 * 其余用例复用已加载模块,远低于该值。
 */
const WAIT = { timeout: 15000 } as const

/** 契约成功信封(`request()` 在传输层内解包) */
const okEnvelope = (data: unknown): unknown => ({
  code: API_CODE_SUCCESS,
  message: 'ok',
  data,
})

/** 让动态流接口返回一页数据(条目原样返回,由被测模块负责过滤) */
const servePage = (list: readonly MerchantPostItem[]): void => {
  setTransportAdapter(async () => ({
    status: 200,
    data: okEnvelope({ list, total: list.length, page: 1, pageSize: SHOP_POSTS_PAGE_SIZE }),
  }))
}

/** 构造一条契约形状的动态;默认已发布,用例按需覆盖字段 */
const makePost = (overrides: Partial<MerchantPostItem>): MerchantPostItem => ({
  postId: 'mpost_20260115002',
  merchantId: MERCHANT_ID,
  merchantName: '张*农资',
  type: 'TEXT',
  content: '今日营业至 20:00,农技咨询照常',
  status: 'PUBLISHED',
  createdAt: '2026-01-15T00:30:00Z',
  ...overrides,
})

/** 暴露最近一次 hook 返回值,供断言状态与数据 */
let latest: UseApiQueryResult<MerchantPostItem[]> | null = null

function Probe({ merchantId }: { readonly merchantId: string }) {
  const result = useShopPosts(merchantId)
  latest = result
  return createElement(
    'div',
    null,
    createElement('p', { 'data-testid': 'status' }, result.state.status),
    createElement(
      'p',
      { 'data-testid': 'posts' },
      (result.data ?? []).map((post) => post.postId).join(','),
    ),
  )
}

/** 渲染探针;查询客户端逐用例独立,retry=0 让失败立刻成态 */
const renderShopPosts = (merchantId: string): void => {
  render(
    createElement(
      QueryClientProvider,
      { client: createQueryClient({ retry: 0 }) },
      createElement(Probe, { merchantId }),
    ),
  )
}

/** 取最近一次 hook 返回值(未渲染即失败,避免用例静默假绿) */
const latestResult = (): UseApiQueryResult<MerchantPostItem[]> => {
  if (latest === null) throw new Error('useShopPosts 尚未渲染')
  return latest
}

/** 等四态落到期望状态(状态文案来自 DataStateBoundary 消费的 RequestState) */
const waitForStatus = (status: string): Promise<void> =>
  waitFor(() => expect(screen.getByTestId('status').textContent).toBe(status), WAIT)

/** 取键尾的参数对象(键形如 [服务, 端点, 参数]) */
const paramsOf = (key: readonly unknown[]): Record<string, unknown> =>
  key[key.length - 1] as Record<string, unknown>

afterEach(() => {
  cleanup()
  setTransportAdapter(null)
  latest = null
})

describe('CIVIC-20 请求参数与查询键(任务 1.2 验证:参数与键)', () => {
  it('① 动态流请求 /civic/posts 且只传 { merchantId, page: 1, pageSize: 5 }', async () => {
    const calls: string[] = []
    setTransportAdapter(async (config) => {
      calls.push(config.url)
      return {
        status: 200,
        data: okEnvelope({
          list: [makePost({ postId: 'mpost_20260115002' })],
          total: 1,
          page: 1,
          pageSize: SHOP_POSTS_PAGE_SIZE,
        }),
      }
    })

    renderShopPosts(MERCHANT_ID)
    await waitForStatus('success')

    expect(calls).toHaveLength(1)
    const url = new URL(calls[0], 'http://localhost')
    expect(url.pathname).toBe('/civic/posts')
    // 键集合一一对上:不传契约未定义参数(如首页动态流才用的空 merchantId / 时间窗)
    expect(Object.fromEntries(url.searchParams)).toEqual({
      merchantId: MERCHANT_ID,
      page: '1',
      pageSize: '5',
    })
  })

  it('② 不同 merchantId 的查询键不相等,且各含自己的 merchantId', () => {
    const keyA = shopPostsKey('mer_202601001')
    const keyB = shopPostsKey('mer_202601004')

    expect(keyA).not.toEqual(keyB)
    expect(paramsOf(keyA).merchantId).toBe('mer_202601001')
    expect(paramsOf(keyB).merchantId).toBe('mer_202601004')

    // 键根固定为 [服务, 端点],参数并进键尾(与 query/keys.ts 的键规约一致)
    expect([keyA[0], keyA[1]]).toEqual(['civic', 'listPosts'])
    expect(paramsOf(keyA)).toEqual({ merchantId: 'mer_202601001', page: 1, pageSize: 5 })
    // 首屏 5 条:键里的 pageSize 与常量同源,且不超过契约上限 100
    expect(SHOP_POSTS_PAGE_SIZE).toBe(5)
    expect(paramsOf(keyA).pageSize).toBe(SHOP_POSTS_PAGE_SIZE)
  })

  it('merchantId 为空时不发请求(空 id = 首页全站动态流,不得串店)', async () => {
    const calls: string[] = []
    setTransportAdapter(async (config) => {
      calls.push(config.url)
      return {
        status: 200,
        data: okEnvelope({ list: [], total: 0, page: 1, pageSize: SHOP_POSTS_PAGE_SIZE }),
      }
    })

    renderShopPosts('')

    // 空 id 下四态仍按加载态呈现(useApiQuery 的 enabled=false),但端点零调用
    expect(screen.getByTestId('status').textContent).toBe('loading')
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(calls).toHaveLength(0)
  })
})

describe('只取已发布条目(任务 1.2 验证:防御性过滤)', () => {
  it('③ 三态混入输入时,REVIEWING / REJECTED 被过滤,只留 PUBLISHED', async () => {
    const published = makePost({ postId: 'mpost_pub', status: 'PUBLISHED' })
    servePage([
      published,
      makePost({ postId: 'mpost_reviewing', status: 'REVIEWING' }),
      makePost({ postId: 'mpost_rejected', status: 'REJECTED' }),
    ])

    renderShopPosts(MERCHANT_ID)
    await waitForStatus('success')

    expect(latestResult().data?.map((post) => post.postId)).toEqual(['mpost_pub'])
    expect(latestResult().data?.every(isPublishedPost)).toBe(true)
    expect(latestResult().state).toEqual({ status: 'success', data: [published] })
    // REVIEWING / REJECTED 一条都不许残留
    expect(latestResult().data?.some((post) => post.status !== 'PUBLISHED')).toBe(false)
  })
})

describe('媒体对象键原值透传(任务 1.2 验证:mediaKeys 不拼 URL)', () => {
  it('④ mediaKeys 原值不变,不含 http 前缀 / 协议', async () => {
    const mediaKeys = [
      'civic/post/2026/01/15/p001.jpg',
      'civic/post/2026/01/15/p002.jpg',
      'civic/post/2026/01/15/v001.mp4',
    ]
    servePage([makePost({ postId: 'mpost_media', type: 'IMAGE', mediaKeys })])

    renderShopPosts(MERCHANT_ID)
    await waitForStatus('success')

    const returned = latestResult().data?.[0]?.mediaKeys ?? []
    expect(returned).toEqual(mediaKeys)
    for (const key of returned) {
      expect(key.startsWith('http')).toBe(false)
      expect(key).not.toContain('http')
      expect(key).not.toContain('://')
    }
  })
})

describe('四态:空与失败各自表达(任务 1.2 配套)', () => {
  it('无已发布动态时是空态,data 为空数组', async () => {
    servePage([])

    renderShopPosts(MERCHANT_ID)
    await waitForStatus('empty')

    expect(latestResult().state).toEqual({ status: 'empty' })
    expect(latestResult().data).toEqual([])
  })

  it('list 缺省时返回空数组(接口成功但无动态是空态,不是错误)', async () => {
    // MerchantPostPage 的 list 为可选:生成物缺省时按空数组处理,不抛错
    setTransportAdapter(async () => ({
      status: 200,
      data: okEnvelope({ total: 0, page: 1, pageSize: SHOP_POSTS_PAGE_SIZE }),
    }))

    renderShopPosts(MERCHANT_ID)
    await waitForStatus('empty')

    expect(latestResult().state).toEqual({ status: 'empty' })
    expect(latestResult().data).toEqual([])
  })

  it('请求失败呈现错误态,不把失败吞成空数组', async () => {
    setTransportAdapter(async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:8080')
    })

    renderShopPosts(MERCHANT_ID)
    await waitForStatus('error')

    expect(latestResult().error).toBeInstanceOf(ApiError)
    expect(latestResult().data).toBeUndefined()
    expect(latestResult().state).toEqual(expect.objectContaining({ status: 'error' }))
    // 失败不得伪装成「暂无店铺动态」
    expect(latestResult().data).not.toEqual([])
  })
})