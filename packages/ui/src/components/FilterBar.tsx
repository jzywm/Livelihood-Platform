import { theme } from 'antd'
import type { CSSProperties } from 'react'
import { designTokens } from '../tokens/tokens'

/**
 * 筛选条(spec「表格配套覆盖筛选、批量与金额呈现」Scenario「筛选条按列定义生成」,tasks 1.3)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——自绘,不透传底层属性;控件用原生 `input` / `select`,不引第三方组件库
 *   (页面被 eslint 禁止直连组件库,本件是 `03` §2.3「列排序筛选」在禁直连前提下的唯一出口;
 *   design.md D5 窄接口,不新增全量透传技术债);
 * - 收窄:入参固定为「筛选项定义 `items` / 当前值 `values` / 变更回调 `onChange` / 重置回调 `onReset`」,
 *   `values` 受控,组件不自持状态也不做过滤(过滤由调用方按回调结果执行);
 *   `items` 为空时返回 `null`,不占布局;`label` 缺省「筛选」、`testId` 缺省 `filter-bar`;
 * - 断言:「按定义生成控件」「变更回调携带 key 与 value」「重置回调被调用」「无筛选项时不渲染」
 *   (FilterBar.test.tsx)。
 */

/** 下拉筛选项的一个选项(值是契约枚举原值,标注是白话文案由装配层给) */
export interface FilterOption {
  readonly value: string
  readonly label: string
}

/** 一个筛选项定义:文本或下拉(不提供日期/区间等其余类型,避免按猜测造字段) */
export interface FilterItem {
  /** 稳定键:当前值取 `values[key]`,变更回调也回传它 */
  readonly key: string
  /** 控件可访问名称(也是视觉标签) */
  readonly label: string
  /** 控件类型:文本输入或单选下拉 */
  readonly type: 'text' | 'select'
  /** `type='select'` 时的候选项(文本型忽略) */
  readonly options?: readonly FilterOption[]
}

export interface FilterBarProps {
  /** 筛选项定义(顺序即呈现顺序) */
  items: readonly FilterItem[]
  /** 当前筛选值,受控(未给出的 key 按空串呈现) */
  values: Readonly<Record<string, string>>
  /** 值变更回调:携带筛选项 key 与控件当前值 */
  onChange: (key: string, value: string) => void
  /** 重置回调:给出时才渲染「重置」按钮(重置到哪一态由调用方决定) */
  onReset?: () => void
  /** 筛选条可访问名称,缺省「筛选」;也是断言定位点 */
  label?: string
  /** 断言定位标识,缺省 `filter-bar` */
  testId?: string
}

export function FilterBar({
  items,
  values,
  onChange,
  onReset,
  label = '筛选',
  testId = 'filter-bar',
}: FilterBarProps) {
  const { token } = theme.useToken()

  // 无筛选项时不渲染:空定义不该画出空容器占位(spec Scenario「无筛选项时不占布局」)
  if (items.length === 0) return null

  // 控件样式:边框/圆角/字号/字色全取令牌,组件内无字面色值
  const controlStyle: CSSProperties = {
    padding: `${designTokens.space['1']} ${designTokens.space['2']}`,
    border: `1px solid ${token.colorBorder}`,
    borderRadius: token.borderRadiusSM,
    background: token.colorBgContainer,
    color: token.colorText,
    fontSize: token.fontSize,
    lineHeight: token.lineHeight,
    minWidth: 160,
  }

  const rootStyle: CSSProperties = {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: designTokens.space['3'],
    padding: designTokens.space['3'],
    background: token.colorBgContainer,
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadius,
  }

  const itemLabelStyle: CSSProperties = {
    fontSize: token.fontSizeSM,
    color: token.colorTextSecondary,
    whiteSpace: 'nowrap',
  }

  return (
    <div role="search" aria-label={label} data-testid={testId} style={rootStyle}>
      <span style={{ ...itemLabelStyle, color: token.colorText }}>{label}</span>
      {items.map((item) => {
        const current = values[item.key] ?? ''
        return (
          <label
            key={item.key}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: designTokens.space['2'],
            }}
          >
            <span style={itemLabelStyle}>{item.label}</span>
            {item.type === 'select' ? (
              <select
                aria-label={item.label}
                data-filter-key={item.key}
                value={current}
                style={controlStyle}
                onChange={(event) => onChange(item.key, event.target.value)}
              >
                {(item.options ?? []).map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                aria-label={item.label}
                data-filter-key={item.key}
                value={current}
                style={controlStyle}
                onChange={(event) => onChange(item.key, event.target.value)}
              />
            )}
          </label>
        )
      })}
      {onReset === undefined ? null : (
        <button
          type="button"
          onClick={onReset}
          data-testid={`${testId}-reset`}
          style={{
            padding: `${designTokens.space['1']} ${designTokens.space['3']}`,
            border: `1px solid ${token.colorBorder}`,
            borderRadius: token.borderRadiusSM,
            background: token.colorBgContainer,
            color: token.colorTextSecondary,
            fontSize: token.fontSize,
            cursor: 'pointer',
          }}
        >
          重置
        </button>
      )}
    </div>
  )
}