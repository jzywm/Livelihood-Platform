/**
 * 证照状态徽章 —— openspec 变更 add-supervise-pages · 任务 1.2
 * (spec Scenario「临期证照可辨识」:该行以临期语义徽章呈现)。
 *
 * 口径:
 * - 文案与档位只来自 `./certStatus` 的映射表,组件内不写第二份中文 / 档位判定;
 * - 图标 + 文字并存:单靠颜色不足以传达状态(`apps/docs/03-组件与交互规范.md:74`);
 *   图形取自 `@minsheng/ui` 的图标层,不在本组件内联 SVG;
 * - 颜色取设计令牌(`designTokens.color.*`),不写色值字面量;
 * - 根节点带 `data-tone` / `data-cert-status` / `data-unregistered`,供断言读取档位与降级。
 */
import type { ComponentType, CSSProperties } from 'react'
import {
  StatusErrorIcon,
  StatusNeutralIcon,
  StatusPrimaryIcon,
  StatusSuccessIcon,
  StatusWarningIcon,
  designTokens,
} from '@minsheng/ui'
import type { CertBadgeTone } from './certStatus'
import { resolveCertStatus } from './certStatus'

/** 图标容器样式:随字号缩放(width/height 取 1em),不参与文字排版 */
const ICON_STYLE: CSSProperties = { display: 'block', flexShrink: 0 }

/**
 * 档位 → 具名图标:与 `StatusBadge` 同一套语义图标(状态档位 5 个),
 * 图形定义仍只在 `packages/ui` 的图标层。
 */
const TONE_ICONS: Record<CertBadgeTone, ComponentType<{ style?: CSSProperties }>> = {
  success: StatusSuccessIcon,
  warning: StatusWarningIcon,
  error: StatusErrorIcon,
  primary: StatusPrimaryIcon,
  neutral: StatusNeutralIcon,
}

/** 档位 → 令牌对(浅底 + 深字,`apps/docs/UI设计规范.md:180`) */
const TONE_TOKENS: Record<CertBadgeTone, { readonly fg: string; readonly bg: string }> = {
  success: { fg: designTokens.color.success, bg: designTokens.color.successBg },
  warning: { fg: designTokens.color.warning, bg: designTokens.color.warningBg },
  error: { fg: designTokens.color.error, bg: designTokens.color.errorBg },
  primary: { fg: designTokens.color.primary, bg: designTokens.color.primaryBg },
  neutral: { fg: designTokens.color.textTertiary, bg: designTokens.color.divider },
}

/** 徽章样式:单行不换行,等宽内边距,字号取小号档 */
const BADGE_STYLE_BASE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: designTokens.space['1'],
  paddingInline: designTokens.space['2'],
  borderRadius: designTokens.radius.sm,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  whiteSpace: 'nowrap',
}

export interface CertStatusBadgeProps {
  /** 契约 `CertStatus` 原值(如 `EXPIRING`);未登记取值按降级口径呈现 */
  readonly status: string
}

/**
 * 证照状态徽章:图标(对读屏隐藏)+ 文字(即可访问名称)。
 * `EXPIRING` → 临期(warning)、`EXPIRED` → 已过期(error),其余契约状态同样有明确呈现。
 */
export function CertStatusBadge({ status }: CertStatusBadgeProps) {
  const { label, tone, registered } = resolveCertStatus(status)
  const { fg, bg } = TONE_TOKENS[tone]
  const ToneIcon = TONE_ICONS[tone]

  return (
    <span
      data-testid="audit-cert-status"
      data-tone={tone}
      data-cert-status={status}
      // 仅在降级时带未登记标识;契约内取值不带该属性,断言可区分两种情况
      data-unregistered={registered ? undefined : 'true'}
      style={{ ...BADGE_STYLE_BASE, background: bg, color: fg }}
    >
      <ToneIcon style={ICON_STYLE} />
      {label}
    </span>
  )
}