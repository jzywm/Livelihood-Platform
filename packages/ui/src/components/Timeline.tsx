import { theme } from 'antd'
import type { CSSProperties } from 'react'
import { designTokens } from '../tokens/tokens'

/**
 * 时间轴(tasks 4.1-4.4,design.md D5)。
 *
 * 三条硬约束:
 * 1. 一个受控组件 + 每域一个映射层 —— 节点文案(title)由业务按状态词表传入,组件不自造状态词,
 *    也不按业务域各建一套时间轴(apps/docs/03-组件与交互规范.md:9)。
 * 2. 缺失环节**不省略**:missing 节点渲染虚线 + 「缺失/断链」文字与图标,不靠颜色单独传达
 *    (apps/docs/UI设计规范.md:193、:231)。
 * 3. 不写色值/动效字面量:颜色取 AntD 主题令牌(theme.useToken(),由 UiThemeProvider 注入),
 *    过渡时长取 designTokens.motion.durationBase(apps/docs/02-设计令牌.md:10、:127)。
 */

/** 四类节点状态:已办 / 当前 / 待办 / 缺失(design.md D5) */
export type TimelineNodeState = 'done' | 'current' | 'pending' | 'missing'

/** 单个节点:业务侧把各域契约结构(ticket TimelineEvent / trace ChainNode)映射成本结构 */
export interface TimelineNode {
  /** 稳定键,用于列表渲染与断言 */
  key: string
  /** 节点标题(环节名/状态文案);状态类标题由业务传入词表文案,组件不改写 */
  title: string
  state: TimelineNodeState
  /** 发生时间,已格式化字符串;缺省表示该环节无时间 */
  at?: string
  /** 环节摘要(如「检测合格」) */
  detail?: string
  /** 操作方(脱敏后) */
  operator?: string
  /** 存证标识槽位:哈希/证据号由业务传入,组件不自行取数 */
  evidence?: string
}

export interface TimelineProps {
  nodes: TimelineNode[]
  /** 区域级降级提示:链不完整(verified=false)或数据可能非最新时使用 */
  degradedNote?: string
  /** 可访问名称,也是断言定位点 */
  label: string
  testId?: string
}

/**
 * 四态的字符符号:与颜色并行的第二通道(apps/docs/UI设计规范.md:231「状态不单靠颜色」)。
 * pending 为未发生环节,只保留空心圆点,不额外加符号。
 */
const STATE_SYMBOL: Record<TimelineNodeState, string> = {
  done: '✓',
  current: '●',
  pending: '',
  missing: '!',
}

/**
 * 「当前」环节全链唯一(design.md D8):同一输入出现多个 current 时,首个保留为 current,
 * 其余按 pending 渲染 —— 确定性行为,既不静默丢弃节点,也不让两个环节同时高亮。
 */
function normalizeCurrent(nodes: TimelineNode[]): TimelineNode[] {
  let currentSeen = false
  return nodes.map((node) => {
    if (node.state !== 'current') {
      return node
    }
    if (currentSeen) {
      const demoted: TimelineNode = { ...node, state: 'pending' }
      return demoted
    }
    currentSeen = true
    return node
  })
}

/**
 * 时间轴:节点数组 + 可选的区域级降级提示。
 * 根节点 aria-label 给出区域可读名称,根节点与降级提示都带 data-degraded,便于断言降级态。
 */
export function Timeline({ nodes, degradedNote, label, testId = 'timeline' }: TimelineProps) {
  const { token } = theme.useToken()
  const space = designTokens.space
  const normalized = normalizeCurrent(nodes)
  const note = degradedNote && degradedNote.trim() !== '' ? degradedNote : undefined
  const isEmpty = normalized.length === 0
  const allMissing = !isEmpty && normalized.every((node) => node.state === 'missing')

  /** 节点主色:done→成功、current→主色、pending→辅助文字、missing→失败(design.md D5 令牌口径) */
  const colorOf: Record<TimelineNodeState, string> = {
    done: token.colorSuccess,
    current: token.colorPrimary,
    pending: token.colorTextTertiary,
    missing: token.colorError,
  }
  /** 浅底:语义浅底令牌,中性档按 T2 口径借 colorSplit */
  const surfaceOf: Record<TimelineNodeState, string> = {
    done: token.colorSuccessBg,
    current: token.colorPrimaryBg,
    pending: token.colorSplit,
    missing: token.colorErrorBg,
  }
  /** 连接线颜色:已获取环节用语义色,待办/缺失用分割线色 */
  const railOf: Record<TimelineNodeState, string> = {
    done: token.colorSuccess,
    current: token.colorPrimary,
    pending: token.colorSplit,
    missing: token.colorError,
  }
  const transition = `border-color ${designTokens.motion.durationBase}, background ${designTokens.motion.durationBase}, color ${designTokens.motion.durationBase}`

  const noteStyle: CSSProperties = {
    margin: `0 0 ${space['3']}`,
    padding: `${space['2']} ${space['3']}`,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: token.colorWarning,
    borderRadius: token.borderRadiusSM,
    background: token.colorWarningBg,
    color: token.colorWarning,
    fontSize: token.fontSizeSM,
  }
  const conclusionStyle: CSSProperties = {
    margin: `${space['3']} 0 0`,
    color: token.colorTextSecondary,
    fontSize: token.fontSizeSM,
  }
  const listStyle: CSSProperties = { listStyle: 'none', margin: 0, padding: 0 }

  return (
    <section
      aria-label={label}
      data-testid={testId}
      data-degraded={note ? 'true' : undefined}
    >
      {note ? (
        <p data-degraded="true" data-testid={`${testId}-degraded`} style={noteStyle}>
          {note}
        </p>
      ) : null}
      {isEmpty ? (
        <p data-testid={`${testId}-empty`} style={{ margin: 0, color: token.colorTextSecondary, fontSize: token.fontSizeSM }}>
          暂无可展示的环节,请确认追溯码或单号是否正确,或稍后重试。
        </p>
      ) : (
        <ol style={listStyle}>
          {normalized.map((node, index) => {
            const isLast = index === normalized.length - 1
            const state = node.state
            const stateColor = colorOf[state]
            const isMissing = state === 'missing'
            const railColor = railOf[state]
            const markerStyle: CSSProperties = {
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 18,
              height: 18,
              borderRadius: '50%',
              borderWidth: 2,
              borderStyle: isMissing ? 'dashed' : 'solid',
              borderColor: stateColor,
              background: surfaceOf[state],
              color: stateColor,
              fontSize: token.fontSizeSM,
              lineHeight: 1,
              transition,
            }
            const railStyle: CSSProperties = {
              flex: 1,
              width: 0,
              minHeight: space['4'],
              marginTop: space['1'],
              borderLeftWidth: 2,
              borderLeftStyle: isMissing ? 'dashed' : 'solid',
              borderLeftColor: railColor,
              transition,
            }
            const missingMarkStyle: CSSProperties = {
              display: 'inline-flex',
              alignItems: 'center',
              gap: space['1'],
              padding: `0 ${space['1']}`,
              borderWidth: 1,
              borderStyle: 'dashed',
              borderColor: token.colorError,
              borderRadius: token.borderRadiusSM,
              background: token.colorErrorBg,
              color: token.colorError,
              fontSize: token.fontSizeSM,
              lineHeight: 1.5,
            }
            const metaStyle: CSSProperties = { color: token.colorTextTertiary, fontSize: token.fontSizeSM }

            return (
              <li
                key={node.key}
                data-state={state}
                data-node-key={node.key}
                style={{ display: 'flex', gap: space['3'], paddingBottom: isLast ? 0 : space['3'] }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <span aria-hidden="true" style={markerStyle}>
                    {STATE_SYMBOL[state]}
                  </span>
                  {isLast ? null : <span aria-hidden="true" style={railStyle} />}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: space['2'] }}>
                    <span style={{ color: stateColor, fontWeight: state === 'current' ? 600 : 400 }}>
                      {node.title}
                    </span>
                    {node.at ? <span style={metaStyle}>{node.at}</span> : null}
                    {isMissing ? (
                      <span data-missing="true" style={missingMarkStyle}>
                        <span aria-hidden="true">{STATE_SYMBOL.missing}</span>
                        缺失/断链
                      </span>
                    ) : null}
                  </div>
                  {node.detail ? (
                    <div style={{ color: token.colorTextSecondary, fontSize: token.fontSizeSM }}>{node.detail}</div>
                  ) : null}
                  {node.operator ? <div style={metaStyle}>操作方:{node.operator}</div> : null}
                  {node.evidence ? <div style={metaStyle}>存证标识:{node.evidence}</div> : null}
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {allMissing ? (
        <p data-testid={`${testId}-all-missing`} style={conclusionStyle}>
          本条链路全部环节均缺失,暂时无法核对完整链路;请核对追溯码后重试,或联系平台核实。
        </p>
      ) : null}
    </section>
  )
}
