/**
 * 「我的」页状态机单测(任务 2.6 / P-06;R9:未启动后端,用单测断言请求次数与 path 集合)。
 *
 * 覆盖验收要求的六类行为:
 * 1. 跨月同一接口:连续切两个月 → 两次请求 path 相同、只有月份 query 不同(路径集合大小 = 1);
 * 2. 分页:page 递增;没有更多数据不再请求;
 * 3. 汇总按 `WalletSummary` 字段落地,不补契约外字段;
 * 4. 多数据区互不拖累(汇总失败不影响流水与信用分);
 * 5. 信用分只读本人(不带 personId,2002 走无权限态,口径 P-24);
 * 6. 首屏三区各发一次请求(一类请求只发一次)。
 */

import { describe, expect, it } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import { describeRequestError } from '../../request'
import type { RequestOptions } from '../../request'
import { createMineController, toRegionFailure } from './use-mine'
import {
  FLOW_PAGE_SIZE,
  SCORE_MINE_PATH,
  WALLET_FLOWS_PATH,
  WALLET_SUMMARY_PATH,
} from './mine-data'
import type { MineRequest } from './mine-data'

type Query = NonNullable<RequestOptions['query']>

interface RecordedCall {
  readonly path: string
  readonly query: Query
}

interface FakeRequest {
  readonly calls: RecordedCall[]
  readonly request: MineRequest
}

/** 注入式请求替身:记录 path + query,按 handler 决定回什么 / 抛什么 */
const createFakeRequest = (handler: (path: string, query: Query) => unknown): FakeRequest => {
  const calls: RecordedCall[] = []
  const request = (async (path: string, options?: RequestOptions): Promise<unknown> => {
    const query = options?.query ?? {}
    calls.push({ path, query })
    return handler(path, query)
  }) as unknown as MineRequest
  return { calls, request }
}

const NOW = new Date('2026-02-15T00:00:00Z').getTime()

const scoreResult = () => ({
  subjectId: 'p_20260101',
  subjectType: 'PERSON' as const,
  score: 88,
  dims: [{ name: '基础合规', weight: 0.6, score: 92 }],
  updatedAt: '2026-01-15T10:30:00Z',
  deductions: [{ reason: '投诉办结扣分', points: -2, at: '2026-01-10T09:00:00Z' }],
})

const summaryResult = () => ({
  totalIn: '8200.00',
  totalOut: '12.80',
  byType: [{ type: 'PAYROLL' as const, count: 3, amount: '8200.00' }],
})

/** 按页码生成一页流水:id 带页号,便于断言翻页是追加而不是替换 */
const flowPage = (page: number, pageSize: number, total: number) => {
  const start = (page - 1) * pageSize
  const count = Math.max(0, Math.min(pageSize, total - start))
  return {
    list: Array.from({ length: count }, (_, index) => ({
      flowId: `flw_${page}_${index}`,
      type: 'SERVICE_FEE' as const,
      direction: 'OUT' as const,
      amount: '1.00',
      status: 'SUCCEEDED' as const,
      occurredAt: '2026-01-15T10:30:00Z',
    })),
    total,
    page,
    pageSize,
  }
}

const successHandler =
  (total: number) =>
  (path: string, query: Query): unknown => {
    if (path === SCORE_MINE_PATH) return scoreResult()
    if (path === WALLET_SUMMARY_PATH) return summaryResult()
    if (path === WALLET_FLOWS_PATH) {
      return flowPage(Number(query.page ?? 1), Number(query.pageSize ?? FLOW_PAGE_SIZE), total)
    }
    throw new Error(`未预期的 path: ${path}`)
  }

const flowsCalls = (fake: FakeRequest): RecordedCall[] =>
  fake.calls.filter((call) => call.path === WALLET_FLOWS_PATH)

describe('首屏加载与数据区独立', () => {
  it('首屏三区各发一次请求,三个 path 各一条', async () => {
    const fake = createFakeRequest(successHandler(45))
    const controller = createMineController({ request: fake.request, now: () => NOW })

    await controller.loadAll()

    const paths = fake.calls.map((call) => call.path)
    expect(paths).toHaveLength(3)
    expect(new Set(paths).size).toBe(3)
    expect(paths.sort()).toEqual([SCORE_MINE_PATH, WALLET_FLOWS_PATH, WALLET_SUMMARY_PATH].sort())
    expect(controller.score.status).toBe('ready')
    expect(controller.summary.status).toBe('ready')
    expect(controller.flows.status).toBe('ready')
    expect(controller.flows.items).toHaveLength(FLOW_PAGE_SIZE)
  })

  it('汇总失败不影响流水与信用分(各自独立四态)', async () => {
    const failure = new ApiError('服务暂时不可用', { kind: 'http', status: 500 })
    const fake = createFakeRequest((path, query) => {
      if (path === WALLET_SUMMARY_PATH) throw failure
      return successHandler(45)(path, query)
    })
    const controller = createMineController({ request: fake.request, now: () => NOW })

    await controller.loadAll()

    expect(controller.summary.status).toBe('error')
    expect(controller.summary.errorKind).toBe('service')
    expect(controller.summary.message).toBe(describeRequestError(failure).message)
    // 另外两区照常就绪
    expect(controller.score.status).toBe('ready')
    expect(controller.flows.status).toBe('ready')
    expect(controller.flows.items).toHaveLength(FLOW_PAGE_SIZE)
  })

  it('流水失败不影响汇总与信用分,并按错误类别落到网络态', async () => {
    const failure = new ApiError('网络连接失败,请检查网络', { kind: 'network' })
    const fake = createFakeRequest((path, query) => {
      if (path === WALLET_FLOWS_PATH) throw failure
      return successHandler(45)(path, query)
    })
    const controller = createMineController({ request: fake.request, now: () => NOW })

    await controller.loadAll()

    expect(controller.flows.status).toBe('error')
    expect(controller.flows.errorKind).toBe('network')
    expect(controller.score.status).toBe('ready')
    expect(controller.summary.status).toBe('ready')
  })
})

describe('信用分:只读本人(口径 P-24)', () => {
  it('请求不带任何参数,2002 走无权限态且不渲染空档案', async () => {
    const fake = createFakeRequest(() => {
      throw new ApiError('无权查看本人信用分', { kind: 'forbidden', code: 2002, status: 403 })
    })
    const controller = createMineController({ request: fake.request, now: () => NOW })

    await controller.reloadScore()

    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]?.path).toBe(SCORE_MINE_PATH)
    expect(fake.calls[0]?.query).toEqual({})
    expect(controller.score.status).toBe('forbidden')
    expect(controller.score.message).toBe('无权查看本人信用分')
    expect(controller.score.data).toBeNull()
  })

  it('未认证文案与限流文案来自统一错误映射', () => {
    expect(
      toRegionFailure(new ApiError('x', { kind: 'unauthenticated', code: 2001 })).message,
    ).toBe('登录已过期，请重新登录')
    expect(
      toRegionFailure(new ApiError('x', { kind: 'rate-limited', code: 2004 })).message,
    ).toBe('操作过于频繁，请稍后再试')
  })
})

describe('钱包流水:跨月同一分页接口', () => {
  it('连续切两个月:两次请求 path 相同,只有月份 query 不同,路径集合大小为 1', async () => {
    const fake = createFakeRequest(successHandler(1))
    const controller = createMineController({ request: fake.request, now: () => NOW })

    await controller.reloadFlows()
    await controller.selectMonth('2026-01')

    const calls = flowsCalls(fake)
    expect(calls).toHaveLength(2)
    const paths = new Set(calls.map((call) => call.path))
    expect(paths.size).toBe(1)
    expect([...paths]).toEqual([WALLET_FLOWS_PATH])

    const [february, january] = calls
    expect(february?.query.from).toBe('2026-02-01')
    expect(february?.query.to).toBe('2026-02-28')
    expect(january?.query.from).toBe('2026-01-01')
    expect(january?.query.to).toBe('2026-01-31')
    // 切月回第 1 页,page 不随上一个月累加
    expect(february?.query.page).toBe(1)
    expect(january?.query.page).toBe(1)
    expect(controller.flows.month).toBe('2026-01')
  })
})

describe('钱包流水:分页', () => {
  it('翻页 page 递增;无更多数据后不再发起请求', async () => {
    const fake = createFakeRequest(successHandler(45))
    const controller = createMineController({ request: fake.request, now: () => NOW })

    await controller.reloadFlows()
    expect(controller.flows.hasMore).toBe(true)

    await controller.loadMore()
    await controller.loadMore()

    expect(flowsCalls(fake).map((call) => call.query.page)).toEqual([1, 2, 3])
    expect(controller.flows.items).toHaveLength(45)
    expect(controller.flows.page).toBe(3)
    expect(controller.flows.hasMore).toBe(false)

    // 已无更多数据:再点「加载更多」不发第 4 次请求
    await controller.loadMore()
    expect(flowsCalls(fake)).toHaveLength(3)
  })

  it('无流水:就绪且零行,不请求下一页', async () => {
    const fake = createFakeRequest(successHandler(0))
    const controller = createMineController({ request: fake.request, now: () => NOW })

    await controller.reloadFlows()
    await controller.loadMore()

    expect(controller.flows.status).toBe('ready')
    expect(controller.flows.items).toEqual([])
    expect(controller.flows.hasMore).toBe(false)
    expect(flowsCalls(fake)).toHaveLength(1)
  })

  it('翻页失败保留已加载列表,只提示并允许重试', async () => {
    const fake = createFakeRequest((path, query) => {
      if (path === WALLET_FLOWS_PATH && Number(query.page) === 2) {
        throw new ApiError('服务开小差', { kind: 'http', status: 500 })
      }
      return successHandler(45)(path, query)
    })
    const controller = createMineController({ request: fake.request, now: () => NOW })

    await controller.reloadFlows()
    await controller.loadMore()

    expect(controller.flows.items).toHaveLength(FLOW_PAGE_SIZE)
    expect(controller.flows.status).toBe('ready')
    expect(controller.flows.loadMoreError).toBe('服务开小差')
    expect(controller.flows.loadingMore).toBe(false)
  })
})

describe('记账汇总:按 WalletSummary 字段落地', () => {
  it('视图只有 totalIn / totalOut / byType,金额与笔数保持契约原值', async () => {
    const fake = createFakeRequest(successHandler(1))
    const controller = createMineController({ request: fake.request, now: () => NOW })

    await controller.reloadSummary()

    const data = controller.summary.data
    expect(data).not.toBeNull()
    expect(Object.keys(data ?? {}).sort()).toEqual(['byType', 'totalIn', 'totalOut'])
    expect(data?.totalIn).toBe('8200.00')
    expect(data?.totalOut).toBe('12.80')
    expect(data?.byType).toEqual([{ type: 'PAYROLL', label: '代发', countText: '3 笔', amount: '8200.00' }])
  })
})

describe('P-08 证照入口:按会话角色显隐(不依赖三区加载态)', () => {
  it('经营角色:入口可见并跳 P-08;角色读的是会话,不发请求', async () => {
    const fake = createFakeRequest(successHandler(1))
    const navigations: string[] = []
    const controller = createMineController({
      request: fake.request,
      now: () => NOW,
      navigate: (url) => navigations.push(url),
      readRole: () => 'MERCHANT',
    })

    await controller.loadAll()
    expect(controller.identity.role).toBe('MERCHANT')
    expect(controller.identity.merchantEntryVisible).toBe(true)

    controller.openMerchantOcr()
    expect(navigations).toEqual(['/pages/merchant/ocr/index'])
    // 角色是会话读,不额外发请求(仍只有三区各一次)
    expect([...fake.calls.map((call) => call.path)].sort()).toEqual(
      [SCORE_MINE_PATH, WALLET_FLOWS_PATH, WALLET_SUMMARY_PATH].sort(),
    )
  })

  it('消费角色:入口不可见,直接调用也不跳转、不弹错', async () => {
    const fake = createFakeRequest(successHandler(1))
    const navigations: string[] = []
    const controller = createMineController({
      request: fake.request,
      now: () => NOW,
      navigate: (url) => navigations.push(url),
      readRole: () => 'CONSUMER',
    })

    await controller.loadAll()
    expect(controller.identity.merchantEntryVisible).toBe(false)

    controller.openMerchantOcr()
    expect(navigations).toEqual([])
  })

  it('角色未知(fail closed):入口不可见', async () => {
    const fake = createFakeRequest(successHandler(1))
    const controller = createMineController({
      request: fake.request,
      now: () => NOW,
      readRole: () => null,
    })

    await controller.loadAll()
    expect(controller.identity.role).toBeNull()
    expect(controller.identity.merchantEntryVisible).toBe(false)
  })

  it('refreshRole 重新读会话:登录角色变化后入口即时跟随', () => {
    let role: 'CONSUMER' | 'MERCHANT' = 'CONSUMER'
    const controller = createMineController({
      readRole: () => role,
      now: () => NOW,
    })

    expect(controller.identity.merchantEntryVisible).toBe(false)
    role = 'MERCHANT'
    controller.refreshRole()
    expect(controller.identity.merchantEntryVisible).toBe(true)
  })
})

describe('巡页回归:已知页面缺陷（docs/qa/MP-缺陷台账.md）', () => {
  // BUG-007:404 + 3006「无信用档案」是合法空态,不得折成服务错误态;
  // 只有网络错误与 5xx 才走错误态 + 重试。
  it('BUG-007:404 + 3006 落「暂无信用档案」空态,而不是服务错误态', async () => {
    const failure = toRegionFailure(
      new ApiError('对象不存在', { kind: 'http', code: 3006, status: 404 }),
    )
    // ① 失败映射本身:ready(合法空态),不携带错误文案
    expect(failure.status).toBe('ready')
    expect(failure.message).not.toContain('服务')
    expect(failure.message).not.toContain('对象不存在')

    // ② 状态机:信用分区 ready + data 为空 + archiveMissing,不落 error
    const noArchive = () => {
      throw new ApiError('对象不存在', { kind: 'http', code: 3006, status: 404 })
    }
    const fake = createFakeRequest((path, query) => {
      if (path === SCORE_MINE_PATH) return noArchive()
      return successHandler(1)(path, query)
    })
    const controller = createMineController({ request: fake.request, now: () => NOW })

    await controller.loadAll()

    expect(controller.score.status).toBe('ready')
    expect(controller.score.status).not.toBe('error')
    expect(controller.score.data).toBeNull()
    expect(controller.score.archiveMissing).toBe(true)
    expect(controller.score.message).toBe('')
  })

  it('BUG-007 的反面:5xx 与网络错误仍落错误态(保留重试入口)', async () => {
    const service = createFakeRequest(() => {
      throw new ApiError('服务暂时不可用', { kind: 'http', status: 500 })
    })
    const serviceController = createMineController({ request: service.request, now: () => NOW })
    await serviceController.reloadScore()
    expect(serviceController.score.status).toBe('error')
    expect(serviceController.score.errorKind).toBe('service')
    expect(serviceController.score.archiveMissing).toBe(false)
    expect(serviceController.score.message).toBe('服务暂时不可用')

    const network = createFakeRequest(() => {
      throw new ApiError('网络连接失败,请检查网络', { kind: 'network' })
    })
    const networkController = createMineController({ request: network.request, now: () => NOW })
    await networkController.reloadScore()
    expect(networkController.score.status).toBe('error')
    expect(networkController.score.errorKind).toBe('network')
    expect(networkController.score.archiveMissing).toBe(false)
  })

  // BUG-017 (= 静态 S-05):切月无请求序号,慢的旧月响应会覆盖新月份列表与高亮。
  it('BUG-017:切月竞态下旧月响应不得覆盖新月份', async () => {
    let resolveJanuary!: (value: unknown) => void
    const january = new Promise<unknown>((resolve) => {
      resolveJanuary = resolve
    })
    const fake = createFakeRequest((path, query) => {
      if (path === SCORE_MINE_PATH) return scoreResult()
      if (path === WALLET_SUMMARY_PATH) return summaryResult()
      if (path === WALLET_FLOWS_PATH) {
        return String(query.from ?? '').startsWith('2026-01')
          ? january
          : flowPage(1, FLOW_PAGE_SIZE, 1)
      }
      throw new Error(`未预期的 path: ${path}`)
    })
    const controller = createMineController({ request: fake.request, now: () => NOW })

    const first = controller.selectMonth('2026-01')
    await controller.selectMonth('2026-02')

    // 2 月已完成:1 条流水、总数 1、第 1 页
    expect(controller.flows.month).toBe('2026-02')
    expect(controller.flows.items).toHaveLength(1)
    expect(controller.flows.total).toBe(1)
    expect(controller.flows.page).toBe(1)

    // 旧月慢响应到达:整份丢弃 —— 不写 items、不写 page、不写 total、不写 error
    resolveJanuary(flowPage(1, FLOW_PAGE_SIZE, 5))
    await first

    expect(controller.flows.month).toBe('2026-02')
    expect(controller.flows.items).toHaveLength(1)
    expect(controller.flows.total).toBe(1)
    expect(controller.flows.page).toBe(1)
    expect(controller.flows.status).toBe('ready')
    expect(controller.flows.message).toBe('')
  })

  it('BUG-017 补充:旧月的失败也不得把新月份的列表打成错误态', async () => {
    let rejectJanuary!: (reason: unknown) => void
    const january = new Promise<unknown>((_resolve, reject) => {
      rejectJanuary = reject
    })
    const fake = createFakeRequest((path, query) => {
      if (path === SCORE_MINE_PATH) return scoreResult()
      if (path === WALLET_SUMMARY_PATH) return summaryResult()
      if (path === WALLET_FLOWS_PATH) {
        return String(query.from ?? '').startsWith('2026-01')
          ? january
          : flowPage(1, FLOW_PAGE_SIZE, 1)
      }
      throw new Error(`未预期的 path: ${path}`)
    })
    const controller = createMineController({ request: fake.request, now: () => NOW })

    const first = controller.selectMonth('2026-01')
    await controller.selectMonth('2026-02')

    rejectJanuary(new ApiError('服务暂时不可用', { kind: 'http', status: 500 }))
    await first

    expect(controller.flows.month).toBe('2026-02')
    expect(controller.flows.status).toBe('ready')
    expect(controller.flows.message).toBe('')
    expect(controller.flows.items).toHaveLength(1)
  })
})
