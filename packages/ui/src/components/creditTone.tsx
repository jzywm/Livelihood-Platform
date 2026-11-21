import type { GlobalToken } from 'antd'
import type { ComponentType, CSSProperties } from 'react'
import { CREDIT_TIER_DICTIONARY, CreditTier } from '../../../shared/src/credit'
import { StatusErrorIcon, StatusSuccessIcon, StatusWarningIcon } from '../icons'

/**
 * 信用档位 → 语义色 + 图标(唯一一处;tasks 3.2 + 3.3,spec「红黑榜按分档语义呈现且分档只有一处来源」
 * 与「信用分以已定档阈值为唯一来源」)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——本文件只导出常量表与取色函数,不渲染任何节点,不透传任何底层属性;
 * - 收窄:档位键只接受 `packages/shared` 的 `CreditTier` 三档;中文文案一律取自
 *   `CREDIT_TIER_DICTIONARY`(本文件不重写第二份文案);色值只由 `creditToneColor` /
 *   `creditUntieredColor` 从 AntD 主题令牌映射(本文件无任何色值字面量);图标只取自 `../icons`
 *   的具名图形(本文件不持有图形定义);
 * - 断言:「三档 tone 与 Icon 映射正确且 label 与 shared 字典逐字一致」
 *   「本文件不持有第二份档位文案」「creditToneColor 与生产主题令牌逐项相等」(./creditTone.test.tsx)。
 *
 * 单一来源:分档阈值只存在于 `@minsheng/shared` 的 `CREDIT_TIER_THRESHOLDS`,消费方(RankList /
 * CreditScore)一律经 `getCreditTier` 派生档位;「档位键 → 令牌色 + 具名图标」只在本文件映射,
 * 两个组件不得各写一份。
 */

/** 语义色档:只三档,与 CreditTier 一一对应,不新增中性档(中性由 creditUntieredColor 承担) */
export type CreditTone = 'success' | 'warning' | 'error'

/** 一个档位的呈现规格:档位键 + 中文文案 + 语义色档 + 具名图标 */
export interface CreditToneSpec {
  /** 档位键(与 shared 的 CreditTier 同一取值) */
  readonly tier: CreditTier
  /** 中文档位名:逐字取自 shared 的 `CREDIT_TIER_DICTIONARY`,本文件不重写文案 */
  readonly label: string
  /** 语义色档:creditToneColor 据此取令牌 */
  readonly tone: CreditTone
  /** 具名图标:取自 ../icons,图形对读屏隐藏,语义由文字承担 */
  readonly Icon: ComponentType<{ style?: CSSProperties }>
}

/**
 * 档位 → 呈现规格(唯一映射)。
 *
 * 键与档位键同源(用 `CreditTier.*` 计算键),文案与色档只在这一点登记:
 * 阈值变更只需改 shared 的 `CREDIT_TIER_THRESHOLDS`,本表与两个组件源码无需改动
 * (spec 场景「阈值变更一处生效」)。
 */
export const CREDIT_TIER_TONE: Record<CreditTier, CreditToneSpec> = {
  /** 放心档(≥85):成功档 + 勾 */
  [CreditTier.EXCELLENT]: {
    tier: CreditTier.EXCELLENT,
    label: CREDIT_TIER_DICTIONARY[CreditTier.EXCELLENT].label,
    tone: 'success',
    Icon: StatusSuccessIcon,
  },
  /** 关注档(60~84):预警档 + 感叹号 */
  [CreditTier.GOOD]: {
    tier: CreditTier.GOOD,
    label: CREDIT_TIER_DICTIONARY[CreditTier.GOOD].label,
    tone: 'warning',
    Icon: StatusWarningIcon,
  },
  /** 风险档(<60,含负数与非有限数):失败档 + 叉 */
  [CreditTier.RISK]: {
    tier: CreditTier.RISK,
    label: CREDIT_TIER_DICTIONARY[CreditTier.RISK].label,
    tone: 'error',
    Icon: StatusErrorIcon,
  },
}

/**
 * 语义色档 → 令牌对(浅底 + 深字,口径同 StatusBadge)。
 *
 * 令牌类型取 AntD 的 `GlobalToken`(等价于 `ReturnType<typeof theme.useToken>['token']`),
 * 调用方在组件内经 `theme.useToken()` 取得并传入——本函数自身不碰 React 与主题上下文。
 */
export function creditToneColor(
  tone: CreditTone,
  token: GlobalToken,
): { fg: string; bg: string } {
  const table: Record<CreditTone, { readonly fg: string; readonly bg: string }> = {
    success: { fg: token.colorSuccess, bg: token.colorSuccessBg },
    warning: { fg: token.colorWarning, bg: token.colorWarningBg },
    error: { fg: token.colorError, bg: token.colorErrorBg },
  }
  const { fg, bg } = table[tone]
  return { fg, bg }
}

/**
 * 未定档取色(中性,不带任何分档语义)。
 *
 * 供 CreditScore 在 `showTier === false` 时使用:spec 场景「阈值未定档时不给出分档」
 * 要求此时不呈现分档结论,故分量既不用 success/warning/error 令牌,也不新造灰
 * ——文字取 `colorText`、底/轨道取 `colorSplit`(02:45 分割线,口径同 StatusBadge 中性档)。
 */
export function creditUntieredColor(token: GlobalToken): { fg: string; bg: string } {
  return { fg: token.colorText, bg: token.colorSplit }
}