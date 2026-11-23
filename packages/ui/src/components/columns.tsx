import type { ReactNode } from 'react'
import { formatDate } from '../../../shared/src/datetime'
import { formatMoney } from '../../../shared/src/money'
import type { StatusDomain } from '../../../shared/src/status'
import { StatusBadge } from './StatusBadge'
import type { TableColumn } from './Table'

/**
 * 列 DSL 与五个列工厂(spec「列以自有语义描述」「金额列右对齐且空值占位」,tasks 1.1、1.2)。
 *
 * 透传面 / 收窄面(约定见 ./README.md):
 * - 透传:无——页面只以 `key` / `title` / `width` / `align` / `numeric` / `sortable` / `render`
 *   描述一列,底层表格库的列类型、`dataIndex`、`sorter` 比较函数都不出现在页面签名里
 *   (design.md D1);到底层列的唯一映射收敛在本文件的 `toAntdColumns`,页面不接触 antd 列类型。
 *   逃生舱 `TableColumn`(底层列类型)仍由 `./Table` 导出,供个别页面显式取用(design.md D1)。
 * - 收窄:
 *   1. `sortable` 只映射为 `sorter: true`:表头因此可点,排序结果经底层表格的 `onChange` 交给调用方
 *      并入服务端参数;本层不产出比较函数,故不会退化成「只排当前页」(design.md D2)。
 *   2. `numeric` 映射为「未显式给 `align` 时右对齐 + 单元格等宽数字」;金额工厂把
 *      `align` / `numeric` 固定为 `right` / `true` 且不开放覆盖(spec MUST 金额列右对齐)。
 *   3. `width` 原样作为像素宽,不提供默认列宽(缺省由底层表格均分)。
 *   4. `render` 收 `(record, index)`:不暴露底层「先取值再渲染」的 `(value, record, index)` 语义,
 *      取值只经工厂的 `getValue` 或页面自己写的 `render` 表达(spec「取值」)。
 *   5. 空值呈现:金额列 `AMOUNT_PLACEHOLDER`、日期列 `DATE_PLACEHOLDER` 取 `packages/shared`
 *      的既有常量;文本/状态列用本文件的 `TEXT_PLACEHOLDER`(字符同为「—」,命名不同以示语义)。
 *      文本列与状态列同口径:`null` / `undefined` / 空串 `''` 一律视为「没有值」并渲染占位符
 *      (父 agent 裁决 2026-11-22:单元格空白与缺值在界面上不可辨,空串不得原样渲染成空白)。
 *
 * 已裁决口径(父 agent,2026-11-22):
 * - 文本列/状态列空值(含空串)渲染 `TEXT_PLACEHOLDER`;状态列的契约外未知码原样呈现(保留可诊断性);
 * - 不设默认列宽:未声明 `width` 即交给底层自适应;
 * - 日期列固定 `formatDate`(YYYY-MM-DD,东八区),不提供时分秒开关——需要时分秒的页面用
 *   `render` + `formatDateTime` 自己写,不开第六个工厂(design.md D6);
 * - 状态列不开放徽章尺寸,用 `StatusBadge` 默认尺寸。
 *
 * 断言见 columns.test.tsx。
 */

/** 单元格对齐:只保留三档,不开放底层列的其余对齐取值 */
export type ColumnAlign = 'left' | 'center' | 'right'

/**
 * 文本列 / 状态列的「没有值」占位符(父 agent 裁决,2026-11-22)。
 *
 * 字符与 `packages/shared` 的 `DATE_PLACEHOLDER` / `AMOUNT_PLACEHOLDER` 一致(仓库统一「—」),
 * 命名不同以示语义:这里表达「该字段没有值」,不是金额或时间格式化失败。
 * 不在 `packages/shared` 新增第三个共享常量:共享层只保留金额/时间两类占位符,
 * 表格文本占位属于本列 DSL 的呈现口径(禁止改 shared)。
 */
export const TEXT_PLACEHOLDER = '—'

/**
 * 列 DSL:页面声明一列所需的最小语义(design.md D1 的七个字段,不多不少)。
 * 泛型是被渲染的整行记录类型,`render` 由页面按需取值。
 */
export interface DataColumn<RecordType> {
  /** 列稳定键:同时作为 React key 与映射后底层列的 key */
  readonly key: string
  /** 列标题(表头内容原样渲染) */
  readonly title: ReactNode
  /** 列宽(像素);缺省不设宽,由表格均分 */
  readonly width?: number
  /** 对齐;`numeric` 为 true 且未给出时映射为右对齐 */
  readonly align?: ColumnAlign
  /** 数值列:表头与单元格右对齐、单元格数字等宽 */
  readonly numeric?: boolean
  /** 可排序:只让表头可点,排序参数交给服务端(design.md D2) */
  readonly sortable?: boolean
  /** 取值:返回值原样作为单元格内容 */
  readonly render: (record: RecordType, index: number) => ReactNode
}

/**
 * 列 DSL → 底层列的唯一映射(design.md D1)。
 *
 * 关键约定:
 * - 只产出 `key` / `dataIndex` / `title` / `width` / `align` / `sorter` / `onCell` / `render`;
 *   `sorter` 恒为布尔 `true`(服务端排序),绝不产出比较函数,从源头上杜绝客户端排序(D2);
 * - `key` 同时作为底层 `dataIndex`,使「点击表头」带出的排序字段(design.md D2 的 `field`)
 *   等于列键——窄 DSL 没有独立字段名,可排序列的 `key` 即契约字段名;
 * - `numeric` 的等宽数字落在单元格 `style` 上(表头不参与数字对齐,只右对齐);
 * - 底层 `render` 的 `value` 形参被忽略,取值一律回落到 `DataColumn.render(record, index)`。
 */
export function toAntdColumns<RecordType>(
  columns: readonly DataColumn<RecordType>[],
): TableColumn<RecordType>[] {
  return columns.map((column) => {
    const numeric = column.numeric === true
    return {
      key: column.key,
      // 排序回调按此字段回传给页面(D2 的 field);取值仍只走 render
      dataIndex: column.key,
      title: column.title,
      width: column.width,
      // 数值列缺省右对齐;显式 align 优先(页面要居中的数值列仍可自定)
      align: column.align ?? (numeric ? 'right' : undefined),
      // 服务端排序:布尔 true 让表头可点,但不提供比较函数(design.md D2)
      sorter: column.sortable === true ? true : undefined,
      // 等宽数字只作用在单元格上;无数值列时不注入,避免覆盖调用方样式
      onCell: numeric
        ? () => ({ style: { fontVariantNumeric: 'tabular-nums' as const } })
        : undefined,
      render: (_value: unknown, record: RecordType, index: number) => column.render(record, index),
    }
  })
}

/** 五个工厂共用的列声明字段:统一以 options 对象声明(design.md D6「同签名」) */
interface BaseColumnOptions {
  /** 列稳定键 */
  readonly key: string
  /** 列标题 */
  readonly title: ReactNode
  /** 列宽(像素) */
  readonly width?: number
  /** 对齐 */
  readonly align?: ColumnAlign
  /** 数值列(右对齐 + 等宽数字) */
  readonly numeric?: boolean
  /** 可排序(仅表态,排序走服务端) */
  readonly sortable?: boolean
}

export interface TextColumnOptions<RecordType> extends BaseColumnOptions {
  /** 取值:字符串或数字;`null` / `undefined` / 空串由渲染统一转 `TEXT_PLACEHOLDER` */
  readonly getValue: (record: RecordType) => string | number | null | undefined
}

/**
 * 文本列工厂:取值原样呈现,不做格式化。
 * 空值(`null` / `undefined`)与空字符串 `''` 一律渲染 `TEXT_PLACEHOLDER`,
 * 不代入 `0`、不渲染空白单元格(与状态列同口径:空白与缺值在界面上不可辨)。
 * 不设默认列宽(未声明 `width` 即交给底层自适应)。
 */
export function createTextColumn<RecordType>(
  options: TextColumnOptions<RecordType>,
): DataColumn<RecordType> {
  const { key, title, width, align, numeric, sortable, getValue } = options
  return {
    key,
    title,
    width,
    align,
    numeric,
    sortable,
    render: (record) => {
      const value = getValue(record)
      if (value === null || value === undefined || value === '') return TEXT_PLACEHOLDER
      return value
    },
  }
}

export interface StatusColumnOptions<RecordType> extends BaseColumnOptions {
  /** 状态所在服务域:与枚举值一起构成词表查表键(design.md D2) */
  readonly domain: StatusDomain
  /** 取值:契约枚举原值;空值渲染 `TEXT_PLACEHOLDER`(不渲染徽章) */
  readonly getValue: (record: RecordType) => string | null | undefined
}

/**
 * 状态列工厂:文案与档位只来自 `packages/shared` 的状态词表,经 `StatusBadge` 呈现
 * (图标 + 文字,颜色取主题令牌)。
 * - 空值(含空串)渲染 `TEXT_PLACEHOLDER`,不画空徽章;
 * - 契约外未知码交给 `StatusBadge` 原样呈现(原值 + 中性档位),不吞值、保留可诊断性;
 * - 不开放徽章尺寸,固定 `StatusBadge` 默认尺寸。
 */
export function createStatusColumn<RecordType>(
  options: StatusColumnOptions<RecordType>,
): DataColumn<RecordType> {
  const { key, title, width, align, numeric, sortable, domain, getValue } = options
  return {
    key,
    title,
    width,
    align,
    numeric,
    sortable,
    render: (record) => {
      const status = getValue(record)
      if (status === null || status === undefined || status === '') return TEXT_PLACEHOLDER
      return <StatusBadge domain={domain} status={status} />
    },
  }
}

export interface DateColumnOptions<RecordType> extends BaseColumnOptions {
  /** 取值:UTC ISO 8601(契约口径);空值/非法值由 shared 统一转占位符 */
  readonly getValue: (record: RecordType) => string | null | undefined
}

/**
 * 日期列工厂:只走 `packages/shared` 的 `formatDate`(固定东八区、`YYYY-MM-DD`),
 * 空值与非法值自动渲染 `DATE_PLACEHOLDER`,本层不写第二套日期格式。
 * 固定日期粒度、不提供时分秒开关:需要时分秒的页面用 `render` + `formatDateTime` 自己写,
 * 不为此开第六个工厂(design.md D6「只保留五个高频工厂」)。
 */
export function createDateColumn<RecordType>(
  options: DateColumnOptions<RecordType>,
): DataColumn<RecordType> {
  const { key, title, width, align, numeric, sortable, getValue } = options
  return {
    key,
    title,
    width,
    align,
    numeric,
    sortable,
    render: (record) => formatDate(getValue(record)),
  }
}

export interface AmountColumnOptions<RecordType> extends Omit<BaseColumnOptions, 'align' | 'numeric'> {
  /** 取值:契约金额(两位小数字符串,`number` 仅为个别端点兼容);空值由 shared 统一转占位符 */
  readonly getValue: (record: RecordType) => string | number | null | undefined
}

/**
 * 金额列工厂:格式化只走 `packages/shared` 的 `formatMoney`(千分位 + 两位小数,不做运算),
 * 空值/非法值渲染 `AMOUNT_PLACEHOLDER`,绝不渲染为 0 或空串。
 * 对齐与等宽数字固定为 `right` / `numeric: true`,不开放覆盖(spec MUST 金额列右对齐)。
 */
export function createAmountColumn<RecordType>(
  options: AmountColumnOptions<RecordType>,
): DataColumn<RecordType> {
  const { key, title, width, sortable, getValue } = options
  return {
    key,
    title,
    width,
    // 金额列右对齐须由列语义声明:表头与单元格同时右对齐(spec Scenario 金额对齐可核对)
    align: 'right',
    numeric: true,
    sortable,
    render: (record) => formatMoney(getValue(record)),
  }
}

export interface ActionColumnOptions<RecordType> extends BaseColumnOptions {
  /** 操作区内容:由页面按行渲染按钮/链接,本层不内建任何动作 */
  readonly render: (record: RecordType, index: number) => ReactNode
}

/**
 * 操作列工厂:只提供列语义(键/标题/宽/对齐),操作内容与回调全部由页面的 `render` 给出,
 * 本层不内建动作、不判定权限、不写按钮文案。
 */
export function createActionColumn<RecordType>(
  options: ActionColumnOptions<RecordType>,
): DataColumn<RecordType> {
  const { key, title, width, align, numeric, sortable, render } = options
  return {
    key,
    title,
    width,
    align,
    numeric,
    sortable,
    render: (record, index) => render(record, index),
  }
}
