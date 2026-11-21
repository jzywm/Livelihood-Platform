import { theme } from 'antd'
import type { CSSProperties, ReactNode } from 'react'
import { designTokens } from '../tokens/tokens'

/**
 * 看板卡片(spec「实体卡片底座只提供结构槽位」同类口径,tasks 2.3)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——自绘展示件,不透传任何底层组件属性;颜色/边框/阴影取 AntD 主题令牌
 *   (`theme.useToken()`),字号/间距/圆角取 `designTokens`;
 * - 收窄:`value` 收窄为 `ReactNode`(允许调用方传入已格式化文本,MUST NOT 由本组件拼装业务格式);
 *   `trend` 收窄为 `{ direction, text }` 两字段,方向只有 up / down / flat 三档,符号由本组件按方向
 *   映射、MUST NOT 由调用方传入;`testId` 固化缺省值 `kpi-card`;
 * - 断言:「必填的指标名与指标值按槽位渲染」「可选槽位缺省时不渲染空壳,也不占布局」
 *   「trend 同时呈现方向符号与文字,根节点 data-trend 正确且符号对读屏隐藏」
 *   「指标值容器使用等宽数字(tabular-nums)」(KpiCard.test.tsx)。
 *
 * 只交付**最小结构**:字段形状(单指标 / 指标组 / 带趋势)待监管看板开工后按真实用法定
 * (`openspec/changes/add-frontend-business-components/design.md:89` Open Questions),
 * 故本组件 MUST NOT 写死业务字段名(如 GMV、订单量)、MUST NOT 内建跳转与权限判断,
 * 亦不做「上涨=好」这类业务判断——趋势只给文字与方向符号,语义色留给后续按真实口径定档。
 */

/** 趋势方向三档:只表达数值走向,不含「好 / 坏」的业务判定 */
export type KpiTrendDirection = 'up' | 'down' | 'flat'

/** 趋势槽:公式化的方向符号 + 调用方给的文字(文字承担语义,符号对读屏隐藏) */
export interface KpiTrend {
  /** 数值走向 */
  direction: KpiTrendDirection
  /** 趋势文字(调用方已格式化,如「较上月下降 3.2%」) */
  text: string
}

export interface KpiCardProps {
  /** 指标名:同时作为根节点的可访问名称 */
  label: string
  /** 指标值:收窄为 ReactNode,允许调用方传入已格式化文本或节点 */
  value: ReactNode
  /** 可选单位(如 `%`、`单`);缺省时不渲染该槽位 */
  unit?: string
  /** 可选副信息(口径说明、对比基准等);缺省时不渲染该槽位 */
  hint?: string
  /** 可选趋势槽;缺省时不渲染该槽位,根节点也不带 `data-trend` */
  trend?: KpiTrend
  /** 断言定位标识 */
  testId?: string
}

/** 方向符号:固定映射,调用方不传符号,避免各页面各自造箭头 */
const TREND_SYMBOL: Record<KpiTrendDirection, string> = {
  up: '↑',
  down: '↓',
  flat: '→',
}

/**
 * 看板卡片:指标名 / 指标值 / 单位 / 副信息 / 趋势各自独立槽位,可选槽位缺省即不渲染
 * (spec「槽位缺省不留空壳」同类口径),不留占位节点。
 * 卡片外观取 UI设计规范 §4.2「卡片:白底、圆角 12px、e1 阴影」——阴影取主题令牌
 * `boxShadowTertiary` 而非写死 `rgba(...)`,组件内无任何色值字面量。
 */
export function KpiCard({ label, value, unit, hint, trend, testId = 'kpi-card' }: KpiCardProps) {
  const { token } = theme.useToken()

  const cardStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: designTokens.space['2'],
    padding: `${designTokens.space['4']} ${designTokens.space['5']}`,
    background: token.colorBgContainer,
    border: `1px solid ${token.colorBorder}`,
    // §4.1「卡片 12px」,令牌层同一档位
    borderRadius: designTokens.radius.lg,
    // §4.2「卡片 e1 阴影」:取主题阴影令牌,不写死色值
    boxShadow: token.boxShadowTertiary,
  }
  const labelStyle: CSSProperties = {
    fontSize: token.fontSizeSM,
    color: token.colorTextSecondary,
    lineHeight: 1.4,
  }
  const valueStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'baseline',
    gap: designTokens.space['2'],
    // §3.4「金额/分数/流水用等宽数字」:等宽数字落在值容器上,子节点继承
    fontVariantNumeric: 'tabular-nums',
  }
  const valueTextStyle: CSSProperties = {
    // §3.4「关键数字放大强调」:字号取令牌 4xl 一档
    fontSize: designTokens.fontSize['4xl'],
    fontWeight: 600,
    color: token.colorText,
    lineHeight: 1.2,
  }
  const unitStyle: CSSProperties = {
    fontSize: token.fontSizeSM,
    color: token.colorTextSecondary,
  }
  const hintStyle: CSSProperties = {
    margin: 0,
    fontSize: token.fontSizeSM,
    color: token.colorTextTertiary,
    lineHeight: 1.4,
  }
  const trendStyle: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    gap: designTokens.space['1'],
    fontSize: token.fontSizeSM,
    color: token.colorTextSecondary,
  }

  return (
    // 无 trend 时不写 data-trend 属性:可选槽位缺省不留空壳,断言据此判定
    <section data-testid={testId} aria-label={label} data-trend={trend?.direction} style={cardStyle}>
      <div data-slot="label" style={labelStyle}>
        {label}
      </div>
      <div data-slot="value" style={valueStyle}>
        <span data-slot="value-text" style={valueTextStyle}>
          {value}
        </span>
        {unit === undefined ? null : (
          <span data-slot="unit" style={unitStyle}>
            {unit}
          </span>
        )}
      </div>
      {hint === undefined ? null : (
        <p data-slot="hint" style={hintStyle}>
          {hint}
        </p>
      )}
      {trend === undefined ? null : (
        <div data-slot="trend" style={trendStyle}>
          {/* 符号只作视觉提示,语义由紧跟的文字承担(图标层与文字并存的同款口径) */}
          <span data-trend-symbol="" aria-hidden="true">
            {TREND_SYMBOL[trend.direction]}
          </span>
          <span>{trend.text}</span>
        </div>
      )}
    </section>
  )
}

export default KpiCard