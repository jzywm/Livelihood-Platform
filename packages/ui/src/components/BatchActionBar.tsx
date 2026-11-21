import { theme } from 'antd'
import type { CSSProperties } from 'react'
import { designTokens } from '../tokens/tokens'

/**
 * 批量动作条(spec「表格配套覆盖筛选、批量与金额呈现」Scenario「批量动作条随选中项变化」,tasks 1.4)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——自绘,不透传底层属性;动作按钮为原生 `button`,不引第三方组件库
 *   (design.md D5 窄接口);
 * - 收窄:入参固定为「选中数量 `selectedCount` / 动作列表 `actions` / 选中键 `selectedKeys`」,
 *   `selectedCount <= 0` 时返回 `null`(未选中不占布局);动作回调 `onClick(keys)` 直接携带当前选中键
 *   (`selectedKeys ?? []`,调用方不必再靠闭包取键,也不会拿到 `undefined`),同一份键另以
 *   `data-selected-keys` 暴露给断言;`danger` 动作取主题 error 色,组件内无色值字面量;
 * - 断言:「选中 0 时不渲染」「呈现选中数量与动作」「动作回调携带选中键」「未传 selectedKeys 时回调收到空数组」
 *   「danger 动作带 data-danger」(BatchActionBar.test.tsx)。
 */

/** 一个批量动作:回调由调用方提供,点击时收到本件回传的选中键(本件不改写键内容) */
export interface BatchAction {
  /** 稳定键:断言与后续埋点用 */
  readonly key: string
  /** 动作名称(白话文案由装配层给) */
  readonly label: string
  /** 危险动作(删除/关闭等):取 error 色并暴露 `data-danger` */
  readonly danger?: boolean
  /** 点击回调:携带当前选中键(空数组表示无选中;正常不会发生,因为 `selectedCount <= 0` 时整条不渲染) */
  readonly onClick: (keys: readonly string[]) => void
}

export interface BatchActionBarProps {
  /** 当前选中项数量;`<= 0` 时整条不渲染 */
  selectedCount: number
  /** 可用动作列表(顺序即呈现顺序) */
  actions: readonly BatchAction[]
  /** 当前选中键:动作回调入参即它(缺省按空数组),另以 `data-selected-keys` 暴露便于断言与排查 */
  selectedKeys?: readonly string[]
  /** 断言定位标识,缺省 `batch-action-bar` */
  testId?: string
}

export function BatchActionBar({
  selectedCount,
  actions,
  selectedKeys,
  testId = 'batch-action-bar',
}: BatchActionBarProps) {
  const { token } = theme.useToken()

  // 未选中时不渲染:动作条不在空选态占位(spec Scenario「未选中时不占据布局」)
  if (selectedCount <= 0) return null

  const rootStyle: CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: designTokens.space['3'],
    padding: `${designTokens.space['2']} ${designTokens.space['3']}`,
    background: token.colorPrimaryBg,
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadius,
  }

  const actionStyle = (danger: boolean): CSSProperties => ({
    padding: `${designTokens.space['1']} ${designTokens.space['3']}`,
    border: `1px solid ${danger ? token.colorError : token.colorBorder}`,
    borderRadius: token.borderRadiusSM,
    background: token.colorBgContainer,
    color: danger ? token.colorError : token.colorText,
    fontSize: token.fontSize,
    lineHeight: token.lineHeight,
    cursor: 'pointer',
  })

  return (
    <div
      role="toolbar"
      aria-label="批量操作"
      data-testid={testId}
      data-selected-count={String(selectedCount)}
      data-selected-keys={selectedKeys ? selectedKeys.join(',') : undefined}
      style={rootStyle}
    >
      <span style={{ fontSize: token.fontSize, color: token.colorText }}>{`已选 ${selectedCount} 项`}</span>
      {actions.map((action) => {
        const danger = action.danger === true
        return (
          <button
            key={action.key}
            type="button"
            data-action-key={action.key}
            data-danger={danger ? 'true' : undefined}
            style={actionStyle(danger)}
            onClick={() => action.onClick(selectedKeys ?? [])}
          >
            {action.label}
          </button>
        )
      })}
    </div>
  )
}