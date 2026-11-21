import type { CSSProperties } from 'react'

/**
 * 图标层:业务语义具名图标集合(唯一来源)。
 *
 * - 出处:apps/docs/02-设计令牌.md §5 —— 「业务图标风格一致,统一由 `packages/ui` 维护图标集,
 *   禁止页面各自内联 SVG 造成风格漂移」;落定口径见 design.md D4 与 spec
 *   「图标只有一处来源」。
 * - 定位:具名图形集合,不是通用图标框架 —— 只提供业务语义图标(状态档位 5 个、核验档位 3 个,
 *   后续按需增),统一 `currentColor` 填色,颜色随消费方文字令牌变化;不引第三方图标依赖。
 * - 唯一来源:状态 / 核验图形只在此文件定义,公共组件引用具名图标,不得再内联图形;
 *   业务页面 MUST NOT 自建图标集。新增档位 = 在此加一处定义(消费方换具名引用即可生效)。
 * - 可访问性:图形一律 `aria-hidden="true"` + `focusable="false"`,语义由相邻文字承担
 *   (02 §5、apps/docs/03-组件与交互规范.md:74);消费方负责保证「图标与文字并存」。
 */

/**
 * 图标入参:只开一个样式槽,供消费方给排版样式(display / flexShrink),
 * 不向调用方开放其余 svg 属性 —— 图标层不开通用图标框架(D4)。
 */
interface IconProps {
  /** 排版样式(可选):不影响图形与填色 */
  style?: CSSProperties
}

/** 状态档位 · 成功 / 通过 / 已办结:勾 */
export function StatusSuccessIcon({ style }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" width="1em" height="1em" aria-hidden="true" focusable="false" style={style}>
      <path d="M6.4 11.6 2.6 7.8l1.4-1.4 2.4 2.4 5.6-5.6 1.4 1.4z" />
    </svg>
  )
}

/** 状态档位 · 进行中:实心圆点 */
export function StatusPrimaryIcon({ style }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" width="1em" height="1em" aria-hidden="true" focusable="false" style={style}>
      <circle cx="8" cy="8" r="4.2" />
    </svg>
  )
}

/** 状态档位 · 待处理 / 预警:感叹号(竖条 + 点) */
export function StatusWarningIcon({ style }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" width="1em" height="1em" aria-hidden="true" focusable="false" style={style}>
      <rect x="7.1" y="2.6" width="1.8" height="7.2" rx="0.6" />
      <rect x="7.1" y="11.4" width="1.8" height="1.9" rx="0.6" />
    </svg>
  )
}

/** 状态档位 · 失败 / 违规:叉 */
export function StatusErrorIcon({ style }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" width="1em" height="1em" aria-hidden="true" focusable="false" style={style}>
      <path d="M4.2 3 8 6.8 11.8 3 13 4.2 9.2 8l3.8 3.8-1.2 1.2L8 9.2l-3.8 3.8L3 11.8 6.8 8 3 4.2z" />
    </svg>
  )
}

/** 状态档位 · 已取消 / 草稿 / 未登记:空心圆(中性档不指向成败) */
export function StatusNeutralIcon({ style }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" width="1em" height="1em" aria-hidden="true" focusable="false" style={style}>
      <circle cx="8" cy="8" r="4" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
  )
}

/** 核验档位 · 待核验:核验结论未出(感叹号,与状态预警档同形) */
export function VerifyPendingIcon({ style }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" width="1em" height="1em" aria-hidden="true" focusable="false" style={style}>
      <rect x="7.1" y="2.6" width="1.8" height="7.2" rx="0.6" />
      <rect x="7.1" y="11.4" width="1.8" height="1.9" rx="0.6" />
    </svg>
  )
}

/** 核验档位 · 合规:通过核验(勾,与状态成功档同形) */
export function VerifyCompliantIcon({ style }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" width="1em" height="1em" aria-hidden="true" focusable="false" style={style}>
      <path d="M6.4 11.6 2.6 7.8l1.4-1.4 2.4 2.4 5.6-5.6 1.4 1.4z" />
    </svg>
  )
}

/** 核验档位 · 异常:核验不通过(叉,与状态失败档同形) */
export function VerifyAbnormalIcon({ style }: IconProps) {
  return (
    <svg viewBox="0 0 16 16" fill="currentColor" width="1em" height="1em" aria-hidden="true" focusable="false" style={style}>
      <path d="M4.2 3 8 6.8 11.8 3 13 4.2 9.2 8l3.8 3.8-1.2 1.2L8 9.2l-3.8 3.8L3 11.8 6.8 8 3 4.2z" />
    </svg>
  )
}