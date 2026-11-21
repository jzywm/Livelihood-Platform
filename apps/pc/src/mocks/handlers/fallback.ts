/**
 * 兜底 handler(任务 5.2)。
 *
 * 9 个无后端服务的**查询**端点已逐条给结构合法数据;其余端点(多为写操作)当前没有手写场景,
 * 统一返回 5000 并在浏览器控制台点名,而不是让请求漏到真实网关(那会得到 404/502,排障时
 * 分不清「没有场景」和「环境没起」)。
 *
 * 只对 9 个服务前缀兜底,acc / civic 等**已有后端**的服务保持 `onUnhandledRequest: 'bypass'`,
 * 请求照常直连网关 —— 联调通道不得抢走真实后端的职责。
 */
import { http } from 'msw'
import { apiPattern } from '../env'
import { fail } from '../envelope'

/** 无后端实现的 9 个服务(design.md Context:网关目前只放行 `/api/v1/acc/**`) */
export const MOCKED_SERVICES = [
  'settle',
  'cred',
  'emp',
  'ticket',
  'trace',
  'prod',
  'trade',
  'dash',
  'delivery',
] as const

export const fallbackHandlers = MOCKED_SERVICES.map((service) =>
  http.all(apiPattern(`/${service}/*`), ({ request }) => {
    const { pathname } = new URL(request.url)
    console.warn(
      `[msw] ${service} 的 ${request.method} ${pathname} 尚未提供联调场景,返回 5000(见 apps/pc/src/mocks/handlers)`,
    )
    return fail(5000, `联调通道:${service} 的该端点尚未提供场景`)
  }),
)