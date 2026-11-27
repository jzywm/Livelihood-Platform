/**
 * 快捷卡组件测试(openspec/changes/add-assistant-dock · G5 的 5.1)。
 *
 * 覆盖 spec「快捷卡按角色下发」的三个 Scenario:
 * - 打开时按当前角色拉取一次;角色变化后重取并更新卡片;
 * - 角色快速切换时旧响应不得覆盖新角色(stale-guard);
 * - 接口失败显示可重试提示,重试成功后恢复;对话输入不受影响(本组件只占快捷卡区域);
 * - `disabled` 时不触发 `onSelect`。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { assist } from '@minsheng/api-client'
import { Role } from '@minsheng/shared'
import { QuickActions } from './QuickActions'
import type { QuickAction } from './types'

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    assist: { ...actual.assist, listQuickActions: vi.fn() },
  }
})

const listQuickActions = vi.mocked(assist.listQuickActions)

const CONSUMER_CARDS: QuickAction[] = [
  { key: 'nearby_store', label: '帮我找附近的店', intent: 'recommend', icon: 'store' },
  { key: 'complaint_quick', label: '我要投诉', intent: 'complaint', icon: 'report' },
]

const MERCHANT_CARDS: QuickAction[] = [
  { key: 'merchant_onboard', label: '怎么入驻建档', intent: 'merchant_onboard_how', icon: 'document' },
]

beforeEach(() => {
  listQuickActions.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('QuickActions · 按角色拉取(tasks 5.1)', () => {
  it('打开时拉取一次并按当前角色渲染卡片;角色变化后重取并更新卡片', async () => {
    listQuickActions
      .mockResolvedValueOnce({ actions: CONSUMER_CARDS } as never)
      .mockResolvedValueOnce({ actions: MERCHANT_CARDS } as never)
    const onSelect = vi.fn()

    const { rerender } = render(<QuickActions role={Role.CONSUMER} onSelect={onSelect} />)

    // 加载态在响应前可见
    expect(screen.getByTestId('assistant-quick-actions-loading')).toBeTruthy()
    await screen.findByTestId('assistant-quick-action-nearby_store')
    expect(listQuickActions).toHaveBeenCalledTimes(1)

    rerender(<QuickActions role={Role.MERCHANT} onSelect={onSelect} />)

    await screen.findByTestId('assistant-quick-action-merchant_onboard')
    expect(listQuickActions).toHaveBeenCalledTimes(2)
    // 旧角色的卡片不再出现(卡片以后端下发为准,前端不保留角色清单)
    expect(screen.queryByTestId('assistant-quick-action-nearby_store')).toBeNull()
    expect(screen.queryByTestId('assistant-quick-action-complaint_quick')).toBeNull()
  })

  it('点击卡片把整张 QuickAction 交给 onSelect(不预先判断走对话还是代做)', async () => {
    listQuickActions.mockResolvedValueOnce({ actions: CONSUMER_CARDS } as never)
    const onSelect = vi.fn()

    render(<QuickActions role={Role.CONSUMER} onSelect={onSelect} />)
    fireEvent.click(await screen.findByTestId('assistant-quick-action-complaint_quick'))

    expect(onSelect).toHaveBeenCalledTimes(1)
    expect(onSelect).toHaveBeenCalledWith(CONSUMER_CARDS[1])
  })

  it('角色快速切换:旧请求的迟到响应不覆盖新角色的卡片(stale-guard)', async () => {
    let resolveConsumer: (value: { actions: QuickAction[] }) => void = () => {}
    const consumerPromise = new Promise<{ actions: QuickAction[] }>((resolve) => {
      resolveConsumer = resolve
    })
    listQuickActions
      .mockReturnValueOnce(consumerPromise as never)
      .mockResolvedValueOnce({ actions: MERCHANT_CARDS } as never)

    const onSelect = vi.fn()
    const { rerender } = render(<QuickActions role={Role.CONSUMER} onSelect={onSelect} />)
    rerender(<QuickActions role={Role.MERCHANT} onSelect={onSelect} />)

    await screen.findByTestId('assistant-quick-action-merchant_onboard')

    // 旧角色的响应晚到:必须被丢弃
    await act(async () => {
      resolveConsumer({ actions: CONSUMER_CARDS })
      await Promise.resolve()
    })

    expect(screen.queryByTestId('assistant-quick-action-nearby_store')).toBeNull()
    expect(screen.getByTestId('assistant-quick-action-merchant_onboard')).toBeTruthy()
  })

  it('接口失败显示可重试提示;重试成功后恢复卡片', async () => {
    listQuickActions
      .mockRejectedValueOnce(new Error('quick-actions 不可用'))
      .mockResolvedValueOnce({ actions: CONSUMER_CARDS } as never)
    const onSelect = vi.fn()

    render(<QuickActions role={Role.CONSUMER} onSelect={onSelect} />)

    const error = await screen.findByTestId('assistant-quick-actions-error')
    expect(error.getAttribute('role')).toBe('alert')
    expect(error.textContent).toContain('快捷操作加载失败')

    fireEvent.click(screen.getByTestId('assistant-quick-actions-retry'))

    await screen.findByTestId('assistant-quick-action-nearby_store')
    expect(listQuickActions).toHaveBeenCalledTimes(2)
    expect(screen.queryByTestId('assistant-quick-actions-error')).toBeNull()
  })

  it('disabled 时按钮不可点击、不触发 onSelect', async () => {
    listQuickActions.mockResolvedValueOnce({ actions: CONSUMER_CARDS } as never)
    const onSelect = vi.fn()

    render(<QuickActions role={Role.CONSUMER} onSelect={onSelect} disabled />)
    const button = (await screen.findByTestId(
      'assistant-quick-action-complaint_quick',
    )) as HTMLButtonElement

    expect(button.disabled).toBe(true)
    fireEvent.click(button)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('空列表不渲染按钮区(后端未下发任何卡片时保持安静)', async () => {
    listQuickActions.mockResolvedValueOnce({ actions: [] } as never)

    render(<QuickActions role={Role.MERCHANT} onSelect={vi.fn()} />)

    await waitFor(() => expect(screen.queryByTestId('assistant-quick-actions-loading')).toBeNull())
    expect(screen.queryByTestId('assistant-quick-actions')).toBeNull()
    expect(screen.queryByTestId('assistant-quick-actions-error')).toBeNull()
  })
})