/**
 * 分页响应的统一装配(任务 5.2:列表端点「含分页字段」)。
 *
 * 分页结构取契约 `PageResult`:`{ list, total, page, pageSize }`
 * (page 从 1 起、pageSize 上限 100)。翻页行为与真实后端一致:越界页返回空 list、total 不变,
 * 页面侧才能验证「翻页」与「空页」两种表现。
 *
 * **成员集合不在此手写**:`MockPageSlice<T>` 是生成分页结构的包装(对契约分页结构做 `Omit`
 * 后只把 `list` 收窄成 `T[]`),手抄 `{ list, total, page, pageSize }` 会被
 * `scripts/check-handwritten-api-types.mjs` 判为「复制 DTO」。
 */
import type { settle } from '@minsheng/api-client'
import { isEmptyScenario } from './scenario'
import type { MockData } from './types'

/**
 * 契约分页结构的类型锚点:`PageResult` 是 `_common` 的公共结构,被 14 份契约各内联一份
 * (design.md D2 约定不跨服务复用同名结构),这里取 settle 列表端点的那一份。
 */
type ContractPage = MockData<settle.ContractPaths, '/settle/payrolls', 'get'>

/** 分页结构(成员来自契约 `PageResult`,只把 `list` 收窄成 `T[]`) */
export type MockPageSlice<T> = Omit<ContractPage, 'list'> & { list: T[] }

/** 契约缺省页大小(契约未声明服务端缺省值,取 20 与各服务示例一致) */
const DEFAULT_PAGE_SIZE = 20

/** 契约上限:`pageSize` 上限 100 */
const MAX_PAGE_SIZE = 100

const positiveInt = (raw: string | null): number | null => {
  if (raw === null || raw.trim() === '') return null
  const value = Number(raw)
  return Number.isFinite(value) && value > 0 ? Math.trunc(value) : null
}

/** 按请求的 `page` / `pageSize` 切页;`empty` 场景下总数为 0、当前页为空 */
export const paginate = <T>(
  items: readonly T[],
  request: Request,
  defaultPageSize: number = DEFAULT_PAGE_SIZE,
): MockPageSlice<T> => {
  const url = new URL(request.url)
  const page = positiveInt(url.searchParams.get('page')) ?? 1
  const pageSize = Math.min(
    positiveInt(url.searchParams.get('pageSize')) ?? defaultPageSize,
    MAX_PAGE_SIZE,
  )

  if (isEmptyScenario()) return { list: [], total: 0, page, pageSize }

  const start = (page - 1) * pageSize
  return { list: items.slice(start, start + pageSize), total: items.length, page, pageSize }
}

/** 非分页的集合响应(如 `{ riders: [...] }` / `{ candidates: [...] }`)在 empty 场景下返回空数组 */
export const collection = <T>(items: readonly T[]): T[] => (isEmptyScenario() ? [] : [...items])