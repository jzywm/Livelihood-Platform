/**
 * 联调通道的 URL 口径(openspec/changes/add-frontend-api-layer 任务 5.1)。
 *
 * 传输层(`packages/api-client/src/request.ts`)发出的 URL =
 *   `VITE_API_BASE_URL`(去尾斜杠) + 契约路径 + query
 * 例如 base 为 `https://host/api/v1`、路径为 `/settle/payrolls` 时,实际请求是
 * `https://host/api/v1/settle/payrolls?page=1`。MSW 必须按**实际发出的 URL** 匹配,
 * 所以这里按同一口径拼装模式串,而不是写死 `/api/v1`(那是 P-01 尚未拍板的口径)。
 */

/** 与 `resolveApiConfig` 同口径:去尾斜杠;未配置时为空串(同源相对路径) */
const rawBaseUrl: string = (import.meta.env.VITE_API_BASE_URL ?? '') as string

/** 去尾斜杠后的 base URL;空串表示走同源相对路径 */
export const apiBaseUrl = rawBaseUrl.replace(/\/+$/, '')

/**
 * 把契约路径拼成 MSW 的请求匹配模式。
 *
 * - 配了 base:用绝对地址精确匹配,避免误伤同名的其他路径;
 * - 未配 base(同源相对路径):用 `*` 前缀匹配任意 origin 的同路径请求
 *   (开发时页面也可能跑在 127.0.0.1 与 localhost 两种 origin 上)。
 *
 * 路径参数用 MSW 的 `:param` 语法,调用方传 `/settle/payrolls/:payrollId` 这种形态。
 */
export const apiPattern = (path: string): string =>
  apiBaseUrl === '' ? `*${path}` : `${apiBaseUrl}${path}`