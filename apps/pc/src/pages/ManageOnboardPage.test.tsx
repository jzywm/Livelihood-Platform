import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'

const api = vi.hoisted(() => ({
  uploads: vi.fn(),
  uploadFile: vi.fn(),
  create: vi.fn(),
}))

vi.mock('@minsheng/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@minsheng/api-client')>()
  return {
    ...actual,
    aicore: { ...actual.aicore, createOcrUploads: api.uploads, uploadOcrImage: api.uploadFile },
    cred: { ...actual.cred, createMerchant: api.create },
  }
})

import { ManageOnboardPage } from './ManageOnboardPage'

function renderPage() {
  return render(
    <MemoryRouter>
      <ManageOnboardPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  api.uploads.mockReset().mockResolvedValue({ imageKey: 'k_license_1', uploadUrl: 'http://oss.test/upload' })
  api.uploadFile.mockReset().mockResolvedValue(undefined)
  api.create.mockReset().mockResolvedValue({ merchantId: 'm_2001', status: 'PENDING' })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('M-02 商户入驻', () => {
  it('上传证照三步回填只读 imageKey，提交字段仅含契约字段并展示商户号与 PENDING', async () => {
    renderPage()
    fireEvent.change(screen.getByLabelText('统一社会信用代码'), { target: { value: '91130100MA0000001X' } })
    fireEvent.change(screen.getByLabelText('法定代表人'), { target: { value: '张三' } })
    fireEvent.change(screen.getByLabelText('经营范围（≤2000字）'), { target: { value: '农资销售' } })
    const file = new File(['x'], 'license.png', { type: 'image/png' })
    fireEvent.change(screen.getByLabelText('营业执照图片'), { target: { files: [file] } })
    await waitFor(() => expect(api.uploads).toHaveBeenCalledWith({ fileName: 'license.png', docType: 'BUSINESS_LICENSE' }))
    const keyInput = screen.getByLabelText('营业执照图像对象键') as HTMLInputElement
    await waitFor(() => expect(keyInput.value).toBe('k_license_1'))
    expect(api.uploadFile).toHaveBeenCalledTimes(1)
    expect(api.uploadFile.mock.calls[0]?.[0]).toBe('http://oss.test/upload')
    expect(api.uploadFile.mock.calls[0]?.[1]).toBeInstanceOf(File)
    expect(keyInput.readOnly).toBe(true)
    expect(screen.queryByLabelText(/商户名称|手机号|联系方式/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '提交入驻申请' }))
    await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1))
    const [body, key] = api.create.mock.calls[0] as [Record<string, unknown>, string]
    expect(body).toEqual({
      licenseNo: '91130100MA0000001X',
      licenseImageKey: 'k_license_1',
      legalPerson: '张三',
      scope: '农资销售',
      category: '农资',
    })
    expect(key.length).toBeGreaterThan(0)
    const success = await screen.findByTestId('onboard-success')
    expect(success.textContent).toContain('商户号：m_2001')
    expect(success.textContent).toContain('待核验（PENDING）')
    expect(screen.getByRole('link', { name: '去上架商品' }).getAttribute('href')).toBe('/manage/products')
  })

  it('必填缺失前端拦截；3001 映射为提示文案且不展示成功', async () => {
    renderPage()
    fireEvent.click(screen.getByRole('button', { name: '提交入驻申请' }))
    expect(screen.getByTestId('onboard-feedback').textContent).toBe(
      '请填写统一社会信用代码；请上传营业执照；请填写法定代表人；请填写经营范围',
    )
    expect(screen.getByTestId('onboard-license-no-error').textContent).toBe('请填写统一社会信用代码')
    expect(screen.getByTestId('onboard-license-image-key-error').textContent).toBe('请上传营业执照')
    expect(screen.getByTestId('onboard-legal-person-error').textContent).toBe('请填写法定代表人')
    expect(screen.getByTestId('onboard-scope-error').textContent).toBe('请填写经营范围')
    expect(screen.getByLabelText('法定代表人').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByLabelText('统一社会信用代码').getAttribute('aria-describedby')).toBe(
      'onboard-license-no-error',
    )
    expect(api.create).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('统一社会信用代码'), { target: { value: '91130100MA0000001X' } })
    fireEvent.change(screen.getByLabelText('法定代表人'), { target: { value: '张三' } })
    fireEvent.change(screen.getByLabelText('经营范围（≤2000字）'), { target: { value: '农资销售' } })
    fireEvent.change(screen.getByLabelText('营业执照图片'), { target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] } })
    await waitFor(() => expect((screen.getByLabelText('营业执照图像对象键') as HTMLInputElement).value).toBe('k_license_1'))
    const { ApiError } = await import('@minsheng/api-client')
    api.create.mockRejectedValueOnce(new ApiError('未实名', { kind: 'forbidden', code: 3001, status: 403 }))
    fireEvent.click(screen.getByRole('button', { name: '提交入驻申请' }))
    await waitFor(() => expect(screen.getByTestId('onboard-feedback').textContent).toContain('请先完成实名认证'))
    expect(screen.queryByTestId('onboard-success')).toBeNull()
  })

  it('AC-12 留空法定代表人时指出该字段并标出输入框', async () => {
    renderPage()
    fireEvent.change(screen.getByLabelText('统一社会信用代码'), { target: { value: '91130100MA0000001X' } })
    fireEvent.change(screen.getByLabelText('经营范围（≤2000字）'), { target: { value: '农资销售' } })
    api.uploads.mockResolvedValue({ imageKey: 'k_license_1', uploadUrl: 'http://oss.test/upload' })
    // 先把营业执照上传完成，确保只缺法定代表人一项。
    const file = new File(['x'], 'license.png', { type: 'image/png' })
    fireEvent.change(screen.getByLabelText('营业执照图片'), { target: { files: [file] } })
    await waitFor(() => expect((screen.getByLabelText('营业执照图像对象键') as HTMLInputElement).value).toBe('k_license_1'))

    fireEvent.click(screen.getByRole('button', { name: '提交入驻申请' }))

    const legalPerson = screen.getByLabelText('法定代表人')
    expect(legalPerson.getAttribute('aria-invalid')).toBe('true')
    expect(legalPerson.getAttribute('aria-describedby')).toBe('onboard-legal-person-error')
    expect(screen.getByTestId('onboard-legal-person-error').textContent).toBe('请填写法定代表人')
    expect(screen.getByTestId('onboard-feedback').textContent).toContain('请填写法定代表人')
    expect(screen.queryByTestId('onboard-license-no-error')).toBeNull()
    expect(api.create).not.toHaveBeenCalled()
  })

  it('AC-13 3008 提示包含「该营业执照已入驻」且不展示成功', async () => {
    renderPage()
    fireEvent.change(screen.getByLabelText('统一社会信用代码'), { target: { value: '91130100MA0000001X' } })
    fireEvent.change(screen.getByLabelText('法定代表人'), { target: { value: '张三' } })
    fireEvent.change(screen.getByLabelText('经营范围（≤2000字）'), { target: { value: '农资销售' } })
    fireEvent.change(screen.getByLabelText('营业执照图片'), {
      target: { files: [new File(['x'], 'a.png', { type: 'image/png' })] },
    })
    await waitFor(() => expect((screen.getByLabelText('营业执照图像对象键') as HTMLInputElement).value).toBe('k_license_1'))
    const { ApiError } = await import('@minsheng/api-client')
    api.create.mockRejectedValueOnce(new ApiError('营业执照已入驻', { kind: 'business', code: 3008, status: 422 }))

    fireEvent.click(screen.getByRole('button', { name: '提交入驻申请' }))

    await waitFor(() => {
      expect(screen.getByTestId('onboard-feedback').textContent).toContain('该营业执照已入驻')
    })
    expect(screen.getByTestId('onboard-feedback').textContent).not.toContain('提交结果未知')
    expect(screen.queryByTestId('onboard-success')).toBeNull()
  })
})
