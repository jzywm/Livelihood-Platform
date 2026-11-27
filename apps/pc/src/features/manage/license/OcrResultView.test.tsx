/**
 * OCR 结果区单测(openspec 变更 add-manage-backoffice-pages · 任务 3.1 / 3.2;
 * spec Scenario「低置信提示复核」「上传失败可重试」)。
 *
 * 本文件固定两个验收口径:
 * 1. 低置信分支 MUST 出现「需人工复核」、MUST NOT 出现「已通过」;全达标分支才出现「已通过」;
 * 2. 三态终止后的出口:超时给「重新查询」,失败给失败原因 + 重试入口(按重试方式切换文案)。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import type { CertificateOcrResult, CertificateOcrTask } from './data'
import { OcrResultView } from './OcrResultView'
import type { OcrResultViewProps } from './OcrResultView'
import { LOW_CONFIDENCE_THRESHOLD, OCR_POLL_MAX_ATTEMPTS } from './ocr'

afterEach(cleanup)

/** 契约形状的 OCR 结果;置信度按用例覆盖 */
function makeResult(
  confidences: readonly number[],
  overrides: Partial<CertificateOcrResult> = {},
): CertificateOcrResult {
  return {
    fields: confidences.map((confidence, index) => ({
      fieldName: `字段${index + 1}`,
      value: `值${index + 1}`,
      confidence,
    })),
    matchResult: { validity: 'VALID', categoryMatch: true, summary: '证照在有效期内，类目一致' },
    ...overrides,
  }
}

function makeTask(
  status: CertificateOcrTask['status'],
  result?: CertificateOcrResult,
): CertificateOcrTask {
  return {
    taskId: 'task_2026110000000000000000001',
    type: 'OCR',
    status,
    createdAt: '2026-11-23T10:00:00Z',
    ...(result === undefined ? {} : { result }),
  }
}

const BASE_PROPS: OcrResultViewProps = {
  phase: 'idle',
  task: null,
  reason: null,
  attempts: 0,
  retryMode: null,
  onRetry: () => {},
}

function renderView(overrides: Partial<OcrResultViewProps>) {
  return render(<OcrResultView {...BASE_PROPS} {...overrides} />)
}

describe('OcrResultView · 低置信提示复核(Scenario:低置信提示复核)', () => {
  it('置信度低于阈值时提示「需人工复核」且不显示「已通过」', () => {
    renderView({
      phase: 'succeeded',
      task: makeTask('SUCCEEDED', makeResult([0.98, LOW_CONFIDENCE_THRESHOLD - 0.18])),
    })

    const region = screen.getByTestId('ocr-result')
    expect(within(region).getByText('需人工复核')).toBeTruthy()
    // 父 agent 裁决的断言口径:低置信分支 MUST NOT 出现「已通过」字样
    expect(within(region).queryByText('已通过')).toBeNull()

    // 低置信字段被逐行标注,置信度按百分比展示
    expect(within(region).getByText('低置信')).toBeTruthy()
    expect(within(region).getByText('62.0%')).toBeTruthy()
  })

  it('服务端把全部字段标成达标但 needsManualReview=true 时仍只提示复核', () => {
    renderView({
      phase: 'succeeded',
      task: makeTask('SUCCEEDED', makeResult([0.99, 0.97], { needsManualReview: true })),
    })

    expect(screen.getByText('需人工复核')).toBeTruthy()
    expect(screen.queryByText('已通过')).toBeNull()
  })

  it('任务状态为 MANUAL_REVIEW 时同样提示复核,不按通过呈现', () => {
    renderView({
      phase: 'succeeded',
      task: makeTask('MANUAL_REVIEW', makeResult([0.99])),
    })

    expect(screen.getByText('需人工复核')).toBeTruthy()
    expect(screen.queryByText('已通过')).toBeNull()
  })

  it('全部字段达标且服务端未标记时展示「已通过」(对照分支,证明负向断言不是永假)', () => {
    renderView({
      phase: 'succeeded',
      task: makeTask('SUCCEEDED', makeResult([0.98, LOW_CONFIDENCE_THRESHOLD])),
    })

    expect(screen.getByText('已通过')).toBeTruthy()
    expect(screen.queryByText('需人工复核')).toBeNull()
    expect(screen.queryByText('低置信')).toBeNull()
  })

  it('结果展示字段 / 置信度 / 核验结论,不只给一个结论词', () => {
    renderView({
      phase: 'succeeded',
      task: makeTask(
        'SUCCEEDED',
        makeResult([0.98], {
          matchResult: {
            validity: 'EXPIRING',
            categoryMatch: true,
            summary: '证照在有效期内，经营范围与申报类目一致',
            suggestions: ['有效期不足 90 天，请提醒商户续期'],
          },
        }),
      ),
    })

    const table = screen.getByTestId('ocr-fields')
    expect(within(table).getByText('字段1')).toBeTruthy()
    expect(within(table).getByText('值1')).toBeTruthy()
    expect(within(table).getByText('98.0%')).toBeTruthy()
    expect(screen.getByText(/证照在有效期内，经营范围与申报类目一致/)).toBeTruthy()
    expect(screen.getByText('有效期不足 90 天，请提醒商户续期')).toBeTruthy()
  })
})

describe('OcrResultView · 三态终止与重试入口(任务 3.1)', () => {
  it('轮询中展示已查询次数与上限,不给重试按钮', () => {
    renderView({ phase: 'polling', attempts: 3 })

    const region = screen.getByTestId('ocr-result')
    expect(within(region).getByText(`4 / ${OCR_POLL_MAX_ATTEMPTS} 次`, { exact: false })).toBeTruthy()
    expect(within(region).queryByRole('button')).toBeNull()
  })

  it('超时态展示「识别超时」与「重新查询」,点击调 onRetry', () => {
    const onRetry = vi.fn()
    renderView({ phase: 'timeout', attempts: OCR_POLL_MAX_ATTEMPTS, retryMode: 'poll', onRetry })

    expect(screen.getByText('识别超时')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重新查询' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('创建失败展示失败原因与「重新提交」,点击调 onRetry', () => {
    const onRetry = vi.fn()
    renderView({ phase: 'failed', reason: '证照服务暂不可用', retryMode: 'submit', onRetry })

    expect(screen.getByText('识别失败')).toBeTruthy()
    expect(screen.getByText('证照服务暂不可用')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '重新提交' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('查询本身失败时重试入口是「重新查询」(同一任务重查)', () => {
    renderView({ phase: 'failed', reason: '网络异常', retryMode: 'poll' })

    expect(screen.getByRole('button', { name: '重新查询' })).toBeTruthy()
  })

  it('未提交时只给引导说明,不显示结论与重试入口', () => {
    renderView({ phase: 'idle' })

    expect(screen.getByText(/尚未提交 OCR 任务/)).toBeTruthy()
    expect(screen.queryByTestId('ocr-verdict')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })
})