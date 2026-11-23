import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Form, resolveIntentKey } from './Form'
import type { FormSubmitContext } from './Form'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

/**
 * 写接口的意图键用例(tasks 3.1 / spec「写操作携带幂等键」)。
 *
 * 覆盖两个 Scenario:
 * - 「缺键在开发态显式失败」:守卫直接抛错 + 经表单提交时提交回调不被调用、错误被显式报出;
 * - 「重复点击不产生第二笔」:同一意图的两次提交拿到同一把键(Form 不生成、不轮换键)。
 *
 * 「有键时请求头带 Idempotency-Key」在本文件只能验证到「Form 把意图键原样交给提交回调」:
 * `packages/ui` 的依赖里没有 `@minsheng/api-client`(package.json 未声明、无 vitest 别名),
 * 真实请求头断言在 `packages/api-client/src/endpoints/acc/index.test.ts`(该包已有
 * `Idempotency-Key` 用例)。传输层收到的 `idempotencyKey` 就是本用例断言的第二个参数,
 * 组件层不得再生成第二套键。
 */

/** 写表单的最小可用形态:一个字段 + 原生提交按钮,不引入业务组件 */
function renderWriteForm(props: {
  readonly intentKey?: string
  readonly onFinish: (values: Record<string, unknown>, context: FormSubmitContext) => void
}) {
  return render(
    <Form intentKey={props.intentKey} onFinish={props.onFinish}>
      <Form.Item name="payeeAccount" label="收款账号">
        <input aria-label="收款账号" />
      </Form.Item>
      <button type="submit">提交</button>
    </Form>,
  )
}

describe('Form · 提交意图键(tasks 3.1)', () => {
  it('开发态缺键抛错:守卫提示经意图层给键,且不补键', () => {
    expect(() => resolveIntentKey(undefined)).toThrow(/意图层/)
    expect(() => resolveIntentKey('   ')).toThrow(/兜底键/)

    // 有键时原样返回:不 trim、不改写,否则服务端会认成新意图
    expect(resolveIntentKey('acc.wallet.bind:key-1')).toBe('acc.wallet.bind:key-1')
    expect(resolveIntentKey('  acc.wallet.bind:key-1  ')).toBe('  acc.wallet.bind:key-1  ')
  })

  it('开发态缺键显式失败:提交回调不被调用,错误进入控制台而不是静默补键', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const onFinish = vi.fn()

    renderWriteForm({ onFinish })
    fireEvent.change(screen.getByLabelText('收款账号'), { target: { value: '6222021234567890' } })
    fireEvent.click(screen.getByRole('button', { name: '提交' }))

    // rc-field-form 会捕获 onFinish 里抛出的错误并 console.error(提交中止,不会静默放行)
    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalled()
    })

    const thrown = errorSpy.mock.calls
      .map(([first]) => first)
      .find((value): value is Error => value instanceof Error)
    expect(thrown?.message).toMatch(/意图层/)
    expect(onFinish).not.toHaveBeenCalled()
  })

  it('有键提交被接受:意图键原样交给提交回调(idempotencyKey / 请求头的唯一来源)', async () => {
    const onFinish = vi.fn()

    renderWriteForm({ intentKey: 'acc.wallet.bind:key-1', onFinish })
    fireEvent.change(screen.getByLabelText('收款账号'), { target: { value: '6222021234567890' } })
    fireEvent.click(screen.getByRole('button', { name: '提交' }))

    await waitFor(() => {
      expect(onFinish).toHaveBeenCalledTimes(1)
    })
    expect(onFinish).toHaveBeenCalledWith(
      { payeeAccount: '6222021234567890' },
      { intentKey: 'acc.wallet.bind:key-1' },
    )
  })

  it('重复提交复用同一键:Form 不生成、不轮换键(重复点击不产生第二笔)', async () => {
    const keys: string[] = []
    const onFinish = vi.fn((_values: Record<string, unknown>, context: FormSubmitContext) => {
      keys.push(context.intentKey)
    })

    renderWriteForm({ intentKey: 'acc.wallet.bind:key-1', onFinish })
    fireEvent.change(screen.getByLabelText('收款账号'), { target: { value: '6222021234567890' } })

    const submit = screen.getByRole('button', { name: '提交' })
    fireEvent.click(submit)
    await waitFor(() => {
      expect(onFinish).toHaveBeenCalledTimes(1)
    })
    fireEvent.click(submit)
    await waitFor(() => {
      expect(onFinish).toHaveBeenCalledTimes(2)
    })

    expect(keys).toEqual(['acc.wallet.bind:key-1', 'acc.wallet.bind:key-1'])
  })
})
