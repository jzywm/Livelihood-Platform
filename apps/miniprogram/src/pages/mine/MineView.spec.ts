/**
 * 「我的」页装配层单测(任务 2.6 / P-06)。
 *
 * 只断言渲染结果:`MineView.vue` 拿到的状态机由 `use-mine.ts` 产出、请求由替身注入,
 * 因此这里验证的是「契约字段怎么显示、空态文案是什么、各区是否互不拖累」。
 * 请求次数与 path 集合在 `use-mine.spec.ts` / `mine-data.spec.ts` 断言(R9)。
 */

import { describe, expect, it, vi } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import type { DefineComponent } from 'vue'
import { ApiError } from '@minsheng/api-client'
import MineView from './MineView.vue'
import MinePage from './index.vue'
import { createMineController } from './use-mine'
import type { MineController } from './use-mine'
import {
  FLOW_PAGE_SIZE,
  SCORE_MINE_PATH,
  WALLET_FLOWS_PATH,
  WALLET_SUMMARY_PATH,
} from './mine-data'
import { PAGE_PATHS, findRoute } from '../../router'
import type { MineRole } from './mine-data'
import type { MineRequest } from './mine-data'
import type { RequestOptions } from '../../request'

type Query = NonNullable<RequestOptions['query']>

const NOW = new Date('2026-02-15T00:00:00Z').getTime()

/** 装配层的 props 契约:只接收一个状态机(取数不在此层) */
const MineViewUnderTest = MineView as unknown as DefineComponent<{ controller: MineController }>

const scoreResult = () => ({
  subjectId: 'p_20260101',
  subjectType: 'PERSON' as const,
  score: 88,
  dims: [
    { name: '基础合规', weight: 0.6, score: 92 },
    { name: '经营行为', weight: 0.4, score: 82 },
  ],
  updatedAt: '2026-01-15T10:30:00Z',
  deductions: [
    { reason: '投诉办结扣分', points: -2, at: '2026-01-10T09:00:00Z', appealable: true },
  ],
})

const summaryResult = () => ({
  totalIn: '8200.00',
  totalOut: '12.80',
  byType: [{ type: 'PAYROLL' as const, count: 3, amount: '8200.00' }],
})

const flowPage = (page: number, pageSize: number, total: number) => {
  const start = (page - 1) * pageSize
  const count = Math.max(0, Math.min(pageSize, total - start))
  return {
    list: Array.from({ length: count }, (_, index) => ({
      flowId: `flw_${page}_${index}`,
      type: 'SERVICE_FEE' as const,
      direction: 'OUT' as const,
      amount: '12.80',
      status: 'SUCCEEDED' as const,
      occurredAt: '2026-01-15T10:30:00Z',
    })),
    total,
    page,
    pageSize,
  }
}

const createFakeRequest = (handler: (path: string, query: Query) => unknown) => {
  const calls: { path: string; query: Query }[] = []
  const request = (async (path: string, options?: RequestOptions): Promise<unknown> => {
    const query = options?.query ?? {}
    calls.push({ path, query })
    return handler(path, query)
  }) as unknown as MineRequest
  return { calls, request }
}

const successHandler =
  (total: number, overrides: Partial<Record<string, unknown>> = {}) =>
  (path: string, query: Query): unknown => {
    if (overrides[path] !== undefined) return overrides[path]
    if (path === SCORE_MINE_PATH) return scoreResult()
    if (path === WALLET_SUMMARY_PATH) return summaryResult()
    if (path === WALLET_FLOWS_PATH) {
      return flowPage(Number(query.page ?? 1), Number(query.pageSize ?? FLOW_PAGE_SIZE), total)
    }
    throw new Error(`未预期的 path: ${path}`)
  }

const mountMine = async (
  handler: (path: string, query: Query) => unknown,
  options: {
    readonly navigate?: (url: string) => void
    readonly readRole?: () => MineRole | null
  } = {},
): Promise<{
  wrapper: ReturnType<typeof mount>
  controller: MineController
  calls: { path: string; query: Query }[]
}> => {
  const fake = createFakeRequest(handler)
  const controller = createMineController({
    request: fake.request,
    now: () => NOW,
    ...(options.navigate === undefined ? {} : { navigate: options.navigate }),
    ...(options.readRole === undefined ? {} : { readRole: options.readRole }),
  })
  await controller.loadAll()
  const wrapper = mount(MineViewUnderTest, { props: { controller } })
  return { wrapper, controller, calls: fake.calls }
}

describe('信用分:构成与扣分明细', () => {
  it('分别渲染信用分、维度构成与扣分明细', async () => {
    const { wrapper } = await mountMine(successHandler(45))

    expect(wrapper.find('[data-region="score"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('我的信用分')
    expect(wrapper.text()).toContain('88')
    expect(wrapper.find('.mine__dim').exists()).toBe(true)
    expect(wrapper.text()).toContain('基础合规')
    expect(wrapper.text()).toContain('60%')
    expect(wrapper.text()).toContain('92')
    expect(wrapper.find('[data-region="deductions"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('投诉办结扣分')
    expect(wrapper.text()).toContain('-2')
    expect(wrapper.text()).toContain('可申诉')
    // 扣分时间同样走统一口径(东八区):09:00Z → 17:00
    expect(wrapper.text()).toContain('2026-01-10 17:00 · 可申诉')
  })

  it('扣分项为空时兜底显示「暂无扣分」', async () => {
    const { wrapper } = await mountMine(
      successHandler(45, {
        [SCORE_MINE_PATH]: {
          subjectId: 'p_1',
          subjectType: 'PERSON',
          score: 100,
          dims: [{ name: '基础合规', weight: 0.6, score: 100 }],
          updatedAt: '2026-01-15T10:30:00Z',
          deductions: [],
        },
      }),
    )

    expect(wrapper.find('[data-region="deductions-empty"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('暂无扣分')
    expect(wrapper.find('.mine__deduction').exists()).toBe(false)
  })

  it('BUG-007:404 + 3006 显示「暂无信用档案」空态,不是错误态且没有重试按钮', async () => {
    const handler = (path: string, query: Query): unknown => {
      if (path === SCORE_MINE_PATH) {
        throw new ApiError('对象不存在', { kind: 'http', code: 3006, status: 404 })
      }
      return successHandler(1)(path, query)
    }
    const { wrapper, controller } = await mountMine(handler)

    // 状态与渲染:ready + 空档案面板
    expect(controller.score.status).toBe('ready')
    expect(controller.score.archiveMissing).toBe(true)
    expect(wrapper.find('[data-region="score-empty"]').exists()).toBe(true)
    expect(wrapper.find('[data-region="score"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('暂无信用档案')
    expect(wrapper.text()).toContain('实名认证')

    // 不得冒充服务故障 / 资源不存在,也不给重试
    expect(wrapper.text()).not.toContain('服务暂时不可用')
    expect(wrapper.text()).not.toContain('服务开小差')
    expect(wrapper.text()).not.toContain('对象不存在')
    expect(wrapper.find('.data-state__retry').exists()).toBe(false)
    expect(wrapper.find('.data-state__panel--error').exists()).toBe(false)
    // 空档案面板本身不带任何按钮(既不是「重新加载」也不是「刷新看看」)
    expect(wrapper.find('[data-region="score-empty"]').find('button').exists()).toBe(false)

    // 其余两区照常就绪,不被信用分空态拖累
    expect(controller.summary.status).toBe('ready')
    expect(controller.flows.status).toBe('ready')
  })

  it('BUG-007 的反面:5xx 与网络错误仍走错误态并保留重试按钮', async () => {
    const service = await mountMine((path, query) => {
      if (path === SCORE_MINE_PATH) {
        throw new ApiError('服务暂时不可用', { kind: 'http', status: 500 })
      }
      return successHandler(1)(path, query)
    })
    expect(service.controller.score.status).toBe('error')
    expect(service.wrapper.text()).toContain('服务暂时不可用')
    expect(service.wrapper.find('.data-state__retry').exists()).toBe(true)

    const network = await mountMine((path, query) => {
      if (path === SCORE_MINE_PATH) {
        throw new ApiError('网络连接失败,请检查网络', { kind: 'network' })
      }
      return successHandler(1)(path, query)
    })
    expect(network.controller.score.status).toBe('error')
    expect(network.controller.score.errorKind).toBe('network')
    expect(network.wrapper.text()).toContain('网络连接失败')
    expect(network.wrapper.find('.data-state__retry').exists()).toBe(true)
  })

  it('服务端时间按 YYYY-MM-DD HH:mm 东八区展示(与订单/商品/物流同口径)', async () => {
    const { wrapper } = await mountMine(successHandler(1))

    // 2026-01-15T10:30:00Z = 东八区 18:30,不是 UTC 字面量 10:30
    expect(wrapper.find('.mine__flow-time').text()).toBe('2026-01-15 18:30')
    expect(wrapper.find('.mine__score-meta').text()).toContain('2026-01-15 18:30')
    expect(wrapper.text()).toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/)
    expect(wrapper.text()).not.toContain('2026-01-15 10:30')
  })
})

describe('记账汇总:按 WalletSummary 渲染', () => {
  it('渲染 totalIn / totalOut / byType,不出现契约外字段', async () => {
    const { wrapper } = await mountMine(successHandler(45))

    expect(wrapper.find('[data-region="summary"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('累计入账')
    expect(wrapper.text()).toContain('8200.00')
    expect(wrapper.text()).toContain('累计出账')
    expect(wrapper.text()).toContain('12.80')
    expect(wrapper.find('[data-region="summary-types"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('代发')
    expect(wrapper.text()).toContain('3 笔')
    // 契约没有余额字段:页面不得出现「余额」
    expect(wrapper.text()).not.toContain('余额')
  })
})

describe('钱包流水:列表、空态与翻页', () => {
  it('渲染流水类型 / 方向 / 状态 / 时间', async () => {
    const { wrapper } = await mountMine(successHandler(1))

    expect(wrapper.find('[data-region="flows-list"]').exists()).toBe(true)
    expect(wrapper.findAll('.mine__flow')).toHaveLength(1)
    expect(wrapper.text()).toContain('服务费')
    expect(wrapper.text()).toContain('出账')
    expect(wrapper.text()).toContain('成功')
    expect(wrapper.text()).toContain('2026-01-15 18:30')
  })

  it('无流水时显示「暂无记录」,不是错误态', async () => {
    const { wrapper, controller } = await mountMine(successHandler(0))

    expect(controller.flows.status).toBe('ready')
    expect(wrapper.find('[data-region="flows-empty"]').exists()).toBe(true)
    expect(wrapper.text()).toContain('暂无记录')
    expect(wrapper.find('.mine__flow').exists()).toBe(false)
    // 不是错误态:没有重试面板
    expect(wrapper.find('.data-state__panel--error').exists()).toBe(false)
  })

  it('点「加载更多」请求下一页,列表追加而不是替换', async () => {
    const { wrapper, calls } = await mountMine(successHandler(45))

    expect(wrapper.findAll('.mine__flow')).toHaveLength(FLOW_PAGE_SIZE)
    await wrapper.find('.mine__more').trigger('click')
    await flushPromises()

    const flowCalls = calls.filter((call) => call.path === WALLET_FLOWS_PATH)
    expect(flowCalls.map((call) => call.query.page)).toEqual([1, 2])
    expect(wrapper.findAll('.mine__flow')).toHaveLength(FLOW_PAGE_SIZE * 2)
  })
})

describe('多数据区互不拖累', () => {
  it('汇总失败时仍渲染流水列表,两区状态各自独立', async () => {
    const failure = new ApiError('服务暂时不可用', { kind: 'http', status: 500 })
    const handler = (path: string, query: Query): unknown => {
      if (path === WALLET_SUMMARY_PATH) throw failure
      return successHandler(1)(path, query)
    }
    const { wrapper, controller } = await mountMine(handler)

    expect(controller.summary.status).toBe('error')
    expect(wrapper.text()).toContain('服务暂时不可用')
    // 流水区照常渲染
    expect(controller.flows.status).toBe('ready')
    expect(wrapper.find('[data-region="flows-list"]').exists()).toBe(true)
    expect(wrapper.findAll('.mine__flow')).toHaveLength(1)
  })
})

describe('页面入口', () => {
  it('点击订单入口跳 P-13', async () => {
    const navigate = vi.fn()
    const { wrapper } = await mountMine(successHandler(1), { navigate })

    const entry = wrapper.find('[data-entry="orders"]')
    expect(entry.exists()).toBe(true)
    expect(entry.text()).toContain('我的订单')

    await entry.trigger('click')

    // 落点是已注册的 P-13 页面栈页,且 URL 由 buildPageUrl 生成(不带多余 query)
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith('/pages/order/list')
    // 是页面栈跳转而不是 tab 切换(订单页未注册为 tab)
    expect(PAGE_PATHS.orderList).toBe('/pages/order/list')
    wrapper.unmount()
  })

  it('入口不依赖接口:三个数据区全部失败时仍可跳转', async () => {
    const navigate = vi.fn()
    const failure = new ApiError('服务暂时不可用', { kind: 'http', status: 500 })
    const { wrapper, controller } = await mountMine(
      () => {
        throw failure
      },
      { navigate },
    )

    expect(controller.score.status).toBe('error')
    expect(controller.summary.status).toBe('error')
    expect(controller.flows.status).toBe('error')

    await wrapper.find('[data-entry="orders"]').trigger('click')
    expect(navigate).toHaveBeenCalledWith('/pages/order/list')
    wrapper.unmount()
  })

  it('入口 SFC 可编译(装配守卫 + 状态机,渲染在 MineView)', () => {
    // 入口的取数在 use-mine.ts、渲染装配在 MineView.vue;这里只挡 SFC 语法/导入错误
    expect(MinePage).toBeTruthy()
  })
})

describe('经营端证照入口(P-08,按角色显隐)', () => {
  it('经营角色可见并跳 P-08', async () => {
    const navigate = vi.fn()
    const { wrapper, controller } = await mountMine(successHandler(1), {
      navigate,
      readRole: () => 'MERCHANT',
    })

    expect(controller.identity.merchantEntryVisible).toBe(true)
    const entry = wrapper.find('[data-entry="merchant-ocr"]')
    expect(entry.exists()).toBe(true)
    expect(entry.text()).toContain('证照上传')

    await entry.trigger('click')

    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith('/pages/merchant/ocr/index')
    // 字面 URL 就是已注册的 P-08(不猜路径)
    expect(findRoute('/pages/merchant/ocr/index')?.id).toBe('P-08')
    expect(PAGE_PATHS.merchantOcr).toBe('/pages/merchant/ocr/index')
    wrapper.unmount()
  })

  it('消费角色不可见:query 不到该入口,也不渲染证照文案', async () => {
    const navigate = vi.fn()
    const { wrapper, controller } = await mountMine(successHandler(1), {
      navigate,
      readRole: () => 'CONSUMER',
    })

    expect(controller.identity.merchantEntryVisible).toBe(false)
    expect(wrapper.find('[data-entry="merchant-ocr"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('证照上传')

    // 不可进入的入口不可点:既没有入口,也不会跳转或弹错
    await wrapper.find('[data-entry="orders"]').trigger('click')
    expect(navigate).not.toHaveBeenCalledWith('/pages/merchant/ocr/index')
    wrapper.unmount()
  })

  it('角色未知时同样不可见(fail closed)', async () => {
    const { wrapper } = await mountMine(successHandler(1), { readRole: () => null })

    expect(wrapper.find('[data-entry="merchant-ocr"]').exists()).toBe(false)
    // 订单入口不受角色影响,照常可见
    expect(wrapper.find('[data-entry="orders"]').exists()).toBe(true)
    wrapper.unmount()
  })
})
