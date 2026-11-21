import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { setTransportAdapter } from '@minsheng/api-client'
import { BindAccountPanel } from './BindAccountPanel'

/**
 * 真实接口接线用例(openspec/changes/add-frontend-utils tasks 3.9)。
 *
 * 走真实 `request()`(含契约表与 Idempotency-Key 接线),只把传输适配器换成内存桩;
 * 后端当前没有可用的 ACC 实例,故以传输桩替代,验证「表单 → 意图键 → 请求头 → 未知态」这条链。
 */

type Adapter = NonNullable<Parameters<typeof setTransportAdapter>[0]>

let calls: Array<Record<string, unknown>> = []
let mode: 'success' | 'timeout' = 'success'

const adapter: Adapter = async (config) => {
  calls.push(config.headers as unknown as Record<string, unknown>)
  if (mode === 'timeout') {
    throw Object.assign(new Error('timeout of 15000ms exceeded'), { code: 'ECONNABORTED' })
  }
  return {
    status: 200,
    data: JSON.stringify({ code: 0, message: 'ok', data: { bindingId: 'bnd_1' } }),
  }
}

const keyOf = (index: number): string | undefined => {
  const headers = calls[index] ?? {}
  const name = Object.keys(headers).find((item) => item.toLowerCase() === 'idempotency-key')
  return name === undefined ? undefined : String(headers[name])
}

const submitButton = (): HTMLButtonElement =>
  screen.getByRole('button', { name: '绑定' }) as HTMLButtonElement

const fillAccount = (value: string): void => {
  fireEvent.change(screen.getByLabelText('收款账号'), { target: { value } })
}

/** SubmitOutcome 的「查看记录」是 react-router 的 Link,用例需要 Router 上下文 */
const renderPanel = (): void => {
  render(
    <MemoryRouter>
      <BindAccountPanel />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  calls = []
  mode = 'success'
  setTransportAdapter(adapter)
})

afterEach(() => {
  setTransportAdapter(null)
  cleanup()
})

describe('BindAccountPanel · 真实接口接线', () => {
  it('成功提交:请求带 acc.bind 前缀的意图键', async () => {
    renderPanel()
    fillAccount('6222020202020202')
    fireEvent.click(submitButton())

    await waitFor(() => expect(calls).toHaveLength(1))
    expect(keyOf(0)).toMatch(/^acc\.bind:[0-9a-f-]{36}$/)
  })

  it('超时判未知:锁定提交;确认无记录后用同一把键重提', async () => {
    mode = 'timeout'
    renderPanel()
    fillAccount('6222020202020202')
    fireEvent.click(submitButton())

    await screen.findByText('这笔操作仍在处理中')
    const firstKey = keyOf(0)
    expect(firstKey).toBeDefined()
    expect(submitButton().disabled).toBe(true)

    // 二次确认:确认记录中没有该笔
    fireEvent.click(screen.getByRole('button', { name: '我确认记录中没有，继续提交' }))
    fireEvent.click(screen.getByRole('button', { name: '确认继续提交' }))
    expect(submitButton().disabled).toBe(false)

    mode = 'success'
    fireEvent.click(submitButton())
    await waitFor(() => expect(calls).toHaveLength(2))

    // 安全关键:重提复用同一把键,服务端据此回放首次结果,而不是产生第二笔
    expect(keyOf(1)).toBe(firstKey)
  })
})
