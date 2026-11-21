/**
 * 红黑榜榜单列表、分页与四态承载(openspec/changes/add-rankings-page tasks 3.1、3.2、4.1)。
 *
 * 依据:
 * - spec「榜单条目按分档语义呈现且脱敏」:条目呈现服务端返回的脱敏名称、分数与上榜原因;
 *   分档 MUST 由已定档阈值派生,并同时以文字、图标与语义色表达;页面 MUST NOT 持有阈值或色值;
 *   榜单 MUST NOT 显示名次编号,页面 MUST NOT 展示契约未提供的实时排队、降权分流或距离;
 * - spec「空态按分类给出出路」:每个主体类型与红黑组合有独立空态,说明「为什么空」并给出
 *   可行动作(清除品类筛选或去逛找好店),MUST NOT 只显示「暂无数据」;
 * - spec「四态承载不空白」:加载 / 空 / 错误 / 无权限统一由四态容器承载,加载态用与列表同构的
 *   骨架,错误态给出失败原因与重试,四态 MUST NOT 出现空白区域;
 * - design D3:条目映射为 `{ key: subjectId, name, score, metric: reason }`,**不传档位入参**,
 *   档位由 `RankList` 内部按 `getCreditTier` 派生(唯一来源是 `@minsheng/shared` 的阈值);
 * - design D4 / D7 + 父 agent 裁决 1:本组件自持 URL 的 `page` 与取数,不接外部 props;
 *   `type` / `listType` / `category` 从 `useSearchParams` 读取,与 tabs / 筛选组件同一口径;
 * - design D6 + tasks 4.1:**四态复用统一容器** `DataStateBoundary`(不在此自绘 Empty / Result /
 *   整页 Spin)。容器需要 `state` 与 `retry`,而取数归本组件(页面不持筛选与页码状态,D7),
 *   故容器装配在本组件内:页面的列表区域仍是这一个四态容器(父 agent 裁决 1 的组合结果);
 * - 父 agent 裁决 2:URL 是页码的唯一事实源。G1 的 hook 把 `page` 当 `initialPage`
 *   (内部另持翻页状态),故这里做双向同步:
 *   ① 用户翻页 / 空态动作 → 写回 URL;
 *   ② URL 上的 `page` 被外部改变(浏览器前进 / 后退、分享链接)→ effect 把 hook 拉回 URL 值;
 * - 父 agent 裁决 3:空态文案按「主体类型 × 红黑」取 spec 用词,存在品类筛选且为空时优先
 *   按「品类过窄」给文案与「清除品类筛选」动作;
 * - 父 agent 裁决 4:`total=0` 时不渲染分页控件;`total>0` 按服务端 `total` 渲染,`pageSize` 取 20;
 * - 父 agent 裁决 5:不渲染名次 / 距离 / 排队;`reason` 为空时 `metric` 传原值,不补文案。
 *
 * tasks 4.1 的四条注意:
 * 1. 加载态用与列表同构的骨架,不用整页 Spin:`Skeleton` 的表格形态关掉表头、列数为 1,
 *    即「一行一个占位块」的列表形态;行数取页大小(20),与满页条目量级一致,
 *    容器节点在加载 / 成功之间不替换,数据到达不发生结构位移(spec「加载不跳动」);
 * 2. 空态标题一律取 `getRankingsEmptyCopy`(G5 已定的三段文案,唯一出口),只把标题与动作
 *    放进容器的 `emptyTitle` / `emptyAction` 槽位,本文件不复制文案、不出现通用「该区域暂无数据」;
 * 3. 错误态按 `ApiError.kind` 给提示并保留重试:kind → 可用动作的映射由 `DataStateBoundary`
 *    内的 `FAILURE_HINT` 唯一提供,本文件只给页面级标题槽位 `errorTitle` 与 `onRetry`,
 *    **不复制一份 kind 文案表**;
 * 4. 无权限态只在 403 时出现:`ApiError.kind === 'forbidden'` 由 api-client 的 `fromError`
 *    单独映射成 `forbidden` 状态,401(`unauthenticated`)仍落 `error` 状态并给重试。
 *    本文件不新造 401 / 403 分支,直接复用容器的既有约定。
 *
 * 不在本组范围:筛选组件(tabs / 品类)与路由映射。
 */
import { useCallback, useEffect, useMemo } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Pagination, RankList, designTokens } from '@minsheng/ui'
import type { RankListItem } from '@minsheng/ui'
import { DataStateBoundary } from '../../components/DataStateBoundary'
import { DEFAULT_LIST_TYPE, DEFAULT_SUBJECT_TYPE } from './RankingsTabs'
import { useRedblackList } from './data/redblack'
import type { RedBlackItem, RedBlackListType, RedBlackSubjectType } from './data/redblack'

/** URL 参数名:与 CRED-14 query 字段同名(design D4),也与 tabs / 筛选组件同一组键 */
const TYPE_KEY = 'type'
const LIST_TYPE_KEY = 'listType'
const CATEGORY_KEY = 'category'
const PAGE_KEY = 'page'

/** 第 1 页:契约页码从 1 开始,非法 / 缺省页码都回落到它(父 agent 裁决 1) */
const FIRST_PAGE = 1

/** 每页条数:design D1 / 父 agent 裁决 4 定的 20,同时是分页控件与加载骨架的行数 */
export const RANKINGS_PAGE_SIZE = 20

/** 「返回红榜」的目标分类:只取契约枚举原值,不新造枚举 */
const RED_LIST_TYPE: RedBlackListType = 'RED'

/**
 * 「去逛找好店」的落点:商户搜索 / 列表(S-01),注册表 `apps/pc/src/routes/registry.ts:142`
 * 登记为 `/shops`,shared、M1。
 *
 * 路由层没有导出 `/shops` 的路径常量(`routes/paths.ts` 只承载角色前缀等基础设施路径),
 * 既有跳转一律用本地 `SHOPS_PATH` 常量 + `Link` 的写法,见
 * `features/home/QuickEntries.tsx:36`、`features/home/RedBlackCard.tsx:54`、
 * `features/shop-detail/ShopPosts.tsx:117`。本文件沿用同一写法与同一落点,
 * 不改 `registry.ts` / `router.tsx`,也不新增公共路由常量(父 agent 裁决:不新增路由常量)。
 * 若 S-01 路径变更,此处与上述三处一并同步。
 */
const SHOPS_PATH = '/shops'

/**
 * 令牌值 `'8px'` → 数值 8。取值只来自 `designTokens`(本文件不写间距 / 行高字面量),
 * 与 `packages/ui` 的 `antdTheme` 用同一手法把令牌转成数值。
 */
const pxOf = (value: string): number => Number.parseInt(value, 10)

/**
 * 列表行的一行「节拍」(pitch = 行盒 + 行间距),逐项对齐 `RankList`(packages/ui)的行盒:
 * - 上下内边距 `designTokens.space['2']`(RankList 行 `paddingBlock`);
 * - 内容行高 `designTokens.lineHeight.body`(行字号取 `fontSize.md` = 14,成对行高 22);
 * - 行间距 `designTokens.space['2']`(RankList 列表 `gap`)。
 * 三个值全部取同一组令牌,不写数字。
 */
const LIST_ROW_PADDING_BLOCK = pxOf(designTokens.space['2'])
const LIST_ROW_LINE_HEIGHT = pxOf(designTokens.lineHeight.body)
const LIST_ROW_GAP = pxOf(designTokens.space['2'])
/** 一行列表占位的高度(含行间距):骨架行要与它等节拍才不位移 */
const LIST_ROW_PITCH = 2 * LIST_ROW_PADDING_BLOCK + LIST_ROW_LINE_HEIGHT + LIST_ROW_GAP

/**
 * 骨架行的盒模型(`Skeleton` 表格形态,packages/ui):
 * 每个单元格 = 上下 `token.paddingSM`(由 `antdTheme` 映射 `designTokens.space['3']`)+
 * 占位条高度 + 底部 1px 行分隔线。单元格内边距与分隔线由 `Skeleton` 固定,本文件不可改,
 * 故用**占位条高度**把骨架行的节拍补到与列表行一致。
 */
const SKELETON_CELL_PADDING_BLOCK = pxOf(designTokens.space['3'])
/** `Skeleton` 行底分隔线的宽度:盒模型的一部分(不是间距令牌,也不是色值),单独登记 */
const SKELETON_ROW_SEPARATOR = 1

/**
 * 骨架占位条高度(px):令 一行骨架 = 一行列表(spec「加载不跳动」)。
 *
 *   LIST_ROW_PITCH(46) = 2 × 12(骨架单元格内边距) + 占位条(21) + 1(分隔线)
 *
 * 不传 `height` 时 `Skeleton` 取 `token.controlHeight`(32) → 每行 57px,
 * 20 行比列表高约 25%(验收者实测),正是本条要修掉的位移来源。
 */
export const RANKINGS_SKELETON_ROW_HEIGHT =
  LIST_ROW_PITCH - 2 * SKELETON_CELL_PADDING_BLOCK - SKELETON_ROW_SEPARATOR

/** 榜单区域的区域名:四态容器提供唯一地标,页面不再另包 section(避免同名地标嵌套) */
const REGION_LABEL = '榜单列表'

/** 四态容器的结构标识:状态切换时容器不换,断言据此取同一个区域(spec「加载不跳动」) */
const REGION_TEST_ID = 'rankings-list'

/**
 * 错误态标题槽位(tasks 4.1「给出页面级文案」):只替换标题;
 * 失败原因(`error.message`)、`ApiError.kind` 对应的可用动作与 traceId 仍由容器渲染。
 */
const ERROR_TITLE = '榜单加载失败'

/** 主体类型合法值:键集与契约 `ScoreSubjectType` 同集,非法值回落缺省(design D4) */
const SUBJECT_TYPES = [
  'MERCHANT',
  'PERSON',
  'SUPPLIER',
] as const satisfies readonly RedBlackSubjectType[]

/** 红黑分类合法值:键集与契约 `listType` 同集 */
const LIST_TYPES = ['RED', 'BLACK'] as const satisfies readonly RedBlackListType[]

/** 读 `type`:缺参或非法回落 `MERCHANT`;只在读取侧回落,不回写地址栏(与 tabs 同口径) */
const parseSubjectType = (value: string | null): RedBlackSubjectType =>
  value !== null && (SUBJECT_TYPES as readonly string[]).includes(value)
    ? (value as RedBlackSubjectType)
    : DEFAULT_SUBJECT_TYPE

/** 读 `listType`:缺参或非法回落 `RED`;只在读取侧回落,不回写地址栏 */
const parseListType = (value: string | null): RedBlackListType =>
  value !== null && (LIST_TYPES as readonly string[]).includes(value)
    ? (value as RedBlackListType)
    : DEFAULT_LIST_TYPE

/**
 * 读 `category`:空串 / 纯空白等同「无品类筛选」,归一为 `undefined`
 * (筛选组件清空时删除参数;外部链接写了空值时也不把空串发到服务端)。
 */
const parseCategory = (value: string | null): string | undefined =>
  value === null || value.trim() === '' ? undefined : value

/**
 * 读 `page`:缺省 / 非正整数 / 非有限值一律回落第 1 页(父 agent 裁决 1)。
 * 只接受十进制正整数形态(拒绝 `1.5` / `+2` / `abc` / `0` / 负数),不抛错。
 * 与 tabs 的非法筛选值一样,只在读取侧回落,不改写用户地址栏。
 */
export function parsePage(value: string | null): number {
  if (value === null || !/^\d+$/.test(value)) return FIRST_PAGE
  const page = Number(value)
  return Number.isSafeInteger(page) && page >= FIRST_PAGE ? page : FIRST_PAGE
}

/**
 * 契约条目 → `RankList` 条目(design D3)。
 *
 * - `key` 用 `subjectId`(唯一且稳定);
 * - `name` 原样透传,不还原、不拼接、不二次脱敏;
 * - `score` 原样透传,档位由 `RankList` 按 `getCreditTier` 派生,本文件不传档位;
 * - `metric` 用 `reason`;`reason` 为空(undefined / 空串)时传原值,但 `RankList`
 *   对空值不渲染该槽位,页面不补「暂无说明」之类占位文案(父 agent 裁决 5)。
 */
export function toRankListItems(rows: readonly RedBlackItem[]): RankListItem[] {
  return rows.map((item) => ({
    key: item.subjectId,
    name: item.name,
    score: item.score,
    metric: item.reason,
  }))
}

/** 成功态纵向节奏:列表与分页之间只取令牌间距 */
const REGION_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}
/** 分页右对齐 */
const PAGER_STYLE: CSSProperties = { display: 'flex', justifyContent: 'flex-end' }

/** 空态动作种类:清除品类筛选 / 返回红榜 / 去逛找好店 */
export type RankingsEmptyAction = 'clear-category' | 'back-to-red' | 'browse-shops'

/** 空态文案与动作(纯数据):容器空态槽位与直接渲染共用同一份口径 */
export interface RankingsEmptyCopy {
  /** 空态标题:讲清「为什么空」,取 spec 用词 */
  readonly title: string
  /** 动作文案 */
  readonly actionLabel: string
  /** 动作种类:决定由哪个回调处理 */
  readonly action: RankingsEmptyAction
}

/**
 * 空态文案(父 agent 裁决 3,取 spec 用词,不另造):
 * - 存在品类筛选且为空 → 「当前品类下没有条目」+「清除品类筛选」(筛选过窄优先);
 * - 黑榜为空 → 「该类型暂无黑榜条目」+「返回红榜」;
 * - 红榜为空 → 「该类型暂无红榜条目」+「去逛找好店」。
 */
export function getRankingsEmptyCopy(
  listType: RedBlackListType,
  hasCategory: boolean,
): RankingsEmptyCopy {
  if (hasCategory) {
    return {
      title: '当前品类下没有条目',
      actionLabel: '清除品类筛选',
      action: 'clear-category',
    }
  }
  if (listType === 'BLACK') {
    return { title: '该类型暂无黑榜条目', actionLabel: '返回红榜', action: 'back-to-red' }
  }
  return { title: '该类型暂无红榜条目', actionLabel: '去逛找好店', action: 'browse-shops' }
}

/** 空态动作的处理回调(由列表容器按 URL 自持能力注入) */
export interface RankingsEmptyHandlers {
  /** 清除品类筛选并回到第 1 页 */
  readonly onClearCategory: () => void
  /** 切回红榜并回到第 1 页 */
  readonly onBackToRed: () => void
}

/** `resolveRankingsEmptySlots` 入参:空态成因(榜单类型 + 是否带品类)与动作回调 */
export interface RankingsEmptySlotInput extends RankingsEmptyHandlers {
  readonly listType: RedBlackListType
  readonly hasCategory: boolean
}

/**
 * 空态槽位:标题与动作节点,直接交给 `DataStateBoundary` 的 `emptyTitle` / `emptyAction`。
 *
 * tasks 4.1 注意 2 / 父 agent 裁决 4:文案只在 `getRankingsEmptyCopy` 一处,本函数只把
 * 动作种类映射成按钮;**不渲染自己的 Empty 容器**,避免同一空态出现第二套实现。
 */
export interface RankingsEmptySlots {
  readonly title: string
  readonly action: ReactNode
}

export function resolveRankingsEmptySlots(input: RankingsEmptySlotInput): RankingsEmptySlots {
  const copy = getRankingsEmptyCopy(input.listType, input.hasCategory)
  // 三条空态出路都必须可行动(spec「空态按分类给出出路」MUST):
  // 「清除品类筛选」「返回红榜」改写地址栏参数,「去逛找好店」用既有 `Link` 惯例跳 S-01 `/shops`。
  // 「去逛找好店」曾是禁用按钮(不可跃迁),已按 spec 改为真实跳转。
  const action =
    copy.action === 'clear-category' ? (
      <button type="button" onClick={input.onClearCategory}>
        {copy.actionLabel}
      </button>
    ) : copy.action === 'back-to-red' ? (
      <button type="button" onClick={input.onBackToRed}>
        {copy.actionLabel}
      </button>
    ) : (
      <Link to={SHOPS_PATH}>{copy.actionLabel}</Link>
    )

  return { title: copy.title, action }
}

/** 成功态列表:契约条目原样交给公共层 `RankList`,档位与配色全部由它派生 */
export interface RankingsItemsProps {
  readonly items: readonly RedBlackItem[]
}

/** 成功态列表主体(可被四态容器直接包裹;本单元不取数、不判状态) */
export function RankingsItems({ items }: RankingsItemsProps) {
  const rankItems = useMemo(() => toRankListItems(items), [items])
  return <RankList items={rankItems} testId="rankings-rank-list" />
}

/** 分页控件:页码状态由调用方持有,本单元只上报目标页 */
export interface RankingsPaginationProps {
  /** 服务端 `total`,空榜时为 0 */
  readonly total: number
  /** 当前页码 */
  readonly page: number
  /** 每页条数,缺省 20(父 agent 裁决 4) */
  readonly pageSize?: number
  /** 页码变化回调(本单元不发请求) */
  readonly onChange: (page: number) => void
}

export function RankingsPagination({
  total,
  page,
  pageSize = RANKINGS_PAGE_SIZE,
  onChange,
}: RankingsPaginationProps) {
  // total=0 时只显示空态、不渲染分页控件(父 agent 裁决 4);total>0 时按服务端 total 渲染
  if (total <= 0) return null

  return (
    <div data-testid="rankings-pagination" style={PAGER_STYLE}>
      <Pagination
        current={page}
        pageSize={pageSize}
        total={total}
        // 每页条数固定 20:契约未要求页大小可选,关掉切换器避免出现第二套分页口径
        showSizeChanger={false}
        onChange={onChange}
      />
    </div>
  )
}

/**
 * 红黑榜列表容器:自持 URL 页码与取数(父 agent 裁决 1),四态交统一容器承载。
 *
 * 容器就是本区域的唯一地标(`section`,区域名「榜单列表」),加载 / 空 / 错误 / 无权限 /
 * 成功五种渲染都发生在同一个 `section` 下,切换状态不替换容器节点(spec「加载不跳动」)。
 */
export function RankingsList() {
  const [searchParams, setSearchParams] = useSearchParams()

  // 筛选与页码一律从地址栏派生:刷新、前进 / 后退、分享链接都得到同一组参数(design D4 / D7)
  const urlPage = parsePage(searchParams.get(PAGE_KEY))
  const type = parseSubjectType(searchParams.get(TYPE_KEY))
  const listType = parseListType(searchParams.get(LIST_TYPE_KEY))
  const category = parseCategory(searchParams.get(CATEGORY_KEY))

  // 取数:首个渲染页码取地址栏,之后翻页状态由 hook 持有(与 G1 的 `initialPage` 口径一致)
  const { state, page, pageSize, setPage, retry } = useRedblackList({
    type,
    listType,
    category,
    page: urlPage,
    pageSize: RANKINGS_PAGE_SIZE,
  })

  // ② URL → hook:外部改变 `page`(前进 / 后退、分享链接、其它组件改写)时把 hook 拉到 URL 值。
  // 用户点击分页时下面会同时更新 URL 与 hook,二者一致,此 effect 不会重复触发。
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

  // ① hook 页码 → URL:翻页是一次可回退的浏览动作,用 push(默认)让浏览器后退能回到上一页
  const goToPage = useCallback(
    (next: number) => {
      if (next === urlPage) return
      setPage(next)
      writeSearchParams((params) => params.set(PAGE_KEY, String(next)))
    },
    [setPage, urlPage, writeSearchParams],
  )

  // 「清除品类筛选」:删除 `category` 并回到第 1 页(筛选变化 MUST 从第 1 页重新取数)
  const clearCategory = useCallback(() => {
    writeSearchParams((params) => {
      params.delete(CATEGORY_KEY)
      params.set(PAGE_KEY, String(FIRST_PAGE))
    })
  }, [writeSearchParams])

  // 「返回红榜」:把 `listType` 置 RED 并回到第 1 页,其余筛选(品类)原样保留
  const backToRed = useCallback(() => {
    writeSearchParams((params) => {
      params.set(LIST_TYPE_KEY, RED_LIST_TYPE)
      params.set(PAGE_KEY, String(FIRST_PAGE))
    })
  }, [writeSearchParams])

  // 空态槽位:标题与动作全部来自 G5 的唯一出口,本组件不复制文案(tasks 4.1 注意 2)
  const empty = resolveRankingsEmptySlots({
    listType,
    hasCategory: category !== undefined,
    onClearCategory: clearCategory,
    onBackToRed: backToRed,
  })

  return (
    <DataStateBoundary
      state={state}
      label={REGION_LABEL}
      testId={REGION_TEST_ID}
      // 加载骨架与列表同构:一行一个占位块、行数取页大小(20),不用整页 Spin(tasks 4.1 注意 1);
      // `height` 让骨架行与列表行同节拍(见 RANKINGS_SKELETON_ROW_HEIGHT),20 行骨架与满页列表同高,
      // 数据到达时不发生结构位移(spec「加载不跳动」)
      shape={{
        rows: RANKINGS_PAGE_SIZE,
        columns: 1,
        header: false,
        height: RANKINGS_SKELETON_ROW_HEIGHT,
      }}
      // 错误态:重试动作来自查询层的 refetch,点击可重入且每次只发一次请求(spec「请求失败可重试」)
      onRetry={retry}
      errorTitle={ERROR_TITLE}
      // 空态:标题 / 动作只走容器槽位;不传标题时容器才会落通用「该区域暂无数据」
      emptyTitle={empty.title}
      emptyAction={empty.action}
    >
      {(result) => (
        <div style={REGION_STYLE}>
          <RankingsItems items={result.list ?? []} />
          <RankingsPagination
            total={result.total}
            page={page}
            pageSize={pageSize}
            onChange={goToPage}
          />
        </div>
      )}
    </DataStateBoundary>
  )
}

export default RankingsList