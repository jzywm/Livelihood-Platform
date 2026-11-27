/**
 * 回答反馈组件测试(openspec/changes/add-assistant-dock · G5 的 5.4)。
 *
 * 覆盖 spec「回答反馈」两个 Scenario:
 * - 提交有用反馈:只用该条回答的 `messageId` 提交(载荷严格等于 `{ messageId, useful }`,
 *   不附加对话原文或个人信息),成功后显示已反馈状态;
 * - 反馈失败可重试:失败提示可见、两个按钮保留,第二次提交成功后才转为已反馈。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { assist } from '@minsheng/api-client'
import { Feedback } from './Feedback'

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    assist: { ...actual.assist, createFeedback: vi.fn() },
  }
})

const createFeedback = vi.mocked(assist.createFeedback)

beforeEach(() => {
  createFeedback.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('Feedback · 提交有用性反馈(tasks 5.4)', () => {
  it('提交「有用」:载荷只含 messageId 与 useful,成功后显示已反馈', async () => {
    createFeedback.mockResolvedValueOnce({ status: 'RECEIVED' } as never)
    const onSubmitted = vi.fn()

    render(<Feedback messageId="msg_1" onSubmitted={onSubmitted} />)

    fireEvent.click(screen.getByTestId('assistant-feedback-useful'))

    const done = await screen.findByTestId('assistant-feedback-done')
    expect(done.textContent).toContain('已反馈')
    expect(done.dataset.feedback).toBe('useful')
    // 载荷严格相等:不夹带对话原文 / 个人信息
    expect(createFeedback).toHaveBeenCalledTimes(1)
    expect(createFeedback).toHaveBeenCalledWith({ messageId: 'msg_1', useful: true })
    expect(onSubmitted).toHaveBeenCalledWith(true)
    // 已反馈后不再提供重复提交
    expect(screen.queryByTestId('assistant-feedback-useful')).toBeNull()
  })

  it('提交「没用」:useful=false,并显示已反馈', async () => {
    createFeedback.mockResolvedValueOnce({ status: 'RECEIVED' } as never)

    render(<Feedback messageId="msg_2" />)

    fireEvent.click(screen.getByTestId('assistant-feedback-useless'))

    await waitFor(() => expect(screen.getByTestId('assistant-feedback-done')).toBeTruthy())
    expect(createFeedback).toHaveBeenCalledWith({ messageId: 'msg_2', useful: false })
    expect(screen.getByTestId('assistant-feedback-done').textContent).toContain('没用')
  })

  it('提交失败:提示失败并保留可重试操作,重试成功后才置为已反馈', async () => {
    createFeedback
      .mockRejectedValueOnce(new Error('feedback 不可用'))
      .mockResolvedValueOnce({ status: 'RECEIVED' } as never)

    render(<Feedback messageId="msg_3" />)

    fireEvent.click(screen.getByTestId('assistant-feedback-useful'))

    const error = await screen.findByTestId('assistant-feedback-error')
    expect(error.getAttribute('role')).toBe('alert')
    expect(error.textContent).toContain('反馈提交失败')
    // 失败不静默吞:按钮仍在且可再次点击
    expect(screen.queryByTestId('assistant-feedback-done')).toBeNull()
    const useful = screen.getByTestId('assistant-feedback-useful') as HTMLButtonElement
    expect(useful.disabled).toBe(false)

    fireEvent.click(useful)

    await screen.findByTestId('assistant-feedback-done')
    expect(createFeedback).toHaveBeenCalledTimes(2)
    expect(createFeedback.mock.calls[1]?.[0]).toEqual({ messageId: 'msg_3', useful: true })
  })

  it('受控已反馈状态(messageId 已反馈)不再渲染按钮', () => {
    render(<Feedback messageId="msg_4" feedback="useless" />)

    expect(screen.getByTestId('assistant-feedback-done').textContent).toContain('没用')
    expect(screen.queryByTestId('assistant-feedback')).toBeNull()
    expect(createFeedback).not.toHaveBeenCalled()
  })
})