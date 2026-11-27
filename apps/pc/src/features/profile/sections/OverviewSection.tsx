/**
 * 画像管理页 · 概览分区（openspec 变更 add-profile-management-page · 任务 2.1~2.4；
 * design.md D3「复用既有 query keys，写后失效重取、不做乐观更新」、D4「删除与关闭的确认语义」、
 * D5「不伪造数据」；父裁决 R1：本分区的取数与交互全部自包含在本文件，不新建共享 api 层）。
 *
 * 交付四件事（与 tasks 2.1~2.4 一一对应）：
 * 1. **概览呈现**（2.1）：脱敏标签 + 六类数据来源的授权状态 + 个性化开关 + 「最近更新」时间；
 * 2. **关闭 / 开启个性化**（2.2）：关闭调用 `POST /profile/me/opt-out`，成功即失效
 *    `profile.listMe` 并展示「推荐回退通用规则、价格不变」；重新开启按契约走
 *    `PUT /profile/me` 的 `personalized=true`（见下方「开启为什么不走 opt-out」）；
 * 3. **删除画像**（2.3）：`DangerConfirm` 二次确认展示 30 天清理期限，取消不发请求；
 *    确认后调用 `DELETE /profile/me`，成功失效并重取 `profile.listMe`，页面停留并给成功提示；
 * 4. **修改主动完善**（2.4）：兴趣 / 职业 / 城市可编辑，提交 `PUT /profile/me`，成功后重取。
 *
 * 取数与写操作全部复用既有基础设施：`useApiQuery` / `useApiMutation` + `queryKeys.profile.*`
 * （design.md D3），页面内不出现 fetch / axios / 自造查询键（lint 规则 2）。
 *
 * **不伪造数据**（D5）：标签、来源、更新时间一律取 `GET /profile/me` 的返回；接口失败由
 * `DataStateBoundary` 出错误态与重试，不用本地常量兜底，也不假设删除后读回空画像
 * （父裁决 R11：删除只负责删除，删除后按 tasks 2.3「刷新」处理）。
 *
 * **开启为什么不走 opt-out**（契约事实，交付 DEVIATION 已登记）：
 * openapi.yaml:154-160 的 `POST /profile/me/opt-out` 语义是「关闭个性化」，响应 `OptOutResult`
 * 只允许 `DISABLED`；重新开启在契约里是 `PUT /profile/me` 的 `personalized=true`
 * （openapi.yaml:527-532）。G2 落地的 MSW handler 同此口径（opt-out 只置 false，PUT 才可开启），
 * 若开启也发 opt-out，开关永远回不到「开」。故关闭 = opt-out、开启 = PUT personalized=true，
 * 两条路径都失效 `profile.listMe` 并以服务端读回的状态为准（不做乐观更新）。
 */
import { useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import { profile } from '@minsheng/api-client'
import { formatDateTime } from '@minsheng/shared'
import { DangerConfirm, SectionTitle, designTokens } from '@minsheng/ui'
import { DataStateBoundary } from '../../../components/DataStateBoundary'
import { queryKeys } from '../../../query/keys'
import { useApiMutation } from '../../../query/useApiMutation'
import { useApiQuery } from '../../../query/useApiQuery'

/** 分区锚点与结构标识（页面锚点导航、版式用例共用同一口径，不另写第二份） */
export const OVERVIEW_SECTION_ID = 'section-overview'

/** 分区标题：逐字取 tasks 1.3 的括注口径（父裁决 R2），不得改写成同义词 */
export const OVERVIEW_SECTION_TITLE = '概览'

// ── 契约类型（只从端点函数反推，不手写同形 DTO）────────────────────────────────

/** `GET /profile/me` 的成功数据 */
type MeResult = Awaited<ReturnType<typeof profile.listMe>>
/** `PUT /profile/me` 的请求体 */
type MeUpdateBody = Parameters<typeof profile.updateMe>[0]
/** `PUT /profile/me` 的成功数据 */
type MeUpdateResult = Awaited<ReturnType<typeof profile.updateMe>>
/** `POST /profile/me/opt-out` 的成功数据 */
type OptOutResult = Awaited<ReturnType<typeof profile.optOutMe>>
/** `DELETE /profile/me` 的成功数据 */
type MeDeleteResult = Awaited<ReturnType<typeof profile.removeMe>>

/**
 * 生成物 `profile.d.ts` 落后于 `services/profile/docs/openapi.yaml` v1.4.0 的两处字段，
 * 与 `mocks/handlers/profile.ts` 的承接口径一致：用「生成类型 & 契约字段」的别名补齐，
 * 不手写同形 DTO，也不把读到的数据压成 unknown。
 * - `interests` / `occupation` / `city`：openapi.yaml:480-497（`ProfileMeResult` 的主动完善回显）；
 * - `personalized`：openapi.yaml:527-532（`ProfileUpdateRequest` 的开关字段）。
 */
type MeResultWithManual = MeResult & {
  interests?: string[]
  occupation?: string | null
  city?: string | null
}
type MeUpdateBodyWithSwitch = MeUpdateBody & { personalized?: boolean }

// ── 文案（逐字取 spec / design 已给口径，不自拟同义句）──────────────────────────

/** 关闭个性化后的说明（tasks 2.2 逐字：「推荐回退通用规则、价格不变」） */
const PERSONALIZED_OFF_NOTICE = '关闭个性化后，推荐回退通用规则、价格不变。'

/** 删除二次确认的影响说明（design.md D4 逐字：「30 天内清理衍生数据、不影响基本功能」） */
const DELETE_CONFIRM_IMPACT = '删除后，30 天内清理衍生数据、不影响基本功能。'

/**
 * 删除成功提示：由 D4 的影响说明 + 契约 `ProfileDeleteResult` 的 `cleanupDays` 组合，
 * 文档未给逐字成功文案（已登记 DEVIATION）。
 */
const DELETE_SUCCESS_NOTICE = '画像已删除：衍生数据 30 天内清理、不影响基本功能。'

/**
 * 六类数据源的展示名：逐字取 `openapi.yaml:427-431` 的 `ProfileSourceType` description
 * （实名/履历/行为/评论/购买/主动完善）。只做枚举 → 中文的展示映射，不是画像结论。
 */
const SOURCE_LABELS: Record<MeResult['sources'][number]['source'], string> = {
  REALNAME: '实名',
  RESUME: '履历',
  BEHAVIOR: '行为',
  REVIEW: '评论',
  PURCHASE: '购买',
  MANUAL: '主动完善',
}

/** 契约 `occupation` / `city` 的 maxLength（openapi.yaml:517-526） */
const MANUAL_TEXT_MAX_LENGTH = 50

// ── 样式（只取设计令牌，不写像素 / 色值字面量）──────────────────────────────────

/** 分区内部节奏：标题与内容之间取间距令牌，不写像素字面量 */
const SECTION_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

/** 概览内容：纵向分区，组与组之间留出可扫读的间距 */
const CONTENT_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

/** 一级组标题（h3）：分区内的小标题，不与分区标题（h2）争层级 */
const GROUP_TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.lg,
  fontWeight: 600,
  lineHeight: designTokens.lineHeight.h3,
  color: designTokens.color.text,
}

/** 辅助说明：解释口径与来源，不用主文色抢占注意力 */
const NOTE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  color: designTokens.color.textTertiary,
}

/** 提示条：关闭个性化后的说明与操作结果共用，浅底卡片承载 */
const NOTICE_STYLE: CSSProperties = {
  margin: 0,
  padding: designTokens.space['3'],
  borderRadius: designTokens.radius.md,
  background: designTokens.color.infoBg,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.md,
  lineHeight: designTokens.lineHeight.body,
}

/** 失败提示：与提示条同构，仅换语义色 */
const ERROR_STYLE: CSSProperties = {
  ...NOTICE_STYLE,
  background: designTokens.color.errorBg,
  color: designTokens.color.error,
}

/** 标签 / 来源清单：去列表符号，两列自适应，窄屏自动单列 */
const LIST_STYLE: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
  gap: designTokens.space['3'],
  margin: 0,
  padding: 0,
  listStyle: 'none',
}

/** 清单条目：浅底卡片承载一项标签 / 一个来源 */
const ITEM_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  padding: designTokens.space['3'],
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
}

/** 条目内的维度名 / 来源名 */
const ITEM_TERM_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textTertiary,
}

/** 条目内的值 / 授权状态 */
const ITEM_VALUE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.text,
}

/** 个性化开关所在行：文案与开关同排，窄屏可换行 */
const SWITCH_ROW_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['3'],
}

/** 开关文字标签 */
const SWITCH_LABEL_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.textSecondary,
}

/** 开关本体：开启取主色、关闭取中性档；两种状态都保持可聚焦的边框 */
function switchStyle(enabled: boolean): CSSProperties {
  return {
    minWidth: designTokens.space['12'],
    padding: `${designTokens.space['1']} ${designTokens.space['3']}`,
    border: `1px solid ${enabled ? designTokens.color.primary : designTokens.color.border}`,
    borderRadius: designTokens.radius.full,
    background: enabled ? designTokens.color.primary : designTokens.color.divider,
    color: enabled ? designTokens.color.textOnPrimary : designTokens.color.textSecondary,
    fontSize: designTokens.fontSize.sm,
    cursor: 'pointer',
  }
}

/** 表单：字段纵向排列 */
const FORM_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['3'],
}

/** 单个字段：标签 + 输入 */
const FIELD_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
}

/** 字段标签 */
const FIELD_LABEL_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.textSecondary,
}

/** 文本输入：与既有档案表单同一控制样式口径 */
const CONTROL_STYLE: CSSProperties = {
  boxSizing: 'border-box',
  width: '100%',
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.bgContainer,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
  fontFamily: designTokens.fontFamily.sans,
}

/** 主按钮：本分区内唯一的主色动作（保存主动完善） */
const PRIMARY_BUTTON_STYLE: CSSProperties = {
  alignSelf: 'flex-start',
  padding: `${designTokens.space['2']} ${designTokens.space['5']}`,
  border: 'none',
  borderRadius: designTokens.radius.md,
  background: designTokens.color.primary,
  color: designTokens.color.textOnPrimary,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
}

/** 危险按钮：删除画像（浅底危险色，不抢主按钮） */
const DANGER_BUTTON_STYLE: CSSProperties = {
  alignSelf: 'flex-start',
  padding: `${designTokens.space['2']} ${designTokens.space['5']}`,
  border: `1px solid ${designTokens.color.error}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.errorBg,
  color: designTokens.color.error,
  fontSize: designTokens.fontSize.md,
  cursor: 'pointer',
}

// ── 主动完善草稿（兴趣在契约里是 string[]，界面上用分隔符录入）────────────────

/**
 * 草稿是**界面形态**，不是契约 DTO：`interests` 在契约里是 `string[]`，输入框里只能是一行文本。
 * 因此该字段名为 `interestsText`——既如实反映「顿号分隔的原始输入」，也不与
 * `ProfileUpdateRequest` 的成员名集合重合（同形 DTO 属门禁判红项，见
 * `scripts/check-handwritten-api-types.mjs` 维度 B）。
 */
interface ManualDraft {
  /** 兴趣的界面文本：多个兴趣用中文顿号 / 逗号分隔，提交时由 `splitInterests` 拆成数组 */
  readonly interestsText: string
  readonly occupation: string
  readonly city: string
}

/** 从读回的画像初始化草稿：接口未返回的字段留空，不伪造回显 */
function draftFrom(data: MeResultWithManual): ManualDraft {
  const interests = data.interests ?? []
  return {
    interestsText: interests.join('、'),
    occupation: data.occupation ?? '',
    city: data.city ?? '',
  }
}

/** 兴趣输入 → 契约 `interests: string[]`：按中英文逗号 / 顿号拆分，去空白与空项 */
function splitInterests(raw: string): string[] {
  return raw
    .split(/[,，、]/)
    .map((item) => item.trim())
    .filter((item) => item !== '')
}

// ── 子组件 ───────────────────────────────────────────────────────────────────

interface ManualEditorProps {
  /** 读回的画像（主动完善字段用于初始化草稿） */
  readonly data: MeResult
}

/**
 * 主动完善（tasks 2.4）：兴趣 / 职业 / 城市可编辑并提交 `PUT /profile/me`。
 * 成功后由 `useApiMutation` 失效 `profile.listMe` 触发重取（design.md D3，不做乐观更新）。
 */
function ManualEditor({ data }: ManualEditorProps) {
  const [draft, setDraft] = useState<ManualDraft>(() => draftFrom(data as MeResultWithManual))
  const [savedAt, setSavedAt] = useState<string | null>(null)

  const save = useApiMutation<MeUpdateResult, MeUpdateBody>({
    mutationFn: (body) => profile.updateMe(body),
    invalidates: [queryKeys.profile.listMe],
    onSuccess: (result) => {
      setSavedAt(result.updatedAt)
    },
  })

  const updateDraft = (patch: Partial<ManualDraft>) => {
    setDraft((current) => ({ ...current, ...patch }))
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setSavedAt(null)
    const body: MeUpdateBody = {
      interests: splitInterests(draft.interestsText),
      occupation: draft.occupation.trim(),
      city: draft.city.trim(),
    }
    save.mutate(body)
  }

  return (
    <form aria-label="主动完善表单" style={FORM_STYLE} onSubmit={handleSubmit}>
      <h3 style={GROUP_TITLE_STYLE}>主动完善</h3>
      <p style={NOTE_STYLE}>兴趣 / 职业 / 城市由本人填写，可随时修改；保存后立即生效。</p>

      <div style={FIELD_STYLE}>
        <label htmlFor="profile-interests" style={FIELD_LABEL_STYLE}>
          兴趣
        </label>
        <input
          id="profile-interests"
          type="text"
          aria-label="兴趣"
          value={draft.interestsText}
          placeholder="多个兴趣用逗号或顿号分隔，如：有机食材、本地菜"
          autoComplete="off"
          onChange={(event) => updateDraft({ interestsText: event.target.value })}
          style={CONTROL_STYLE}
        />
      </div>

      <div style={FIELD_STYLE}>
        <label htmlFor="profile-occupation" style={FIELD_LABEL_STYLE}>
          职业
        </label>
        <input
          id="profile-occupation"
          type="text"
          aria-label="职业"
          value={draft.occupation}
          maxLength={MANUAL_TEXT_MAX_LENGTH}
          placeholder="如：餐饮经营者"
          autoComplete="off"
          onChange={(event) => updateDraft({ occupation: event.target.value })}
          style={CONTROL_STYLE}
        />
      </div>

      <div style={FIELD_STYLE}>
        <label htmlFor="profile-city" style={FIELD_LABEL_STYLE}>
          城市
        </label>
        <input
          id="profile-city"
          type="text"
          aria-label="城市"
          value={draft.city}
          maxLength={MANUAL_TEXT_MAX_LENGTH}
          placeholder="如：石家庄"
          autoComplete="off"
          onChange={(event) => updateDraft({ city: event.target.value })}
          style={CONTROL_STYLE}
        />
      </div>

      <button type="submit" disabled={save.isPending} style={PRIMARY_BUTTON_STYLE}>
        {save.isPending ? '保存中…' : '保存主动完善'}
      </button>

      {save.error === null ? null : (
        <p role="alert" data-testid="profile-manual-error" style={ERROR_STYLE}>
          {save.error.message}
        </p>
      )}

      {savedAt === null ? null : (
        <p role="status" data-testid="profile-manual-success" style={NOTICE_STYLE}>
          主动完善已保存（更新时间：{formatDateTime(savedAt)}）。
        </p>
      )}
    </form>
  )
}

/** 概览成功态：拿到 `GET /profile/me` 的数据后再呈现开关、四权入口与主动完善 */
function OverviewContent({ data }: { data: MeResult }) {
  const enabled = data.authStatus === 'ENABLED'
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteNotice, setDeleteNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // 关闭个性化（四权之关闭）：POST /profile/me/opt-out → 失效 profile.listMe
  const optOut = useApiMutation<OptOutResult, void>({
    mutationFn: () => profile.optOutMe(),
    invalidates: [queryKeys.profile.listMe],
    onError: (error) => setActionError(error.message),
  })

  // 开启个性化：契约里重新开启是 PUT /profile/me 的 personalized=true（见文件头说明）
  const enable = useApiMutation<MeUpdateResult, MeUpdateBody>({
    mutationFn: (body) => profile.updateMe(body),
    invalidates: [queryKeys.profile.listMe],
    onError: (error) => setActionError(error.message),
  })

  // 删除画像（四权之删除）：DELETE /profile/me → 失效并重取（R11：不假设删除后能读回空画像）
  const remove = useApiMutation<MeDeleteResult, void>({
    mutationFn: () => profile.removeMe(),
    invalidates: [queryKeys.profile.listMe],
    onSuccess: () => {
      setDeleteOpen(false)
      setDeleteNotice(DELETE_SUCCESS_NOTICE)
    },
    onError: (error) => {
      setDeleteOpen(false)
      setActionError(error.message)
    },
  })

  const switchPending = optOut.isPending || enable.isPending

  const handleToggle = () => {
    setActionError(null)
    if (enabled) {
      optOut.mutate()
      return
    }
    const body: MeUpdateBodyWithSwitch = { personalized: true }
    enable.mutate(body)
  }

  const handleDeleteConfirm = () => {
    setActionError(null)
    remove.mutate()
  }

  return (
    <div data-testid="profile-overview" style={CONTENT_STYLE}>
      {/* 2.1 个性化开关 + 最近更新时间 */}
      <div style={SWITCH_ROW_STYLE}>
        <span style={SWITCH_LABEL_STYLE}>个性化推荐</span>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="个性化推荐"
          disabled={switchPending}
          onClick={handleToggle}
          style={switchStyle(enabled)}
        >
          {enabled ? '已开启' : '已关闭'}
        </button>
      </div>

      <p data-testid="profile-overview-updated-at" style={NOTE_STYLE}>
        最近更新：{formatDateTime(data.updatedAt)}
      </p>

      {enabled ? null : (
        <p data-testid="profile-personalized-notice" style={NOTICE_STYLE}>
          {PERSONALIZED_OFF_NOTICE}
        </p>
      )}

      {actionError === null ? null : (
        <p role="alert" data-testid="profile-overview-action-error" style={ERROR_STYLE}>
          {actionError}
        </p>
      )}

      {deleteNotice === null ? null : (
        <p role="status" data-testid="profile-overview-delete-notice" style={NOTICE_STYLE}>
          {deleteNotice}
        </p>
      )}

      {/* 2.1 脱敏标签：值取接口返回（契约明确「脱敏输出」），页面不再二次加工 */}
      <h3 style={GROUP_TITLE_STYLE}>画像标签</h3>
      <p style={NOTE_STYLE}>标签值均为脱敏展示，仅本人可见；已撤回来源的标签不再出现。</p>
      <ul aria-label="画像标签" data-testid="profile-overview-tags" style={LIST_STYLE}>
        {data.tags.map((tag) => (
          <li
            key={`${tag.name}-${tag.source}`}
            data-masked="true"
            data-source={tag.source}
            style={ITEM_STYLE}
          >
            <span style={ITEM_TERM_STYLE}>{tag.name}</span>
            <span style={ITEM_VALUE_STYLE}>{tag.value ?? '—'}</span>
            <span style={ITEM_TERM_STYLE}>来源：{SOURCE_LABELS[tag.source]}</span>
          </li>
        ))}
      </ul>

      {/* 2.1 来源与授权状态：六类来源按契约顺序返回，页面不重排 */}
      <h3 style={GROUP_TITLE_STYLE}>数据来源与授权状态</h3>
      <ul aria-label="数据来源与授权状态" data-testid="profile-overview-sources" style={LIST_STYLE}>
        {data.sources.map((source) => (
          <li
            key={source.source}
            data-source={source.source}
            data-authorized={source.authorized ? 'true' : 'false'}
            style={ITEM_STYLE}
          >
            <span style={ITEM_TERM_STYLE}>{SOURCE_LABELS[source.source]}</span>
            <span style={ITEM_VALUE_STYLE}>{source.authorized ? '已授权' : '未授权'}</span>
          </li>
        ))}
      </ul>

      {/* 2.4 主动完善：兴趣 / 职业 / 城市 */}
      <ManualEditor data={data} />

      {/* 2.3 删除画像：二次确认展示 30 天清理期限；取消不发请求 */}
      <h3 style={GROUP_TITLE_STYLE}>删除画像</h3>
      <p style={NOTE_STYLE}>删除后个性化推荐回退通用规则；衍生数据按契约在 30 天内清理。</p>
      <button
        type="button"
        style={DANGER_BUTTON_STYLE}
        onClick={() => {
          setActionError(null)
          setDeleteOpen(true)
        }}
      >
        删除画像
      </button>

      <DangerConfirm
        open={deleteOpen}
        title="删除画像"
        impact={DELETE_CONFIRM_IMPACT}
        confirmText="确认删除"
        cancelText="取消"
        submitting={remove.isPending}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteOpen(false)}
        testId="profile-delete-confirm"
      />
    </div>
  )
}

/**
 * 概览分区：只做版式组合（父裁决 R2：外层 region、锚点与标题由本文件唯一持有，
 * 页面不再包一层标题）。四态由 `DataStateBoundary` 统一表达，失败时给重试、不伪造画像。
 */
export function OverviewSection() {
  const me = useApiQuery<MeResult>({
    queryKey: queryKeys.profile.listMe,
    query: profile.listMe,
  })

  return (
    <section
      id={OVERVIEW_SECTION_ID}
      data-testid={OVERVIEW_SECTION_ID}
      aria-label={OVERVIEW_SECTION_TITLE}
      style={SECTION_STYLE}
    >
      <SectionTitle>{OVERVIEW_SECTION_TITLE}</SectionTitle>
      <DataStateBoundary
        state={me.state}
        label="画像概览"
        testId="profile-overview-data"
        onRetry={me.retry}
        errorTitle="画像概览加载失败"
      >
        {(data) => <OverviewContent data={data} />}
      </DataStateBoundary>
    </section>
  )
}

export default OverviewSection