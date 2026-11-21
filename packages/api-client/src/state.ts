import type { ApiError } from './error'

/**
 * 与 UI 框架无关的请求态宿主:覆盖契约要求的加载 / 空 / 错误 / 无权限四态,
 * 成功态额外携带 data。React 绑定与挂载属任务 3.3,本文件不引入任何 UI 或查询库。
 */
export type RequestState<T> =
  | { readonly status: 'loading' }
  | { readonly status: 'empty' }
  | { readonly status: 'forbidden'; readonly message: string }
  | { readonly status: 'error'; readonly error: ApiError }
  | { readonly status: 'success'; readonly data: T }

export const toLoading = <T>(): RequestState<T> => ({ status: 'loading' })

/** 空态:请求成功但无数据(空列表 / 无记录),页面 MUST 呈现可理解的空态而非空白 */
export const toEmpty = <T>(): RequestState<T> => ({ status: 'empty' })

export const toSuccess = <T>(data: T): RequestState<T> => ({ status: 'success', data })

/** 无权限态:错误码 2002,页面 MUST 呈现无权限而非空白或按有权限渲染 */
export const toForbidden = <T>(message = '无权限访问该资源'): RequestState<T> => ({
  status: 'forbidden',
  message,
})

export const toError = <T>(error: ApiError): RequestState<T> => ({ status: 'error', error })

/** 由统一请求函数抛出的 ApiError 直接得到请求态:无权限单独成态,其余归错误态 */
export const fromError = <T>(error: ApiError): RequestState<T> =>
  error.kind === 'forbidden' ? toForbidden<T>(error.message) : toError<T>(error)
