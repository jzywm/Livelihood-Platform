/**
 * 找好店列表的 URL 查询参数(openspec 变更 add-shops-page · 任务 2.1 / 2.2)。
 *
 * 职责:
 * - 把 `keyword` / `category` / `minScore` / `page` / `pageSize` 的解析与序列化收敛到两个纯函数
 *   (`parseShopsParams` / `buildShopsSearchParams`),页面与测试都不再各写一份;
 * - 以 `useSearchParams` 为唯一页码与筛选真相(design D5 / D9),刷新与浏览器前进 / 后退都能恢复;
 * - 任一筛选变化把页码归 1:否则会拿旧页码去请求新筛选组合的第 N 页,可能请求到空页,
 *   也会让地址栏与「服务端从第 1 页重新取数」的契约不一致(spec「列表以服务端筛选与分页取数」)。
 *
 * 序列化只写非默认值(默认 URL 干净):`keyword` / `category` 非空才写、`minScore > 0` 才写、
 * `page > 1` 才写、`pageSize ≠ 12` 才写。
 *
 * 解析容错:非法 `minScore` 与非法页码一律回落默认值而不抛错(地址栏可能被手工改坏),
 * 为的是列表总能回到一个可用的请求参数。文本筛选在解析处统一归一(去首尾空白 + 截断到契约
 * `maxLength` 50),`setFilter` 写回也复用同一归一,避免「读进来截、写回去不截」两套口径。
 *
 * 历史语义:文本筛选(`keyword` / `category`)每敲一个字符就写一次地址栏,用 **replace** ——
 * push 会让返回键需要按很多次才能退出这一轮输入;`minScore` / `page` / 清除 / 恢复仍用 push
 * (离散动作,且清除必须保留上一轮供返回恢复,design D4 / Risks)。
 */
import { useCallback, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { MAX_SHOPS_TEXT_LENGTH } from './data/merchants'
import type { ShopsListParams } from './data/merchants'

/** 列表每页条数(design D5:三列、四行);也是缺省值的唯一来源 */
export const SHOPS_PAGE_SIZE = 12

/** 每页条数上限(契约 PageSize 上限 100);解析时把越界值收敛到 1..100 */
export const MAX_SHOPS_PAGE_SIZE = 100

/**
 * 文本筛选的最大长度(契约 CRED-02:`keyword` / `category` 均为 `string, maxLength: 50`)。
 *
 * 常量本体在数据层(`./data/merchants` 的 `MAX_SHOPS_TEXT_LENGTH`),这里只做再导出:
 * 地址栏解析与数据层截断必须是同一个数字,不留两份 50。
 * 地址栏可被手工改坏,解析时把超长值截到这里,保证下发的参数一定在契约范围内。
 */
export { MAX_SHOPS_TEXT_LENGTH }

/** 三个筛选参数名:与 CRED-02 的查询参数同名,不另造别名 */
export type ShopsFilterName = 'keyword' | 'category' | 'minScore'

export interface ShopsQueryState {
  /** 当前地址栏解析出的请求参数,下游取数原样使用 */
  params: ShopsListParams
  /** 改单个筛选值并归 1 页:文本筛选 replace(不压历史),`minScore` push */
  setFilter(name: ShopsFilterName, value: string | number): void
  /** 改页码:写回地址栏并 push 一条历史 */
  setPage(page: number): void
  /** 清除全部筛选并回到第 1 页;push 而非 replace,保留上一轮以便返回恢复 */
  resetFilters(): void
  /** 把清除前保存的上一轮筛选写回地址栏(push) */
  restoreLastFilters(): void
  /** 是否存在上一轮筛选快照(刷新后快照丢失属已知取舍,不落 storage) */
  hasLastFilters: boolean
}

const KEYWORD_KEY = 'keyword'
const CATEGORY_KEY = 'category'
const MIN_SCORE_KEY = 'minScore'
const PAGE_KEY = 'page'
const PAGE_SIZE_KEY = 'pageSize'

/**
 * 文本筛选归一(全文件唯一一份):去首尾空白,再截断到契约 `maxLength` 50。
 * 空串表示该筛选未设置;`parseShopsParams` 与 `setFilter` 都经这里,不各写一套。
 */
const normalizeTextFilter = (raw: string | null | undefined): string =>
  (raw ?? '').trim().slice(0, MAX_SHOPS_TEXT_LENGTH)

/**
 * `minScore` 解析:`minScore` 是 0~100 的数字,非数字或越界一律回落 0(「全部」)。
 * 不抛错——地址栏是用户可改的输入面,坏值只应退化成默认筛选。
 */
const parseMinScore = (raw: string | null): number => {
  if (raw === null) return 0
  const value = Number(raw.trim())
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : 0
}

/** 页码解析:只接受正整数,`0` / 负值 / 小数 / 非数字一律回到第 1 页 */
const parsePage = (raw: string | null): number => {
  if (raw === null || raw.trim() === '') return 1
  const value = Number(raw)
  return Number.isInteger(value) && value >= 1 ? value : 1
}

/** 每页条数解析:缺失回落 12,其余值收敛到 1..100(非数字按缺失处理) */
const parsePageSize = (raw: string | null): number => {
  if (raw === null || raw.trim() === '') return SHOPS_PAGE_SIZE
  const value = Number(raw)
  if (!Number.isFinite(value)) return SHOPS_PAGE_SIZE
  return Math.min(MAX_SHOPS_PAGE_SIZE, Math.max(1, Math.floor(value)))
}

/**
 * 地址栏 → 请求参数(唯一解析入口)。
 * 未设置的筛选以空串 / 0 表达,调用方不必再判 `undefined`。
 */
export const parseShopsParams = (search: URLSearchParams): ShopsListParams => ({
  keyword: normalizeTextFilter(search.get(KEYWORD_KEY)),
  category: normalizeTextFilter(search.get(CATEGORY_KEY)),
  minScore: parseMinScore(search.get(MIN_SCORE_KEY)),
  page: parsePage(search.get(PAGE_KEY)),
  pageSize: parsePageSize(search.get(PAGE_SIZE_KEY)),
})

/**
 * 请求参数 → 地址栏(唯一序列化入口)。
 * 只写非默认值,默认 URL 干净;下一轮 `parseShopsParams` 仍能还原同一组参数。
 */
export const buildShopsSearchParams = (params: ShopsListParams): URLSearchParams => {
  const search = new URLSearchParams()

  const keyword = normalizeTextFilter(params.keyword)
  if (keyword !== '') search.set(KEYWORD_KEY, keyword)

  const category = normalizeTextFilter(params.category)
  if (category !== '') search.set(CATEGORY_KEY, category)

  const minScore = params.minScore ?? 0
  if (minScore > 0) search.set(MIN_SCORE_KEY, String(minScore))

  const page = params.page ?? 1
  if (page > 1) search.set(PAGE_KEY, String(page))

  const pageSize = params.pageSize ?? SHOPS_PAGE_SIZE
  if (pageSize !== SHOPS_PAGE_SIZE) search.set(PAGE_SIZE_KEY, String(pageSize))

  return search
}

/**
 * 找好店列表的 URL 查询参数 hook(唯一出口,页面不各写一份)。
 *
 * 文本筛选(`keyword` / `category`)用 replace —— 每敲一个字符压一条历史会让返回要按很多次;
 * `minScore`、翻页、清除与恢复用 push(离散动作,且清除必须留下上一轮供返回恢复,
 * design D4 与四态设计说明 §9)。
 */
export function useShopsQueryParams(): ShopsQueryState {
  const [searchParams, setSearchParams] = useSearchParams()
  const params = useMemo(() => parseShopsParams(searchParams), [searchParams])

  // 上一轮筛选快照:只在内存里(刷新丢失属设计 D4 / Risks 已知取舍),供空态「恢复上次筛选」
  const lastParamsRef = useRef<ShopsListParams | null>(null)
  const [hasLastFilters, setHasLastFilters] = useState(false)

  const setFilter = useCallback(
    (name: ShopsFilterName, value: string | number): void => {
      const current = parseShopsParams(searchParams)

      if (name === MIN_SCORE_KEY) {
        const numeric = typeof value === 'number' ? value : Number(value)
        const minScore =
          Number.isFinite(numeric) && numeric >= 0 && numeric <= 100 ? numeric : 0
        // 筛选变化一律把页码归 1(理由见文件头)
        setSearchParams(buildShopsSearchParams({ ...current, minScore, page: 1 }), {
          replace: false,
        })
        return
      }

      const text = normalizeTextFilter(typeof value === 'string' ? value : String(value))
      const next =
        name === KEYWORD_KEY
          ? { ...current, keyword: text }
          : { ...current, category: text }
      // 筛选变化一律把页码归 1(理由见文件头)
      setSearchParams(buildShopsSearchParams({ ...next, page: 1 }), {
        // 文本输入每敲一个字符触发一次:replace 不压历史,返回键不必按很多次
        replace: name === KEYWORD_KEY || name === CATEGORY_KEY,
      })
    },
    [searchParams, setSearchParams],
  )

  const setPage = useCallback(
    (page: number): void => {
      const current = parseShopsParams(searchParams)
      const nextPage = Number.isInteger(page) && page >= 1 ? page : 1
      setSearchParams(buildShopsSearchParams({ ...current, page: nextPage }), {
        replace: false,
      })
    },
    [searchParams, setSearchParams],
  )

  const resetFilters = useCallback((): void => {
    const current = parseShopsParams(searchParams)
    // 先把当前参数存为「上一轮快照」,再清空;快照不写 storage,刷新后按钮自然消失
    lastParamsRef.current = current
    setHasLastFilters(true)
    // push 而不是 replace:浏览器返回即可回到清除前的那一轮筛选(design D4)
    setSearchParams(
      buildShopsSearchParams({ ...current, keyword: '', category: '', minScore: 0, page: 1 }),
      { replace: false },
    )
  }, [searchParams, setSearchParams])

  const restoreLastFilters = useCallback((): void => {
    const snapshot = lastParamsRef.current
    if (snapshot === null) return
    // 恢复同样 push:恢复动作本身也进入历史,不会覆盖当前这一轮
    setSearchParams(buildShopsSearchParams(snapshot), { replace: false })
  }, [setSearchParams])

  return { params, setFilter, setPage, resetFilters, restoreLastFilters, hasLastFilters }
}