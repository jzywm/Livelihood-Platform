/**
 * P-08 证照上传页纯逻辑单测(任务 2.9;R9/R11:未启动后端,用单测等价覆盖「点验」)。
 *
 * 覆盖:
 * 1. 三档置信度阈值(0.9 / 0.6 的边界含下界)与「取最严一档」;
 * 2. 契约 `TaskStatus` 的终态判定(SUCCEEDED / FAILED / MANUAL_REVIEW);
 * 3. 由 `TaskResult` 构造三档处理态视图(0.95 / 0.75 / 0.4 的文案与动作);
 * 4. 无字段 / `needsManualReview` / 任务失败原因等边界。
 */

import { describe, expect, it } from 'vitest'
import {
  CONFIDENCE_CONFIRM_MIN,
  CONFIDENCE_DIRECT_MIN,
  OCR_TIER_COPY,
  buildOcrResultViewModel,
  classifyConfidence,
  formatConfidence,
  isTerminalStatus,
  minConfidence,
  ocrHandlingText,
  ocrTaskFailureMessage,
  resolveTier,
  widerTier,
} from './ocr'
import type { OcrField, OcrTask, OcrTaskStatus } from './ocr-data'

const TASK_ID = 'task_2026019f2e7c1a3b4d5e6f7a8b9'

const field = (fieldName: string, value: string, confidence: number): OcrField => ({
  fieldName,
  value,
  confidence,
})

const task = (
  status: OcrTaskStatus,
  fields: readonly OcrField[],
  extra: { readonly needsManualReview?: boolean; readonly errorCode?: OcrTask['errorCode'] } = {},
): OcrTask => {
  const base = {
    taskId: TASK_ID,
    type: 'OCR' as const,
    status,
    createdAt: '2026-01-15T10:30:00Z',
  }
  if (status === 'PROCESSING') return base
  return {
    ...base,
    finishedAt: '2026-01-15T10:30:05Z',
    result: {
      fields: [...fields],
      matchResult: {
        validity: 'VALID' as const,
        categoryMatch: true,
        summary: '证照在有效期内，经营范围与申报类目一致',
        suggestions: ['有效期不足 90 天，请人工核对'],
      },
      ...(extra.needsManualReview === undefined
        ? {}
        : { needsManualReview: extra.needsManualReview }),
    },
    ...(extra.errorCode === undefined ? {} : { errorCode: extra.errorCode }),
  }
}

describe('置信度三档阈值(契约未定义 OCR 阈值，按父裁决 0.9 / 0.6，待产品定档)', () => {
  it('0.95 / 0.75 / 0.4 分别落 可直接采纳 / 需确认 / 需纠错', () => {
    expect(classifyConfidence(0.95)).toBe('direct')
    expect(classifyConfidence(0.75)).toBe('confirm')
    expect(classifyConfidence(0.4)).toBe('correct')
  })

  it('边界含下界:0.9 是可直接采纳,0.6 是需确认,再低一档进需纠错', () => {
    expect(CONFIDENCE_DIRECT_MIN).toBe(0.9)
    expect(CONFIDENCE_CONFIRM_MIN).toBe(0.6)
    expect(classifyConfidence(0.9)).toBe('direct')
    expect(classifyConfidence(0.8999)).toBe('confirm')
    expect(classifyConfidence(0.6)).toBe('confirm')
    expect(classifyConfidence(0.5999)).toBe('correct')
  })

  it('非有限数按最低档处理，不判「可直接采纳」', () => {
    expect(classifyConfidence(Number.NaN)).toBe('correct')
    expect(classifyConfidence(Number.POSITIVE_INFINITY)).toBe('correct')
  })

  it('三档文案与动作是三种不同处理态', () => {
    expect(OCR_TIER_COPY.direct.label).toBe('可直接采纳')
    expect(OCR_TIER_COPY.confirm.label).toBe('需确认')
    expect(OCR_TIER_COPY.correct.label).toBe('需纠错')
    expect(OCR_TIER_COPY.direct.action).not.toBe(OCR_TIER_COPY.confirm.action)
    expect(OCR_TIER_COPY.confirm.action).not.toBe(OCR_TIER_COPY.correct.action)
  })

  it('取更严的一档用于升档', () => {
    expect(widerTier('direct', 'confirm')).toBe('confirm')
    expect(widerTier('correct', 'confirm')).toBe('correct')
    expect(widerTier('direct', 'direct')).toBe('direct')
  })
})

describe('任务终态判定', () => {
  it('SUCCEEDED / FAILED / MANUAL_REVIEW 是终态，PROCESSING 不是', () => {
    expect(isTerminalStatus('SUCCEEDED')).toBe(true)
    expect(isTerminalStatus('FAILED')).toBe(true)
    expect(isTerminalStatus('MANUAL_REVIEW')).toBe(true)
    expect(isTerminalStatus('PROCESSING')).toBe(false)
  })
})

describe('整单处理态由最低字段置信度决定(AI 只标记不决策)', () => {
  it('一个低置信字段不会被其它高置信字段掩盖', () => {
    const fields = [field('名称', '民生甄选', 0.99), field('统一社会信用代码', '9113********', 0.4)]
    expect(minConfidence(fields)).toBe(0.4)
    expect(resolveTier(fields, false, 'SUCCEEDED')).toBe('correct')
  })

  it('needsManualReview=true 至少升到「需确认」', () => {
    const fields = [field('名称', '民生甄选', 0.95)]
    expect(resolveTier(fields, true, 'SUCCEEDED')).toBe('confirm')
  })

  it('MANUAL_REVIEW 直接「需纠错」，即使字段置信度很高', () => {
    const fields = [field('名称', '民生甄选', 0.99)]
    expect(resolveTier(fields, false, 'MANUAL_REVIEW')).toBe('correct')
  })

  it('没有字段时不判通过（需纠错）', () => {
    expect(minConfidence([])).toBeNull()
    expect(resolveTier([], false, 'SUCCEEDED')).toBe('correct')
  })
})

describe('结果视图模型', () => {
  it('0.95 → 可直接采纳 + 采纳结果动作', () => {
    const view = buildOcrResultViewModel(task('SUCCEEDED', [field('名称', '民生甄选', 0.95)]))
    expect(view.tier).toBe('direct')
    expect(view.tierLabel).toBe('可直接采纳')
    expect(view.actionLabel).toBe('采纳结果')
    expect(view.confidenceText).toBe('95.0%')
    expect(view.matchSummary).toContain('有效期')
    expect(view.suggestions).toHaveLength(1)
  })

  it('0.75 → 需确认 + 确认无误动作', () => {
    const view = buildOcrResultViewModel(task('SUCCEEDED', [field('名称', '民生甄选', 0.75)]))
    expect(view.tier).toBe('confirm')
    expect(view.tierLabel).toBe('需确认')
    expect(view.actionLabel).toBe('确认无误')
  })

  it('0.4 → 需纠错 + 提交纠错动作', () => {
    const view = buildOcrResultViewModel(task('MANUAL_REVIEW', [field('名称', '民生甄选', 0.4)]))
    expect(view.tier).toBe('correct')
    expect(view.tierLabel).toBe('需纠错')
    expect(view.actionLabel).toBe('提交纠错')
  })

  it('字段行带各自的档位与置信度文案', () => {
    const view = buildOcrResultViewModel(
      task('SUCCEEDED', [field('名称', '民生甄选', 0.95), field('有效期至', '2027-01-01', 0.75)]),
    )
    expect(view.fields.map((row) => row.tier)).toEqual(['direct', 'confirm'])
    expect(view.fields.map((row) => row.confidenceText)).toEqual(['95.0%', '75.0%'])
    // 整单取最严一档,不会因为有一个高置信字段就判可直接采纳
    expect(view.tier).toBe('confirm')
  })

  it('没有 OCR 结果 / 没有字段时落「需纠错」，展示占位符而不是空白成功态', () => {
    const taskWithoutResult: OcrTask = {
      taskId: TASK_ID,
      type: 'OCR',
      status: 'SUCCEEDED',
      createdAt: '2026-01-15T10:30:00Z',
    }
    const view = buildOcrResultViewModel(taskWithoutResult)
    expect(view.tier).toBe('correct')
    expect(view.confidenceText).toBe('—')
    expect(view.fields).toHaveLength(0)
    expect(view.matchSummary).toBe('')
    expect(view.suggestions).toEqual([])
  })

  it('置信度格式化保留一位小数，非法值显示占位符', () => {
    expect(formatConfidence(0.799)).toBe('79.9%')
    expect(formatConfidence(1)).toBe('100.0%')
    expect(formatConfidence(Number.NaN)).toBe('—')
  })
})

describe('失败与人工处理文案', () => {
  it('任务失败原因按契约 errorCode 机械拼接，不臆造业务解释', () => {
    expect(ocrTaskFailureMessage(task('FAILED', [], { errorCode: '4003' }))).toBe(
      'OCR 任务失败（错误码 4003）',
    )
    expect(ocrTaskFailureMessage(task('FAILED', []))).toBe('OCR 任务失败（服务端未返回错误码）')
  })

  it('人工处理态文案:未处理为空，三种处理各有说明', () => {
    expect(ocrHandlingText('pending')).toBe('')
    expect(ocrHandlingText('adopted')).toContain('已采纳')
    expect(ocrHandlingText('confirmed')).toContain('已确认')
    expect(ocrHandlingText('corrected')).toContain('已提交纠错')
  })
})
