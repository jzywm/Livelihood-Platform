/**
 * 找好店空态(openspec 变更 add-shops-page · 任务 4.1;
 * spec shared-shops-list「空态说明原因并可恢复」,design.md D4 / D7 / D8 / D10)。
 *
 * 职责边界(D7):空态的三个槽位(`emptyTitle` / `emptyDescription` / `emptyAction`)由本模块
 * **计算**,真正承载四态的是页面层的 `DataStateBoundary`。本模块不取数、不渲染 `Empty` 容器,
 * 也不自行判断请求状态——避免同一套空态文案在容器与页面各写一份。
 *
 * 成因分两支:
 *
 * A. 页码越界(D10,优先级最高,先于 D8 的三类成因):
 *    地址栏 `page > 1` 而当前页没有商户。成因是页码本身,不是筛选过窄、也不是区域未覆盖,
 *    所以文案与动作都不同:给「回到第 1 页」(写回 `page=1`,push),不给「清除筛选条件」
 *    (清空筛选没用),也不套用「位置未覆盖」的说明。
 *
 * B. D8 三类成因(优先级从高到低):
 *    1. `keyword` 非空 → 筛选过窄(FILTER_TOO_NARROW);
 *    2. 否则 `category` 非空 → 品类无商户(CATEGORY_EMPTY);
 *    3. 否则 `minScore > 0` → 筛选过窄(FILTER_TOO_NARROW);
 *    4. 否则 → 位置未覆盖(REGION_UNCOVERED)。
 *    契约 CRED-02 没有坐标入参,「位置未覆盖」只能按「没有任何已启用筛选仍为空」判定
 *    (design.md D8 已裁定,不自造位置参数)。
 *
 * 动作分级(D8):
 * - FILTER_TOO_NARROW / CATEGORY_EMPTY:主行动「清除筛选条件」+ 次行动「看红黑榜」;
 * - REGION_UNCOVERED:只有「看红黑榜」——本来没有筛选可清,**不渲染**清除按钮;
 * - 「恢复上次筛选」是 D4 要求的「清除后可恢复」出口:只要组件内还留有上一轮快照
 *   (`hasLastFilters`)就渲染,不受成因限制。REGION_UNCOVERED 往往正是刚清除筛选后的状态,
 *   若在这里隐藏它,D4 的恢复路径就没有入口(取舍见交付说明)。
 *
 * 「让助手帮找」在 M1 没有全局助手打开出口(助手抽屉状态在 RootLayout 内部自持),
 * 故 D8 三类成因都在说明后追加一行灰色**说明性文字**,不做按钮(design.md D8);
 * 页码越界与「找店」无关,不追加这行。
 *
 * 跳转口径:红黑榜只到 S-04 `/rankings`(与 `routes/registry.ts` 的 S-04 一致),
 * MUST NOT 指向未交付的 S-03 / S-06;路径只在本文件出现一处。
 */
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { designTokens } from '@minsheng/ui'
import type { ShopsListParams } from './data/merchants'

/** D8 空态三类成因(字符串常量即断言口径,不做 i18n 键) */
export type ShopsEmptyCause = 'FILTER_TOO_NARROW' | 'CATEGORY_EMPTY' | 'REGION_UNCOVERED'

/**
 * 空态全成因:在 D8 三类之外,补 D10 的页码越界分支。
 *
 * `ShopsEmptyCause` 的类型成员保持派发单原样(不动 D8 口径),越界单独成一个成员,
 * 由页面按 `isEmptyPage` / 空态状态先判它、再落到 `resolveEmptyCause`。
 */
export type ShopsEmptyKind = ShopsEmptyCause | 'PAGE_OUT_OF_RANGE'

/** 红黑榜公示页(S-04)路径:本文件唯一一处,避免各动作各写一份 */
const RANKINGS_PATH = '/rankings'

/** 说明后的灰色提示:说明性文字,不是按钮(design.md D8,M1 无全局助手出口) */
const ASSISTANT_HINT = '也可以问助手帮你找'

/** 灰色提示样式:字号与「辅助文字」色取设计令牌,不写字号 / 色值字面量 */
const HINT_STYLE = {
  display: 'block',
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textSecondary,
} as const

/** 每种成因的标题与说明(文案为任务 Ruling 逐字给定,不得改写) */
interface ShopsEmptyCopy {
  readonly title: string
  readonly description: string
  /** 说明后是否追加「也可以问助手帮你找」(D8 三类;页码越界不追加,理由见文件头) */
  readonly withAssistantHint: boolean
}

const EMPTY_COPY: Record<ShopsEmptyKind, ShopsEmptyCopy> = {
  FILTER_TOO_NARROW: {
    title: '没有符合条件的店',
    description: '当前关键词或信用下限把结果收窄到 0 家，可以放宽条件再找',
    withAssistantHint: true,
  },
  CATEGORY_EMPTY: {
    title: '这个品类暂时还没有商户',
    description: '当前区域还没有该品类的入驻商户，换个品类或看看红黑榜',
    withAssistantHint: true,
  },
  REGION_UNCOVERED: {
    title: '你所在区域还没有覆盖',
    description: '当前区域暂未覆盖商户，可以先看红黑榜，或问问助手帮你找',
    withAssistantHint: true,
  },
  PAGE_OUT_OF_RANGE: {
    title: '这一页没有商户',
    description: '页码超出范围，回到第 1 页继续找',
    withAssistantHint: false,
  },
}

/**
 * 该成因是否给「清除筛选条件」。
 * REGION_UNCOVERED 为 false:没有筛选可清,给清除按钮会让用户以为自己在筛选态里;
 * PAGE_OUT_OF_RANGE 同样为 false:空的原因在页码,清空筛选解决不了(D10)。
 */
const ALLOWS_CLEAR: Record<ShopsEmptyKind, boolean> = {
  FILTER_TOO_NARROW: true,
  CATEGORY_EMPTY: true,
  REGION_UNCOVERED: false,
  PAGE_OUT_OF_RANGE: false,
}

/**
 * 地址栏页码是否已越过服务端总数对应的末页(纯函数,便于单测)。
 *
 * 语义是「页码越界」:`page <= 1` 永远不算越界(第 1 页为空是真正的空结果,归 D8);
 * `total=0` 时任何 `page > 1` 都越界。
 *
 * 页面还会把「当前请求态为空」作为同一分支的入口(design D10 判定:page>1 且当前页为空),
 * 因此本函数只负责「按总数算已越界」这一半,不自作主张读请求态。
 */
export function isEmptyPage(
  params: Pick<ShopsListParams, 'page'>,
  total: number,
  pageSize: number,
): boolean {
  const page = params.page
  if (!Number.isInteger(page) || page <= 1) return false
  // 页量护栏:非法 / 非正页量按 1 处理,避免除零与负末页
  const size = Number.isFinite(pageSize) && pageSize > 0 ? Math.floor(pageSize) : 1
  const lastPage = Math.max(1, Math.ceil(Math.max(0, total) / size))
  return page > lastPage
}

/**
 * 由已启用筛选项判定空态成因(design.md D8;优先级从高到低)。
 *
 * 入参只取三个筛选项:页码与页量不影响「为什么空」,传进来只会让判定多出无意义的依赖;
 * 页码越界由 `isEmptyPage` + 页面先判(D10),本函数因此只返回 D8 的三类。
 */
export function resolveEmptyCause(
  params: Pick<ShopsListParams, 'keyword' | 'category' | 'minScore'>,
): ShopsEmptyCause {
  // 1) 关键词优先级最高:用户明确输入了词,空结果就是「这个词没搜到」
  if ((params.keyword ?? '').trim() !== '') return 'FILTER_TOO_NARROW'
  // 2) 只有品类:供给侧没有该品类,不是用户条件过窄
  if ((params.category ?? '').trim() !== '') return 'CATEGORY_EMPTY'
  // 3) 只设了信用下限:同样是条件过窄,可用「放宽条件」的同一套动作
  if ((params.minScore ?? 0) > 0) return 'FILTER_TOO_NARROW'
  // 4) 没有任何筛选仍为空:当前区域没有可展示商户(契约无坐标,只能这样判定)
  return 'REGION_UNCOVERED'
}

export interface ShopsEmptySlotsOptions {
  /** 已判定的成因(含 D10 的页码越界) */
  readonly cause: ShopsEmptyKind
  /** 是否留有上一轮筛选快照(决定「恢复上次筛选」是否出现) */
  readonly hasLastFilters: boolean
  /** 清除全部筛选(由页面接到 `useShopsQueryParams().resetFilters`,push 一条新历史) */
  readonly onClearFilters: () => void
  /** 恢复上一轮筛选(由页面接到 `useShopsQueryParams().restoreLastFilters`) */
  readonly onRestoreLastFilters: () => void
  /** 回到第 1 页(由页面接到 `useShopsQueryParams().setPage(1)`,push 一条新历史;D10) */
  readonly onGoToFirstPage: () => void
}

/** 交给 `DataStateBoundary` 的三个空态槽位 */
export interface ShopsEmptySlots {
  readonly title: ReactNode
  readonly description: ReactNode
  readonly action: ReactNode
}

/**
 * 计算空态槽位:标题 / 说明(含灰色助手提示)/ 分级动作。
 *
 * 说明里不用 `<p>` / `<h3>` 等块级元素:`DataStateBoundary` 已把 `emptyDescription`
 * 放进 `<p>` 内,再嵌块级元素会产生非法嵌套;灰色提示用 `display:block` 的 `span` 换行。
 */
export function resolveShopsEmptySlots({
  cause,
  hasLastFilters,
  onClearFilters,
  onRestoreLastFilters,
  onGoToFirstPage,
}: ShopsEmptySlotsOptions): ShopsEmptySlots {
  const copy = EMPTY_COPY[cause]

  const description = copy.withAssistantHint ? (
    <>
      {copy.description}
      <span style={HINT_STYLE}>{ASSISTANT_HINT}</span>
    </>
  ) : (
    copy.description
  )

  // 页码越界是独立成因:只给「回到第 1 页」,不给清除筛选、不套用区域未覆盖的动作(D10)
  const action =
    cause === 'PAGE_OUT_OF_RANGE' ? (
      <button type="button" onClick={onGoToFirstPage}>
        回到第 1 页
      </button>
    ) : (
      <>
        {ALLOWS_CLEAR[cause] ? (
          <button type="button" onClick={onClearFilters}>
            清除筛选条件
          </button>
        ) : null}
        <Link to={RANKINGS_PATH}>看红黑榜</Link>
        {hasLastFilters ? (
          <button type="button" onClick={onRestoreLastFilters}>
            恢复上次筛选
          </button>
        ) : null}
      </>
    )

  return { title: copy.title, description, action }
}

export default resolveShopsEmptySlots