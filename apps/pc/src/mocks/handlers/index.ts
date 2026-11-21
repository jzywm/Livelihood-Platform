/**
 * handler 汇总(任务 5.1「handler 按服务组织」)。
 *
 * 顺序即匹配优先级:先注册具体服务 handler,最后才是兜底 —— MSW 取第一个命中的 handler,
 * 所以兜底的 `/<服务>/*` 只能放在末尾,否则会吃掉前面所有具体端点。
 */
import { accHandlers } from './acc'
import { civicHandlers } from './civic'
import { credHandlers } from './cred'
import { dashHandlers } from './dash'
import { deliveryHandlers } from './delivery'
import { empHandlers } from './emp'
import { fallbackHandlers } from './fallback'
import { prodHandlers } from './prod'
import { settleHandlers } from './settle'
import { ticketHandlers } from './ticket'
import { traceHandlers } from './trace'
import { tradeHandlers } from './trade'

export const handlers = [
  // acc 只有登录三接口(ACC-01/02/06)在联调通道里承接,其余 /acc/* 仍直连网关(design.md D4)
  ...accHandlers,
  ...settleHandlers,
  ...credHandlers,
  ...empHandlers,
  ...ticketHandlers,
  ...traceHandlers,
  ...prodHandlers,
  ...tradeHandlers,
  ...dashHandlers,
  ...deliveryHandlers,
  // civic 只承接 GET /civic/posts(有后端实现但网关未开放路由的例外,见 handlers/civic.ts
  // 与联调口径 P-22);必须排在 fallbackHandlers 之前,其余 /civic/* 仍直连网关
  ...civicHandlers,
  ...fallbackHandlers,
]