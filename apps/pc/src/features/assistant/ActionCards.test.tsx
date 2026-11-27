/**
 * 动作卡组件测试(openspec/changes/add-assistant-dock · G5 的 4.1~4.4)。
 *
 * 4.2 的验收要求「先 findAssistantTarget 再 confirm,不能只测 confirm」,因此这里
 * `vi.mock('./whitelist')` 把两个纯函数包成 spy(仍执行真实实现),用
 * `mock.invocationCallOrder` 直接断言调用顺序:反查早于确认、确认早于跳转。
 * 越权与外部链接两例另外断言「confirm 一次都没被调用」——反查为 null 时不得弹确认。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Role } from '@minsheng/shared'
import { ActionCards } from './ActionCards'
import type { ActionCardsProps } from './ActionCards'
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

const findMock = vi.mocked(findAssistantTarget)
const confirmJumpMock = vi.mocked(confirmAssistantJump)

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
  render(<ActionCards {...props} />)
  return { onNavigate, confirm }
}

beforeEach(() => {
  cleanup()
  findMock.mockClear()
  confirmJumpMock.mockClear()
})

describe('ActionCards · 四类动作卡渲染(tasks 4.1)', () => {
  it('NAVIGATE / OPERATE / RECOMMEND / CLARIFY 四种卡片都渲染标题与各自的按钮', () => {
    renderCards({
      actions: [NAVIGATE_ACTION, OPERATE_SAFE_ACTION, RECOMMEND_ACTION, CLARIFY_ACTION],
      recommendEnabled: true,
    })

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

    // NAVIGATE 与可代做的 OPERATE 各有一个跳转按钮;RECOMMEND 有演示标识;CLARIFY 没有按钮
    expect(screen.getAllByTestId('assistant-action-navigate')).toHaveLength(2)
    expect(screen.getByTestId('assistant-demo-badge').textContent).toBe('演示数据')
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

describe('ActionCards · RECOMMEND / CLARIFY 与推荐开关(tasks 4.4、design.md D5)', () => {
  it('推荐开关关闭:不渲染推荐卡,只保留 CLARIFY 标题卡', () => {
    renderCards({
      actions: [RECOMMEND_ACTION, CLARIFY_ACTION],
      recommendEnabled: false,
    })

    expect(screen.queryByText(RECOMMEND_ACTION.title)).toBeNull()
    expect(screen.queryByTestId('assistant-demo-badge')).toBeNull()
    const cards = screen.getAllByTestId('assistant-action-card')
    expect(cards).toHaveLength(1)
    expect(cards[0]?.dataset.actionType).toBe('CLARIFY')
    expect(screen.getByText(CLARIFY_ACTION.title)).toBeTruthy()
    expect(cards[0]?.querySelector('button')).toBeNull()
  })

  it('推荐开关开启:渲染标题卡 + 持续可见的「演示数据」标识,不伪造候选/商品', () => {
    renderCards({ actions: [RECOMMEND_ACTION], recommendEnabled: true })

    const card = screen.getByTestId('assistant-action-card')
    expect(card.dataset.actionType).toBe('RECOMMEND')
    expect(screen.getByText(RECOMMEND_ACTION.title)).toBeTruthy()
    expect(screen.getByTestId('assistant-demo-badge').textContent).toBe('演示数据')
    // 卡片内容只有标题 + 演示标识(没有候选商品名/价格等伪造数据)
    expect(card.textContent).toBe(`${RECOMMEND_ACTION.title}演示数据`)
  })
})