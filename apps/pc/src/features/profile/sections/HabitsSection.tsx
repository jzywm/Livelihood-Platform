/**
 * 画像管理页 · 我的习惯分区（openspec 变更 add-profile-management-page ·
 * 任务 3.2「六类习惯 + 十类因素、可展开样本量 / 置信度 / 证据、空态说明原因、不展示人格推断标签」、
 * 任务 3.3「二次确认后清除习惯并重取」；spec「习惯与影响因素的可读呈现」两个 Scenario；
 * design.md D2「五分区单页锚点」、D3「复用既有查询键、变更后失效重取」、D5「空态说明原因、不伪造数据」）。
 *
 * 本文件自包含取数与交互（父裁决 R1）：
 * - 读：`GET /profile/me/habits`（端点函数 `profile.listMeHabits`），查询键复用
 *   `queryKeys.profile.listMeHabits`（父裁决 R3 / design D3），不新建共享取数层；
 * - 写：`DELETE /profile/me/habits`（端点函数 `profile.removeMeHabits`），成功后按同一键
 *   `invalidateQueries` 触发重取（design D3：不做乐观更新）。
 *
 * 三条硬约束：
 * 1. **不伪造数据**（D5）：渲染内容只来自接口响应；空态与失败态严格分开——空态是「请求成功但
 *    习惯与因素两条列表都为空」，失败是「请求没有成功」，后者 MUST NOT 显示成空态
 *    （避免把故障误读成「没有习惯」），并 MUST 给出重试动作（任务 4.1）；
 * 2. **不展示人格推断标签**（spec MUST NOT）：这里只有「权重 + 样本量 + 置信度 + 证据」四类可解释
 *    事实，没有任何 MBTI / 性格 / 人格 / 心理画像字段或文案；
 * 3. 权重只表示「该主题在推荐排序中的相对强度」，页面不据此推导任何结论，也不涉及价格口径。
 *
 * 文案来源（不自拟）：
 * - 分区标题逐字取 tasks 1.3 的括注口径，由本文件导出、页面锚点导航复用（父裁决 R2）；
 * - 空态说明逐字取 spec Scenario「无习惯数据展示空态」的「样本不足或尚未开启个性化」；
 * - 「已清除」取任务 3.3 的语义；清除影响说明取契约 `DELETE /profile/me/habits` 的 description
 *   （衍生数据 30 天内清理、不影响基本功能、推荐回退通用规则）；
 * - 六类习惯与十类因素的中文名取 `services/profile/docs/openapi.yaml` 的 `HabitType` /
 *   `HabitFactorCode` 枚举描述与 `docs/requirements/28-个人画像与个性化推荐需求.md:36-37`。
 */
import { useState } from 'react'
import type { CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { profile } from '@minsheng/api-client'
import { DangerConfirm, Empty, SectionTitle, Skeleton, designTokens } from '@minsheng/ui'
import { toApiError } from '../../../query/client'
import { queryKeys } from '../../../query/keys'
import { useApiMutation } from '../../../query/useApiMutation'

/** 分区锚点与结构标识（页面锚点导航、版式用例共用同一口径，不另写第二份） */
export const HABITS_SECTION_ID = 'section-habits'

/** 分区标题：逐字取 tasks 1.3 的括注口径（父裁决 R2），不得改写成同义词 */
export const HABITS_SECTION_TITLE = '我的习惯'

/**
 * 空态说明：逐字取 spec Scenario「无习惯数据展示空态」的括号文案。
 * 它只解释「为什么没有」，不提供任何占位权重（同 Scenario 的 MUST NOT）。
 */
const EMPTY_DESCRIPTION = '样本不足或尚未开启个性化'

/**
 * 降级文案：逐字取 tasks 4.2「习惯服务降级时展示『暂时无法获取』而非空态」。
 * 它表达的是「这次没取到」，与空态文案「样本不足或尚未开启个性化」（表达「取到了但没有」）
 * 是两句不同的话，且分别挂在不同 `data-testid` 上（父裁决 R12：不可共用同一段文字）。
 */
const DEGRADED_TITLE = '暂时无法获取'

/** 清除成功提示：取任务 3.3 的「提示已清除」语义，不自拟同义词 */
const PURGED_NOTICE = '已清除'

/** 清除入口文案：取任务 3.3 的「清除习惯」 */
const PURGE_ACTION_LABEL = '清除习惯'

/**
 * 清除的影响说明：逐条取契约 `DELETE /profile/me/habits` 的语义（openapi.yaml:362-369），
 * 不新增后果描述；DangerConfirm 要求影响说明必填，缺了会在开发期断言失败。
 */
const PURGE_IMPACT = '清除后个性化推荐回退通用规则；习惯与影响因素的衍生数据 30 天内清理，不影响基本功能'

/** 契约类型锚点：只由端点函数的返回值推导，不手写同形 DTO */
type HabitResult = Awaited<ReturnType<typeof profile.listMeHabits>>
type HabitItem = HabitResult['habits'][number]
type HabitFactor = HabitResult['factors'][number]
type HabitEvidence = NonNullable<HabitItem['evidence']>[number]
type HabitType = HabitItem['habitType']
type FactorCode = HabitFactor['factorCode']
/** 清除习惯的返回（契约 `HabitPurgeResult`：status + cleanupDays） */
type PurgeResult = Awaited<ReturnType<typeof profile.removeMeHabits>>

/**
 * 六类习惯的可读名：契约 `HabitType` 的六值逐一对齐（openapi.yaml:630-634 的描述顺序为
 * 品类偏好 / 价格带 / 时段 / 频次 / 供应商信任 / 渠道）。
 * 用 `Record<HabitType, string>` 让「新增枚举值却漏配中文名」在 `pnpm typecheck` 阶段就红。
 */
const HABIT_TYPE_LABELS: Record<HabitType, string> = {
  CATEGORY_PREF: '品类偏好',
  PRICE_BAND: '价格带',
  TIME_WINDOW: '时段',
  FREQUENCY: '频次',
  SUPPLIER_TRUST: '供应商信任',
  CHANNEL: '渠道',
}

/**
 * 十类购买影响因素的可读名：契约 `HabitFactorCode` 的十值逐一对齐
 * （openapi.yaml:635-639；中文名取需求文档 §3「购买影响因素权重」十类：
 * 价格 / 信用 / 溯源 / 评价 / 时效 / 品牌 / 优惠 / 规格 / 新鲜度 / 资质齐全）。
 */
const FACTOR_CODE_LABELS: Record<FactorCode, string> = {
  PRICE: '价格',
  CREDIT: '信用',
  TRACE: '溯源',
  REVIEW: '评价',
  DELIVERY: '时效',
  BRAND: '品牌',
  PROMO: '优惠',
  SPEC: '规格',
  FRESHNESS: '新鲜度',
  CERT: '资质齐全',
}

/** 契约权重 / 置信度是 0~1 的比例（openapi.yaml:663-676），展示成百分比整数；不改变字段语义 */
const toPercent = (ratio: number): number => Math.round(ratio * 100)

/** 证据摘要：契约 `HabitEvidence.summary` 必填，可解释文本原样展示（不加工、不臆造） */
const evidenceSummaries = (evidence: readonly HabitEvidence[] | undefined): readonly string[] =>
  (evidence ?? []).map((item) => item.summary)

/** 分区内部节奏：标题与内容之间取间距令牌，不写像素字面量 */
const SECTION_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

/** 分区内容列：加载 / 空 / 错误 / 成功四态共用一个容器，切换状态时容器不重建 */
const BODY_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

/** 工具条：清除入口与结果提示同一行排布 */
const TOOLBAR_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: designTokens.space['3'],
}

/** 结果提示样式：成功语义色 + 去段落外边距 */
const NOTICE_STYLE: CSSProperties = {
  margin: 0,
  color: designTokens.color.success,
  fontSize: designTokens.fontSize.sm,
}

/** 清除按钮：原生按钮 + 令牌样式（"页面不得直连 antd"；本包也未提供 Button 封装） */
const ACTION_BUTTON_STYLE: CSSProperties = {
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  borderRadius: designTokens.radius.md,
  border: `1px solid ${designTokens.color.border}`,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.sm,
  cursor: 'pointer',
}

/** 一组列表（习惯结论 / 购买影响因素权重）的容器节奏 */
const GROUP_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
}

/** 组标题：分区标题是 h2（SectionTitle），组标题顺延为 h3，不抢页面层级 */
const GROUP_TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.textSecondary,
}

/** 列表：去掉默认序号与内边距，逐条纵向排列 */
const LIST_STYLE: CSSProperties = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
}

/** 单条习惯 / 因素：一条 = 可展开按钮 + 展开面板 */
const ROW_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
}

/** 展开按钮：整行可点，四段信息横向排布 */
const ROW_BUTTON_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: designTokens.space['3'],
  width: '100%',
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
  textAlign: 'left',
  cursor: 'pointer',
}

/** 行首：类型 / 因素名，占位最宽 */
const ROW_LABEL_STYLE: CSSProperties = {
  flex: '1 1 auto',
  minWidth: 0,
}

/** 行中：主题可读名（习惯）或因素码（因素），用次要文字色区分 */
const ROW_SUBJECT_STYLE: CSSProperties = {
  flex: '0 1 auto',
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
}

/** 行尾：权重，等宽数字避免同一列表内数字跳动 */
const ROW_WEIGHT_STYLE: CSSProperties = {
  flex: '0 0 auto',
  fontVariantNumeric: 'tabular-nums',
  fontSize: designTokens.fontSize.sm,
}

/** 展开指示：辅助文字色，语义已由 aria-expanded 表达，视觉文案不再进可访问名称 */
const ROW_TOGGLE_STYLE: CSSProperties = {
  flex: '0 0 auto',
  color: designTokens.color.textTertiary,
  fontSize: designTokens.fontSize.sm,
}

/** 展开面板：样本量 / 置信度 / 证据三段，浅底与行体区分 */
const PANEL_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  padding: designTokens.space['3'],
  borderLeft: `2px solid ${designTokens.color.primaryBg}`,
  background: designTokens.color.bgPage,
  borderRadius: designTokens.radius.sm,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
}

/** 面板内的单个事实段落：去掉段落默认外边距 */
const META_STYLE: CSSProperties = {
  margin: 0,
}

/** 证据列表：去掉默认序号与内边距 */
const EVIDENCE_LIST_STYLE: CSSProperties = {
  listStyle: 'none',
  margin: 0,
  padding: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
}

/** 失败态容器：不用空态文案顶替（任务 4.2），按错误语义组织标题 / 原因 / 重试 */
const ERROR_BOX_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
}

/** 失败态标题：降级口径「暂时无法获取」（tasks 4.2 逐字），不是空态的另一种说法 */
const ERROR_TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.md,
  fontWeight: 600,
  color: designTokens.color.error,
}

/** 失败原因：服务端给出的 message 原样呈现，不自拟业务结论 */
const ERROR_STYLE: CSSProperties = {
  margin: 0,
  color: designTokens.color.error,
  fontSize: designTokens.fontSize.sm,
}

/** 重试按钮：错误态唯一的可行动作（任务 4.1「独立错误态与重试」） */
const RETRY_BUTTON_STYLE: CSSProperties = {
  alignSelf: 'flex-start',
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  borderRadius: designTokens.radius.md,
  border: `1px solid ${designTokens.color.error}`,
  background: designTokens.color.errorBg,
  color: designTokens.color.error,
  fontSize: designTokens.fontSize.sm,
  cursor: 'pointer',
}

/** 失败的骨架行数与成功态的常态条数一致（六类习惯），避免内容到达时位移 */
const SKELETON_ROWS = Object.keys(HABIT_TYPE_LABELS).length

/** 单条可展开行：习惯与因素共用同一份行结构（同一展示件不写第二份） */
interface ExpandableRowProps {
  /** 行结构标识（由实体 id 派生，保证同类型多条时也唯一） */
  readonly rowId: string
  /** 行首可读名（习惯类型 / 因素名） */
  readonly label: string
  /** 行中主题（习惯主题可读名 / 因素码） */
  readonly subject: string
  /** 契约权重 0~1 */
  readonly weight: number
  /** 契约置信度 0~1 */
  readonly confidence: number
  /** 契约样本量 */
  readonly sampleCount: number
  /** 结构化证据摘要 */
  readonly evidence: readonly string[]
  /** 是否展开（同一时刻只展开一条，便于逐条核对） */
  readonly expanded: boolean
  /** 展开 / 收起 */
  readonly onToggle: () => void
  /** 习惯类型（仅习惯行给出，用于断言与调试定位） */
  readonly habitType?: HabitType
  /** 因素码（仅因素行给出） */
  readonly factorCode?: FactorCode
}

function ExpandableRow({
  rowId,
  label,
  subject,
  weight,
  confidence,
  sampleCount,
  evidence,
  expanded,
  onToggle,
  habitType,
  factorCode,
}: ExpandableRowProps) {
  return (
    <li data-testid={rowId} data-habit-type={habitType} data-factor-code={factorCode} style={ROW_STYLE}>
      <button type="button" aria-expanded={expanded} onClick={onToggle} style={ROW_BUTTON_STYLE}>
        <span style={ROW_LABEL_STYLE}>{label}</span>
        <span style={ROW_SUBJECT_STYLE}>{subject}</span>
        <span style={ROW_WEIGHT_STYLE}>权重 {toPercent(weight)}%</span>
        <span aria-hidden="true" style={ROW_TOGGLE_STYLE}>
          {expanded ? '收起' : '展开'}
        </span>
      </button>

      {/* 展开后才渲染明细：无数据时不渲染占位数字，避免把「没查」看成「权重为 0」 */}
      {expanded ? (
        <div data-testid={`${rowId}-detail`} style={PANEL_STYLE}>
          <p style={META_STYLE}>样本量 {sampleCount}</p>
          <p style={META_STYLE}>置信度 {toPercent(confidence)}%</p>
          {evidence.length === 0 ? null : (
            <ul style={EVIDENCE_LIST_STYLE}>
              {evidence.map((summary) => (
                <li key={summary}>{summary}</li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </li>
  )
}

/** 分区四态的稳定取值：供断言与后续波次（4.1 / 4.2）在同一容器上挂错误态与重试 */
type HabitsBodyState = 'loading' | 'empty' | 'error' | 'success'

export function HabitsSection() {
  /** 当前展开的实体（同一时刻只展开一条；key 带类型前缀，避免习惯号与因素号撞键） */
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  /** 清除二次确认的开合（design D4：危险动作先确认再发请求） */
  const [confirmOpen, setConfirmOpen] = useState(false)

  const habitsQuery = useQuery({
    queryKey: queryKeys.profile.listMeHabits,
    queryFn: profile.listMeHabits,
  })

  /**
   * 清除习惯：写操作经 `useApiMutation` 声明受影响的查询键，成功后自动失效并重取（design D3），
   * 页面不手写 `invalidateQueries`、不做乐观更新。失败时不动缓存，也不冒充「已清除」。
   */
  const purge = useApiMutation<PurgeResult, void>({
    mutationFn: () => profile.removeMeHabits(),
    invalidates: [queryKeys.profile.listMeHabits],
    onSuccess: () => {
      setConfirmOpen(false)
    },
  })

  const habits = habitsQuery.data?.habits ?? []
  const factors = habitsQuery.data?.factors ?? []

  const isEmpty = habitsQuery.data !== undefined && habits.length === 0 && factors.length === 0
  const state: HabitsBodyState = habitsQuery.isPending
    ? 'loading'
    : habitsQuery.isError
      ? 'error'
      : isEmpty
        ? 'empty'
        : 'success'

  const toggle = (key: string): void => {
    setExpandedKey((current) => (current === key ? null : key))
  }

  const body = (() => {
    switch (state) {
      case 'loading':
        // 加载态用骨架屏而非整页转圈（与最终列表同构，内容到达不位移）
        return <Skeleton rows={SKELETON_ROWS} testId={`${HABITS_SECTION_ID}-skeleton`} />
      case 'error':
        // 失败走错误语义：标题是降级口径（tasks 4.2），并给重试（任务 4.1）；
        // 不落空态、不给任何权重占位，也不显示空态说明（否则失败会被误读成「没有习惯」）
        return (
          <div role="alert" data-testid={`${HABITS_SECTION_ID}-error`} style={ERROR_BOX_STYLE}>
            <p data-testid={`${HABITS_SECTION_ID}-error-title`} style={ERROR_TITLE_STYLE}>
              {DEGRADED_TITLE}
            </p>
            <p data-testid={`${HABITS_SECTION_ID}-error-detail`} style={ERROR_STYLE}>
              {toApiError(habitsQuery.error).message}
            </p>
            <button
              type="button"
              data-testid={`${HABITS_SECTION_ID}-retry`}
              onClick={() => {
                void habitsQuery.refetch()
              }}
              style={RETRY_BUTTON_STYLE}
            >
              重试
            </button>
          </div>
        )
      case 'empty':
        // 请求成功但没有数据：说明原因（spec 原文），不展示任何占位权重
        return (
          <div data-testid={`${HABITS_SECTION_ID}-empty`}>
            <Empty description={EMPTY_DESCRIPTION} />
          </div>
        )
      case 'success':
        return (
          <>
            <div style={TOOLBAR_STYLE}>
              <button
                type="button"
                onClick={() => setConfirmOpen(true)}
                disabled={purge.isPending}
                style={ACTION_BUTTON_STYLE}
              >
                {PURGE_ACTION_LABEL}
              </button>
              {purge.data === undefined ? null : (
                <p role="status" data-testid={`${HABITS_SECTION_ID}-purged`} style={NOTICE_STYLE}>
                  {PURGED_NOTICE}
                </p>
              )}
            </div>

            <div style={GROUP_STYLE}>
              <h3 style={GROUP_TITLE_STYLE}>习惯结论</h3>
              <ul data-testid={`${HABITS_SECTION_ID}-habits`} style={LIST_STYLE}>
                {habits.map((item) => {
                  const key = `habit:${item.habitId}`
                  return (
                    <ExpandableRow
                      key={item.habitId}
                      rowId={`${HABITS_SECTION_ID}-habit-${item.habitId}`}
                      label={HABIT_TYPE_LABELS[item.habitType]}
                      subject={item.topicLabel ?? item.topicKey}
                      weight={item.weight}
                      confidence={item.confidence}
                      sampleCount={item.sampleCount}
                      evidence={evidenceSummaries(item.evidence)}
                      expanded={expandedKey === key}
                      onToggle={() => toggle(key)}
                      habitType={item.habitType}
                    />
                  )
                })}
              </ul>
            </div>

            <div style={GROUP_STYLE}>
              <h3 style={GROUP_TITLE_STYLE}>购买影响因素权重</h3>
              <ul data-testid={`${HABITS_SECTION_ID}-factors`} style={LIST_STYLE}>
                {factors.map((item) => {
                  const key = `factor:${item.factorId}`
                  return (
                    <ExpandableRow
                      key={item.factorId}
                      rowId={`${HABITS_SECTION_ID}-factor-${item.factorId}`}
                      label={FACTOR_CODE_LABELS[item.factorCode]}
                      subject={item.factorCode}
                      weight={item.weight}
                      confidence={item.confidence}
                      sampleCount={item.sampleCount}
                      evidence={evidenceSummaries(item.evidence)}
                      expanded={expandedKey === key}
                      onToggle={() => toggle(key)}
                      factorCode={item.factorCode}
                    />
                  )
                })}
              </ul>
            </div>
          </>
        )
    }
  })()

  return (
    <section
      id={HABITS_SECTION_ID}
      data-testid={HABITS_SECTION_ID}
      aria-label={HABITS_SECTION_TITLE}
      style={SECTION_STYLE}
    >
      <SectionTitle>{HABITS_SECTION_TITLE}</SectionTitle>
      <div data-testid={`${HABITS_SECTION_ID}-body`} data-state={state} style={BODY_STYLE}>
        {body}
      </div>

      {/* 二次确认（design D4）：取消不发请求；确认后由写操作触发失效重取 */}
      <DangerConfirm
        open={confirmOpen}
        title={PURGE_ACTION_LABEL}
        impact={PURGE_IMPACT}
        onConfirm={() => {
          purge.mutate()
        }}
        onCancel={() => {
          setConfirmOpen(false)
        }}
        submitting={purge.isPending}
        testId={`${HABITS_SECTION_ID}-purge`}
      />
    </section>
  )
}

export default HabitsSection