import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Upload } from './Upload'
import type { UploadItem } from './Upload'

afterEach(cleanup)

describe('Upload(上传区容器,tasks 1.9)', () => {
  // tasks 1.9 验证口径一(spec:上传后 MUST 呈现待核验/合规/异常之一,图标 + 文字并用)
  it('核验状态三档:pending→「待核验」、compliant→「合规」、abnormal→「异常」,每档图标与文字并存', () => {
    const makeItem = (verification: NonNullable<UploadItem['verification']>): UploadItem => ({
      key: 'k1',
      name: 'photo.png',
      status: 'success',
      verification,
    })
    const base = { label: '证照上传', onSelect: vi.fn() }

    const { rerender } = render(<Upload {...base} items={[makeItem('pending')]} />)

    // 区域根节点:section + 可访问名称 + 断言标识
    const section = screen.getByTestId('upload')
    expect(section.tagName).toBe('SECTION')
    expect(section.getAttribute('aria-label')).toBe('证照上传')

    const firstLi = document.querySelector('[data-item-key="k1"]') as HTMLElement
    expect(firstLi).not.toBeNull()

    const assertBadge = (verification: string, text: string) => {
      // 受控列表:核验档位切换不重建图元节点(./README.md §3 断言范式 4)
      const li = document.querySelector('[data-item-key="k1"]') as HTMLElement
      expect(li).toBe(firstLi)
      const badge = li.querySelector('[data-verification]') as HTMLElement
      expect(badge.getAttribute('data-verification')).toBe(verification)
      expect(badge.textContent).toBe(text)
      // 不得仅靠颜色传达状态:图标与文字同时存在(apps/docs/03:74)
      const icon = badge.querySelector('svg')
      expect(icon).not.toBeNull()
      expect(icon?.getAttribute('aria-hidden')).toBe('true')
    }

    assertBadge('pending', '待核验')
    rerender(<Upload {...base} items={[makeItem('compliant')]} />)
    assertBadge('compliant', '合规')
    rerender(<Upload {...base} items={[makeItem('abnormal')]} />)
    assertBadge('abnormal', '异常')
  })

  // tasks 1.9 验证口径二(spec:失败 MUST 给可重试反馈)
  it('失败可重试:error 态呈现失败原因与「重试」按钮,点击后 onRetry 以该 item.key 恰好调用一次', () => {
    const onSelect = vi.fn()
    const onRetry = vi.fn()
    render(
      <Upload
        label="证据上传"
        items={[{ key: 'k9', name: 'evidence.jpg', status: 'error', failureReason: '网络中断,请稍后重试' }]}
        onSelect={onSelect}
        onRetry={onRetry}
      />,
    )
    expect(screen.getByText('网络中断,请稍后重试')).toBeTruthy()

    const li = document.querySelector('[data-item-key="k9"]') as HTMLElement
    expect(li.getAttribute('data-status')).toBe('error')

    // 原生 button:可访问名称精确等于「重试」(不受 antd 两字空格插入影响)
    const retry = screen.getByRole('button', { name: '重试' })
    fireEvent.click(retry)
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(onRetry).toHaveBeenCalledWith('k9')
  })

  // tasks 1.9 验证口径三(design.md D5:组件绝不内建上传请求)
  it('选择即交出、无内建请求:文件选择后整批交给 onSelect,fetch 零调用', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const onSelect = vi.fn()
    const { container } = render(<Upload label="拍照上传区" items={[]} onSelect={onSelect} />)

    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    expect(input).not.toBeNull()
    const photo = new File([new Blob(['x'])], 'photo.png', { type: 'image/png' })
    fireEvent.change(input, { target: { files: [photo] } })

    // onSelect 收到含该 File 的整批(originFileObj 过滤非空后的数组)
    await waitFor(() => expect(onSelect).toHaveBeenCalled())
    const handedFiles = onSelect.mock.calls.flatMap((call) => call[0] as File[])
    expect(handedFiles).toContain(photo)

    // 组件内 MUST NOT 发起任何请求(上传契约未定,以受控规避)
    expect(fetchSpy).not.toHaveBeenCalled()

    vi.unstubAllGlobals()
  })

  // tasks 1.9 验证口径四:uploading 态用底层 Progress 呈现进度
  it('uploading 进度:progress 40 时图元内出现 antd 进度条', () => {
    const { container } = render(
      <Upload
        label="证照上传"
        items={[{ key: 'k2', name: 'photo.png', status: 'uploading', progress: 40 }]}
        onSelect={() => {}}
      />,
    )
    const li = container.querySelector('[data-item-key="k2"]') as HTMLElement
    expect(li.getAttribute('data-status')).toBe('uploading')
    expect(li.querySelector('.ant-progress')).not.toBeNull()
  })
})
