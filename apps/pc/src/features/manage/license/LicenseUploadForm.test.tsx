/**
 * 证照上传区单测(openspec 变更 add-manage-backoffice-pages · 任务 3.1 / 3.2;
 * spec Scenario「上传失败可重试」)。
 *
 * 固定三件事:
 * - 文件选择只回传文件、由页面派生对象键(本组件不发任何请求);
 * - 创建任务失败时条目呈现失败原因 +「重试」,已填的证照类型与文件名都还在(不重置表单);
 * - 提交中 / 轮询中提交入口禁用,避免重复创建 OCR 任务。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { LicenseUploadFormProps } from './LicenseUploadForm'
import { LicenseUploadForm } from './LicenseUploadForm'

afterEach(cleanup)

const FILE = { name: 'license.png', imageKey: 'cert/oss/license.png' }

const BASE_PROPS: LicenseUploadFormProps = {
  docType: 'BUSINESS_LICENSE',
  onDocTypeChange: () => {},
  file: null,
  onSelectFiles: () => {},
  phase: 'idle',
  reason: null,
  onRetry: () => {},
  onSubmit: () => {},
  verification: undefined,
}

function renderForm(overrides: Partial<LicenseUploadFormProps>) {
  return render(<LicenseUploadForm {...BASE_PROPS} {...overrides} />)
}

describe('LicenseUploadForm · 选择文件与提交', () => {
  it('未选文件时提交入口禁用;选择文件后把 File 交给调用方(组件不发请求)', async () => {
    const onSelectFiles = vi.fn()
    const { container } = renderForm({ onSelectFiles })

    const submit = screen.getByRole('button', { name: '开始 OCR 预审' })
    expect((submit as HTMLButtonElement).disabled).toBe(true)

    const input = container.querySelector('input[type="file"]') as HTMLInputElement
    const picked = new File([new Blob(['x'])], FILE.name, { type: 'image/png' })
    fireEvent.change(input, { target: { files: [picked] } })

    await waitFor(() => expect(onSelectFiles).toHaveBeenCalledTimes(1))
    expect((onSelectFiles.mock.calls[0]?.[0] as File[])[0]).toBe(picked)
  })

  it('证照类型选择回传契约枚举原值', () => {
    const onDocTypeChange = vi.fn()
    const { container } = renderForm({ onDocTypeChange })

    const select = container.querySelector('#license-doc-type') as HTMLSelectElement
    expect(select.value).toBe('BUSINESS_LICENSE')

    fireEvent.change(select, { target: { value: 'PERMIT' } })
    expect(onDocTypeChange).toHaveBeenCalledWith('PERMIT')
  })

  it('已选文件后提交入口可用,点击调 onSubmit', () => {
    const onSubmit = vi.fn()
    renderForm({ file: FILE, onSubmit })

    fireEvent.click(screen.getByRole('button', { name: '开始 OCR 预审' }))
    expect(onSubmit).toHaveBeenCalledTimes(1)
  })
})

describe('LicenseUploadForm · 失败可重试(Scenario:上传失败可重试)', () => {
  it('创建失败时条目呈现原因与「重试」,文件名与证照类型仍保留', () => {
    const onRetry = vi.fn()
    renderForm({
      file: FILE,
      docType: 'PERMIT',
      phase: 'failed',
      reason: '证照服务暂不可用',
      onRetry,
      verification: undefined,
    })

    // 失败原因与重试入口
    expect(screen.getByText('证照服务暂不可用')).toBeTruthy()
    const retry = screen.getByRole('button', { name: '重试' })
    fireEvent.click(retry)
    expect(onRetry).toHaveBeenCalledTimes(1)

    // 已填字段不丢失:文件名与证照类型都还在
    expect(screen.getByText(FILE.name)).toBeTruthy()
    const select = document.querySelector('#license-doc-type') as HTMLSelectElement
    expect(select.value).toBe('PERMIT')
  })

  it('查询失败也落失败态:条目不显示成功,给失败原因与「重试」入口(W2 GAP 2)', () => {
    const onRetry = vi.fn()
    renderForm({
      file: FILE,
      phase: 'failed',
      reason: '网络异常',
      onRetry,
    })

    const item = document.querySelector(`[data-item-key="${FILE.imageKey}"]`) as HTMLElement
    // 失败态不得同时显示成成功态(不再有「绿勾 + 失败原因」的矛盾表达)
    expect(item.getAttribute('data-status')).toBe('error')
    expect(screen.getByText('网络异常')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})

describe('LicenseUploadForm · 提交中与轮询中', () => {
  it('提交中条目呈现 uploading 且提交入口禁用', () => {
    const { container } = renderForm({ file: FILE, phase: 'submitting' })

    const item = document.querySelector(`[data-item-key="${FILE.imageKey}"]`) as HTMLElement
    expect(item.getAttribute('data-status')).toBe('uploading')
    expect(item.querySelector('.ant-progress')).not.toBeNull()

    const submit = screen.getByRole('button', { name: '正在提交…' })
    expect((submit as HTMLButtonElement).disabled).toBe(true)
    // 提交中不得再次触发提交
    fireEvent.click(submit)
    expect(container.querySelector('section[aria-label="证照上传"]')).not.toBeNull()
  })

  it('轮询中条目显示「待核验」且提交入口禁用', () => {
    renderForm({ file: FILE, phase: 'polling', verification: 'pending' })

    expect(screen.getByText('待核验')).toBeTruthy()
    const submit = screen.getByRole('button', { name: '开始 OCR 预审' })
    expect((submit as HTMLButtonElement).disabled).toBe(true)
  })
})