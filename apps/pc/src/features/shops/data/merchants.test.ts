/**
 * 找好店数据层单测(openspec 变更 add-shops-page · 任务 1.1)。
 *
 * 覆盖 spec「列表以服务端筛选与分页取数」的验收口径:
 * - 关键词与品类组合筛选:查询键与 `query`(落到请求 URL)带同一组参数,不先取全量再本地筛;
 * - 信用分下限:`minScore` 以数字传,0 是合法档位、不当作未传丢掉;
 * - 刷新后筛选保持:入参 `page` 是地址栏页码,首帧就按该页码取数(design D9);
 * - design D1:不夹带契约没有的 `sortBy` / `lng` / `lat` / `radius`;
 * - design D5:每页条数只做 1~100 收敛,默认密度由调用方给;
 * - 契约 maxLength:超长 `keyword` / `category` 在数据层也截到 50,请求参数与查询键同截;
 * - design D7:空页映射为 `empty` 态,四态容器才能渲染业务空态槽位。
 *
 * 取数通道用 `setTransportAdapter` 注入内存适配器:能同时断言「查询键」与「真正发出的
 * 请求参数」,又不必起 MSW;每个用例独立查询客户端并关闭自动重试(照 useAccountProfile.test.tsx 风格)。
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { setTransportAdapter } from '@minsheng/api-client'
import { createQueryClient } from '../../../query/client'
import { MAX_PAGE_SIZE } from '../../../query/pagination'
import { MAX_SHOPS_TEXT_LENGTH, useMerchantsQuery } from './merchants'
import type { MerchantListItem, MerchantsPage, ShopsListParams } from './merchants'

/** 契约 CRED-02 条目示例(docs/接口文档汇总.md 成功示例,字段逐字对齐 schema) */
const MERCHANT: MerchantListItem = {
  merchantId: 'm_20260825001',
  name: '张*饭馆',
  category: '餐饮',
  creditScore: 90,
  reviewRate: 0.95,
  complaintRate: 0.01,
}

/** 一次成功响应:出参 `MerchantPage`(`PageResult` + `list`) */
const pageOf = (list: readonly MerchantListItem[]): MerchantsPage => ({
  list: [...list],
  total: list.length,
  page: 1,
  pageSize: 12,
})

/** 本用例文件发出的请求 URL(按先后顺序),用于断言 `query` 收到的参数 */
let requestedUrls: string[] = []

/**
 * 传输适配器桩:记录 URL,回统一信封(`code=0`),端点函数内部 `request()` 会拆出 `data`。
 * 不触网、不依赖 MSW,断言的是「查询层真的把参数带到了请求上」。
 */
const stubTransport = (payload: MerchantsPage): void => {
  setTransportAdapter(async (config) => {
    requestedUrls.push(config.url)
    return {
      status: 200,
      data: JSON.stringify({ code: 0, message: 'ok', data: payload }),
    }
  })
}

/** 最近一次请求的查询参数 */
const lastUrlParams = (): URLSearchParams => {
  const url = requestedUrls[requestedUrls.length - 1]
  if (url === undefined) throw new Error('用例没有发出请求,无法断言请求参数')
  return new URL(url, 'http://localhost').searchParams
}

/** 当前查询客户端里的全部缓存键(等价于断言「参数并进了键」) */
const cacheKeys = (client: QueryClient): readonly (readonly unknown[])[] =>
  client.getQueryCache().getAll().map((query) => query.queryKey)

/**
 * 等待四态变化:首个用例要付 axios 传输层与 jsdom 的冷启动代价(实测 >1s),
 * 故放宽超时;断言的仍是最终状态,不降低判据。
 */
const waitForStatus = (status: string) =>
  waitFor(() => expect(screen.getByTestId('status').textContent).toBe(status), { timeout: 5000 })

interface ProbeProps {
  readonly params: ShopsListParams
}

/** 探针:把 hook 的四态、页码、页量与条目数摊到 DOM,便于断言 */
function Probe({ params }: ProbeProps) {
  const result = useMerchantsQuery(params)
  return createElement(
    'div',
    null,
    createElement('p', { 'data-testid': 'status' }, result.state.status),
    createElement('p', { 'data-testid': 'page' }, String(result.page)),
    createElement('p', { 'data-testid': 'page-size' }, String(result.pageSize)),
    createElement('p', { 'data-testid': 'rows' }, String(result.data?.list?.length ?? 0)),
  )
}

const scene = (client: QueryClient, params: ShopsListParams) =>
  createElement(QueryClientProvider, { client }, createElement(Probe, { params }))

const renderProbe = (client: QueryClient, params: ShopsListParams) =>
  render(scene(client, params))

beforeEach(() => {
  requestedUrls = []
})

afterEach(() => {
  cleanup()
  // 还原注入的传输适配器,避免影响同进程内其它用例
  setTransportAdapter(null)
})

describe('useMerchantsQuery · 服务端筛选与查询键(任务 1.1)', () => {
  it('查询键与 query 都含 keyword/category/minScore/page/pageSize,且不夹带契约外参数', async () => {
    stubTransport(pageOf([MERCHANT]))
    const client = createQueryClient({ retry: 0 })

    renderProbe(client, { keyword: '张', category: '餐饮', minScore: 85, page: 1, pageSize: 12 })
    await waitForStatus('success')

    // query:五个参数原样落到请求上(minScore 是数字,不转成字符串传参)
    const requestParams = lastUrlParams()
    expect(requestParams.get('keyword')).toBe('张')
    expect(requestParams.get('category')).toBe('餐饮')
    expect(Number(requestParams.get('minScore'))).toBe(85)
    expect(requestParams.get('page')).toBe('1')
    expect(requestParams.get('pageSize')).toBe('12')
    // 契约外参数一个都不许出现(design D1:sortBy / lng / lat / radius 都不传)
    expect([...requestParams.keys()].sort()).toEqual([
      'category',
      'keyword',
      'minScore',
      'page',
      'pageSize',
    ])

    // 查询键:参数经 withQueryParams 并进键,同一端点不同筛选各自缓存
    expect(cacheKeys(client)).toEqual([
      [
        'cred',
        'listMerchants',
        { category: '餐饮', keyword: '张', minScore: 85, page: 1, pageSize: 12 },
      ],
    ])
  })

  it('信用分下限:minScore 以数字进键,0 是合法档位、不当作未传丢掉', async () => {
    stubTransport(pageOf([]))
    const client = createQueryClient({ retry: 0 })

    renderProbe(client, { minScore: 0, page: 1, pageSize: 12 })
    // 空列表同时验证 isEmpty:成功但无条目 → 空态,而不是成功态的空网格
    await waitForStatus('empty')

    // 0 不能被 buildQuery / withQueryParams 当成「未传」丢弃,否则「全部」与「≥0」会共用缓存
    expect(lastUrlParams().get('minScore')).toBe('0')
    expect(cacheKeys(client)).toEqual([
      ['cred', 'listMerchants', { minScore: 0, page: 1, pageSize: 12 }],
    ])
  })

  it('刷新后筛选保持:入参 page 即地址栏页码,首帧就按 page=2 取数', async () => {
    stubTransport(pageOf([MERCHANT]))
    const client = createQueryClient({ retry: 0 })

    renderProbe(client, {
      keyword: '面',
      category: '餐饮',
      minScore: 60,
      page: 2,
      pageSize: 12,
    })
    await waitForStatus('success')

    expect(screen.getByTestId('page').textContent).toBe('2')
    // 首帧没有「先用第 1 页再纠正」的多余请求
    expect(requestedUrls).toHaveLength(1)
    expect(lastUrlParams().get('page')).toBe('2')
    expect(lastUrlParams().get('keyword')).toBe('面')
    expect(lastUrlParams().get('category')).toBe('餐饮')
    expect(lastUrlParams().get('minScore')).toBe('60')
  })
})

describe('useMerchantsQuery · 受控页码与页量(design D5 / D9)', () => {
  it('页码以入参为准:改页码只发该页请求,筛选指纹不随页码变化(不回第 1 页)', async () => {
    stubTransport(pageOf([MERCHANT]))
    const client = createQueryClient({ retry: 0 })
    const view = renderProbe(client, { keyword: '面', page: 1, pageSize: 12 })
    await waitForStatus('success')
    expect(requestedUrls).toHaveLength(1)

    // 地址栏翻到第 3 页:内部 pager 由 effect 对齐,筛选没有被判成「变化」而重置
    view.rerender(scene(client, { keyword: '面', page: 3, pageSize: 12 }))
    await waitFor(() => expect(screen.getByTestId('page').textContent).toBe('3'))
    await waitFor(() => expect(lastUrlParams().get('page')).toBe('3'))

    expect(requestedUrls).toHaveLength(2)
    expect(
      requestedUrls.map((url) => new URL(url, 'http://localhost').searchParams.get('page')),
    ).toEqual(['1', '3'])
    // 两次请求带同一组筛选;缓存只有页码差异,证明 page/pageSize 没有进筛选指纹
    expect(cacheKeys(client)).toEqual([
      ['cred', 'listMerchants', { keyword: '面', page: 1, pageSize: 12 }],
      ['cred', 'listMerchants', { keyword: '面', page: 3, pageSize: 12 }],
    ])
  })

  it('pageSize 只做 1~100 收敛:超上限取 100、非正数取 1、正常值原样透传', async () => {
    stubTransport(pageOf([MERCHANT]))
    const client = createQueryClient({ retry: 0 })
    const view = renderProbe(client, { page: 1, pageSize: 500 })
    await waitForStatus('success')

    expect(lastUrlParams().get('pageSize')).toBe(String(MAX_PAGE_SIZE))
    expect(screen.getByTestId('page-size').textContent).toBe(String(MAX_PAGE_SIZE))

    view.rerender(scene(client, { page: 1, pageSize: 0 }))
    await waitFor(() => expect(lastUrlParams().get('pageSize')).toBe('1'))
    expect(screen.getByTestId('page-size').textContent).toBe('1')

    // 正常值不改写:默认 12 由调用方决定,数据层不再补第二份默认密度
    view.rerender(scene(client, { page: 1, pageSize: 12 }))
    await waitFor(() => expect(lastUrlParams().get('pageSize')).toBe('12'))
    expect(screen.getByTestId('page-size').textContent).toBe('12')
  })
})

describe('useMerchantsQuery · 空白筛选不污染请求与查询键(验收缺口 A)', () => {
  /** 三种「没填」形态:空串 / 只有空白 / 未传;三者都该等价于「不筛」 */
  const BLANK_CASES: readonly { name: string; filters: Partial<ShopsListParams> }[] = [
    { name: '空字符串', filters: { keyword: '', category: '' } },
    { name: '只有空格', filters: { keyword: '   ', category: '\t \n' } },
    { name: '未传', filters: {} },
  ]

  it.each(BLANK_CASES)(
    '$name 时 URL 不出现 keyword= / category=,minScore=0 仍照常传',
    async ({ filters }) => {
      stubTransport(pageOf([MERCHANT]))
      const client = createQueryClient({ retry: 0 })

      renderProbe(client, { ...filters, minScore: 0, page: 1, pageSize: 12 })
      await waitForStatus('success')

      // 请求 URL:空值不能被拼成 `keyword=`/`category=`,否则「字段存在即等值过滤」会滤成 0 条
      const url = requestedUrls[0]
      expect(url).not.toContain('keyword=')
      expect(url).not.toContain('category=')
      const requestParams = lastUrlParams()
      expect(requestParams.has('keyword')).toBe(false)
      expect(requestParams.has('category')).toBe(false)
      // 0 是合法档位,不能跟着空筛选一起被丢掉
      expect(requestParams.get('minScore')).toBe('0')
      expect(requestParams.get('page')).toBe('1')
      expect(requestParams.get('pageSize')).toBe('12')

      // 查询键:空筛选同样不进键,「未传」与「空串」共用同一份缓存身份
      expect(cacheKeys(client)).toEqual([
        ['cred', 'listMerchants', { minScore: 0, page: 1, pageSize: 12 }],
      ])
    },
  )
})

describe('useMerchantsQuery · 文本筛选取值上限(契约 maxLength 50)', () => {
  /**
   * 超长文本必须在数据层也收敛:URL 层不是唯一调用方,若只有地址栏解析截断,
   * 直接调 hook 的调用方(或将来新增的入口)会把 51 字符发给服务端。
   * 断言同时覆盖「真正发出的请求参数」与「查询键」:两处都是 50,才不会有第二份缓存身份。
   */
  it('keyword / category 传入 51 字符时,请求参数与查询键都截到 50', async () => {
    stubTransport(pageOf([MERCHANT]))
    const client = createQueryClient({ retry: 0 })

    // 常量本身锁死契约值:即使有人把它改成 51,下面的长度断言也会跟着变红
    expect(MAX_SHOPS_TEXT_LENGTH).toBe(50)
    const longKeyword = 'k'.repeat(51)
    const longCategory = '品'.repeat(51)
    const expectedKeyword = longKeyword.slice(0, MAX_SHOPS_TEXT_LENGTH)
    const expectedCategory = longCategory.slice(0, MAX_SHOPS_TEXT_LENGTH)

    renderProbe(client, {
      keyword: longKeyword,
      category: longCategory,
      minScore: 0,
      page: 1,
      pageSize: 12,
    })
    await waitForStatus('success')

    const requestParams = lastUrlParams()
    expect(requestParams.get('keyword')).toBe(expectedKeyword)
    expect(requestParams.get('category')).toBe(expectedCategory)
    expect((requestParams.get('keyword') ?? '').length).toBe(50)
    expect((requestParams.get('category') ?? '').length).toBe(50)

    // 查询键与请求同出一份参数:键里也是 50,不存在「51 与 50」两份缓存
    expect(cacheKeys(client)).toEqual([
      [
        'cred',
        'listMerchants',
        {
          category: expectedCategory,
          keyword: expectedKeyword,
          minScore: 0,
          page: 1,
          pageSize: 12,
        },
      ],
    ])
  })

  it('恰好 50 字符不截断:边界值原样下发', async () => {
    stubTransport(pageOf([MERCHANT]))
    const client = createQueryClient({ retry: 0 })
    const atLimit = 'k'.repeat(MAX_SHOPS_TEXT_LENGTH)

    renderProbe(client, { keyword: atLimit, page: 1, pageSize: 12 })
    await waitForStatus('success')

    expect(lastUrlParams().get('keyword')).toBe(atLimit)
  })
})

describe('useMerchantsQuery · 空页判定(design D7)', () => {
  it('有数据为 success、空页为 empty(四态容器据此落到业务空态槽位)', async () => {
    stubTransport(pageOf([MERCHANT]))
    const client = createQueryClient({ retry: 0 })
    const view = renderProbe(client, { page: 1, pageSize: 12 })

    await waitForStatus('success')
    expect(screen.getByTestId('rows').textContent).toBe('1')

    // 换成没有结果的筛选:是空态而非成功态,页面才会渲染「清除筛选」等业务空态
    stubTransport(pageOf([]))
    view.rerender(scene(client, { keyword: '无结果', page: 1, pageSize: 12 }))
    await waitForStatus('empty')
    expect(screen.getByTestId('rows').textContent).toBe('0')
  })
})