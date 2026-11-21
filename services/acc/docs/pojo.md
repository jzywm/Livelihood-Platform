# 账户服务（ACC）POJO 分层与契约对照

> 版本：v1.1 · 2026-11-09 · 变更：`govern-acc-pojo`（v1.1 追加：物理位置口径修订，见第 0 节）
> 状态：**阶段一已落盘**（10 个类型已定义并带单测，尚未接线）；阶段二（引用改写）待开工。
> 唯一可手改源：`services/acc/docs/openapi.yaml`（v1.2.0）+ `services/_common/openapi.yaml`。
> 本文只定义「对象怎么分层、叫什么、和契约怎么对上」；表结构见 `er.md`，接口流程见 `design.md`。

## 0. 位置口径修订（v1.1）

本版把**物理位置**口径由「`controller`/`dto` + 包内散放」改为**顶层 `pojo/{bo,dto,entity,vo}`**。只改位置，不改判定：

| 对象位 | 旧物理位置（v1.0） | 新物理位置（v1.1） |
|---|---|---|
| T-in 传输入参 | `controller` 内嵌 / `controller/dto` | `pojo/dto`（入参 `*Body`、应用层入参 `*Request`） |
| T-out 对外响应 | `controller/dto` | `pojo/vo`（`*View`） |
| A 应用结果 | `application` / `application/port` | `pojo/bo`（`*Result` / `*Outcome` / `*Summary` / `*Item`） |
| E 实体（ORM 行载体） | `domain/model` | `pojo/entity` |
| 枚举与领域策略 | `domain/model` / `domain/service` | **不动**，留 `domain/` |

**保留不变**：第 1 节五对象位的语义、第 2 节 `record` / `class` 边界与例外登记表、第 3 节命名规则 **R1–R5**、第 4 节映射规则、第 5 节契约对照表全部继续有效——包名仍是结果而非判定依据，R1–R5 的机械校验口径一字不改。

**冲突处理**：第 1 节表格「包 / 位置」列保留 v1.0 写法作为历史口径，其物理位置以本节为准。「原路径 → 新路径」全量映射、执行步骤、验证与回滚见 `services/acc/docs/layout-migration.md`；两份冲突时**映射以该文档为准、命名以本文 R1–R5 为准**。

**本轮不执行迁移**：该文档为待审批方案，未移动任何 `.java`。

## 1. 判定口径：五个对象位

**对象位由「类型出现在哪个签名位置」决定，不由包名决定。** 包名是结果，不是依据。

| 位 | 包 / 位置 | 命名后缀 | 形态 | 允许出现的位置 | 禁止 |
|---|---|---|---|---|---|
| **C 公共模型** | `com.msz.common.{api,idempotency,evidence,web,idgen,redis,sharding}` | 无统一后缀 | `record` | 任意层的签名 | 反向依赖任何业务包 |
| **T-in 传输入参** | `controller` 内嵌（单接口专用）/ `controller/dto`（跨控制器复用） | `*Body` | `record` | `@RequestBody` 参数 | 被 `application` 直接接收 |
| **T-out 对外响应** | 同上 | `*View` | `record` | `Envelope<T>`、`PageResult<T>` 的 `T` | 是 `domain/model` 类型 |
| **A 应用结果** | `application` / `application/port` | `*Request` / `*Result` / `*Outcome` / `*Summary` / `*Item` | `record` | 控制器方法内部、Flow 之间 | 直接作为响应体（须登记例外） |
| **E 实体** | `domain/model` | 无后缀 `class`；状态与取值域用 `enum` | `class` | `repository` / `domain` / `application` | 任何响应声明位置 |

判定提示：同一个 `record` 若既被控制器当响应、又被 Flow 当入参，说明它只有一个位——按「最外层出现位置」归类，并在 §5 对照表写明。

## 2. `record` 与 `class` 的边界

- **`record`**：T-in、T-out、A、C 四位。
- **`class`**：数据库行载体（需要无参构造 + setter 供 ORM 映射）。
- **例外登记表**（未登记即违规）：

| 类型 | 为什么是例外 | 约束 |
|---|---|---|
| `_common/idempotency/IdempotencyRecord` | `record` 作 MyBatis 行载体：`IdempotencyRecordMapper.selectByKey` 用构造器映射 | 只读承载；`pending()` / `completed()` 是唯一构造入口；不得加 setter 语义 |

> 本例外与 `add-backend-object-layering` design D2「ORM 实体用 class」冲突，已登记为其例外表首条（见该变更 design D2 回写）。

## 3. 命名规则 R1–R5 与校验方式

| 编号 | 规则 | 可机械执行的校验 |
|---|---|---|
| **R1** | 入参统一 `*Body`；与契约 `*Request` 的差异必须在 §5 登记，不得默认放过 | 扫描全部 `@RequestBody` 参数类型，后缀 ≠ `Body` 即报；§5 存在「未登记差异」行即失败 |
| **R2** | 响应统一 `*View`；同一契约 schema 只允许一个 `*View` | 扫描 `Envelope<T>` / `PageResult<T>` 的 `T`，后缀 ≠ `View` 即报；同一 schema 映射到多个类型即失败 |
| **R3** | 应用结果用 `*Result` / `*Outcome` / `*Summary` / `*Item`，且不得与契约 schema 同名 | 应用层简单类名与契约 schema 名集合求交，非空即失败 |
| **R4** | 每个 T-in / T-out 类型 javadoc 首行写 `openapi <SchemaName>。`；无契约者必须标「无契约」 | 源码扫描：T-in / T-out 类型无锚点且未标「无契约」即失败 |
| **R5** | 同一简单类名在 `acc` 内唯一 | 扫描全部类型 `getSimpleName()` 去重，重复即失败 |

**锚点载体选「javadoc 锚点 + 本文对照表」而非注解**：两个 pom 均无 swagger-annotations，新增依赖需评审；对照表本身可被测试读取，且字段级断言已由 `ContractTest` 承担。

## 4. 映射规则

| 场景 | 用哪种 | 正例 |
|---|---|---|
| 单一实体 → 单一视图，无口径参数 | 静态工厂 `*View.of(...)` | `WalletFlowView.of(flow)`、`BindingView.of(binding, maskingPolicy)` |
| 需要口径参数或跨类型组装 | `*ViewMapper`（`final class` + 构造注入 + 单一 `toView(...)`） | `SessionViewMapper` |
| 应用结果 → 视图 | 静态工厂，不得在控制器内逐字段 `new` | `WalletSummaryView.of(summary)`、`RealnameStatusView.of(record, maskingPolicy)` |

**禁止**：控制器方法体内逐字段构造响应类型；视图里出现应用层内部字段（如 `ReconcileResult.alertCode`）。

## 5. 契约 ↔ Java 对照表

### 5.1 对象 schema（22 个）

| # | 契约 schema | 接口 | Java 类型 | 位 | 判定 |
|---|---|---|---|---|---|
| 1 | `RegisterRequest` | POST /acc/register | `RealnameController.RegisterBody` | T-in | △ R1 已登记（Request ↔ Body） |
| 2 | `RegisterResult` | 同上响应 | `RealnameController.RegisterView` | T-out | △ R2（Result ↔ View）已登记 |
| 3 | `RealnameStatusResult` | GET /acc/realname/status；internal getRealname | `controller/dto/RealnameStatusView`（前端与 internal 共用） | T-out | ✔ P4 已处置：三份收敛为一份（2.3/2.7） |
| 4 | `NfcRealnameRequest` | POST /acc/realname/nfc | `NfcBody` | T-in | △ R1 已登记 |
| 5 | `NfcRealnameResult` | 同上响应 | `NfcResultView` | T-out | ✔ `RealNameLevel.BASE.name()`（2.4） |
| 6 | `CaptchaChallenge` | GET /acc/captcha | `CaptchaChallengeView` | T-out | ✔（可选字段 `backgroundImage` / `sliderImage` 未输出，允许） |
| 7 | `CaptchaVerifyRequest` | POST /acc/captcha/verify | `CaptchaVerifyBody` | T-in | △ R1 已登记 |
| 8 | `CaptchaVerifyResult` | 同上响应 | `CaptchaVerifyView` **+** `application/port/CaptchaVerificationResult` | T-out + A | △ P2 已处置：端口类型改名 `CaptchaVerificationResult`（1.13；满足 `*Result` 后缀且 ≠ 契约名）；2.16 改工厂待做 |
| 9 | `Account` | GET /acc/me；internal getAccount | `controller/dto/AccountView` **+** 实体 `domain/model/AccountEntity` | T-out + E | ✔ P2 已处置：实体改名 `AccountEntity`（1.12），契约名不动 |
| 10 | `WalletFlow` | GET /acc/wallet/flows；internal recordFlow | `controller/dto/WalletFlowView` | T-out | ✔ |
| 11 | `WalletFlowPage` | GET /acc/wallet/flows | `PageResult<WalletFlowView>` | T-out | ✔ 由公共泛型承担 |
| 12 | `WalletSummary` | GET /acc/wallet/summary | `application/WalletSummary` **+** 新增 `controller/dto/WalletSummaryView` | A + T-out | ✘ P5 已定义视图（阶段一 1.2），待 2.1 接线 |
| 13 | `BindRequest` | POST /acc/wallet/bind、PUT /acc/wallet/bindings/{id} | `BindingController.BindBody` | T-in | △ R1 已登记 |
| 14 | `Binding` | bind / replace / bindings | `controller/dto/BindingView` | T-out | ✔ |
| 15 | `FundsAuditFlow` | GET /acc/funds/audit | `controller/dto/FundsAuditFlowView` | T-out | △ 映射未集中（2.12） |
| 16 | `FundsAuditFlowPage` | 同上 | `PageResult<FundsAuditFlowView>` | T-out | ✔ |
| 17 | `ReconcileRequest` | POST /acc/funds/reconcile | `FundsController.ReconcileBody` | T-in | △ R1 已登记 |
| 18 | `ReconcileResult` | 同上响应 | `FundsController.ReconcileView` **+** `application/ReconcileResult` | T-out + A | ✘ P2：撞名（契约名 ↔ 应用结果）。阶段二 2.13 只做工厂化，撞名按 R3 判定为「应用结果不得与契约同名」待处置 |
| 19 | `AccountCloseRequest` | POST /acc/account/close | `AccountController.CloseBody` | T-in | △ R1 已登记 |
| 20 | `LoginRequest` | POST /acc/auth/login | `AuthController.LoginRequest` | T-in | ✔ 名一致（缺锚点，2.19） |
| 21 | `SessionView` | login / refresh | `controller/dto/SessionView` | T-out | ✔ 名一致（基准） |
| 22 | `LogoutResult` | POST /acc/auth/logout | `AuthController.LogoutResult` | T-out | ✔ 名一致（缺锚点，2.19） |

### 5.2 枚举（9 个命名 + 4 个匿名）

| 契约枚举 | Java 落点 | 判定 |
|---|---|---|
| `Role` | `domain/model/Role` | ✔ 阶段一 1.4 已建；`ControllerSupport.ROLES` 待 2.6/2.17 删除 |
| `RealNameStatus` | `domain/model/RealNameStatus` | ✔ 既有 |
| `WalletStatus` | `domain/model/WalletStatus` | ✔ 阶段一 1.5 已建 |
| `FlowType` | `domain/model/FlowType` | ✔ 阶段一 1.6 已建；`ControllerSupport.FLOW_TYPES` 待删 |
| `FlowDirection` | `domain/model/FlowDirection` | ✔ 阶段一 1.7 已建；`ControllerSupport.DIRECTIONS` 待删 |
| `FlowStatus` | `domain/model/FlowStatus` | ✔ 阶段一 1.8 已建 |
| `Channel` | `domain/model/Channel` | ✔ 阶段一 1.9 已建；`ControllerSupport.CHANNELS` 待删 |
| `BindingStatus` | `domain/model/BindingStatus` | ✔ 既有 |
| `CaptchaType` | `domain/model/CaptchaType` | ✔ 阶段一 1.10 已建 |
| *匿名* `ReconcileResult.status` | `domain/model/ReconcileStatus` | ✔ 既有（契约未命名 schema） |
| *匿名* `NfcRealnameResult.realNameLevel` | `domain/model/RealNameLevel` | ✔ 既有 |
| *匿名* `FundsAuditFlow.reconcileStatus` | `domain/model/ReconcileMatchStatus` | ✔ 阶段一 1.11 已建（名称经评审确认） |
| *匿名* `SessionView.tokenType` | `SessionView.BEARER` 常量 | ✔ 固定常量，不建枚举 |

### 5.3 无契约的 Java 传输类型

| Java 类型 | 位置 | 处置 |
|---|---|---|
| `InternalController.RecordFlowBody` | POST /acc/internal/flows | 契约 `x-external-interfaces` 未收录该接口；保留并标「无契约」（2.9），补契约另立变更 |
| `BindingController.UnbindView` | DELETE /acc/wallet/bindings/{id} | 契约仅内联 `{bindingId, status}`，无命名 schema；标「无契约」 |
| `AccountController.CloseView` | POST /acc/account/close | 同上，锚点现仅标路径（2.19 改为标 schema 或「无契约」） |
| `RealnameController.CallbackBody` | POST /acc/realname/callback | 契约声明 6 字段，实现要求 8 个（缺 `timestamp` / `nonce`）；**契约缺陷**，补契约另立变更 |
| `RealnameController.CallbackView` | 同上响应 | 契约 200 响应只声明 `Envelope`，`data` 未结构化；标「无契约」 |

## 6. 未对齐项与承接任务

| 编号 | 问题 | 证据 | 承接 |
|---|---|---|---|
| P1 | 入参命名分裂：8 个 `*Body` + 1 个 `*Request`（共 9 个内嵌） | `RealnameController.java:140`、`AuthController.java:49` | §5.1 逐行登记（R1） |
| P2 | 撞名三组 | §5.1 第 8/9/18 行 | 1.12、1.13、2.16、2.18 |
| P3 | 契约枚举实现侧无唯一落点（4 个 `Set<String>` + 字符串字面量） | `ControllerSupport.java:24-28`、`RealnameController.java:100` | 阶段一 1.4–1.11 已建枚举；2.4/2.6/2.17 接线 |
| P4 | 一个 schema 三个实现类型；internal 三接口无契约；回调契约缺 2 字段 | `openapi.yaml:787`；`InternalController.java:32` | 2.3/2.7；§5.3 登记 |
| P5 | 应用结果缺视图层 | `WalletController.java:72` | 1.2 已建视图，2.1 接线 |
| P6 | 控制器逐字段构造响应（11 处） | §5.1、`AccountController.java:56-61`、`FundsController.java:66-71` | 2.2–2.16 |

## 7. 同步口径

1. `openapi.yaml` 变更时**同一变更内**更新 §5；本文 diff 必须与契约 diff 同 PR。
2. 新增 T-in / T-out 类型必须同时出现于 §5.1，并带 `openapi <Schema>` 锚点。
3. 新增枚举值必须先改契约 §5.2，再改 Java 枚举；`ContractEnumTest` 会因数量不符失败。
4. 本文是 13 个未动工服务的照抄样板；`gateway` 是接入层特例，不持有业务对象，只受「不得携带实体字段」一条约束。
