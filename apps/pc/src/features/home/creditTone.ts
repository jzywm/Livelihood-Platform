/**
 * 信用分语义分档 —— 首页三张榜单卡(优质小店 / 红黑榜 / 放心供应商)的**唯一实现**。
 *
 * 依据与来源(tasks 3.5:阈值与色值一律引用唯一来源,本文件不再自持):
 * - 分档阈值:唯一来源 `@minsheng/shared` 的 `CREDIT_TIER_THRESHOLDS`,一律经 `getCreditTier`
 *   派生档位 —— 本文件**不出现 85 / 60 这类阈值字面量**
 *   (spec「红黑榜按分档语义呈现且分档只有一处来源」);
 * - 档位键 → 语义色档:唯一来源 `@minsheng/ui` 的 `CREDIT_TIER_TONE`(tasks 3.2);
 * - 语义色档 → 令牌色:唯一来源 `@minsheng/ui` 的 `creditToneColor`,令牌由调用方经
 *   `useThemeToken()` 取得后传入 —— 页面层被禁直连 antd(`eslint.config.mjs` 的
 *   `no-restricted-imports`),故本文件不 import antd,令牌类型由 `creditToneColor` 的入参推导,
 *   组件内亦无任何色值字面量;
 * - 分档文案:红榜 / 良好 / 待提升是**本业务自己的措辞**(四态设计说明 §4.1 + §9 裁决),
 *   spec 只约束阈值与色值的唯一来源、不约束措辞,故文案保留在本文件;
 * - `data-tone` 取值仍是 success / warning / error(与 StatusBadge 口径一致),既有断言不变。
 *
 * 收敛前后的差异只有「来源」:收敛前本文件自持「85 / 60 两档下界」与色值字面量,
 * 收敛后阈值只经 shared 的 `getCreditTier` 派生、色值只经 ui 的 `creditToneColor` 取令牌,
 * 对外可见行为不变。
 */
import { CREDIT_TIER_TONE, creditToneColor } from '@minsheng/ui'
import type { CreditTone as UiCreditTone } from '@minsheng/ui'
import { CreditTier, getCreditTier } from '@minsheng/shared'

/** 信用分语义档位键(与 `StatusBadge` 的 `data-tone` 口径一致,供断言);类型取自公共层,不另立一份 */
export type CreditTone = UiCreditTone

/** 主题令牌类型:由 `creditToneColor` 的入参推导,避免页面层 import antd(eslint 禁入) */
type ThemeToken = Parameters<typeof creditToneColor>[1]

/** 信用分分档:语义色(前景/浅底)+ 分档标签 */
export interface CreditBand {
  readonly tone: CreditTone
  readonly label: string
  readonly fg: string
  readonly bg: string
}

/**
 * 档位键 → 本业务文案:只有措辞,不含阈值与颜色。
 * 键取自 shared 的 `CreditTier`,档位键一旦增删此处随类型检查一起暴露。
 */
const BAND_LABEL: Record<CreditTier, string> = {
  /** 放心档(≥85):首页口径称「红榜」 */
  [CreditTier.EXCELLENT]: '红榜',
  /** 关注档(60~84):首页口径称「良好」 */
  [CreditTier.GOOD]: '良好',
  /** 风险档(<60,含负数与非有限数):首页口径称「待提升」 */
  [CreditTier.RISK]: '待提升',
}

/**
 * 按信用分取分档:阈值经 `getCreditTier`(shared 唯一来源)派生,颜色经 `creditToneColor`(ui)取令,
 * 本函数只做「档位 → 文案」的本地映射。入参与出参口径不变,新增的第二个参数是主题令牌。
 */
export function creditBand(score: number, token: ThemeToken): CreditBand {
  const tier = getCreditTier(score)
  // 档位 → 语义色档由 ui 的映射表决定(不在此写 success / warning / error 的判档逻辑)
  const tone = CREDIT_TIER_TONE[tier].tone
  const { fg, bg } = creditToneColor(tone, token)
  return { tone, label: BAND_LABEL[tier], fg, bg }
}