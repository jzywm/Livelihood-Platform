import { theme } from 'antd'
import type { CSSProperties, ReactNode } from 'react'
import { getCreditTier } from '../../../shared/src/credit'
import { designTokens } from '../tokens/tokens'
import { CREDIT_TIER_TONE, creditToneColor, creditUntieredColor } from './creditTone'

/**
 * 信用分(tasks 3.3,spec「信用分以已定档阈值为唯一来源」)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——自绘环形仪表(SVG),不透传任何底层组件属性;颜色取主题令牌,间距/圆角取 designTokens;
 * - 收窄:`score` 是唯一数据入参,档位 MUST NOT 由调用方传入,一律经 `getCreditTier` 派生;
 *   `dimensions` 只提供「键 + 标签 + 内容」三个槽位(四维构成),不解释其语义、不排序、不合计;
 *   `showTier` 缺省 true,置 false 时**只呈现分数**:不渲染分档文字、不渲染分档图标、根节点不带
 *   `data-tier`,环形取中性令牌(`creditUntieredColor`)——这是 spec 场景「阈值未定档时不给出分档」
 *   的降级形态,即未定档时组件不给出任何分档结论(口径同 D3);`size` 缺省 md;`testId` 缺省
 *   'credit-score';本组件不取数、不判断角色与权限,无路由/角色上下文即可渲染;
 * - 断言:「showTier 缺省呈现分档文字与图标」「showTier 为 false 时只呈现分数且无 data-tier」
 *   「同一分值与红黑榜条目同档」「dimensions 呈现四维槽位」「无 Provider 可直接渲染」
 *   「分值跨档时分数、文字与语义色同步」(CreditScore.test.tsx)。
 *
 * 阈值来自 `@minsheng/shared` 的 `CREDIT_TIER_THRESHOLDS`,颜色与图标来自 `./creditTone`,
 * 本组件不持有阈值与色值字面量。
 */

/** 环形仪表直径(px):尺寸登记在此,组件内不散写;md 用于列表卡内嵌,lg 用于档案卡主位 */
const RING_SIZE: Record<'md' | 'lg', number> = { md: 96, lg: 128 }

/**
 * 分数刻度上限(满环对应值)。
 * 这是**分数刻度**而非分档阈值:分档阈值只在 shared 的 `CREDIT_TIER_THRESHOLDS`,此处不参与定档。
 */
const SCORE_MAX = 100

/** 环宽取间距令牌 8px(02 §3 8pt 栅格),不写字面数值 */
const RING_STROKE = Number.parseInt(designTokens.space['2'], 10)

/** 文字放大倍数:分数主数字相对基础字号,免去在组件里散写字号数值 */
const SCORE_FONT_SCALE: Record<'md' | 'lg', number> = { md: 1.5, lg: 2 }

/**
 * 分数 → 环填充比例。
 * 非有限数(NaN / ±Infinity)按 0 呈现:不抛错、不画出错误弧长,档位另行由 shared 落「风险」。
 */
function ringRatio(score: number): number {
  if (!Number.isFinite(score)) {
    return 0
  }
  const clamped = Math.min(Math.max(score, 0), SCORE_MAX)
  return clamped / SCORE_MAX
}

/** 四维构成槽位:标签 + 内容,内容由调用方给定,本组件不解释其语义 */
export interface CreditScoreDimension {
  /** 维度键:断言与 React key 用 */
  key: string
  /** 维度标签,如「履约」「投诉」 */
  label: string
  /** 维度内容(数值/进度/说明均可) */
  value: ReactNode
}

export interface CreditScoreProps {
  /** 信用分:档位由它派生,组件不接受外部档位入参 */
  score: number
  /** 四维构成槽位;缺省时不渲染该区域 */
  dimensions?: readonly CreditScoreDimension[]
  /** 是否呈现分档结论,缺省 true;置 false 时只呈现分数(spec「阈值未定档时不给出分档」) */
  showTier?: boolean
  /** 尺寸档,缺省 md */
  size?: 'md' | 'lg'
  /** 断言定位标识,缺省 'credit-score' */
  testId?: string
}

export function CreditScore({
  score,
  dimensions,
  showTier = true,
  size = 'md',
  testId = 'credit-score',
}: CreditScoreProps) {
  const { token } = theme.useToken()

  // 档位一律由 shared 派生;showTier 为 false 时整条分档结论(文字/图标/data-tier/语义色)都不呈现
  const tier = getCreditTier(score)
  const spec = CREDIT_TIER_TONE[tier]
  const TierIcon = spec.Icon
  const { fg, bg } = showTier ? creditToneColor(spec.tone, token) : creditUntieredColor(token)

  const diameter = RING_SIZE[size]
  const radius = (diameter - RING_STROKE) / 2
  const circumference = 2 * Math.PI * radius
  const ratio = ringRatio(score)
  const center = diameter / 2

  const rootStyle: CSSProperties = {
    display: 'flex',
    flexDirection: 'column',
    gap: designTokens.space['4'],
    alignItems: 'flex-start',
    color: token.colorText,
  }

  return (
    <section
      // showTier 为 false 时根节点不带 data-tier:外部据此也读不到分档结论
      data-testid={testId}
      data-tier={showTier ? tier : undefined}
      data-size={size}
      aria-label={showTier ? `信用分 ${spec.label}` : '信用分'}
      style={rootStyle}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: designTokens.space['4'] }}>
        <div style={{ position: 'relative', width: diameter, height: diameter, flexShrink: 0 }}>
          <svg
            width={diameter}
            height={diameter}
            viewBox={`0 0 ${diameter} ${diameter}`}
            aria-hidden="true"
            focusable="false"
          >
            {/* 轨道:未走过的一段,取浅底令牌 */}
            <circle
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke={bg}
              strokeWidth={RING_STROKE}
            />
            {/* 弧长:分数决定填充比例;取色只经 ./creditTone 的映射 */}
            <circle
              data-ring-ratio={ratio.toFixed(2)}
              cx={center}
              cy={center}
              r={radius}
              fill="none"
              stroke={fg}
              strokeWidth={RING_STROKE}
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - ratio)}
              transform={`rotate(-90 ${center} ${center})`}
            />
          </svg>
          {/* 分数数字压在环中心:分数始终呈现,与是否呈现分档无关 */}
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              color: fg,
            }}
          >
            <span style={{ fontSize: token.fontSize * SCORE_FONT_SCALE[size], fontWeight: 600 }}>
              {score}
            </span>
            <span style={{ fontSize: token.fontSizeSM, color: token.colorTextSecondary }}>分</span>
          </div>
        </div>

        {showTier ? (
          // 分档结论:图标(对读屏隐藏)+ 文字并存,不单靠颜色;data-tier-icon 供断言分档图标的有无
          <span
            data-tier-icon={tier}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: token.paddingXXS,
              paddingInline: designTokens.space['2'],
              borderRadius: designTokens.radius.sm,
              background: bg,
              color: fg,
              fontSize: token.fontSize,
              whiteSpace: 'nowrap',
            }}
          >
            <TierIcon style={{ display: 'block', flexShrink: 0 }} />
            {spec.label}
          </span>
        ) : null}
      </div>

      {dimensions && dimensions.length > 0 ? (
        // 四维构成槽位:只做结构与分区,不合计、不排序、不解释语义
        <dl
          style={{
            margin: 0,
            width: '100%',
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(96px, 1fr))',
            gap: designTokens.space['3'],
          }}
        >
          {dimensions.map((dimension) => (
            <div
              key={dimension.key}
              data-dimension={dimension.key}
              style={{ display: 'flex', flexDirection: 'column', gap: designTokens.space['1'] }}
            >
              <dt style={{ color: token.colorTextSecondary, fontSize: token.fontSizeSM }}>
                {dimension.label}
              </dt>
              <dd style={{ margin: 0, color: token.colorText, fontSize: token.fontSize }}>
                {dimension.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  )
}