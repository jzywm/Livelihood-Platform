/**
 * 证照 OCR 口径单测(openspec 变更 add-manage-backoffice-pages · 任务 3.1 / 3.2)。
 *
 * 覆盖 design.md D7 的父 agent 裁决与 spec 两个 Scenario 的判定基础:
 * - 阈值常量与边界(恰好 0.8 不算低置信);
 * - 低置信 / 服务端标记 / 转人工 / 无结果 四条「需人工复核」路径;
 * - 轮询间隔 2000ms、上限 15 次(约 30s)是具名常量,页面与 hook 复用同一份。
 */
import { describe, expect, it } from 'vitest'
import type { CertificateOcrResult, CertificateOcrTask } from './data'
import {
  asOcrResult,
  formatConfidence,
  isLowConfidence,
  lowConfidenceFields,
  LOW_CONFIDENCE_THRESHOLD,
  OCR_POLL_INTERVAL_MS,
  OCR_POLL_MAX_ATTEMPTS,
  ocrTaskFailureReason,
  requiresManualReview,
} from './ocr'

/** 按置信度列表造一份契约形状的 OCR 结果 */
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

/** 按状态造一份契约形状的任务结果 */
function makeTask(
  status: CertificateOcrTask['status'],
  result?: CertificateOcrResult,
  overrides: Partial<CertificateOcrTask> = {},
): CertificateOcrTask {
  return {
    taskId: 'task_2026110000000000000000001',
    type: 'OCR',
    status,
    createdAt: '2026-11-23T10:00:00Z',
    ...(result === undefined ? {} : { result }),
    ...overrides,
  }
}

describe('OCR 轮询与阈值常量(design.md D7 裁决)', () => {
  it('阈值 0.8、间隔 2s、上限 15 次都是具名常量(hook 与测试引用同一份,不硬编码)', () => {
    expect(LOW_CONFIDENCE_THRESHOLD).toBe(0.8)
    expect(OCR_POLL_INTERVAL_MS).toBe(2_000)
    expect(OCR_POLL_MAX_ATTEMPTS).toBe(15)
    // 15 × 2s ≈ 30s 判超时
    expect(OCR_POLL_INTERVAL_MS * OCR_POLL_MAX_ATTEMPTS).toBe(30_000)
  })

  it('阈值边界:低于 0.8 为低置信,恰好 0.8 与更高值不算低置信', () => {
    expect(isLowConfidence(0.799)).toBe(true)
    expect(isLowConfidence(0)).toBe(true)
    expect(isLowConfidence(LOW_CONFIDENCE_THRESHOLD)).toBe(false)
    expect(isLowConfidence(0.81)).toBe(false)
    expect(isLowConfidence(1)).toBe(false)
  })

  it('置信度展示保留一位小数:0.799 不显示成看起来达标的 80%', () => {
    expect(formatConfidence(0.799)).toBe('79.9%')
    expect(formatConfidence(0.62)).toBe('62.0%')
    expect(formatConfidence(0.98)).toBe('98.0%')
  })
})

describe('requiresManualReview · 低置信提示复核(任务 3.2)', () => {
  it('任一字段低于阈值即需人工复核:即使服务端 needsManualReview 为 false 也不自动判通过', () => {
    const task = makeTask('SUCCEEDED', makeResult([0.98, 0.62], { needsManualReview: false }))

    expect(requiresManualReview(task)).toBe(true)
    expect(lowConfidenceFields(asOcrResult(task)).map((field) => field.fieldName)).toEqual(['字段2'])
  })

  it('全部字段达标且服务端未标记时无需人工复核(边界 0.8 视为达标)', () => {
    const task = makeTask('SUCCEEDED', makeResult([0.98, LOW_CONFIDENCE_THRESHOLD]))

    expect(requiresManualReview(task)).toBe(false)
    expect(lowConfidenceFields(asOcrResult(task))).toEqual([])
  })

  it('服务端显式标记 / 转人工状态 / 终态无结果都需人工复核', () => {
    expect(
      requiresManualReview(makeTask('SUCCEEDED', makeResult([0.99], { needsManualReview: true }))),
    ).toBe(true)
    expect(requiresManualReview(makeTask('MANUAL_REVIEW', makeResult([0.99])))).toBe(true)
    expect(requiresManualReview(makeTask('SUCCEEDED', undefined))).toBe(true)
  })

  it('PROCESSING / FAILED 不是「需复核」而是未完成 / 失败,由调用方按状态分支', () => {
    expect(requiresManualReview(makeTask('PROCESSING', undefined))).toBe(false)
    expect(requiresManualReview(makeTask('FAILED', undefined, { errorCode: '4003' }))).toBe(false)
  })
})

describe('结果与失败原因的收窄', () => {
  it('asOcrResult 只接受 OCR 任务结果:非 OCR 类型一律不收窄', () => {
    const result = makeResult([0.99])
    expect(asOcrResult(makeTask('SUCCEEDED', result))).toBe(result)
    // 契约联合里的其它任务类型:type 不是 OCR 时不按 OCR 结果解释
    expect(asOcrResult({ ...makeTask('SUCCEEDED', result), type: 'VISION_REVIEW' })).toBeUndefined()
    expect(asOcrResult(makeTask('PROCESSING', undefined))).toBeUndefined()
  })

  it('失败原因只机械拼接契约错误码,不自拟业务解释', () => {
    expect(ocrTaskFailureReason(makeTask('FAILED', undefined, { errorCode: '4003' }))).toBe(
      'OCR 任务失败(错误码 4003)',
    )
    expect(ocrTaskFailureReason(makeTask('FAILED', undefined))).toBe('OCR 任务失败(未返回错误码)')
  })
})