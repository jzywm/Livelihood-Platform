/**
 * 首页展示用枚举文案(P-02)。
 *
 * 口径(父 agent R8:逻辑放 `.ts`):`.vue` 里不写枚举 → 中文的映射,全部从这里取。
 * 所有文案都有契约或仓内文档出处,不自造状态词:
 * - 红榜 / 黑榜:`@minsheng/shared` 的 `STATUS_DICTIONARY.cred`(services/cred/docs/openapi.yaml
 *   的 `listType` 枚举),按域查表,未登记值回退原值(design D3 的降级口径);
 * - 主体类型:PC 端 `features/rankings/RankingsTabs.tsx` 的同一份契约映射(商户 / 人员 / 供应商);
 * - 角色:取值释义取 `packages/shared/src/status.ts` 的 `Role` 注释(消费端用户 / 商户 / 供应商 /
 *   用工侧劳动者 / 监管方 / 平台运营方);
 * - 实名状态:取 services/acc/docs/openapi.yaml 的 `RealNameStatus` description
 *   「未实名 → 实名中 → 已实名 / 暂停」。
 */

import { getStatusEntry } from '@minsheng/shared'
import type { Account, RedBlackItem } from './home-data'

/** 角色 → 中文(注释出处见文件头) */
const ROLE_LABELS = {
  CONSUMER: '消费者',
  MERCHANT: '商户',
  SUPPLIER: '供应商',
  WORKER: '从业者',
  REGULATOR: '监管方',
  OPERATOR: '运营方',
} as const

/** 实名状态 → 中文(契约 description 原文) */
const REAL_NAME_STATUS_LABELS = {
  UNREALNAMED: '未实名',
  REALNAMING: '实名中',
  REALNAMED: '已实名',
  SUSPENDED: '暂停',
} as const

/** 主体类型 → 中文(与 PC 榜单筛选同一份映射) */
const SUBJECT_TYPE_LABELS = {
  MERCHANT: '商户',
  PERSON: '人员',
  SUPPLIER: '供应商',
} as const

/** 角色文案;未知值回退契约原值,不抛错 */
export const roleLabel = (role: Account['role'] | undefined): string =>
  role === undefined ? '' : (ROLE_LABELS[role] ?? role)

/** 实名状态文案;未知值回退契约原值,不抛错 */
export const realNameStatusLabel = (
  status: Account['realNameStatus'] | undefined,
): string => (status === undefined ? '' : (REAL_NAME_STATUS_LABELS[status] ?? status))

/** 主体类型文案;未知值回退契约原值,不抛错 */
export const subjectTypeLabel = (subjectType: RedBlackItem['subjectType']): string =>
  SUBJECT_TYPE_LABELS[subjectType] ?? subjectType

/**
 * 红榜 / 黑榜文案:优先查 `@minsheng/shared` 的状态词字典(唯一状态词来源),
 * 未登记时回退契约原值。
 */
export const listTypeLabel = (listType: RedBlackItem['listType']): string =>
  getStatusEntry('cred', listType)?.label ?? listType
