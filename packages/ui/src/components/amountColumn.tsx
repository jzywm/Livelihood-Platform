/**
 * 金额列工厂的唯一对外入口(spec「金额列右对齐且空值占位」,tasks 1.3 / design.md D1、D6)。
 *
 * 单一实现:金额格式化与空值占位只存在于 `./columns` 的 `createAmountColumn`
 * (格式化走 `packages/shared/money.ts` 的 `formatMoney`,空值/非法值渲染 `AMOUNT_PLACEHOLDER`,
 * 绝不渲染为 0 或空串;0 是真实金额)与 `toAntdColumns` 映射层(等宽数字落在单元格 `onCell`)。
 * 本文件只做同签名再导出——不复制第二套格式化、占位或对齐逻辑,避免两套口径分叉。
 *
 * 返回值:`DataColumn<T>`(窄列 DSL:key / title / width / align / numeric / sortable / render),
 * 不再是底层表格库的列类型;页面拿到后交给 `DataTable` / `toAntdColumns`,不接触 antd 列类型。
 *
 * BREAKING:旧签名返回 antd `TableColumn` 且只收 `key` / `title` / `getValue`;
 * 现返回 `DataColumn` 并与其他四个工厂同签名(增 `width` / `sortable`,`title` 放宽为 `ReactNode`)。
 * 仓库内 0 处业务使用,故无迁移成本(proposal.md「BREAKING」)。
 *
 * 断言见 amountColumn.test.tsx:格式化与 `formatMoney` 一致、空值占位而非 0/空串、
 * 右对齐与等宽数字经 `toAntdColumns` 映射后可核对。
 */
export { createAmountColumn } from './columns'
export type { AmountColumnOptions } from './columns'
