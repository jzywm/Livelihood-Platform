/**
 * 资金审计页的展示口径(任务 2.1 / 2.2):契约枚举 → 界面文案,以及列表与导出**共用**的脱敏规则。
 *
 * 状态文案从哪来:
 * - 契约 `services/acc/docs/openapi.yaml:635-641` 只给了 `reconcileStatus` 的枚举值
 *   (PENDING / RECONCILED / DIFF),没有中文 description;
 * - `packages/shared` 的 `STATUS_DICTIONARY` 目前只登记 ticket / delivery / settle / prod /
 *   trace / cred / aicore 七个域,没有 acc 资金域,而 `packages/shared` 不在本组写域;
 * - 因此按「契约枚举 → 中文文案」在本模块集中一份(与经营端 `features/manage/seckill/display.ts`
 *   同一处理方式),列表与 CSV 导出一律从这里取,不出现第二套文案。
 *   词表所有者登记 acc 域后应删除本映射,改为 `createStatusColumn`,已记入交付 NEEDS。
 *
 * 脱敏规则(design.md D5「导出前统一过脱敏」+ apps/docs/06 §2「脱敏逻辑集中在
 * packages/shared 统一函数,禁止页面各写一套」):
 * - 关联商户 `merchantName` → `maskName`(保留首字与末字,中段打码);
 * - 付款方账户 `payerId` / 收款方账户 `payeeId` → `maskAccountNo`(保留前 3 后 4,中段打码);
 * - 列表与 CSV 导出都调用本文件的 `maskMerchantName` / `maskAccount`,两处结果必然一致;
 * - 已脱敏值(含 `*`)再次进入这两个入口原样返回(`mask.ts` 的幂等口径),不会二次吞掉可见位;
 * - 不在本文件自写脱敏算法:`maskName` / `maskAccountNo` 是 `packages/shared` 的既有实现。
 */
import { maskAccountNo, maskName } from '@minsheng/shared'
import { TEXT_PLACEHOLDER } from '@minsheng/ui'
import type { FilterOption } from '@minsheng/ui'
import type { FundsReconcileStatus } from './data'

/** 契约 `FundsAuditFlow.reconcileStatus` 三个值的中文文案(本组暂拟,见文件头说明) */
export const RECONCILE_STATUS_LABEL: Record<FundsReconcileStatus, string> = {
  PENDING: '待对账',
  RECONCILED: '已对账',
  DIFF: '不一致',
}

/** 对账状态筛选里「全部」的取值(空串表示不传 `reconcileStatus`) */
export const RECONCILE_STATUS_FILTER_ALL = ''

/** 对账状态筛选选项:第一项「全部」,其余与契约枚举一一对应 */
export const RECONCILE_STATUS_FILTER_OPTIONS: readonly FilterOption[] = [
  { value: RECONCILE_STATUS_FILTER_ALL, label: '全部' },
  { value: 'PENDING', label: RECONCILE_STATUS_LABEL.PENDING },
  { value: 'RECONCILED', label: RECONCILE_STATUS_LABEL.RECONCILED },
  { value: 'DIFF', label: RECONCILE_STATUS_LABEL.DIFF },
]

/** 收窄:筛选控件 / 契约字符串是否属于对账状态枚举 */
export function isFundsReconcileStatus(value: string): value is FundsReconcileStatus {
  return value === 'PENDING' || value === 'RECONCILED' || value === 'DIFF'
}

/**
 * 对账状态文案:契约内值查表;契约外值**降级为原值**(不改写、不吞值、不抛错),与列 DSL 的
 * 未知值口径一致。本页的对账状态列是纯文本列(该域未进 shared 状态词表,暂无徽章语义),
 * 因此未知值的呈现即「原值 + 中性文本」;空值渲染统一文本占位符(不显示空白单元格)。
 */
export function reconcileStatusLabel(status: string | null | undefined): string {
  if (status === null || status === undefined || status === '') return TEXT_PLACEHOLDER
  return isFundsReconcileStatus(status) ? RECONCILE_STATUS_LABEL[status] : status
}

/** 关联商户脱敏(列表与导出共用):`packages/shared` 的 `maskName` 纯再导出式包装,不自写算法 */
export const maskMerchantName = (value: string | null | undefined): string => maskName(value)

/** 收付款账户脱敏(列表与导出共用):`packages/shared` 的 `maskAccountNo`,不自写算法 */
export const maskAccount = (value: string | null | undefined): string => maskAccountNo(value)

export default reconcileStatusLabel