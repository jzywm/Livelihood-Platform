/**
 * 监管工作台入口卡(openspec 变更 `add-supervise-workbench-page` · 任务 2.1 / 2.2;
 * spec Requirement「四页入口概览」「单指标失败只降级该卡」,design.md D1 / D3 / D6)。
 *
 * 一张卡只消费**一个**指标的 `RequestState<number>`,四态各自独立:
 * - loading:与成功态同结构的占位卡(KpiCard 值位显示「—」),内容到达不位移;
 * - success:整卡是可点击的 `Link`,值位是计数、副信息是口径说明(两者都来自
 *   `./metricModel.ts` 的 `SUPERVISE_METRICS`,本组件不持有第二份文案);
 * - error:本卡换成「失败原因 + 重试」,其余卡不受影响;重试只触发本卡的 `retry()`;
 * - forbidden:本卡说明「无权限」,**不给重试**(重试不改变授权),其余卡照常;
 * - empty:计数查询没有注册 `isEmpty`(`data.ts` 明确不把 0 吞成空态),该分支不可达;
 *   仍按「没有可展示的值」处理为不渲染,避免静默冒出一张空卡。
 *
 * 关键裁决(逐条照做):
 * - **Ruling G**:卡片只渲染数字,不加「条 / 家 / 个」之类单位后缀——design.md D3 表没有
 *   「单位」列,spec 只要求「计数」,自拟单位属于文档外造口径;
 * - **Ruling H**:卡名、口径说明、下钻 `href` 一律取自 `SUPERVISE_METRICS`;
 *   本组件不出现第二份口径文案与路径字面量,也没有 `/supervise...` 常量;
 * - **Ruling J**:本组件只按自己那一份 `state` 分支,不读取其他指标的状态。
 *
 * 结构口径:四种状态的根节点都是同一个 `div[data-testid]`(只切 `data-state`),
 * 状态切换时断言拿到的节点与布局位置都稳定,不会因分支换了根标签而让「加载中」的引用失效。
 *
 * 为什么不复用经营端 `features/manage/dashboard/DashboardMetricCard`:它是经营域私有件,
 * 直接 import 会让监管端依赖经营端 feature(design.md D6 明令自建)。
 */
import type { CSSProperties, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { KpiCard, designTokens } from '@minsheng/ui'
import type { RequestState } from '@minsheng/api-client'
import type { SuperviseMetricCard as SuperviseMetricCardModel } from './metricModel'

/** 成功态链接样式:去掉下划线、继承文字色,卡片外观仍由 KpiCard 决定 */
const CARD_LINK_STYLE: CSSProperties = {
  display: 'block',
  color: 'inherit',
  textDecoration: 'none',
}

/** 降级态根节点:纵向排列「占位卡 + 说明 + 动作」 */
const DEGRADED_FRAME_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
}

/** 降级说明:次要文字色,视觉权重低于正常计数 */
const DEGRADED_TEXT_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textSecondary,
}

/** 降级卡动作行:只放本卡的重试按钮,不放进整卡链接里(链接内不能再嵌 button) */
const ACTION_ROW_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: designTokens.space['3'],
  fontSize: designTokens.fontSize.sm,
}

/** 文字按钮:与本项目其余降级重试入口同款(原生 button,不引入第二套按钮样式) */
const LINK_BUTTON_STYLE: CSSProperties = {
  padding: 0,
  border: 'none',
  background: 'none',
  color: designTokens.color.primary,
  fontSize: designTokens.fontSize.sm,
  cursor: 'pointer',
}

/** 卡片状态:与 `RequestState.status` 同名;`empty` 归入「不渲染」,不出现在根节点上 */
export type WorkbenchMetricCardState = 'loading' | 'success' | 'error' | 'forbidden'

export interface WorkbenchMetricCardProps {
  /** 本卡口径:名称 / 口径说明 / 下钻地址全部取自 `SUPERVISE_METRICS`(Ruling H) */
  readonly metric: SuperviseMetricCardModel
  /** 本卡独立的请求态:不读取其他指标的状态(Ruling J) */
  readonly state: RequestState<number>
  /** 失败态重试:只重取本卡(调用方传本指标各自的 `retry`) */
  readonly onRetry: () => void
}

/** 卡片根节点的结构标识:状态切换时不换节点,断言可复用同一引用 */
export function workbenchMetricTestId(key: SuperviseMetricCardModel['key']): string {
  return `supervise-workbench-metric-${key}`
}

/**
 * 单张入口卡:按本指标自己的 `state` 分支,不读取其他指标的状态。
 *
 * 成功态的值位只放计数(数字),不加单位后缀(Ruling G);口径说明走 KpiCard 的 `hint` 槽位,
 * 因此「计数 + 口径说明 + 下钻链接」在同一张卡内可同时断言。
 */
export function WorkbenchMetricCard({ metric, state, onRetry }: WorkbenchMetricCardProps) {
  const testId = workbenchMetricTestId(metric.key)

  const rendered: { state: WorkbenchMetricCardState; content: ReactNode } | null = (() => {
    switch (state.status) {
      case 'loading':
        return {
          state: 'loading',
          content: (
            <KpiCard testId={`${testId}-kpi`} label={metric.name} value="—" hint="正在取数…" />
          ),
        }
      case 'success':
        return {
          state: 'success',
          content: (
            // 下钻地址由 metricModel 从 routes/paths.ts 常量 + 筛选参数派生(Ruling H):
            // 本组件不拼 pathname、不带查询串,卡片口径与落地页初始筛选因此天然一致。
            <Link
              to={metric.drilldown.href}
              aria-label={`${metric.name}：${state.data}`}
              style={CARD_LINK_STYLE}
            >
              <KpiCard
                testId={`${testId}-kpi`}
                label={metric.name}
                // Ruling G:只渲染数字,不传 unit
                value={state.data}
                hint={metric.description}
              />
            </Link>
          ),
        }
      case 'error':
        return {
          state: 'error',
          content: (
            <>
              <KpiCard
                testId={`${testId}-kpi`}
                label={metric.name}
                value="—"
                hint={metric.description}
              />
              {/* 失败原因取服务端 / 请求层给出的 message,不在前端另造错误码文案 */}
              <p style={DEGRADED_TEXT_STYLE}>失败原因：{state.error.message}</p>
              <div style={ACTION_ROW_STYLE}>
                <button type="button" onClick={onRetry} style={LINK_BUTTON_STYLE}>
                  重试
                </button>
              </div>
            </>
          ),
        }
      case 'forbidden':
        return {
          state: 'forbidden',
          content: (
            <>
              <KpiCard
                testId={`${testId}-kpi`}
                label={metric.name}
                value="—"
                hint={metric.description}
              />
              {/* 无权限不给重试:重试不会改变角色授权,只制造无效动作 */}
              <p style={DEGRADED_TEXT_STYLE}>当前账号无权限查看{metric.name}</p>
            </>
          ),
        }
      case 'empty':
        // 计数查询没有注册 `isEmpty`(data.ts:0 是有效结果),该分支不可达;
        // 万一上游改成空态,按「没有可展示的值」不渲染,而不是显示一张空白卡。
        return null
    }
  })()

  if (rendered === null) return null

  const degraded = rendered.state === 'error' || rendered.state === 'forbidden'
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

export default WorkbenchMetricCard