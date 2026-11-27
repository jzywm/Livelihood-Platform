/**
 * 当前证照档案卡片(openspec 变更 add-manage-backoffice-pages · 任务 3.1;W2 验收 GAP 1):
 * 证照页的「当前证照档案」数据区的成功态展示件。
 *
 * 纯展示:数据来自 `cred.getMerchants`(CRED-5 一店一档聚合)的 `archive`,四态由页面上的
 * `DataStateBoundary` 统一承载,本组件只在成功态渲染,不取数、不判权限、不写空态
 * (空态由页面的 `isEmpty` 谓词 + 容器的空态分支处理,避免同一语义两处实现)。
 *
 * 字段口径:证照号与有效期都是**已脱敏**的契约值,原样展示,不在此还原或二次脱敏;
 * 契约里 `license` 可选,缺失时用共享占位符 `TEXT_PLACEHOLDER`,不显示空白。
 */
import type { CSSProperties } from 'react'
import { designTokens, TEXT_PLACEHOLDER } from '@minsheng/ui'
import type { CertificateArchive } from './data'

export interface CertificateArchiveCardProps {
  readonly archive: NonNullable<CertificateArchive['archive']>
}

const ROOT_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['2'],
}

const LIST_STYLE: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'max-content 1fr',
  columnGap: designTokens.space['4'],
  rowGap: designTokens.space['1'],
  margin: 0,
  fontSize: designTokens.fontSize.md,
}

const TERM_STYLE: CSSProperties = {
  margin: 0,
  color: designTokens.color.textTertiary,
}

const DETAIL_STYLE: CSSProperties = {
  margin: 0,
  color: designTokens.color.text,
}

export function CertificateArchiveCard({ archive }: CertificateArchiveCardProps) {
  return (
    <div style={ROOT_STYLE} data-testid="manage-license-archive-card">
      <dl style={LIST_STYLE}>
        <dt style={TERM_STYLE}>商户名称</dt>
        <dd style={DETAIL_STYLE}>{archive.name}</dd>
        <dt style={TERM_STYLE}>品类</dt>
        <dd style={DETAIL_STYLE}>{archive.category}</dd>
        <dt style={TERM_STYLE}>证照号</dt>
        <dd style={DETAIL_STYLE}>{archive.license?.licenseNo ?? TEXT_PLACEHOLDER}</dd>
        <dt style={TERM_STYLE}>有效期至</dt>
        <dd style={DETAIL_STYLE}>{archive.license?.validTo ?? TEXT_PLACEHOLDER}</dd>
      </dl>
    </div>
  )
}

export default CertificateArchiveCard