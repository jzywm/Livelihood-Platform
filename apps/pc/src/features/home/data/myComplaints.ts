/**
 * 我的投诉(今日提醒)数据注入层(openspec 变更 add-frontend-home-page · 任务 4.5 ·
 * spec Requirement「今日提醒条」)。
 *
 * 口径与依据:
 * - **数据源**:用户裁决 #4——今日提醒按 TICKET-02 口径取「本人处理中的投诉」,不另寻通知类接口
 *   (197 个接口中无 notification 类接口;DASH-02 仅为监管 / 商户预警,不含消费端提醒)。
 * - **后端现状(口径 P-10)**:scope `ticket` 无任何实现(无 src 目录),网关也未放行
 *   `/api/v1/ticket/**`,真实数据当前拿不到。按用户裁决「先实现功能,后端完成即可用」与既定做法,
 *   本模块**已实现契约真实路径**,并以 `withDevMock` 在 dev / 测试态注入契约形状占位数据;
 *   后端交付后仅需替换本模块(注入层),提醒条结构不变(design.md D3)。
 * - **契约出处**:docs/接口文档汇总.md TICKET-02 小节(约 6077 行)——
 *   `GET /ticket/tickets/mine`,query `page` / `pageSize` / `status`(TicketStatus);
 *   出参 `Envelope<TicketPage>`,条目 `TicketItem`
 *   {ticketId, ticketType, category?, counterpartName?, status, deadlineAt?, createdAt},
 *   分页字段 `list` / `total` / `page` / `pageSize`(继承 `_common` 的 PageResult)。
 * - **「处理中」的确切枚举值 = `PROCESSING`**,证据:
 *   `packages/api-client/src/generated/ticket.d.ts:763-796` —— `TicketStatus =
 *   "SUBMITTED" | "PROCESSING" | "RESOLVED" | "ESCALATED" | "CLOSED"`,PDD §5.5.2 注释写明
 *   「PROCESSING 处理中」且 `@example PROCESSING`;TICKET-02 成功示例即
 *   `GET .../tickets/mine?page=0&pageSize=0&status=PROCESSING` 与 `"status": "PROCESSING"`。
 *   该值与 spec 原文「本人处理中(`PROCESSING`)的投诉数量」逐字一致。
 * - **类型**:一律取生成物,不手写同形类型;经 generated 聚合入口**点号访问**服务命名空间
 *   (`ticket.components[...]`,方括号访问服务名会 TS2709)。契约漂移由
 *   scripts/check-contract-drift.mjs 门禁兜底。
 */
import { ticket as ticketApi } from '@minsheng/api-client'
import type { ticket } from '@minsheng/api-client/src/generated'
import { withDevMock } from './channel'

/** 首页今日提醒消费的条目类型:契约 TICKET-02 的 `TicketItem`(生成物派生) */
export type HomeComplaintItem = ticket.components['schemas']['TicketItem']

/**
 * 「处理中」状态值:只取契约 `TicketStatus` 的 `PROCESSING` 分支(见文件头证据)。
 *
 * 用 `satisfies` 而不是把常量标注成整个 `TicketStatus` 联合类型:后者会退化成联合,
 * 无法传给 `withQueryParams(queryKeys.ticket.listTicketsMine, { status })` 的字面量参数;
 * `satisfies` 既在编译期锁定「必须是契约枚举成员」,又保留 `'PROCESSING'` 字面量类型。
 */
export const PROCESSING_TICKET_STATUS =
  'PROCESSING' satisfies ticket.components['schemas']['TicketStatus']

/**
 * 占位数据(3 条):字段名逐字对齐 `TicketItem` schema,取值参考 TICKET-02 成功示例
 * (C-20260901 · COMPLAINT · 假货 · XX农资店 · PROCESSING · 2026-09-03T10:00:00Z)。
 *
 * 口径说明:
 * - 全部为 `PROCESSING`(今日提醒只数处理中;其他状态不进入本条提醒);
 * - `deadlineAt` 与 `createdAt` 按契约「投诉 48h 限时」保持 48 小时差,时间为 ISO(date-time);
 * - `category` / `counterpartName` 为契约可选字段,三条都填以贴近真实形态
 *   (名称按契约「对方名称(脱敏展示)」以 * 占位,不在前端二次加工)。
 */
export const MY_COMPLAINTS_MOCK: readonly HomeComplaintItem[] = [
  {
    ticketId: 'C-20260901',
    ticketType: 'COMPLAINT',
    category: '假货',
    counterpartName: 'XX农资店',
    status: 'PROCESSING',
    deadlineAt: '2026-09-03T10:00:00Z',
    createdAt: '2026-09-01T10:00:00Z',
  },
  {
    ticketId: 'C-20260902',
    ticketType: 'COMPLAINT',
    category: '缺斤少两',
    counterpartName: 'YY粮油店',
    status: 'PROCESSING',
    deadlineAt: '2026-09-04T09:20:00Z',
    createdAt: '2026-09-02T09:20:00Z',
  },
  {
    ticketId: 'C-20260903',
    ticketType: 'COMPLAINT',
    category: '服务态度',
    counterpartName: 'ZZ家电维修',
    status: 'PROCESSING',
    deadlineAt: '2026-09-05T08:05:00Z',
    createdAt: '2026-09-03T08:05:00Z',
  },
]

/**
 * 分页取值:首页只做「今日提醒条计数」,取第一页小页量即可
 * (线框 G-03 示例为 1 条;5 条覆盖首屏提醒条的计数口径,不再翻页)。
 *
 * 计数口径(主会话裁定 2026-11-17):提醒文案的条数 MUST 取契约侧 `TicketPage.total`,
 * MUST NOT 用本页条目数代替——`pageSize=5` 时用 `list.length` 会把「有 7 条」少报成「有 5 条」,
 * 而该文案是给用户看的结论。故取数签名返回 `{ list, total }`,组件只消费 `total`。
 */
const COMPLAINT_PAGE = 1
const COMPLAINT_PAGE_SIZE = 5

/**
 * 占位分支的总条数:刻意大于 `MY_COMPLAINTS_MOCK.length`,使「count 取 total 而非 list.length」
 * 在默认路径上就能被用例断言——两者相等时,少报缺陷不会被任何用例发现。
 */
export const MY_COMPLAINTS_TOTAL_MOCK = 7

/** 今日提醒的取数结果:总条数用于文案计数,list 保留当前页条目(将来展示明细时可复用) */
export interface ProcessingComplaintsPage {
  /** 契约 `TicketPage.total`:本人处理中投诉总数(提醒文案计数的唯一来源) */
  total: number
  /** 当前页条目(首页只关心总数) */
  list: HomeComplaintItem[]
}

/**
 * 真实契约分支:端点函数 `ticket.listTicketsMine`(TICKET-02),
 * 后端交付且网关放行 `/api/v1/ticket/**`(P-10 解除)后即生效。
 *
 * 返回已拆信封的 `TicketPage`,再从 `data.list` 取条目;
 * `list` 为可选字段,空页时统一收敛为空数组,调用方不判空。
 */
async function fetchProcessingComplaintsFromApi(): Promise<ProcessingComplaintsPage> {
  const page = await ticketApi.listTicketsMine({
    page: COMPLAINT_PAGE,
    pageSize: COMPLAINT_PAGE_SIZE,
    status: PROCESSING_TICKET_STATUS,
  })
  const list = page.list ?? []
  // total 为 PageResult 必填字段;契约异常缺失时退化为本页条数,避免文案出现 NaN/undefined
  return { list, total: page.total ?? list.length }
}

/**
 * 占位分支:每次返回副本——与真实请求「每次独立返回一份」同语义,避免消费方改动污染常量。
 */
async function fetchProcessingComplaintsMock(): Promise<ProcessingComplaintsPage> {
  return { list: [...MY_COMPLAINTS_MOCK], total: MY_COMPLAINTS_TOTAL_MOCK }
}

/** 两分支合成一次(dev 态走占位、生产构建走真实契约路径),调用方无需关心开关 */
const loadProcessingComplaints = withDevMock(
  fetchProcessingComplaintsFromApi,
  fetchProcessingComplaintsMock,
)

/**
 * 取数入口(注入层):首页今日提醒的唯一取数函数。
 *
 * 失败不静默:两分支都把 `ApiError` 抛给 `useApiQuery`,由提醒条决定降级表达
 * (spec「提醒数据获取失败 MUST NOT 阻塞首页其余模块渲染」)。
 */
export async function fetchProcessingComplaints(): Promise<ProcessingComplaintsPage> {
  return loadProcessingComplaints()
}