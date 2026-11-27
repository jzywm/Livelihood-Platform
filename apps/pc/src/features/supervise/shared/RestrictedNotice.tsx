/**
 * 数据级受限的局部表达(openspec 变更 add-supervise-pages · 任务 5.1;
 * spec Requirement「监管越权分层与整页拦截分离」、父 agent Ruling 2)。
 *
 * 用途:某条流水 / 某行信用分 / 抽屉档案 / 某个列表区域的数据因分级不可见时,
 * 只在该位置呈现本组件,页面其余内容照常渲染。MUST NOT 用它之外的整页无权限态
 * (`DataStateBoundary` 的 `forbidden` 分支)处理这四页的 `forbidden`。
 *
 * 可追溯口径:
 * - 可见固定文案「该内容受限」+ 服务端原因(`restriction.reason`),不静默、不只显示「无权限」;
 * - `restriction.traceId` 存在时,以 `data-testid="supervise-restricted-trace-id"` 原值渲染;
 *   不存在时不渲染任何空占位;
 * - 组件是纯展示件:没有重试 / 申请权限 / 返回等按钮,也不含任何写操作入口。
 */

import type { CSSProperties } from 'react'
import { designTokens } from '@minsheng/ui'
import type { Restriction } from './restricted'

/** 受限块的固定结构标识:验收按它定位「局部受限表达」 */
const RESTRICTED_TEST_ID = 'supervise-restricted'
/** 链路标识的结构标识:traceId 存在时才渲染 */
const RESTRICTED_TRACE_ID_TEST_ID = 'supervise-restricted-trace-id'

/** 受限块容器:警示语义(边框 + 浅底),纵向留白只取令牌 */
const NOTICE_STYLE: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: designTokens.space['1'],
  margin: 0,
  padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
  border: `1px solid ${designTokens.color.warning}`,
  borderRadius: designTokens.radius.md,
  background: designTokens.color.warningBg,
  color: designTokens.color.text,
  fontSize: designTokens.fontSize.sm,
  lineHeight: designTokens.lineHeight.bodySmall,
}

/** 固定文案行:比原因更醒目(「该内容受限」本身即受限语义) */
const TITLE_STYLE: CSSProperties = {
  margin: 0,
  fontSize: designTokens.fontSize.md,
  lineHeight: designTokens.lineHeight.body,
  color: designTokens.color.text,
}

/** 主体 / 原因 / 链路标识行:次要文字档,长编号可断行 */
const DETAIL_STYLE: CSSProperties = {
  margin: 0,
  color: designTokens.color.textSecondary,
  wordBreak: 'break-all',
}

export interface RestrictedNoticeProps {
  /** 受限对象(主体名 / 编号 / 区域名):给了就以独立一行呈现,便于定位是哪一条受限 */
  readonly subject?: string
  /** 受限描述(`describeRestriction` / `describeRestrictionState` 的产物) */
  readonly restriction: Restriction
}

/**
 * 局部受限表达:固定文案 + 原因 + 可选 traceId。
 *
 * `role="note"` 让读屏把它当作补充说明,不打断页面其余内容;`section` 级别的区域归属
 * 由调用方(行 / 抽屉 / 列表区域)决定,本组件不自造第二个地标。
 */
export function RestrictedNotice({ subject, restriction }: RestrictedNoticeProps) {
  const traceId = restriction.traceId

  return (
    <div role="note" data-testid={RESTRICTED_TEST_ID} style={NOTICE_STYLE}>
      <p style={TITLE_STYLE}>该内容受限</p>
      {subject === undefined || subject === '' ? null : (
        <p style={DETAIL_STYLE}>受限对象：{subject}</p>
      )}
      <p style={DETAIL_STYLE}>
        原因：<span data-testid="supervise-restricted-reason">{restriction.reason}</span>
      </p>
      {traceId === undefined || traceId === '' ? null : (
        <p style={DETAIL_STYLE}>
          链路追踪：
          <span data-testid={RESTRICTED_TRACE_ID_TEST_ID}>{traceId}</span>
        </p>
      )}
    </div>
  )
}

export default RestrictedNotice