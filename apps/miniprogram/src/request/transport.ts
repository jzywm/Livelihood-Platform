/**
 * 小程序传输适配器(design.md D2:请求层复用 `@minsheng/api-client`,只新增传输实现)。
 *
 * 边界与 axios 适配器完全一致:
 * - 只把「URL / 方法 / 头 / 已序列化的 JSON 文本」交给 `uni.request`,不在这里解释业务码;
 * - 4xx/5xx 与响应体一起原样返回,交给 `request.ts` 解信封——否则「401 + 2001」「429 + 2004」
 *   这类错误详情会断在传输层(axios 侧用 `validateStatus: () => true` 表达同一件事);
 * - 失败只归一成 `TransportError` 的三种 kind(timeout / cancelled / network),不外泄 uni 的错误形状。
 *
 * 浏览器会话换发端点(`/acc/auth/refresh`,长令牌只走 HttpOnly Cookie)在小程序没有 Cookie 语义,
 * 真实下发必然失败且会多耗一次往返,故本适配器把它当作「换发槽」:交给请求层注入的
 * `refreshToken` 完成(小程序端点是 `POST /acc/auth/miniprogram/refresh`,见 design D6),
 * 再按既有信封形状把新访问令牌交回 `request.ts`——`401 + 2001` 的「静默换发一次 + 重放一次」
 * 因此复用 `@minsheng/api-client` 既有实现,本端不另建第二套重试管道。
 */

import { TransportError } from '@minsheng/api-client/src/transport'
import type {
  TransportAdapter,
  TransportAdapterConfig,
  TransportAdapterResponse,
} from '@minsheng/api-client/src/transport'
import { logRequest } from './logger'

/** uni.request 的最小结构:只声明用得到的字段,避免把 @dcloudio/types 的命名空间带进单测 */
export interface MiniProgramResponse {
  readonly statusCode: number
  readonly data?: unknown
}

export interface MiniProgramRequestOptions {
  readonly url: string
  readonly method: string
  readonly header: Record<string, string>
  readonly data?: string
  readonly timeout?: number
  readonly success?: (response: MiniProgramResponse) => void
  readonly fail?: (error: { errMsg?: string }) => void
}

export interface MiniProgramRequestTask {
  abort?: () => void
}

export interface MiniProgramUni {
  request: (options: MiniProgramRequestOptions) => MiniProgramRequestTask | undefined
}

/** 读取小程序运行时注入的 `uni`;读不到时按传输失败处理,不让异常形状外泄 */
export const readMiniProgramUni = (): MiniProgramUni | null => {
  const value = (globalThis as { uni?: MiniProgramUni }).uni
  return value !== undefined && typeof value.request === 'function' ? value : null
}

/** 浏览器会话换发端点(contract: `/acc/auth/refresh`),小程序端不得真实下发 */
export const BROWSER_REFRESH_PATH = '/acc/auth/refresh'

/** 换发槽注入点:由请求层把 `configureSessionHooks` 的 refreshToken 接进来 */
export interface UniTransportAdapterOptions {
  /** 换发新访问令牌;返回 null 表示换发被拒 */
  readonly refreshAccessToken?: () => Promise<string | null>
}

/** 换发被拒时回给 `request.ts` 的信封:既有实现读到「业务码非成功」即判定换发失败 */
const REFRESH_REJECTED_RESPONSE: TransportAdapterResponse = {
  status: 401,
  data: { code: 2001, message: '换发被拒' },
}

const isBrowserRefreshRequest = (url: string): boolean => {
  const path = url.split('?')[0] ?? url
  return path.endsWith(BROWSER_REFRESH_PATH)
}

/**
 * 解析换发槽。
 *
 * 成功时返回 `{code: 0, data: {accessToken}}`:与后端换发响应的信封同形,
 * `request.ts` 的单飞换发逻辑据此写入新短令牌并重放原请求一次。
 * 失败时返回业务码 2001 的信封,由 `request.ts` 走「换发被拒 → 通知会话失效」分支。
 * 令牌只在这两个对象里出现,绝不进日志。
 */
const resolveRefreshSlot = async (
  refreshAccessToken?: () => Promise<string | null>,
): Promise<TransportAdapterResponse> => {
  if (refreshAccessToken === undefined) return REFRESH_REJECTED_RESPONSE
  const token = await refreshAccessToken().catch(() => null)
  if (token === null || token === '') return REFRESH_REJECTED_RESPONSE
  return { status: 200, data: { code: 0, message: 'ok', data: { accessToken: token } } }
}

/** 与 axios 适配器同一口径:空文本与无法解析的文本都按「无响应体」处理 */
const normalizeBody = (data: unknown): unknown => {
  if (typeof data !== 'string') return data
  if (data.trim() === '') return undefined
  try {
    return JSON.parse(data) as unknown
  } catch {
    return undefined
  }
}

/** 从响应信封读链路标识;只认字符串,其它形态一律按缺失处理 */
const readTraceId = (body: unknown): string | null => {
  if (typeof body !== 'object' || body === null) return null
  const traceId = (body as { traceId?: unknown }).traceId
  return typeof traceId === 'string' && traceId !== '' ? traceId : null
}

const ABSOLUTE_URL_PREFIX = /^[a-zA-Z][a-zA-Z\d+.-]*:\/\/[^/]+/

/** 日志只保留路径:去掉协议、主机与查询串,避免把入参带进日志 */
const toLogPath = (url: string): string => {
  const path = url.replace(ABSOLUTE_URL_PREFIX, '').split('?')[0] ?? ''
  return path === '' ? '/' : path
}

/** uni 的失败只有 errMsg 文本;按关键字归一成传输层的三种 kind */
const toTransportError = (error: { errMsg?: string } | undefined): TransportError => {
  const message = typeof error?.errMsg === 'string' ? error.errMsg : ''
  if (message.includes('timeout')) return new TransportError('timeout', error)
  if (message.includes('abort')) return new TransportError('cancelled', error)
  return new TransportError('network', error)
}

/** 把一次 uni.request 包成 `TransportAdapter`;每次调用返回独立适配器,便于按需替换 */
export const createUniTransportAdapter = (
  options: UniTransportAdapterOptions = {},
): TransportAdapter => {
  return async (config: TransportAdapterConfig): Promise<TransportAdapterResponse> => {
    if (isBrowserRefreshRequest(config.url)) return resolveRefreshSlot(options.refreshAccessToken)

    const uni = readMiniProgramUni()
    if (uni === null) {
      throw new TransportError('network', new Error('小程序运行时未注入 uni.request'))
    }
    if (config.signal?.aborted === true) {
      throw new TransportError('cancelled', new Error('请求在发出前已被取消'))
    }

    return await new Promise<TransportAdapterResponse>((resolve, reject) => {
      let settled = false
      let task: MiniProgramRequestTask | undefined

      const detach = (): void => {
        config.signal?.removeEventListener('abort', onAbort)
      }
      const settle = (run: () => void): void => {
        if (settled) return
        settled = true
        detach()
        run()
      }
      const onAbort = (): void => {
        task?.abort?.()
        settle(() => reject(new TransportError('cancelled', new Error('请求已取消'))))
      }

      config.signal?.addEventListener('abort', onAbort)

      try {
        task = uni.request({
          url: config.url,
          method: config.method.toUpperCase(),
          // 访问令牌由 `request.ts` 写进 header,这里只原样透传,不自己拼鉴权头
          header: { ...config.headers },
          data: config.data,
          timeout: config.timeout,
          success: (response) => {
            const body = normalizeBody(response.data)
            logRequest({
              path: toLogPath(config.url),
              status: response.statusCode,
              traceId: readTraceId(body),
            })
            settle(() => resolve({ status: response.statusCode, data: body }))
          },
          fail: (error) => {
            settle(() => reject(toTransportError(error)))
          },
        })
      } catch (error) {
        settle(() => reject(new TransportError('network', error)))
      }
    })
  }
}
