/**
 * 证照状态(CertStatus)的展示映射 —— openspec 变更 add-supervise-pages · 任务 1.2。
 *
 * 为什么在这里而不是 packages/shared 的 `STATUS_DICTIONARY`:
 * `packages/shared/src/status.ts` 目前只登记了 ticket / delivery / settle / prod / trace / cred(红黑榜)/
 * aicore 七个域,没有证照状态组;本次写域明令禁止改 `packages/shared/**`,故映射落在本特征模块,
 * 与共享词表**同源同口径**:
 * - 文案逐条照抄后端枚举 `services/cred/src/main/java/com/msz/cred/domain/model/CertStatus.java`
 *   的枚举注释(有效 / 临期 / 已过期 / 核验中),不自造状态词;
 * - 档位按 `apps/docs/03-组件与交互规范.md:42-49` 的六档语义判定:有效=success、
 *   临期=warning、已过期=error、核验中=primary(与 `StatusBadge` 的档位语义一致)。
 *
 * 缺口(已报父 agent):证照状态应在 `packages/shared` 的状态词表登记为 `cred` 域的
 * `certStatus` 组,落地后本文件退化为对 `StatusBadge` 的一层包装;本组不越界修改共享包。
 *
 * 未登记取值(后端新增枚举)按 `StatusBadge` 的既有降级口径处理:原值 + 中性档位,不空白、不抛错。
 */
import type { cred } from '@minsheng/api-client/src/generated'

/** 契约 `CertStatus` 枚举(`services/cred/docs/openapi.yaml:598-602`) */
export type CertStatusValue = cred.components['schemas']['CertStatus']

/**
 * 徽章语义档位:取值与 `packages/shared` 的 `StatusTone` 同名同义,
 * 只为避免在本组引入共享包的内部类型而就地声明(不是第二套语义)。
 */
export type CertBadgeTone = 'success' | 'warning' | 'error' | 'primary' | 'neutral'

/** 一个证照状态的展示口径:中文文案 + 语义档位 */
export interface CertStatusPresentation {
  readonly label: string
  readonly tone: CertBadgeTone
}

/**
 * 证照状态 → 展示口径。四条与契约 enum 一一对应(顺序也按契约 enum 顺序),
 * 新增枚举时在此补一条,页面与列定义不需要改动。
 */
const CERT_STATUS_PRESENTATION: Record<CertStatusValue, CertStatusPresentation> = {
  /** 契约 CertStatus 枚举注释「有效」;档位 success(通过) */
  VALID: { label: '有效', tone: 'success' },
  /** 契约枚举注释「临期」(距到期 ≤ 阈值天数,阈值属后端 CertificatePolicy,前端不设阈值);档位 warning(临期/待处理) */
  EXPIRING: { label: '临期', tone: 'warning' },
  /** 契约枚举注释「已过期」;档位 error(失效/违规) */
  EXPIRED: { label: '已过期', tone: 'error' },
  /** 契约枚举注释「核验中」;档位 primary(进行中) */
  UNDER_REVIEW: { label: '核验中', tone: 'primary' },
}

/** 契约内全部证照状态(顺序同契约 enum,供筛选下拉逐条生成,不在页面重抄一遍) */
export const CERT_STATUS_VALUES: readonly CertStatusValue[] = [
  'VALID',
  'EXPIRING',
  'EXPIRED',
  'UNDER_REVIEW',
]

/** 收窄:后端 / 筛选控件给出的字符串是否属于契约枚举 */
export function isCertStatus(value: string): value is CertStatusValue {
  return (CERT_STATUS_VALUES as readonly string[]).includes(value)
}

/**
 * 地址栏参数名:工作台「证照临期」卡的下钻链接与落地页初始化共用(`?certStatus=EXPIRING`)。
 * 与 M-01 订单页的 `?status=` 同口径:参数名小驼峰、值取契约枚举原值。
 */
export const CERT_STATUS_QUERY_KEY = 'certStatus'

/**
 * 地址栏值 → 证照状态筛选初值(openspec 变更 add-supervise-workbench-page · 任务 3.2;
 * design.md D4「首次渲染读一次地址栏」)。
 *
 * 只认契约枚举:`null`(参数缺省)/ 空串 / 大小写不符 / 未登记取值一律返回空串,
 * 即「按未筛选处理」——页面据此不发 `certStatus` 参数,而不是把非法值带给端点。
 * 合法性判定复用本模块的 `isCertStatus`,不另立字符串白名单,枚举扩展时只有一处要改。
 */
export function parseCertStatusParam(value: string | null | undefined): CertStatusValue | '' {
  return typeof value === 'string' && isCertStatus(value) ? value : ''
}

/** 展示口径查询结果:除文案与档位外,带 `registered` 供断言区分「已登记」与「降级」 */
export interface ResolvedCertStatus extends CertStatusPresentation {
  readonly registered: boolean
}

/**
 * 证照状态 → 展示口径。未登记的取值降级为「原值 + 中性档位」,
 * 与 `StatusBadge` 的降级口径一致(不空白、不抛错、不回退成「未知」)。
 */
export function resolveCertStatus(status: string): ResolvedCertStatus {
  if (isCertStatus(status)) {
    return { ...CERT_STATUS_PRESENTATION[status], registered: true }
  }
  return { label: status, tone: 'neutral', registered: false }
}