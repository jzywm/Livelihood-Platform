/**
 * 异常标记标签组 —— openspec 变更 add-supervise-pages · 任务 1.2
 * (spec Requirement「全量档案核验列表」:异常 MUST 以标签附带)。
 *
 * 口径:
 * - `anomalyTags` 逐条渲染为一个标签,不合并、不截断、不解释(契约只给字符串数组,
 *   见 `MerchantAuditItem.anomalyTags` 的 description「异常标记(证照临期/年检/投诉激增)」);
 * - 缺省 / 空数组时不渲染任何容器:空容器会让「无异常」看起来像「异常区加载失败」;
 * - 颜色取设计令牌的预警档(浅底 + 深字),与列表状态徽章的暖色档一致。
 */
import type { CSSProperties } from 'react'
import { designTokens } from '@minsheng/ui'

/** 标签行:可换行,标签之间留令牌间距 */
const LIST_STYLE: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: designTokens.space['1'],
}

/** 单个标签:浅底 + 深字,单行不换行 */
const TAG_STYLE: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  paddingInline: designTokens.space['2'],
  borderRadius: designTokens.radius.sm,
  background: designTokens.color.warningBg,
  color: designTokens.color.warning,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
  whiteSpace: 'nowrap',
}

export interface AnomalyTagsProps {
  /** 契约 `anomalyTags`;缺省视为无异常 */
  readonly tags?: readonly string[]
}

/** 异常标记标签组:逐条渲染;空数组不渲染容器 */
export function AnomalyTags({ tags }: AnomalyTagsProps) {
  const list = tags ?? []
  // 空数组 / 缺省:不渲染空标签容器(父 agent 自查口径)
  if (list.length === 0) return null

  return (
    <div data-testid="audit-anomaly-tags" style={LIST_STYLE}>
      {list.map((tag, index) => (
        // 契约字符串可重复,key 用「下标 + 内容」保证稳定且不丢重复项
        <span key={`${index}-${tag}`} data-testid="audit-anomaly-tag" style={TAG_STYLE}>
          {tag}
        </span>
      ))}
    </div>
  )
}