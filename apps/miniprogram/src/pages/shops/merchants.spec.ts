/**
 * P-03 真实请求参数单测(任务 2.3 验收 1:参数归一后的 query 真的只带契约参数)。
 *
 * 用 `@minsheng/api-client` 的可注入传输适配器截获最终 URL,断言:
 * - `pageSize=1000` 被夹到 100(不是把越界值发给服务端);
 * - 空筛选不拼出 `keyword=` / `category=` / `minScore=` 这类空值;
 * - 没有 `sort` / 坐标 / 距离参数(口径 P-18)。
 */

import { afterEach, describe, expect, it } from 'vitest'
import { setTransportAdapter } from '@minsheng/api-client'
import { fetchMerchantsPage } from './merchants'
import { buildMerchantsQuery, normalizeShopsParams } from './params'
import type { MerchantsQuery } from './params'

interface Recorded {
  readonly urls: string[]
}

/** 装一个只记录 URL 的传输适配器,返回契约形状的空分页 */
const installRecordingAdapter = (): Recorded => {
  const urls: string[] = []
  setTransportAdapter(async (config) => {
    urls.push(config.url)
    return {
      status: 200,
      data: {
        code: 0,
        message: 'ok',
        data: { list: [], total: 0, page: 1, pageSize: 20 },
        traceId: 'spec-trace',
        timestamp: '2026-01-15T10:30:00Z',
      },
    }
  })
  return { urls }
}

const searchParamsOf = (url: string): URLSearchParams => new URL(url, 'http://localhost').searchParams

const requestOnce = async (query: MerchantsQuery, urls: string[]): Promise<URLSearchParams> => {
  await fetchMerchantsPage(query)
  const url = urls[0]
  if (url === undefined) throw new Error('没有发出请求')
  return searchParamsOf(url)
}

afterEach(() => {
  setTransportAdapter(null)
})

describe('GET /cred/merchants 的实际 query', () => {
  it('pageSize=1000 时真实请求被夹到 pageSize=100', async () => {
    const recorded = installRecordingAdapter()
    const search = await requestOnce(
      buildMerchantsQuery(normalizeShopsParams({ pageSize: 1000 })),
      recorded.urls,
    )

    expect(search.get('pageSize')).toBe('100')
    expect(search.get('page')).toBe('1')
  })

  it('空筛选不发送空值参数', async () => {
    const recorded = installRecordingAdapter()
    const search = await requestOnce(
      buildMerchantsQuery(normalizeShopsParams({ keyword: '  ', category: '', minScore: '' })),
      recorded.urls,
    )

    expect([...search.keys()].sort()).toEqual(['page', 'pageSize'])
    expect(search.get('keyword')).toBeNull()
    expect(search.get('category')).toBeNull()
    expect(search.get('minScore')).toBeNull()
  })

  it('筛选与分页按契约名下发,且不带排序 / 坐标参数', async () => {
    const recorded = installRecordingAdapter()
    const search = await requestOnce(
      buildMerchantsQuery(
        normalizeShopsParams({
          keyword: '面馆',
          category: '餐饮',
          minScore: '80',
          page: 2,
          pageSize: 50,
        }),
      ),
      recorded.urls,
    )

    expect(search.get('keyword')).toBe('面馆')
    expect(search.get('category')).toBe('餐饮')
    expect(search.get('minScore')).toBe('80')
    expect(search.get('page')).toBe('2')
    expect(search.get('pageSize')).toBe('50')
    for (const forbidden of ['sort', 'sortBy', 'order', 'lat', 'lng', 'distance', 'radius']) {
      expect(search.has(forbidden)).toBe(false)
    }
  })
})
