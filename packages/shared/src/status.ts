/**
 * 业务状态枚举与状态常量 —— packages/shared 的唯一出口。
 * 依据 apps/docs/05 §3(「枚举/状态常量集中在 packages/shared,与后端状态机对齐,禁止页面内重复
 * 定义魔法字符串」),取值一律照抄后端契约,不在前端改写。
 *
 * 取值来源:
 * - 六方角色:services/acc/docs/openapi.yaml:719-722 的 Role
 * - 实名状态:services/acc/docs/openapi.yaml:723-726 的 RealNameStatus
 * - 健康状态:services/gateway/docs/openapi.yaml:96-107 的 HealthResult(status / redis)
 * - 业务码:services/_common/openapi.yaml 的 ErrorCode / GatewayErrorCode
 *   (services/gateway/docs/openapi.yaml 以 $ref 引用同一份定义)
 *
 * 契约中查不到、页面开工前必须回填的项,在注释里标注「待与后端状态机对齐」。
 */

/** 六方角色(services/acc/docs/openapi.yaml:722 Role 枚举,逐值照抄) */
export const Role = {
  /** 消费端用户 */
  CONSUMER: 'CONSUMER',
  /** 商户 */
  MERCHANT: 'MERCHANT',
  /** 供应商 */
  SUPPLIER: 'SUPPLIER',
  /** 用工侧劳动者 */
  WORKER: 'WORKER',
  /** 监管方 */
  REGULATOR: 'REGULATOR',
  /** 平台运营方 */
  OPERATOR: 'OPERATOR',
} as const

export type Role = (typeof Role)[keyof typeof Role]

/** 角色值集合,顺序与契约枚举一致;用于把后端返回的字符串收窄为 Role */
export const ROLE_VALUES: readonly Role[] = [
  Role.CONSUMER,
  Role.MERCHANT,
  Role.SUPPLIER,
  Role.WORKER,
  Role.REGULATOR,
  Role.OPERATOR,
]

/** 角色收窄:后端返回的字符串/未知值是否属于六方角色 */
export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLE_VALUES as readonly string[]).includes(value)
}

/** 实名状态机(services/acc/docs/openapi.yaml:726:未实名 → 实名中 → 已实名 / 暂停) */
export const RealNameStatus = {
  UNREALNAMED: 'UNREALNAMED',
  REALNAMING: 'REALNAMING',
  REALNAMED: 'REALNAMED',
  SUSPENDED: 'SUSPENDED',
} as const

export type RealNameStatus = (typeof RealNameStatus)[keyof typeof RealNameStatus]

/** 实例整体健康状态(services/gateway/docs/openapi.yaml:103) */
export const HealthStatus = {
  UP: 'UP',
  DOWN: 'DOWN',
} as const

export type HealthStatus = (typeof HealthStatus)[keyof typeof HealthStatus]

/** Redis 依赖状态(services/gateway/docs/openapi.yaml:107,取值小写) */
export const RedisStatus = {
  UP: 'up',
  DOWN: 'down',
  MEMORY: 'memory',
} as const

export type RedisStatus = (typeof RedisStatus)[keyof typeof RedisStatus]

/** 平台统一业务码(services/_common/openapi.yaml 的 ErrorCode,逐值照抄;对齐 PDD §6.2) */
export const ErrorCode = {
  SUCCESS: 0,
  PARAM_MISSING: 1001,
  PARAM_INVALID: 1002,
  ENUM_OR_RANGE_INVALID: 1003,
  UNAUTHENTICATED: 2001,
  FORBIDDEN: 2002,
  MFA_REQUIRED: 2003,
  RATE_LIMITED: 2004,
  REALNAME_REQUIRED: 3001,
  REALNAME_MISMATCH: 3002,
  LICENSE_VERIFY_FAILED: 3003,
  CREDIT_INSUFFICIENT: 3004,
  MERCHANT_NOT_ONBOARDED: 3005,
  OBJECT_NOT_FOUND: 3006,
  STATE_NOT_ALLOWED: 3007,
  IDEMPOTENCY_CONFLICT: 3008,
  FUND_RECONCILE_MISMATCH: 3009,
  VIOLATION_MINOR: 3010,
  CONTENT_VIOLATION: 3011,
  REALNAME_CHANNEL_FAILED: 4001,
  PAY_CHANNEL_FAILED: 4002,
  MODEL_API_FAILED: 4003,
  SMS_CHANNEL_FAILED: 4004,
  INTERNAL_ERROR: 5000,
  DATABASE_ERROR: 5001,
  DEPENDENCY_TIMEOUT: 5002,
  GATEWAY_UNAVAILABLE: 5003,
} as const

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode]

/** 网关可返回的业务码子集(services/_common/openapi.yaml 的 GatewayErrorCode,禁止另造码值) */
export const GATEWAY_ERROR_CODES: readonly ErrorCode[] = [
  ErrorCode.UNAUTHENTICATED,
  ErrorCode.RATE_LIMITED,
  ErrorCode.OBJECT_NOT_FOUND,
  ErrorCode.INTERNAL_ERROR,
  ErrorCode.DEPENDENCY_TIMEOUT,
  ErrorCode.GATEWAY_UNAVAILABLE,
]

/** 四个角色分区路由前缀(openspec/changes/prepare-frontend-dev-env design.md D3) */
export const ROUTE_SCOPE = {
  MANAGE: '/manage',
  SUPERVISE: '/supervise',
  OPS: '/ops',
  RIDER: '/rider',
} as const

export type RouteScope = (typeof ROUTE_SCOPE)[keyof typeof ROUTE_SCOPE]

/** 消费端落地路由:根命名空间(`apps/docs/页面清单与信息架构.md:78` 的消费工作台) */
const CONSUMER_HOME_ROUTE = '/'

/**
 * 经营工作台入口页路由(与能力域前缀 `/manage` 是两个概念,见 `:78`、`:95`)。
 * 本包不接路由,故在 shared 内保留这一处字面量,供 status.test 锁定取值;
 * `apps/pc` 侧另有 `routes/paths.ts` 的 `WORKSPACE_PATH`,两处取值必须同为 `/workspace`。
 */
const WORKSPACE_HOME_ROUTE = '/workspace'

/**
 * 角色 → 登录落地路由(apps/docs/页面清单与信息架构.md:78「登录按主角色落入对应工作台」、
 * design.md D5)。落地页是**路由**不是**前缀**:经营端落在入口页 `/workspace`,
 * 其能力页在 `/manage/*`;消费端落在根命名空间的 `/`,不落在 `/manage`。
 *
 * 运营与骑手两条端改指 `/`(openspec/changes/trim-pc-to-delivered-scope design.md D8):
 * 运营端(`/ops`)与骑手端(`/rider`)在本期 PC 端零页面,原落地路由会直接落「页面不存在」,
 * 故两条角色一律落消费端首页 —— `/` 对全部已登录角色开放。
 * `ROUTE_SCOPE.OPS` / `ROUTE_SCOPE.RIDER` 常量本身保留(权限判定等其他引用仍在用),
 * 本次只改落地映射,不删前缀常量。
 */
export const ROLE_HOME_ROUTE: Record<Role, string> = {
  CONSUMER: CONSUMER_HOME_ROUTE,
  MERCHANT: WORKSPACE_HOME_ROUTE,
  SUPPLIER: WORKSPACE_HOME_ROUTE,
  REGULATOR: ROUTE_SCOPE.SUPERVISE,
  /** 运营端本期 PC 零页面(原 `/ops` 会落 404),落消费端首页(design.md D8) */
  OPERATOR: CONSUMER_HOME_ROUTE,
  /** 骑手端本期 PC 零页面(原 `/rider` 会落 404),落消费端首页(design.md D8) */
  WORKER: CONSUMER_HOME_ROUTE,
}

/**
 * ===========================================================================
 * 状态词字典(openspec/changes/add-status-timeline-skeleton-components design.md D1/D2/D4)
 *
 * 分层口径(D1):本文件只承载「域 → 契约枚举值 → { 中文文案, 语义档位键 }」;
 * 「档位键 → 令牌色」的映射留在 packages/ui,shared 不依赖任何 UI 库,依赖方向不倒置。
 *
 * 硬约束:
 * - 枚举值与中文文案逐条照抄契约 description,不改写、不翻译、不自造
 *   (apps/docs/03-组件与交互规范.md:52「禁止前端自造状态词」)。
 * - 档位按 design.md D4 表填;D4 未覆盖的枚举按同一份契约 description 与
 *   apps/docs/03-组件与交互规范.md:42-49 的六档语义判定,并在该条注释里写明判定依据。
 * ===========================================================================
 */

/**
 * 语义档位:与 apps/docs/03-组件与交互规范.md:42-49 的六档一一对应——
 * success 成功/通过/已办结、primary 进行中、warning 待处理/预警、error 失败/拒绝/违规,
 * 以及「已取消/已关闭」与「草稿」两档,二者同属 neutral(03:48-49)。
 */
export type StatusTone = 'success' | 'primary' | 'warning' | 'error' | 'neutral'

/** 词表条目:label 取契约 description 的中文原文,tone 取语义档位 */
export interface StatusEntry {
  readonly label: string
  readonly tone: StatusTone
}

/** 单域词表:键为契约枚举原值(如 'PROCESSING'),值为词表条目 */
type StatusGroup = Record<string, StatusEntry>

/**
 * 状态词字典:七个契约域,各域内枚举顺序与契约 enum 顺序一致。
 * 条数 5 + 9 + 8 + 5 + 2 + 2 + 6 = 37,与契约枚举条数的一致性由 status.test.ts 锁定。
 */
export const STATUS_DICTIONARY = {
  /** 工单状态(services/ticket/docs/openapi.yaml:581-587) */
  ticket: {
    /** 契约 ticket:584「SUBMITTED 已提交」;档位取 design.md D4:104(已提交,「进行中」语义) */
    SUBMITTED: { label: '已提交', tone: 'primary' },
    /** 契约 ticket:584「PROCESSING 处理中」;档位取 design.md D4:105 */
    PROCESSING: { label: '处理中', tone: 'primary' },
    /** 契约 ticket:584「RESOLVED 已解决」;档位取 design.md D4:106(已解决) */
    RESOLVED: { label: '已解决', tone: 'success' },
    /** 契约 ticket:585「ESCALATED 已升级市监」;档位取 design.md D4:108 + 03:47(error 只给失败/拒绝/违规,已升级仍属进行中故取 warning) */
    ESCALATED: { label: '已升级市监', tone: 'warning' },
    /** 契约 ticket:585「CLOSED 已办结(公示,可评价)」,label 取其中状态名「已办结」;档位取 design.md D4:107 + 03:44(已办结) */
    CLOSED: { label: '已办结', tone: 'success' },
  },

  /** 配送订单状态(services/delivery/docs/openapi.yaml:1282-1289) */
  delivery: {
    /** 契约 delivery:1285「PENDING_PAYMENT 待支付」;档位取 design.md D4:109 */
    PENDING_PAYMENT: { label: '待支付', tone: 'primary' },
    /** 契约 delivery:1285「PENDING_ACCEPT 待接单」;档位取 design.md D4:109 */
    PENDING_ACCEPT: { label: '待接单', tone: 'primary' },
    /** 契约 delivery:1285-1286「PREPARING 商户备货」;档位取 design.md D4:109 */
    PREPARING: { label: '商户备货', tone: 'primary' },
    /** 契约 delivery:1286「READY 待取货」;档位取 design.md D4:109 */
    READY: { label: '待取货', tone: 'primary' },
    /** 契约 delivery:1286「DELIVERING 配送中」;档位取 design.md D4:109 */
    DELIVERING: { label: '配送中', tone: 'primary' },
    /** 契约 delivery:1286「DELIVERED 已送达」;档位取 design.md D4:110 */
    DELIVERED: { label: '已送达', tone: 'success' },
    /** 契约 delivery:1286「COMPLETED 已完成」;档位取 design.md D4:110 */
    COMPLETED: { label: '已完成', tone: 'success' },
    /** 契约 delivery:1287「CANCELLED 已取消」;档位取 design.md D4:111 + 03:48(已取消/已关闭用中性) */
    CANCELLED: { label: '已取消', tone: 'neutral' },
    /** 契约 delivery:1287「ABNORMAL 异常」;档位取 design.md D4:112 + 03:47(失败/违规取 error) */
    ABNORMAL: { label: '异常', tone: 'error' },
  },

  /** 代付单状态(services/settle/docs/openapi.yaml:661-667) */
  settle: {
    /** 契约 settle:664「PENDING_VALIDATION 待校验」;档位取 design.md D4:113 */
    PENDING_VALIDATION: { label: '待校验', tone: 'primary' },
    /** 契约 settle:664「DISBURSING 代付中」;档位取 design.md D4:113 */
    DISBURSING: { label: '代付中', tone: 'primary' },
    /** 契约 settle:664「PAID 已到账」;档位取 design.md D4:114 */
    PAID: { label: '已到账', tone: 'success' },
    /** 契约 settle:665「CONFIRMED 完成(信用更新)」,label 取其中状态名「完成」;档位取 design.md D4:114 */
    CONFIRMED: { label: '完成', tone: 'success' },
    /** 契约 settle:665「FAILED 失败(可重试)」,label 取其中状态名「失败」;档位取 design.md D4:115 */
    FAILED: { label: '失败', tone: 'error' },
    /** 契约 settle:665「OVERDUE 应发未发」;档位取 design.md D4:116(应发未发=预警) */
    OVERDUE: { label: '应发未发', tone: 'warning' },
    /** 契约 settle:665「URGED 催办中」;档位取 design.md D4:116(催办=预警) */
    URGED: { label: '催办中', tone: 'warning' },
    /** 契约 settle:665「RESOLVED 已解决(仲裁走 TICKET)」,label 取其中状态名「已解决」;档位取 design.md D4:114 */
    RESOLVED: { label: '已解决', tone: 'success' },
  },

  /**
   * 商品状态(services/prod/docs/openapi.yaml:519-523),
   * 契约描述「草稿 → 待审核 → 已上架 ⇄ 下架;异常强制下架」。
   * 同文件 :696-699 的 redblackStatus 枚举 NONE/RED/BLACK 不并入本域:RED/BLACK 属红黑榜公示语义,
   * 归 cred 域(见下);NONE 在契约 description(:698)与 services/cred/docs 中均无中文文案,
   * 按「不得自造状态词」不能凭猜填写,列为待回填项(openspec 变更记录同步登记)。
   */
  prod: {
    /** 契约 prod:521「草稿」;档位取 design.md D4:117 + 03:49(草稿用中性) */
    DRAFT: { label: '草稿', tone: 'neutral' },
    /** 契约 prod:521「待审核」;档位取 design.md D4:118 + 03:46(待处理/预警) */
    REVIEWING: { label: '待审核', tone: 'warning' },
    /** 契约 prod:521「已上架」;档位取 design.md D4:119 + 03:44(已上线) */
    LISTED: { label: '已上架', tone: 'success' },
    /** 契约 prod:521「下架」;档位取 design.md D4:120(下架=中性) + 03:48 */
    DELISTED: { label: '下架', tone: 'neutral' },
    /** 契约 prod:521「异常强制下架」,label 取其中状态名「强制下架」;档位取 design.md D4:120 + 03:47(违规取 error) */
    FORCE_DELISTED: { label: '强制下架', tone: 'error' },
  },

  /** 溯源链路环节状态(services/trace/docs/openapi.yaml:734-738 的 ChainNode.status) */
  trace: {
    /** 契约 trace:736「REGISTERED 已登记」;档位取 design.md D4:121 */
    REGISTERED: { label: '已登记', tone: 'success' },
    /** 契约 trace:736「MISSING 缺失/断链,显式标注」;档位取 design.md D4:122(断链取 error) */
    MISSING: { label: '缺失/断链', tone: 'error' },
  },

  /**
   * 红黑榜状态(services/cred/docs/openapi.yaml:570-573 的 listType 筛选「红榜/黑榜」,
   * 同源 services/prod/docs/openapi.yaml:696-699 的 redblackStatus,RED/BLACK 语义一致)。
   */
  cred: {
    /** 契约 cred:570「红榜」+ prod:699 RED;档位取 design.md D4:123(红榜 success) */
    RED: { label: '红榜', tone: 'success' },
    /** 契约 cred:570「黑榜」+ prod:699 BLACK;档位取 design.md D4:123(黑榜 error) */
    BLACK: { label: '黑榜', tone: 'error' },
  },

  /**
   * 视觉审核记录状态(services/aicore/docs/openapi.yaml:1087-1091)。
   * 契约 description(:1089)只给了 AI_PROCESSING 分析中 / PENDING 待复核 两个中文,
   * 其余四个中文取同一份契约的枚举释义:工作台队列文案 :379(待复核/已确认/已核查/已驳回/已归档)
   * 与复核结论说明 :509-510(CONFIRM 确认 / REFER 一键生成核查单 / REJECT 驳回误报 / ARCHIVE 归档)。
   */
  aicore: {
    /** 契约 aicore:1089「AI_PROCESSING 分析中」;档位取 design.md D4:124 */
    AI_PROCESSING: { label: '分析中', tone: 'warning' },
    /** 契约 aicore:1089 + :379「PENDING 待复核」;档位取 design.md D4:124 */
    PENDING: { label: '待复核', tone: 'warning' },
    /** 契约 aicore:379(已确认)/:509(CONFIRM 确认);档位取 design.md D4:125 */
    CONFIRMED: { label: '已确认', tone: 'success' },
    /** 契约 aicore:379(已核查)/:510(REFER 一键生成核查单);档位取 design.md D4:126(转复核=预警) */
    REFERRED: { label: '已核查', tone: 'warning' },
    /** 契约 aicore:379(已驳回)/:510(REJECT 驳回误报);档位取 design.md D4:127 */
    REJECTED: { label: '已驳回', tone: 'error' },
    /**
     * 契约 aicore:379(已归档)/:510(ARCHIVE 归档,低置信忽略)。
     * 档位为 D4 表未覆盖项,按 03:48-49 六档语义判定:归档属「已关闭/失效」而非失败,
     * 故取 neutral;依据 aicore:510「归档(低置信忽略)」+ 03:48。
     */
    ARCHIVED: { label: '已归档', tone: 'neutral' },
  },
} as const satisfies Record<string, StatusGroup>

/** 状态词字典的类型形态 */
export type StatusDictionary = typeof STATUS_DICTIONARY

/** 状态词表键:取值为契约所在的服务域;同一枚举值在不同域含义不同,故域与枚举值一起构成查表键(design.md D2) */
export type StatusDomain = keyof StatusDictionary

/**
 * 按域放宽视图:把 as const 的精确字面量类型放宽成「枚举值 → 条目」。
 * 查表入口的形参是后端来的字符串,直接索引精确字面量类型拿不到索引签名,故经此视图查表。
 */
const STATUS_VIEW: Record<StatusDomain, Record<string, StatusEntry>> = STATUS_DICTIONARY

/**
 * 查表入口:返回登记的词表条目;未登记或域不存在时返回 undefined,绝不抛错
 * (design.md D3:后端新增枚举时前端降级为「原值 + 中性档位」,不得让页面崩)。
 * 形参按 string 声明:域与枚举值均可能来自后端响应,未登记的输入同样是合法调用。
 */
export function getStatusEntry(domain: string, status: string): StatusEntry | undefined {
  // 用 hasOwnProperty 而非 in:避免 'constructor'/'toString' 等原型链键被误判为已登记
  if (!Object.prototype.hasOwnProperty.call(STATUS_DICTIONARY, domain)) {
    return undefined
  }
  const group = STATUS_VIEW[domain as StatusDomain]
  if (!Object.prototype.hasOwnProperty.call(group, status)) {
    return undefined
  }
  return group[status]
}
