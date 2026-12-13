import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import type { RedBlackItem, RedBlackPage } from './data'
import { createRankingsController, formatUpdatedAt } from './page-state'
import type { RankingsQuery } from './params'

/**
 * P-05 页面状态机用例(任务 2.5)。
 *
 * 取数用同签名替身,断言的是**最终下发给 `GET /cred/redblack` 的契约参数**;
 * 契约出处:`services/cred/docs/openapi.yaml:550-594`(参数)、`:1127-1158`(条目字段)。
 */

const item = (overrides: Partial<RedBlackItem> = {}): RedBlackItem => ({
  subjectId: 'm_20260825001',
  name: '张*饭馆',
  subjectType: 'MERCHANT',
  score: 90,
  listType: 'RED',
  reason: '放心供应商',
  updatedAt: '2026-01-15T10:30:00Z',
  ...overrides,
})

const pageOf = (
  list: readonly RedBlackItem[],
  overrides: { readonly total?: number; readonly page?: number; readonly pageSize?: number } = {},
): RedBlackPage => ({
  list: [...list],
  total: overrides.total ?? list.length,
  page: overrides.page ?? 1,
  pageSize: overrides.pageSize ?? 20,
})

/** 记录每次下发参数的取数替身 */
const recordingFetcher = (page: RedBlackPage = pageOf([])) => {
  const calls: RankingsQuery[] = []
  const fetchPage = async (query: RankingsQuery): Promise<RedBlackPage> => {
    calls.push(query)
    return page
  }
  return { calls, fetchPage }
}

const DEFAULT_QUERY: RankingsQuery = {
  page: 1,
  pageSize: 20,
  type: 'MERCHANT',
  listType: 'RED',
}

describe('P-05 非法 type / listType 回退默认(不抛错、不告警)', () => {
  const ILLEGAL_CASES = [
    { field: 'type', value: 'abc' },
    { field: 'type', value: 'merchant' },
    { field: 'type', value: '' },
    { field: 'listType', value: 'xyz' },
    { field: 'listType', value: 'black' },
    { field: 'listType', value: '' },
  ] as const

  it.each(ILLEGAL_CASES)(
    '非法 $field=$value:请求参数等于默认值,照常发请求',
    async ({ field, value }) => {
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        const { calls, fetchPage } = recordingFetcher(pageOf([item()]))
        const controller = createRankingsController({ fetchPage })

        await expect(controller.start({ [field]: value })).resolves.toBeUndefined()

        expect(calls).toEqual([DEFAULT_QUERY])
        expect(controller.state.value).toBe('ready')
        expect(controller.listType.value).toBe('RED')
        expect(controller.subjectType.value).toBe('MERCHANT')
        expect(errorSpy).not.toHaveBeenCalled()
        expect(warnSpy).not.toHaveBeenCalled()
      } finally {
        errorSpy.mockRestore()
        warnSpy.mockRestore()
      }
    },
  )

  it('type 与 listType 同时非法时两者都回退,合法分页参数仍保留', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()]))
    const controller = createRankingsController({ fetchPage })

    await controller.start({ type: 'Admin', listType: 'Blue', page: '2', pageSize: '50' })

    expect(calls).toEqual([{ page: 2, pageSize: 50, type: 'MERCHANT', listType: 'RED' }])
  })
})

describe('P-05 页大小默认 20 与上限 100', () => {
  it('未传 pageSize 时请求 20', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()]))
    await createRankingsController({ fetchPage }).start()

    expect(calls[0]?.pageSize).toBe(20)
  })

  it('pageSize=1000 时请求夹到 100', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()]))
    await createRankingsController({ fetchPage }).start({ pageSize: '1000' })

    expect(calls[0]?.pageSize).toBe(100)
  })

  it.each(['abc', '0', '-5', ''])('pageSize=%j 时回退 20', async (value) => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()]))
    await createRankingsController({ fetchPage }).start({ pageSize: value })

    expect(calls[0]?.pageSize).toBe(20)
  })
})

describe('P-05 红黑切换', () => {
  it('切到黑榜后请求 listType=BLACK 且回到第 1 页', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()], { total: 120 }))
    const controller = createRankingsController({ fetchPage })

    await controller.start()
    await controller.goToPage(3)
    expect(calls[calls.length - 1]).toMatchObject({ page: 3, listType: 'RED' })

    await controller.switchListType('BLACK')

    expect(calls[calls.length - 1]).toEqual({
      page: 1,
      pageSize: 20,
      type: 'MERCHANT',
      listType: 'BLACK',
    })
    expect(controller.listType.value).toBe('BLACK')
    expect(controller.page.value).toBe(1)
  })

  it('不带目标时在两个契约值之间切换,同样回到第 1 页', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()], { total: 120 }))
    const controller = createRankingsController({ fetchPage })

    await controller.start({ listType: 'BLACK' })
    await controller.goToPage(2)
    await controller.switchListType()

    expect(calls[calls.length - 1]).toMatchObject({ page: 1, listType: 'RED' })
  })
})

describe('P-05 主体类型筛选', () => {
  it('三个可选主体类型都映射到契约允许值,切换后回到第 1 页', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()], { total: 120 }))
    const controller = createRankingsController({ fetchPage })

    await controller.start()
    await controller.goToPage(2)

    for (const value of ['MERCHANT', 'PERSON', 'SUPPLIER'] as const) {
      await controller.selectSubjectType(value)
      expect(calls[calls.length - 1]).toMatchObject({ page: 1, type: value })
    }
  })

  it('筛选后请求只带合法主体类型值', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()]))
    await createRankingsController({ fetchPage }).start({ type: 'SUPPLIER' })

    expect(calls[0]?.type).toBe('SUPPLIER')
  })
})

describe('P-05 只使用契约内参数', () => {
  it('无品类时请求键恰为 page / pageSize / type / listType', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()]))
    await createRankingsController({ fetchPage }).start()

    expect(Object.keys(calls[0] ?? {})).toEqual(['page', 'pageSize', 'type', 'listType'])
  })

  it('有品类时补上 category,键集合仍 ⊆ 契约五参数', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()]))
    const controller = createRankingsController({ fetchPage })

    await controller.start({ category: ' 生鲜 ' })

    expect(calls[0]?.category).toBe('生鲜')
    expect(Object.keys(calls[0] ?? {}).sort()).toEqual([
      'category',
      'listType',
      'page',
      'pageSize',
      'type',
    ])
  })
})

describe('P-05 品类提交:同值去重与契约长度(BUG-003 / BUG-004)', () => {
  it('同值品类只发一次请求:确认与失焦两条提交路径合流', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()]))
    const controller = createRankingsController({ fetchPage })

    await controller.start()
    await controller.setCategory('餐饮')
    await controller.setCategory('餐饮')

    expect(calls).toHaveLength(2)
    expect(calls[calls.length - 1]).toMatchObject({ page: 1, category: '餐饮' })
  })

  it('同值但首尾空白不同,也按归一后的值去重', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()]))
    const controller = createRankingsController({ fetchPage })

    await controller.start()
    await controller.setCategory('  餐饮  ')
    await controller.setCategory('餐饮')

    expect(calls).toHaveLength(2)
  })

  it('改变品类值时正常再发一条,并回到第 1 页(不是时间窗去抖)', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()], { total: 120 }))
    const controller = createRankingsController({ fetchPage })

    await controller.start()
    await controller.goToPage(2)
    await controller.setCategory('餐饮')
    await controller.setCategory('生鲜')

    expect(calls).toHaveLength(4)
    expect(calls[calls.length - 1]).toMatchObject({ page: 1, category: '生鲜' })
  })

  it('60 字品类不发超长请求:归一截到契约上限 50', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()]))
    const controller = createRankingsController({ fetchPage })

    await controller.start()
    await controller.setCategory('餐'.repeat(60))

    expect(calls[calls.length - 1]?.category).toHaveLength(50)
  })

  it('从页面 query 带入超长品类同样不会原样下发', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([item()]))
    await createRankingsController({ fetchPage }).start({ category: '餐'.repeat(60) })

    expect(calls[0]?.category).toHaveLength(50)
  })
})

describe('P-05 四态与空态引导', () => {
  it('请求未返回时为 loading,返回空页时为 empty', async () => {
    let release: ((page: RedBlackPage) => void) | undefined
    const fetchPage = (): Promise<RedBlackPage> =>
      new Promise((resolve) => {
        release = resolve
      })
    const controller = createRankingsController({ fetchPage })

    const pending = controller.start()
    expect(controller.state.value).toBe('loading')

    release?.(pageOf([]))
    await pending

    expect(controller.state.value).toBe('empty')
    expect(controller.emptyActionText.value).toBe('看看黑榜')
  })

  it('有数据时为 ready,并给出总页数', async () => {
    const { fetchPage } = recordingFetcher(pageOf([item()], { total: 120 }))
    const controller = createRankingsController({ fetchPage })

    await controller.start()

    expect(controller.state.value).toBe('ready')
    expect(controller.total.value).toBe(120)
    expect(controller.totalPages.value).toBe(6)
  })

  it('空态引导动作切到另一榜并重新取数', async () => {
    const { calls, fetchPage } = recordingFetcher(pageOf([]))
    const controller = createRankingsController({ fetchPage })

    await controller.start()
    expect(controller.state.value).toBe('empty')

    await controller.emptyAction()

    expect(calls[calls.length - 1]).toMatchObject({ page: 1, listType: 'BLACK' })
  })

  it('网络错误归到网络态,文案来自 describeRequestError', async () => {
    const fetchPage = async (): Promise<RedBlackPage> => {
      throw new ApiError('网络异常', { kind: 'network' })
    }
    const controller = createRankingsController({ fetchPage })

    await controller.start()

    expect(controller.state.value).toBe('error')
    expect(controller.errorKind.value).toBe('network')
  })

  it('无权限归到 forbidden 态并说明原因', async () => {
    const fetchPage = async (): Promise<RedBlackPage> => {
      throw new ApiError('无权访问该榜单', { kind: 'forbidden', code: 2002 })
    }
    const controller = createRankingsController({ fetchPage })

    await controller.start()

    expect(controller.state.value).toBe('forbidden')
    expect(controller.permissionReason.value).toBe('无权访问该榜单')
  })

  it('重试沿用当前查询并恢复就绪态', async () => {
    let shouldFail = true
    const calls: RankingsQuery[] = []
    const fetchPage = async (query: RankingsQuery): Promise<RedBlackPage> => {
      calls.push(query)
      if (shouldFail) throw new ApiError('服务暂时不可用', { kind: 'http', status: 503 })
      return pageOf([item()])
    }
    const controller = createRankingsController({ fetchPage })

    await controller.start()
    expect(controller.state.value).toBe('error')
    expect(controller.errorKind.value).toBe('service')

    shouldFail = false
    await controller.retry()

    expect(controller.state.value).toBe('ready')
    expect(calls).toHaveLength(2)
  })

  it('后发请求覆盖先发请求:过期响应不回填', async () => {
    const pending: ((page: RedBlackPage) => void)[] = []
    const fetchPage = (): Promise<RedBlackPage> =>
      new Promise((resolve) => {
        pending.push(resolve)
      })
    const controller = createRankingsController({ fetchPage })

    const first = controller.start()
    const second = controller.start()
    expect(pending).toHaveLength(2)

    pending[1]?.(pageOf([item({ name: '最新榜单' })]))
    await second
    pending[0]?.(pageOf([item({ name: '过期榜单' })]))
    await first

    expect(controller.items.value[0]?.name).toBe('最新榜单')
  })
})

describe('P-05 列表并发:旧响应整份丢弃(design D4 / spec「列表并发与增量失败」)', () => {
  /** 手动收放的取数替身:记录每次下发参数,响应由用例决定到达顺序 */
  const deferredFetcher = () => {
    const calls: RankingsQuery[] = []
    const pending: { resolve: (page: RedBlackPage) => void; reject: (error: unknown) => void }[] =
      []
    const fetchPage = (query: RankingsQuery): Promise<RedBlackPage> => {
      calls.push(query)
      return new Promise<RedBlackPage>((resolve, reject) => {
        pending.push({ resolve, reject })
      })
    }
    return { calls, pending, fetchPage }
  }

  it('spec「旧筛选的下一页不污染新列表」:旧榜单慢响应到达后不写列表、不写页码', async () => {
    const { calls, pending, fetchPage } = deferredFetcher()
    const controller = createRankingsController({ fetchPage })

    // 红榜第 1 页先回,让 totalPages > 1,「加载更多」才真的会发第 2 页请求
    const firstPage = controller.start()
    pending[0]?.resolve(pageOf([item({ name: '红榜第 1 页' })], { total: 120 }))
    await firstPage

    // 「全部」的加载更多在途时,用户切到黑榜(spec 场景:旧筛选的下一页不污染新列表)
    const staleNextPage = controller.goToPage(2)
    const switched = controller.switchListType('BLACK')

    expect(calls.map((query) => `${query.listType}-${query.page}`)).toEqual([
      'RED-1',
      'RED-2',
      'BLACK-1',
    ])

    // 新榜单先回,旧榜单第 2 页后回:旧响应 MUST 被丢弃
    pending[2]?.resolve(pageOf([item({ name: '黑榜最新' })], { total: 40 }))
    await switched
    pending[1]?.resolve(pageOf([item({ name: '红榜旧第 2 页' })], { total: 999 }))
    await staleNextPage

    expect(controller.items.value.map((row) => row.name)).toEqual(['黑榜最新'])
    expect(controller.total.value).toBe(40)
    // 旧响应不得把页码写回(切换后仍是第 1 页)
    expect(controller.page.value).toBe(1)
    expect(controller.listType.value).toBe('BLACK')
    expect(controller.state.value).toBe('ready')
  })

  it('旧请求的失败同样丢弃:不把已就绪的新列表打回错误态', async () => {
    const { pending, fetchPage } = deferredFetcher()
    const controller = createRankingsController({ fetchPage })

    const firstPage = controller.start()
    const switched = controller.switchListType('BLACK')

    pending[1]?.resolve(pageOf([item({ name: '黑榜最新' })]))
    await switched
    pending[0]?.reject(new ApiError('旧请求超时', { kind: 'network' }))
    await firstPage

    expect(controller.state.value).toBe('ready')
    expect(controller.items.value.map((row) => row.name)).toEqual(['黑榜最新'])
  })
})

describe('P-05 展示用格式化', () => {
  it('updatedAt 按东八区取日期部分:UTC 前 10 位不是展示结果', () => {
    // 东八区 18:30,仍是同一天
    expect(formatUpdatedAt('2026-01-15T10:30:00Z')).toBe('2026-01-15')
    // 东八区 23:59,边界内仍是同一天
    expect(formatUpdatedAt('2026-01-15T15:59:00Z')).toBe('2026-01-15')
    // 东八区次日 06:30:直接截 UTC 字面量会错成 01-15
    expect(formatUpdatedAt('2026-01-15T22:30:00Z')).toBe('2026-01-16')
    expect(formatUpdatedAt(undefined)).toBe('')
  })
})
