/**
 * 动作卡组件测试(openspec/changes/add-assistant-dock · G5 的 4.1~4.4;
 * add-personalized-recommendation · 任务 8.4)。
 *
 * 4.2 的验收要求「先 findAssistantTarget 再 confirm,不能只测 confirm」,因此这里
 * `vi.mock('./whitelist')` 把两个纯函数包成 spy(仍执行真实实现),用
 * `mock.invocationCallOrder` 直接断言调用顺序:反查早于确认、确认早于跳转。
 * 越权与外部链接两例另外断言「confirm 一次都没被调用」——反查为 null 时不得弹确认。
 *
 * 8.4:RECOMMEND 分支改由 `RecommendCard` 调用 `POST /assist/recommend`,因此这里只替换
 * `assist.recommend`(其余 `assist` 方法保持真实实现),覆盖:
 * 加载 / 空 / 候选不足 / 错误重试 / page_fallback、`mode`、`demo` 逐卡演示标、
 * 候选顺序与理由原样、请求体只保留契约五字段且 `trustedOnly` 始终显式。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@minsheng/api-client'
import { Role } from '@minsheng/shared'
import { ActionCards } from './ActionCards'
import type { ActionCardsProps } from './ActionCards'
import {
  DEMO_BADGE_TEXT,
  RECOMMEND_EMPTY_TEXT,
  RECOMMEND_ERROR_FALLBACK,
  RECOMMEND_INSUFFICIENT_TEXT,
  RECOMMEND_LOADING_TEXT,
  RECOMMEND_MODE_LABEL,
  normalizeRecommendResult,
  toRecommendRequest,
} from './RecommendCard'
import type { RecommendContractResult } from './RecommendCard'
import { confirmAssistantJump, findAssistantTarget } from './whitelist'
import type { AssistAction } from './types'

vi.mock('./whitelist', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./whitelist')>()
  return {
    ...actual,
    findAssistantTarget: vi.fn(actual.findAssistantTarget),
    confirmAssistantJump: vi.fn(actual.confirmAssistantJump),
  }
})

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    assist: {
      ...actual.assist,
      recommend: vi.fn(),
    },
  }
})

// 必须放在 vi.mock 之后
import { assist } from '@minsheng/api-client'
import {
  DEMO_CANDIDATES,
  INSUFFICIENT_NOTICE,
  recommendResultFor,
} from '../../mocks/fixtures/assist'

const findMock = vi.mocked(findAssistantTarget)
const confirmJumpMock = vi.mocked(confirmAssistantJump)
const recommendMock = vi.mocked(assist.recommend)

/** 经营端角色:白名单恰好是 M-01 / M-22 / M-25 */
const MERCHANT: readonly Role[] = [Role.MERCHANT]

const NAVIGATE_ACTION: AssistAction = {
  type: 'NAVIGATE',
  title: '已为您找到「商品上架管理」,点击直达',
  route: '/manage/products',
  needConfirm: true,
}

const OPERATE_SAFE_ACTION: AssistAction = {
  type: 'OPERATE',
  title: '已为您准备「商品上架管理」',
  route: '/manage/products',
}

const OPERATE_STEPS_ACTION: AssistAction = {
  type: 'OPERATE',
  title: '已为您准备「订单进度」',
}

const RECOMMEND_ACTION: AssistAction = {
  type: 'RECOMMEND',
  title: '为您找到 3 个达标的在售选项',
}

const CLARIFY_ACTION: AssistAction = {
  type: 'CLARIFY',
  title: '想处理哪方面的业务?',
}

/** mock fixture 的默认演示应答(与小程序首页候选 itemId、顺序一致) */
const DEFAULT_RESULT = recommendResultFor({ trustedOnly: false })

/** 可覆盖的契约 v1.2.0 应答构造器(仅用于用例内的分支场景) */
function baseResult(overrides: Partial<RecommendContractResult> = {}): RecommendContractResult {
  return {
    candidates: [...DEMO_CANDIDATES],
    insufficient: false,
    mode: 'GENERAL',
    degraded: 'profile_missing',
    demo: false,
    personalized: false,
    ...overrides,
  }
}

interface RenderOptions {
  actions: AssistAction[]
  roles?: readonly Role[]
  recommendEnabled?: boolean
  confirmResult?: boolean
}

/** 渲染动作卡:onNavigate 与 confirm 都用 spy,便于断言调用与顺序 */
function renderCards(options: RenderOptions): {
  onNavigate: ReturnType<typeof vi.fn>
  confirm: ReturnType<typeof vi.fn>
  unmount: ReturnType<typeof render>['unmount']
} {
  const onNavigate = vi.fn()
  const confirm = vi.fn(() => options.confirmResult ?? true)
  const props: ActionCardsProps = {
    actions: options.actions,
    roles: options.roles ?? MERCHANT,
    onNavigate,
    recommendEnabled: options.recommendEnabled ?? false,
    confirm,
  }
  const { unmount } = render(<ActionCards {...props} />)
  return { onNavigate, confirm, unmount }
}

/** 等推荐卡进入可读状态(ready / error),避免直接断言异步后的 DOM */
async function waitForStatus(status: 'ready' | 'error'): Promise<HTMLElement> {
  await waitFor(() => {
    expect(screen.getByTestId('assistant-recommend-card').dataset.status).toBe(status)
  })
  return screen.getByTestId('assistant-recommend-card')
}

beforeEach(() => {
  cleanup()
  findMock.mockClear()
  confirmJumpMock.mockClear()
  recommendMock.mockReset()
  recommendMock.mockResolvedValue(DEFAULT_RESULT)
})

describe('ActionCards · 四类动作卡渲染(tasks 4.1)', () => {
  it('NAVIGATE / OPERATE / RECOMMEND / CLARIFY 四种卡片都渲染标题与各自的按钮', async () => {
    renderCards({
      actions: [NAVIGATE_ACTION, OPERATE_SAFE_ACTION, RECOMMEND_ACTION, CLARIFY_ACTION],
      recommendEnabled: true,
    })

    // RECOMMEND 卡异步取数,先等 3 条候选落到界面
    const candidates = await screen.findAllByTestId('assistant-recommend-candidate')
    expect(candidates).toHaveLength(3)

    const cards = screen.getAllByTestId('assistant-action-card')
    expect(cards).toHaveLength(4)
    expect(cards.map((card) => card.dataset.actionType)).toEqual([
      'NAVIGATE',
      'OPERATE',
      'RECOMMEND',
      'CLARIFY',
    ])

    // 标题逐条落在对应卡片里
    for (const action of [NAVIGATE_ACTION, OPERATE_SAFE_ACTION, RECOMMEND_ACTION, CLARIFY_ACTION]) {
      expect(screen.getByText(action.title)).toBeTruthy()
    }

    // NAVIGATE 与可代做的 OPERATE 各有一个跳转按钮;RECOMMEND 每张候选卡带演示标识;CLARIFY 没有按钮
    expect(screen.getAllByTestId('assistant-action-navigate')).toHaveLength(2)
    const badges = screen.getAllByTestId('assistant-demo-badge')
    expect(badges).toHaveLength(3)
    for (const badge of badges) {
      expect(badge.textContent).toBe(DEMO_BADGE_TEXT)
    }
    expect(cards[3]?.querySelector('button')).toBeNull()
  })
})

describe('ActionCards · NAVIGATE 白名单反查与二次确认(tasks 4.2)', () => {
  it('确认跳转:先 findAssistantTarget 命中注册表条目,再 confirmAssistantJump,确认后才 navigate', () => {
    const { onNavigate, confirm } = renderCards({ actions: [NAVIGATE_ACTION] })

    fireEvent.click(screen.getByTestId('assistant-action-navigate'))

    // 1) 反查用的是卡片 route 与当前角色集合
    expect(findMock).toHaveBeenCalledWith('/manage/products', MERCHANT)
    // 2) 确认拿到的是注册表条目本身(页面名/路径来自注册表,不是后端 title)
    expect(confirmJumpMock).toHaveBeenCalledTimes(1)
    expect(confirmJumpMock.mock.calls[0]?.[0]).toMatchObject({
      pageId: 'M-22',
      name: '商品上架管理',
      path: '/manage/products',
    })
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('商品上架管理'))
    // 3) 确认通过后跳转到注册表路径
    expect(onNavigate).toHaveBeenCalledTimes(1)
    expect(onNavigate).toHaveBeenCalledWith('/manage/products')

    // 顺序证明:反查 < 确认 < 跳转(不只是「confirm 被调用过」)
    const findOrder = findMock.mock.invocationCallOrder[0] ?? 0
    const confirmOrder = confirmJumpMock.mock.invocationCallOrder[0] ?? 0
    const navigateOrder = onNavigate.mock.invocationCallOrder[0] ?? 0
    expect(findOrder).toBeLessThan(confirmOrder)
    expect(confirmOrder).toBeLessThan(navigateOrder)
  })

  it('取消确认不跳转:confirm 返回 false 时 onNavigate 不被调用', () => {
    const { onNavigate, confirm } = renderCards({
      actions: [NAVIGATE_ACTION],
      confirmResult: false,
    })

    fireEvent.click(screen.getByTestId('assistant-action-navigate'))

    expect(confirm).toHaveBeenCalledTimes(1)
    expect(confirmJumpMock).toHaveBeenCalledTimes(1)
    expect(onNavigate).not.toHaveBeenCalled()
  })

  it('越权不跳转:目标不在当前角色白名单时渲染禁用卡「目标不可达」,且不弹确认', () => {
    const { onNavigate } = renderCards({
      actions: [{ ...NAVIGATE_ACTION, route: '/supervise/archives' }],
      roles: MERCHANT,
    })

    expect(findMock).toHaveBeenCalledWith('/supervise/archives', MERCHANT)
    expect(screen.getByTestId('assistant-action-card').dataset.reachable).toBe('false')
    expect(screen.getByTestId('assistant-action-unreachable').textContent).toBe('目标不可达')
    expect((screen.getByTestId('assistant-action-unreachable') as HTMLButtonElement).disabled).toBe(true)

    // 反查为 null 时不得继续弹确认,也不得跳转
    expect(confirmJumpMock).not.toHaveBeenCalled()
    expect(onNavigate).not.toHaveBeenCalled()
  })

  it('外部链接不跳转:绝对地址不进入白名单反查结果,不弹确认', () => {
    const { onNavigate } = renderCards({
      actions: [{ ...NAVIGATE_ACTION, route: 'https://evil.example/manage/products' }],
    })

    expect(findMock).toHaveBeenCalledWith('https://evil.example/manage/products', MERCHANT)
    expect(screen.getByTestId('assistant-action-unreachable').textContent).toBe('目标不可达')
    expect(confirmJumpMock).not.toHaveBeenCalled()
    expect(onNavigate).not.toHaveBeenCalled()
  })
})

describe('ActionCards · OPERATE 步骤卡与安全操作(tasks 4.3)', () => {
  it('安全操作(带 route 且命中白名单):展示标题并给跳转按钮,跳转前二次确认', () => {
    const { onNavigate, confirm } = renderCards({ actions: [OPERATE_SAFE_ACTION] })

    const card = screen.getByTestId('assistant-action-card')
    expect(card.dataset.actionType).toBe('OPERATE')
    expect(card.dataset.reachable).toBe('true')
    expect(screen.getByText(OPERATE_SAFE_ACTION.title)).toBeTruthy()

    fireEvent.click(screen.getByTestId('assistant-action-navigate'))

    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('商品上架管理'))
    expect(confirmJumpMock).toHaveBeenCalledTimes(1)
    expect(onNavigate).toHaveBeenCalledWith('/manage/products')
  })

  it('非安全操作(无 route):只展示步骤说明,不显示跳转按钮、不弹确认', () => {
    const { onNavigate, confirm } = renderCards({ actions: [OPERATE_STEPS_ACTION] })

    const card = screen.getByTestId('assistant-action-card')
    expect(card.dataset.actionType).toBe('OPERATE')
    expect(card.dataset.reachable).toBe('false')
    expect(screen.getByText(OPERATE_STEPS_ACTION.title)).toBeTruthy()
    expect(screen.queryByTestId('assistant-action-navigate')).toBeNull()
    // 无 route 时连反查都不做,更不会弹确认
    expect(findMock).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
    expect(confirmJumpMock).not.toHaveBeenCalled()
    expect(onNavigate).not.toHaveBeenCalled()
  })
})

describe('ActionCards · RECOMMEND / CLARIFY 与推荐开关(tasks 4.4、design.md D5、tasks 8.4)', () => {
  it('推荐开关关闭:不渲染推荐卡也不发推荐请求,只保留 CLARIFY 标题卡', async () => {
    renderCards({
      actions: [RECOMMEND_ACTION, CLARIFY_ACTION],
      recommendEnabled: false,
    })

    // 等一个宏任务,确保若误挂载 RecommendCard 其 effect 已执行
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0)
      })
    })

    expect(recommendMock).not.toHaveBeenCalled()
    expect(screen.queryByTestId('assistant-recommend-card')).toBeNull()
    expect(screen.queryByText(RECOMMEND_ACTION.title)).toBeNull()
    expect(screen.queryByTestId('assistant-demo-badge')).toBeNull()
    const cards = screen.getAllByTestId('assistant-action-card')
    expect(cards).toHaveLength(1)
    expect(cards[0]?.dataset.actionType).toBe('CLARIFY')
    expect(screen.getByText(CLARIFY_ACTION.title)).toBeTruthy()
    expect(cards[0]?.querySelector('button')).toBeNull()
  })

  it('推荐开关开启:调用 recommend 并渲染候选、理由、mode 与逐卡「演示数据」标', async () => {
    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })

    await waitForStatus('ready')

    const card = screen.getByTestId('assistant-action-card')
    expect(card.dataset.actionType).toBe('RECOMMEND')
    expect(screen.getByText(RECOMMEND_ACTION.title)).toBeTruthy()

    // 无 params 的动作卡:请求体只带 trustedOnly=false(与小程序首页默认请求体一致)
    expect(recommendMock).toHaveBeenCalledTimes(1)
    expect(recommendMock).toHaveBeenCalledWith({ trustedOnly: false })

    // 候选顺序、itemId 与 mock 应答一致(不重排、不截断)
    const candidates = screen.getAllByTestId('assistant-recommend-candidate')
    expect(candidates.map((item) => item.dataset.itemId)).toEqual(
      DEFAULT_RESULT.candidates.map((item) => item.itemId),
    )
    expect(candidates.map((item) => item.dataset.itemId)).toEqual([
      'item_food_rice_001',
      'item_food_oil_002',
      'item_flour_003',
    ])

    // 结构化理由逐条原样展示(扁序与应答一致)
    expect(screen.getAllByTestId('assistant-recommend-reason').map((item) => item.textContent)).toEqual(
      DEFAULT_RESULT.candidates.flatMap((item) => item.reasons),
    )

    // mode=GENERAL 的显式标识
    const mode = screen.getByTestId('assistant-recommend-mode')
    expect(mode.dataset.mode).toBe('GENERAL')
    expect(mode.textContent).toBe(RECOMMEND_MODE_LABEL.GENERAL)
    expect(mode.textContent).toBe('通用推荐')

    // demo=true:每张候选卡各带一个「演示数据」标
    const badges = screen.getAllByTestId('assistant-demo-badge')
    expect(badges).toHaveLength(3)
    for (const badge of badges) {
      expect(badge.textContent).toBe('演示数据')
    }

    // 候选 meta 与小程序同格式
    expect(screen.getAllByTestId('assistant-recommend-meta')[0]?.textContent).toBe(
      '¥59.90 · 信用分 92 · 溯源完整 · 好评率 96%',
    )
  })
})

describe('RecommendCard · 请求体收窄与 trustedOnly(tasks 8.4)', () => {
  it('只保留契约五字段,未知字段丢弃;trustedOnly 仅布尔 true 时为 true', () => {
    expect(
      toRecommendRequest({
        category: '食材',
        keyword: '大米',
        budgetMin: 10,
        budgetMax: 100,
        trustedOnly: true,
        extra: 'x',
        itemId: 'hack',
        mode: 'PERSONALIZED',
      }),
    ).toEqual({
      trustedOnly: true,
      category: '食材',
      keyword: '大米',
      budgetMin: 10,
      budgetMax: 100,
    })
  })

  it('类型不符的字段丢弃;trustedOnly 缺省或非布尔 true 一律 false', () => {
    expect(
      toRecommendRequest({
        category: 123,
        keyword: 45,
        budgetMin: Number.NaN,
        budgetMax: Number.POSITIVE_INFINITY,
        trustedOnly: 'true',
      }),
    ).toEqual({ trustedOnly: false })
    expect(toRecommendRequest(undefined)).toEqual({ trustedOnly: false })
  })

  it('带 params 的动作卡:调用 recommend 的参数是收窄后的请求体', async () => {
    renderCards({
      actions: [
        {
          ...RECOMMEND_ACTION,
          params: {
            category: '食材',
            keyword: '大米',
            budgetMin: 10,
            budgetMax: 100,
            trustedOnly: true,
            itemId: 'ignore_me',
          },
        },
      ],
      recommendEnabled: true,
    })

    await waitForStatus('ready')

    expect(recommendMock).toHaveBeenCalledTimes(1)
    expect(recommendMock).toHaveBeenCalledWith({
      trustedOnly: true,
      category: '食材',
      keyword: '大米',
      budgetMin: 10,
      budgetMax: 100,
    })
  })
})

describe('RecommendCard · 应答规范化(tasks 8.4)', () => {
  it('v1.2.0 四字段缺省时按旧口径:mode=GENERAL、degraded=null、demo=false、personalized=false', () => {
    expect(
      normalizeRecommendResult({ candidates: [], insufficient: false }),
    ).toEqual({
      candidates: [],
      insufficient: false,
      notice: null,
      mode: 'GENERAL',
      degraded: null,
      demo: false,
      personalized: false,
    })
  })

  it('mode=PERSONALIZED、degraded 五码、demo=true、personalized=true 原样保留', () => {
    const codes = ['page_fallback', 'llm', 'profile_missing', 'personalization_off', 'insufficient'] as const
    for (const code of codes) {
      const view = normalizeRecommendResult({
        candidates: [],
        insufficient: false,
        mode: 'PERSONALIZED',
        degraded: code,
        demo: true,
        personalized: true,
      })
      expect(view.mode).toBe('PERSONALIZED')
      expect(view.degraded).toBe(code)
      expect(view.demo).toBe(true)
      expect(view.personalized).toBe(true)
    }
    // mode=PERSONALIZED 时 personalized 跟随为 true(契约等价口径)
    expect(
      normalizeRecommendResult({ candidates: [], insufficient: false, mode: 'PERSONALIZED' }).personalized,
    ).toBe(true)
  })

  it('未知 mode / degraded / 非布尔 true 的 demo,以及非字符串 notice 一律回落到安全缺省', () => {
    const view = normalizeRecommendResult({
      candidates: [],
      insufficient: false,
      mode: 'UNKNOWN' as never,
      degraded: 'unknown' as never,
      demo: 'true' as never,
      personalized: 1 as never,
      notice: 42 as never,
    })
    expect(view.mode).toBe('GENERAL')
    expect(view.degraded).toBeNull()
    expect(view.demo).toBe(false)
    expect(view.personalized).toBe(false)
    expect(view.notice).toBeNull()
    expect(
      normalizeRecommendResult({ candidates: [], insufficient: false, notice: '' }).notice,
    ).toBeNull()
  })
})

describe('RecommendCard · 候选顺序 / 理由 / mode / demo(tasks 8.4)', () => {
  it('候选按应答顺序原样渲染(乱序桩不倒排),每条理由逐条展示', async () => {
    const reversed = [...DEMO_CANDIDATES].reverse().map((candidate, index) => ({
      ...candidate,
      reasons: [`自定义理由 A-${index}`, `自定义理由 B-${index}`],
    }))
    recommendMock.mockResolvedValueOnce(baseResult({ candidates: reversed, demo: false }))

    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })
    await waitForStatus('ready')

    const candidates = screen.getAllByTestId('assistant-recommend-candidate')
    expect(candidates.map((item) => item.dataset.itemId)).toEqual(
      reversed.map((item) => item.itemId),
    )
    expect(screen.getAllByTestId('assistant-recommend-reason').map((item) => item.textContent)).toEqual(
      reversed.flatMap((item) => item.reasons),
    )
    expect(screen.getByText('高筋面粉 10kg')).toBeTruthy()
  })

  it('demo=true 每张候选卡各带「演示数据」标;demo=false 一个都没有', async () => {
    recommendMock.mockResolvedValueOnce(baseResult({ demo: true }))
    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })
    await waitForStatus('ready')
    expect(screen.getAllByTestId('assistant-demo-badge')).toHaveLength(3)

    cleanup()
    recommendMock.mockResolvedValueOnce(baseResult({ demo: false }))
    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })
    await waitForStatus('ready')
    expect(screen.queryAllByTestId('assistant-demo-badge')).toHaveLength(0)
  })

  it('mode=PERSONALIZED 时展示「个性化推荐」', async () => {
    recommendMock.mockResolvedValueOnce(
      baseResult({ mode: 'PERSONALIZED', degraded: null, personalized: true }),
    )

    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })
    await waitForStatus('ready')

    const mode = screen.getByTestId('assistant-recommend-mode')
    expect(mode.dataset.mode).toBe('PERSONALIZED')
    expect(mode.textContent).toBe('个性化推荐')
  })
})

describe('RecommendCard · 加载 / 空 / 候选不足 / 错误(tasks 8.4)', () => {
  it('加载中显示「正在加载推荐」;请求未返回前卸载不报错', async () => {
    let resolveRequest: ((value: RecommendContractResult) => void) | undefined
    recommendMock.mockImplementationOnce(
      () =>
        new Promise<RecommendContractResult>((resolve) => {
          resolveRequest = resolve
        }),
    )

    const { unmount } = renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })
    expect(screen.getByTestId('assistant-recommend-card').dataset.status).toBe('loading')
    expect(screen.getByTestId('assistant-recommend-loading').textContent).toBe(RECOMMEND_LOADING_TEXT)
    expect(screen.getByText(RECOMMEND_ACTION.title)).toBeTruthy()

    unmount()
    await act(async () => {
      resolveRequest?.(baseResult())
    })
  })

  it('成功返回 0 条且非候选不足:空态显示「暂无推荐内容」', async () => {
    recommendMock.mockResolvedValueOnce(
      baseResult({ candidates: [], insufficient: false, degraded: null }),
    )

    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })
    await waitForStatus('ready')

    expect(screen.getByTestId('assistant-recommend-empty').textContent).toBe(RECOMMEND_EMPTY_TEXT)
    expect(screen.queryByTestId('assistant-recommend-notice')).toBeNull()
    expect(screen.queryAllByTestId('assistant-recommend-candidate')).toHaveLength(0)
  })

  it('候选不足:展示如实提示(缺省时用固定文案),不渲染空态', async () => {
    recommendMock.mockResolvedValueOnce(
      baseResult({ candidates: [], insufficient: true, degraded: 'insufficient', notice: INSUFFICIENT_NOTICE }),
    )
    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })
    await waitForStatus('ready')
    expect(screen.getByTestId('assistant-recommend-notice').textContent).toBe(INSUFFICIENT_NOTICE)
    expect(screen.queryByTestId('assistant-recommend-empty')).toBeNull()

    cleanup()
    recommendMock.mockResolvedValueOnce(
      baseResult({ candidates: [], insufficient: true, degraded: 'insufficient' }),
    )
    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })
    await waitForStatus('ready')
    expect(screen.getByTestId('assistant-recommend-notice').textContent).toBe(
      RECOMMEND_INSUFFICIENT_TEXT,
    )
  })

  it('候选不足但仍有最接近的选项:提示与候选同时渲染', async () => {
    recommendMock.mockResolvedValueOnce(
      baseResult({ candidates: [...DEMO_CANDIDATES], insufficient: true, degraded: 'insufficient', notice: INSUFFICIENT_NOTICE }),
    )

    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })
    await waitForStatus('ready')

    expect(screen.getByTestId('assistant-recommend-notice').textContent).toBe(INSUFFICIENT_NOTICE)
    expect(screen.getAllByTestId('assistant-recommend-candidate')).toHaveLength(3)
  })

  it('请求失败:错误态显示固定文案与重试;重试后以同参数再次请求并恢复候选', async () => {
    recommendMock.mockRejectedValueOnce(new ApiError('上游失败', { kind: 'network' }))

    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })
    await waitForStatus('error')

    expect(screen.getByTestId('assistant-recommend-error-message').textContent).toBe(
      '网络连接不稳定,请检查网络后重试。',
    )
    expect(recommendMock).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByTestId('assistant-recommend-retry'))

    await waitForStatus('ready')
    expect(recommendMock).toHaveBeenCalledTimes(2)
    expect(recommendMock).toHaveBeenNthCalledWith(1, { trustedOnly: false })
    expect(recommendMock).toHaveBeenNthCalledWith(2, { trustedOnly: false })
    expect(screen.getAllByTestId('assistant-recommend-candidate')).toHaveLength(3)
  })

  it('不可重试错误(2001 未登录):只展示固定文案,不提供重试按钮', async () => {
    recommendMock.mockRejectedValueOnce(
      new ApiError('登录已过期', { kind: 'unauthenticated', code: 2001, status: 401 }),
    )

    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })
    await waitForStatus('error')

    expect(screen.getByTestId('assistant-recommend-error-message').textContent).toBe(
      '登录已过期,请重新登录。',
    )
    expect(screen.queryByTestId('assistant-recommend-retry')).toBeNull()
  })

  it('degraded=page_fallback:按错误态处理并展示 notice,不渲染候选/空态', async () => {
    recommendMock.mockResolvedValueOnce(
      baseResult({ candidates: [], degraded: 'page_fallback', notice: '候选数据源暂不可用' }),
    )

    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })
    await waitForStatus('error')

    expect(screen.getByTestId('assistant-recommend-error-message').textContent).toBe(
      '候选数据源暂不可用',
    )
    expect(screen.getByTestId('assistant-recommend-retry')).toBeTruthy()
    expect(screen.queryAllByTestId('assistant-recommend-candidate')).toHaveLength(0)
    expect(screen.queryByTestId('assistant-recommend-empty')).toBeNull()
    expect(screen.queryByTestId('assistant-recommend-mode')).toBeNull()
  })

  it('degraded=page_fallback 且无 notice:错误态用固定兜底文案并提供重试', async () => {
    recommendMock.mockResolvedValueOnce(
      baseResult({ candidates: [], degraded: 'page_fallback' }),
    )

    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })
    await waitForStatus('error')

    expect(screen.getByTestId('assistant-recommend-error-message').textContent).toBe(
      RECOMMEND_ERROR_FALLBACK,
    )
    expect(screen.getByTestId('assistant-recommend-retry')).toBeTruthy()
  })

  it('同一张动作卡只请求一次:父组件重渲染不重复调用 recommend', async () => {
    const onNavigate = vi.fn()
    const props: ActionCardsProps = {
      actions: [RECOMMEND_ACTION],
      roles: MERCHANT,
      onNavigate,
      recommendEnabled: true,
      confirm: () => true,
    }

    const { rerender } = render(<ActionCards {...props} />)
    await waitForStatus('ready')
    rerender(<ActionCards {...props} onNavigate={vi.fn()} />)
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 0)
      })
    })

    expect(recommendMock).toHaveBeenCalledTimes(1)
  })
})
