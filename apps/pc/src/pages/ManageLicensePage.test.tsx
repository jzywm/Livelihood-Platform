/**
 * M-04「证照上传 / OCR 预审」页面用例(openspec 变更 add-manage-backoffice-pages · 任务 3.1 / 3.2)。
 *
 * 覆盖 spec Requirement「证照上传与 OCR 结果」的两个 Scenario 与页面装配口径:
 * - 页面壳:唯一 `h1`、面包屑父级可返回 `/workspace`、各区域各有可访问名称;
 * - 当前证照档案的页级四态(W2 GAP 1):加载 / 空 / 错误 / 无权限各一条断言,
 *   无权限时不展示证照数据,错误态给重试入口;
 * - Scenario「低置信提示复核」:OCR 返回低置信结果时提示「需人工复核」,且不出现「已通过」;
 * - Scenario「上传失败可重试」:创建任务失败时呈现失败原因 + 重试入口,已保证照类型与文件名不丢失,
 *   重试复用同一份请求体;
 * - 轮询超时:查询满上限后停止并给「重新查询」入口(3.1 的三态停止在页面级的出口)。
 *
 * 取数替身:只替换数据层的三个取数 / 提交函数(`features/manage/license/data`),页面、状态机、
 * 展示件、阈值常量都用真实实现——页面级用例要驱动的是流程与四态呈现,不是 URL 拼装
 * (URL 归包内 `request()` 与端点层)。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import {
  ApiError,
  toEmpty,
  toError,
  toForbidden,
  toLoading,
  toSuccess,
} from '@minsheng/api-client'
import type { RequestState } from '@minsheng/api-client'
import type { CertificateArchive, CertificateOcrTask } from '../features/manage/license'
import { OCR_POLL_INTERVAL_MS, OCR_POLL_MAX_ATTEMPTS } from '../features/manage/license'
import { MANAGE_LICENSE_PATH, WORKSPACE_PATH } from '../routes/paths'
import { useSessionStore } from '../stores/sessionStore'
import { ManageLicensePage } from './ManageLicensePage'

/** 数据层替身:AI-1 / AI-3 两个端点函数与档案查询 hook(其余常量 / 纯函数 / 状态机走真实实现) */
const { submitOcrSpy, fetchOcrSpy, useCertificateArchiveSpy } = vi.hoisted(() => ({
  submitOcrSpy: vi.fn(),
  fetchOcrSpy: vi.fn(),
  useCertificateArchiveSpy: vi.fn(),
}))

vi.mock('../features/manage/license/data', () => ({
  submitCertificateOcr: submitOcrSpy,
  fetchOcrTask: fetchOcrSpy,
  useCertificateArchive: useCertificateArchiveSpy,
}))

const TASK_ID = 'task_2026110000000000000000001'
const FILE_NAME = 'license.png'
const MERCHANT_ID = 'mer_202611001'

/** 契约形状的一店一档聚合(只用到 archive;证照页不消费价目表等其它块) */
const ARCHIVE: CertificateArchive = {
  archive: {
    merchantId: MERCHANT_ID,
    name: '张*农资',
    category: '农资',
    license: { licenseNo: '911301********1234', validTo: '2027-12-31' },
    creditScore: 92,
  },
}

function makeTask(
  status: CertificateOcrTask['status'],
  overrides: Partial<CertificateOcrTask> = {},
): CertificateOcrTask {
  return {
    taskId: TASK_ID,
    type: 'OCR',
    status,
    createdAt: '2026-11-23T10:00:00Z',
    ...overrides,
  }
}

/** 低置信结果:第 4 个字段 0.62 < 0.8,服务端也标记需人工复核 */
const LOW_CONFIDENCE_TASK = makeTask('SUCCEEDED', {
  result: {
    fields: [
      { fieldName: '统一社会信用代码', value: '911301********1234', confidence: 0.98 },
      { fieldName: '商户名称', value: '张*农资', confidence: 0.96 },
      { fieldName: '法定代表人', value: '张*', confidence: 0.62 },
    ],
    matchResult: { validity: 'VALID', categoryMatch: true, summary: '证照在有效期内，类目一致' },
    needsManualReview: true,
  },
})

const PROCESSING_TASK = makeTask('PROCESSING', { progress: 40 })

/** 让档案查询 hook 返回指定四态;返回本次的重试函数供点击断言 */
function serveArchive(
  state: RequestState<CertificateArchive>,
  retry = vi.fn(),
): ReturnType<typeof vi.fn> {
  useCertificateArchiveSpy.mockReturnValue({
    state,
    data: state.status === 'success' ? state.data : undefined,
    error: state.status === 'error' ? state.error : null,
    retry,
  })
  return retry
}

/** 渲染页面;缺省给一个显式商户编号,传 null 用于验证「没有主体标识」分支(undefined 会命中缺省参数) */
function renderPage(merchantId: string | null = MERCHANT_ID) {
  return render(
    <MemoryRouter initialEntries={[MANAGE_LICENSE_PATH]}>
      <Routes>
        <Route
          path={MANAGE_LICENSE_PATH}
          element={
            merchantId === null ? <ManageLicensePage /> : <ManageLicensePage merchantId={merchantId} />
          }
        />
        <Route path={WORKSPACE_PATH} element={<div>经营工作台落点</div>} />
      </Routes>
    </MemoryRouter>,
  )
}

/** 选择证照文件(走 Upload 的原生 input,组件自己不发请求) */
async function selectFile(container: HTMLElement): Promise<void> {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement
  const picked = new File([new Blob(['x'])], FILE_NAME, { type: 'image/png' })
  fireEvent.change(input, { target: { files: [picked] } })
  await waitFor(() => expect(screen.getByText(FILE_NAME)).toBeTruthy())
}

/** 点击「开始 OCR 预审」并 flush AI-1 的 Promise */
async function submitOcr(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: '开始 OCR 预审' }))
  await act(async () => {
    await Promise.resolve()
  })
}

/** 推进一次轮询间隔(AI-3 到点 + Promise 结算) */
async function pollOnce(): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS)
  })
}

beforeEach(() => {
  submitOcrSpy.mockReset()
  fetchOcrSpy.mockReset()
  useCertificateArchiveSpy.mockReset()
  useSessionStore.getState().logout()
  // 缺省档案态:加载中(不干扰上传 / OCR 流程的用例)
  serveArchive(toLoading())
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('ManageLicensePage · 页面装配(任务 3.1)', () => {
  it('唯一 h1 与面包屑父级可返回经营工作台,两个区域各有可访问名称', () => {
    const { container } = renderPage()

    // 唯一 h1 = 页面名(路由注册表 M-04),不再叠第二个标题
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0]?.textContent).toBe('证照上传 / OCR 预审')

    // 面包屑只由 PageContainer 一处渲染;父级可点击返回 /workspace
    expect(container.querySelectorAll('nav[aria-label="面包屑"]')).toHaveLength(1)

    // 上传区 / 结果区各自有可访问名称(先断言区域,再点面包屑导航离开本页)
    expect(screen.getByRole('region', { name: '证照上传' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'OCR 结果' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '经营工作台' }))
    expect(screen.getByText('经营工作台落点')).toBeTruthy()
  }, 20_000)
})

describe('ManageLicensePage · 当前证照档案页级四态(W2 GAP 1)', () => {
  it('加载态:档案区呈现骨架,上传区照常可用(四态在页面级承载)', () => {
    serveArchive(toLoading())
    renderPage()

    const region = screen.getByTestId('manage-license-archive')
    expect(region.getAttribute('data-state')).toBe('loading')
    expect(screen.getByTestId('manage-license-archive-skeleton')).toBeTruthy()
    // 档案加载不阻塞上传 / OCR 流程
    expect(screen.getByRole('region', { name: '证照上传' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'OCR 结果' })).toBeTruthy()
  })

  it('空态:该商户尚无证照时呈现明确空态,不是空白', () => {
    serveArchive(toEmpty())
    renderPage()

    const region = screen.getByTestId('manage-license-archive')
    expect(region.getAttribute('data-state')).toBe('empty')
    expect(within(region).getByText('暂无证照档案')).toBeTruthy()
    expect(within(region).getByText('该商户尚未上传证照，可先在上传区提交证照图像。')).toBeTruthy()
  })

  it('错误态:展示失败原因与重试入口,点击调 retry', () => {
    const retry = serveArchive(
      toError(new ApiError('证照档案服务不可用', { kind: 'business', code: 5000 })),
    )
    renderPage()

    const region = screen.getByTestId('manage-license-archive')
    expect(region.getAttribute('data-state')).toBe('error')
    expect(within(region).getByText('证照档案加载失败')).toBeTruthy()
    expect(within(region).getByText('证照档案服务不可用')).toBeTruthy()

    fireEvent.click(within(region).getByRole('button', { name: '重试' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('无权限态:说明无权限且不展示任何证照数据', () => {
    serveArchive(toForbidden('当前账号无权查看证照档案'))
    renderPage()

    const region = screen.getByTestId('manage-license-archive')
    expect(region.getAttribute('data-state')).toBe('forbidden')
    expect(within(region).getByText('无权限')).toBeTruthy()
    expect(within(region).getByText('当前账号无权查看证照档案')).toBeTruthy()
    // 无权限不得按有权限渲染:成功态的证照数据一个都不出现
    expect(screen.queryByText('911301********1234')).toBeNull()
    expect(screen.queryByText('2027-12-31')).toBeNull()
  })

  it('成功态:展示当前证照号与有效期,供与 OCR 结果核对', () => {
    serveArchive(toSuccess(ARCHIVE))
    renderPage()

    const region = screen.getByTestId('manage-license-archive')
    expect(region.getAttribute('data-state')).toBe('success')
    expect(within(region).getByText('张*农资')).toBeTruthy()
    expect(within(region).getByText('911301********1234')).toBeTruthy()
    expect(within(region).getByText('2027-12-31')).toBeTruthy()
  })

  it('商户编号缺失时显示未就绪,且不挂载档案 / 上传 / 结果区', () => {
    renderPage(null)

    expect(screen.getByText(/商户编号未就绪/)).toBeTruthy()
    expect(screen.queryByTestId('manage-license-archive')).toBeNull()
    expect(screen.queryByRole('region', { name: '证照上传' })).toBeNull()
  })

  it('会话有 userId 但未显式给 merchantId:不做回落,零请求并显示未就绪(D8)', () => {
    // 登录主体存在,但它不是商户主体;D8 裁决 MUST NOT 用它回落成 merchantId
    useSessionStore.getState().login({
      token: 'jwt-token',
      roles: [],
      primaryRole: null,
      userId: 'u_202611',
    })
    renderPage(null)

    expect(screen.getByText(/商户编号未就绪/)).toBeTruthy()
    // 取数 / 提交函数零调用:未就绪分支不挂载取数 hook,不是靠 enabled 关掉
    expect(useCertificateArchiveSpy).not.toHaveBeenCalled()
    expect(submitOcrSpy).not.toHaveBeenCalled()
    expect(fetchOcrSpy).not.toHaveBeenCalled()
    expect(screen.queryByRole('region', { name: '证照上传' })).toBeNull()
  })
})

describe('ManageLicensePage · 低置信提示复核(Scenario:低置信提示复核)', () => {
  it('OCR 返回低置信结果时提示「需人工复核」且不显示「已通过」', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    submitOcrSpy.mockResolvedValue({ taskId: TASK_ID, status: 'PROCESSING' })
    fetchOcrSpy.mockResolvedValue(LOW_CONFIDENCE_TASK)

    const { container } = renderPage()
    await selectFile(container)
    await submitOcr()

    // 轮询中:不提前下结论
    expect(screen.getByTestId('ocr-polling')).toBeTruthy()
    expect(screen.queryByText('已通过')).toBeNull()

    await pollOnce()

    // 低置信:提示需人工复核,逐行标注低置信字段,置信度如实展示
    expect(screen.getByText('需人工复核')).toBeTruthy()
    expect(screen.queryByText('已通过')).toBeNull()
    expect(screen.getByText('低置信')).toBeTruthy()
    expect(screen.getByText('62.0%')).toBeTruthy()

    // 成功即停止:再推进时间不再发起 AI-3
    const callsAfterSuccess = fetchOcrSpy.mock.calls.length
    await act(async () => {
      await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS * 5)
    })
    expect(fetchOcrSpy).toHaveBeenCalledTimes(callsAfterSuccess)
  }, 20_000)
})

describe('ManageLicensePage · 上传失败可重试(Scenario:上传失败可重试)', () => {
  it('创建任务失败时呈现原因与重试入口,已填字段不丢失,重试复用同一份请求体', async () => {
    submitOcrSpy.mockRejectedValueOnce(new ApiError('证照服务暂不可用', { kind: 'network' }))

    const { container } = renderPage()

    // 先改证照类型,再选择文件(模拟用户已填内容)
    fireEvent.change(container.querySelector('#license-doc-type') as HTMLSelectElement, {
      target: { value: 'PERMIT' },
    })
    await selectFile(container)
    await submitOcr()

    // 失败原因与重试入口:上传条目给「重试」,结果区说明「识别失败」并可「重新提交」
    // 同一原因会在两处出现(上传条目失败态 + 结果区),故用 findAllByText
    expect(await screen.findAllByText('证照服务暂不可用')).toHaveLength(2)
    expect(screen.getByText('识别失败')).toBeTruthy()
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '重新提交' })).toBeTruthy()

    // 已填字段不丢失:证照类型仍是 PERMIT,文件名仍在
    expect((container.querySelector('#license-doc-type') as HTMLSelectElement).value).toBe('PERMIT')
    expect(screen.getByText(FILE_NAME)).toBeTruthy()

    // 重试:用同一份请求体重新创建(cert/oss/license.png + PERMIT)
    submitOcrSpy.mockResolvedValueOnce({ taskId: TASK_ID, status: 'PROCESSING' })
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await waitFor(() => expect(submitOcrSpy).toHaveBeenCalledTimes(2))

    expect(submitOcrSpy.mock.calls[0]?.[0]).toEqual({
      imageKey: `cert/oss/${FILE_NAME}`,
      docType: 'PERMIT',
    })
    expect(submitOcrSpy.mock.calls[1]?.[0]).toEqual(submitOcrSpy.mock.calls[0]?.[0])
  }, 20_000)
})

describe('ManageLicensePage · 轮询超时入口(任务 3.1)', () => {
  it('查询满上限仍未完成时停止轮询,并给「重新查询」入口', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    submitOcrSpy.mockResolvedValue({ taskId: TASK_ID, status: 'PROCESSING' })
    fetchOcrSpy.mockResolvedValue(PROCESSING_TASK)

    const { container } = renderPage()
    await selectFile(container)
    await submitOcr()

    for (let attempt = 0; attempt < OCR_POLL_MAX_ATTEMPTS; attempt += 1) {
      await pollOnce()
    }

    expect(fetchOcrSpy).toHaveBeenCalledTimes(OCR_POLL_MAX_ATTEMPTS)
    expect(screen.getByText('识别超时')).toBeTruthy()

    // 超时后停止:再推进时间不再查询
    await act(async () => {
      await vi.advanceTimersByTimeAsync(OCR_POLL_INTERVAL_MS * 3)
    })
    expect(fetchOcrSpy).toHaveBeenCalledTimes(OCR_POLL_MAX_ATTEMPTS)

    // 超时给「重新查询」:点击后用同一任务重查
    fetchOcrSpy.mockResolvedValue(LOW_CONFIDENCE_TASK)
    fireEvent.click(screen.getByRole('button', { name: '重新查询' }))
    await pollOnce()
    expect(fetchOcrSpy).toHaveBeenCalledTimes(OCR_POLL_MAX_ATTEMPTS + 1)
    expect(screen.getByText('需人工复核')).toBeTruthy()
  }, 20_000)
})

describe('ManageLicensePage · 查询失败落失败态(W2 GAP 2)', () => {
  it('轮询查询失败时上传条目不再显示成功,呈现原因与「重试」入口', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    submitOcrSpy.mockResolvedValue({ taskId: TASK_ID, status: 'PROCESSING' })
    fetchOcrSpy.mockRejectedValueOnce(new ApiError('任务查询失败', { kind: 'network' }))

    const { container } = renderPage()
    await selectFile(container)
    await submitOcr()
    await pollOnce()

    // 上传条目:失败态(不是 success)+ 失败原因 + 重试入口
    const item = container.querySelector(
      `[data-item-key="cert/oss/${FILE_NAME}"]`,
    ) as HTMLElement
    expect(item.getAttribute('data-status')).toBe('error')
    expect(screen.getAllByText('任务查询失败').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()

    // 重试仍是同一任务重新查询(不新建任务)
    fetchOcrSpy.mockResolvedValueOnce(LOW_CONFIDENCE_TASK)
    fireEvent.click(screen.getByRole('button', { name: '重试' }))
    await pollOnce()
    expect(fetchOcrSpy).toHaveBeenCalledTimes(2)
    expect(screen.getByText('需人工复核')).toBeTruthy()
    expect(submitOcrSpy).toHaveBeenCalledTimes(1)
  }, 20_000)
})