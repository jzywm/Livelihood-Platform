/**
 * 列表并发公约单测(任务 1.3,design D4)。
 *
 * 覆盖 spec「列表并发与增量失败」在公约层面可断言的三件事:
 * 1. 序号单调递增且旧值立刻失效;
 * 2. 旧响应到达时 `isCurrent` 为 false ⇒ 不写 items、不写 page、不写 error;
 * 3. 乱序到达的两个并发响应,最终状态只来自最后一次 `next()`。
 *
 * 页面级接入(找好店 / 红黑榜 / 我的订单 / 钱包流水)由 2.3 / 2.4 / 2.6 / 2.7 各自断言;
 * 本文件只钉公约本身,不依赖任何页面与 uni 运行时。
 */

import { describe, expect, it } from 'vitest'
import { applyIfCurrent, createRequestSeq } from './request-seq'

describe('createRequestSeq 序号公约', () => {
  it('next() 从 1 起严格递增', () => {
    const guard = createRequestSeq()

    const seqs = [guard.next(), guard.next(), guard.next(), guard.next()]

    expect(seqs).toEqual([1, 2, 3, 4])
    for (let i = 1; i < seqs.length; i += 1) {
      expect(seqs[i]).toBeGreaterThan(seqs[i - 1] as number)
    }
  })

  it('旧 seq 在 next() 之后 isCurrent 为 false', () => {
    const guard = createRequestSeq()
    const first = guard.next()

    expect(guard.isCurrent(first)).toBe(true)

    const second = guard.next()

    expect(guard.isCurrent(first)).toBe(false)
    expect(guard.isCurrent(second)).toBe(true)
  })

  it('isCurrent 只认最近一次 next() 的返回值', () => {
    const guard = createRequestSeq()
    const seqs = [guard.next(), guard.next(), guard.next()]
    const latest = seqs[seqs.length - 1] as number

    seqs.forEach((seq) => {
      expect(guard.isCurrent(seq)).toBe(seq === latest)
    })
    // 从没被 next() 发过的值一律不认
    expect(guard.isCurrent(999)).toBe(false)
  })

  it('未调用 next() 前没有任何当前请求(0 也不算)', () => {
    const guard = createRequestSeq()

    expect(guard.isCurrent(0)).toBe(false)
    expect(guard.isCurrent(1)).toBe(false)
  })

  it('每个列表各持一个实例,互不使对方的在途请求失效', () => {
    const shops = createRequestSeq()
    const orders = createRequestSeq()

    const shopsToken = shops.next()
    orders.next()
    orders.next()

    // orders 的两次 next() 不影响 shops 的在途请求:没有共享的全局计数器
    expect(shops.isCurrent(shopsToken)).toBe(true)

    // 各自独立从 1 起计数
    expect(orders.next()).toBe(3)
    expect(shops.next()).toBe(2)
    expect(shops.isCurrent(shopsToken)).toBe(false)
  })
})

describe('applyIfCurrent 丢弃助手', () => {
  it('序号仍当前时执行写入并返回其结果', () => {
    const guard = createRequestSeq()
    const token = guard.next()
    let written: string | null = null

    const result = applyIfCurrent(guard, token, () => {
      written = '已写入'
      return 42
    })

    expect(result).toBe(42)
    expect(written).toBe('已写入')
  })

  it('序号过期时跳过写入并返回 undefined', () => {
    const guard = createRequestSeq()
    const stale = guard.next()
    guard.next()
    let written = false

    const result = applyIfCurrent(guard, stale, () => {
      written = true
      return '不应返回'
    })

    expect(result).toBeUndefined()
    expect(written).toBe(false)
  })
})

interface DemoListState {
  filter: string
  items: string[]
  page: number
  error: string | null
}

interface DemoRequest {
  token: number
  filter: string
  page: number
}

/**
 * 迷你列表状态机:把四个列表页要用的写法压到最小 —— 每次请求先 `next()` 取 token,
 * 响应回来经 `applyIfCurrent` 写状态。用来断言「旧响应不写列表、不写页码、不写 error」。
 */
const createDemoList = () => {
  const guard = createRequestSeq()
  const state: DemoListState = { filter: '全部', items: [], page: 1, error: null }

  /** 发起一次请求(重载或加载更多):换新号,并清掉上一次的就地错误 */
  const begin = (filter: string, page: number): DemoRequest => {
    state.filter = filter
    state.error = null
    return { token: guard.next(), filter, page }
  }

  /** 成功响应:过期即整份丢弃(不写 items、不写 page) */
  const resolve = (request: DemoRequest, items: string[]): void => {
    applyIfCurrent(guard, request.token, () => {
      state.items = items
      state.page = request.page
    })
  }

  /** 失败响应:过期同样整份丢弃(不写 error) */
  const reject = (request: DemoRequest, message: string): void => {
    applyIfCurrent(guard, request.token, () => {
      state.error = message
    })
  }

  return { state, begin, resolve, reject }
}

describe('列表并发丢弃语义(spec「列表并发与增量失败」)', () => {
  it('旧筛选的下一页不污染新列表:旧响应后到时只保留新列表与新页码', () => {
    const list = createDemoList()

    const firstPage = list.begin('全部', 1)
    list.resolve(firstPage, ['全部-1', '全部-2'])

    // 「全部」的加载更多在途时,用户切到「已发货」
    const staleNextPage = list.begin('全部', 2)
    const switched = list.begin('已发货', 1)

    // 乱序到达:新请求先回,旧响应后到
    list.resolve(switched, ['已发货-1'])
    list.resolve(staleNextPage, ['全部-1', '全部-2', '全部-3'])

    expect(list.state.items).toEqual(['已发货-1'])
    expect(list.state.page).toBe(1)
    expect(list.state.error).toBeNull()
    expect(list.state.filter).toBe('已发货')
  })

  it('切月以最后一次为准:1 月的慢响应不覆盖 2 月', () => {
    const list = createDemoList()

    const january = list.begin('2026-01', 1)
    const february = list.begin('2026-02', 1)

    list.resolve(february, ['2月-流水-1'])
    list.resolve(january, ['1月-流水-1'])

    expect(list.state.items).toEqual(['2月-流水-1'])
    expect(list.state.page).toBe(1)
    expect(list.state.error).toBeNull()
    expect(list.state.filter).toBe('2026-02')
  })

  it('加载更多失败保留列表:已加载项仍在、页码不前进、错误就地可重试第 2 页', () => {
    const list = createDemoList()

    const firstPage = list.begin('全部', 1)
    list.resolve(firstPage, ['A', 'B'])

    const secondPage = list.begin('全部', 2)
    list.reject(secondPage, '网络不给力，点此重试')

    // 列表保留已加载内容,没被整页打回错误态
    expect(list.state.items).toEqual(['A', 'B'])
    // 页码没有前进:重试仍然打「当前页 + 1」= 第 2 页
    expect(list.state.page).toBe(1)
    // 失败只写增量错误
    expect(list.state.error).toBe('网络不给力，点此重试')
  })

  it('旧请求的失败被丢弃:不写 error', () => {
    const list = createDemoList()

    const firstPage = list.begin('全部', 1)
    list.resolve(firstPage, ['A', 'B'])

    // 旧筛选的加载更多还在途,用户已经切到新筛选并成功拿到新列表
    const staleNextPage = list.begin('全部', 2)
    const switched = list.begin('已发货', 1)
    list.resolve(switched, ['已发货-1'])

    // 旧请求随后失败:既不改列表,也不写错误,新列表的干净状态不被污染
    list.reject(staleNextPage, '请求超时')

    expect(list.state.items).toEqual(['已发货-1'])
    expect(list.state.error).toBeNull()
  })

  it('旧请求的响应不清掉新请求已写下的错误', () => {
    const list = createDemoList()

    const staleNextPage = list.begin('全部', 2)
    // 用户重载第一页(新请求),它失败并写下 error
    const reloaded = list.begin('全部', 1)
    list.reject(reloaded, '服务暂时不可用')
    // 旧的成功响应最后到达:不得把 error 抹平,也不得写列表与页码
    list.resolve(staleNextPage, ['A', 'B', 'C'])

    expect(list.state.error).toBe('服务暂时不可用')
    expect(list.state.items).toEqual([])
    expect(list.state.page).toBe(1)
  })
})
