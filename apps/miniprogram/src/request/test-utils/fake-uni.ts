/**
 * 单测用的 `uni` 假实现:只实现 `request`,不发真实网络请求。
 *
 * 用法:`installFakeUni(responder)` 把假实现注入运行时出口,
 * `calls` 记录每次调用(含 URL / 方法 / 头 / 体 / 超时),responder 按第几次调用决定回什么。
 * 回调通过 `queueMicrotask` 异步触发,贴近 uni.request 的异步语义。
 */

import type { MiniProgramUni } from '../transport'
import { resetRuntimeForTest, setRuntimeForTest } from '../../runtime/uni'

/** 一次被记录的 uni.request 调用 */
export interface RecordedUniCall {
  readonly url: string
  readonly method: string
  readonly header: Record<string, string>
  readonly data?: unknown
  readonly timeout?: number
  readonly success?: (response: { statusCode: number; data?: unknown }) => void
  readonly fail?: (error: { errMsg?: string }) => void
}

/** 第 `attempt` 次调用(从 0 起)的应答:成功返回状态与响应体,失败返回 uni 的 errMsg 文本 */
export type UniResponder = (
  call: RecordedUniCall,
  attempt: number,
) =>
  | { readonly statusCode: number; readonly data?: unknown }
  | { readonly fail: string }

export interface FakeUni {
  readonly calls: RecordedUniCall[]
  readonly uni: MiniProgramUni
}

/** 挂载假实现并返回调用记录;每个用例独占一份,互不干扰 */
export const installFakeUni = (responder: UniResponder): FakeUni => {
  const calls: RecordedUniCall[] = []
  const uni: MiniProgramUni = {
    request: (options) => {
      calls.push(options)
      const response = responder(options, calls.length - 1)
      queueMicrotask(() => {
        if ('fail' in response) {
          options.fail?.({ errMsg: response.fail })
          return
        }
        options.success?.({ statusCode: response.statusCode, data: response.data })
      })
      return { abort: () => {} }
    },
  }
  setRuntimeForTest(uni)
  return { calls, uni }
}

/** 卸载假实现,避免用例间串味 */
export const uninstallFakeUni = (): void => {
  resetRuntimeForTest()
}
