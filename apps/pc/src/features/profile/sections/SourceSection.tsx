/**
 * 画像管理页 · 数据源授权分区（openspec 变更 add-profile-management-page · 任务 3.1；
 * design.md D2「六类来源，仅履历/行为/评论可切换」、D3「mutation 成功后失效重取，不做乐观更新」、
 * D5「不伪造数据」）。
 *
 * 契约事实（`services/profile/docs/openapi.yaml`）：
 * - 六类来源 `ProfileSourceType`（:427-431）= REALNAME / RESUME / BEHAVIOR / REVIEW / PURCHASE / MANUAL，
 *   中文口径逐字取该枚举的 description（:429「实名/履历/行为/评论/购买/主动完善」），不自拟枚举键；
 * - `GET /profile/me` 的 `sources[]` 给出每类来源的 `authorized` 授权状态（:432-446）；
 * - `PUT /profile/auth` 的 `AuthUpdateRequest.source` 只有三类（:572-584），所以**只有这三类**能切换；
 *   实名 / 购买 / 主动完善不在这条接口的取值域内 —— 这就是「只读」的契约依据。
 *
 * 只读项的依据文案全部来自文档，不自行编造：
 * - 实名「按注册协议」：spec「实名项不可切换」+ openapi:192/438；
 * - 购买「按交易协议」：openapi:192/438；
 * - 主动完善「自愿、可随时修改」：`docs/requirements/产品需求文档.md` J7 数据源表「授权方式」列。
 *
 * 取数与写操作（父裁决 R1：本分区自包含，不新建共享取数层）：
 * - 读 `GET /profile/me`，键复用 `queryKeys.profile.listMe`（design D3），不自造键；
 * - 写 `PUT /profile/auth`，成功后经 `useApiMutation` 的 `invalidates` 失效该键并重取，
 *   **不做乐观更新** —— 开关状态一律以重取后的服务端数据为准（D3）。
 *
 * `MUST NOT` 写死任何授权状态、来源列表或提示结论（design D5）：一切来自上述读接口，
 * 接口不可用时由四态容器如实呈现错误与重试。
 */
import { useCallback, useState } from 'react'
import type { CSSProperties } from 'react'
import { profile as profileApi } from '@minsheng/api-client'
import { SectionTitle, designTokens } from '@minsheng/ui'
import { DataStateBoundary } from '../../../components/DataStateBoundary'
import { queryKeys, useApiMutation, useApiQuery } from '../../../query'

/** 分区锚点与结构标识（页面锚点导航、版式用例共用同一口径，不另写第二份） */
export const SOURCE_SECTION_ID = 'section-source'

/** 分区标题：逐字取 tasks 1.3 的括注口径（父裁决 R2），不得改写成同义词 */
export const SOURCE_SECTION_TITLE = '数据源授权'

// ── 契约类型锚点（只索引生成物，不手写同形 DTO）────────────────────────────────

/** `GET /profile/me` 的返回（`ProfileMeResult`） */
type MeResult = Awaited<ReturnType<typeof profileApi.listMe>>

/** 单条来源授权（`ProfileSource`） */
type MeSource = MeResult['sources'][number]

/** 六类来源枚举（`ProfileSourceType`） */
type MeSourceType = MeSource['source']

/** `PUT /profile/auth` 的请求体（`AuthUpdateRequest`） */
type AuthUpdateBody = Parameters<typeof profileApi.updateAuth>[0]

/** `PUT /profile/auth` 的返回（`AuthUpdateResult`） */
type AuthUpdateResult = Awaited<ReturnType<typeof profileApi.updateAuth>>

/** 可切换来源 = 请求体 `source` 的取值域，契约只有这三类 */
type SwitchableSource = AuthUpdateBody['source']

/** 只读来源 = 六类里剔除可切换的三类 */
type ReadOnlySource = Exclude<MeSourceType, SwitchableSource>

/**
 * 六类来源的中文名：逐字取契约 `ProfileSourceType` 的 description（openapi.yaml:429），
 * `Record` 的键类型固定为契约枚举，漏一个 / 多一个都会在 typecheck 阶段红。
 */
const SOURCE_LABELS: Record<MeSourceType, string> = {
  REALNAME: '实名',
  RESUME: '履历',
  BEHAVIOR: '行为',
  REVIEW: '评论',
  PURCHASE: '购买',
  MANUAL: '主动完善',
}

/** 可在此处切换的三类来源（openapi.yaml:572-584 的 `AuthUpdateRequest.source` 枚举顺序） */
const SWITCHABLE_SOURCES: readonly SwitchableSource[] = ['RESUME', 'BEHAVIOR', 'REVIEW']

/** 只读来源的依据说明：每一句都出自文档（见文件头），不自拟 */
const READ_ONLY_BASIS: Record<ReadOnlySource, string> = {
  REALNAME: '按注册协议',
  PURCHASE: '按交易协议',
  MANUAL: '自愿、可随时修改',
}

/** 是否可切换：类型谓词让「只读」分支在类型上就排除了三类可切换来源 */
const isSwitchableSource = (source: MeSourceType): source is SwitchableSource =>
  (SWITCHABLE_SOURCES as readonly string[]).includes(source)

// ── 样式（只取令牌，不写像素字面量）──────────────────────────────────────────

/** 分区内部节奏：标题与内容之间取间距令牌 */
const SECTION_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['4'],
}

/** 来源列表：去掉列表默认符号与缩进 */
const LIST_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  margin: 0,
  padding: 0,
  listStyle: 'none',
}

/** 单条来源：上下留白 + 底部分割线，六条之间节奏一致 */
const ROW_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  paddingBottom: designTokens.space['2'],
  borderBottom: `1px solid ${designTokens.color.divider}`,
}

/** 行首：名称 / 授权状态 / 切换控件（或只读标识）横向排布 */
const ROW_MAIN_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: designTokens.space['3'],
}

/** 来源名称：主文字色 */
const NAME_STYLE: CSSProperties = {
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
}

/** 授权状态：次要文字色，值为契约 `authorized` 的直读（已授权 / 未授权） */
const STATUS_STYLE: CSSProperties = {
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
}

/** 只读标识：辅助文字色，明示该项不提供切换控件 */
const READ_ONLY_STYLE: CSSProperties = {
  color: designTokens.color.textTertiary,
  fontSize: designTokens.fontSize.sm,
}

/** 只读依据说明：辅助文字色 + 去掉段落默认外边距 */
const BASIS_STYLE: CSSProperties = {
  margin: 0,
  color: designTokens.color.textTertiary,
  fontSize: designTokens.fontSize.sm,
}

/** 撤回生效提示：成功浅底 + 深字（UI设计规范 §5 状态标签口径） */
const STOP_HINT_STYLE: CSSProperties = {
  margin: 0,
  padding: `${designTokens.space['1']} ${designTokens.space['2']}`,
  borderRadius: designTokens.radius.tag,
  background: designTokens.color.successBg,
  color: designTokens.color.success,
  fontSize: designTokens.fontSize.sm,
}

/** 写操作失败提示：失败浅底 + 深字；文案取服务端返回的 message，不自拟 */
const ERROR_STYLE: CSSProperties = {
  margin: 0,
  padding: `${designTokens.space['1']} ${designTokens.space['2']}`,
  borderRadius: designTokens.radius.tag,
  background: designTokens.color.errorBg,
  color: designTokens.color.error,
  fontSize: designTokens.fontSize.sm,
}

/** 开关外观：按授权态取主色 / 常规边框，形状取标签圆角 */
const switchStyle = (authorized: boolean): CSSProperties => ({
  padding: `${designTokens.space['1']} ${designTokens.space['3']}`,
  borderRadius: designTokens.radius.full,
  border: `1px solid ${authorized ? designTokens.color.primary : designTokens.color.border}`,
  background: authorized ? designTokens.color.primaryBg : designTokens.color.bgContainer,
  color: authorized ? designTokens.color.primary : designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
  cursor: 'pointer',
})

/**
 * 行测试标识：六类来源各一行，测试按契约枚举取行（不自拟中文键）。
 * 导出给用例共用，避免 testid 字面量在实现与用例两处各写一份。
 */
export const sourceRowTestId = (source: MeSourceType): string => `source-row-${source}`

export function SourceSection() {
  /** 撤回生效提示：只在「本次撤回成功」后出现，重新提交时先收起（避免旧提示冒充本次结果） */
  const [stopHint, setStopHint] = useState<string | null>(null)

  const { state, retry } = useApiQuery<MeResult>({
    queryKey: queryKeys.profile.listMe,
    query: profileApi.listMe,
    // 六类来源一条都没有时按空态呈现，不摆占位行（D5：不伪造数据）
    isEmpty: (me) => me.sources.length === 0,
  })

  const {
    mutate,
    isPending,
    error: authError,
  } = useApiMutation<AuthUpdateResult, AuthUpdateBody>({
    mutationFn: (body) => profileApi.updateAuth(body),
    // 授权状态在 `GET /profile/me` 的 sources 里，成功后失效该键由查询层重取（D3）
    invalidates: [queryKeys.profile.listMe],
    onSuccess: (_result, body) => {
      // spec「撤回行为授权后开关变为关闭」要求撤回成功后给出生效提示（授权时不提示）
      setStopHint(body.authorized ? null : `已停止采集${SOURCE_LABELS[body.source]}数据`)
    },
  })

  /** 提交一次授权变更：目标态为当前态取反，请求体只含契约声明的 source / authorized */
  const handleToggle = useCallback(
    (source: SwitchableSource, authorized: boolean): void => {
      setStopHint(null)
      mutate({ source, authorized: !authorized })
    },
    [mutate],
  )

  return (
    <section
      id={SOURCE_SECTION_ID}
      data-testid={SOURCE_SECTION_ID}
      aria-label={SOURCE_SECTION_TITLE}
      style={SECTION_STYLE}
    >
      <SectionTitle>{SOURCE_SECTION_TITLE}</SectionTitle>
      {/* 四态容器：加载 / 空 / 错误各有可读表达，成功态才渲染六类来源（D5） */}
      <DataStateBoundary
        label={`${SOURCE_SECTION_TITLE}来源列表`}
        testId="source-list"
        state={state}
        onRetry={retry}
      >
        {(me) => (
          <div style={SECTION_STYLE}>
            {stopHint === null ? null : (
              <p role="status" data-testid="source-stop-hint" style={STOP_HINT_STYLE}>
                {stopHint}
              </p>
            )}
            {authError === null ? null : (
              <p role="alert" data-testid="source-auth-error" style={ERROR_STYLE}>
                {authError.message}
              </p>
            )}
            <ul style={LIST_STYLE}>
              {me.sources.map(({ source, authorized }) => (
                <li
                  key={source}
                  data-testid={sourceRowTestId(source)}
                  data-source={source}
                  style={ROW_STYLE}
                >
                  <div style={ROW_MAIN_STYLE}>
                    <span style={NAME_STYLE}>{SOURCE_LABELS[source]}</span>
                    <span data-testid={`source-status-${source}`} style={STATUS_STYLE}>
                      {authorized ? '已授权' : '未授权'}
                    </span>
                    {isSwitchableSource(source) ? (
                      <button
                        type="button"
                        role="switch"
                        aria-checked={authorized}
                        aria-label={`${SOURCE_LABELS[source]}数据授权`}
                        data-testid={`source-switch-${source}`}
                        disabled={isPending}
                        onClick={() => handleToggle(source, authorized)}
                        style={switchStyle(authorized)}
                      >
                        {authorized ? '已开启' : '已关闭'}
                      </button>
                    ) : (
                      /* 不可切换项：只给只读标识 + 依据，不渲染任何 switch / checkbox */
                      <span data-testid={`source-readonly-${source}`} style={READ_ONLY_STYLE}>
                        只读
                      </span>
                    )}
                  </div>
                  {isSwitchableSource(source) ? null : (
                    <p data-testid={`source-basis-${source}`} style={BASIS_STYLE}>
                      依据：{READ_ONLY_BASIS[source]}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </DataStateBoundary>
    </section>
  )
}

export default SourceSection