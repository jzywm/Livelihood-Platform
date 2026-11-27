/**
 * 局部受限表达组件的用例(openspec 变更 add-supervise-pages · 任务 5.1)。
 *
 * 覆盖父 agent Ruling 2 的硬性结构:
 * - `role="note"` + `data-testid="supervise-restricted"` + 固定文案「该内容受限」;
 * - 原因可见;traceId 存在时以原值渲染在 `data-testid="supervise-restricted-trace-id"`,
 *   不存在时不渲染空占位;
 * - 纯展示件,没有写操作按钮 / 链接。
 */
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { RestrictedNotice } from './RestrictedNotice'

afterEach(cleanup)

describe('RestrictedNotice:有 traceId', () => {
  it('呈现固定文案、主体与原因,traceId 以原值渲染', () => {
    render(
      <RestrictedNotice
        subject="商户*1"
        restriction={{ reason: '该主体信用分属受限数据', traceId: 'trace-credit-403', code: 2002 }}
      />,
    )

    const notice = screen.getByTestId('supervise-restricted')
    expect(notice.getAttribute('role')).toBe('note')
    // 固定文案(不随 subject 拼接,便于验收精确匹配)
    expect(within(notice).getByText('该内容受限')).toBeTruthy()
    expect(within(notice).getByText(/受限对象：商户\*1/)).toBeTruthy()
    expect(screen.getByTestId('supervise-restricted-reason').textContent).toBe(
      '该主体信用分属受限数据',
    )
    // traceId 原值可追溯(不是省略号、不是空串)
    expect(screen.getByTestId('supervise-restricted-trace-id').textContent).toBe(
      'trace-credit-403',
    )
  })
})

describe('RestrictedNotice:无 traceId', () => {
  it('不渲染 traceId 节点(不留空占位),原因仍然可见', () => {
    render(<RestrictedNotice restriction={{ reason: '服务端未返回链路标识' }} />)

    expect(screen.getByTestId('supervise-restricted')).toBeTruthy()
    expect(screen.queryByTestId('supervise-restricted-trace-id')).toBeNull()
    expect(screen.getByTestId('supervise-restricted-reason').textContent).toBe(
      '服务端未返回链路标识',
    )
  })

  it('traceId 为空串时同样不渲染节点(空串是空占位,不是可追溯值)', () => {
    render(<RestrictedNotice restriction={{ reason: '服务端原因', traceId: '' }} />)

    expect(screen.queryByTestId('supervise-restricted-trace-id')).toBeNull()
  })
})

describe('RestrictedNotice:只读约束', () => {
  it('不含任何按钮或链接(没有重试 / 申请权限 / 写操作入口)', () => {
    render(
      <RestrictedNotice subject="流水 flw_1" restriction={{ reason: '受限', traceId: 'trace-1' }} />,
    )

    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryAllByRole('link')).toHaveLength(0)
    expect(document.querySelectorAll('form, input, select, textarea')).toHaveLength(0)
  })
})