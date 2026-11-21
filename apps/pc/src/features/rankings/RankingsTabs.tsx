/**
 * 红黑榜「主体类型 tabs」与「红榜 / 黑榜切换」(openspec/changes/add-rankings-page tasks 2.1、2.2)。
 *
 * 依据:
 * - spec「榜单按主体类型与红黑分类取数」:`type`(`MERCHANT` / `PERSON` / `SUPPLIER`)与
 *   `listType`(`RED` / `BLACK`)都是**服务端筛选**参数;筛选变化 MUST 从第 1 页重新取数,
 *   当前筛选 MUST 可从地址栏恢复;
 * - design D2:不按分数重分红黑榜,切换即换一组服务端参数;
 * - design D4:缺省 `type=MERCHANT`、`listType=RED`,非法枚举回落缺省、不抛错;
 * - design D7 与父 agent 裁决 1:URL 由本组件自持(`useSearchParams`),不接收 props,
 *   页面装配(`RankingsPage.tsx`)不做筛选状态转发;
 * - tasks 2.1 注意 1:三个取值直接取契约 `ScoreSubjectType`,不新造中文枚举;
 * - tasks 2.1 注意 2 / 父 agent 裁决 2:非法 `type` 回落 `MERCHANT`、非法 `listType` 回落 `RED`,
 *   且都**不写回地址栏**(非法值只在读取侧回落,不改写用户地址);
 * - tasks 2.1 注意 3、2.2 注意 2 / 父 agent 裁决 3:切换任一 tab 或红黑榜都把 `page` 写回 1;
 * - tasks 2.1 注意 4:不显示各 tab 的条目数(CRED-14 出参没有 count 字段);
 * - 父 agent 裁决 5:文案为「商户 / 人员 / 供应商」与「红榜 / 黑榜」。
 *
 * 职责边界(父 agent 裁决 4):
 * - 本组件只把 `type` / `listType` / `page` 落到地址栏,不取数、不渲染条目、不做任何数据过滤;
 * - 「列表只含服务端返回的黑榜条目」「空榜与加载中分开」「不把红榜条目改名当黑榜」由列表侧
 *   按同一组 URL 参数取数时保证,不在本组件内补齐。
 *
 * 控件形态:`@minsheng/ui` 目前没有 Tabs / Segmented 导出,故按
 * `apps/docs/03-组件与交互规范.md` §127(语义化 `button`、不用 `div` 堆交互)以原生
 * `button` + `aria-pressed` 的互斥按钮组作最小可访问实现;颜色 / 圆角 / 间距 / 线宽全部取
 * `@minsheng/ui` 的令牌,页面层既禁直连 antd,也不写色值、间距与边框宽度字面量。
 *
 * 为什么不是 tablist / tabpanel(验收 G3-6 裁决 1)::本组件是**筛选器**,两组按钮共同作用于
 * 同一份榜单数据,并没有「每个 tab 对应一块独立面板」的结构;若强行加 `role="tab"` 就必须
 * 造一个并不存在的 tabpanel 语义,反而误导读屏。故用 `role="group"` + `aria-pressed`
 * 表达「当前生效的筛选项」,与仓库既有 `FilterBar` 的筛选器语义同源。
 */
import type { CSSProperties } from 'react'
import { useSearchParams } from 'react-router-dom'
import { designTokens, useThemeToken } from '@minsheng/ui'
import type { cred } from '@minsheng/api-client/src/generated'

/** 主体类型:直接取契约生成物的枚举类型,不手写同形联合(tasks 2.1 注意 1) */
type ScoreSubjectType = cred.components['schemas']['ScoreSubjectType']

/** 红黑分类:从契约红黑榜条目字段派生(与 CRED-14 query 的 `listType` 是同一份语义) */
type RedBlackListType = cred.components['schemas']['RedBlackItem']['listType']

/** URL 参数名:与 CRED-14 query 字段同名(design D4) */
const TYPE_KEY = 'type'
const LIST_TYPE_KEY = 'listType'
const PAGE_KEY = 'page'

/** 第 1 页取值:URL 参数是字符串,与列表侧的 `page` 读写口径一致 */
const FIRST_PAGE = '1'

/**
 * 缺省筛选(design D4):地址栏缺参或枚举非法时的回落值。
 * 回落只影响本组件的选中态与下游读取口径,MUST NOT 写回地址栏(父 agent 裁决 2)。
 */
export const DEFAULT_SUBJECT_TYPE: ScoreSubjectType = 'MERCHANT'
export const DEFAULT_LIST_TYPE: RedBlackListType = 'RED'

/**
 * 主体类型 tab:键集由 `satisfies Record<ScoreSubjectType, string>` 强制穷尽契约三值
 * (契约新增第四个取值时编译期报错,不会静默漏一个 tab),顺序即呈现顺序。
 */
const SUBJECT_TYPE_LABELS = {
  MERCHANT: '商户',
  PERSON: '人员',
  SUPPLIER: '供应商',
} as const satisfies Record<ScoreSubjectType, string>

/** 红榜 / 黑榜切换:同上,键集穷尽契约的两值 */
const LIST_TYPE_LABELS = {
  RED: '红榜',
  BLACK: '黑榜',
} as const satisfies Record<RedBlackListType, string>

/** 一个 tab 的稳定取值(契约枚举原值)与白话文案 */
interface TabOption {
  readonly value: string
  readonly label: string
}

/** 合法取值清单:由文案表的键派生,天然与契约枚举同集 */
const SUBJECT_TYPES = Object.keys(SUBJECT_TYPE_LABELS) as readonly ScoreSubjectType[]
const LIST_TYPES = Object.keys(LIST_TYPE_LABELS) as readonly RedBlackListType[]

/** tab 顺序 = 文案表键的书写顺序(对象字符串键按插入序枚举) */
const SUBJECT_TYPE_OPTIONS: readonly TabOption[] = SUBJECT_TYPES.map((value) => ({
  value,
  label: SUBJECT_TYPE_LABELS[value],
}))
const LIST_TYPE_OPTIONS: readonly TabOption[] = LIST_TYPES.map((value) => ({
  value,
  label: LIST_TYPE_LABELS[value],
}))

/** 非法值判定:不是契约枚举之一即交给缺省值处理,不抛错(tasks 2.1 注意 2) */
const isSubjectType = (value: string | null): value is ScoreSubjectType =>
  value !== null && (SUBJECT_TYPES as readonly string[]).includes(value)

const isListType = (value: string | null): value is RedBlackListType =>
  value !== null && (LIST_TYPES as readonly string[]).includes(value)

/** 读 `type`:缺参或非法一律回落 `MERCHANT`,且不回写地址栏 */
const parseSubjectType = (value: string | null): ScoreSubjectType =>
  isSubjectType(value) ? value : DEFAULT_SUBJECT_TYPE

/** 读 `listType`:缺参或非法一律回落 `RED`,且不回写地址栏 */
const parseListType = (value: string | null): RedBlackListType =>
  isListType(value) ? value : DEFAULT_LIST_TYPE

/** 两组 tab 横排;换行与间距取令牌,不写字面量 */
const ROOT_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['3'],
}

/** tab 组内部布局同样只取令牌 */
const TABLIST_STYLE: CSSProperties = {
  display: 'inline-flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['2'],
}

interface TabListProps {
  /** 按钮组的可访问名称(分组用,不参与视觉) */
  readonly ariaLabel: string
  /** 断言定位标识 */
  readonly testId: string
  readonly options: readonly TabOption[]
  /** 当前选中值(已按缺省值 / 非法值归一) */
  readonly value: string
  readonly onChange: (value: string) => void
}

/**
 * 最小可访问的互斥按钮组:原生 `button` + `aria-pressed` 表达「当前生效的筛选项」。
 *
 * 不用 `role="tab"`:本组件没有与之对应的 tabpanel(见文件头),加了会逼出虚假的面板语义;
 * 键盘可 Tab 逐个聚焦、Enter/Space 激活(浏览器原生行为),无需 roving tabindex。
 */
function TabList({ ariaLabel, testId, options, value, onChange }: TabListProps) {
  const token = useThemeToken()

  // 线宽取主题令牌(`GlobalToken.lineWidth`),不写 `1px` 字面量(验收 G3-6 / tasks 1.2 注意 3)
  const tabStyle = (selected: boolean): CSSProperties => ({
    padding: `${designTokens.space['1']} ${designTokens.space['3']}`,
    border: `${token.lineWidth}px solid ${selected ? token.colorPrimary : token.colorBorder}`,
    borderRadius: token.borderRadiusSM,
    background: selected ? token.colorPrimaryBg : token.colorBgContainer,
    color: selected ? token.colorPrimary : token.colorText,
    font: 'inherit',
    lineHeight: token.lineHeight,
    cursor: 'pointer',
  })

  return (
    <div role="group" aria-label={ariaLabel} data-testid={testId} style={TABLIST_STYLE}>
      {options.map((option) => {
        const selected = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={selected}
            data-value={option.value}
            style={tabStyle(selected)}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function RankingsTabs() {
  const [searchParams, setSearchParams] = useSearchParams()

  // 选中态永远由地址栏派生:刷新、前进 / 后退、分享链接都得到同一组筛选(design D4)
  const subjectType = parseSubjectType(searchParams.get(TYPE_KEY))
  const listType = parseListType(searchParams.get(LIST_TYPE_KEY))

  /**
   * 把一项筛选落到地址栏。
   *
   * - 保留地址栏上其它组件自持的参数(`category` 由筛选组件自持、`page` 由列表侧自持);
   * - 筛选变化一律把 `page` 写回 1(design D4 / 父 agent 裁决 3),避免用已失效的旧页码取数;
   * - 值未变化时不动地址栏:避免无意义导航与历史记录膨胀(与 `RankingsFilter` 同口径);
   * - 用 push(默认)而非 replace:tab 切换是一次可回退的浏览动作,浏览器后退能回到上一组筛选。
   */
  const applyFilter = (key: typeof TYPE_KEY | typeof LIST_TYPE_KEY, value: string) => {
    if (searchParams.get(key) === value) return

    const next = new URLSearchParams(searchParams)
    next.set(key, value)
    next.set(PAGE_KEY, FIRST_PAGE)
    setSearchParams(next)
  }

  return (
    <div data-testid="rankings-tabs" style={ROOT_STYLE}>
      <TabList
        ariaLabel="主体类型"
        testId="rankings-subject-tabs"
        options={SUBJECT_TYPE_OPTIONS}
        value={subjectType}
        onChange={(value) => applyFilter(TYPE_KEY, value)}
      />
      <TabList
        ariaLabel="红黑榜"
        testId="rankings-list-tabs"
        options={LIST_TYPE_OPTIONS}
        value={listType}
        onChange={(value) => applyFilter(LIST_TYPE_KEY, value)}
      />
    </div>
  )
}

export default RankingsTabs