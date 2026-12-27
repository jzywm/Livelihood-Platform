/**
 * 助手推荐卡(openspec/changes/add-personalized-recommendation tasks 8.4;design.md D2/D3/D4/D5)。
 *
 * 收到 `RECOMMEND` 动作后,由本卡调用 `POST /assist/recommend` 并渲染:
 * - 候选列表(顺序、条数原样保留,不排序、不截断)与结构化 `reasons`(逐条原样展示,D3 唯一事实源);
 * - `mode`(PERSONALIZED=个性化推荐 / GENERAL=通用推荐,缺省按 GENERAL);
 * - `demo=true` 时每张候选卡带「演示数据」标(D5:演示数据不得冒充真实接入);
 * - `degraded=page_fallback` 是候选源整体失败的结构化信号,按错误态处理,不伪造候选;
 * - 加载 / 空 / 错误(可重试)状态。
 *
 * 请求体只取契约 `RecommendRequest` 的五个字段(`category` / `keyword` / `budgetMin` /
 * `budgetMax` / `trustedOnly`),动作卡里的未知字段一律丢弃;`trustedOnly` 始终显式发送,
 * 缺省/非 `true` 一律 `false`。与小程序首页「同账号同条件下同请求体、同排序口径」(AC-17)。
 *
 * 契约 v1.2.0 新增的 `mode` / `degraded` / `demo` / `personalized` 尚未进入
 * `@minsheng/api-client` 生成物:本文件仅在读取端点响应时以可选的本地扩展类型接收,
 * 不改契约、不改生成物(缺口已回报);缺省时按旧口径(通用、非演示、未降级)规范化。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { assist } from '@minsheng/api-client'
import { designTokens } from '@minsheng/ui'
import type { AssistAction } from './types'
import { isRetryable, toUiError } from './errorMessages'

/** 契约生成物里的推荐应答(`RecommendResult`) */
type RecommendResultBase = Awaited<ReturnType<typeof assist.recommend>>

/** 契约 `POST /assist/recommend` 的请求体(`RecommendRequest`) */
type RecommendRequestBase = Parameters<typeof assist.recommend>[0]

/** 契约 v1.2.0 的 `RecommendResult` 完整形状(仅本地读取扩展,生成物收录后删除) */
export type RecommendContractResult = RecommendResultBase & {
  readonly mode?: RecommendMode
  readonly degraded?: RecommendDegraded | null
  readonly demo?: boolean
  readonly personalized?: boolean
}

/** 推荐模式:`PERSONALIZED`(启用画像权重)或 `GENERAL`(仅通用规则) */
export type RecommendMode = 'PERSONALIZED' | 'GENERAL'

/** 契约 `degraded` 的五级降级来源码 */
export type RecommendDegraded =
  | 'page_fallback'
  | 'llm'
  | 'profile_missing'
  | 'personalization_off'
  | 'insufficient'

/** 一条推荐候选(契约 `Candidate`) */
export type RecommendCandidate = RecommendResultBase['candidates'][number]

/** 规范化后的推荐结果:契约字段原样保留,只补端侧读取所需的缺省值 */
export interface RecommendView {
  readonly candidates: readonly RecommendCandidate[]
  readonly insufficient: boolean
  readonly notice: string | null
  readonly mode: RecommendMode
  readonly degraded: RecommendDegraded | null
  readonly demo: boolean
  readonly personalized: boolean
}

/** 演示数据的固定标识(D5:结果旁持续可见;与首页同措辞) */
export const DEMO_BADGE_TEXT = '演示数据'

/** 推荐区加载态文案(契约未定义,组件级提示语) */
export const RECOMMEND_LOADING_TEXT = '正在加载推荐'

/** 推荐区空态文案(服务端成功返回 0 条且非候选不足) */
export const RECOMMEND_EMPTY_TEXT = '暂无推荐内容'

/** 候选不足且契约未给 `notice` 时的如实提示 */
export const RECOMMEND_INSUFFICIENT_TEXT = '当前没有符合条件的推荐'

/** `degraded=page_fallback` 且契约未给 `notice` 时的错误文案 */
export const RECOMMEND_ERROR_FALLBACK = '推荐服务暂不可用，请稍后重试'

/** `mode` 的界面展示文案(与小程序首页一致) */
export const RECOMMEND_MODE_LABEL: Readonly<Record<RecommendMode, string>> = {
  PERSONALIZED: '个性化推荐',
  GENERAL: '通用推荐',
}

const DEGRADED_CODES: readonly RecommendDegraded[] = [
  'page_fallback',
  'llm',
  'profile_missing',
  'personalization_off',
  'insufficient',
]

function isDegradedCode(value: unknown): value is RecommendDegraded {
  return typeof value === 'string' && (DEGRADED_CODES as readonly string[]).includes(value)
}

/**
 * 把 `RECOMMEND` 动作卡的 `params` 收窄成契约 `RecommendRequest`:
 * - 只取五个契约字段,未知字段丢弃;
 * - 字符串字段只接受 `string`,预算字段只接受有限 `number`;
 * - `trustedOnly` 始终显式给出,仅 `params.trustedOnly === true` 时为 `true`。
 */
export function toRecommendRequest(params: AssistAction['params']): RecommendRequestBase {
  const source: { [key: string]: unknown } = params ?? {}
  const body: RecommendRequestBase = { trustedOnly: source.trustedOnly === true }

  const category = source.category
  if (typeof category === 'string') body.category = category

  const keyword = source.keyword
  if (typeof keyword === 'string') body.keyword = keyword

  const budgetMin = source.budgetMin
  if (typeof budgetMin === 'number' && Number.isFinite(budgetMin)) body.budgetMin = budgetMin

  const budgetMax = source.budgetMax
  if (typeof budgetMax === 'number' && Number.isFinite(budgetMax)) body.budgetMax = budgetMax

  return body
}

/**
 * 规范化推荐响应:
 * - `mode` 只认 `PERSONALIZED`,其余(缺省/未知值)按 `GENERAL`;
 * - `degraded` 只认契约五码,其余按 `null`(未降级);
 * - `demo` 严格 `=== true`;
 * - `personalized` 与 `mode` 同义,任一为真即 `true`;
 * - `candidates` 保持服务端顺序与条数;非数组按空数组处理。
 */
export function normalizeRecommendResult(raw: RecommendContractResult): RecommendView {
  const mode: RecommendMode = raw.mode === 'PERSONALIZED' ? 'PERSONALIZED' : 'GENERAL'
  return {
    candidates: Array.isArray(raw.candidates) ? raw.candidates : [],
    insufficient: raw.insufficient === true,
    notice: typeof raw.notice === 'string' && raw.notice !== '' ? raw.notice : null,
    mode,
    degraded: isDegradedCode(raw.degraded) ? raw.degraded : null,
    demo: raw.demo === true,
    personalized: raw.personalized === true || mode === 'PERSONALIZED',
  }
}

/** 候选的次级信息行:价格、信用分、溯源、好评率(与小程序首页同格式) */
function candidateMetaText(candidate: RecommendCandidate): string {
  const parts = [
    typeof candidate.price === 'number' ? `¥${candidate.price.toFixed(2)}` : '¥--',
    `信用分 ${candidate.creditScore}`,
    candidate.traceComplete === true ? '溯源完整' : '溯源不完整',
  ]
  if (typeof candidate.reviewRate === 'number') {
    parts.push(`好评率 ${Math.round(candidate.reviewRate * 100)}%`)
  }
  return parts.join(' · ')
}

type RecommendViewState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly data: RecommendView }
  | { readonly status: 'error'; readonly message: string; readonly retryable: boolean }

const containerStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  minWidth: 0,
}

const titleStyle: CSSProperties = {
  margin: 0,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.md,
  lineHeight: designTokens.lineHeight.body,
}

const mutedStyle: CSSProperties = {
  margin: 0,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
}

const modeRowStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'row',
  flexWrap: 'wrap',
  gap: designTokens.space['2'],
}

const modeBadgeStyle: CSSProperties = {
  alignSelf: 'flex-start',
  padding: `0 ${designTokens.space['2']}`,
  borderRadius: designTokens.radius.tag,
  background: designTokens.color.bgContainer,
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.xs,
  lineHeight: designTokens.lineHeight.bodySmall,
}

const noticeStyle: CSSProperties = {
  ...mutedStyle,
  padding: designTokens.space['2'],
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.warningBg,
  color: designTokens.color.warning,
}

const errorStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  padding: designTokens.space['2'],
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.errorBg,
}

const errorMessageStyle: CSSProperties = {
  margin: 0,
  color: designTokens.color.error,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
}

const retryButtonStyle: CSSProperties = {
  alignSelf: 'flex-start',
  padding: `${designTokens.space['1']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.primary}`,
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.primary,
  color: designTokens.color.textOnPrimary,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  cursor: 'pointer',
}

const candidateListStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  margin: 0,
  padding: 0,
  listStyle: 'none',
}

const candidateStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  padding: designTokens.space['2'],
  border: `1px solid ${designTokens.color.border}`,
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.bgContainer,
}

const candidateHeadStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'row',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['2'],
}

const candidateNameStyle: CSSProperties = {
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
}

const demoBadgeStyle: CSSProperties = {
  alignSelf: 'flex-start',
  padding: `0 ${designTokens.space['2']}`,
  borderRadius: designTokens.radius.tag,
  background: designTokens.color.warningBg,
  color: designTokens.color.warning,
  fontSize: designTokens.fontSize.xs,
  lineHeight: designTokens.lineHeight.bodySmall,
}

const reasonListStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  margin: 0,
  padding: 0,
  listStyle: 'none',
}

const reasonStyle: CSSProperties = {
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.xs,
  lineHeight: designTokens.lineHeight.bodySmall,
}

export function RecommendCard({ action }: { action: AssistAction }): ReactElement {
  /**
   * 请求体在挂载时冻结:同一张动作卡不因父组件重渲染而重复请求;
   * 重试复用同一请求体,保证「同条件」。
   */
  const [request] = useState<RecommendRequestBase>(() => toRecommendRequest(action.params))
  const [state, setState] = useState<RecommendViewState>({ status: 'loading' })
  /** 请求序号:重试/卸载后丢弃过期响应,避免旧结果覆盖新状态 */
  const runIdRef = useRef(0)

  const load = useCallback(async (): Promise<void> => {
    runIdRef.current += 1
    const runId = runIdRef.current
    setState({ status: 'loading' })
    try {
      const raw = (await assist.recommend(request)) as RecommendContractResult
      if (runIdRef.current !== runId) return

      const result = normalizeRecommendResult(raw)
      if (result.degraded === 'page_fallback') {
        // 候选源整体失败的结构化信号:按错误态处理,不伪造候选(D4)
        setState({
          status: 'error',
          message: result.notice ?? RECOMMEND_ERROR_FALLBACK,
          retryable: true,
        })
        return
      }

      setState({ status: 'ready', data: result })
    } catch (error) {
      if (runIdRef.current !== runId) return
      const uiError = toUiError(error)
      setState({
        status: 'error',
        message: uiError.message,
        retryable: isRetryable(uiError),
      })
    }
  }, [request])

  useEffect(() => {
    void load()
    return () => {
      runIdRef.current += 1
    }
  }, [load])

  return (
    <div data-testid="assistant-recommend-card" data-status={state.status} style={containerStyle}>
      <p data-testid="assistant-action-title" style={titleStyle}>
        {action.title}
      </p>

      {state.status === 'loading' ? (
        <p data-testid="assistant-recommend-loading" style={mutedStyle}>
          {RECOMMEND_LOADING_TEXT}
        </p>
      ) : null}

      {state.status === 'error' ? (
        <div data-testid="assistant-recommend-error" role="alert" style={errorStyle}>
          <p data-testid="assistant-recommend-error-message" style={errorMessageStyle}>
            {state.message}
          </p>
          {state.retryable ? (
            <button
              type="button"
              data-testid="assistant-recommend-retry"
              onClick={() => void load()}
              style={retryButtonStyle}
            >
              重试
            </button>
          ) : null}
        </div>
      ) : null}

      {state.status === 'ready' ? (
        <>
          <div style={modeRowStyle}>
            <span
              data-testid="assistant-recommend-mode"
              data-mode={state.data.mode}
              style={modeBadgeStyle}
            >
              {RECOMMEND_MODE_LABEL[state.data.mode]}
            </span>
          </div>

          {state.data.insufficient ? (
            <p data-testid="assistant-recommend-notice" style={noticeStyle}>
              {state.data.notice ?? RECOMMEND_INSUFFICIENT_TEXT}
            </p>
          ) : null}

          {state.data.candidates.length === 0 ? (
            state.data.insufficient ? null : (
              <p data-testid="assistant-recommend-empty" style={mutedStyle}>
                {RECOMMEND_EMPTY_TEXT}
              </p>
            )
          ) : (
            <ul data-testid="assistant-recommend-candidates" style={candidateListStyle}>
              {state.data.candidates.map((candidate, index) => (
                <li
                  key={`${candidate.itemId}-${index}`}
                  data-testid="assistant-recommend-candidate"
                  data-item-id={candidate.itemId}
                  style={candidateStyle}
                >
                  <div style={candidateHeadStyle}>
                    <span style={candidateNameStyle}>{candidate.name}</span>
                    {state.data.demo ? (
                      <span data-testid="assistant-demo-badge" style={demoBadgeStyle}>
                        {DEMO_BADGE_TEXT}
                      </span>
                    ) : null}
                  </div>
                  <span data-testid="assistant-recommend-meta" style={mutedStyle}>
                    {candidateMetaText(candidate)}
                  </span>
                  <ul style={reasonListStyle}>
                    {(candidate.reasons ?? []).map((reason, reasonIndex) => (
                      <li
                        key={reasonIndex}
                        data-testid="assistant-recommend-reason"
                        style={reasonStyle}
                      >
                        {reason}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </div>
  )
}

export default RecommendCard
