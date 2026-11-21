import type { ReactNode } from 'react'
import { theme } from 'antd'
import { designTokens } from '../tokens/tokens'

/**
 * 档案卡(spec「档案卡按分区聚合且不内建取数」,tasks 2.1)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——自绘,不透传底层属性;颜色取主题令牌,间距/圆角取 designTokens;
 * - 收窄:`sections` 只承载「分区标题 + 分区内容」两个槽位,分区顺序即传入顺序(不排序、不筛选、
 *   不合并),六个分区键仅作为 `data-section` 定位标识而非固定渲染顺序;单分区 content 为
 *   null/undefined 时在**原位置**渲染空态,其余分区的结构与位置不变(03 §4 空态);
 *   本组件不取数、不判断数据权限,MUST NOT 读角色/权限,取数与授权归调用方与统一数据访问层;
 * - 断言:「六分区按传入顺序同屏呈现」「某分区无内容时呈现空态且其余分区不变」
 *   「无 Provider 也能渲染不抛错」「区域可访问名称含主体名」(ArchiveCard.test.tsx)。
 */

/** 六分区键:证照 / 处罚 / 抽检 / 投诉率 / 好评率 / 信用分(UI设计规范:195) */
export type ArchiveSectionKey =
  | 'licenses'
  | 'penalties'
  | 'inspections'
  | 'complaintRate'
  | 'positiveRate'
  | 'creditScore'

/** 一个分区槽位:标题 + 内容;内容由调用方给定,本组件不解释其语义 */
export interface ArchiveSection {
  key: ArchiveSectionKey
  title: string
  content: ReactNode
}

export interface ArchiveCardProps {
  /** 主体名(店铺/工作者等),参与区域可访问名称 */
  subject: string
  /** 分区槽位,按传入顺序渲染 */
  sections: readonly ArchiveSection[]
  /** 单分区空态文案,缺省「暂无」 */
  emptyText?: string
  /** 断言定位标识 */
  testId?: string
}

export function ArchiveCard({
  subject,
  sections,
  emptyText = '暂无',
  testId = 'archive-card',
}: ArchiveCardProps) {
  const { token } = theme.useToken()

  return (
    <section aria-label={`${subject}档案`} data-testid={testId}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
          gap: designTokens.space['4'],
        }}
      >
        {sections.map(({ key, title, content }) => (
          // 空内容也保留同一外层节点与标题,保证其余分区的结构与位置不因某分区为空而变化
          <section
            key={key}
            data-section={key}
            aria-label={title}
            style={{
              border: `1px solid ${token.colorBorder}`,
              borderRadius: designTokens.radius.md,
              padding: designTokens.space['4'],
              minWidth: 0,
            }}
          >
            <h3
              style={{
                margin: 0,
                marginBottom: designTokens.space['3'],
                fontSize: designTokens.fontSize.lg,
                fontWeight: 600,
                color: token.colorText,
                lineHeight: 1.4,
              }}
            >
              {title}
            </h3>
            <div data-slot="content">
              {content === null || content === undefined ? (
                <span data-empty style={{ color: token.colorTextTertiary }}>
                  {emptyText}
                </span>
              ) : (
                content
              )}
            </div>
          </section>
        ))}
      </div>
    </section>
  )
}