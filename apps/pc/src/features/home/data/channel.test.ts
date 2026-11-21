/**
 * 首页取数通道守卫测试(openspec 变更 add-frontend-home-page · 任务 3.2 / 3.3)。
 *
 * 覆盖三类约定:
 * 1. 查询键规约:六组键都取自 `apps/pc/src/query/keys.ts`(唯一键来源),带参数的查询经
 *    `withQueryParams` 把参数放键尾 —— 首页自建键已随任务 3.3 删除,不再有第二套键
 *    (design.md D8「服务 + 端点 + 参数」);
 * 2. dev mock 开关:`withDevMock` 在 DEV 下取 mock、非 DEV 下取 real,两分支互斥;
 * 3. 失败不静默:`notImplemented` 给出 business/5000 的 `ApiError`;真实分支(端点函数)在
 *    网关未放行 / 后端未交付时抛 `ApiError`,**不得返回空数组冒充成功**(任务 3.2 验证点)。
 *
 * 任务 3.3 的迁移说明:键仍存在,只是从 `features/home/data/channel.ts` 搬到
 * `apps/pc/src/query/keys.ts`,故键形状用例改为直接断言 `queryKeys` / `withQueryParams`
 * 的产物——「分流互斥」与「不静默失败」两组用例语义与断言不变。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, setTransportAdapter } from '@minsheng/api-client'
import { queryKeys, withQueryParams } from '../../../query/keys'
import { isDevMockMode, notImplemented, withDevMock } from './channel'
import {
  RECOMMENDED_SHOPS_MOCK,
  fetchRecommendedShops,
  fetchRecommendedShopsFromApi,
} from './recommendedShops'
import {
  RECOMMENDED_PRODUCT_MOCK,
  fetchRecommendedProducts,
  fetchRecommendedProductsFromApi,
} from './recommendedProducts'

afterEach(() => {
  vi.restoreAllMocks()
  setTransportAdapter(null)
})

/**
 * 分流判定不靠环境桩:`vi.stubEnv('DEV', …)` 在本仓 vitest 环境里改不动已注入的
 * `import.meta.env`(2026-11-17 实测),故 `withDevMock` 的第三参 `isDev` 用于把分流
 * 确定化;真实契约分支则直接调用各注入层导出的 `fetch*FromApi` 入口验证。
 */

/** 六组查询键 + 各自应包含的服务段(服务名取自契约生成物目录) */
const KEY_CASES = [
  { name: 'account', key: queryKeys.acc.listMe, service: 'acc' },
  { name: 'recommendedShops', key: queryKeys.civic.listShopsRecommended, service: 'civic' },
  { name: 'recommendedProducts', key: queryKeys.prod.listItemsRecommended, service: 'prod' },
  {
    name: 'redBlack',
    key: withQueryParams(queryKeys.cred.listRedblack, { listType: 'RED' }),
    service: 'cred',
  },
  {
    name: 'trustedSuppliers',
    key: withQueryParams(queryKeys.trace.listSuppliers, { trustedOnly: true }),
    service: 'trace',
  },
  {
    name: 'myComplaints',
    key: withQueryParams(queryKeys.ticket.listTicketsMine, { status: 'PROCESSING' }),
    service: 'ticket',
  },
] as const

/** 取键尾段(ES2020 lib 无 Array.prototype.at,故用手写下标) */
const lastOf = (segments: readonly unknown[]): unknown => segments[segments.length - 1]

describe('查询键规约:服务 + 端点 + 参数(query/keys.ts 唯一来源,design.md D8)', () => {
  it('六组键各含服务段与紧随其后的端点段', () => {
    expect(KEY_CASES).toHaveLength(6)

    for (const { name, key, service } of KEY_CASES) {
      const segments: unknown[] = [...key]
      expect(segments.length, `${name} 至少含服务与端点两段`).toBeGreaterThanOrEqual(2)

      const serviceIndex = segments.indexOf(service)
      expect(serviceIndex, `${name} 应含服务段 ${service}`).toBeGreaterThanOrEqual(0)

      // 端点段紧跟服务段:无参查询为 [服务, 端点];带参数查询为 [服务, 端点, 参数]
      expect(typeof segments[serviceIndex + 1], `${name} 的服务段后应是端点段`).toBe('string')
    }
  })

  it('六组键的首段一律是服务名,且成员名与端点函数名一致(design.md D8「服务前置」)', () => {
    expect([...queryKeys.acc.listMe]).toEqual(['acc', 'listMe'])
    expect([...queryKeys.civic.listShopsRecommended]).toEqual(['civic', 'listShopsRecommended'])
    expect([...queryKeys.prod.listItemsRecommended]).toEqual(['prod', 'listItemsRecommended'])
    expect([...queryKeys.cred.listRedblack]).toEqual(['cred', 'listRedblack'])
    expect([...queryKeys.trace.listSuppliers]).toEqual(['trace', 'listSuppliers'])
    expect([...queryKeys.ticket.listTicketsMine]).toEqual(['ticket', 'listTicketsMine'])

    // 服务段固定第一段:页面维度不进键(否则同一服务在首页与其他页面会分裂成两个缓存键)
    const SERVICES = ['acc', 'civic', 'prod', 'cred', 'trace', 'ticket'] as const
    for (const { name, key } of KEY_CASES) {
      expect(SERVICES, `${name} 首段应为契约服务名`).toContain(key[0])
    }
  })

  it('带参数的键把参数对象放在键尾,参数不同即不同缓存键', () => {
    const red: unknown[] = [
      ...withQueryParams(queryKeys.cred.listRedblack, { listType: 'RED', category: '餐饮' }),
    ]
    const black: unknown[] = [
      ...withQueryParams(queryKeys.cred.listRedblack, { listType: 'BLACK', category: '餐饮' }),
    ]
    expect(lastOf(red)).toEqual({ listType: 'RED', category: '餐饮' })
    expect(lastOf(black)).toEqual({ listType: 'BLACK', category: '餐饮' })
    expect(red).not.toEqual(black)

    const suppliers: unknown[] = [
      ...withQueryParams(queryKeys.trace.listSuppliers, { trustedOnly: true }),
    ]
    expect(lastOf(suppliers)).toEqual({ trustedOnly: true })

    const complaints: unknown[] = [
      ...withQueryParams(queryKeys.ticket.listTicketsMine, { status: 'PROCESSING' }),
    ]
    expect(lastOf(complaints)).toEqual({ status: 'PROCESSING' })
  })
})

describe('dev mock 开关:withDevMock 按 DEV 分流', () => {
  it('DEV 下取 mock 分支、非 DEV 下取 real 分支,两分支互斥', async () => {
    const real = vi.fn(() => Promise.resolve('real'))
    const mock = vi.fn(() => Promise.resolve('mock'))

    // 显式传 isDev:把分流确定化,不依赖 import.meta.env 的运行时值
    await expect(withDevMock(real, mock, true)()).resolves.toBe('mock')
    expect(mock).toHaveBeenCalledTimes(1)
    expect(real).not.toHaveBeenCalled()

    await expect(withDevMock(real, mock, false)()).resolves.toBe('real')
    expect(real).toHaveBeenCalledTimes(1)
    expect(mock).toHaveBeenCalledTimes(1)
  })

  it('缺省按运行环境判定:vitest 下 isDevMockMode() 为真,缺省走占位分支', async () => {
    expect(isDevMockMode()).toBe(true)
    const real = vi.fn(() => Promise.resolve('real'))
    const mock = vi.fn(() => Promise.resolve('mock'))
    await expect(withDevMock(real, mock)()).resolves.toBe('mock')
  })

  it('DEV 下两个注入层返回占位数据,且每次是副本(不污染模块常量)', async () => {
    const shops = await fetchRecommendedShops()
    expect(shops).toEqual([...RECOMMENDED_SHOPS_MOCK])
    expect(shops).not.toBe(RECOMMENDED_SHOPS_MOCK)

    const products = await fetchRecommendedProducts()
    expect(products).toEqual([...RECOMMENDED_PRODUCT_MOCK])
    expect(products).not.toBe(RECOMMENDED_PRODUCT_MOCK)
  })
})

describe('失败不静默:notImplemented 与真实分支的显式失败', () => {
  it('notImplemented 返回 kind=business、code=5000 的 ApiError,消息含特性名', () => {
    const error = notImplemented('CRED-14 红黑榜')

    expect(error).toBeInstanceOf(ApiError)
    expect(error.kind).toBe('business')
    expect(error.code).toBe(5000)
    expect(error.message).toContain('CRED-14 红黑榜')
    expect(error.message).toContain('未交付')
  })

  const envelope = (data: unknown): string => JSON.stringify({ code: 0, message: 'ok', data })

  it('非 DEV 走真实端点函数:调 /civic/shops/recommended 与 /prod/items/recommended 并取 list', async () => {
    const [shop] = RECOMMENDED_SHOPS_MOCK
    const [product] = RECOMMENDED_PRODUCT_MOCK
    const urls: string[] = []
    setTransportAdapter(async (config) => {
      urls.push(config.url)
      if (config.url.includes('/civic/shops/recommended')) {
        return {
          status: 200,
          data: envelope({ list: [shop], total: 1, page: 1, pageSize: 5 }),
        }
      }
      return {
        status: 200,
        data: envelope({ list: [product], total: 1, page: 1, pageSize: 6 }),
      }
    })

    await expect(fetchRecommendedShopsFromApi()).resolves.toEqual([shop])
    await expect(fetchRecommendedProductsFromApi()).resolves.toEqual([product])

    expect(urls).toHaveLength(2)
    expect(urls[0]).toContain('/civic/shops/recommended')
    expect(urls[0]).toContain('pageSize=5')
    expect(urls[1]).toContain('/prod/items/recommended')
    expect(urls[1]).toContain('pageSize=6')
  })

  it('后端未实现 / 网关未放行时抛 ApiError,不返回空数组冒充成功', async () => {
    setTransportAdapter(async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:8080')
    })

    await expect(fetchRecommendedShopsFromApi()).rejects.toBeInstanceOf(ApiError)
    await expect(fetchRecommendedProductsFromApi()).rejects.toBeInstanceOf(ApiError)
  })

  it('真实分支整页 data 缺失时以 notImplemented 显式失败', async () => {
    // code=0 但无 data:契约 data 缺失(后端未接通),不能当成「空列表成功」
    setTransportAdapter(async () => ({
      status: 200,
      data: JSON.stringify({ code: 0, message: 'ok' }),
    }))

    await expect(fetchRecommendedShopsFromApi()).rejects.toMatchObject({ kind: 'business', code: 5000 })
    await expect(fetchRecommendedProductsFromApi()).rejects.toMatchObject({
      kind: 'business',
      code: 5000,
    })
  })
})