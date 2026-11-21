# gateway:运维接口非前端业务面,本目录不建端点函数

> openspec 变更 `add-frontend-api-layer` 任务 3.2 的交付物。
> 本目录当前**只有本文件**:没有 `index.ts`、没有测试文件,gateway 端点导出数为 **0**。
> 本文件也是任务 6.4 并入 `packages/api-client/README.md` 的素材;本组未改包 README(归 6.4)。

## 结论

`src/endpoints/gateway/` 不建业务端点函数。网关的 2 个 operation 是**运维接口**,不是前端业务面;
其类型照旧由契约生成(`src/generated/gateway.d.ts`),前端经唯一通道 `request()` 直接取用。

## 理由(5 条,逐条可查)

### 1)契约自述:这 2 个 operation 是运维接口

`services/gateway/docs/openapi.yaml`(唯一可手改源)写着:

- `info.title: 网关服务 GATEWAY · 运维接口`;`info.description`:「GATEWAY 为接入层基础设施服务,
  **无前端业务接口、无业务数据库**」;
- 2 个 operation 都带 `tags: [ops]` 与 `security: []`:

| operationId | 方法与路径 | 契约里的用途 |
| --- | --- | --- |
| `gatewayHealth` | `GET /gateway/health` | 实例存活 + Redis 依赖状态;依赖不可用返回 HTTP 503,供**负载均衡摘除实例** |
| `gatewayRoutes` | `GET /gateway/routes` | 路由表摘要(uri 已脱敏),**仅运维核对**用,不含业务数据 |

- 部署口径:「`/gateway/**` 仅供内网健康探测与运维(**对外入口 Nginx 不暴露该前缀**)」;
- 访问控制不靠前端鉴权:来源网段白名单 `gateway.ops.allowed-networks`(默认回环 + 私有网段),
  非内网来源统一返回 404;该接口也不经网关过滤器链。

结论:这两个接口的调用者是负载均衡与运维值班,不是浏览器里的业务页面。本变更的端点层服务的是
「前端业务面」,把运维接口登记成业务端点等于对外声明「页面可以调」,是错误信号。

### 2)响应形状与 14 份业务契约不同,`ApiData` 取不到数据

- 14 份业务契约的 200 响应是 `Envelope & { data?: X }`(信封);
- gateway 的 200 响应**直接**是 `HealthResult` / `RouteListResult`,没有信封、没有 `data` 包装;
- `src/internal/api-types.ts` 的 `ApiData` 口径正是「取 200 响应体内 `Envelope` 的 `data`」。
  对 gateway 的两个 operation 该口径不成立,套上去只会得到 `never`;硬套就会逼出第二套解包分支,
  违背「端点函数一律经 `request()`,不自带第二套传输或错误处理」。

### 3)类型工具的作用域本身不含 gateway

- `ApiData` / `ApiBody` 的 `ApiPathKey` = `acc.paths & … & trade.paths`(14 份业务服务并集),
  源码注释明示「网关生成物不属于业务服务,不在并集内」;
- `packages/api-client/scripts/gen-types.mjs` 同样把 gateway 排除在 `BUSINESS_SERVICES` 之外:
  网关生成物由 `gen:gateway` 单独维护,不随 14 份业务契约生成;
- 因此 `ApiData<'/gateway/health', 'get'>` 连 `P extends ApiPathKey` 都不满足,**编译期即报错**。
  要让它通过,必须把网关并入 `src/internal/api-types.ts` 的并集——把运维 schema 混进业务类型面,
  而 `src/internal/**` 是端点基础设施(本组禁改);
- 包根 `src/index.ts` 也把网关生成物以**类型**形式单独导出
  (`export type { components, operations, paths, webhooks } from './generated/gateway'`),
  没有 `gateway` 端点命名空间;新增命名空间要改包根入口,同样在本组写域之外。

### 4)机械派生出的名字语义不自然

按 `src/internal/naming.ts` 的规则:GET 且路径无 `{param}` → `list*`,路径首段服务前缀 `gateway` 丢弃,
于是两个 operation 会派生成:

| 派生结果 | 依据 | 问题 |
| --- | --- | --- |
| `listHealth` | `GET /gateway/health` | health 是「本实例健康状态」这一单值,不是集合,`list*` 语义错位 |
| `listRoutes` | `GET /gateway/routes` | 名字可读,但仍是运维视角,前端无消费方 |

要让名字可读需登记 `nameOverrides`(`GET /gateway/health` → 如 `getHealth`),而覆写表与派生器都在
`src/internal/**`(本组禁改)。派生器不为单组加特例分支(design.md D3)。

### 5)前端业务面对它们的真实依赖是零

- 唯一通道 `request()` 已能直接取用;`packages/api-client/README.md`「用法」示例就是
  `request<components['schemas']['HealthResult']>('/gateway/health')`;
- 运控演示区 `apps/pc/src/features/supervise/DemoDataRegion.tsx` 现在临时取 `/gateway/routes`,
  任务 4.4 会把它换成 ACC 业务端点;
- 端点层因此没有消费方,建函数只增加维护面(还多一份必须同步的测试)。

## 若将来运控台要正式展示 health / routes

按独立变更处理,顺序固定:

1. 先裁定是否把网关 2 个 operation 纳入 `ApiPathKey`,并登记 `nameOverrides`(见报文 NEEDS);
2. 再按端点模块约定补具名函数 + 表驱动用例(「路径/方法/参数正确 + 返回值解包」);
3. 本说明的「例外」随之失效,同时把本文件并入包 README。

在那之前,任何页面都不应把 `/gateway/**` 当业务接口调用。

## 本目录内容与写域边界

- 本目录只有本文件;导出函数数为 0,故无表驱动用例可写(没有导出就没有「每个导出函数至少一条用例」的对象)。
- 任务书第 5 条提到的 `src/endpoints/gateway/index.ts` 骨架**在本仓库不存在**:14 个业务服务各有
  `src/endpoints/<svc>/index.ts`,gateway 没有。本组写域只允许新增本文件,故未创建该骨架。
- 若由他人补骨架,必须与其它服务同形、**只留注释与类型占位、不导出任何函数**,建议内容:

```ts
/**
 * gateway 服务端点入口(占位:本目录不建业务端点,理由见同目录 NOTE.md)。
 *
 * 网关的 2 个 operation(gatewayHealth / gatewayRoutes)是运维接口:tags [ops]、security: []、
 * 仅内网网段可达、对外入口不暴露该前缀;响应也不是 Envelope,故不进业务端点层。
 * 需要时经唯一通道 request() 直接按生成类型取用:
 *   request<components['schemas']['HealthResult']>(契约里的 health 路径)
 */

import type { paths } from '../../generated/gateway'

/** 本服务的契约 `paths` 类型(仅类型占位;本文件不导出任何端点函数) */
export type ContractPaths = paths
```

## 给任务 6.4 的并入文案(可直接粘进包 README)

> **网关运维接口不含端点模块**(详见 `src/endpoints/gateway/NOTE.md`)
>
> 网关契约的 2 个 operation(`gatewayHealth` / `gatewayRoutes`)是**运维接口**:契约自述 `tags: [ops]`、
> `security: []`、来源网段白名单、`/gateway/**` 对外入口不暴露,且 200 响应不是 `Envelope`,
> 故不属于前端业务面 —— `src/endpoints/gateway/` 不建业务端点函数(导出数为 0)。
> 需要时经唯一通道直接取用:`request<components['schemas']['HealthResult']>('/gateway/health')`。
> 前端业务面对它们的依赖为零:运控演示区临时取 `/gateway/routes`,任务 4.4 会换成 ACC 业务端点。

## 自查命令与结果(可复跑,本组已跑)

```bash
# 1) 端点目录里没有任何导出函数(输出为空)
grep -rnE 'export (const|function|async function) ' src/endpoints/gateway

# 2) 任务书 gate:`gateway/health` 不得出现在业务函数里;
#    本文件的 8 处命中全部是说明文字(表格、理由、示例),无任何函数定义
grep -rn 'gateway/health' src/endpoints

# 3) 类型检查与 lint
pnpm --filter @minsheng/api-client exec tsc -p tsconfig.json --noEmit
pnpm exec eslint packages/api-client/src/endpoints/gateway
```

本组实测结果:

| 命令 | exit code | 说明 |
| --- | --- | --- |
| `pnpm --filter @minsheng/api-client exec tsc -p tsconfig.json --noEmit` | 0 | 无输出;本文件是 .md,不进类型图 |
| `pnpm exec eslint packages/api-client/src/endpoints/gateway` | 2 | 不是代码违规:本目录只有 .md,ESLint 报「all of the files matching the glob pattern are ignored」 |
| `pnpm exec eslint --no-error-on-unmatched-pattern packages/api-client/src/endpoints/gateway` | 0 | 仓库 `lint` 脚本同款开关,无匹配文件即视为通过 |
| `pnpm run lint`(仓库全量门禁) | 0 | 全仓 lint 绿 |
| `grep -rnE 'export (const\|function\|async function) ' src/endpoints/gateway` | — | 无匹配。本机 grep 不在 PATH,已用等价命令 `Get-ChildItem -Recurse -File src\endpoints\gateway` + `Select-String` 复核:目录内仅本 .md,零导出函数 |

单测:本组导出函数为 0,没有「每个导出函数至少一条用例」的对象,故本目录无测试文件;
若将来按上文流程纳入 gateway,再按表驱动补「路径/方法/参数正确 + 返回值解包」用例。