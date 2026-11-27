/**
 * 经营工作台指标卡(openspec 变更 add-manage-backoffice-pages · 任务 4.1 / 4.2;
 * spec Requirement「商户工作台概览与待办」、design.md D3)。
 *
 * 一张卡只消费**一个**指标的 `RequestState`,四态各自独立:
 * - loading:与成功态同结构的占位卡(同一个 KpiCard,值位显示「—」),内容到达不位移;
 * - success:`present(data)` 返回 `null` 时**整卡不渲染**——计数为 0 的待办不是「空卡」,
 *   而是不存在(spec「无待办时不留空壳」);数值为 0 但业务上不是待办计数的指标
 *   (信用分)由 `present` 正常返回,照常渲染;
 * - error / forbidden:本卡降级为「不可用」说明 + 重试(无权限不给重试),其余指标卡不受影响;
 * - unavailable:取数前置条件缺失(如商户编号未就绪)时的显式说明,不发请求、也不假装 loading。
 *
 * 下钻:成功态整卡内容是可点击的 `Link`,目标由 `./metricModel.ts` 的
 * `DASHBOARD_DRILLDOWN` 给出;错误 / 不可用态仍保留一个「去查看」链接——指标取不到
 * 不代表目标页不该可达。
 *
 * 结构口径:四种状态的根节点都是同一个 `div[data-testid]`(只切 `data-state`),
 * 这样状态切换时断言拿到的节点与布局位置都稳定,不会因分支换了根标签而让「加载中」的引用失效。
 *
 * 展示件本身不自绘 KPI 结构:值 / 单位 / 副信息一律交给 `@minsheng/ui` 的 `KpiCard`,
 * 本组件只负责状态分支与链接。
 */
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { KpiCard, designTokens } from '@minsheng/ui'
import type { ApiErrorKind, RequestState } from '@minsheng/api-client'
import type { MetricPresentation } from './metricModel'

/** 失败原因文案:按 `ApiErrorKind` 给出可行动说明(与既有四态口径一致,不另造错误码) */
const FAILURE_HINT: Record<ApiErrorKind, string> = {
  network: '网络异常，请检查网络后重试',
  timeout: '请求超时，请稍后重试',
  http: '服务暂时不可用，请稍后重试',
  unauthenticated: '登录状态已失效，请重新登录',
  forbidden: '当前账号无权查看该指标',
  business: '指标暂时取不到，请稍后重试',
  'mfa-required': '该指标需二次验证后才能查看',
  'rate-limited': '操作过于频繁，请稍后再试',
  'idempotency-conflict': '该请求已提交过，请勿重复提交',
}

/** 降级态根节点:纵向排列「占位卡 + 说明 + 动作」 */
const DEGRADED_FRAME_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
}

/** 降级卡动作行:查看入口与重试并排,不放进整卡链接里(链接内不能再嵌 button) */
const ACTION_ROW_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: designTokens.space['3'],
  fontSize: designTokens.fontSize.sm,
}

/** 降级说明:次要文字色,视觉权重低于正常指标值 */
const DEGRADED_TEXT_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textSecondary,
}

/** 文字按钮:与项目其余降级重试入口同款(原生 button,不引入第二套按钮样式) */
const LINK_BUTTON_STYLE: CSSProperties = {
  padding: 0,
  border: 'none',
  background: 'none',
  color: designTokens.color.primary,
  fontSize: designTokens.fontSize.sm,
  cursor: 'pointer',
}

/** 成功态链接样式:去掉下划线、继承文字色,卡片外观仍由 KpiCard 决定 */
const CARD_LINK_STYLE: CSSProperties = {
  display: 'block',
  color: 'inherit',
  textDecoration: 'none',
}

/** 卡片状态:与 `RequestState.status` 同名,另加「前置条件缺失」一档 */
export type DashboardMetricCardState = 'loading' | 'success' | 'error' | 'forbidden' | 'unavailable'

export interface DashboardMetricCardProps<T> {
  /** 指标名:同时作为卡片可访问名称的一部分 */
  readonly label: string
  /** 断言定位标识(成功 / 加载 / 错误态都用同一个标识,状态变化不换节点) */
  readonly testId: string
  /** 下钻目标(路径 + 查询串) */
  readonly to: string
  /** 本指标独立的请求态 */
  readonly state: RequestState<T>
  /** 错误态重试动作 */
  readonly onRetry: () => void
  /**
   * 成功态展示值;返回 `null` 表示该待办计数为 0,整卡不渲染
   * (spec「无待办时不留空壳」)。
   */
  readonly present: (data: T) => MetricPresentation | null
  /**
   * 取数前置条件缺失时的说明(如商户编号未就绪)。给出时本卡不消费 `state`
   * (查询本身应已 `enabled: false`),展示为「不可用」而不是永久 loading。
   */
  readonly unavailableHint?: string
}

/** 降级态内容:占位卡 + 说明 + 去查看 / 重试 */
function DegradedBody({
  label,
  testId,
  to,
  message,
  showRetry,
  onRetry,
}: {
  label: string
  testId: string
  to: string
  message: string
  showRetry: boolean
  onRetry: () => void
}) {
  return (
    <>
      <KpiCard testId={`${testId}-kpi`} label={label} value="—" />
      <p style={DEGRADED_TEXT_STYLE}>{message}</p>
      <div style={ACTION_ROW_STYLE}>
        <Link to={to} aria-label={`去查看${label}详情`}>
          去查看
        </Link>
        {showRetry ? (
          <button type="button" onClick={onRetry} style={LINK_BUTTON_STYLE}>
            重试
          </button>
        ) : null}
      </div>
    </>
  )
}

/**
 * 单指标卡:按本指标自己的 `state` 分支,不读取其他指标的状态。
 */
export function DashboardMetricCard<T>({
  label,
  testId,
  to,
  state,
  onRetry,
  present,
  unavailableHint,
}: DashboardMetricCardProps<T>) {
  const rendered: { state: DashboardMetricCardState; content: ReactNode } | null = (() => {
    // 前置条件缺失:不发请求也不永久 loading,给出可读说明(仍保留去目标页的入口)
    if (unavailableHint !== undefined) {
      return {
        state: 'unavailable',
        content: (
          <DegradedBody
            label={label}
            testId={testId}
            to={to}
            message={unavailableHint}
            showRetry={false}
            onRetry={onRetry}
          />
        ),
      }
    }

    switch (state.status) {
      case 'loading':
        return {
          state: 'loading',
          content: <KpiCard testId={`${testId}-kpi`} label={label} value="—" hint="正在取数…" />,
        }
      case 'success': {
        const presentation = present(state.data)
        // 计数为 0 的待办:整卡不存在,不渲染「0 条」空壳
        if (presentation === null) return null
        const unitText = presentation.unit ?? ''
        return {
          state: 'success',
          content: (
            <Link
              to={to}
              aria-label={`${label}：${presentation.value}${unitText}`}
              style={CARD_LINK_STYLE}
            >
              <KpiCard
                testId={`${testId}-kpi`}
                label={label}
                value={presentation.value}
                unit={presentation.unit}
                hint={presentation.hint}
              />
            </Link>
          ),
        }
      }
      case 'forbidden':
        return {
          state: 'forbidden',
          content: (
            <DegradedBody
              label={label}
              testId={testId}
              to={to}
              message={`当前账号无权查看${label}`}
              showRetry={false}
              onRetry={onRetry}
            />
          ),
        }
      case 'error':
        return {
          state: 'error',
          content: (
            <DegradedBody
              label={label}
              testId={testId}
              to={to}
              message={FAILURE_HINT[state.error.kind]}
              showRetry
              onRetry={onRetry}
            />
          ),
        }
      case 'empty':
        // 指标查询不设 `isEmpty`;若上游仍返回空态,按「没有该待办」处理,不留空卡
        return null
    }
  })()

  if (rendered === null) return null

  const degraded =
    rendered.state === 'error' || rendered.state === 'forbidden' || rendered.state === 'unavailable'
  return (
    <div
      data-testid={testId}
      data-state={rendered.state}
      aria-busy={rendered.state === 'loading' ? true : undefined}
      style={degraded ? DEGRADED_FRAME_STYLE : undefined}
    >
      {rendered.content}
    </div>
  )
}

export default DashboardMetricCard
