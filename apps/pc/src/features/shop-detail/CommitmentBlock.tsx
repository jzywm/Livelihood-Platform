import type { CSSProperties } from 'react'
import { designTokens } from '@minsheng/ui'
import { DATE_PLACEHOLDER, formatDateTime } from '@minsheng/shared'
import type { cred } from '@minsheng/api-client/src/generated'

/**
 * 承诺与禁购明细(tasks 2.4,spec Requirement「价目表与禁入承诺按契约展示」,
 * design.md D4 / D7,数据源 CRED-04 的 `commitment` 与 `ageGate`)。
 *
 * 口径:
 * - 只展示、不标注:契约的承诺标注 / 撤销(M-05)与禁购标记(M-06)不在本期,
 *   本组件不出现标注 / 撤销 / 编辑入口,也不放禁用按钮冒充可用功能(design.md D7);
 * - 展示条件严格对齐 D4:`commitment.status === 'COMMITTED'` 才出现承诺;
 *   `ageGate.restricted === true` 才出现禁购;两者都不成立时返回 `null`,不占位、
 *   不显示灰色「未承诺」——那会让人误以为该商户承诺过(spec Scenario「承诺未标注」);
 * - 文案取契约语义(裁决 R4):明细区用完整句式,与主体头 `ShopHeader` 的紧凑徽章
 *   文案不同;`updatedAt` 缺失时只省略「最后更新」从句,不补占位时间;
 * - 审计信息只到「最后更新时间」为止:不渲染操作人、原因或历史(裁决 R6);
 * - 不使用 `StatusBadge`:其文案只来自 packages/shared 的状态词表,cred 域只登记
 *   红 / 黑榜,`COMMITTED` / `restricted` 未登记,扩表会越界改 packages/**;
 *   视觉标识自绘,颜色只取 `designTokens`,不写字面色值(裁决 R5,偏差记入 DEVIATION);
 * - 颜色语义与 `ShopHeader` 同色系:承诺 = 肯定(success),禁购 = 限制(error);
 *   语义主要由文字承担,不单靠颜色。
 */

type CommitmentResult = cred.components['schemas']['CommitmentResult']
type AgeGateResult = cred.components['schemas']['AgeGateResult']

/** 契约时间展示口径:沿用 `@minsheng/shared` 的东八区格式化,组件不自行拼日期 */
const UPDATED_AT_LABEL = '最后更新'

/** 承诺明细句式(裁决 R4):与头部徽章「未成年人禁入承诺」不同,这里是明细说明 */
const COMMITMENT_SENTENCE = '已标注未成年人禁入承诺'

/** 禁购明细句式(裁决 R4):契约语义为「禁未成年」,不使用「禁购」等自造状态词 */
const AGE_GATE_SENTENCE = '该商户已被标记为禁未成年'

/** 区块布局:两条明细纵向排列,间距取 8pt 栅格令牌 */
const ROOT_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
}

/** 单条明细:圆点标识 + 文字;文字换行时不压到标识上 */
const ROW_STYLE: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: designTokens.space['2'],
  margin: 0,
}

const TEXT_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.md,
  lineHeight: designTokens.lineHeight.body,
  color: designTokens.color.text,
}

/** 圆点标识:颜色只取语义令牌(承诺 success / 禁购 error),不写字面色值 */
const markerStyle = (color: string): CSSProperties => ({
  display: 'inline-block',
  flexShrink: 0,
  width: designTokens.space['2'],
  height: designTokens.space['2'],
  borderRadius: designTokens.radius.full,
  background: color,
})

/**
 * 明细文字:固定句式 + 可选「最后更新」从句。
 * `updatedAt` 缺失 / 空白 / 无法解析为时间时只保留主句,不用「—」冒充一次更新时间
 * (与 PriceListSection.tsx 的 `updatedAtText` 同口径:不显示 shared 的日期占位符)。
 */
function detailText(sentence: string, updatedAt: string | undefined): string {
  const raw = updatedAt?.trim() ?? ''
  if (raw === '') {
    return sentence
  }
  const formatted = formatDateTime(raw)
  if (formatted === DATE_PLACEHOLDER) {
    return sentence
  }
  return `${sentence}，${UPDATED_AT_LABEL}：${formatted}`
}

/**
 * 承诺与禁购明细区。
 *
 * `commitment` 只有 `COMMITTED` 参与展示,`REVOKED` 视为未承诺(不渲染、不显示灰态);
 * `ageGate` 只有 `restricted === true` 参与展示;两者都不成立时整体返回 `null`。
 */
export function CommitmentBlock({
  commitment,
  ageGate,
}: {
  commitment?: CommitmentResult
  ageGate?: AgeGateResult
}) {
  const committed = commitment?.status === 'COMMITTED' ? commitment : undefined
  const restricted = ageGate?.restricted === true ? ageGate : undefined

  // 两者都不成立:不占位、不留灰态(design.md D4)
  if (committed === undefined && restricted === undefined) {
    return null
  }

  return (
    <section
      aria-label="禁入承诺与禁购说明"
      data-testid="shop-detail-commitment-block"
      style={ROOT_STYLE}
    >
      {committed === undefined ? null : (
        <p data-testid="shop-detail-commitment" style={ROW_STYLE}>
          <span
            aria-hidden="true"
            data-marker="commitment"
            style={markerStyle(designTokens.color.success)}
          />
          <span style={TEXT_STYLE}>{detailText(COMMITMENT_SENTENCE, committed.updatedAt)}</span>
        </p>
      )}
      {restricted === undefined ? null : (
        <p data-testid="shop-detail-age-gate" style={ROW_STYLE}>
          <span
            aria-hidden="true"
            data-marker="age-gate"
            style={markerStyle(designTokens.color.error)}
          />
          <span style={TEXT_STYLE}>{detailText(AGE_GATE_SENTENCE, restricted.updatedAt)}</span>
        </p>
      )}
    </section>
  )
}
