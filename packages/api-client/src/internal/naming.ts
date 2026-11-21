/**
 * 「方法 + 路径」→ 端点函数名的机械派生器(openspec/changes/add-frontend-api-layer
 * tasks 2.2、design.md D3)。
 *
 * 规则(纯函数,无运行时状态;14 个服务组共用):
 * - GET 集合(路径无 `{param}` 段)→ `list*`;
 * - GET 单项(路径含 `{param}` 段)→ `get*`;
 * - POST → 末段命中 `ACTION_SEGMENTS` 时按「动作动词 + 资源段」派生(如 `shipOrders`),
 *   否则 `create*`(如 `createOrders`、`createAttendanceMakeup`);
 * - PUT → `update*`;PATCH → `patch*`;DELETE → `remove*`;
 * - 路径首段是服务前缀(acc / trade / …):端点函数已按服务命名空间导出,派生时丢弃;
 *   其余段转 PascalCase 拼接,`{param}` 段不进入函数名(`age-gate` → `AgeGate`)。
 * - 同名冲突只在**同一服务命名空间内**解决(端点按服务命名空间导出,`acc.listMe` 与
 *   `profile.listMe` 互不影响);同组按 (路径, 方法) 码点序升序,首个保留原名,
 *   其余追加 2、3…;后缀名被占用则继续递增,保证确定性(design.md D3「同名冲突时以后缀区分」)。
 * - `nameOverrides` 命中时优先于派生结果:默认空表,只登记语义不自然的少数,
 *   键格式为 `METHOD 空格 契约路径`(如 `'GET /acc/me'`)。
 *
 * 用法(完整示例见 `src/internal/endpoint-usage.test.ts`):
 *   deriveEndpointName('GET',  '/trade/orders')                    // 'listOrders'
 *   deriveEndpointName('GET',  '/trade/orders/{orderId}')          // 'getOrders'
 *   deriveEndpointName('POST', '/trade/orders/{orderId}/ship')     // 'shipOrders'
 *   deriveEndpointName('POST', '/emp/attendance/makeup')           // 'createAttendanceMakeup'
 */

/** 契约里的 HTTP 方法(大写,与 `RequestOptions.method` 一致) */
export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** 契约生成物里的方法键(小写,与 `paths[...]` 的成员一致) */
export type EndpointMethod = Lowercase<HttpMethod>

/** 全部方法(顺序固定,便于遍历与排序) */
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const

/**
 * POST 的「动作段」词表:路径末段命中时,函数名 = 该动词 + 前置资源段(`ship` + `orders`
 * → `shipOrders`),未命中则按 `create*` 派生。
 *
 * 词表取自 14 份契约里已出现的动作段(动词/动作短语),是派生器唯一的「人工知识」;
 * 契约新增动作而词表未覆盖时,落成 `create*` 属可接受兜底:语义不自然再登记
 * `nameOverrides`,派生器本身不为此加特例分支。
 */
export const ACTION_SEGMENTS = [
  'accept',
  'age-check',
  'appeal',
  'assign',
  'bind',
  'cancel',
  'chat',
  'claim',
  'close',
  'comment',
  'confirm',
  'delist',
  'disburse',
  'dispatch',
  'dispose',
  'dispute',
  'escalate',
  'evaluate',
  'guide',
  'handle',
  'issue',
  'login',
  'logout',
  'navigate',
  'operate',
  'opt-out',
  'predict',
  'progress',
  'reassign',
  'recommend',
  'reconcile',
  'redeem',
  'refresh',
  'register',
  'reject',
  'release',
  'reply',
  'resolve',
  'restore',
  'return',
  'review',
  'ship',
  'ship-back',
  'status',
  'transfer',
  'urge',
  'verify',
] as const

/** 端点函数名覆写表:键为 `METHOD 空格 契约路径`,值为最终函数名 */
export type EndpointNameOverrides = Readonly<Record<string, string>>

/** 默认覆写表为空(design.md D3:只在语义不自然时登记少数) */
export const nameOverrides: EndpointNameOverrides = {}

/** 一条待命名 / 已命名的端点 */
export interface EndpointOperation {
  readonly method: HttpMethod | EndpointMethod
  readonly path: string
}

/** 派生结果:同一个 operation 的最终函数名与来源 */
export interface NamedEndpoint {
  /** 唯一键:`METHOD 空格 契约路径` */
  readonly key: string
  /** 统一大写后的方法 */
  readonly method: HttpMethod
  readonly path: string
  /** 最终函数名(冲突时已加确定性后缀) */
  readonly name: string
  /** 未加冲突后缀的名字(覆写命中时即覆写值) */
  readonly baseName: string
  /** 是否由 `nameOverrides` 覆写得到 */
  readonly overridden: boolean
}

const ACTION_SET: ReadonlySet<string> = new Set(ACTION_SEGMENTS)

const normalizeMethod = (method: string): HttpMethod => {
  const upper = method.toUpperCase()
  if ((HTTP_METHODS as readonly string[]).includes(upper)) return upper as HttpMethod
  throw new Error(`未知的 HTTP 方法:${method}`)
}

/** 契约路径的动态段,如 `{orderId}` */
const isParamSegment = (segment: string): boolean => /^\{[^/{}]+\}$/.test(segment)

/** `age-gate` / `opt_out` / `v1.2` → `AgeGate` / `OptOut` / `V12` */
const pascalCase = (segment: string): string =>
  segment
    .split(/[-_.\s]+/)
    .filter((part) => part !== '')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('')

const camelCase = (segment: string): string => {
  const pascal = pascalCase(segment)
  return pascal === '' ? '' : pascal.charAt(0).toLowerCase() + pascal.slice(1)
}

interface ParsedPath {
  /** 路径是否含动态段——GET 的集合 / 单项判定依据 */
  readonly hasParam: boolean
  /** 去掉服务前缀与动态段后的资源段 */
  readonly segments: readonly string[]
}

const parsePath = (path: string): ParsedPath => {
  if (!path.startsWith('/')) throw new Error(`契约路径必须以 / 开头:${path}`)

  const raw = path.split('/').filter((segment) => segment !== '')
  const hasParam = raw.some(isParamSegment)
  // 首段是服务前缀(acc / trade / …):端点按服务命名空间导出,函数名里不再重复
  const rest = raw.length >= 2 ? raw.slice(1) : raw

  return {
    hasParam,
    segments: rest.filter((segment) => segment !== '' && !isParamSegment(segment)),
  }
}

interface VerbAndResource {
  readonly verb: string
  readonly resource: readonly string[]
}

const verbAndResourceOf = (method: HttpMethod, parsed: ParsedPath): VerbAndResource => {
  switch (method) {
    case 'GET':
      return { verb: parsed.hasParam ? 'get' : 'list', resource: parsed.segments }
    case 'POST': {
      const last = parsed.segments[parsed.segments.length - 1]
      if (last !== undefined && ACTION_SET.has(last.toLowerCase())) {
        return { verb: camelCase(last), resource: parsed.segments.slice(0, -1) }
      }
      return { verb: 'create', resource: parsed.segments }
    }
    case 'PUT':
      return { verb: 'update', resource: parsed.segments }
    case 'PATCH':
      return { verb: 'patch', resource: parsed.segments }
    case 'DELETE':
      return { verb: 'remove', resource: parsed.segments }
  }
}

/** 未考虑同名冲突的派生名(单条端点用;批量登记请用 `deriveEndpointNames`) */
export const deriveEndpointName = (
  method: HttpMethod | EndpointMethod,
  path: string,
): string => {
  const { verb, resource } = verbAndResourceOf(normalizeMethod(method), parsePath(path))
  return `${verb}${resource.map(pascalCase).join('')}`
}

/** 端点唯一键:`METHOD 空格 契约路径`,覆写表与去重都用它 */
export const endpointKey = (method: HttpMethod | EndpointMethod, path: string): string =>
  `${normalizeMethod(method)} ${path}`

const compareText = (left: string, right: string): number => {
  if (left < right) return -1
  if (left > right) return 1
  return 0
}

/** 冲突排序:先路径码点序,再方法码点序(不依赖 locale,跨机器一致) */
const compareOperations = (left: NamedEndpoint, right: NamedEndpoint): number =>
  compareText(left.path, right.path) || compareText(left.method, right.method)

/** 端点所属服务(路径首段);冲突只在这个命名空间内解决 */
const serviceOf = (path: string): string => {
  const raw = path.split('/').filter((segment) => segment !== '')
  return raw.length >= 2 ? raw[0] : ''
}

/** 分组键:`服务 + 派生名`(用不可见分隔符,避免与路径字符混淆) */
const groupKeyOf = (service: string, baseName: string): string => `${service}\u0000${baseName}`

/**
 * 批量派生端点函数名,并解决同名冲突。
 *
 * 返回值保持入参顺序;`name` 为可用的唯一函数名。同名冲突只在同一服务命名空间内解决:
 * 同名的若干端点按 (路径, 方法) 码点序排序,首个保留原名,其余依次追加 2、3…;
 * 不同服务的同名端点各自导出(如 `acc.listMe` 与 `profile.listMe`),不加后缀。
 */
export const deriveEndpointNames = (
  operations: readonly EndpointOperation[],
  overrides: EndpointNameOverrides = nameOverrides,
): readonly NamedEndpoint[] => {
  const entries: NamedEndpoint[] = operations.map((operation) => {
    const method = normalizeMethod(operation.method)
    const key = `${method} ${operation.path}`
    const override = overrides[key]
    const baseName = override ?? deriveEndpointName(method, operation.path)
    return {
      key,
      method,
      path: operation.path,
      name: baseName,
      baseName,
      overridden: override !== undefined,
    }
  })

  const seenKeys = new Set<string>()
  for (const entry of entries) {
    if (seenKeys.has(entry.key)) throw new Error(`端点重复登记:${entry.key}`)
    seenKeys.add(entry.key)
  }

  const groups = new Map<string, NamedEndpoint[]>()
  for (const entry of entries) {
    const groupKey = groupKeyOf(serviceOf(entry.path), entry.baseName)
    const group = groups.get(groupKey)
    if (group === undefined) groups.set(groupKey, [entry])
    else group.push(entry)
  }

  // 原名与其后缀名都不得与同服务内任何端点的原名撞车,故先把全部原名放进占用集合
  const used = new Set<string>(groups.keys())
  const resolved = new Map<string, string>()

  for (const groupKey of [...groups.keys()].sort(compareText)) {
    const [service, baseName] = groupKey.split('\u0000')
    const group = (groups.get(groupKey) as NamedEndpoint[]).slice().sort(compareOperations)
    group.forEach((entry, index) => {
      if (index === 0) {
        resolved.set(entry.key, baseName)
        return
      }
      let suffix = index + 1
      while (used.has(groupKeyOf(service, `${baseName}${suffix}`))) suffix += 1
      const name = `${baseName}${suffix}`
      used.add(groupKeyOf(service, name))
      resolved.set(entry.key, name)
    })
  }

  return entries.map((entry) => ({ ...entry, name: resolved.get(entry.key) as string }))
}