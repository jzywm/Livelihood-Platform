import type { AxiosAdapter, AxiosInstance } from 'axios'
import { TransportError } from './types'
import type { CreateTransportOptions, Transport, TransportRequest } from './types'

/**
 * 唯一的 `import` axios 位置(design.md D7:ESLint 只对本目录豁免 axios 禁入)。
 *
 * 三条设计约束落在这里:
 * - `validateStatus: () => true`(D3):4xx/5xx 也交给上层读信封,
 *   否则「429 + 业务码 2004」「401 + 2001」这类错误详情会断在传输层;
 * - 超时用 axios 原生 `timeout`(D2):`ECONNABORTED` 即超时、`ERR_CANCELED` 即取消,
 *   不在这里自建定时器,否则两类语义会塌成一类;
 * - 错误只归一成 `TransportError` 的三种 kind,不把 axios 的错误类型泄漏给 `request.ts`。
 *
 * **按需加载**:axios 用动态 `import()` 取,不在模块求值期求值——`query/client.ts` 是应用根
 * 的运行时依赖,静态引入会把传输库带进首屏入口 chunk,直接破 `apps/docs/05` §8.1 的字节基线。
 * 传输库因此落在独立 chunk,首次发请求时才加载。
 */
type AxiosModule = typeof import('axios')

let axiosModule: Promise<AxiosModule> | null = null

const loadAxios = (): Promise<AxiosModule> => {
  axiosModule ??= import('axios')
  return axiosModule
}

const normalizeBody = (data: unknown): unknown => {
  if (typeof data !== 'string') return data
  if (data.trim() === '') return undefined
  try {
    return JSON.parse(data) as unknown
  } catch {
    return undefined
  }
}

export const createAxiosTransport = ({ adapter }: CreateTransportOptions = {}): Transport => {
  let clientPromise: Promise<AxiosInstance> | null = null

  const loadClient = (): Promise<AxiosInstance> => {
    clientPromise ??= loadAxios().then(({ default: axios }) =>
      axios.create({
        validateStatus: () => true,
        adapter: adapter as unknown as AxiosAdapter | undefined,
      }),
    )
    return clientPromise
  }

  return async (request: TransportRequest) => {
    const client = await loadClient()

    try {
      const response = await client.request({
        url: request.url,
        method: request.method,
        headers: { ...request.headers },
        data: request.body,
        timeout: request.timeoutMs,
        signal: request.signal,
        withCredentials: request.withCredentials === true,
      })

      return { status: response.status, body: normalizeBody(response.data) }
    } catch (error) {
      const code = (error as { code?: unknown }).code

      if (code === 'ERR_CANCELED') throw new TransportError('cancelled', error)
      if (code === 'ECONNABORTED' || code === 'ETIMEDOUT') throw new TransportError('timeout', error)
      throw new TransportError('network', error)
    }
  }
}
