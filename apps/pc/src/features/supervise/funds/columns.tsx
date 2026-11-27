/**
 * 资金审计列表列定义(任务 2.1;design.md D1「页面不直接写表格列数组,列由工厂产出」)。
 *
 * 字段一律取契约 `FundsAuditFlow` 已有字段,不自造列:
 * - 发生时间取 `occurredAt`(UTC ISO),展示走 `packages/shared` 的 `formatDateTime`(东八区);
 * - 关联商户 / 收付款账户在**展示前**就脱敏(与 CSV 导出同一份规则,见 display.ts),
 *   避免明文常驻页面(apps/docs/06 §2);
 * - 金额列用 `createAmountColumn`:右对齐 + 数字等宽 + 空值渲染 `AMOUNT_PLACEHOLDER`('—'),
 *   不渲染 0、不渲染空白,也不在本文件另写一套金额格式化(spec Scenario「金额列可核对」);
 * - 对账状态文案取 display.ts 的单一映射,空值渲染 `TEXT_PLACEHOLDER`;
 * - 列宽不显式声明:design 未规定列宽,交给表格均分(不自拟像素值)。
 */
import { createAmountColumn, createTextColumn } from '@minsheng/ui'
import type { DataColumn } from '@minsheng/ui'
import { formatDateTime } from '@minsheng/shared'
import type { FundsAuditFlow } from './data'
import { maskAccount, maskMerchantName, reconcileStatusLabel } from './display'

/**
 * 生成资金审计列表列。列顺序 = CSV 导出的表头顺序(`export.ts` 的 `FUNDS_EXPORT_HEADERS`),
 * 两边不各自排序,免得「屏幕上第 3 列、文件里第 7 列」这类漂移。
 */
export function createFundsColumns(): DataColumn<FundsAuditFlow>[] {
  return [
    {
      key: 'occurredAt',
      title: '发生时间',
      // 需要时分秒:日期列工厂固定 YYYY-MM-DD,按列 DSL 的口径用 render + formatDateTime 自己写
      render: (flow) => formatDateTime(flow.occurredAt),
    },
    createTextColumn<FundsAuditFlow>({
      key: 'flowId',
      title: '流水号',
      getValue: (flow) => flow.flowId,
    }),
    createTextColumn<FundsAuditFlow>({
      key: 'merchantName',
      title: '关联商户',
      getValue: (flow) => maskMerchantName(flow.merchantName),
    }),
    createTextColumn<FundsAuditFlow>({
      key: 'payerId',
      title: '付款方账户',
      getValue: (flow) => maskAccount(flow.payerId),
    }),
    createTextColumn<FundsAuditFlow>({
      key: 'payeeId',
      title: '收款方账户',
      getValue: (flow) => maskAccount(flow.payeeId),
    }),
    createTextColumn<FundsAuditFlow>({
      key: 'bizType',
      title: '业务类型',
      getValue: (flow) => flow.bizType,
    }),
    createAmountColumn<FundsAuditFlow>({
      key: 'amount',
      title: '金额',
      getValue: (flow) => flow.amount,
    }),
    {
      key: 'reconcileStatus',
      title: '对账状态',
      render: (flow) => reconcileStatusLabel(flow.reconcileStatus),
    },
  ]
}

export default createFundsColumns