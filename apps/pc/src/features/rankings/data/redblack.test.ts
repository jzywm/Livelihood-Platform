/**
 * 红黑榜数据层单测(openspec 变更 add-rankings-page · 任务 1.1;
 * spec shared-rankings「榜单按主体类型与红黑分类取数」)。
 *
 * 覆盖范围:
 * - 查询键 = `queryKeys.cred.listRedblack` + `withQueryParams`,参数含
 *   `type/listType/category/page/pageSize`;端点收到同一组参数;
 * - `pageSize` 首屏缺省 20、上限 100(归一由查询层保证);
 * - 不传契约没有的「本周 / 时间段」参数(键与请求都只有契约的五个字段);
 * - 三条 Scenario:切换主体类型重新取第 1 页、切换红黑榜走服务端、刷新后按地址栏参数恢复
 *   (`page` 作为首个渲染页码传入,故选「卸载后新缓存重新挂载」模拟刷新)。
 *
 * 依赖注入:`vi.mock('@minsheng/api-client')` 只替换 `cred` 命名空间下的 `listRedblack`,
 * 其余导出(`ApiError` 等)保持真实实现;断言的是数据层的键 / 参数装配,不真实发请求。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { createQueryClient, queryKeys, withQueryParams } from '../../../query'
import type { RedBlackItem, RedBlackPage, RedblackListParams } from './redblack'
import { useRedblackList } from './redblack'

// 只替换 cred 命名空间下的红黑榜端点;其余业务服务与 ApiError 等保持真实实现
vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    cred: {
      ...actual.cred,
      listRedblack: vi.fn(),
    },
  }
})

// 必须放在 vi.mock 之后:拿到的是被替换后的 mock 函数
import { cred } from '@minsheng/api-client'

/** CRED-14 的 query 入参类型:取端点函数签名,不手写同形类型 */
type RedBlackQuery = NonNullable<Parameters<typeof cred.listRedblack>[0]>

const listRedblack = vi.mocked(cred.listRedblack)

/** 全部请求入参(测试用):mock 调用记录里的 query,未传时归一为空对象 */
const requests = (): RedBlackQuery[] => listRedblack.mock.calls.map(([query]) => query ?? {})

/** 缓存里的全部查询键:用于断言键经 `withQueryParams` 生成 */
const cacheKeys = (client: QueryClient): readonly (readonly unknown[])[] =>
  client.getQueryCache().getAll().map((query) => query.queryKey)

/** 构造分页出参:字段取自契约 RedBlackPage(PageResult + list) */
const makePage = (
  list: readonly RedBlackItem[],
  page: number,
  pageSize: number,
): RedBlackPage => ({ list: [...list], total: list.length, page, pageSize })

/** 默认假数据:条目 id 带上主体类型 / 红黑 / 页码,便于区分「新参数的数据」与旧缓存 */
const defaultImpl = async (query?: RedBlackQuery): Promise<RedBlackPage> => {
  const type = query?.type ?? 'MERCHANT'
  const listType = query?.listType ?? 'RED'
  const page = query?.page ?? 1
  const pageSize = query?.pageSize ?? 20
  return makePage(
    [
      {
        subjectId: `${type}-${listType}-p${page}`,
        name: `${type}*脱敏名称`,
        subjectType: type,
        score: listType === 'RED' ? 90 : 55,
        listType,
        reason: `${listType} 上榜原因`,
      },
    ],
    page,
    pageSize,
  )
}

/** 查询客户端注入:每个用例独立实例,避免缓存 / 重试计数串用 */
const wrapperFor = (client: QueryClient) =>
  ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children)

/** hook 渲染器:`rerender` 换参数,用于模拟筛选切换 / 地址栏变化 */
const renderList = (client: QueryClient, params: RedblackListParams) =>
  renderHook((props: RedblackListParams) => useRedblackList(props), {
    initialProps: params,
    wrapper: wrapperFor(client),
  })

const waitForStatus = (result: { current: { state: { status: string } } }, status: string) =>
  waitFor(() => expect(result.current.state.status).toBe(status))

beforeEach(() => {
  listRedblack.mockReset()
  listRedblack.mockImplementation(defaultImpl)
})

afterEach(() => {
  cleanup()
})

describe('useRedblackList · 查询键与请求参数(任务 1.1)', () => {
  it('查询键含 type/listType/category/page/pageSize,且请求收到同一组参数', async () => {
    const client = createQueryClient({ retry: 0 })
    const params: RedblackListParams = {
      type: 'PERSON',
      listType: 'BLACK',
      category: '农资',
      page: 2,
      pageSize: 50,
    }

    const { result } = renderList(client, params)
    await waitForStatus(result, 'success')

    expect(listRedblack).toHaveBeenCalledTimes(1)
    expect(requests()[0]).toEqual({
      page: 2,
      pageSize: 50,
      type: 'PERSON',
      listType: 'BLACK',
      category: '农资',
    })
    // 请求上只有契约的五个字段,没有「本周 / 时间段」等契约外参数
    expect(Object.keys(requests()[0]).sort()).toEqual([
      'category',
      'listType',
      'page',
      'pageSize',
      'type',
    ])

    // 键只由 queryKeys.cred.listRedblack + withQueryParams 生成,且参数与请求同一组
    expect(cacheKeys(client)).toEqual([
      withQueryParams(queryKeys.cred.listRedblack, {
        page: 2,
        pageSize: 50,
        type: 'PERSON',
        listType: 'BLACK',
        category: '农资',
      }),
    ])
    const keyParams = cacheKeys(client)[0][2] as Record<string, unknown>
    expect(Object.keys(keyParams).sort()).toEqual([
      'category',
      'listType',
      'page',
      'pageSize',
      'type',
    ])
  })

  it('不传品类时键与请求都不含 category,也不补契约外的时间窗参数', async () => {
    const client = createQueryClient({ retry: 0 })

    const { result } = renderList(client, { type: 'MERCHANT', listType: 'RED' })
    await waitForStatus(result, 'success')

    expect(Object.keys(requests()[0]).sort()).toEqual(['listType', 'page', 'pageSize', 'type'])
    expect(cacheKeys(client)).toEqual([
      withQueryParams(queryKeys.cred.listRedblack, {
        page: 1,
        pageSize: 20,
        type: 'MERCHANT',
        listType: 'RED',
      }),
    ])
  })

  it.each(['', '   '])('category 为空串或纯空白(%j)视为无筛选,键与请求都不下发', async (category) => {
    const client = createQueryClient({ retry: 0 })
    const { result } = renderList(client, {
      type: 'PERSON',
      listType: 'RED',
      category,
    })
    await waitForStatus(result, 'success')

    expect(requests()[0]).not.toHaveProperty('category')
    expect(Object.keys(requests()[0]).sort()).toEqual(['listType', 'page', 'pageSize', 'type'])
    expect(cacheKeys(client)).toEqual([
      withQueryParams(queryKeys.cred.listRedblack, {
        page: 1,
        pageSize: 20,
        type: 'PERSON',
        listType: 'RED',
      }),
    ])
  })

  it('category 首尾空白被 trim 后下发,请求与键同为 trim 后的值', async () => {
    const client = createQueryClient({ retry: 0 })
    const { result } = renderList(client, {
      type: 'PERSON',
      listType: 'RED',
      category: '  农资  ',
    })
    await waitForStatus(result, 'success')

    expect(requests()[0]).toMatchObject({ category: '农资' })
    expect(cacheKeys(client)[0][2]).toMatchObject({ category: '农资' })
  })

  it('pageSize 首屏缺省 20,上限 100(超出由查询层归一,请求与键一致)', async () => {
    const firstClient = createQueryClient({ retry: 0 })
    const first = renderList(firstClient, {
      type: 'MERCHANT',
      listType: 'RED',
    })
    await waitForStatus(first.result, 'success')
    expect(requests()[0].pageSize).toBe(20)
    expect(first.result.current.pageSize).toBe(20)
    expect(cacheKeys(firstClient)[0][2]).toMatchObject({ pageSize: 20 })
    first.unmount()

    listRedblack.mockClear()
    const secondClient = createQueryClient({ retry: 0 })
    const second = renderList(secondClient, {
      type: 'MERCHANT',
      listType: 'RED',
      pageSize: 500,
    })
    await waitForStatus(second.result, 'success')
    expect(requests()[0].pageSize).toBe(100)
    expect(second.result.current.pageSize).toBe(100)
    // 上限归一同时作用于请求与查询键,不出现「请求 100、键 500」的分叉
    expect(cacheKeys(secondClient)[0][2]).toMatchObject({ pageSize: 100 })
  })

  it.each([0, -5, Number.NaN])('pageSize 非法值 %s 归一为 20,请求与键一致', async (pageSize) => {
    const client = createQueryClient({ retry: 0 })
    const { result } = renderList(client, { type: 'MERCHANT', listType: 'RED', pageSize })
    await waitForStatus(result, 'success')

    expect(requests()[0]).toMatchObject({ pageSize: 20 })
    expect(result.current.pageSize).toBe(20)
    expect(cacheKeys(client)[0][2]).toMatchObject({ pageSize: 20 })
  })

  it.each([0, -1, Number.NaN])('page 非法值 %s 归一为 1,请求与键一致', async (page) => {
    const client = createQueryClient({ retry: 0 })
    const { result } = renderList(client, { type: 'MERCHANT', listType: 'RED', page })
    await waitForStatus(result, 'success')

    expect(requests()[0]).toMatchObject({ page: 1 })
    expect(result.current.page).toBe(1)
    expect(cacheKeys(client)[0][2]).toMatchObject({ page: 1 })
  })

  it('服务端返回空页时映射为空态,不与加载态混淆', async () => {
    listRedblack.mockResolvedValueOnce(makePage([], 1, 20))

    const { result } = renderList(createQueryClient({ retry: 0 }), {
      type: 'PERSON',
      listType: 'BLACK',
    })
    await waitForStatus(result, 'empty')
    expect(result.current.data?.list).toEqual([])
  })
})

describe('useRedblackList · spec Scenario 覆盖', () => {
  it('切换主体类型:以 type=PERSON 重新请求第 1 页,旧主体类型条目不再显示', async () => {
    const client = createQueryClient({ retry: 0 })
    const view = renderList(client, { type: 'MERCHANT', listType: 'RED' })
    await waitForStatus(view.result, 'success')

    // 先翻到第 2 页,验证切 tab 会回到第 1 页(而不是带着旧页码请求新主体)
    act(() => view.result.current.nextPage())
    await waitFor(() => expect(view.result.current.page).toBe(2))
    await waitFor(() =>
      expect(view.result.current.data?.list?.[0]?.subjectId).toBe('MERCHANT-RED-p2'),
    )

    view.rerender({ type: 'PERSON', listType: 'RED' })

    await waitFor(() => expect(view.result.current.page).toBe(1))
    await waitFor(() =>
      expect(view.result.current.data?.list?.[0]?.subjectId).toBe('PERSON-RED-p1'),
    )

    const personCalls = requests().filter((query) => query.type === 'PERSON')
    expect(personCalls).toHaveLength(1)
    expect(personCalls[0]).toEqual({
      page: 1,
      pageSize: 20,
      type: 'PERSON',
      listType: 'RED',
    })
    // 不存在「新主体 + 旧页码」的过渡请求
    expect(requests().filter((query) => query.type === 'PERSON' && query.page !== 1)).toHaveLength(
      0,
    )
    // 旧主体类型的条目已不在当前数据里
    expect(
      view.result.current.data?.list?.every((item: RedBlackItem) => item.subjectType === 'PERSON'),
    ).toBe(true)
  })

  it('切换红黑榜:以 listType=BLACK 请求服务端数据,不把红榜条目改名展示', async () => {
    const client = createQueryClient({ retry: 0 })
    const view = renderList(client, { type: 'MERCHANT', listType: 'RED' })
    await waitForStatus(view.result, 'success')
    const redItem = view.result.current.data?.list?.[0]
    expect(redItem?.listType).toBe('RED')

    view.rerender({ type: 'MERCHANT', listType: 'BLACK' })
    await waitFor(() => expect(view.result.current.data?.list?.[0]?.listType).toBe('BLACK'))

    const blackCalls = requests().filter((query) => query.listType === 'BLACK')
    expect(blackCalls).toHaveLength(1)
    expect(blackCalls[0]).toEqual({
      page: 1,
      pageSize: 20,
      type: 'MERCHANT',
      listType: 'BLACK',
    })
    // 黑榜条目来自服务端黑榜请求,不是把红榜条目改个标题
    const blackItem = view.result.current.data?.list?.[0]
    expect(blackItem?.subjectId).toBe('MERCHANT-BLACK-p1')
    expect(blackItem?.subjectId).not.toBe(redItem?.subjectId)
  })

  it('刷新后筛选保持:按地址栏的主体类型/红黑/品类/页码在新缓存里恢复同一页', async () => {
    const params: RedblackListParams = {
      type: 'SUPPLIER',
      listType: 'BLACK',
      category: '生鲜',
      page: 3,
      pageSize: 10,
    }
    const first = renderList(createQueryClient({ retry: 0 }), params)
    await waitForStatus(first.result, 'success')
    expect(requests()[0]).toEqual({
      page: 3,
      pageSize: 10,
      type: 'SUPPLIER',
      listType: 'BLACK',
      category: '生鲜',
    })
    first.unmount()

    // 刷新 = 新查询缓存 + 同一组地址栏参数重新挂载
    const freshClient = createQueryClient({ retry: 0 })
    const second = renderList(freshClient, params)
    await waitForStatus(second.result, 'success')

    expect(requests()[1]).toEqual({
      page: 3,
      pageSize: 10,
      type: 'SUPPLIER',
      listType: 'BLACK',
      category: '生鲜',
    })
    // 恢复的是第 3 页,不会先按第 1 页发一次
    expect(requests().filter((query) => query.page !== 3)).toHaveLength(0)
    expect(second.result.current.page).toBe(3)
    expect(cacheKeys(freshClient)).toEqual([
      withQueryParams(queryKeys.cred.listRedblack, {
        page: 3,
        pageSize: 10,
        type: 'SUPPLIER',
        listType: 'BLACK',
        category: '生鲜',
      }),
    ])
  })
})