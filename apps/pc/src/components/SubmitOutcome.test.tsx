import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { describeCode } from '@minsheng/shared'
import type { OutcomeInput } from '@minsheng/api-client'
import { DEFAULT_INTENT_RECORDS_HREF, SubmitOutcome } from './SubmitOutcome'

afterEach(cleanup)

const renderIn = (node: ReactElement) => render(<MemoryRouter>{node}</MemoryRouter>)

const button = (name: string): HTMLButtonElement =>
  screen.getByRole('button', { name }) as HTMLButtonElement

describe('SubmitOutcome · 未知态', () => {
  it('展示处理中文案与记录入口；提交按钮在二次确认前 disabled', () => {
    const onSubmit = vi.fn()
    const onAcknowledgeMissing = vi.fn()

    renderIn(
      <SubmitOutcome
        phase="unknown"
        recordsHref="/wallet/bind/records"
        onSubmit={onSubmit}
        onAcknowledgeMissing={onAcknowledgeMissing}
      />,
    )

    expect(screen.getByRole('status').textContent).toContain('这笔操作仍在处理中')
    expect(screen.getByRole('link', { name: '查看记录' }).getAttribute('href')).toBe(
      '/wallet/bind/records',
    )

    expect(button('提交').disabled).toBe(true)
    fireEvent.click(button('我确认记录中没有，继续提交'))

    // danger 二次确认:第一下只是展开确认框,不触发换键
    expect(screen.getByRole('alertdialog')).toBeTruthy()
    expect(onAcknowledgeMissing).not.toHaveBeenCalled()
    expect(button('提交').disabled).toBe(true)
    expect(onSubmit).not.toHaveBeenCalled()
  })

  it('确认记录中没有后才解锁提交并回调意图层换键', () => {
    const onSubmit = vi.fn()
    const onAcknowledgeMissing = vi.fn()

    renderIn(
      <SubmitOutcome
        phase="unknown"
        onSubmit={onSubmit}
        onAcknowledgeMissing={onAcknowledgeMissing}
      />,
    )

    fireEvent.click(button('我确认记录中没有，继续提交'))
    fireEvent.click(button('确认继续提交'))

    expect(onAcknowledgeMissing).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(screen.getByText('已确认记录中没有该笔，可重新提交。')).toBeTruthy()

    const submitButton = button('提交')
    expect(submitButton.disabled).toBe(false)
    fireEvent.click(submitButton)
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('取消二次确认后不解锁，也不回调', () => {
    const onAcknowledgeMissing = vi.fn()

    renderIn(
      <SubmitOutcome phase="unknown" onSubmit={vi.fn()} onAcknowledgeMissing={onAcknowledgeMissing} />,
    )

    fireEvent.click(button('我确认记录中没有，继续提交'))
    fireEvent.click(button('取消'))

    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(button('我确认记录中没有，继续提交')).toBeTruthy()
    expect(onAcknowledgeMissing).not.toHaveBeenCalled()
    expect(button('提交').disabled).toBe(true)
  })

  it('未传 recordsHref 时使用资金流水作为缺省记录入口', () => {
    renderIn(<SubmitOutcome phase="unknown" onSubmit={vi.fn()} />)
    expect(screen.getByRole('link', { name: '查看记录' }).getAttribute('href')).toBe(
      DEFAULT_INTENT_RECORDS_HREF,
    )
  })
})

describe('SubmitOutcome · 失败态', () => {
  it('按 describeCode 展示标题与动作，提交入口可再次使用', () => {
    const copy = describeCode(4002, 'trace-4002')
    const onSubmit = vi.fn()
    // 与 useIntentKey 的 error 字段同形（OutcomeInput 含 status/kind，且 code/traceId 可为 null）
    const hookError: OutcomeInput = {
      status: 200,
      code: 4002,
      kind: 'business',
      traceId: 'trace-4002',
    }

    renderIn(<SubmitOutcome phase="failed" error={hookError} onSubmit={onSubmit} />)

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(copy.title)
    expect(alert.textContent).toContain(copy.action)
    expect(alert.textContent).toContain('链路标识：trace-4002')
    expect(button('提交').disabled).toBe(false)

    fireEvent.click(button('提交'))
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })

  it('未登记码走兜底并保留可复制的链路标识', () => {
    const copy = describeCode(4290, 'trace-4290')

    renderIn(<SubmitOutcome phase="failed" error={{ code: 4290, traceId: 'trace-4290' }} />)

    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(copy.title)
    expect(alert.textContent).toContain('链路标识：trace-4290')
  })

  it('没有业务码时给出可执行的兜底文案，不呈现空白', () => {
    renderIn(<SubmitOutcome phase="failed" />)
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('提交失败')
    expect(alert.textContent).toContain('请稍后重试')
  })
})

describe('SubmitOutcome · 其余阶段', () => {
  it('success 不渲染任何内容', () => {
    const { container } = renderIn(<SubmitOutcome phase="success" onSubmit={vi.fn()} />)
    expect(container.firstChild).toBeNull()
  })

  it('idle 只渲染可用的提交按钮', () => {
    renderIn(<SubmitOutcome phase="idle" onSubmit={vi.fn()} submitLabel="确认绑定" />)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(button('确认绑定').disabled).toBe(false)
  })

  it('submitting 保持按钮 disabled，避免重复点击产生第二笔', () => {
    renderIn(<SubmitOutcome phase="submitting" onSubmit={vi.fn()} />)
    expect(screen.getByRole('status').textContent).toContain('正在提交')
    expect(button('提交').disabled).toBe(true)
  })

  it('外部 submitDisabled 优先禁用提交按钮', () => {
    renderIn(<SubmitOutcome phase="failed" submitDisabled onSubmit={vi.fn()} />)
    expect(button('提交').disabled).toBe(true)
  })
})
