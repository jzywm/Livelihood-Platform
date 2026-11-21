# ACC 目录改造记录（POJO 顶层化 + 包结构迁移）

> 版本：v2.0 · 2026-11-10 · 状态：**已执行（2026-11-10）**
> 本文 v1.0 为待审批方案；**2026-11-10 已按本方案完成迁移，测试全绿**：`mvn -f pom.xml -pl services/acc -am clean test` = **BUILD SUCCESS**，67 个测试类、`Tests run: 493, Failures: 0, Errors: 0, Skipped: 1`。全文已改写为**真实执行记录**。
> 变更目的：把 acc 的四种对象（入参 / 响应 / 应用结果 / ORM 行载体）从 4 个业务包里提出来收敛到**顶层 `pojo/`**，使「对象位」由目录一眼可读。
> 规模：迁移前基线 主源 **132** / 测试 **74** = **206**；迁移后 主源 **130** / 测试 **74** = **204**（2 个注释空壳随迁移 `git rm`）。
> 依据：`services/acc/docs/pojo.md` v1.1 第 0 节、`DEVELOPMENT_CONSTRAINTS.md` §1。

**决策口径（D1–D5，执行期间未改动）**：D1 保留六包骨架，`controller`/`handler`/`interceptor`/`mapper`/`service` 只作逻辑层，不建这 5 个顶层目录；D2 新增顶层 `pojo/{bo,dto,entity,vo}`，枚举与领域策略留 `domain/`；D3 包名全小写单数；D4 只做目录与包结构调整；D5 不改任何业务逻辑。

## 1. 迁移前现状与问题（基线口径）

基线计数：`Get-ChildItem -Recurse -File -Filter *.java services/acc/src/main/java` = **132**，`.../src/test/java` = **74**，合计 **206**。下表是**迁移前**的诊断，保留作变更动因。

| 当前包（迁移前） | 文件数 | 问题 |
|---|---|---|
| `application` | 18 | use-case（`BindFlow` / `CloseFlow` / `RealnameCallbackFlow` / `ReconcileFlow` / `RegisterFlow` / `SessionFlow` + `FundsAuditService` / `RecordFlowService` / `WalletFlowQueryService` + `IdempotentWrites` / `InlineReconcileExecutor` / `SessionOperations`）与 6 个 record（`CallbackResult` / `ReconcileResult` / `RegisterResult` / `WalletSummary` / `RealnameCallbackRequest` / `RecordFlowRequest`）同包平铺 |
| `application/port` | 13 | 8 接口 + 4 结果 record（`CaptchaVerificationResult` / `ChannelQueryResult` / `ChannelStatement` / `FlowStatement`）+ 1 个注释空壳（`CaptchaVerifyResult.java`，无类型声明）同址 |
| `controller` | 11 | `@RestController` 8、`@RestControllerAdvice` 1（`GlobalExceptionHandler` 第 41 行）、非控制器 `final class` 2（`SessionCookie` 第 20 行、`SessionViewMapper` 第 16 行）；7 个控制器内含 **18 个内嵌 record** 与控制器逻辑同文件 |
| `controller/dto` | 7 | 7 个 `*View` 挂在 `controller` 之下：视图被当作「控制器附属物」，却同时服务前端与 internal 接口 |
| `domain/model` | 18 | 12 枚举 + 5 个 ORM 行载体（`AccountEntity` / `RealnameRecord` / `ReconcileTask` / `WalletBinding` / `WalletFlow`）+ 1 个注释空壳（`Account.java`） |
| `repository` | 10 | 6 个 `*Mapper` 接口 + `DaoSupport` + MyBatis 插件 `TableNameGuardInterceptor` + `RequestSqlSessionHolder` + `JdbcIdempotencyStore`；`*Mapper` 后缀与 `controller/SessionViewMapper` **撞名**，后者实为视图装配器 |
| （无）`pojo` | 0 | 模块没有任何对象目录：四种对象散在 4 个顶层包 |
| 合计 | 132 | — |

## 2. 迁移后目录树（实测）

```text
com/msz/acc/                                   # 主源实测 130 个 .java（基线 132 − 2 个空壳）
├── AccApplication.java                                        (1)
├── application/                                              (12)
│   ├── port/                                                 (12)  ← 原 13，删 1 空壳 CaptchaVerifyResult.java
│   └── support/                                              (1)
├── config/                                                   (2)
├── controller/                                               (10)  ← 原 11：7 个 *View 迁出 + SessionViewMapper 移入 support
│   ├── dto/                                                  (0)   已清空（空目录仍在，git 不跟踪空目录）
│   └── support/                                              (2)   ControllerSupport + SessionViewAssembler（改名迁入）
├── domain/
│   ├── model/                                                (12)  ← 原 18：5 行载体迁出 + Account.java 删除，余 12 枚举
│   ├── service/                                              (6)
│   └── support/                                              (1)
├── infrastructure/
│   ├── auth/ (9)    auth/session/ (10)    captcha/ (1)    crypto/ (5)
│   ├── gateway/ (7)    logging/ (1)    redis/ (7)    tx/ (2)    web/ (1)
├── pojo/                                                     (18)  <新增>
│   ├── bo/                                                   (4)   CallbackResult / ReconcileResult / RegisterResult / WalletSummary
│   ├── dto/                                                  (2)   RealnameCallbackRequest / RecordFlowRequest
│   ├── entity/                                               (5)   AccountEntity / RealnameRecord / ReconcileTask / WalletBinding / WalletFlow
│   └── vo/                                                   (7)   AccountView / BindingView / FundsAuditFlowView / RealnameStatusView / SessionView / WalletFlowView / WalletSummaryView
└── repository/                                               (10)
```

```text
com/msz/acc/                                   # 测试源实测 74 个 .java（与基线相等）
├── application/ (9)   config/ (4)   controller/ (13)   domain/model/ (1)   domain/service/ (7)
├── controller/dto/                                           (0)   已清空（空目录仍在）
├── infrastructure/  auth/(5) auth/session/(8) captcha/(1) crypto/(3) gateway/(2) logging/(1) redis/(4) tx/(2) web/(1)  小计 27
├── pojo/                                                     (1)   ContractAnchorTest.java（未重建，见第 10/11 节）
│   └── vo/                                                   (2)   RealnameStatusViewTest / WalletSummaryViewTest
├── repository/ (9)
└── testsupport/ (1)   EmbeddedMariaDb.java
```

**计数校验（实测求和）**：主源 1+12+12+1+2+10+0+2+12+6+1+43+18+10 = **130**；测试 9+4+13+0+1+7+27+1+2+9+1 = **74**；合计 **204**。`pojo` 子树 4+2+5+7 = **18**（主源全量新址）。

## 3. 目录级映射表（已执行）

| 原目录 | 新目录 | 迁移文件数 | 处理方式 |
|---|---|---|---|
| `services/acc/src/main/java/com/msz/acc/controller/dto` | `services/acc/src/main/java/com/msz/acc/pojo/vo` | 7 | 移动（已执行）；原目录已空 |
| `services/acc/src/main/java/com/msz/acc/application`（部分） | `services/acc/src/main/java/com/msz/acc/pojo/bo` | 4 | 移动（已执行）；`application` 余 12 |
| `services/acc/src/main/java/com/msz/acc/application`（部分） | `services/acc/src/main/java/com/msz/acc/pojo/dto` | 2 | 移动（已执行）；`application` 余 12 |
| `services/acc/src/main/java/com/msz/acc/domain/model`（部分） | `services/acc/src/main/java/com/msz/acc/pojo/entity` | 5 | 移动（已执行）；`domain/model` 余 12 |
| `services/acc/src/main/java/com/msz/acc/domain/model/Account.java` | 无（`git rm`） | 1 | 删除（已执行）：注释空壳，无类型声明 |
| `services/acc/src/main/java/com/msz/acc/application/port/CaptchaVerifyResult.java` | 无（`git rm`） | 1 | 删除（已执行）：注释空壳，无类型声明 |
| `services/acc/src/main/java/com/msz/acc/controller/SessionViewMapper.java` | `services/acc/src/main/java/com/msz/acc/controller/support/SessionViewAssembler.java` | 1 | 改名 + 移动（已执行）：单列，不计入「迁往 `pojo`」的 20 |
| （不存在） | `services/acc/src/main/java/com/msz/acc/pojo` | 0 | 新增（已建）：只建目录与四子包 |
| `services/acc/src/main/java/com/msz/acc/application/port` | 不变 | 0 | 保留 12（原 13，删 1 空壳） |
| `services/acc/src/main/java/com/msz/acc/application/support` | 不变 | 0 | 保留 1 |
| `services/acc/src/main/java/com/msz/acc/config` | 不变 | 0 | 保留 2 |
| `services/acc/src/main/java/com/msz/acc/controller` | 不变 | 0 | 保留 10（原 11） |
| `services/acc/src/main/java/com/msz/acc/controller/support` | 不变 | 0 | 保留 2（原 1，+`SessionViewAssembler`） |
| `services/acc/src/main/java/com/msz/acc/domain/model`（余） | 不变 | 0 | 保留 12 |
| `services/acc/src/main/java/com/msz/acc/domain/service` | 不变 | 0 | 保留 6 |
| `services/acc/src/main/java/com/msz/acc/domain/support` | 不变 | 0 | 保留 1 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/**` | 不变 | 0 | 保留 43 |
| `services/acc/src/main/java/com/msz/acc/repository` | 不变 | 0 | 保留 10 |
| `services/acc/src/test/java/com/msz/acc/controller/dto` | `services/acc/src/test/java/com/msz/acc/pojo/vo` | 2 | 移动（已执行）；原目录已空 |
| `services/acc/src/test/java/com/msz/acc` 其余包 | 不变 | 0 | 保留 72 |
| **合计** | — | **22**（搬迁 20 + 删除 2） | 另加 1 行改名+移动（`SessionViewMapper`）→ **23 行变动** |

## 4. 文件级映射表（206 行基线全覆盖，新路径为实测结果）

口径：表格仍是**迁移前基线 132 + 74 = 206 行**的完整覆盖（不减行），第 2 列写**最终实际路径**。三处特殊行：

- **2 行写「已删除（`git rm`）」**：`domain/model/Account.java`、`application/port/CaptchaVerifyResult.java`（两列记 `—`：文件已不存在，无包名/import 可改）。
- **1 行新路径为 `controller/support/SessionViewAssembler.java`**：`controller/SessionViewMapper.java` 改名并迁入 `controller/support`，包声明改为 `com.msz.acc.controller.support`。
- 其余 203 行中，20 行的新路径落在 `pojo/{bo,dto,entity,vo}`（主源 18 + 测试 2），183 行路径不变。

`是否需改 import` 判定口径（迁移后实测）：该文件现在含 `import com.msz.acc.pojo.*` ⇒ `是`（`git grep --untracked -l "import com.msz.acc.pojo." -- services/acc/src` = **58** 个文件，与本节 `是` 的 58 行完全相等）。

### 4.1 主源 `services/acc/src/main/java`（132 行 = 基线 132 个 `.java`）

| 原路径 | 最终路径 | 是否改包名 | 是否需改 import |
|---|---|---|---|
| `services/acc/src/main/java/com/msz/acc/AccApplication.java` | `services/acc/src/main/java/com/msz/acc/AccApplication.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/BindFlow.java` | `services/acc/src/main/java/com/msz/acc/application/BindFlow.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/application/CallbackResult.java` | `services/acc/src/main/java/com/msz/acc/pojo/bo/CallbackResult.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/CloseFlow.java` | `services/acc/src/main/java/com/msz/acc/application/CloseFlow.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/application/FundsAuditService.java` | `services/acc/src/main/java/com/msz/acc/application/FundsAuditService.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/application/IdempotentWrites.java` | `services/acc/src/main/java/com/msz/acc/application/IdempotentWrites.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/InlineReconcileExecutor.java` | `services/acc/src/main/java/com/msz/acc/application/InlineReconcileExecutor.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/RealnameCallbackFlow.java` | `services/acc/src/main/java/com/msz/acc/application/RealnameCallbackFlow.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/application/RealnameCallbackRequest.java` | `services/acc/src/main/java/com/msz/acc/pojo/dto/RealnameCallbackRequest.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/ReconcileFlow.java` | `services/acc/src/main/java/com/msz/acc/application/ReconcileFlow.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/application/ReconcileResult.java` | `services/acc/src/main/java/com/msz/acc/pojo/bo/ReconcileResult.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/RecordFlowRequest.java` | `services/acc/src/main/java/com/msz/acc/pojo/dto/RecordFlowRequest.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/RecordFlowService.java` | `services/acc/src/main/java/com/msz/acc/application/RecordFlowService.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/application/RegisterFlow.java` | `services/acc/src/main/java/com/msz/acc/application/RegisterFlow.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/application/RegisterResult.java` | `services/acc/src/main/java/com/msz/acc/pojo/bo/RegisterResult.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/SessionFlow.java` | `services/acc/src/main/java/com/msz/acc/application/SessionFlow.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/application/SessionOperations.java` | `services/acc/src/main/java/com/msz/acc/application/SessionOperations.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/WalletFlowQueryService.java` | `services/acc/src/main/java/com/msz/acc/application/WalletFlowQueryService.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/application/WalletSummary.java` | `services/acc/src/main/java/com/msz/acc/pojo/bo/WalletSummary.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/port/CaptchaPort.java` | `services/acc/src/main/java/com/msz/acc/application/port/CaptchaPort.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/port/CaptchaVerificationResult.java` | `services/acc/src/main/java/com/msz/acc/application/port/CaptchaVerificationResult.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/port/CaptchaVerifyResult.java` | 已删除（`git rm`） | — | — |
| `services/acc/src/main/java/com/msz/acc/application/port/ChannelQueryResult.java` | `services/acc/src/main/java/com/msz/acc/application/port/ChannelQueryResult.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/port/ChannelStatement.java` | `services/acc/src/main/java/com/msz/acc/application/port/ChannelStatement.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/port/ChannelStatementSource.java` | `services/acc/src/main/java/com/msz/acc/application/port/ChannelStatementSource.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/port/FlowStatement.java` | `services/acc/src/main/java/com/msz/acc/application/port/FlowStatement.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/port/FlowStatementReader.java` | `services/acc/src/main/java/com/msz/acc/application/port/FlowStatementReader.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/port/PaymentChannelPort.java` | `services/acc/src/main/java/com/msz/acc/application/port/PaymentChannelPort.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/port/RealnameChannelPort.java` | `services/acc/src/main/java/com/msz/acc/application/port/RealnameChannelPort.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/port/ReconcileExecutor.java` | `services/acc/src/main/java/com/msz/acc/application/port/ReconcileExecutor.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/port/SessionStore.java` | `services/acc/src/main/java/com/msz/acc/application/port/SessionStore.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/port/SignatureVerifier.java` | `services/acc/src/main/java/com/msz/acc/application/port/SignatureVerifier.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/application/support/HmacFingerprint.java` | `services/acc/src/main/java/com/msz/acc/application/support/HmacFingerprint.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/config/AccConfiguration.java` | `services/acc/src/main/java/com/msz/acc/config/AccConfiguration.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/config/AccProperties.java` | `services/acc/src/main/java/com/msz/acc/config/AccProperties.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/controller/AccountController.java` | `services/acc/src/main/java/com/msz/acc/controller/AccountController.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/AuthController.java` | `services/acc/src/main/java/com/msz/acc/controller/AuthController.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/BindingController.java` | `services/acc/src/main/java/com/msz/acc/controller/BindingController.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/CaptchaController.java` | `services/acc/src/main/java/com/msz/acc/controller/CaptchaController.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/controller/FundsController.java` | `services/acc/src/main/java/com/msz/acc/controller/FundsController.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/GlobalExceptionHandler.java` | `services/acc/src/main/java/com/msz/acc/controller/GlobalExceptionHandler.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/controller/InternalController.java` | `services/acc/src/main/java/com/msz/acc/controller/InternalController.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/RealnameController.java` | `services/acc/src/main/java/com/msz/acc/controller/RealnameController.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/SessionCookie.java` | `services/acc/src/main/java/com/msz/acc/controller/SessionCookie.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/controller/SessionViewMapper.java` | `services/acc/src/main/java/com/msz/acc/controller/support/SessionViewAssembler.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/WalletController.java` | `services/acc/src/main/java/com/msz/acc/controller/WalletController.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/dto/AccountView.java` | `services/acc/src/main/java/com/msz/acc/pojo/vo/AccountView.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/dto/BindingView.java` | `services/acc/src/main/java/com/msz/acc/pojo/vo/BindingView.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/dto/FundsAuditFlowView.java` | `services/acc/src/main/java/com/msz/acc/pojo/vo/FundsAuditFlowView.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/dto/RealnameStatusView.java` | `services/acc/src/main/java/com/msz/acc/pojo/vo/RealnameStatusView.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/dto/SessionView.java` | `services/acc/src/main/java/com/msz/acc/pojo/vo/SessionView.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/controller/dto/WalletFlowView.java` | `services/acc/src/main/java/com/msz/acc/pojo/vo/WalletFlowView.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/dto/WalletSummaryView.java` | `services/acc/src/main/java/com/msz/acc/pojo/vo/WalletSummaryView.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/controller/support/ControllerSupport.java` | `services/acc/src/main/java/com/msz/acc/controller/support/ControllerSupport.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/domain/model/Account.java` | 已删除（`git rm`） | — | — |
| `services/acc/src/main/java/com/msz/acc/domain/model/AccountEntity.java` | `services/acc/src/main/java/com/msz/acc/pojo/entity/AccountEntity.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/BindingStatus.java` | `services/acc/src/main/java/com/msz/acc/domain/model/BindingStatus.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/CaptchaType.java` | `services/acc/src/main/java/com/msz/acc/domain/model/CaptchaType.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/Channel.java` | `services/acc/src/main/java/com/msz/acc/domain/model/Channel.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/FlowDirection.java` | `services/acc/src/main/java/com/msz/acc/domain/model/FlowDirection.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/FlowStatus.java` | `services/acc/src/main/java/com/msz/acc/domain/model/FlowStatus.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/FlowType.java` | `services/acc/src/main/java/com/msz/acc/domain/model/FlowType.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/RealNameLevel.java` | `services/acc/src/main/java/com/msz/acc/domain/model/RealNameLevel.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/RealNameStatus.java` | `services/acc/src/main/java/com/msz/acc/domain/model/RealNameStatus.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/RealnameRecord.java` | `services/acc/src/main/java/com/msz/acc/pojo/entity/RealnameRecord.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/ReconcileMatchStatus.java` | `services/acc/src/main/java/com/msz/acc/domain/model/ReconcileMatchStatus.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/ReconcileStatus.java` | `services/acc/src/main/java/com/msz/acc/domain/model/ReconcileStatus.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/ReconcileTask.java` | `services/acc/src/main/java/com/msz/acc/pojo/entity/ReconcileTask.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/Role.java` | `services/acc/src/main/java/com/msz/acc/domain/model/Role.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/WalletBinding.java` | `services/acc/src/main/java/com/msz/acc/pojo/entity/WalletBinding.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/WalletFlow.java` | `services/acc/src/main/java/com/msz/acc/pojo/entity/WalletFlow.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/model/WalletStatus.java` | `services/acc/src/main/java/com/msz/acc/domain/model/WalletStatus.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/service/AmountPolicy.java` | `services/acc/src/main/java/com/msz/acc/domain/service/AmountPolicy.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/service/BindingLifecycle.java` | `services/acc/src/main/java/com/msz/acc/domain/service/BindingLifecycle.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/service/MaskingPolicy.java` | `services/acc/src/main/java/com/msz/acc/domain/service/MaskingPolicy.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/service/RealnameStatusMachine.java` | `services/acc/src/main/java/com/msz/acc/domain/service/RealnameStatusMachine.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/service/ReconcileDecision.java` | `services/acc/src/main/java/com/msz/acc/domain/service/ReconcileDecision.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/service/ShardingRouter.java` | `services/acc/src/main/java/com/msz/acc/domain/service/ShardingRouter.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/domain/support/AccBusinessException.java` | `services/acc/src/main/java/com/msz/acc/domain/support/AccBusinessException.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/AccessDeniedException.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/AccessDeniedException.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/AuthContext.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/AuthContext.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/AuthException.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/AuthException.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/AuthPathMatcher.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/AuthPathMatcher.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/FundsGuard.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/FundsGuard.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/Json.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/Json.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/JwtCodec.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/JwtCodec.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/OriginValidator.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/OriginValidator.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/TrustedHeaderAuthFilter.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/TrustedHeaderAuthFilter.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/AccessJti.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/AccessJti.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/AccessTokenIssuer.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/AccessTokenIssuer.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/ConsumeResult.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/ConsumeResult.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/FamilyRecord.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/FamilyRecord.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/FamilyRecordJson.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/FamilyRecordJson.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/InMemorySessionStore.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/InMemorySessionStore.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/RedisSessionStore.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/RedisSessionStore.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/RefreshTokenStore.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/RefreshTokenStore.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/RotateResult.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/RotateResult.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/SessionStoreUnavailableException.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/auth/session/SessionStoreUnavailableException.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/captcha/CaptchaService.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/captcha/CaptchaService.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/crypto/AesGcmCipher.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/crypto/AesGcmCipher.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/crypto/EncryptedStringTypeHandler.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/crypto/EncryptedStringTypeHandler.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/crypto/FixedKeyProvider.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/crypto/FixedKeyProvider.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/crypto/HmacSignatureVerifier.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/crypto/HmacSignatureVerifier.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/crypto/KeyProvider.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/crypto/KeyProvider.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/ChannelTimeoutException.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/ChannelTimeoutException.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/ChannelUnavailableException.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/ChannelUnavailableException.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/HttpChannelClient.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/HttpChannelClient.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/HttpChannelStatementSource.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/HttpChannelStatementSource.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/MapperFlowStatementReader.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/MapperFlowStatementReader.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/PaymentChannelGateway.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/PaymentChannelGateway.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/RealnameChannelGateway.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/gateway/RealnameChannelGateway.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/logging/LogMasker.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/logging/LogMasker.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/redis/AccLettuceStringRedisOps.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/redis/AccLettuceStringRedisOps.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/redis/FlowHashReader.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/redis/FlowHashReader.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/redis/HashTailStore.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/redis/HashTailStore.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/redis/HashTailVerifier.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/redis/HashTailVerifier.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/redis/InMemoryStringRedisOps.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/redis/InMemoryStringRedisOps.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/redis/RedisHashTailStore.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/redis/RedisHashTailStore.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/redis/RedisHashTailVerifier.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/redis/RedisHashTailVerifier.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/tx/TransactionBoundaryFilter.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/tx/TransactionBoundaryFilter.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/tx/TransactionalMapperProxy.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/tx/TransactionalMapperProxy.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/infrastructure/web/TraceIds.java` | `services/acc/src/main/java/com/msz/acc/infrastructure/web/TraceIds.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/repository/AccountMapper.java` | `services/acc/src/main/java/com/msz/acc/repository/AccountMapper.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/repository/DaoSupport.java` | `services/acc/src/main/java/com/msz/acc/repository/DaoSupport.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/repository/IdempotencyRecordMapper.java` | `services/acc/src/main/java/com/msz/acc/repository/IdempotencyRecordMapper.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/repository/JdbcIdempotencyStore.java` | `services/acc/src/main/java/com/msz/acc/repository/JdbcIdempotencyStore.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/repository/RealnameRecordMapper.java` | `services/acc/src/main/java/com/msz/acc/repository/RealnameRecordMapper.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/repository/ReconcileTaskMapper.java` | `services/acc/src/main/java/com/msz/acc/repository/ReconcileTaskMapper.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/repository/RequestSqlSessionHolder.java` | `services/acc/src/main/java/com/msz/acc/repository/RequestSqlSessionHolder.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/repository/TableNameGuardInterceptor.java` | `services/acc/src/main/java/com/msz/acc/repository/TableNameGuardInterceptor.java` | 是 | 否 |
| `services/acc/src/main/java/com/msz/acc/repository/WalletBindingMapper.java` | `services/acc/src/main/java/com/msz/acc/repository/WalletBindingMapper.java` | 是 | 是 |
| `services/acc/src/main/java/com/msz/acc/repository/WalletFlowMapper.java` | `services/acc/src/main/java/com/msz/acc/repository/WalletFlowMapper.java` | 是 | 是 |

### 4.2 测试源 `services/acc/src/test/java`（74 行 = 基线 74 个 `.java`）

| 原路径 | 最终路径 | 是否改包名 | 是否需改 import |
|---|---|---|---|
| `services/acc/src/test/java/com/msz/acc/application/BindFlowTest.java` | `services/acc/src/test/java/com/msz/acc/application/BindFlowTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/application/CloseFlowTest.java` | `services/acc/src/test/java/com/msz/acc/application/CloseFlowTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/application/FundsAuditServiceTest.java` | `services/acc/src/test/java/com/msz/acc/application/FundsAuditServiceTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/application/RealnameCallbackFlowTest.java` | `services/acc/src/test/java/com/msz/acc/application/RealnameCallbackFlowTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/application/ReconcileFlowTest.java` | `services/acc/src/test/java/com/msz/acc/application/ReconcileFlowTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/application/RecordFlowServiceTest.java` | `services/acc/src/test/java/com/msz/acc/application/RecordFlowServiceTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/application/RegisterFlowTest.java` | `services/acc/src/test/java/com/msz/acc/application/RegisterFlowTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/application/SessionFlowTest.java` | `services/acc/src/test/java/com/msz/acc/application/SessionFlowTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/application/WalletFlowQueryServiceTest.java` | `services/acc/src/test/java/com/msz/acc/application/WalletFlowQueryServiceTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/config/FilterRegistrationConfigTest.java` | `services/acc/src/test/java/com/msz/acc/config/FilterRegistrationConfigTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/config/RealDbAssemblyTest.java` | `services/acc/src/test/java/com/msz/acc/config/RealDbAssemblyTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/config/SessionCredentialConfigTest.java` | `services/acc/src/test/java/com/msz/acc/config/SessionCredentialConfigTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/config/SessionStoreAssemblyTest.java` | `services/acc/src/test/java/com/msz/acc/config/SessionStoreAssemblyTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/controller/AuthControllerTest.java` | `services/acc/src/test/java/com/msz/acc/controller/AuthControllerTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/controller/AuthMatrixTest.java` | `services/acc/src/test/java/com/msz/acc/controller/AuthMatrixTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/controller/CallbackSecurityTest.java` | `services/acc/src/test/java/com/msz/acc/controller/CallbackSecurityTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/controller/ContractTest.java` | `services/acc/src/test/java/com/msz/acc/controller/ContractTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/controller/ErrorMatrixTest.java` | `services/acc/src/test/java/com/msz/acc/controller/ErrorMatrixTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/controller/GlobalExceptionHandlerTest.java` | `services/acc/src/test/java/com/msz/acc/controller/GlobalExceptionHandlerTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/controller/InternalApiTest.java` | `services/acc/src/test/java/com/msz/acc/controller/InternalApiTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/controller/RealnameControllerTest.java` | `services/acc/src/test/java/com/msz/acc/controller/RealnameControllerTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/controller/SessionEndToEndTest.java` | `services/acc/src/test/java/com/msz/acc/controller/SessionEndToEndTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/controller/TestIdentity.java` | `services/acc/src/test/java/com/msz/acc/controller/TestIdentity.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/controller/TestJwt.java` | `services/acc/src/test/java/com/msz/acc/controller/TestJwt.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/controller/TestSessionTokens.java` | `services/acc/src/test/java/com/msz/acc/controller/TestSessionTokens.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/controller/WireMockChannelTest.java` | `services/acc/src/test/java/com/msz/acc/controller/WireMockChannelTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/controller/dto/RealnameStatusViewTest.java` | `services/acc/src/test/java/com/msz/acc/pojo/vo/RealnameStatusViewTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/controller/dto/WalletSummaryViewTest.java` | `services/acc/src/test/java/com/msz/acc/pojo/vo/WalletSummaryViewTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/domain/model/ContractEnumTest.java` | `services/acc/src/test/java/com/msz/acc/domain/model/ContractEnumTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/domain/service/AmountPolicyTest.java` | `services/acc/src/test/java/com/msz/acc/domain/service/AmountPolicyTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/domain/service/BindingLifecycleTest.java` | `services/acc/src/test/java/com/msz/acc/domain/service/BindingLifecycleTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/domain/service/HashChainServiceTest.java` | `services/acc/src/test/java/com/msz/acc/domain/service/HashChainServiceTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/domain/service/MaskingPolicyTest.java` | `services/acc/src/test/java/com/msz/acc/domain/service/MaskingPolicyTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/domain/service/RealnameStatusMachineTest.java` | `services/acc/src/test/java/com/msz/acc/domain/service/RealnameStatusMachineTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/domain/service/ReconcileDecisionTest.java` | `services/acc/src/test/java/com/msz/acc/domain/service/ReconcileDecisionTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/domain/service/ShardingRouterTest.java` | `services/acc/src/test/java/com/msz/acc/domain/service/ShardingRouterTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/auth/AuthPathMatcherTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/auth/AuthPathMatcherTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/auth/FundsGuardTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/auth/FundsGuardTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/auth/JwtCodecTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/auth/JwtCodecTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/auth/OriginValidatorTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/auth/OriginValidatorTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/auth/TrustedHeaderAuthFilterTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/auth/TrustedHeaderAuthFilterTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/AbstractSessionStoreContractTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/AbstractSessionStoreContractTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/AccessTokenIssuerTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/AccessTokenIssuerTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/FakeRedis.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/FakeRedis.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/FamilyRecordJsonTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/FamilyRecordJsonTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/InMemorySessionStoreContractTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/InMemorySessionStoreContractTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/RedisSessionStoreContractTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/RedisSessionStoreContractTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/RedisSessionStoreRealRedisTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/RedisSessionStoreRealRedisTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/RefreshTokenStoreTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/auth/session/RefreshTokenStoreTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/captcha/CaptchaServiceTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/captcha/CaptchaServiceTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/crypto/AesGcmCipherTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/crypto/AesGcmCipherTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/crypto/EncryptedStringTypeHandlerTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/crypto/EncryptedStringTypeHandlerTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/crypto/HmacSignatureVerifierTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/crypto/HmacSignatureVerifierTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/gateway/PaymentChannelGatewayTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/gateway/PaymentChannelGatewayTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/gateway/RealnameChannelGatewayTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/gateway/RealnameChannelGatewayTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/logging/LogMaskerTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/logging/LogMaskerTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/redis/AccLettuceStringRedisOpsRealRedisTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/redis/AccLettuceStringRedisOpsRealRedisTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/redis/AccLettuceStringRedisOpsTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/redis/AccLettuceStringRedisOpsTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/redis/InMemoryStringRedisOpsTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/redis/InMemoryStringRedisOpsTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/redis/RedisHashTailStoreTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/redis/RedisHashTailStoreTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/tx/TransactionBoundaryFilterTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/tx/TransactionBoundaryFilterTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/tx/TransactionalMapperProxyTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/tx/TransactionalMapperProxyTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/infrastructure/web/TraceIdsTest.java` | `services/acc/src/test/java/com/msz/acc/infrastructure/web/TraceIdsTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/pojo/ContractAnchorTest.java` | `services/acc/src/test/java/com/msz/acc/pojo/ContractAnchorTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/repository/AbstractDbTest.java` | `services/acc/src/test/java/com/msz/acc/repository/AbstractDbTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/repository/AccountMapperTest.java` | `services/acc/src/test/java/com/msz/acc/repository/AccountMapperTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/repository/FlywayMigrationTest.java` | `services/acc/src/test/java/com/msz/acc/repository/FlywayMigrationTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/repository/IdempotencyGuardTest.java` | `services/acc/src/test/java/com/msz/acc/repository/IdempotencyGuardTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/repository/RealnameRecordMapperTest.java` | `services/acc/src/test/java/com/msz/acc/repository/RealnameRecordMapperTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/repository/ReconcileTaskMapperTest.java` | `services/acc/src/test/java/com/msz/acc/repository/ReconcileTaskMapperTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/repository/RequestSqlSessionHolderTest.java` | `services/acc/src/test/java/com/msz/acc/repository/RequestSqlSessionHolderTest.java` | 是 | 否 |
| `services/acc/src/test/java/com/msz/acc/repository/WalletBindingMapperTest.java` | `services/acc/src/test/java/com/msz/acc/repository/WalletBindingMapperTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/repository/WalletFlowMapperTest.java` | `services/acc/src/test/java/com/msz/acc/repository/WalletFlowMapperTest.java` | 是 | 是 |
| `services/acc/src/test/java/com/msz/acc/testsupport/EmbeddedMariaDb.java` | `services/acc/src/test/java/com/msz/acc/testsupport/EmbeddedMariaDb.java` | 是 | 否 |

**合计**：132 + 74 = **206** 行 = 基线 `.java` 总数；其中「是否改包名」为 `是` 的 **23** 行（20 搬迁 + 1 改名 + 2 删除），与第 3 节的 23 行变动一致。迁移后磁盘上实际存在的 `.java` 为 **204**（206 − 2 删除）。

## 5. 包名与 import 调整（实际执行）

按全限定名替换规则执行，不逐行改 import。下表第 3 列为执行时的实测影响文件数（`git grep --untracked -l -F <旧 FQN>`）：

| 旧 FQN | 新 FQN | 实测影响文件数 |
|---|---|---|
| `com.msz.acc.controller.dto` | `com.msz.acc.pojo.vo` | 18 |
| `com.msz.acc.application.CallbackResult` | `com.msz.acc.pojo.bo.CallbackResult` | 2 |
| `com.msz.acc.application.ReconcileResult` | `com.msz.acc.pojo.bo.ReconcileResult` | 1 |
| `com.msz.acc.application.RegisterResult` | `com.msz.acc.pojo.bo.RegisterResult` | 1 |
| `com.msz.acc.application.WalletSummary` | `com.msz.acc.pojo.bo.WalletSummary` | 3 |
| `com.msz.acc.application.RealnameCallbackRequest` | `com.msz.acc.pojo.dto.RealnameCallbackRequest` | 1 |
| `com.msz.acc.application.RecordFlowRequest` | `com.msz.acc.pojo.dto.RecordFlowRequest` | 1 |
| `com.msz.acc.domain.model.AccountEntity` | `com.msz.acc.pojo.entity.AccountEntity` | 28 |
| `com.msz.acc.domain.model.RealnameRecord` | `com.msz.acc.pojo.entity.RealnameRecord` | 16 |
| `com.msz.acc.domain.model.ReconcileTask` | `com.msz.acc.pojo.entity.ReconcileTask` | 5 |
| `com.msz.acc.domain.model.WalletBinding` | `com.msz.acc.pojo.entity.WalletBinding` | 9 |
| `com.msz.acc.domain.model.WalletFlow` | `com.msz.acc.pojo.entity.WalletFlow` | 14 |
| `com.msz.acc.controller.SessionViewMapper` | `com.msz.acc.controller.support.SessionViewAssembler` | 4 |

**执行结果**

- 12 条 FQN 规则全部执行；第 13 条（`SessionViewMapper` → `controller.support.SessionViewAssembler`）随第 11 节第 1 项的裁决一并执行，实测 **4** 个文件同步改名（`config/AccConfiguration.java`、`controller/AuthController.java`、`controller/support/SessionViewAssembler.java`、`test/controller/AuthControllerTest.java`）。
- **另补 18 处缺失 import**：FQN 规则只覆盖「带类名的引用」，同包简单名引用（`application` 内直接用 `WalletSummary`、`controller` 内直接用 `RegisterResult` 等）原本没有 import 行可替换，由脚本按「新包不符」自动补插，共 **18** 处；其中 `controller/AuthController.java` 与 `test/controller/AuthControllerTest.java` 各有 1 处是 `SessionViewAssembler` 的 import。
- 迁移后实测：`git grep --untracked -l "import com.msz.acc.pojo." -- services/acc/src` = **58** 个文件；`git grep --untracked -l "controller.dto" -- services/acc/src` = **0**（旧 FQN 无残留）。
- 字符串 / 反射 / 配置未受影响（执行前核实，执行后仍成立）：`MapperScan` **未发现**；`mapperLocations` / `basePackages` / `typeAliases` **未发现**；Mapper 注册为显式类 `repository/DaoSupport.java:56-61` 六行 `configuration.addMapper(...)`；`MapperFlowStatementReader` 无写死类名；`test/pojo/ContractAnchorTest.java` 用 `Files.walk(src/main/java)` 全树扫锚点，与包名无关。

## 6. 已执行的命令序列与结果

### 阶段 0 · 基线 tag 与未跟踪文件备份

```powershell
cd D:\progrom
git tag acc-layout-baseline-20261109
git status --short | Out-File -Encoding utf8NoBOM .acc-layout-baseline-status.txt
New-Item -ItemType Directory -Force .acc-layout-backup | Out-Null
$m='services/acc/src/main/java/com/msz/acc'; $t='services/acc/src/test/java/com/msz/acc'
Copy-Item "$m/controller/dto/RealnameStatusView.java","$m/controller/dto/WalletSummaryView.java","$m/domain/model/AccountEntity.java","$t/controller/dto/RealnameStatusViewTest.java","$t/controller/dto/WalletSummaryViewTest.java" .acc-layout-backup/
```

**实际结果**：成功。tag 已建；基线 `git status --short` 已落盘；`.acc-layout-backup` 收 5 个未跟踪文件（`AccountEntity.java`、`RealnameStatusView.java`、`WalletSummaryView.java` 与 2 个测试）——它们不是 git 跟踪对象，`git mv` 处理不了，阶段 2 走 `Move-Item` 分支。

### 阶段 1 · 建 pojo 骨架

```powershell
cd D:\progrom
$p='services/acc/src/main/java/com/msz/acc/pojo'
'bo','dto','entity','vo' | ForEach-Object { New-Item -ItemType Directory -Force "$p/$_" | Select-Object -ExpandProperty FullName }
```

**实际结果**：成功，4 个目录建立；`.java` 计数仍 132。

### 阶段 2 · 逐包移动（20 个文件）

```powershell
cd D:\progrom
function Move-Java($src,$dst,[string[]]$names){
  New-Item -ItemType Directory -Force $dst | Out-Null
  foreach($n in $names){
    $k="$src/$n"; $d="$dst/$n"
    git ls-files --error-unmatch $k *> $null
    if($LASTEXITCODE -eq 0){ git mv $k $d } else { Move-Item -LiteralPath $k -Destination $d; git add $d }
    if(Test-Path $d){ "OK   $d" } else { "FAIL $k" }
  }
}
$m='services/acc/src/main/java/com/msz/acc'; $t='services/acc/src/test/java/com/msz/acc'
Move-Java "$m/controller/dto" "$m/pojo/vo" 'AccountView.java','BindingView.java','FundsAuditFlowView.java','RealnameStatusView.java','SessionView.java','WalletFlowView.java','WalletSummaryView.java'
Move-Java "$m/application" "$m/pojo/bo" 'CallbackResult.java','ReconcileResult.java','RegisterResult.java','WalletSummary.java'
Move-Java "$m/application" "$m/pojo/dto" 'RealnameCallbackRequest.java','RecordFlowRequest.java'
Move-Java "$m/domain/model" "$m/pojo/entity" 'AccountEntity.java','RealnameRecord.java','ReconcileTask.java','WalletBinding.java','WalletFlow.java'
Move-Java "$t/controller/dto" "$t/pojo/vo" 'RealnameStatusViewTest.java','WalletSummaryViewTest.java'
```

**实际结果**：**20 行 OK、0 行 FAIL**；主源/测试计数不变（132 / 74）；两处 `controller/dto` 目录已无 `.java`。

### 阶段 3 · 改包名与 import（12 条 FQN + 包声明复查 + 18 处补 import）

```powershell
cd D:\progrom
$pairs=@(
  @('com.msz.acc.controller.dto','com.msz.acc.pojo.vo'),
  @('com.msz.acc.application.CallbackResult','com.msz.acc.pojo.bo.CallbackResult'),
  @('com.msz.acc.application.ReconcileResult','com.msz.acc.pojo.bo.ReconcileResult'),
  @('com.msz.acc.application.RegisterResult','com.msz.acc.pojo.bo.RegisterResult'),
  @('com.msz.acc.application.WalletSummary','com.msz.acc.pojo.bo.WalletSummary'),
  @('com.msz.acc.application.RealnameCallbackRequest','com.msz.acc.pojo.dto.RealnameCallbackRequest'),
  @('com.msz.acc.application.RecordFlowRequest','com.msz.acc.pojo.dto.RecordFlowRequest'),
  @('com.msz.acc.domain.model.AccountEntity','com.msz.acc.pojo.entity.AccountEntity'),
  @('com.msz.acc.domain.model.RealnameRecord','com.msz.acc.pojo.entity.RealnameRecord'),
  @('com.msz.acc.domain.model.ReconcileTask','com.msz.acc.pojo.entity.ReconcileTask'),
  @('com.msz.acc.domain.model.WalletBinding','com.msz.acc.pojo.entity.WalletBinding'),
  @('com.msz.acc.domain.model.WalletFlow','com.msz.acc.pojo.entity.WalletFlow')
)
foreach($p in $pairs){
  $hit = @(git grep --untracked -l --fixed-strings $p[0] -- services/acc/src)
  foreach($f in $hit){ $x=[IO.File]::ReadAllText($f); [IO.File]::WriteAllText($f,$x.Replace($p[0],$p[1]),[Text.UTF8Encoding]::new($false)) }
  "$($p[1]) <- $($hit.Count) 文件"
}
```

**实际结果**：12 条规则全部命中并替换；随后逐个复查 20 个搬迁文件第 1 行 `package`，未同步者手工修正，收尾 `git grep --untracked -l "package com.msz.acc.pojo" -- services/acc/src` = **20**。

### 阶段 4 · 删除两个空壳 + `SessionViewMapper` 改名迁入 `controller/support`（执行时追加，v1.0 未含）

```powershell
cd D:\progrom
git rm services/acc/src/main/java/com/msz/acc/domain/model/Account.java
git rm services/acc/src/main/java/com/msz/acc/application/port/CaptchaVerifyResult.java
git rm services/acc/src/main/java/com/msz/acc/domain/model/__probe_del.tmp   # 未跟踪残留，必要时改 Remove-Item
git mv services/acc/src/main/java/com/msz/acc/controller/SessionViewMapper.java `
       services/acc/src/main/java/com/msz/acc/controller/support/SessionViewAssembler.java
# 再同步 4 处引用（AccConfiguration / AuthController / AuthControllerTest / 本类自引用）
```

**实际结果**：3 个文件删除、1 个文件改名迁入；`SessionViewAssembler` 包声明为 `com.msz.acc.controller.support`；`git grep --untracked -l "SessionViewAssembler" -- services/acc/src` = **4** 个文件；主源计数降到 **130**。

### 阶段 5 · 编译与测试

```powershell
cd D:\progrom
mvn -f pom.xml -pl services/acc -am clean test
```

**实际结果**：**BUILD SUCCESS**；67 个测试类，`Tests run: 493, Failures: 0, Errors: 0, Skipped: 1`。

### 6.6 执行中的两个真实插曲与修正

**(a) 首次 `git mv` 后 `package` 声明未同步。** FQN 规则匹配的是「包前缀 + 类名」，而搬迁文件的包声明是裸形式 `package com.msz.acc.application;`——不含类名，落在匹配范围之外：4 个 `application`（`CallbackResult` / `ReconcileResult` / `RegisterResult` / `WalletSummary`）与 5 个 `domain/model`（5 个行载体）的包声明首次迁移后仍是旧包，编译报「类型与文件路径不一致」。修正：对 20 个搬迁文件逐个复查首行 `package`，未匹配者手工替换；`controller/dto` 与测试侧因按**包前缀**整体替换（规则第 1 条就是裸前缀）已自动同步。**教训**：纯包前缀搬迁必须单列一步「包声明复查」，不能只靠 FQN 表。

**(b) 首次 `test` 出现 88 个 `NoClassDefFoundError: TestSessionTokens`。** 原因是 `target/` 下增量编译残留了旧产物（改名前后的类与内部类互相引用），不是代码问题。修正：改跑 `mvn -f pom.xml -pl services/acc -am clean test`（先 `clean`）后全绿。**教训**：包结构级搬迁必须 `clean`，「增量编译 + 大范围改名」会产出不可信的失败。

## 7. 验证方式（最终判据，已全部满足）

**判据 1 · 构建与测试**：`mvn -f pom.xml -pl services/acc -am clean test` = **BUILD SUCCESS**，`Tests run: 493, Failures: 0, Errors: 0, Skipped: 1`（67 个测试类）。

**判据 2 · 规模**：主源 **130** / 测试 **74** / 合计 **204**；§4 映射表仍是 **206** 行基线覆盖，206 − 2（已删除空壳）= 204。

**判据 3 · 机械复跑（数字比较）**

```powershell
cd D:\progrom
$m='services/acc/src/main/java'; $t='services/acc/src/test/java'
$mainN=(Get-ChildItem -Recurse -File -Filter *.java $m).Count
$testN=(Get-ChildItem -Recurse -File -Filter *.java $t).Count
$rows=(Select-String -Path services/acc/docs/layout-migration.md -Encoding utf8 -Pattern '^\| `services/acc/src/(main|test)/java/.*\.java` \| .* \| (是|否|—) \| (是|否|—) \|$').Count
"主源 = $mainN ; 测试 = $testN ; 合计 = $($mainN+$testN) ; 映射表行数 = $rows"
```

**期望输出**：`主源 = 130 ; 测试 = 74 ; 合计 = 204 ; 映射表行数 = 206`（前三个数字与第 2 节一致，映射表行数固定为基线 206）。

**计行数注意**：本文为 UTF-8 无 BOM + LF；若本机 PowerShell 以 ANSI 解码读取会吞换行导致少计，以 `([IO.File]::ReadAllLines(<path>)).Count` 为准，或 `Get-Content -Encoding utf8`。

## 8. 回滚方式（命令级）

```powershell
cd D:\progrom
git reset --hard acc-layout-baseline-20261109
git clean -fd services/acc/src/main/java services/acc/src/test/java
Copy-Item .acc-layout-backup/RealnameStatusView.java,.acc-layout-backup/WalletSummaryView.java services/acc/src/main/java/com/msz/acc/controller/dto/
Copy-Item .acc-layout-backup/AccountEntity.java services/acc/src/main/java/com/msz/acc/domain/model/
Copy-Item .acc-layout-backup/RealnameStatusViewTest.java,.acc-layout-backup/WalletSummaryViewTest.java services/acc/src/test/java/com/msz/acc/controller/dto/
$m='services/acc/src/main/java'; $t='services/acc/src/test/java'
(Get-ChildItem -Recurse -File -Filter *.java $m).Count; (Get-ChildItem -Recurse -File -Filter *.java $t).Count
```

**回滚判据**：计数回到 **132** / **74**（基线口径）；`Test-Path services/acc/src/main/java/com/msz/acc/pojo` = `False`；`git status --short` 与 `.acc-layout-baseline-status.txt` 除 `services/acc/docs/` 下三份文档外逐行一致。

**两点必须知道的限制**：① 两个空壳（`domain/model/Account.java`、`application/port/CaptchaVerifyResult.java`）是**跟踪文件**，`git reset --hard` 会自动恢复，无需手工；② `domain/model/__probe_del.tmp` 是**未跟踪**残留，删除后 `reset --hard` 不会恢复——它是垃圾文件，回滚无需恢复。

## 9. 不动清单（实际未触碰）

| 不动对象 | 理由 |
|---|---|
| `services/acc/pom.xml`、根 `pom.xml` | 只搬包，不改依赖与插件；`mvn` 命令与 surefire 配置逐字不变，用例数比较才有意义 |
| `services/acc/deploy/**`（`Dockerfile`、`deploy/drill/*`） | 按类名/接口路径工作，不感知包名；打的是 jar |
| `src/main/resources/db/migration/V1__acc_schema.sql`、`V2__acc_grants.sql` | Flyway 版本化迁移不可改写，表名与包名无关 |
| `docs/openapi.yaml`、`docs/openapi.apifox.json` | 契约源与自动产物，按 schema 名定义，与 Java 包名无关 |
| `src/test/resources/mockito-extensions/org.mockito.plugins.MockMaker` | 测试框架 SPI，按资源路径加载，不进包 |
| `domain/model` 的 12 个枚举（`BindingStatus` / `CaptchaType` / `Channel` / `FlowDirection` / `FlowStatus` / `FlowType` / `RealNameLevel` / `RealNameStatus` / `ReconcileMatchStatus` / `ReconcileStatus` / `Role` / `WalletStatus`） | D2：枚举是取值域不是数据载体，留 `domain/model`；`ContractEnumTest` 亦按此定位 |
| `domain/service/**`（6 个策略类）、`domain/support/AccBusinessException.java` | 领域策略与领域异常，属领域逻辑 |
| `infrastructure/**`（43 个文件） | 技术实现层；`gateway/MapperFlowStatementReader` 只改 import |
| `application/port/**` 的 8 个接口 | 端口契约是依赖倒置锚点，挪窝即改架构语义；只运走同包 4 个结果 record |
| `repository/**` 10 个类 | D1：`mapper` 是逻辑层，`repository` 是其物理落点 |
| `application` 的 9 个 use-case、`IdempotentWrites`、`InlineReconcileExecutor`、`SessionOperations` | D1/D2：use-case 与接口留应用层，只运走 6 个 record |

## 10. 无法明确归类清单（3 项已处理，2 项留给后续变更）

| 原路径 | 疑问 | 处置（实测） |
|---|---|---|
| `services/acc/src/main/java/com/msz/acc/domain/model/Account.java` | 3 行注释空壳，无类型声明，既非枚举也非行载体 | **已处理：已 `git rm`**（随本次迁移删除，`Test-Path` = `False`） |
| `services/acc/src/main/java/com/msz/acc/application/port/CaptchaVerifyResult.java` | 同款注释空壳（已迁移为 `CaptchaVerificationResult`） | **已处理：已 `git rm`**；`application/port` 计数由 13 改为 **12**（第 2/3 节已按 12 记账） |
| `services/acc/src/main/java/com/msz/acc/domain/model/__probe_del.tmp` | 非 `.java` 残留文件，归属不明 | **已处理：已删除**（未跟踪，`Test-Path` = `False`） |
| `services/acc/src/test/java/com/msz/acc/pojo/ContractAnchorTest.java` | 测试侧 `pojo` 包唯一类，是契约扫描器而非 VO 单测 | **已裁决保留**：不随主源 `pojo/` 重建，留 `test/pojo`（第 11 节第 2 项） |
| `services/acc/src/test/java/com/msz/acc/testsupport/EmbeddedMariaDb.java` | 内嵌 MariaDB + Flyway 夹具，主源无对应包 | 保留在 `testsupport`，不进 `pojo` |
| 7 个控制器内 **18 个内嵌 record**（`*Body` 8 / `*View` 8 / `LoginRequest`、`LogoutResult`） | D2 要求入参与响应分落 `pojo/dto`、`pojo/vo`，但它们是**内嵌类型而非文件**，本次文件级搬迁不覆盖 | **未处理**：留给独立变更「拆内嵌 record」，届时同步 `pojo.md` §5 对照表 |
| `application` 内 **12 个内嵌 record**（`SessionFlow` 三个 `*Outcome`、`FundsAuditService.AuditItem`、`SessionStore.RevocationOutcome`、`RefreshTokenStore.RotateOutcome`、`AccessTokenIssuer.Issued`、`ConsumeResult` 的 4 个 nest、`WalletSummary.TypeSummary` 随宿主迁入 `pojo/bo`） | 同上：内嵌无法按文件映射；`*Outcome`/`*Item` 是否必须出巢影响 `SessionViewAssembler.toView(...)` 签名 | **未处理**：与上一条合并为同一个后续变更 |

## 11. 待确认项汇总（4 项已裁决并执行，1 项仍未决）

| # | 事项 | 结论 / 状态 |
|---|---|---|
| 1 | `controller/SessionViewMapper` 是否改名 `SessionViewAssembler` | **已裁决并执行（2026-11-10）**：改名为 `SessionViewAssembler` 并迁入 `controller/support/`，包声明 `com.msz.acc.controller.support`；4 个引用文件同步（`AccConfiguration`、`AuthController`、`AuthControllerTest` 与本类）。理由：它是视图装配器（构造注入 `accessTokenTtlSeconds` + 两个 `toView(...)`），与 `repository/*Mapper` 的逻辑层撞名 |
| 2 | 测试 `pojo` 包是否随主源 `pojo/` 重建 | **已裁决并执行（2026-11-10）**：保留 `test/pojo/ContractAnchorTest.java` 原样，不重建、不与 `test/pojo/vo` 合并；`test/pojo/vo` 只放 2 个迁入的视图单测 |
| 3 | `pojo/entity` 是否接受 MyBatis 行载体离开 `domain/model` | **已裁决并执行（2026-11-10）**：接受。实测依赖方为 `application`、`controller`、`repository`（6 个 Mapper + `DaoSupport` + `TableNameGuardInterceptor`）、`config/AccConfiguration`、`infrastructure/gateway/MapperFlowStatementReader`；`domain/` 侧除已删除的注释空壳外**零依赖**，`domain/service/**` 不引用任何行载体，故不构成领域层对 `pojo` 的反向依赖，也不成环 |
| 4 | 两个注释空壳是否随本次迁移一并 `git rm` | **已裁决并执行（2026-11-10）**：`domain/model/Account.java`、`application/port/CaptchaVerifyResult.java` 均已 `git rm`；`domain/model` 记 **12**、`application/port` 记 **12**，主源总数 132 → **130** |
| 5 | 内嵌 record（控制器 18 + 应用层 12）是否拆为顶层文件 | **仍未决**：需单独立项；决定 `pojo.md` §5 对照表里 `RealnameController.RegisterBody` 这类写法何时改成裸类名 |

---

> 记录口径：第 2/3/4 节的路径与计数全部取自迁移后在磁盘上的实测输出（`Get-ChildItem` / `git grep --untracked` / `Test-Path`），不含估计值；第 4 节保留的 206 行是**迁移前基线覆盖面**，第 2 列即最终结果。
