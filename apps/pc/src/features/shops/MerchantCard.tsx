import type { CSSProperties } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { CreditScore, EntityCard, designTokens } from '@minsheng/ui'
import type { MerchantListItem } from './data/merchants'

/**
 * 商户卡(任务 3.1 商户卡网格 + 4.3 进店跳转)。
 *
 * 口径来源:design.md D3「商户卡只映射契约字段」与 D7「四态容器归页面,网格与卡片保持纯展示」。
 *
 * 本组件是**纯展示件**:
 * - 不取数、不包四态容器、不渲染空态与分页(四态由页面层的 `DataStateBoundary` 承载);
 * - 只映射 CRED-02 契约里的六个字段:`merchantId` / `name` / `category` / `creditScore` /
 *   `reviewRate` / `complaintRate`;
 * - 信用分档位**不在这里定档**:`CreditScore` 内部经 `@minsheng/shared` 的 `getCreditTier`
 *   派生档位、经主题令牌取语义色,与红黑榜同源(本文件不出现 85/60 或任何色值字面量);
 * - 好评率 / 投诉率统一用 `Intl.NumberFormat('zh-CN', { style: 'percent',
 *   maximumFractionDigits: 0 })` 展示,不各自拼百分比;
 * - `complaintRate` 为可选字段,**缺省时整段不渲染**,不显示 0% 冒充「有数据且为零」;
 * - 跳转只到 S-02 `/shops/:id`:整卡点击经 `EntityCard` 的 `onClick` 回调注入,
 *   内部「进店看一店一档」是 `<Link>`,并阻断冒泡,保证同一路径只 push 一次;
 * - 不内建角色判断(登录守卫与权限在路由层)。
 *
 * 为什么**不渲染**商品区、距离、评分、服务单数、核验标记:
 * CRED-02 的条目只有上面六个字段,这些内容在契约里根本不存在。渲染「商品区 / 距离」空壳、
 * 写「暂无商品」之类的占位,会让用户与验收误判为「已接入但当前为空」;用 `reviewRate`
 * 冒充「评分 4.9」更是语义造假(design.md D3)。因此这些区块一律不出现,也不给占位文案。
 */
export interface MerchantCardProps {
  /** 契约条目:名称 / 品类 / 信用分 / 好评率 / 投诉率(投诉率可选) */
  readonly merchant: MerchantListItem
}

/** 百分比格式化:全卡唯一口径(0–1 的小数 → 整数百分比) */
const PERCENT_FORMAT = new Intl.NumberFormat('zh-CN', {
  style: 'percent',
  maximumFractionDigits: 0,
})

/** 卡内文字取设计令牌,不写字号 / 色值字面量 */
const NAME_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.lg,
  color: designTokens.color.text,
}

/**
 * 品类(副信息):design.md D3 的「副信息 = category」。
 * 带「品类：」前缀是为了让单独一行也有语义,不依赖上下文猜测这是行业名。
 */
const CATEGORY_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textSecondary,
}

/** 好评率 / 投诉率行:等宽数字,避免数字跳动 */
const RATE_ROW_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: designTokens.space['2'],
  margin: 0,
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.textSecondary,
  fontVariantNumeric: 'tabular-nums',
}

/** 进店入口:文本链接口径(主色),不抢整卡点击的主次 */
const ACTION_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.sm,
  color: designTokens.color.primary,
  whiteSpace: 'nowrap',
}

/**
 * 商户卡:名称(标题)+ 品类(副信息)+ 信用分档位 + 好评率 + 可选投诉率 + 进店入口。
 * 整卡可点击跳 `/shops/:id`,内部链接阻止冒泡避免重复 push(任务 4.3)。
 */
export function MerchantCard({ merchant }: MerchantCardProps) {
  const navigate = useNavigate()
  // 唯一跳转目标:S-02 一店一档档案公开页;不跳 S-03/S-06(spec「MUST NOT 跳到未交付的冒充功能」)
  const detailPath = `/shops/${merchant.merchantId}`

  return (
    <EntityCard
      testId="merchant-card"
      title={
        // data-merchant-id 供断言「卡片与地址栏是同一个商户」,不参与视觉
        <h3 data-merchant-id={merchant.merchantId} style={NAME_STYLE}>
          {merchant.name}
        </h3>
      }
      actions={
        // 内部入口自成一跳:点击与回车都阻断冒泡,避免整卡的 onClick 再 push 一次同一路径
        <Link
          to={detailPath}
          style={ACTION_STYLE}
          onClick={(event) => {
            event.stopPropagation()
          }}
          onKeyDown={(event) => {
            event.stopPropagation()
          }}
        >
          进店看一店一档
        </Link>
      }
      meta={
        <>
          <p style={CATEGORY_STYLE}>品类：{merchant.category}</p>
          <CreditScore score={merchant.creditScore} testId="merchant-card-credit" />
          <p style={RATE_ROW_STYLE}>
            <span data-testid="merchant-card-review-rate">
              好评率 {PERCENT_FORMAT.format(merchant.reviewRate)}
            </span>
            {merchant.complaintRate === undefined ? null : (
              // 投诉率缺省即整段不渲染:不画空壳、不写 0%
              <span data-testid="merchant-card-complaint-rate">
                投诉率 {PERCENT_FORMAT.format(merchant.complaintRate)}
              </span>
            )}
          </p>
        </>
      }
      onClick={() => {
        navigate(detailPath)
      }}
    />
  )
}

export default MerchantCard