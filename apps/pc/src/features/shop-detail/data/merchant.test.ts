/**
 * 一店一档取数模块单测(openspec 变更 add-shop-detail-page · 任务 1.1)。
 *
 * 覆盖 spec「档案六分区一屏聚合」与「两个数据区各自覆盖四态」中与取数相关的口径:
 * - 按 id 请求:端点函数 `cred.getMerchants` 收到的就是调用方给的 id,且只发一次请求
 *   (契约 CRED-04 已把 archive / priceList / commitment / ageGate 聚合成一份,不拆请求);
 * - id 为空不发请求:`merchantId === ''` 时以 `enabled: false` 关掉查询,端点函数零调用;
 * - 查询键:键根仍取自 `query/keys.ts`,不同 id 落不同键(各一份缓存);
 * - 类型:`MerchantDetail` 就是生成物 `cred.components['schemas']['MerchantDetail']`,不手写同形 DTO;
 * - 不判 404:`3006` 原样以 `ApiError` 透出(交四态容器的「不存在」分支),不吞成空值。
 *
 * 端口桩的注入方式:`vi.mock('@minsheng/api-client')` 只替换 `cred.getMerchants`(散开真实
 * 导出保留 ApiError / request 等其余成员),因此断言落在「端点函数收到什么」而不是 URL 字符串上。
 */
import { afterEach, beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { createElement } from 'react'
import type { ReactNode } from 'react'
import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { ApiError } from '@minsheng/api-client'
import type { cred } from '@minsheng/api-client/src/generated'
import { createQueryClient } from '../../../query/client'
import { queryKeys } from '../../../query/keys'
import type { UseApiQueryResult } from '../../../query/useApiQuery'
import { merchantDetailKey, useMerchantDetail } from './merchant'
import type { MerchantDetail } from './merchant'

/** 端点函数替身:`vi.mock` 的工厂被提升到 import 之前,故替身用 `vi.hoisted` 先建 */
const { getMerchantsSpy } = vi.hoisted(() => ({
  getMerchantsSpy: vi.fn<(merchantId: string) => Promise<MerchantDetail>>(),
}))

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    cred: { ...actual.cred, getMerchants: getMerchantsSpy },
  }
})

/**
 * 契约 CRED-04 出参样例:四块子结构齐全,档案六个分区字段也都在 `archive` 里
 * (字段名逐字对齐生成物 `MerchantDetail` / `MerchantArchive`)。
 * 脱敏串原样保留(前端不还原),时间取契约示例同款 ISO 字符串。
 */
const DETAIL: MerchantDetail = {
  archive: {
    merchantId: 'm_20260825001',
    name: '张*饭馆',
    category: '餐饮',
    license: { licenseNo: '91130100**********', validTo: '2030-12-31' },
    punishments: ['未按明码标价公示,已整改'],
    inspections: ['抽检合格(脱敏公示)'],
    complaintRate: 0.01,
    reviewRate: 0.95,
    creditScore: 90,
    anomalyTags: ['证照临期'],
  },
  priceList: {
    items: [{ name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '15.5' }],
    version: 4,
    updatedAt: '2026-01-15T10:30:00Z',
  },
  commitment: { status: 'COMMITTED', updatedAt: '2026-01-15T10:30:00Z' },
  ageGate: { restricted: true, updatedAt: '2026-01-15T10:30:00Z' },
}

/** 每个用例独立查询客户端(关闭自动重试),避免缓存与失败计数跨用例串味 */
const createWrapper = () => {
  const client = createQueryClient({ retry: 0 })
  return ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children)
}

beforeEach(() => {
  getMerchantsSpy.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('merchantDetailKey · 查询键绑定(任务 1.1)', () => {
  it('不同 id 得到不同键,且都以 cred.getMerchants 为键根', () => {
    const keyA = merchantDetailKey('a')
    const keyB = merchantDetailKey('b')

    // 键根 = query/keys.ts 的 cred.getMerchants(唯一键来源),参数并进键尾
    expect([...keyA].slice(0, queryKeys.cred.getMerchants.length)).toEqual([
      ...queryKeys.cred.getMerchants,
    ])
    expect([...keyB].slice(0, queryKeys.cred.getMerchants.length)).toEqual([
      ...queryKeys.cred.getMerchants,
    ])

    // 不同 id 必须是不同缓存键
    expect(keyA).not.toEqual(keyB)
    expect(keyA[keyA.length - 1]).toEqual({ merchantId: 'a' })
    expect(keyB[keyB.length - 1]).toEqual({ merchantId: 'b' })

    // 同 id 重复构造仍是同一个键(可对比、可做缓存匹配)
    expect(merchantDetailKey('a')).toEqual(keyA)
  })
})

describe('useMerchantDetail · 按 id 请求(任务 1.1)', () => {
  it('把 id 原样交给端点函数,只发一次请求,响应整份透出不拆字段', async () => {
    getMerchantsSpy.mockResolvedValue(DETAIL)

    const { result } = renderHook(() => useMerchantDetail('m_20260825001'), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.state.status).toBe('success'))

    // ①按 id 请求:端点函数收到的就是 useParams 给的 id
    expect(getMerchantsSpy).toHaveBeenCalledTimes(1)
    expect(getMerchantsSpy).toHaveBeenCalledWith('m_20260825001')

    // 聚合契约一次取全:价目 / 承诺 / 禁入都由同一份出参承载,不另发请求
    expect(result.current.data).toBe(DETAIL)
    expect(result.current.data?.priceList?.version).toBe(4)
    expect(result.current.data?.commitment?.status).toBe('COMMITTED')
    expect(result.current.data?.ageGate?.restricted).toBe(true)
    // 返回面固定为 { state, data, error, retry }(后续页面直接依赖)
    expect(Object.keys(result.current).sort()).toEqual(['data', 'error', 'retry', 'state'])
  })

  it('id 变化时以新 id 重新请求(键随参数变化,不命中旧缓存)', async () => {
    getMerchantsSpy.mockResolvedValue(DETAIL)

    const { rerender } = renderHook(({ id }: { id: string }) => useMerchantDetail(id), {
      initialProps: { id: 'm_a' },
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(getMerchantsSpy).toHaveBeenCalledWith('m_a'))

    rerender({ id: 'm_b' })

    await waitFor(() => expect(getMerchantsSpy).toHaveBeenCalledWith('m_b'))
    expect(getMerchantsSpy).toHaveBeenCalledTimes(2)
  })

  it('3006 原样透出为错误态(不判 404、不吞成空值,交四态容器)', async () => {
    getMerchantsSpy.mockRejectedValue(
      new ApiError('商户不存在或已下架', { kind: 'business', code: 3006 }),
    )

    const { result } = renderHook(() => useMerchantDetail('m_removed'), {
      wrapper: createWrapper(),
    })

    await waitFor(() => expect(result.current.state.status).toBe('error'))
    // 错误码与原因都未被改写;数据为空是「没有数据」而不是被冒充成空态
    expect(result.current.error).toMatchObject({ kind: 'business', code: 3006 })
    expect(result.current.data).toBeUndefined()
  })
})

describe('useMerchantDetail · id 为空不发请求(任务 1.1)', () => {
  it('merchantId 为空串时端点函数零调用,四态停在加载态', async () => {
    getMerchantsSpy.mockResolvedValue(DETAIL)

    const { result } = renderHook(() => useMerchantDetail(''), { wrapper: createWrapper() })

    // 先跨一次宏任务:若 enabled 失效,查询会在这段时间内真的发出请求;
    // 不能只靠首检即过的 waitFor(loading 在首帧即成立,断言时点会偏早)
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(getMerchantsSpy).not.toHaveBeenCalled()
    expect(result.current.state.status).toBe('loading')
    expect(result.current.data).toBeUndefined()
  })
})

describe('MerchantDetail · 类型取自生成物(任务 1.1)', () => {
  it('与生成物 cred.components[schemas][MerchantDetail] 是同一类型', () => {
    expectTypeOf<MerchantDetail>().toEqualTypeOf<cred.components['schemas']['MerchantDetail']>()
    expectTypeOf<ReturnType<typeof useMerchantDetail>>().toEqualTypeOf<
      UseApiQueryResult<MerchantDetail>
    >()
  })
})
