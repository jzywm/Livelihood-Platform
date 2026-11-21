import type { ReactNode } from 'react'
import { AMOUNT_PLACEHOLDER, formatMoney } from '../../../shared/src/money'
import type { TableColumn } from './Table'

/**
 * 金额列工厂(spec「表格配套覆盖筛选、批量与金额呈现」Scenario「金额右对齐且等宽数字」,tasks 1.5)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——自绘单元格,不透传底层属性;只产出 `key` / `title` / `align` / `render` 四个字段,
 *   底层列上的其余 props(筛选器、排序器、图表等)一律不开放,页面要更多能力请直接给 Table 传列
 *   (design.md D5 窄接口);
 * - 收窄:取值来源固化为 `getValue(record)`(组件不认 `dataIndex`,避免契约字段名散落到页面);
 *   格式化只走 `packages/shared/money.ts` 的 `formatMoney`,本件不写第二套千分位/小数位拼装;
 *   空值(`null` / `undefined`)渲染 `AMOUNT_PLACEHOLDER`,不渲染 0 或空串(0 是真实金额);
 *   列 `align` 固定 `right`,单元格内联 `fontVariantNumeric: 'tabular-nums'`(等宽数字对齐小数点);
 * - 断言:「格式化结果与 shared 的 formatMoney 一致」「空值走占位符」「右对齐与 tabular-nums 存在」
 *   (amountColumn.test.tsx)。
 */

export interface AmountColumnOptions<RecordType> {
  /** 列稳定键(同时作为 React key 与断言定位点) */
  readonly key: string
  /** 列标题 */
  readonly title: string
  /** 取值函数:返回契约金额;空值返回 `null` / `undefined`,由本件统一渲染占位符 */
  readonly getValue: (record: RecordType) => number | null | undefined
}

export function createAmountColumn<RecordType>(
  options: AmountColumnOptions<RecordType>,
): TableColumn<RecordType> {
  const { key, title, getValue } = options

  const column: TableColumn<RecordType> = {
    key,
    title,
    // 金额列右对齐须由列定义声明:表头与单元格同时右对齐(spec Scenario 金额右对齐)
    align: 'right',
    // 记录参数由底层表格回传,取值统一走 getValue(不读 value 形参,避免依赖底层取值语义)
    render: (_value: unknown, record: RecordType): ReactNode => {
      const value = getValue(record)
      const hasValue = value !== null && value !== undefined
      return (
        <span
          // 有值 / 占位符两态可断言:占位符不得被当成 0 或空串
          data-amount={hasValue ? 'true' : 'placeholder'}
          style={{ fontVariantNumeric: 'tabular-nums' }}
        >
          {hasValue ? formatMoney(value) : AMOUNT_PLACEHOLDER}
        </span>
      )
    },
  }

  return column
}