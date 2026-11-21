/**
 * 红黑榜数据层(openspec 变更 add-rankings-page · 任务 1.1;
 * spec shared-rankings「榜单按主体类型与红黑分类取数」,design.md D1 / D2 / D7)。
 *
 * 口径说明(写在此处,避免散落组件内):
 * - 服务端筛选(D2):`type` / `listType` / `category` 与 `page` / `pageSize` 一起进查询键,
 *   `query` 收到的也是同一组参数;MUST NOT 在客户端按分数把红榜重分成黑榜。
 * - 查询键只取 `queryKeys.cred.listRedblack`,参数由 `useApiPagedQuery` 内部经
 *   `withQueryParams` 并进键(D1);本层不拼键、不自造键根。
 * - 契约 CRED-14 没有「本周 / 时间段」参数,本层 MUST NOT 传(P-14,design.md Non-Goals)。
 * - `pageSize` 首屏 20(缺省取查询层 `DEFAULT_PAGE_SIZE`),上限 100 由查询层 `normalizePageSize`
 *   归一;本层不重复写一份上限判断。
 * - URL 读写不在本层(design.md D7 / 父 agent 裁决 1):`type` / `listType` / `category` 与
 *   `page` 全部作为入参传入。`page` 是**首个渲染**的页码(刷新后从地址栏恢复),
 *   之后的翻页状态由返回的 `page` / `setPage` 提供,由列表组件回写地址栏。
 * - 空页交给查询层的 `isEmpty` 映射成「空」态(与加载态分开),四态渲染仍由页面组件负责。
 * - 类型一律取契约生成物,不手写同形 DTO。
 */
import { cred as credApi } from '@minsheng/api-client'
import type { cred } from '@minsheng/api-client/src/generated'
import { DEFAULT_PAGE_SIZE, queryKeys, useApiPagedQuery } from '../../../query'
import type { UseApiPagedQueryResult } from '../../../query'

/**
 * 契约生成物类型:CRED-14 出参条目 `RedBlackItem`。
 * 经 generated 聚合入口按服务命名空间取用(服务名用点号访问,bracket 访问服务名会 TS2709)。
 */
export type RedBlackItem = cred.components['schemas']['RedBlackItem']

/** CRED-14 出参分页结构 `RedBlackPage`(PageResult + list) */
export type RedBlackPage = cred.components['schemas']['RedBlackPage']

/** 红/黑分类:从契约条目字段派生,不新造 `'RED' | 'BLACK'` 字面量联合 */
export type RedBlackListType = RedBlackItem['listType']

/** 主体类型:从契约条目字段派生(`MERCHANT` / `PERSON` / `SUPPLIER`) */
export type RedBlackSubjectType = RedBlackItem['subjectType']

/**
 * 红黑榜取数入参:五个字段与 CRED-14 query 参数一一对应。
 *
 * 全部由调用方传入(不读 URL):`page` / `pageSize` 的缺省与非法值归一由查询层负责
 * (`page` 缺省 1、`pageSize` 缺省 20 且上限 100);`category` 的 trim 归一由本层负责。
 */
export interface RedblackListParams {
  /** 主体类型(服务端筛选) */
  readonly type: RedBlackSubjectType
  /** 红榜 / 黑榜(服务端筛选,切换即重新取第 1 页) */
  readonly listType: RedBlackListType
  /** 品类(自由文本;缺省即不筛,不造「农资/生鲜」下拉枚举) */
  readonly category?: string
  /** 首个渲染的页码(地址栏恢复);缺省 1 */
  readonly page?: number
  /** 每页条数;缺省 20,上限 100 */
  readonly pageSize?: number
}

/** 本页条目:契约 `list` 虽由 PageResult 继承为必填,缺字段时仍兜底空数组,不崩在渲染期 */
const rowsOf = (page: RedBlackPage): readonly RedBlackItem[] => page.list ?? []

/** 空页判定:本页没有上榜条目是「空」态,不是加载态也不是错误态 */
const isEmptyPage = (page: RedBlackPage): boolean => rowsOf(page).length === 0

/**
 * 品类归一:去掉首尾空白,空串 / 纯空白视为「无筛选」。
 *
 * 依据 spec「品类筛选」语义与父 agent 裁决 1:这是**数据层**的保证——即使地址栏里
 * 带着 `?category=%20` 或空串,也 MUST NOT 原样下发给服务端;非空值以 trim 后的文本
 * 下发,于是查询键与请求始终是同一个值。不依赖筛选组件在上游删除参数。
 */
const normalizeCategory = (category: string | undefined): string | undefined => {
  if (category === undefined) return undefined
  const trimmed = category.trim()
  return trimmed === '' ? undefined : trimmed
}

/**
 * 红黑榜分页查询(hook 形式导出,本组唯一的取数入口)。
 *
 * - 查询键 = `queryKeys.cred.listRedblack` + `withQueryParams({ type, listType, category, page, pageSize })`;
 * - `query` 调 `cred.listRedblack`,收到与查询键同一组参数(筛选参数经 `params` 并入,
 *   `page` / `pageSize` 由查询层补充);
 * - 筛选参数变化时查询层把页码归 1,不会先用旧页码发一次请求;
 * - `category` 在数据层先 trim,空串 / 纯空白视为无筛选,不原样下发;
 * - 不传契约没有的「本周」时间窗参数。
 */
export function useRedblackList({
  type,
  listType,
  category,
  page,
  pageSize,
}: RedblackListParams): UseApiPagedQueryResult<RedBlackPage> {
  // 品类在数据层归一(裁决 1):空串 / 纯空白不下发,非空取 trim 后的值
  const normalizedCategory = normalizeCategory(category)
  return useApiPagedQuery<RedBlackPage>({
    queryKey: queryKeys.cred.listRedblack,
    query: ({ page: currentPage, pageSize: currentPageSize }) =>
      credApi.listRedblack({
        page: currentPage,
        pageSize: currentPageSize,
        type,
        listType,
        // 品类缺省(含归一后为空)时不把 `category: undefined` 带到请求上:清空筛选即「参数消失」
        ...(normalizedCategory === undefined ? {} : { category: normalizedCategory }),
      }),
    // 筛选参数经 withQueryParams 并进键;undefined 由查询层丢弃,键与请求保持同一组
    params: { type, listType, category: normalizedCategory },
    pageSize: pageSize ?? DEFAULT_PAGE_SIZE,
    initialPage: page,
    isEmpty: isEmptyPage,
  })
}

export default useRedblackList