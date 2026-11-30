/**
 * P-08 数据面单测(任务 2.9;R9:未启动后端,用注入式请求替身断言 path / method / body)。
 *
 * 覆盖:
 * 1. 对象键占位值的清洗(用户选择是不可信输入);
 * 2. 受理载荷 `taskId` 按契约 pattern 校验;
 * 3. 三个契约 path 与请求方法(提交 / 轮询 / 纠错);
 * 4. `TaskResult.result` 四类联合的 OCR 形状收窄。
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import type { RequestOptions } from '../../../request'
import {
  MAX_FILE_NAME_LENGTH,
  OCR_SUBMIT_PATH,
  TASK_ID_PATTERN,
  asOcrResult,
  certificateImageKey,
  fetchOcrTask,
  ocrCorrectionsPath,
  ocrTaskPath,
  pickCertificateImage,
  readAcceptedTaskId,
  sanitizeFileName,
  submitOcrCorrections,
  submitOcrTask,
} from './ocr-data'
import type { OcrRequestFn, OcrTask } from './ocr-data'

const TASK_ID = 'task_2026019f2e7c1a3b4d5e6f7a8b9'

interface RecordedCall {
  readonly path: string
  readonly options: RequestOptions | undefined
}

const createFakeRequest = (reply: unknown): { calls: RecordedCall[]; request: OcrRequestFn } => {
  const calls: RecordedCall[] = []
  const request = (async (path: string, options?: RequestOptions): Promise<unknown> => {
    calls.push({ path, options })
    return reply
  }) as unknown as OcrRequestFn
  return { calls, request }
}

describe('占位对象键(OSS 直传端点缺失，见文件头与 NEEDS)', () => {
  it('保留安全字符、去掉目录与前导点、非法字符替换为下划线', () => {
    expect(sanitizeFileName('营业执照.jpg')).toBe('____.jpg')
    expect(sanitizeFileName('../../etc/passwd')).toBe('passwd')
    expect(sanitizeFileName('C:\\tmp\\license 01.png')).toBe('license_01.png')
    expect(sanitizeFileName('..hidden')).toBe('hidden')
    expect(sanitizeFileName('foo..bar.jpg')).toBe('foo.bar.jpg')
  })

  it('空名回落固定名，长名截断且保留扩展名', () => {
    expect(sanitizeFileName('...')).toBe('image')
    expect(sanitizeFileName('')).toBe('image')
    const long = `${'a'.repeat(200)}.jpg`
    const sanitized = sanitizeFileName(long)
    expect(sanitized.length).toBeLessThanOrEqual(80)
    expect(sanitized.endsWith('.jpg')).toBe(true)
  })

  it('对象键带契约示例形状的前缀，且长度不超过上限', () => {
    expect(certificateImageKey('license.jpg')).toBe('cert/oss/license.jpg')
    const long = certificateImageKey(`${'b'.repeat(200)}.jpg`)
    expect(long.startsWith('cert/oss/')).toBe(true)
    // 前缀 `cert/oss/` 9 字符 + 清洗后文件名上限 80 字符
    expect(long.length).toBeLessThanOrEqual('cert/oss/'.length + MAX_FILE_NAME_LENGTH)
  })
})

describe('图片选择(uni.chooseImage 的装配点)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const stubChooseImage = (result: unknown | null): void => {
    vi.stubGlobal('uni', {
      chooseImage: (options: {
        success?: (value: unknown) => void
        fail?: () => void
      }): void => {
        if (result === null) options.fail?.()
        else options.success?.(result)
      },
    })
  }

  it('选择成功时回填清洗后的文件名与占位对象键', async () => {
    stubChooseImage({ tempFiles: [{ path: '/tmp/license.jpg', name: '营业执照.jpg' }] })

    await expect(pickCertificateImage()).resolves.toEqual({
      fileName: '____.jpg',
      imageKey: 'cert/oss/____.jpg',
    })
  })

  it('运行时不带 name 时回落到临时路径最后一段', async () => {
    stubChooseImage({ tempFiles: [{ path: '/tmp/abc.png' }] })

    await expect(pickCertificateImage()).resolves.toEqual({
      fileName: 'abc.png',
      imageKey: 'cert/oss/abc.png',
    })
  })

  it('没有临时文件时不伪造对象键，回落到固定名', async () => {
    stubChooseImage({ tempFiles: [] })

    await expect(pickCertificateImage()).resolves.toEqual({
      fileName: 'image',
      imageKey: 'cert/oss/image',
    })
  })

  it('用户取消选择返回 null，不当作错误', async () => {
    stubChooseImage(null)

    await expect(pickCertificateImage()).resolves.toBeNull()
  })
})

describe('受理载荷校验(口径 P-03:202 / 200 由统一请求层接受，本层只校验 taskId)', () => {
  it('合法 taskId 原样返回', () => {
    expect(TASK_ID_PATTERN.test(TASK_ID)).toBe(true)
    expect(readAcceptedTaskId({ taskId: TASK_ID, status: 'PROCESSING' })).toBe(TASK_ID)
  })

  it('缺任务号 / 形态不合法时抛 ApiError，文案可被 describeRequestError 直接使用', () => {
    for (const payload of [null, {}, { taskId: 'task_123' }, { taskId: 42 }]) {
      let error: unknown
      try {
        readAcceptedTaskId(payload)
      } catch (caught) {
        error = caught
      }
      expect(error).toBeInstanceOf(ApiError)
      expect((error as ApiError).message).toContain('任务号')
    }
  })
})

describe('三个契约请求(只经统一请求层，不自拼 URL)', () => {
  it('提交走 POST /aicore/ocr，body 即契约 OcrRequest', async () => {
    const fake = createFakeRequest({ taskId: TASK_ID, status: 'PROCESSING' })
    const accepted = await submitOcrTask(
      { imageKey: 'cert/oss/license.jpg', docType: 'BUSINESS_LICENSE', scene: 'MERCHANT_ONBOARDING' },
      { request: fake.request },
    )
    expect(accepted).toEqual({ taskId: TASK_ID })
    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]?.path).toBe(OCR_SUBMIT_PATH)
    expect(fake.calls[0]?.options?.method).toBe('POST')
    expect(fake.calls[0]?.options?.body).toEqual({
      imageKey: 'cert/oss/license.jpg',
      docType: 'BUSINESS_LICENSE',
      scene: 'MERCHANT_ONBOARDING',
    })
  })

  it('轮询走 GET /aicore/tasks/{taskId}', async () => {
    const fake = createFakeRequest({ taskId: TASK_ID, type: 'OCR', status: 'PROCESSING', createdAt: '' })
    await fetchOcrTask(TASK_ID, { request: fake.request })
    expect(fake.calls[0]?.path).toBe(ocrTaskPath(TASK_ID))
    expect(fake.calls[0]?.path).toBe(`/aicore/tasks/${TASK_ID}`)
    expect(fake.calls[0]?.options?.method).toBe('GET')
  })

  it('纠错走 POST /aicore/ocr/tasks/{taskId}/corrections，未改动字段不提交', async () => {
    const fake = createFakeRequest({ taskId: TASK_ID, corrections: [], correctedAt: '' })
    await submitOcrCorrections(TASK_ID, [{ fieldName: '名称', humanValue: '更正后的名称' }], {
      request: fake.request,
    })
    expect(fake.calls[0]?.path).toBe(ocrCorrectionsPath(TASK_ID))
    expect(fake.calls[0]?.path).toBe(`/aicore/ocr/tasks/${TASK_ID}/corrections`)
    expect(fake.calls[0]?.options?.body).toEqual({
      fields: [{ fieldName: '名称', humanValue: '更正后的名称' }],
    })
  })

  it('空纠错字段不发请求(契约:空提交无纠错语义)', async () => {
    const fake = createFakeRequest({})
    await expect(submitOcrCorrections(TASK_ID, [], { request: fake.request })).rejects.toBeInstanceOf(
      ApiError,
    )
    expect(fake.calls).toHaveLength(0)
  })
})

describe('TaskResult.result 的 OCR 形状收窄', () => {
  const ocrTask: OcrTask = {
    taskId: TASK_ID,
    type: 'OCR',
    status: 'SUCCEEDED',
    createdAt: '2026-01-15T10:30:00Z',
    result: {
      fields: [{ fieldName: '名称', value: '民生甄选', confidence: 0.95 }],
      matchResult: { validity: 'VALID', categoryMatch: true, summary: '一致' },
    },
  }

  it('OCR 任务返回识别结果', () => {
    expect(asOcrResult(ocrTask)?.fields).toHaveLength(1)
  })

  it('非 OCR 任务 / 无结果 / 形状不符一律 undefined，不做类型断言硬转', () => {
    expect(asOcrResult({ ...ocrTask, type: 'VISION_REVIEW' })).toBeUndefined()
    expect(asOcrResult({ ...ocrTask, result: undefined })).toBeUndefined()
    const wrongShape = {
      ...ocrTask,
      result: {
        reviewId: 'review_1',
        confidenceLevel: 'HIGH',
        confidence: 0.9,
        markersCount: 0,
      },
    } as unknown as OcrTask
    expect(asOcrResult(wrongShape)).toBeUndefined()
  })
})
