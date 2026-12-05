/**
 * P-08 数据面单测(任务 2.9;R9:未启动后端,用注入式请求替身断言 path / method / body)。
 *
 * 覆盖:
 * 1. 直传签发前的文件名清洗(用户选择是不可信输入);
 * 2. 图片选择只回本地临时路径与文件名,不再派生对象键;
 * 3. 签发结果缺对象键时报错(未取到对象键不提交的底层保证);
 * 4. 五个契约 path 与请求方法(签发 / 直传 / 提交 / 轮询 / 采纳 / 纠错);
 * 5. `TaskResult.result` 四类联合的 OCR 形状收窄。
 */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@minsheng/api-client'
import type { RequestOptions } from '../../../request'
import {
  MAX_FILE_NAME_LENGTH,
  OCR_SUBMIT_PATH,
  OCR_UPLOAD_PATH,
  TASK_ID_PATTERN,
  adoptOcrTask,
  asOcrResult,
  fetchOcrTask,
  ocrAdoptPath,
  ocrCorrectionsPath,
  ocrTaskPath,
  pickCertificateImage,
  readAcceptedTaskId,
  readAdoption,
  readUploadTicket,
  requestOcrUploadTicket,
  sanitizeFileName,
  submitOcrCorrections,
  submitOcrTask,
  uploadCertificate,
} from './ocr-data'
import type { OcrPickedImage, OcrRequestFn, OcrTask, OcrUploadTicket } from './ocr-data'

const TASK_ID = 'task_2026019f2e7c1a3b4d5e6f7a8b9'

const TICKET: OcrUploadTicket = {
  imageKey: 'cert/oss/2026/01/9f2c1e.jpg',
  uploadUrl: 'https://oss.example.com/cert/oss/2026/01/9f2c1e.jpg?Expires=1768568400',
}

const PICKED: OcrPickedImage = { fileName: 'license.jpg', filePath: '/tmp/license.jpg' }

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

describe('文件名清洗(签发请求体里的 fileName 是不可信输入)', () => {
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
    expect(sanitized.length).toBeLessThanOrEqual(MAX_FILE_NAME_LENGTH)
    expect(sanitized.endsWith('.jpg')).toBe(true)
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

  it('选择成功时回填清洗后的文件名与本地临时路径(对象键只由签发接口给出)', async () => {
    stubChooseImage({ tempFiles: [{ path: '/tmp/license.jpg', name: '营业执照.jpg' }] })

    await expect(pickCertificateImage()).resolves.toEqual({
      fileName: '____.jpg',
      filePath: '/tmp/license.jpg',
    })
  })

  it('运行时不带 name 时回落到临时路径最后一段', async () => {
    stubChooseImage({ tempFiles: [{ path: '/tmp/abc.png' }] })

    await expect(pickCertificateImage()).resolves.toEqual({
      fileName: 'abc.png',
      filePath: '/tmp/abc.png',
    })
  })

  it('没有可用临时路径时返回 null：没有可直传的字节就没有已选图片', async () => {
    stubChooseImage({ tempFiles: [] })

    await expect(pickCertificateImage()).resolves.toBeNull()
  })

  it('用户取消选择返回 null，不当作错误', async () => {
    stubChooseImage(null)

    await expect(pickCertificateImage()).resolves.toBeNull()
  })
})

describe('直传签发与采纳(未取到对象键不提交 / 采纳落服务端)', () => {
  it('签发走 POST /aicore/ocr/uploads，请求体只含清洗后的 fileName', async () => {
    const fake = createFakeRequest(TICKET)
    const ticket = await requestOcrUploadTicket(PICKED.fileName, { request: fake.request })

    expect(ticket).toEqual(TICKET)
    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]?.path).toBe(OCR_UPLOAD_PATH)
    expect(fake.calls[0]?.path).toBe('/aicore/ocr/uploads')
    expect(fake.calls[0]?.options?.method).toBe('POST')
    expect(fake.calls[0]?.options?.body).toEqual({ fileName: PICKED.fileName })
  })

  it('签发结果缺对象键即抛错，不回落占位对象键', () => {
    for (const payload of [null, {}, { uploadUrl: TICKET.uploadUrl }, { imageKey: '  ' }]) {
      let error: unknown
      try {
        readUploadTicket(payload)
      } catch (caught) {
        error = caught
      }
      expect(error).toBeInstanceOf(ApiError)
      expect((error as ApiError).message).toContain('对象键')
    }
    expect(readUploadTicket(TICKET)).toEqual(TICKET)
  })

  it('直传把签发地址与本地路径交给上传实现；上传失败向上抛(不产生对象键)', async () => {
    const fake = createFakeRequest(TICKET)
    const uploaded: { ticket: OcrUploadTicket; filePath: string }[] = []
    const ticket = await uploadCertificate(PICKED, {
      request: fake.request,
      upload: async (given, filePath) => {
        uploaded.push({ ticket: given, filePath })
      },
    })

    expect(ticket.imageKey).toBe(TICKET.imageKey)
    expect(uploaded).toEqual([{ ticket: TICKET, filePath: PICKED.filePath }])

    await expect(
      uploadCertificate(PICKED, {
        request: fake.request,
        upload: async () => {
          throw new ApiError('证照图片上传失败，请检查网络后重试', { kind: 'network' })
        },
      }),
    ).rejects.toBeInstanceOf(ApiError)
  })

  it('采纳写入走 POST /aicore/ocr/tasks/{taskId}/adopt（人点击才发）', async () => {
    const fake = createFakeRequest({
      taskId: TASK_ID,
      adopted: true,
      adoptedAt: '2026-01-15T11:30:00Z',
    })
    const conclusion = await adoptOcrTask(TASK_ID, { request: fake.request })

    expect(fake.calls).toHaveLength(1)
    expect(fake.calls[0]?.path).toBe(ocrAdoptPath(TASK_ID))
    expect(fake.calls[0]?.path).toBe(`/aicore/ocr/tasks/${TASK_ID}/adopt`)
    expect(fake.calls[0]?.options?.method).toBe('POST')
    expect(conclusion).toEqual({
      taskId: TASK_ID,
      adopted: true,
      adoptedAt: '2026-01-15T11:30:00Z',
    })
  })

  it('采纳结论只从 TaskResult.adopted / adoptedAt 读：纯函数，不发任何请求', () => {
    const adoptedTask = {
      taskId: TASK_ID,
      type: 'OCR',
      status: 'SUCCEEDED',
      createdAt: '2026-01-15T10:30:00Z',
      adopted: true,
      adoptedAt: '2026-01-15T11:30:00Z',
    } as OcrTask

    // 有 adopted 才呈现已采纳,时间取服务端值
    expect(readAdoption(adoptedTask)).toEqual({
      adopted: true,
      adoptedAt: '2026-01-15T11:30:00Z',
    })

    // 字段缺省(未采纳 / 非 OCR 任务)一律按未采纳
    expect(readAdoption({ ...adoptedTask, adopted: undefined, adoptedAt: undefined })).toEqual({
      adopted: false,
      adoptedAt: null,
    })
    // adopted=false 时即便带了时间也不呈现已采纳
    expect(readAdoption({ ...adoptedTask, adopted: false })).toEqual({
      adopted: false,
      adoptedAt: null,
    })
    // adopted=true 但服务端没给时间:结论照收,时间留空(不臆造)
    expect(readAdoption({ ...adoptedTask, adoptedAt: undefined })).toEqual({
      adopted: true,
      adoptedAt: null,
    })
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
