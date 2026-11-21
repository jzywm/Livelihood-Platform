import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { DangerConfirm } from './DangerConfirm'
import type { DangerConfirmProps } from './DangerConfirm'

afterEach(cleanup)

/** 两字按钮会被 antd 插入空格,可访问名称用正则匹配(先例 components.test.tsx:147) */
const CANCEL_BUTTON = /取\s*消/

describe('DangerConfirm(危险操作二次确认,tasks 1.7)', () => {
  it('缺影响说明时开发期断言失败:console.error 指出 impact 必填', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    // 类型上 impact 必填;此处模拟 JS 侧漏传(运行时守卫的存在意义)
    const missingImpact = {
      open: true,
      title: '拒绝申请',
      onConfirm: vi.fn(),
      onCancel: vi.fn(),
    } as unknown as DangerConfirmProps

    render(<DangerConfirm {...missingImpact} />)

    // React act()/antd 也会向 console.error 发无关噪音:按消息过滤出 devAssert 的调用,
    // 断言「impact 必填」告警恰好 1 次(不放宽语义)
    const devAssertCalls = errorSpy.mock.calls.filter(
      (call) => typeof call[0] === 'string' && call[0].includes('impact 必填'),
    )
    expect(devAssertCalls).toHaveLength(1)
    errorSpy.mockRestore()
  })

  it('点击遮罩不触发确认:误触遮罩既不确认也不取消,内容仍在;取消按钮可用', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(
      <DangerConfirm
        open
        title="发起代付"
        impact={<p>确认后立即出款,不可撤销</p>}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    const mask = document.querySelector('.ant-modal-mask') as HTMLElement
    expect(mask).not.toBeNull()
    fireEvent.click(mask)
    expect(onConfirm).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
    expect(screen.getByText('确认后立即出款,不可撤销')).toBeTruthy()

    // 取消路径:点取消按钮回调 onCancel,不触发确认
    fireEvent.click(screen.getByRole('button', { name: CANCEL_BUTTON }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('等待期二次点击不产生第二次回调:submitting 期间确认按钮 disabled', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    const { rerender } = render(
      <DangerConfirm
        open
        title="发起代付"
        impact={<p>影响说明</p>}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: '确认执行' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)

    rerender(
      <DangerConfirm
        open
        title="发起代付"
        impact={<p>影响说明</p>}
        onConfirm={onConfirm}
        onCancel={onCancel}
        submitting
      />,
    )
    // submitting 期间 antd loading 图标 span 带 aria-label="loading",
    // 确认按钮可访问名称变为「loading 确认执行」,提交后这次查询改用正则
    const confirmButton = screen.getByRole('button', { name: /确认执行/ }) as HTMLButtonElement
    expect(confirmButton.disabled).toBe(true)

    fireEvent.click(confirmButton)
    fireEvent.click(confirmButton)
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })
})
