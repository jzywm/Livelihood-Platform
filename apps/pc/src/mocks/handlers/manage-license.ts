/**
 * 经营端「证照上传 / OCR 预审」(M-04)的开发态假数据(openspec 变更 add-manage-backoffice-pages ·
 * 任务 3.1;父 agent 裁决「AI-1/AI-3 的开发态假数据,导出 handler 数组即可」)。
 *
 * 只覆盖两个端点,形状逐字对齐契约(`services/aicore/docs/openapi.yaml`):
 * - `POST /aicore/ocr`(AI-1):受理即返回 `{ taskId, status: 'PROCESSING' }`;
 * - `GET /aicore/tasks/{taskId}`(AI-3):本 handler 让任务在第 2 次查询时进入终态,
 *   开发态能看到 2s 固定间隔的真实轮询,而不是一次就完成。
 *
 * 开发态场景开关(仅本文件使用,写 `localStorage['msw.license.ocr']`):
 * - 缺省 / `low-confidence`:第 4 个字段置信度 0.62(低于 0.8)+ `needsManualReview: true`,
 *   用于人工验收「需人工复核且不显示已通过」;
 * - `passed`:全部字段置信度 ≥ 0.9 且 `needsManualReview: false`,用于对照「已通过」分支;
 * - `failed`:任务终态 `FAILED`(`errorCode: '4003'`),用于验收失败态与重试入口。
 * 场景值非法时回落到 `low-confidence`,不抛错。
 *
 * 与既有联调通道的关系:本数组**未**注册进 `mocks/handlers/index.ts`(该文件不在本组写域,
 * aicore 也不在兜底 9 前缀内),故开发态目前仍直连网关;登记与在 `browser.ts` 装配由后续
 * 收口任务处理(记入交付 NEEDS)。
 *
 * 契约状态码说明:`POST /aicore/ocr` 成功码是 **202**,而 `mocks/envelope.ts` 的 `ok()` 固定
 * 200(信封体结构一致,传输层按 2xx 均接受)。本文件不为此另造信封,偏差记入交付说明。
 */
import { http } from 'msw'
import type { aicore } from '@minsheng/api-client'
import type { aicore as aicoreSchemas } from '@minsheng/api-client/src/generated'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import type { MockData } from '../types'

type Paths = aicore.ContractPaths
type TaskResult = MockData<Paths, '/aicore/tasks/{taskId}', 'get'>
type OcrResult = aicoreSchemas.components['schemas']['OcrResult']
type TaskAccepted = aicoreSchemas.components['schemas']['TaskAccepted']

/** 开发态场景取值(见文件头) */
type LicenseOcrScenario = 'low-confidence' | 'passed' | 'failed'

const SCENARIO_STORAGE_KEY = 'msw.license.ocr'

/** 第几次查询进入终态:2 次 = 开发态至少经历一次「识别中」 */
const POLLS_BEFORE_DONE = 2

/** taskId → 已查询次数(仅开发态进程内有效) */
const pollCounts = new Map<string, number>()

let taskSequence = 0

/**
 * 生成契约形态的任务号:`task_` + 创建月 `YYYYMM` + 21 位十六进制,总长恒 32。
 * 开发态用递增序号填后 21 位,便于在日志里一眼区分不同任务。
 */
function nextTaskId(): string {
  taskSequence += 1
  return `task_202611${taskSequence.toString(16).padStart(21, '0')}`
}

function readScenario(): LicenseOcrScenario {
  try {
    const stored = window.localStorage.getItem(SCENARIO_STORAGE_KEY)
    if (stored === 'passed' || stored === 'failed') return stored
  } catch {
    // 存储不可用(隐私模式)时按缺省场景,不让假数据开关影响页面
  }
  return 'low-confidence'
}

/** 低置信样例:第 4 个字段低于阈值,服务端也显式标记需人工复核 */
const LOW_CONFIDENCE_RESULT: OcrResult = {
  fields: [
    { fieldName: '统一社会信用代码', value: '911301********1234', confidence: 0.98 },
    { fieldName: '商户名称', value: '张*农资', confidence: 0.96 },
    { fieldName: '法定代表人', value: '张*', confidence: 0.62 },
    { fieldName: '有效期至', value: '2026-12-31', confidence: 0.88 },
  ],
  matchResult: {
    validity: 'EXPIRING',
    categoryMatch: true,
    summary: '证照在有效期内，经营范围与申报类目一致',
    suggestions: ['有效期不足 90 天，请提醒商户续期'],
  },
  needsManualReview: true,
}

/** 全字段达标样例:用于对照「已通过」分支 */
const PASSED_RESULT: OcrResult = {
  fields: [
    { fieldName: '统一社会信用代码', value: '911301********1234', confidence: 0.98 },
    { fieldName: '商户名称', value: '张*农资', confidence: 0.96 },
    { fieldName: '法定代表人', value: '张*', confidence: 0.94 },
    { fieldName: '有效期至', value: '2027-12-31', confidence: 0.99 },
  ],
  matchResult: {
    validity: 'VALID',
    categoryMatch: true,
    summary: '证照在有效期内，经营范围与申报类目一致',
  },
  needsManualReview: false,
}

function processingTask(taskId: string): TaskResult {
  return {
    taskId,
    type: 'OCR',
    status: 'PROCESSING',
    progress: 50,
    createdAt: new Date().toISOString(),
  }
}

function succeededTask(taskId: string, scenario: LicenseOcrScenario): TaskResult {
  return {
    taskId,
    type: 'OCR',
    status: 'SUCCEEDED',
    progress: 100,
    // `passed` 场景给全达标结果;其余(缺省低置信)走人工复核样例
    result: scenario === 'passed' ? PASSED_RESULT : LOW_CONFIDENCE_RESULT,
    createdAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
  }
}

function failedTask(taskId: string): TaskResult {
  return {
    taskId,
    type: 'OCR',
    status: 'FAILED',
    // 契约 4003:通道失败已转人工(生成物 TaskResult.errorCode 的取值之一)
    errorCode: '4003',
    createdAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
  }
}

export const manageLicenseHandlers = [
  // AI-1:提交证照 OCR 任务(异步受理)
  http.post(apiPattern('/aicore/ocr'), () => {
    const taskId = nextTaskId()
    pollCounts.set(taskId, 0)
    const accepted: TaskAccepted = { taskId, status: 'PROCESSING' }
    return ok(accepted)
  }),

  // AI-3:轮询任务结果;先 PROCESSING 一次,再按场景返回终态
  http.get(apiPattern('/aicore/tasks/:taskId'), ({ params }) => {
    const taskId = String(params.taskId)
    const polls = pollCounts.get(taskId)
    if (polls === undefined) return fail(3006, '任务不存在')

    const nextPolls = polls + 1
    pollCounts.set(taskId, nextPolls)
    if (nextPolls < POLLS_BEFORE_DONE) return ok(processingTask(taskId))

    const scenario = readScenario()
    return ok(scenario === 'failed' ? failedTask(taskId) : succeededTask(taskId, scenario))
  }),
]

export default manageLicenseHandlers