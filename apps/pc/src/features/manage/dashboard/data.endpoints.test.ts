/**
 * 工作台默认取数分支用例(openspec 变更 add-manage-backoffice-pages · 任务 4.1)。
 *
 * `data.test.tsx` 用注入替身验证「并行 / 独立降级」;本文件补生产分支:
 * - 待发货 / 待验收各用一次 TRD-2 订单列表请求,`pageSize=1`、状态分别
 *   `PAID` / `PENDING_ACCEPTANCE`,指标值取服务端 `total`(不在前端数当前页条数);
 * - 证照走 CRED-5 一店一档读接口并原样透传 `merchantId`;
 * - 信用分走 CRED-13 `GET /cred/score/mine`(ACC-9 无信用分字段,口径见 `data.ts` 文件头)。
 *
 * 端点函数用模块替身拦下,断言的是「调用参数」与「返回值映射」,不发起网络请求。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cred as credApi, trade as tradeApi } from '@minsheng/api-client'
import type { cred } from '@minsheng/api-client/src/generated'
import {
  loadCreditScore,
  loadLicenseArchive,
  loadPendingAcceptanceCount,
  loadPendingShipmentCount,
} from './data'

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    cred: {
      ...actual.cred,
      getMerchants: vi.fn(),
      listScoreMine: vi.fn(),
    },
    trade: {
      ...actual.trade,
      listOrders: vi.fn(),
    },
  }
})

/** 一店一档读接口样本 */
const archive: cred.components['schemas']['MerchantDetail'] = {
  archive: {
    merchantId: 'm_1',
    name: '张*农资',
    category: '农资',
    creditScore: 92,
  },
}

/** 我的信用分样本 */
const score: cred.components['schemas']['ScoreMineResult'] = {
  subjectId: 'm_1',
  subjectType: 'MERCHANT',
  score: 92,
  dims: [{ name: '基础合规', weight: 1, score: 92 }],
  updatedAt: '2026-11-23T00:00:00Z',
}

beforeEach(() => {
  vi.mocked(tradeApi.listOrders).mockReset()
  vi.mocked(credApi.getMerchants).mockReset()
  vi.mocked(credApi.listScoreMine).mockReset()
})

describe('工作台默认取数分支(生产端点函数)', () => {
  it('待发货计数:只取 1 条,status=PAID,指标值取 total', async () => {
    vi.mocked(tradeApi.listOrders).mockResolvedValue({
      list: [],
      total: 3,
      page: 1,
      pageSize: 1,
    })

    await expect(loadPendingShipmentCount()).resolves.toBe(3)
    expect(tradeApi.listOrders).toHaveBeenCalledTimes(1)
    expect(tradeApi.listOrders).toHaveBeenCalledWith({
      page: 1,
      pageSize: 1,
      status: 'PAID',
    })
  })

  it('待验收计数:status=PENDING_ACCEPTANCE,指标值取 total', async () => {
    vi.mocked(tradeApi.listOrders).mockResolvedValue({
      list: [],
      total: 2,
      page: 1,
      pageSize: 1,
    })

    await expect(loadPendingAcceptanceCount()).resolves.toBe(2)
    expect(tradeApi.listOrders).toHaveBeenCalledWith({
      page: 1,
      pageSize: 1,
      status: 'PENDING_ACCEPTANCE',
    })
  })

  it('证照档案:原样透传 merchantId 给 CRED-5 读接口', async () => {
    vi.mocked(credApi.getMerchants).mockResolvedValue(archive)

    await expect(loadLicenseArchive('m_1')).resolves.toEqual(archive)
    expect(credApi.getMerchants).toHaveBeenCalledWith('m_1')
  })

  it.each(['../etc', 'a/b', 'x'.repeat(65)])(
    '证照档案:非法 merchantId「%s」不调用 CRED-5 端点',
    async (invalidMerchantId) => {
      await expect(loadLicenseArchive(invalidMerchantId)).rejects.toThrow('商户编号不合法')
      expect(credApi.getMerchants).not.toHaveBeenCalled()
    },
  )

  it('信用分:走 CRED-13 我的信用分,不传 subjectId', async () => {
    vi.mocked(credApi.listScoreMine).mockResolvedValue(score)

    await expect(loadCreditScore()).resolves.toEqual(score)
    expect(credApi.listScoreMine).toHaveBeenCalledWith()
  })
})
