/**
 * 经营端「证照上传与 OCR 结果」数据注入模块(openspec 变更 add-manage-backoffice-pages ·
 * 任务 1.2;spec Requirement「证照上传与 OCR 结果」、design.md D2 / D5)。
 *
 * 取数只经端点函数,页面不直连 `request()`(D2):
 * - 当前证照状态:`cred.getMerchants`(CRED-5 一店一档的 `archive.license`,与档案页共用缓存);
 * - 提交 OCR:`aicore.createOcr`(AI-1,异步受理,返回 `taskId`);
 * - 轮询结果:`aicore.getTasks`(AI-3,统一异步任务入口,`result` 为 `OcrResult`);
 * - 人工纠错:`aicore.createOcrTasksCorrections`(字段级纠错,支持低置信结果复核)。
 *
 * 设计 D5 的「创建任务 → 轮询结果」:本模块给提交与查询两个原语,并给出
 * `isOcrTaskTerminal` 作为轮询终止判据;轮询间隔与上限次数文档未定
 * (design 只说「固定间隔 + 上限次数 + 超时后停止」),故 `useOcrTask` 只**透传**
 * 调用方给出的 `refetchInterval`,不自行写死数值(记入交付 NEEDS,由 3.x 组按裁决实现)。
 *
 * 契约缺口(记入 NEEDS):
 * - 仓内没有 OSS 直传签名端点,`OcrRequest.imageKey` 只能由页面先完成 OSS 直传后回填;
 *   本模块不伪造上传接口。
 * - 「低置信」阈值文档未定:契约只给每字段 `confidence`(0~1)与服务端汇总
 *   `needsManualReview`,阈值由父 agent 裁决后由 3.x 组实现,本模块不自行设阈值。
 * - `aicore` 不在联调通道的 9 个 mock 服务内(`apps/pc/src/mocks/handlers/index.ts`),
 *   开发态该请求会直连网关(aicore 已有后端实现),缺环境时表现为错误态。
 *
 * 签名约定(六个经营端数据模块一致):
 * - 读:`useXxx(...)` → `UseApiQueryResult<T>`;
 * - 写:`submitXxx(..., ...)`,需要幂等键时把 `intentKey` 原样透传(本服务契约未声明
 *   `Idempotency-Key` 的写操作不强行造键)。
 */
import { cred as credApi, aicore as aicoreApi } from '@minsheng/api-client'
import type { aicore, cred } from '@minsheng/api-client/src/generated'
import { queryKeys, useApiQuery, withQueryParams } from '../../../query'
import type { UseApiQueryResult } from '../../../query'

/** 一店一档聚合:证照页面展示当前证照状态的数据来源(与档案页同一份缓存) */
export type CertificateArchive = cred.components['schemas']['MerchantDetail']

/** 提交 OCR 的请求体(证照图像 OSS 对象键 + 证照类型 + 场景) */
export type CertificateOcrRequest = aicore.components['schemas']['OcrRequest']

/** OCR 受理结果(AI-1 返回 202 + `taskId`,前端据此轮询 AI-3) */
export type CertificateOcrAccepted = Awaited<ReturnType<typeof aicoreApi.createOcr>>

/** 异步任务结果(OCR / 视觉审核等共用;`result` 按 `type` 收窄) */
export type CertificateOcrTask = aicore.components['schemas']['TaskResult']

/** OCR 识别结果(结构化字段 + 匹配结论 + 是否需人工复核) */
export type CertificateOcrResult = aicore.components['schemas']['OcrResult']

/** 单字段识别结果(字段名 / 脱敏值 / 单字段置信度) */
export type CertificateOcrField = aicore.components['schemas']['OcrField']

/** 人工纠错请求体(一行一字段;未改动字段不提交) */
export type CertificateOcrCorrection = aicore.components['schemas']['CorrectionRequest']

/** 人工纠错结果 */
export type CertificateOcrCorrectionResult = Awaited<
  ReturnType<typeof aicoreApi.createOcrTasksCorrections>
>

/** 证照档案查询键:一店一档键根 + `merchantId`(与档案页共用缓存,不另造键) */
export const certificateArchiveKey = (merchantId: string) =>
  withQueryParams(queryKeys.cred.getMerchants, { merchantId })

/**
 * 异步任务查询键:`queryKeys` 已登记 `aicore.getTasks`,把 `taskId` 并进键尾,
 * 不同任务各自缓存,任务重试时用同一键重新取数即可。
 */
export const ocrTaskKey = (taskId: string) =>
  withQueryParams(queryKeys.aicore.getTasks, { taskId })

/** 证照档案查询的可选项(空判定交给调用方:契约 `archive` / `license` 都是可选字段) */
export interface CertificateArchiveQueryOptions {
  /**
   * 成功态判空的谓词:该商户尚无档案或尚无证照时落「空」态,不把空对象当成功渲染。
   * 由页面给出业务判据,数据层不自拟「空」的含义。
   */
  readonly isEmpty?: (detail: CertificateArchive) => boolean
}

/** 证照档案查询;`merchantId` 为空时不发请求 */
export function useCertificateArchive(
  merchantId: string,
  options: CertificateArchiveQueryOptions = {},
): UseApiQueryResult<CertificateArchive> {
  return useApiQuery<CertificateArchive>({
    queryKey: certificateArchiveKey(merchantId),
    query: () => credApi.getMerchants(merchantId),
    enabled: merchantId !== '',
    ...(options.isEmpty === undefined ? {} : { isEmpty: options.isEmpty }),
  })
}

/**
 * 提交证照 OCR 核验任务(AI-1):成功即拿到 `taskId`,结果要再经 `useOcrTask` 轮询。
 * 重复提交会产生新任务(契约未声明 `Idempotency-Key`),页面应在响应返回前禁用提交入口。
 */
export function submitCertificateOcr(
  body: CertificateOcrRequest,
): Promise<CertificateOcrAccepted> {
  return aicoreApi.createOcr(body)
}

/** 查询 OCR 任务结果(AI-3):一次取数,不含轮询策略(原因见文件头) */
export function fetchOcrTask(taskId: string): Promise<CertificateOcrTask> {
  return aicoreApi.getTasks(taskId)
}

/** OCR 任务轮询的调用参数:间隔与上限由调用方(3.x 组)按父 agent 裁决给出 */
export interface OcrTaskQueryOptions {
  /** false 时不发请求(如尚未拿到 `taskId`) */
  readonly enabled?: boolean
  /**
   * 轮询间隔(毫秒);`false` 表示不轮询。
   * 缺省不发轮询:间隔数值文档未定,本骨架不写死(见文件头)。
   */
  readonly refetchInterval?: number | false
}

/**
 * OCR 任务查询(轮询原语)。
 *
 * - 查询键按 `taskId` 分开,轮询取的是同一份缓存的最新值;
 * - `refetchInterval` 原样交给查询层,本模块不内置间隔与次数;
 * - 终止判据不在查询层:调用方用 `isOcrTaskTerminal` 判断后把 `refetchInterval` 置 `false`。
 */
export function useOcrTask(
  taskId: string,
  options: OcrTaskQueryOptions = {},
): UseApiQueryResult<CertificateOcrTask> {
  const { enabled = true, refetchInterval } = options

  return useApiQuery<CertificateOcrTask>({
    queryKey: ocrTaskKey(taskId),
    query: () => fetchOcrTask(taskId),
    enabled: enabled && taskId !== '',
    ...(refetchInterval === undefined ? {} : { refetchInterval }),
  })
}

/**
 * 任务是否已到终态(成功 / 失败 / 转人工):到终态后调用方 MUST 停止轮询(design.md D5)。
 * 契约 `TaskStatus` 四值里只有 `PROCESSING` 仍需轮询。
 */
export function isOcrTaskTerminal(task: CertificateOcrTask): boolean {
  return task.status !== 'PROCESSING'
}

/**
 * 提交字段级人工复核纠错(AI-1 的配套接口)。
 * `taskId` 来自 OCR 受理结果;未改动字段不提交(服务端要求一行一字段、空提交报错)。
 */
export function submitOcrCorrections(
  taskId: string,
  body: CertificateOcrCorrection,
): Promise<CertificateOcrCorrectionResult> {
  return aicoreApi.createOcrTasksCorrections(taskId, body)
}

export default useOcrTask