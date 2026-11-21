import type { CSSProperties } from 'react'
import { CreditScore, designTokens } from '@minsheng/ui'
import type { cred } from '@minsheng/api-client/src/generated'

/**
 * 一店一档 · 主体头(tasks 2.1,spec Requirement「档案六分区一屏聚合」与
 * 「价目表与禁入承诺按契约展示」,design.md D2 / D4,数据源 CRED-04 A-02)。
 *
 * 职责与口径:
 * - 只呈现契约既有字段:名称 `archive.name`、品类 `archive.category`、信用分
 *   `archive.creditScore`;证照 / 处罚 / 抽检 / 投诉率 / 好评率 / 价目表 / 动态流由同页其他
 *   分区承担,本组件不越界渲染;
 * - 脱敏原样展示(spec Scenario「脱敏数据原样展示」):`name` 由服务端脱敏(契约注释
 *   「张*饭馆」),此处 MUST NOT 还原、拼接或二次脱敏,`*` 原样呈现;
 * - 信用分档位唯一来源:`CreditScore` 内部经 shared 的 `getCreditTier` /
 *   `CREDIT_TIER_THRESHOLDS` 派生档位,本组件只传分值,不持有分档阈值,也不写字面色值
 *   (spec「信用分以已定档阈值为唯一来源」);
 * - 承诺与禁购只在有值时展示(design.md D4):`commitment.status === 'COMMITTED'` 才显示
 *   「未成年人禁入承诺」;`ageGate.restricted === true` 才显示「禁未成年」。二者不出现时不留
 *   空位、不显示灰色「未承诺」——否则会让用户误以为该商户承诺过(spec Scenario「承诺未标注」)。
 *   文案按用户裁决固定;语义由文字承担,不单靠颜色。
 * - 标识形态:两个标识为自绘内联徽标,颜色只取 `designTokens` 语义令牌。**未**使用
 *   `StatusBadge`:其文案与档位只来自 packages/shared 的状态词表,cred 域只登记红/黑榜,
 *   `COMMITTED` / `restricted` 未登记,扩表会越界改 `packages/**`(裁决 R4,偏差记入 DEVIATION);
 * - 标题层级:页面 `h1` 由页面容器(`PageContainer`)承载(design.md D1「不出现第二个 h1」),
 *   故商户名用 `h2`;
 * - `anomalyTags` 归 2.2,本组件不渲染(裁决 R5);
 * - 本组件不取数、不读路由、不判断角色,`archive` 缺失时返回 null(裁决 R2),由页面四态容器
 *   决定空 / 错误 / 不存在态的表达。
 */

/** 契约生成物类型:经 generated 聚合入口按服务命名空间取用,不手写同形类型 */
type MerchantArchive = cred.components['schemas']['MerchantArchive']
type CommitmentResult = cred.components['schemas']['CommitmentResult']
type AgeGateResult = cred.components['schemas']['AgeGateResult']

export interface ShopHeaderProps {
  /** 档案主体:缺失时本组件不渲染(数据态由页面容器表达) */
  archive?: MerchantArchive
  /** 未成年人禁入承诺:只有 `COMMITTED` 才呈现标识 */
  commitment?: CommitmentResult
  /** 禁购标记:只有 `restricted === true` 才呈现标识 */
  ageGate?: AgeGateResult
}

/** 固定文案(裁决 R3):不出现时不渲染,不用「未承诺」等占位冒充 */
const COMMITMENT_LABEL = '未成年人禁入承诺'
const AGE_GATE_LABEL = '禁未成年'

/** 主体头布局:身份信息与信用分左右分布,窄屏自动换行 */
const ROOT_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'flex-start',
  justifyContent: 'space-between',
  gap: designTokens.space['4'],
}

const IDENTITY_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  minWidth: 0,
}

const NAME_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize['2xl'],
  fontWeight: 600,
  color: designTokens.color.text,
}

const CATEGORY_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.textSecondary,
}

/** 标识行:只在至少一个标识成立时渲染,两个都不成立时不留空位(design.md D4) */
const BADGES_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['2'],
}

const BADGE_BASE_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  paddingInline: designTokens.space['2'],
  borderRadius: designTokens.radius.sm,
  fontSize: designTokens.fontSize.sm,
  whiteSpace: 'nowrap',
}

/** 标识配色:承诺 = 肯定语义;禁购 = 限制语义;色值只取设计令牌,不写字面色值 */
const COMMITMENT_BADGE_STYLE: CSSProperties = {
  ...BADGE_BASE_STYLE,
  color: designTokens.color.success,
  background: designTokens.color.successBg,
}

const AGE_GATE_BADGE_STYLE: CSSProperties = {
  ...BADGE_BASE_STYLE,
  color: designTokens.color.error,
  background: designTokens.color.errorBg,
}

/**
 * 一店一档主体头:名称 + 品类 + 信用分 + 承诺 / 禁购标识。
 * 承诺与禁购的展示条件原样对齐 design.md D4,条件不成立即整段不渲染。
 */
export function ShopHeader({ archive, commitment, ageGate }: ShopHeaderProps) {
  // 档案缺失:不渲染主体头,不用占位内容冒充商户信息(裁决 R2)
  if (archive === undefined) {
    return null
  }

  const committed = commitment?.status === 'COMMITTED'
  const restricted = ageGate?.restricted === true

  return (
    <section data-testid="shop-header" aria-label="商户主体信息" style={ROOT_STYLE}>
      <div style={IDENTITY_STYLE}>
        {/* 名称原样输出:服务端已脱敏,* 不回填、不还原(spec「脱敏数据原样展示」) */}
        <h2 data-testid="shop-header-name" style={NAME_STYLE}>
          {archive.name}
        </h2>
        <p data-testid="shop-header-category" style={CATEGORY_STYLE}>
          {archive.category}
        </p>
        {committed || restricted ? (
          <div data-testid="shop-header-badges" style={BADGES_STYLE}>
            {committed ? (
              <span data-testid="shop-header-commitment" style={COMMITMENT_BADGE_STYLE}>
                {COMMITMENT_LABEL}
              </span>
            ) : null}
            {restricted ? (
              <span data-testid="shop-header-age-gate" style={AGE_GATE_BADGE_STYLE}>
                {AGE_GATE_LABEL}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      {/* 分档由 CreditScore 经 shared 阈值派生:本组件只给分值,不传档位 */}
      <CreditScore score={archive.creditScore} testId="shop-header-credit" />
    </section>
  )
}