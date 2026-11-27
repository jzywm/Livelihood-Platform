/**
 * 监管工作台的联调 fixture（openspec/changes/add-supervise-workbench-page 任务 4.1）。
 *
 * 为什么在这里:四张卡的计数按 design.md D2 用 `page=1&pageSize=1` 读契约 `total`
 * （不新增统计端点）,ACC-17 的流水样本必须与计数用例同源,期望条数才可由用例独立过滤算出。
 *
 * 形状纪律（与 `fixtures/assist.ts` 同一口径）：
 * - `FundsAuditFlowPage` / `FundsAuditFlow` 由 `packages/api-client` 的生成物推导，
 *   字段写错在 `pnpm typecheck` 阶段就红；
 * - 字段逐条对齐 `services/acc/docs/openapi.yaml:1003-1028`：
 *   `FundsAuditFlow` = `WalletFlow`（必填 flowId / type / direction / amount / status /
 *   occurredAt）+ 监管审计视图字段（payerId / payeeId / merchantName / reconcileStatus）；
 * - 金额一律字符串小数（契约 `amount` 为 string，避免浮点误差）。
 *
 * 数据取舍（只服务本地无后端时的联调与单测）：
 * - 5 条覆盖 `reconcileStatus` 全三值（PENDING ×2 / RECONCILED ×2 / DIFF ×1），
 *   「待对账」卡与 R-11 的对账状态筛选才有可比对的非空结果；
 * - `occurredAt` 铺在 2026-01-15 ~ 2026-01-19，`from` / `to` 区间筛选可被真实请求验证。
 *
 * 使用边界：本文件只给联调通道（`mocks/**`）与测试用，生产组件 MUST NOT import。
 */
import type { acc } from '@minsheng/api-client'
import type { MockData } from '../types'

type Paths = acc.ContractPaths

/** ACC-17 的应答体（契约 `FundsAuditFlowPage` = `PageResult` + `list`） */
export type FundsAuditFlowPageData = MockData<Paths, '/acc/funds/audit', 'get'>
/** `FundsAuditFlowPage.list[]`（契约 `FundsAuditFlow`） */
export type FundsAuditFlowData = NonNullable<FundsAuditFlowPageData['list']>[number]

/**
 * 监管端资金审计流水样本：5 条，对账状态全三值、日期跨 5 天。
 * 期望计数在测试里按字段过滤独立算出，不在此处另写 total。
 */
export const FUNDS_AUDIT_FLOWS: readonly FundsAuditFlowData[] = [
  {
    flowId: 'flw_sw_202601001',
    type: 'PAYROLL',
    direction: 'OUT',
    amount: '3200.00',
    status: 'SUCCEEDED',
    channelOrderNo: 'wx202601150930001001',
    bizType: '代付',
    hash: 'a3f2b1c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1',
    occurredAt: '2026-01-15T02:30:00Z',
    payerId: 'acc_1001',
    payeeId: 'acc_2001',
    merchantName: '李*粮油',
    reconcileStatus: 'PENDING',
  },
  {
    flowId: 'flw_sw_202601002',
    type: 'SERVICE_FEE',
    direction: 'OUT',
    amount: '12.80',
    status: 'SUCCEEDED',
    channelOrderNo: 'wx202601160315001002',
    bizType: '服务费',
    hash: 'b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1a3f2b1c9d8e7f6a5',
    occurredAt: '2026-01-16T03:00:00Z',
    payerId: 'acc_1002',
    payeeId: 'acc_2002',
    merchantName: '陈*饭店',
    reconcileStatus: 'PENDING',
  },
  {
    flowId: 'flw_sw_202601003',
    type: 'SPLIT',
    direction: 'IN',
    amount: '56.00',
    status: 'SUCCEEDED',
    channelOrderNo: 'ali202601170520001003',
    bizType: '分账',
    hash: 'c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4',
    occurredAt: '2026-01-17T05:20:00Z',
    payerId: 'acc_2003',
    payeeId: 'acc_1003',
    merchantName: '刘*家政',
    reconcileStatus: 'RECONCILED',
  },
  {
    flowId: 'flw_sw_202601004',
    type: 'REFUND',
    direction: 'IN',
    amount: '99.00',
    status: 'SUCCEEDED',
    channelOrderNo: 'ali202601180810001004',
    bizType: '退款',
    hash: 'd6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c7d6e5',
    occurredAt: '2026-01-18T08:10:00Z',
    payerId: 'acc_2004',
    payeeId: 'acc_1004',
    merchantName: '王*果园',
    reconcileStatus: 'RECONCILED',
  },
  {
    flowId: 'flw_sw_202601005',
    type: 'OTHER',
    direction: 'OUT',
    amount: '1.00',
    status: 'FAILED',
    channelOrderNo: 'wx202601191000001005',
    bizType: '平台补贴',
    hash: 'e7f6a5b4c3d2e1f0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6',
    occurredAt: '2026-01-19T10:00:00Z',
    payerId: 'acc_1005',
    payeeId: 'acc_2005',
    merchantName: '赵*水产',
    reconcileStatus: 'DIFF',
  },
]