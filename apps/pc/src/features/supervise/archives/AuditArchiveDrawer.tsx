/**
 * 行点击抽屉内的商户档案 —— openspec 变更 add-supervise-pages · 任务 1.3;
 * design.md D4(复用 `ArchiveCard` 在抽屉内分区展示档案,不新建详情页)、
 * 父 agent Ruling 6(数据只能取自契约既有字段或既有端点,取不到的分区按 `ArchiveCard`
 * 空态语义呈现,不编造静态假档案)。
 *
 * 口径:
 * - 三分区:证照(`archive.license.licenseNo` / `.validTo`)、处罚(`archive.punishments`)、
 *   抽检(`archive.inspections`),字段与分区形状逐条对齐 `MerchantArchive` 契约;
 * - 数据来自既有端点 CRED-4(`GET /cred/merchants/{merchantId}`),本组件只消费
 *   `data.ts` 的 `useAuditArchive`,不直接发请求、不自造字段;
 * - 分区无数据时把 `content` 传 `null`:`ArchiveCard` 在原位置渲染单分区空态,
 *   本组件不自写「暂无」、不删分区节点(其余分区的结构与位置不变);
 * - 抽屉内四态由 `DataStateBoundary` 承担:加载 / 失败 / 空只影响抽屉,不整页拦截;
 * - 抽屉取档案被服务端拒绝(`forbidden`)时不走容器的无权限分支,而由 `RestrictedNotice`
 *   呈现原因与 traceId(任务 5.1),列表与行保持可见;
 * - 标题取契约 `archive.name`,档案缺失时回落到列表行的主体名(列表行同样取自契约)。
 */
import type { CSSProperties, ReactNode } from 'react'
import { ArchiveCard, designTokens } from '@minsheng/ui'
import type { ArchiveSection } from '@minsheng/ui'
import { DataStateBoundary } from '../../../components/DataStateBoundary'
import { RestrictedNotice, describeRestriction, isRestricted } from '../shared'
import { useAuditArchive } from './data'
import type { MerchantArchive } from './data'

/** 抽屉内只装配的三个分区键;`ArchiveSection['key']` 是六分区全集,本页只用其中三个 */
type AuditSectionKey = 'licenses' | 'penalties' | 'inspections'

/** 分区表:顺序即渲染顺序(证照 / 处罚 / 抽检三个分区,任务 1.3 的验收口径) */
const SECTION_TITLES: readonly { key: AuditSectionKey; title: string }[] = [
  { key: 'licenses', title: '证照' },
  { key: 'penalties', title: '处罚' },
  { key: 'inspections', title: '抽检' },
]

/** 字段列表:上下两行(字段名 + 值),间距取令牌 */
const FIELD_LIST_STYLE: CSSProperties = {
  margin: 0,
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
  fontSize: designTokens.fontSize.md,
}

/** 一行字段:字段名在前、值在后,可换行 */
const FIELD_ROW_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: designTokens.space['2'],
}

/** 字段名档:次要文字 */
const FIELD_LABEL_STYLE: CSSProperties = {
  color: designTokens.color.textSecondary,
  fontSize: designTokens.fontSize.sm,
}

/** 字段值档:主文字,长编号可断行 */
const FIELD_VALUE_STYLE: CSSProperties = {
  margin: 0,
  color: designTokens.color.text,
  fontVariantNumeric: 'tabular-nums',
  wordBreak: 'break-all',
}

/** 字符串数组分区:只做列表,不补日期、不补结论(契约无结构) */
const LIST_STYLE: CSSProperties = {
  margin: 0,
  paddingInlineStart: designTokens.space['4'],
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  fontSize: designTokens.fontSize.md,
  color: designTokens.color.text,
}

/** 字符串数组分区:只做列表;空数组 / 缺省返回 null,空态由 ArchiveCard 负责 */
function listContent(
  items: readonly string[] | null | undefined,
  testId: string,
): ReactNode {
  const rows = items ?? []
  if (rows.length === 0) return null
  return (
    <ul data-testid={testId} style={LIST_STYLE}>
      {rows.map((item, index) => (
        // 契约字符串可重复,key 用「下标 + 内容」保证稳定且不丢重复项
        <li key={`${index}-${item}`}>{item}</li>
      ))}
    </ul>
  )
}

/**
 * 证照内容:证照号 + 有效期至;两字段都没有时返回 null,交给 ArchiveCard 呈现空态。
 * 入参按 `null` 防御:接口 JSON 可能把缺失对象写成 `null`(契约只标可选)。
 */
function licenseContent(license: MerchantArchive['license'] | null | undefined): ReactNode {
  if (license == null) return null
  const { licenseNo, validTo } = license
  if (licenseNo == null && validTo == null) return null

  return (
    <dl data-testid="audit-archive-license" style={FIELD_LIST_STYLE}>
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

/** 按契约字段装配三个分区槽位;`content` 为 null 表示该分区无数据 */
function buildArchiveSections(archive: MerchantArchive | undefined): ArchiveSection[] {
  const contents: Record<AuditSectionKey, ReactNode> = {
    licenses: licenseContent(archive?.license),
    penalties: listContent(archive?.punishments, 'audit-archive-penalties'),
    inspections: listContent(archive?.inspections, 'audit-archive-inspections'),
  }
  return SECTION_TITLES.map(({ key, title }) => ({ key, title, content: contents[key] }))
}

export interface AuditArchiveDrawerProps {
  /** 列表行的契约主键(CRED-4 的 path 参数) */
  readonly merchantId: string
  /** 列表行主体名:档案未返回名称时作为 `ArchiveCard` 的区域名兜底(同样来自契约) */
  readonly subject: string
}

/**
 * 抽屉内容:档案三分区。加载 / 失败 / 空态在抽屉内局部呈现,不替换整页;
 * 服务端拒绝(数据分级不可见)时只把抽屉内容换成受限表达,列表与行保持可见。
 */
export function AuditArchiveDrawer({ merchantId, subject }: AuditArchiveDrawerProps) {
  const detail = useAuditArchive(merchantId)

  // 受限唯一判据 = ApiError.kind === 'forbidden'(Ruling 1);其余错误仍走容器既有错误态
  if (isRestricted(detail.error)) {
    return (
      <section
        aria-label={`${subject} 档案`}
        data-testid="supervise-archives-archive"
        data-state="forbidden"
      >
        <RestrictedNotice subject={subject} restriction={describeRestriction(detail.error)} />
      </section>
    )
  }

  return (
    <DataStateBoundary
      state={detail.state}
      label={`${subject} 档案`}
      testId="supervise-archives-archive"
      shape={{ rows: 3, columns: 3 }}
      onRetry={detail.retry}
      errorTitle="档案加载失败"
      emptyTitle="暂无档案"
      emptyDescription="该商户的档案数据暂时取不到"
    >
      {(data) => {
        const archive = data.archive
        return (
          <ArchiveCard
            subject={archive?.name ?? subject}
            sections={buildArchiveSections(archive)}
            testId="audit-archive-card"
          />
        )
      }}
    </DataStateBoundary>
  )
}