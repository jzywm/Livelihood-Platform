/**
 * P-08 证照上传页的状态机(任务 2.9;R8:逻辑在 `.ts`,`.vue` 只装配)。
 *
 * 流程(契约出处 `services/aicore/docs/openapi.yaml`):
 * 1. `submit()` 调 `POST /aicore/ocr` 拿 `taskId`(口径 P-03:202 为权威成功码,容忍 200,
 *    两者都由统一请求层按 2xx 接受);
 * 2. 每 `OCR_POLL_INTERVAL_MS` 调一次 `GET /aicore/tasks/{taskId}`,累计 `attempts`;
 * 3. 到终态(`SUCCEEDED` / `FAILED` / `MANUAL_REVIEW`)**立即清掉定时器**,不再查询;
 *    连续 `PROCESSING` 满 `OCR_POLL_MAX_ATTEMPTS` 次后判超时并停止(不无限轮询);
 * 4. 页面隐藏 / 卸载(`onHide` / `onUnload`)也清定时器:隐藏期间不再排新查询
 *    (提交在途返回时同样不排),回前台(`onShow`)仅在仍处于轮询 / 提交在途时恢复;
 *    卸载后任何在途结果都不再写回,也不会再发请求。
 *
 * 定时器口径:全局只用 `setTimeout` 逐次排期,**同一时刻至多一个定时器**
 * (`timer` 非空时先清再排),因此终态 / 隐藏 / 卸载后的「定时器数量 = 0」可被单测直接断言。
 *
 * 轮询间隔与上限的依据:小程序侧契约与 design 未给数值,沿用 PC 端同一产品流程
 * (`add-manage-backoffice-pages` design D7)的裁决值——固定 2s、上限 15 次(约 30s 判超时);
 * 该数值属页面节奏、不是契约字段,已记入交付 NEEDS 待统一。
 *
 * AI 红线(R-05/C8):本状态机**不会**自动采纳、也不会自动提交纠错。
 * 终态只产出「建议处理态」;`adopt()` / `confirm()` 只改本地画面状态(无契约采纳端点),
 * `submitCorrections()` 只由人点击且只提交被改动过的字段。
 */

import { computed, reactive, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { describeRequestError } from '../../../request'
import {
  DEFAULT_DOC_TYPE,
  OCR_SCENE,
  fetchOcrTask,
  pickCertificateImage,
  submitOcrCorrections,
  submitOcrTask,
  asOcrResult,
} from './ocr-data'
import type {
  OcrCorrectionRequest,
  OcrDataDeps,
  OcrDocType,
  OcrPickedImage,
  OcrRequestFn,
  OcrTask,
} from './ocr-data'
import {
  OCR_POLL_INTERVAL_MS,
  OCR_POLL_MAX_ATTEMPTS,
  buildOcrResultViewModel,
  isTerminalStatus,
  ocrTaskFailureMessage,
} from './ocr'
import type { OcrHandling, OcrResultViewModel, OcrTier } from './ocr'

/** 页面阶段:idle → submitting → polling →(ready | failed | timeout) */
export type OcrPhase = 'idle' | 'submitting' | 'polling' | 'ready' | 'failed' | 'timeout'

/** 四态容器的状态名(与 `DataState.vue` 的 `DataStateName` 同值;本页不用空态) */
export type OcrDataState = 'loading' | 'ready' | 'error' | 'forbidden'

/** 错误态只区分「网络」与「服务」两类文案(与 `DataState` 的 `errorKind` 同值) */
export type OcrErrorKind = 'network' | 'service'

/** 一次失败落到页面上的三件事 */
export interface OcrFailureView {
  readonly state: 'error' | 'forbidden'
  readonly errorKind: OcrErrorKind
  readonly message: string
}

/**
 * 异常 → 失败视图。文案一律取 `describeRequestError`(未认证 / 限流 / 服务端信封 message 同源),
 * 403 走无权限态,其余按网络 / 服务两档落错误态。
 */
export const toFailureView = (error: unknown): OcrFailureView => {
  const copy = describeRequestError(error)
  if (copy.kind === 'forbidden') {
    return { state: 'forbidden', errorKind: 'service', message: copy.message }
  }
  const errorKind: OcrErrorKind =
    copy.kind === 'network' || copy.kind === 'timeout' ? 'network' : 'service'
  return { state: 'error', errorKind, message: copy.message }
}

/** 页面装配依赖(单测注入假请求 / 假图片选择,生产走统一请求层与 `uni.chooseImage`) */
export interface OcrControllerOptions {
  readonly request?: OcrRequestFn
  readonly pickImage?: () => Promise<OcrPickedImage | null>
}

/** 状态机对外形状:逻辑层持 ref,页面解构后交给模板自动解包 */
export interface OcrController {
  readonly phase: Ref<OcrPhase>
  readonly dataState: ComputedRef<OcrDataState>
  readonly docType: Ref<OcrDocType>
  readonly imageName: ComputedRef<string>
  readonly canSubmit: ComputedRef<boolean>
  readonly uploadHint: ComputedRef<string>
  readonly attempts: Ref<number>
  readonly progress: Ref<number>
  readonly resultView: ComputedRef<OcrResultViewModel | null>
  readonly tier: ComputedRef<OcrTier | null>
  readonly handling: Ref<OcrHandling>
  readonly correctionDraft: Record<string, string>
  readonly correctionMessage: Ref<string>
  readonly correctionSubmitting: Ref<boolean>
  readonly errorKind: ComputedRef<OcrErrorKind>
  readonly permissionReason: ComputedRef<string>
  readonly failureMessage: ComputedRef<string>
  readonly selectDocType: (type: OcrDocType) => void
  readonly chooseImage: () => Promise<void>
  readonly submit: () => Promise<void>
  readonly retry: () => Promise<void>
  readonly adopt: () => void
  readonly confirm: () => void
  readonly updateCorrection: (fieldName: string, value: string) => void
  readonly submitCorrections: () => Promise<void>
  readonly onHide: () => void
  readonly onShow: () => void
  readonly onUnload: () => void
}

/** 清空纠错草稿(重开一单时不能让上一单的编辑残留) */
const resetCorrectionDraft = (draft: Record<string, string>): void => {
  for (const key of Object.keys(draft)) delete draft[key]
}

export const createOcrController = (options: OcrControllerOptions = {}): OcrController => {
  const deps: OcrDataDeps = options.request === undefined ? {} : { request: options.request }
  const pickImage = options.pickImage ?? pickCertificateImage

  const phase = ref<OcrPhase>('idle')
  const docType = ref<OcrDocType>(DEFAULT_DOC_TYPE)
  const picked = ref<OcrPickedImage | null>(null)
  const taskId = ref<string | null>(null)
  const task = ref<OcrTask | null>(null)
  const attempts = ref(0)
  const progress = ref(0)
  const failure = ref<OcrFailureView | null>(null)
  const handling = ref<OcrHandling>('pending')
  const correctionDraft = reactive<Record<string, string>>({})
  const correctionMessage = ref('')
  const correctionSubmitting = ref(false)

  /** 同一时刻至多一个轮询定时器;非空即表示「下一次查询已排期」 */
  let timer: ReturnType<typeof setTimeout> | null = null
  /** 流程代次:新提交 / 卸载后,在途结果一律丢弃 */
  let runId = 0
  /** 页面隐藏导致的暂停(仅恢复仍处于轮询 / 在途提交的流程) */
  let paused = false
  /** 页面当前是否隐藏:隐藏期间即使提交在途返回，也不排下一次查询 */
  let hidden = false
  /** 页面已卸载:不再排期、不再写状态 */
  let destroyed = false

  const clearTimer = (): void => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  const resultView = computed<OcrResultViewModel | null>(() =>
    task.value === null ? null : buildOcrResultViewModel(task.value),
  )
  const tier = computed<OcrTier | null>(() => resultView.value?.tier ?? null)

  /** 终态任务 → 页面态:成功 / 转人工落「结果」,失败落「错误」 */
  const applyTask = (next: OcrTask): void => {
    task.value = next
    progress.value = next.progress ?? progress.value

    if (!isTerminalStatus(next.status)) {
      // 连续非终态:满上限即判超时并停止,绝不无限轮询
      if (attempts.value >= OCR_POLL_MAX_ATTEMPTS) {
        clearTimer()
        phase.value = 'timeout'
        failure.value = {
          state: 'error',
          errorKind: 'service',
          message: `已查询 ${OCR_POLL_MAX_ATTEMPTS} 次仍未拿到终态，任务可能仍在处理，请稍后重试`,
        }
      }
      return
    }

    clearTimer()
    if (next.status === 'FAILED') {
      phase.value = 'failed'
      failure.value = {
        state: 'error',
        errorKind: 'service',
        message: ocrTaskFailureMessage(next),
      }
      return
    }

    // SUCCEEDED / MANUAL_REVIEW:终态即停,结果交渲染层按三档处理态呈现
    phase.value = 'ready'
    failure.value = null
    handling.value = 'pending'
    correctionMessage.value = ''
    resetCorrectionDraft(correctionDraft)
    for (const field of asOcrResult(next)?.fields ?? []) {
      correctionDraft[field.fieldName] = field.value
    }
  }

  /** 只有仍在轮询、页面可见且未卸载时才再排一次;终态 / 超时 / 失败都不会走到这里 */
  const schedulePoll = (): void => {
    clearTimer()
    if (destroyed || hidden || phase.value !== 'polling' || taskId.value === null) return
    const run = runId
    timer = setTimeout(() => {
      timer = null
      void pollOnce(run)
    }, OCR_POLL_INTERVAL_MS)
  }

  const pollOnce = async (run: number): Promise<void> => {
    const id = taskId.value
    if (id === null || destroyed || run !== runId) return
    try {
      const next = await fetchOcrTask(id, deps)
      if (destroyed || run !== runId) return
      attempts.value += 1
      applyTask(next)
      if (phase.value === 'polling') schedulePoll()
    } catch (error) {
      if (destroyed || run !== runId) return
      clearTimer()
      phase.value = 'failed'
      failure.value = toFailureView(error)
    }
  }

  const submit = async (): Promise<void> => {
    if (destroyed || phase.value === 'submitting' || phase.value === 'polling') return
    const image = picked.value
    if (image === null) return

    runId += 1
    const run = runId
    paused = false
    phase.value = 'submitting'
    failure.value = null
    task.value = null
    taskId.value = null
    attempts.value = 0
    progress.value = 0
    handling.value = 'pending'
    correctionMessage.value = ''
    resetCorrectionDraft(correctionDraft)

    try {
      const accepted = await submitOcrTask(
        { imageKey: image.imageKey, docType: docType.value, scene: OCR_SCENE },
        deps,
      )
      if (destroyed || run !== runId) return
      taskId.value = accepted.taskId
      phase.value = 'polling'
      schedulePoll()
    } catch (error) {
      if (destroyed || run !== runId) return
      clearTimer()
      phase.value = 'failed'
      failure.value = toFailureView(error)
    }
  }

  /** 超时 / 查询失败:同一任务重新开一轮查询;提交失败:用当前选择重新提交 */
  const retry = async (): Promise<void> => {
    if (destroyed || phase.value === 'submitting' || phase.value === 'polling') return
    failure.value = null
    if (taskId.value !== null) {
      paused = false
      attempts.value = 0
      phase.value = 'polling'
      schedulePoll()
      return
    }
    await submit()
  }

  const chooseImage = async (): Promise<void> => {
    if (destroyed) return
    try {
      const image = await pickImage()
      if (destroyed || image === null) return
      picked.value = image
    } catch {
      // 用户取消 / 运行时不支持选择图片:保持原选择,不伪造对象键
    }
  }

  const selectDocType = (type: OcrDocType): void => {
    if (destroyed) return
    docType.value = type
  }

  /** 高置信「可直接采纳」:只是记录人的决定,不发任何请求(契约无采纳写入口) */
  const adopt = (): void => {
    if (destroyed || phase.value !== 'ready' || tier.value !== 'direct') return
    if (handling.value !== 'pending') return
    handling.value = 'adopted'
  }

  /** 中置信「需确认」:同上,仅记录人工确认动作 */
  const confirm = (): void => {
    if (destroyed || phase.value !== 'ready' || tier.value !== 'confirm') return
    if (handling.value !== 'pending') return
    handling.value = 'confirmed'
  }

  const updateCorrection = (fieldName: string, value: string): void => {
    if (destroyed) return
    correctionDraft[fieldName] = value
  }

  /**
   * 低置信「需纠错」:只提交人改动过的字段(契约:未改动字段不提交,空提交无纠错语义)。
   * 没有任何改动时不发请求,只给一句提示。
   */
  const submitCorrections = async (): Promise<void> => {
    if (destroyed || phase.value !== 'ready' || correctionSubmitting.value) return
    const id = taskId.value
    if (id === null) return
    const result = task.value === null ? undefined : asOcrResult(task.value)
    if (result === undefined) return

    const fields: OcrCorrectionRequest['fields'] = []
    for (const field of result.fields) {
      const humanValue = correctionDraft[field.fieldName] ?? field.value
      if (humanValue !== field.value) fields.push({ fieldName: field.fieldName, humanValue })
    }
    if (fields.length === 0) {
      correctionMessage.value = '没有改动的字段，无需提交'
      return
    }

    correctionSubmitting.value = true
    correctionMessage.value = ''
    try {
      await submitOcrCorrections(id, fields, deps)
      if (destroyed) return
      handling.value = 'corrected'
      correctionMessage.value = '已提交纠错，等待平台复核'
    } catch (error) {
      if (destroyed) return
      correctionMessage.value = describeRequestError(error).message
    } finally {
      correctionSubmitting.value = false
    }
  }

  /** 页面隐藏:先停定时器(不把隐藏页留在网络上);轮询中或提交在途都标记暂停,供 onShow 恢复 */
  const onHide = (): void => {
    hidden = true
    if (phase.value === 'polling' || phase.value === 'submitting') paused = true
    clearTimer()
  }

  /** 页面回到前台:只恢复「隐藏时仍在轮询 / 提交在途」的流程,终态 / 失败 / 空闲一律不重发 */
  const onShow = (): void => {
    hidden = false
    if (destroyed || !paused) return
    paused = false
    if (phase.value === 'polling' && taskId.value !== null) schedulePoll()
  }

  /** 页面卸载:清定时器并让在途结果失效,此后不再有状态查询请求 */
  const onUnload = (): void => {
    destroyed = true
    paused = false
    hidden = false
    runId += 1
    clearTimer()
  }

  const dataState = computed<OcrDataState>(() => {
    if (phase.value === 'submitting') return 'loading'
    if (phase.value === 'failed' || phase.value === 'timeout') {
      return failure.value?.state === 'forbidden' ? 'forbidden' : 'error'
    }
    return 'ready'
  })

  const canSubmit = computed(
    () =>
      picked.value !== null &&
      phase.value !== 'submitting' &&
      phase.value !== 'polling' &&
      !destroyed,
  )

  const uploadHint = computed(() => {
    switch (phase.value) {
      case 'submitting':
        return '正在提交 OCR 任务…'
      case 'polling':
        return `正在识别证照，已查询 ${attempts.value} 次（到终态自动停止）`
      case 'ready':
        return '识别完成：处理动作由你确认后生效'
      case 'timeout':
        return '查询已达上限，可稍后对同一任务重试'
      case 'failed':
        return '本次流程已停止，可重试'
      default:
        return picked.value === null ? '先选择一张证照图片' : '确认证照类型后提交'
    }
  })

  return {
    phase,
    dataState,
    docType,
    imageName: computed(() => picked.value?.fileName ?? ''),
    canSubmit,
    uploadHint,
    attempts,
    progress,
    resultView,
    tier,
    handling,
    correctionDraft,
    correctionMessage,
    correctionSubmitting,
    errorKind: computed(() => failure.value?.errorKind ?? 'service'),
    permissionReason: computed(() =>
      failure.value?.state === 'forbidden' ? failure.value.message : '',
    ),
    failureMessage: computed(() => failure.value?.message ?? ''),
    selectDocType,
    chooseImage,
    submit,
    retry,
    adopt,
    confirm,
    updateCorrection,
    submitCorrections,
    onHide,
    onShow,
    onUnload,
  }
}
