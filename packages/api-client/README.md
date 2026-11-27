# @minsheng/api-client

PC 端唯一的服务端数据访问层(契约见 `openspec/changes/prepare-frontend-dev-env` D5、
`apps/docs/05-前端工程与代码约束.md` §7、`specs/platform-frontend-engineering`「服务端数据访问的唯一通道」)。

## 生成范围:14 个业务服务 + gateway

| 项 | 契约源(唯一可手改) | 生成入口 | 产物 | 份数 |
| --- | --- | --- | --- | --- |
| 业务服务 | `services/<svc>/docs/openapi.yaml` | `pnpm --filter @minsheng/api-client gen:types`(脚本按 `BUSINESS_SERVICES` 循环) | `src/generated/<svc>.d.ts` | **14** |
| 网关 | `services/gateway/docs/openapi.yaml` | `pnpm --filter @minsheng/api-client gen:gateway`(`openapi-typescript` CLI) | `src/generated/gateway.d.ts` | 1 |

- **为什么是 14 份而不是 1 份**(design.md D1):14 份业务契约各自内联一份结构相同的公共结构(`Envelope` / `PageResult` 等经 `_common` 外部 `$ref` 引入),合并成单文件会让同名 schema 在同一命名空间里冲突,且每次契约改动产生巨大 diff;按服务分文件后,同名冲突被文件边界天然隔离。代价是类型身份不共享:**不跨服务复用同名结构**,跨服务传值在调用点显式转换(design.md D2)。
- 体积:14 份合计 **792,819 B**(gateway 单独 7,367 B,含网关 **800,186 B**;逐份字节与采集时点见 `docs/api-layer-baseline.md` §2 —— 该节数字随契约变更走,契约收敛后按该节 §6 重取)。生成物只影响 `tsc` 与编辑器,**不进运行时包**。
- gateway 不并入 14 份循环:它走另一条生成链,产物聚合方式也不同(`src/generated/index.ts` 只聚合 14 个业务命名空间,gateway 由包根以类型单独导出)。理由见「网关运维接口不含端点模块」。
- 生成物入库;契约变更只改契约源再重新生成,「契约改了而生成物没跟上」由门禁阻断(见「脚本」与 `apps/docs/05-前端工程与代码约束.md` 的端点层与门禁章节)。

## 接口类型一律由契约生成,禁止手写

`src/generated/` 下的 15 份声明文件(14 份业务 + gateway)由生成命令从各服务契约(唯一可手改源)生成并纳入版本库。

- **禁止手写接口类型**:任何 DTO / 响应体 / 枚举取值都必须来自 `src/generated/`,
  不得在 `src/` 或业务页面里另写一份同名或同形的类型;契约变更只改契约源,再重新生成。
- 重新生成:`pnpm --filter @minsheng/api-client gen:types`(14 份业务)+ `gen:gateway`(网关)。
- 生成可重复:同一契约连续两次生成的产物逐字节一致;「契约改了但生成物没重生成」由
  `node scripts/check-contract-drift.mjs --check` 判红(15 份逐字节比对),提交钩子与 CI 已接入(见「脚本」)。
- 手写同名 / 同形类型由 `node scripts/check-handwritten-api-types.mjs` 机械检出(别名与再导出放行);评审按下列方法复核。

### 评审检出方法(机械门禁之外的复核路径)

1. 取生成物的顶层符号名:`grep -nE '^export (interface|type) ' src/generated/<svc>.d.ts`,
   得到 `paths` / `webhooks` / `components` / `operations`,以及 `components.schemas` 下的
   契约模型名(如 `Envelope`、`SessionView` …);gateway 一份对应 `HealthResult`、`RouteSummary` 等。
2. 在 `packages/api-client/src`(生成目录以外)与 `apps/pc/src` 检索同名声明:
   `grep -rnE '(interface|type) (Envelope|HealthResult|RouteSummary|RouteListResult)\b' packages/api-client/src apps/pc/src --include='*.ts' --include='*.tsx'`。
3. 命中即判为手写接口类型,评审 MUST 要求改用 `components['schemas'][...]` / `paths[...]` 派生类型
   (对生成类型只换名字的别名 / 再导出属推荐写法,门禁放行)。
4. 任何 PR 中若 `src/generated/<svc>.d.ts` 的变更与 `services/<svc>/docs/openapi.yaml`
   的变更不同步(契约没改而生成物改了,或契约改了而生成物没重新生成),同样判为漂移;
   最终以漂移门禁的 exit code 为准。

## 端点模块组织:`src/endpoints/<svc>/index.ts`

一个前端可调用的 operation 对应**一个**具名导出函数,按服务分目录,不与页面耦合:

```
packages/api-client/src/endpoints/
  acc/index.ts        # 19 个具名端点函数
  aicore/index.ts     # 11
  assist/index.ts     # 8
  civic/index.ts      # 20
  cred/index.ts       # 14
  dash/index.ts       # 8
  delivery/index.ts   # 38
  emp/index.ts        # 11
  prod/index.ts       # 11
  profile/index.ts    # 11
  settle/index.ts     # 14
  ticket/index.ts     # 12
  trace/index.ts      # 11
  trade/index.ts      # 16
  gateway/NOTE.md     # 只有说明:运维接口不建端点函数(导出数 0)
```

- 14 个服务共 **204 个具名端点函数**;每个模块导出一个 `ContractPaths` 类型别名(指向本服务的 `paths`),查询参数类型取 `<svc>.paths[...]['parameters']['query']`,请求体取 `ApiBody<...>`。
- 包根 `src/index.ts` 以 `export * as <svc> from './endpoints/<svc>'` 叠加导出:`import { acc } from '@minsheng/api-client'` → `acc.listWalletFlows(...)`。既有 `paths` / `components` / `operations`(网关)保持不变。
- 端点函数是**唯一的业务调用面**:一律经 `request()`,不自带传输、判码、重试、错误处理或第二套解包;信封在 `request()` 内解开,函数返回值就是 `Envelope.data`。唯一例外是流式通道 `streamAssistChat`(SSE 不能用 `request()` 的 JSON 信封),它直接用 `fetch` 读事件流,但鉴权、链路标识、base URL 与错误映射仍复用 `request.ts` 的同一套实现(见下文「类型工具与边界」第 3 条)。
- 端点模块不引查询库(design.md D5):查询键与四态封装在 `apps/pc/src/query/`,`api-client` 保持框架无关。

### 网关运维接口不含端点模块(详见 `src/endpoints/gateway/NOTE.md`)

网关契约的 2 个 operation(`gatewayHealth` / `gatewayRoutes`)是**运维接口**,不属于前端业务面,故 `src/endpoints/gateway/` 不建业务端点函数(导出数为 0),只留说明文件。理由逐条可查:

1. **契约自述**:`tags: [ops]`、`security: []`;`/gateway/**` 仅供内网健康探测与运维,对外入口 Nginx 不暴露该前缀,访问控制靠来源网段白名单(`gateway.ops.allowed-networks`),不靠前端鉴权。
2. **响应不是信封**:14 份业务契约的 200 响应是 `Envelope & { data?: X }`,gateway 的 200 响应**直接**是 `HealthResult` / `RouteListResult`;`ApiData` 取不到 `data`,硬套会逼出第二套解包分支。
3. **类型工具的作用域不含 gateway**:`ApiPathKey` 是 14 个业务服务 `paths` 的并集(`src/internal/api-types.ts` 注释明示「网关生成物不属于业务服务」),`ApiData<'/gateway/health', 'get'>` 连 `P extends ApiPathKey` 都不满足,编译期即报错。
4. **机械派生名不自然**:`GET /gateway/health` 会被派生成 `listHealth`(单值健康状态不是集合);要让名字可读需登记 `nameOverrides`,而派生器不为单组加特例(design.md D3)。
5. **前端业务面依赖为零**:需要时经唯一通道直接取用 `request<components['schemas']['HealthResult']>('/gateway/health')`;运控演示区原先临时取 `/gateway/routes`,任务 4.4 已换成 ACC 业务端点。

若将来运控台要正式展示 health / routes,按独立变更处理:先裁定是否把网关 2 个 operation 纳入 `ApiPathKey` 并登记 `nameOverrides`,再按端点模块约定补具名函数与表驱动用例,届时本例外失效。

## 命名规则与 `nameOverrides`

函数名由 `src/internal/naming.ts` 的 `deriveEndpointName` / `deriveEndpointNames` **机械派生**(design.md D3),不依赖 `operationId`(14 份业务契约的 195 个 operation 均未提供,给契约补 `operationId` 属另一件事):

| 方法 + 路径形态 | 派生规则 | 例 |
| --- | --- | --- |
| GET 集合(路径无 `{param}`) | `list*` | `GET /trade/orders` → `listOrders` |
| GET 单项(含 `{param}`) | `get*` | `GET /trade/orders/{orderId}` → `getOrders` |
| POST,末段命中 `ACTION_SEGMENTS` | 动作动词 + 资源段 | `POST /trade/orders/{orderId}/ship` → `shipOrders` |
| POST,未命中 | `create*` | `POST /emp/attendance/makeup` → `createAttendanceMakeup` |
| PUT / PATCH / DELETE | `update*` / `patch*` / `remove*` | `PUT /delivery/rider/online-status` → `updateRiderOnlineStatus` |

- 路径首段是服务前缀(acc / trade / …),派生时丢弃(端点已按服务命名空间导出);其余段转 PascalCase,`{param}` 段不进入函数名。
- POST 的动作段判别用**闭集** `ACTION_SEGMENTS`(47 个,如 `accept` / `assign` / `cancel` / `confirm` / `reject` / `ship` / `verify`)。契约新增的动作未被词表覆盖时落成 `create*`,属可接受兜底;派生器不为此加特例分支。
- 同名冲突只在**同一服务命名空间内**解决:同组按 (路径, 方法) 码点序排序,首个保留原名,其余依次追加 `2`、`3`…(后缀被占用则继续递增,结果确定);`acc.listMe` 与 `profile.listMe` 互不影响。
- `nameOverrides` 是唯一的人工入口:键为 `METHOD 空格 契约路径`(如 `'GET /acc/me'`),值为最终函数名。**当前为空表**。只在「派生结果语义不自然且评审同意」时登记少数(典型:单值 GET 被派生成 `list*`、动作词表未覆盖导致语义偏差),登记时须连带该服务的端点测试一起更新;改派生器或覆写表都要同步各服务的命名断言(见 `src/internal/endpoint-usage.test.ts`)。

## 类型工具与边界:`ApiData` / `ApiBody`

`src/internal/api-types.ts` 从生成物**机械推导**,不手写映射(design.md D4):

- `ApiData<Path, Method>`:取该 path/method 的 **200** 响应体内 `Envelope` 的 `data`;端点函数返回它,调用方不必再判 `code`。
- `ApiBody<Path, Method>`:取 requestBody 的 `application/json` 体;无 JSON 请求体时为 `never`。
- `ApiPathKey` 是 14 个业务服务 `paths` 的并集,**不含 gateway**。

三条必须知道的边界:

1. **只认 200 + `application/json`**:无 200 响应或无 JSON 请求体时结果为 `never`,误用在编译期暴露。
2. **202 与二进制由端点函数自行取类型**:`POST /aicore/ocr` 的成功响应是 **202**(`aicore.createOcr` 取 202 节点的 `Envelope.data`),`GET /acc/wallet/flows/export` 的 200 响应是 **xlsx**(`acc.listWalletFlowsExport` 取该 mime 的内容类型)。两者都沿用「从生成物对应节点取类型」的同一条推导,仍经 `request()`,不加第二套传输。
3. **SSE 流式通道已可用,但只覆盖 assist 对话**:`POST /assist/chat` 的 `text/event-stream` 由 `assist.streamAssistChat(body, { signal, onEvent })` 读取(`fetch` + `ReadableStream`,逐帧解析 `token` / `action` / `done` / `error` 与 `: keep-alive` 注释帧,`data` 跨 chunk 的半帧由解码器缓存);鉴权、`X-Request-Id`、base URL 直接复用 `request.ts` 的 `resolveAuthToken` / `newRequestId` / `resolveApiConfig`,不设第二套令牌来源;HTTP 401 调 `setSessionExpiredHandler` 注入的既有回调并抛 `kind: 'unauthenticated'`。`request()` 本身仍只解 JSON 信封;`GET /delivery/orders/{orderId}/rider-location` 的 `text/event-stream` 协商尚未实现,需要时按同一模式补一个流式导出。

## 幂等键口径

- **只有契约声明 `Idempotency-Key` 的端点**才接收 `idempotencyKey`(如 `trade.createOrders(body, { idempotencyKey })`、`acc.bindWallet(body, { idempotencyKey })`);未声明的写端点签名里没有该参数,传了编译不过。
- 键由意图层生成(`apps/pc/src/hooks/useIntentKey`,底层 `src/idempotency.ts`),端点模块只**原样透传**:不生成兜底键、不在重放时换新键——每次重试换新键等于把资金类操作写成两笔。
- 一个业务意图一个键;意图内容变化或成功 / 明确失败后轮换(口径见 `apps/docs/05-前端工程与代码约束.md` §7)。

## 用法

```ts
import { request, setAuthTokenProvider, type components } from '@minsheng/api-client'

// 应用启动时注入令牌来源(接 @minsheng/shared 的 auth,任务 3.x)
setAuthTokenProvider(() => authStore.getToken())

const health = await request<components['schemas']['HealthResult']>('/gateway/health')
```

- `src/request.ts`:统一请求函数 `request<T>()`、`ApiError` 结构化错误、鉴权头注入、
  链路标识与幂等键、超时与取消分类、包络拆封与业务码映射、令牌失效后的单飞换发。
- `src/transport/`:底层传输实现的唯一落点(当前 axios `1.21.0`,精确锁)。**axios 只允许出现在
  这一层**,ESLint 只对 `packages/api-client/src/transport/**` 豁免禁入规则,其余目录与页面照旧禁止。
- `src/state.ts`:与 UI 框架无关的 `RequestState<T>` 四态(loading / empty / error / forbidden)
  + 成功态 data,以及纯函数迁移。React 绑定与挂载属任务 3.3,本包不引入查询库。

## 传输层边界(什么在传输层,什么不在)

| 关注点 | 位置 | 说明 |
| --- | --- | --- |
| 发请求、超时、取消、响应体解析 | `src/transport/axios-client.ts` | 只做 HTTP;错误归一成 `TransportError` 的 `timeout` / `cancelled` / `network` 三类 |
| 信封解包、业务码映射、鉴权头、链路标识、幂等键、单飞换发 | `src/request.ts` | 页面可见语义都在这里,替换传输不改变它们 |
| 适配器注入 | `setTransportAdapter(adapter)` | 单测注入内存适配器;后续小程序适配器也从这里接入,不必引 axios |

超时与取消的分类依据 axios 的错误码:`ECONNABORTED` / `ETIMEDOUT` → `timeout`,
`ERR_CANCELED` → 「请求已取消」。**不要**在传输层自建定时器,否则两类语义会塌成一类。

## 联调通道开关(`VITE_MSW_ENABLED`,口径 E-16)

后端尚未实现的服务靠**浏览器层拦截**(MSW)按契约返回结构合法的响应(design.md D6);该能力只是开发工具,不进生产:

- **开关**:`apps/pc/.env.local` 写 `VITE_MSW_ENABLED=true` 才开启;未设置或写成其他值 = 关闭,请求照常直连网关。登记见 `docs/联调口径/env.md` E-16 与根 `.env.example`。
- **派生**:`apps/pc/vite.config.ts` 在 `command === 'serve' && VITE_MSW_ENABLED === 'true'` 时把构建期常量 `__MSW_ENABLED__` 定义为 `true`,其余情况是字面量 `false`;`apps/pc/src/main.tsx` 据此动态 `import()` 启动,未命中则走直连。
- **拦截点**:Service Worker(`apps/pc/public/mockServiceWorker.js`),不是传输层 adapter;handler 按服务组织在 `apps/pc/src/mocks/handlers/<svc>.ts`,未命中的请求 `onUnhandledRequest: 'bypass'`。契约形状的假数据只允许放 `apps/pc/src/mocks/**`,**禁止写进页面组件**(design.md D6 硬约束)。
- **四态验证**:浏览器控制台执行 `mswMock.scenario('empty' | 'error' | 'slow' | 'success')`;场景存 `localStorage['msw.scenario']`,刷新后仍生效(运行期开关,不是环境变量)。

**mock 不进生产构建的三重保证**(任务 5.3,已实测):

1. **构建期常量折叠**:`vite build` 时 `command !== 'serve'`,`__MSW_ENABLED__` 恒为字面量 `false`;即使构建机上误留 `VITE_MSW_ENABLED=true` 也一样。`main.tsx` 分支以 `import.meta.env.DEV` 打头,Rollup 把动态 `import()` 判成死分支,不生成 mocks chunk,生产产物 `msw` 痕迹为 0。
2. **`build.copyPublicDir: false`**:`public/` 目前只放 MSW 的 worker 脚本,整目录不进 `dist`。
3. **产物指纹自检**:插件 `minsheng:no-mock-in-build` 在 `closeBundle` 扫产物,命中 mock 指纹(如 `mockServiceWorker` / `mswMock`)即让构建失败,防止日后有人把 mock 引回页面。

## 联调前置条件(会话换发)

`POST /acc/auth/refresh` 的单次使用 + 轮换由**服务端**判定,前端只保证「并发只换发一次」
(模块级单飞)。联调时若换发恒 401,先查配置而不是改前端:

- `refresh` 依赖浏览器自动携带 HttpOnly Cookie(`Path=/api/v1/acc/auth`),
  请求必须带凭据——本包已对换发请求置 `withCredentials: true`;
- 服务端校验 `Origin` / `Referer` 属于 `acc.session.allowed-origins`,
  本地开发要把前端 origin(如 `http://localhost:5173`)加进该白名单,否则换发恒 401;
- 换发被拒时本包调用 `setSessionExpiredHandler` 注入的回调(应用层据此清理会话),
  原错误以 `kind: 'unauthenticated'` 上抛,不会循环重试。

## 环境变量

变量名以仓库根 `.env.example` 为准,不在本包另行发明:

- `VITE_API_BASE_URL`:接口统一入口,请求路径拼在其后。
- `VITE_API_TIMEOUT_MS`:单请求超时(毫秒),留空取 `DEFAULT_TIMEOUT_MS`(15000)。

## 脚本

- `pnpm --filter @minsheng/api-client gen:types`:按契约生成 14 份业务声明(`src/generated/<svc>.d.ts`)。
- `pnpm --filter @minsheng/api-client gen:gateway`:单独生成网关声明(`src/generated/gateway.d.ts`)。
- `pnpm --filter @minsheng/api-client typecheck`:本包独立类型检查。
- `node scripts/check-handwritten-api-types.mjs`(仓库根):**手写类型门禁**。以 15 份生成声明为唯一来源,检「与契约同名的字面量结构类型」与「同形复制 DTO」(成员名集合相同且成员数 ≥3);对生成类型的**别名 / 再导出**放行。扫描 `apps/pc/src`、`packages/shared/src`、`packages/ui/src`。exit 0 = 无命中;1 = 有命中或入库生成物不足 15 份。
- `node scripts/check-contract-drift.mjs --check`(仓库根):**契约漂移门禁**。把 15 份(14 业务 + gateway)重新生成到临时目录,与入库产物**逐字节**比较;契约改了而生成物没重生成、或产物缺失,均 exit 1。同一契约连续两次生成产物内容完全一致。
