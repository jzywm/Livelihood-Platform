import { theme } from 'antd'
import type { ComponentType, CSSProperties } from 'react'
import { getStatusEntry } from '../../../shared/src/status'
import type { StatusDomain, StatusTone } from '../../../shared/src/status'
import {
  StatusErrorIcon,
  StatusNeutralIcon,
  StatusPrimaryIcon,
  StatusSuccessIcon,
  StatusWarningIcon,
} from '../icons'
import { designTokens } from '../tokens/tokens'

/**
 * 状态徽章(tasks 3.1-3.4,spec「状态徽章以图标与文字共同表达语义」)。
 *
 * 接口按 design.md D2:域 + 枚举值双参查表 —— 同一枚举值在不同域含义不同
 * (PENDING 在 settle / delivery / aicore 各指一件事),单键会串档。
 *
 * 三条硬约束:
 * 1. 文案与档位只来自 packages/shared 的状态词表,组件不持有第二份中文映射
 *    (apps/docs/03-组件与交互规范.md:9、:52)。
 * 2. 未登记枚举按 design.md D3 降级为「原始枚举值 + 中性档位」,不空白、不抛错、不回退「未知」;
 *    根节点带 data-unregistered 供断言。
 * 3. 颜色一律取 AntD 主题令牌(`theme.useToken()`,由 UiThemeProvider 注入 tokens.ts 的映射),
 *    浅底 + 深字取 apps/docs/UI设计规范.md:180 口径,组件内无字面色值。
 */

/** 图标容器样式:随字号缩放(width/height 取 1em),不参与文字排版 */
const ICON_STYLE: CSSProperties = { display: 'block', flexShrink: 0 }

/**
 * 档位 → 具名图标:与文字并存,不单靠颜色区分状态
 * (apps/docs/03-组件与交互规范.md:74、apps/docs/UI设计规范.md:231)。
 * 图形一律来自 ../icons 图标层(spec「图标只有一处来源」、design.md D4),
 * 组件内不再持有任何图形定义。
 */
const TONE_ICONS: Record<StatusTone, ComponentType<{ style?: CSSProperties }>> = {
  /** 成功 / 通过 / 已办结:勾 */
  success: StatusSuccessIcon,
  /** 进行中:实心圆点 */
  primary: StatusPrimaryIcon,
  /** 待处理 / 预警:感叹号(竖条 + 点) */
  warning: StatusWarningIcon,
  /** 失败 / 违规:叉 */
  error: StatusErrorIcon,
  /** 已取消 / 草稿 / 未登记:空心圆(中性档不指向成败) */
  neutral: StatusNeutralIcon,
}

export interface StatusBadgeProps {
  /** 契约所在服务域;与 status 一起构成查表键(design.md D2) */
  domain: StatusDomain
  /** 契约枚举原值(如 'PROCESSING');未登记时按 design.md D3 降级 */
  status: string
  /** 展示尺寸,缺省 md */
  size?: 'sm' | 'md'
}

/**
 * 状态徽章:图标(对读屏隐藏)+ 文字(即可访问名称)。
 * 根节点暴露 `data-tone` 供断言档位、`data-size` 供断言尺寸。
 */
export function StatusBadge({ domain, status, size = 'md' }: StatusBadgeProps) {
  const { token } = theme.useToken()

  // 未登记/域不存在一律返回 undefined(shared 侧绝不抛错),此处按 D3 降级
  const entry = getStatusEntry(domain, status)
  const tone: StatusTone = entry ? entry.tone : 'neutral'
  const label = entry ? entry.label : status

  // 档位 → 令牌对(浅底 + 深字)。neutral 档借用中性层级令牌,不新造灰(design.md D7 T2)
  const toneTokens: Record<StatusTone, { readonly fg: string; readonly bg: string }> = {
    success: { fg: token.colorSuccess, bg: token.colorSuccessBg },
    warning: { fg: token.colorWarning, bg: token.colorWarningBg },
    error: { fg: token.colorError, bg: token.colorErrorBg },
    primary: { fg: token.colorPrimary, bg: token.colorPrimaryBg },
    neutral: { fg: token.colorTextTertiary, bg: token.colorSplit },
  }
  const { fg, bg } = toneTokens[tone]
  // 具名图标(对读屏隐藏由图标层固化);颜色随徽章文字令牌变化
  const ToneIcon = TONE_ICONS[tone]

  const style: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: token.paddingXXS,
    paddingInline: size === 'sm' ? token.paddingXXS : token.paddingXS,
    borderRadius: token.borderRadiusSM,
    background: bg,
    color: fg,
    fontSize: size === 'sm' ? token.fontSizeSM : token.fontSize,
    lineHeight: token.lineHeight,
    whiteSpace: 'nowrap',
    // 状态切换过渡取动效令牌(design.md D7 T4),不写字面时长
    transition: `background-color ${designTokens.motion.durationFast}, color ${designTokens.motion.durationFast}`,
  }

  return (
    <span
      style={style}
      data-tone={tone}
      data-size={size}
      // 仅在降级时带上未登记标识;已登记枚举不带该属性(断言可区分两种情况)
      data-unregistered={entry ? undefined : 'true'}
    >
      <ToneIcon style={ICON_STYLE} />
      {label}
    </span>
  )
}
