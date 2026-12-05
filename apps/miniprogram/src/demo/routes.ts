/**
 * 演示通道的路由表(任务 2.1/2.2;spec「契约导出的演示数据与标注」;design.md D2;
 * implement-delivery-realtime 任务 8.1)。
 *
 * 一条路由 = 一个契约 operation:`方法 + 契约路径模板` → 契约 schema 的出参。
 * 演示通道与真实传输**同签名**(都是 `@minsheng/api-client` 的 `TransportAdapter`):
 * 命中本表就返回一封与后端同形的信封(`code / message / data / traceId / timestamp`),
 * 未命中则交回真实适配器,因此「某页走演示、其余页走真接口」可以同页共存。
 *
 * **本期收敛为空表**(implement-delivery-realtime 8.1):DELIVERY 的
 * `GET /delivery/orders/{orderId}/rider-location` 与 `GET /delivery/orders/{orderId}/track`
 * 已由服务侧落地,P-09 改打真接口,最后两条演示路由随之删除 ——
 * `DEMO_ROUTES` 为空、`DEMO_ROUTE_META` 随之为空、`DEMO_BLOCKS` 不再登记任何页面。
 * 匹配器与元信息结构保留:空表恒不命中,演示通道恒回落真实适配器,页面不再被演示数据挡住。
 *
 * 今后的口径:若再有后端未落地的 operation 要演示,回到本表登记一条路由,并在 `DEMO_BLOCKS`
 * 标出该块「未联调」;演示块不得记为联调通过。
 *
 * TRADE / PROD / DELIVERY 均已落地,因此本表不登记任何演示路由 —— 页面直接打真接口。
 */

/**
 * 演示数据块的页面编号。
 *
 * 运行期**没有任何块**在 `DEMO_BLOCKS` 里(P-09 已转真接口,其余页面更早转真接口);
 * 保留 `P-11`~`P-14` 的取值是因为 `pages/seckill/use-seckill.ts` 等页面仍用
 * `DemoBlockId` 标注自己的历史块号(design D2:页面零改动)。P-09 已随本任务移除,
 * 不再允许把它重新登记成演示块。
 */
export type DemoBlockId = 'P-11' | 'P-12' | 'P-13' | 'P-14'

/** 一个演示数据块的汇总元信息 */
export interface DemoBlockMeta {
  readonly id: DemoBlockId
  /** 页面名(取自 tasks.md 的任务标题) */
  readonly title: string
  /**
   * 联调状态:演示数据块一律 `NOT_INTEGRATED`(spec「不得记为联调通过」)。
   * 本期没有演示块,该字段仍保留给日后重新登记的未落地 operation。
   */
  readonly integration: 'NOT_INTEGRATED'
}

/** 演示数据块:本期为空(P-09 已转真接口,见文件头) */
export const DEMO_BLOCKS: readonly DemoBlockMeta[] = []

/** 演示信封的链路标识:进请求日志后一眼区分「演示 / 真实」,不含任何令牌 */
export const DEMO_TRACE_ID = 'demo-3f2a1b9c8d7e6f50'

/** 演示通道返回给传输层的一次响应(与 `TransportAdapterResponse` 同形) */
export interface DemoResponse {
  readonly status: number
  readonly data: unknown
}

/** 路由处理器的入参:路径参数 / 查询串 / 已解析的请求体 */
export interface DemoRouteContext {
  readonly params: Readonly<Record<string, string>>
  readonly query: URLSearchParams
  readonly body: unknown
}

/** 一条契约 operation 的演示路由 */
export interface DemoRoute {
  readonly block: DemoBlockId
  readonly method: 'GET' | 'POST'
  /** 契约路径模板(路径参数写成 `{param}`,与 openapi 一致) */
  readonly path: string
  /** 出参 schema 名(点验清单直接引用) */
  readonly schema: string
  /** 契约文件(仓库相对路径) */
  readonly contract: string
  readonly respond: (context: DemoRouteContext) => DemoResponse
}

/** 路由的对外元信息(不含处理器,用于交付汇总与点验清单) */
export interface DemoRouteMeta {
  readonly block: DemoBlockId
  readonly method: 'GET' | 'POST'
  readonly path: string
  readonly schema: string
  readonly contract: string
}

/**
 * 演示通道覆盖的契约 operation:本期为空(4 个公开 + 1 个内部 operation 均已落地)。
 * 已就绪的 TRADE / PROD / DELIVERY 一个都不登记,页面直接打真接口。
 */
export const DEMO_ROUTES: readonly DemoRoute[] = []

/** 路由元信息:交付汇总 / 点验清单按它逐条核对(空表即「无演示覆盖」) */
export const DEMO_ROUTE_META: readonly DemoRouteMeta[] = DEMO_ROUTES.map(
  ({ block, method, path, schema, contract }) => ({ block, method, path, schema, contract }),
)

// ── 路径匹配 ───────────────────────────────────────────────────────────────────

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

interface CompiledRoute {
  readonly route: DemoRoute
  readonly matcher: RegExp
  readonly names: readonly string[]
}

/**
 * 契约路径模板 → 匹配器。
 * - 路径参数段(`{orderId}`)匹配一个非空路径段;
 * - 允许前面带 base URL 的路径前缀(`VITE_API_BASE_URL` 可能是 `https://host/api/v1`);
 * - 允许末尾多一个斜杠。
 */
const compileRoute = (route: DemoRoute): CompiledRoute => {
  const names: string[] = []
  const source = route.path
    .split('/')
    .map((segment) => {
      const matched = /^\{([A-Za-z][A-Za-z0-9]*)\}$/.exec(segment)
      if (matched === null) return escapeRegExp(segment)
      names.push(matched[1] as string)
      return '([^/?#]+)'
    })
    .join('/')
  return { route, matcher: new RegExp(`^.*${source}/?$`), names }
}

const COMPILED_ROUTES: readonly CompiledRoute[] = DEMO_ROUTES.map(compileRoute)

/** 去掉协议与主机,只留路径部分(日志与匹配都用它,避免把主机写进日志) */
export const toRequestPath = (url: string): string => {
  const withoutOrigin = url.replace(/^[a-zA-Z][a-zA-Z\d+.-]*:\/\/[^/]+/, '')
  const cut = withoutOrigin.search(/[?#]/)
  return cut === -1 ? withoutOrigin : withoutOrigin.slice(0, cut)
}

/** 查询串 → `URLSearchParams`(无查询串时为空表) */
const toQuery = (url: string): URLSearchParams => {
  const index = url.indexOf('?')
  return new URLSearchParams(index === -1 ? '' : url.slice(index + 1))
}

/** 一次命中的路由与解析出的路径参数 / 查询串 */
export interface DemoRouteMatch {
  readonly route: DemoRoute
  readonly params: Readonly<Record<string, string>>
  readonly query: URLSearchParams
}

/**
 * 按「方法 + 请求 URL」找演示路由。
 * 未命中返回 null(调用方据此回落到真实传输)。
 *
 * 本期 `DEMO_ROUTES` 为空,因此这里恒返回 null —— 演示通道与真实通道行为一致,
 * 页面拿到的都是真实接口数据。
 */
export const matchDemoRoute = (method: string, url: string): DemoRouteMatch | null => {
  const normalizedMethod = method.trim().toUpperCase()
  const path = toRequestPath(url)
  const query = toQuery(url)

  for (const compiled of COMPILED_ROUTES) {
    if (compiled.route.method !== normalizedMethod) continue
    const matched = compiled.matcher.exec(path)
    if (matched === null) continue

    const params: Record<string, string> = {}
    compiled.names.forEach((name, index) => {
      const raw = matched[index + 1] ?? ''
      params[name] = decodeURIComponent(raw)
    })
    return { route: compiled.route, params, query }
  }
  return null
}
