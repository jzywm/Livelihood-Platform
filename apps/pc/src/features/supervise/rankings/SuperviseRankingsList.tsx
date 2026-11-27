/**
 * 监管端红黑榜榜单区域(R-22 · 任务 4.2 / 5.1;design.md D3)。
 *
 * 为什么不直接用消费者端的 `RankingsList`(父 agent Ruling 3 与写域约束):
 * - 任务 5.1 要求「榜单请求 forbidden 时只把榜单区域换成 `RestrictedNotice`,页头与两组筛选仍在」;
 *   消费者端 `RankingsList` 的 forbidden 分支由 `DataStateBoundary` 自带,且**不含 traceId**;
 * - `features/rankings/**` 不在本组写域,不能就地改造,因此监管端在同一目录内组装自己的容器:
 *   取数仍复用 `useRedblackList`(`./data.ts` 再读回 forbidden 的原始错误),列表 / 分页 / 空态
 *   文案与骨架高度仍复用 `features/rankings/RankingsList` 的既有导出,不复制榜单呈现;
 * - 地址栏同步逻辑与消费者端逐句一致(URL 是页码唯一事实源,翻页 push 历史),避免两种口径。
 *   这是本组唯一的结构性重复,已在交付 DEVIATION 登记;`features/rankings` 可写时应合并回一处。
 *
 * 只读硬约束:不提供任何新增 / 撤销 / 复核 / 编辑 / 删除入口(任务 4.1)。
 */
import { useCallback, useEffect } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { designTokens } from '@minsheng/ui'
import { DataStateBoundary } from '../../../components/DataStateBoundary'
import {
  RANKINGS_PAGE_SIZE,
  RANKINGS_SKELETON_ROW_HEIGHT,
  RankingsItems,
  RankingsPagination,
  parsePage,
  resolveRankingsEmptySlots,
} from '../../rankings/RankingsList'
import { DEFAULT_LIST_TYPE, DEFAULT_SUBJECT_TYPE } from '../../rankings/RankingsTabs'
import { RestrictedNotice, describeRestrictionState } from '../shared'
import { useSuperviseRedblackList } from './data'
import type {
  RedBlackListType,
  RedBlackPage,
  RedBlackSubjectType,
} from '../../rankings/data/redblack'

/** URL 参数名:与 CRED-14 query 字段同名,也与 tabs / 筛选组件同一组键 */
const TYPE_KEY = 'type'
const LIST_TYPE_KEY = 'listType'
const CATEGORY_KEY = 'category'
const PAGE_KEY = 'page'

/** 第 1 页:契约页码从 1 开始 */
const FIRST_PAGE = 1

/** 「返回红榜」的目标分类:只取契约枚举原值 */
const RED_LIST_TYPE: RedBlackListType = 'RED'

/** 榜单区域的区域名:四态容器提供唯一地标 */
const REGION_LABEL = '榜单列表'

/** 区域结构标识:与消费者端同一标识,状态切换时容器不换 */
const REGION_TEST_ID = 'rankings-list'

/** 错误态标题槽位:失败原因、kind 提示与 traceId 仍由容器渲染 */
const ERROR_TITLE = '榜单加载失败'

/** 成功态纵向节奏:列表与分页之间只取令牌间距 */
const REGION_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

/** 主体类型合法值:键集与契约 `ScoreSubjectType` 同集 */
const SUBJECT_TYPES = [
  'MERCHANT',
  'PERSON',
  'SUPPLIER',
] as const satisfies readonly RedBlackSubjectType[]

/** 红黑分类合法值:键集与契约 `listType` 同集 */
const LIST_TYPES = ['RED', 'BLACK'] as const satisfies readonly RedBlackListType[]

/** 读 `type`:缺参或非法回落缺省;只在读取侧回落,不回写地址栏 */
const parseSubjectType = (value: string | null): RedBlackSubjectType =>
  value !== null && (SUBJECT_TYPES as readonly string[]).includes(value)
    ? (value as RedBlackSubjectType)
    : DEFAULT_SUBJECT_TYPE

/** 读 `listType`:缺参或非法回落缺省;只在读取侧回落,不回写地址栏 */
const parseListType = (value: string | null): RedBlackListType =>
  value !== null && (LIST_TYPES as readonly string[]).includes(value)
    ? (value as RedBlackListType)
    : DEFAULT_LIST_TYPE

/** 读 `category`:空串 / 纯空白等同「无品类筛选」 */
const parseCategory = (value: string | null): string | undefined =>
  value === null || value.trim() === '' ? undefined : value

/**
 * 监管端榜单区域:页头与两组筛选由 `SuperviseRankingsView` 提供,本文件只负责榜单区域。
 * forbidden 时只替换本区域;加载 / 空 / 错误 / 成功仍由统一四态容器承载。
 */
export function SuperviseRankingsList() {
  const [searchParams, setSearchParams] = useSearchParams()

  const urlPage = parsePage(searchParams.get(PAGE_KEY))
  const type = parseSubjectType(searchParams.get(TYPE_KEY))
  const listType = parseListType(searchParams.get(LIST_TYPE_KEY))
  const category = parseCategory(searchParams.get(CATEGORY_KEY))

  const { state, page, pageSize, setPage, retry, restrictedError } = useSuperviseRedblackList({
    type,
    listType,
    category,
    page: urlPage,
    pageSize: RANKINGS_PAGE_SIZE,
  })

  // URL → hook:外部改变 `page`(前进 / 后退、分享链接)时把 hook 拉到 URL 值
  useEffect(() => {
    if (page === urlPage) return
    setPage(urlPage)
  }, [page, setPage, urlPage])

  /** 改写地址栏:保留其它组件自持的参数,只动调用方指定的键 */
  const writeSearchParams = useCallback(
    (mutate: (next: URLSearchParams) => void) => {
      const next = new URLSearchParams(searchParams)
      mutate(next)
      setSearchParams(next)
    },
    [searchParams, setSearchParams],
  )

  // hook 页码 → URL:翻页是一次可回退的浏览动作,用 push 让浏览器后退能回到上一页
  const goToPage = useCallback(
    (next: number) => {
      if (next === urlPage) return
      setPage(next)
      writeSearchParams((params) => params.set(PAGE_KEY, String(next)))
    },
    [setPage, urlPage, writeSearchParams],
  )

  // 「清除品类筛选」:删除 `category` 并回到第 1 页
  const clearCategory = useCallback(() => {
    writeSearchParams((params) => {
      params.delete(CATEGORY_KEY)
      params.set(PAGE_KEY, String(FIRST_PAGE))
    })
  }, [writeSearchParams])

  // 「返回红榜」:把 `listType` 置 RED 并回到第 1 页,其余筛选原样保留
  const backToRed = useCallback(() => {
    writeSearchParams((params) => {
      params.set(LIST_TYPE_KEY, RED_LIST_TYPE)
      params.set(PAGE_KEY, String(FIRST_PAGE))
    })
  }, [writeSearchParams])

  const empty = resolveRankingsEmptySlots({
    listType,
    hasCategory: category !== undefined,
    onClearCategory: clearCategory,
    onBackToRed: backToRed,
  })

  // 服务端拒绝(业务码 2002):只替换榜单区域,页头 h1 与两组筛选仍在,不整页拦截;
  // 原因 / traceId 取原始 ApiError,缺原始错误时用 state.message 兜底(任务 5.1)。
  if (state.status === 'forbidden') {
    const restriction = describeRestrictionState(state.message, restrictedError)
    return (
      <section aria-label={REGION_LABEL} data-testid={REGION_TEST_ID} data-state="forbidden">
        <RestrictedNotice subject={REGION_LABEL} restriction={restriction} />
      </section>
    )
  }

  const renderSuccess = (result: RedBlackPage): ReactNode => (
    <div style={REGION_STYLE}>
      <RankingsItems items={result.list ?? []} />
      <RankingsPagination
        total={result.total}
        page={page}
        pageSize={pageSize}
        onChange={goToPage}
      />
    </div>
  )

  return (
    <DataStateBoundary
      state={state}
      label={REGION_LABEL}
      testId={REGION_TEST_ID}
      shape={{
        rows: RANKINGS_PAGE_SIZE,
        columns: 1,
        header: false,
        height: RANKINGS_SKELETON_ROW_HEIGHT,
      }}
      onRetry={retry}
      errorTitle={ERROR_TITLE}
      emptyTitle={empty.title}
      emptyAction={empty.action}
    >
      {renderSuccess}
    </DataStateBoundary>
  )
}

export default SuperviseRankingsList