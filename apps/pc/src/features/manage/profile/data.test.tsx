/**
 * 档案与价目表数据层用例(openspec 变更 add-manage-backoffice-pages · 任务 2.1;
 * spec「档案与价目表维护」、design.md D2 / D6)。
 *
 * 必测的三条边界:
 * 1. **编号未就绪不发请求**:空串、空白串、含 `/` / `..`、超长编号时两个读 hook 的
 *    `enabled` 为 false,端点函数零调用;页面因此停在「编号未就绪」而不是拼出可疑路径。
 * 2. **合法编号原样透传**:读端点收到的就是页面给的值,不替换、不编码。
 * 3. **写入口同样防御**:即使调用方绕过页面,非法编号也不会进入 `PUT` 路径。
 *
 * 依赖注入:`vi.mock('@minsheng/api-client')` 只替换 `cred` 命名空间下的四个端点函数,
 * 其余导出(含 `ApiError`)保持真实;查询走真实的 `useApiQuery` 与独立 QueryClient。
 */
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import { cred as credApi } from '@minsheng/api-client'
import type { cred } from '@minsheng/api-client/src/generated'
import { createQueryClient } from '../../../query/client'
import {
  isValidMerchantId,
  saveMerchantProfile,
  savePriceList,
  useMerchantProfile,
  usePriceList,
} from './data'

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    cred: {
      ...actual.cred,
      getMerchants: vi.fn(),
      getMerchantsPrice: vi.fn(),
      updateMerchants: vi.fn(),
      updateMerchantsPrice: vi.fn(),
    },
  }
})

/** CRED-5 一店一档样本 */
const DETAIL: cred.components['schemas']['MerchantDetail'] = {
  archive: {
    merchantId: 'm_1',
    name: '张*农资',
    category: '农资',
    creditScore: 92,
  },
}

/** CRED-6 价目表样本 */
const PRICE_LIST: cred.components['schemas']['PriceListQueryResult'] = {
  items: [{ name: '农药(除草剂)', spec: '500ml/瓶', unit: '瓶', price: '15.5' }],
  version: 4,
  updatedAt: '2026-01-15T10:30:00Z',
}

/** 探针:把两个 hook 的四态打印出来,断言「未就绪」时仍停在 loading 且不发请求 */
function Probe({ merchantId }: { merchantId: string }) {
  const profile = useMerchantProfile(merchantId)
  const priceList = usePriceList(merchantId)
  return (
    <output data-testid="states">
      {`${profile.state.status}/${priceList.state.status}`}
    </output>
  )
}

function renderProbe(merchantId: string): void {
  render(
    <QueryClientProvider client={createQueryClient({ retry: 0 })}>
      {createElement(Probe, { merchantId })}
    </QueryClientProvider>,
  )
}

/** 等一小段时间再断言零调用:避免「当前这轮还没调度」被误当成「永远不会调度」 */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 10))

beforeEach(() => {
  vi.mocked(credApi.getMerchants).mockReset()
  vi.mocked(credApi.getMerchantsPrice).mockReset()
  vi.mocked(credApi.updateMerchants).mockReset()
  vi.mocked(credApi.updateMerchantsPrice).mockReset()
  vi.mocked(credApi.getMerchants).mockResolvedValue(DETAIL)
  vi.mocked(credApi.getMerchantsPrice).mockResolvedValue(PRICE_LIST)
  vi.mocked(credApi.updateMerchants).mockResolvedValue({
    merchantId: 'm_1',
    updatedAt: '2026-01-20T10:00:00Z',
  })
  vi.mocked(credApi.updateMerchantsPrice).mockResolvedValue({
    items: PRICE_LIST.items,
    version: 5,
    updatedAt: '2026-01-20T10:00:00Z',
  })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('商户编号白名单(路径段安全)', () => {
  it.each(['m_1', 'mer_202601001', 'A-Z_09', 'a'.repeat(64)])(
    '接受契约风格的编号 %s',
    (merchantId) => {
      expect(isValidMerchantId(merchantId)).toBe(true)
    },
  )

  it.each(['', '   ', '../etc', 'a/b', 'a'.repeat(65), 'm.1', 'm 1', 'm\\1'])(
    '拒绝会改变路径 / 越界的编号 %j',
    (merchantId) => {
      expect(isValidMerchantId(merchantId)).toBe(false)
    },
  )
})

describe('编号未就绪时不发请求', () => {
  it.each(['', '   ', '../etc', 'a/b', 'm.1', 'a'.repeat(65)])(
    'merchantId=%j:两个读端点零调用,四态停在 loading',
    async (merchantId) => {
      renderProbe(merchantId)

      await waitFor(() => {
        expect(screen.getByTestId('states').textContent).toBe('loading/loading')
      })
      await flush()

      expect(credApi.getMerchants).not.toHaveBeenCalled()
      expect(credApi.getMerchantsPrice).not.toHaveBeenCalled()
    },
  )

  it('合法编号原样透传给两个读端点', async () => {
    renderProbe('mer_202601001')

    await waitFor(() => {
      expect(screen.getByTestId('states').textContent).toBe('success/success')
    })
    expect(credApi.getMerchants).toHaveBeenCalledWith('mer_202601001')
    expect(credApi.getMerchantsPrice).toHaveBeenCalledWith('mer_202601001')
  })
})

describe('写入口的编号防御', () => {
  it('非法编号不进 PUT 路径:两条写函数都以业务错误拒绝', async () => {
    await expect(
      saveMerchantProfile('../etc', { scope: '零售' }, 'cred.profile:key'),
    ).rejects.toThrow('商户编号未就绪')
    await expect(
      savePriceList('a/b', { version: 4, items: [] }, 'cred.price:key'),
    ).rejects.toThrow('商户编号未就绪')

    expect(credApi.updateMerchants).not.toHaveBeenCalled()
    expect(credApi.updateMerchantsPrice).not.toHaveBeenCalled()
  })

  it('合法编号与意图键原样透传(写函数不生成、不改写键)', async () => {
    await saveMerchantProfile('m_1', { scope: '零售' }, 'cred.profile:key')
    expect(credApi.updateMerchants).toHaveBeenCalledWith(
      'm_1',
      { scope: '零售' },
      'cred.profile:key',
    )

    await savePriceList('m_1', { version: 4, items: [] }, 'cred.price:key')
    expect(credApi.updateMerchantsPrice).toHaveBeenCalledWith(
      'm_1',
      { version: 4, items: [] },
      'cred.price:key',
    )
  })
})
