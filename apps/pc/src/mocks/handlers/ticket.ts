/**
 * ticket(工单)联调 handler —— 服务无后端实现,按契约返结构合法响应(任务 5.2)。
 *
 * 覆盖:`services/ticket/docs/openapi.yaml` 的 4 个查询端点
 * (我的工单 / 待办工单 / 审核工单 / 工单详情)。
 */
import { http } from 'msw'
import type { ticket } from '@minsheng/api-client'
import { apiPattern } from '../env'
import { fail, ok } from '../envelope'
import { paginate } from '../paging'
import { applyScenario } from '../scenario'
import type { MockData } from '../types'

type Paths = ticket.ContractPaths
type TicketPage = MockData<Paths, '/ticket/tickets/mine', 'get'>
type PendingTicketPage = MockData<Paths, '/ticket/tickets/pending', 'get'>
type AuditTicketPage = MockData<Paths, '/ticket/tickets/audit', 'get'>
type TicketDetail = MockData<Paths, '/ticket/tickets/{ticketId}', 'get'>

type TicketItem = NonNullable<TicketPage['list']>[number]

const tickets: TicketItem[] = [
  {
    ticketId: 'tkt_20260115001',
    ticketType: 'COMPLAINT',
    category: 'QUALITY',
    counterpartName: '赵*水产',
    status: 'PROCESSING',
    deadlineAt: '2026-01-18T00:00:00Z',
    createdAt: '2026-01-15T02:00:00Z',
  },
  {
    ticketId: 'tkt_20260114002',
    ticketType: 'HOTLINE',
    category: 'SUGGESTION',
    counterpartName: '民生甄选客服',
    status: 'SUBMITTED',
    deadlineAt: '2026-01-20T00:00:00Z',
    createdAt: '2026-01-14T06:00:00Z',
  },
]

const ticketDetail: TicketDetail = {
  ticketId: 'tkt_20260115001',
  ticketType: 'COMPLAINT',
  category: 'QUALITY',
  content: '收到的水产规格与页面描述不符,申请核实',
  evidenceKeys: ['evidence/2026/01/15/001.jpg'],
  merchantName: '赵*水产',
  dept: '市场监督',
  traceCode: 'TRC20260115001',
  status: 'PROCESSING',
  deadlineAt: '2026-01-18T00:00:00Z',
  timeline: [
    { at: '2026-01-15T02:00:00Z', status: 'SUBMITTED', operator: '消费者', note: '提交投诉' },
    { at: '2026-01-15T03:00:00Z', status: 'PROCESSING', operator: '平台运营', note: '已受理' },
  ],
  createdAt: '2026-01-15T02:00:00Z',
}

export const ticketHandlers = [
  http.get(apiPattern('/ticket/tickets/mine'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: TicketPage = paginate(tickets, request)
    return ok(page)
  }),

  http.get(apiPattern('/ticket/tickets/pending'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: PendingTicketPage = paginate(tickets.slice(0, 1), request)
    return ok(page)
  }),

  http.get(apiPattern('/ticket/tickets/audit'), async ({ request }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const page: AuditTicketPage = paginate(tickets.slice(1), request)
    return ok(page)
  }),

  http.get(apiPattern('/ticket/tickets/:ticketId'), async ({ params }) => {
    const blocked = await applyScenario()
    if (blocked !== null) return blocked
    const { ticketId } = params
    if (ticketId !== ticketDetail.ticketId) {
      return fail(3006, `工单不存在:${String(ticketId)}`)
    }
    return ok(ticketDetail)
  }),
]