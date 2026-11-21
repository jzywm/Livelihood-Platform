import type { CSSProperties, ReactNode } from 'react'
import { ArchiveCard, CreditScore, designTokens } from '@minsheng/ui'
import type { ArchiveSection } from '@minsheng/ui'
import type { cred } from '@minsheng/api-client/src/generated'

type MerchantArchive = cred.components['schemas']['MerchantArchive']

/**
 * 档案六分区(tasks 2.2,spec Requirement「档案六分区一屏聚合」,design.md D2)。
 *
 * 口径:
 * - 只映射契约既有字段:证照(`license.licenseNo` + `license.validTo`,**只有一份证照**)、
 *   处罚(`punishments`)、抽检(`inspections`)、投诉率(`complaintRate`)、好评率(`reviewRate`)、
 *   信用分(`creditScore`,交 `CreditScore` 呈现);契约没有许可证、处罚日期与抽检结论,
 *   故本组件 MUST NOT 出现「许可证」分区,也不把字符串数组拆成日期/结论(design.md D2)。
 * - 分区顺序固定为上面列举顺序,`ArchiveCard` 按传入顺序渲染、不排序。
 * - 单分区无数据时把 `content` 传 `null`:空态文案与「原位呈现」都由 `ArchiveCard` 负责,
 *   本组件不自写「暂无」,也不删分区节点,其余分区的结构与位置不变(03 §4 空态)。
 * - `anomalyTags` 是档案头部的提示标签,渲染在档案卡**上方**,不占第七分区(design.md D2);
 *   无标记时不渲染该提示区。
 * - 百分比一律 `Intl.NumberFormat` 的 `percent` 样式格式化,组件内不手拼 `%`
 *   (`0.01 → 1%`、`0.955 → 95.5%`);档案区没有金额字段,故不引入 `formatMoney`。
 * - 数据原样展示,不二次脱敏、不还原(spec Scenario「脱敏数据原样展示」)。
 */

/** 百分比格式化器:唯一实现在此,组件内不散写 `%` 或乘 100 */
const PERCENT_FORMAT = new Intl.NumberFormat('zh-CN', {
  style: 'percent',
  maximumFractionDigits: 2,
})

/** 分区键与标题:顺序即渲染顺序(UI设计规范:195 / design.md D2) */
const SECTION_TITLES: readonly { key: ArchiveSection['key']; title: string }[] = [
  { key: 'licenses', title: '证照' },
  { key: 'penalties', title: '处罚' },
  { key: 'inspections', title: '抽检' },
  { key: 'complaintRate', title: '投诉率' },
  { key: 'positiveRate', title: '好评率' },
  { key: 'creditScore', title: '信用分' },
]

const LIST_STYLE: CSSProperties = {
  margin: 0,
  paddingInlineStart: designTokens.space['4'],
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.text,
}

const FIELD_LIST_STYLE: CSSProperties = {
  margin: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  fontSize: designTokens.fontSize.md,
}

const FIELD_ROW_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: designTokens.space['2'],
}

const FIELD_LABEL_STYLE: CSSProperties = {
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
}

const FIELD_VALUE_STYLE: CSSProperties = {
  margin: 0,
  color: designTokens.color.text,
  fontVariantNumeric: 'tabular-nums',
  wordBreak: 'break-all',
}

/** 百分比数值:等宽数字,便于六个分区纵向对齐 */
const RATE_STYLE: CSSProperties = {
  fontSize: designTokens.fontSize.lg,
  color: designTokens.color.text,
  fontVariantNumeric: 'tabular-nums',
}

/** 头部提示区:标签行 + 暖色浅底,位于档案卡上方且不参与分区栅格(design.md D2) */
const ANOMALY_HEADER_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['2'],
  marginBottom: designTokens.space['3'],
}

const ANOMALY_TAG_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  paddingInline: designTokens.space['2'],
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.warningBg,
  color: designTokens.color.warning,
  fontSize: designTokens.fontSize.sm,
  whiteSpace: 'nowrap',
}

/** 字符串数组分区:只做列表,不补日期、不补结论(契约无结构,design.md D2) */
function StringList({ items, testId }: { items: readonly string[]; testId: string }) {
  return (
    <ul data-testid={testId} style={LIST_STYLE}>
      {items.map((item, index) => (
        // 契约字符串可重复,key 用「内容 + 下标」保证稳定且不丢重复项
        <li key={`${index}-${item}`}>{item}</li>
      ))}
    </ul>
  )
}

/**
 * 证照内容:证照号 + 有效期至;两字段都没有时返回 null,交给 ArchiveCard 呈现空态。
 * 入参按 `null` 也防御:接口 JSON 可能把缺失对象写成 `null`(契约只标可选,运行时仍可能是 null)。
 */
function licenseContent(license: MerchantArchive['license'] | null): ReactNode {
  if (license == null) {
    return null
  }
  const { licenseNo, validTo } = license
  if (licenseNo == null && validTo == null) {
    return null
  }
  return (
    <dl data-testid="shop-archive-license" style={FIELD_LIST_STYLE}>
      {licenseNo == null ? null : (
        <div style={FIELD_ROW_STYLE}>
          <dt style={FIELD_LABEL_STYLE}>证照号</dt>
          <dd data-field="licenseNo" style={FIELD_VALUE_STYLE}>
            {licenseNo}
          </dd>
        </div>
      )}
      {validTo == null ? null : (
        <div style={FIELD_ROW_STYLE}>
          <dt style={FIELD_LABEL_STYLE}>有效期至</dt>
          <dd data-field="validTo" style={FIELD_VALUE_STYLE}>
            {validTo}
          </dd>
        </div>
      )}
    </dl>
  )
}

/** 比率内容:0 是有效费率,只有 `null`/`undefined` 才算无数据;格式只经 PERCENT_FORMAT */
function rateContent(value: number | null | undefined, field: string): ReactNode {
  if (value == null) {
    return null
  }
  return (
    <span data-field={field} style={RATE_STYLE}>
      {PERCENT_FORMAT.format(value)}
    </span>
  )
}

/** 字符串数组内容:缺省、`null` 与空数组都返回 null,不在本组件写空态文案 */
function listContent(items: readonly string[] | null | undefined, testId: string): ReactNode {
  const rows = items ?? []
  if (rows.length === 0) {
    return null
  }
  return <StringList items={rows} testId={testId} />
}

/** 按契约字段装配六个分区槽位;content 为 null 表示该分区无数据 */
function buildSections(archive: MerchantArchive): ArchiveSection[] {
  const contents: Record<ArchiveSection['key'], ReactNode> = {
    licenses: licenseContent(archive.license),
    penalties: listContent(archive.punishments, 'shop-archive-punishments'),
    inspections: listContent(archive.inspections, 'shop-archive-inspections'),
    complaintRate: rateContent(archive.complaintRate, 'complaintRate'),
    positiveRate: rateContent(archive.reviewRate, 'reviewRate'),
    // 信用分是契约必填字段,档位由 CreditScore 内部按 shared 阈值派生,此处不传档位
    creditScore: <CreditScore score={archive.creditScore} size="lg" />,
  }
  return SECTION_TITLES.map(({ key, title }) => ({ key, title, content: contents[key] }))
}

export interface ArchiveSectionsProps {
  /** CRED-04 返回的脱敏档案(MerchantDetail.archive) */
  archive: MerchantArchive
}

export function ArchiveSections({ archive }: ArchiveSectionsProps) {
  // 异常标记:契约可选数组;空或缺失时不渲染提示区,避免占位制造「有异常」的错觉
  const anomalyTags = archive.anomalyTags ?? []

  return (
    <>
      {anomalyTags.length > 0 ? (
        // 头部提示区:不属于六个分区,无 data-section,故不改变分区数量与位置
        <div
          data-testid="shop-archive-anomaly"
          role="note"
          aria-label="异常提示"
          style={ANOMALY_HEADER_STYLE}
        >
          {anomalyTags.map((tag) => (
            <span key={tag} data-anomaly-tag style={ANOMALY_TAG_STYLE}>
              {tag}
            </span>
          ))}
        </div>
      ) : null}
      {/* testId 用 `shop-archive-card`:档案区域名 `shop-archive` 由页面四态容器持有,避免同子树撞名 */}
      <ArchiveCard
        subject={archive.name}
        sections={buildSections(archive)}
        testId="shop-archive-card"
      />
    </>
  )
}