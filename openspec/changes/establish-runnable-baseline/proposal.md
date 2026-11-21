## Why

仓库刚从试验仓整体搬到 `D:\minsheng`，但**没有一次属于这个仓库自己的验证**：`node_modules` 未安装、`acc`/`cred`/`gateway`/`_common` 没有 `target/`、两个 Python 服务没有虚拟环境。README 里的三条命令（`pnpm install` / `pnpm test` / `mvn verify`）在当前位置从未跑通过，所有「280 用例」「410 用例」「1529 用例」之类的数字都来自原仓库，不可作为本仓结论。

同时，搬迁过程中产生了**口径分裂**，且已经能直接导致联调失败：

- 网关代码监听 `8081`，CRED 的 `.env.example` 写 `SERVER_PORT=8086`（与 PROD 相撞），而网关的 `cred` 路由缺省目标又指向 `8081`（即网关自己）——**自环**；
- 登记表 `E-09` 仍是裁剪前的 16 服务端口表（`8086=CRED`、`8087=DASH`、`8088=TICKET`、`8084=SETTLE`、`8089=PROD`），与裁剪后的 8 个服务逐一错位；
- 网关仍保留一条指向**不存在的 CIVIC 服务**的生效路由，而 `platform-gateway` 规范同时写着「已实现服务为 ACC/CIVIC/ASSIST/AICORE」「`/api/v1/cred/**` 必须 404」——规范、配置、代码三方互斥；
- 全仓 **91 处**引用 `docs/联调口径/`，而目录已被改名为 `docs/contracts/`（改名实测：`docs/联调口径` 91 处、`docs/**/*.md` 内 28 处）；`contract-conformance` 规范要求的 `scripts/check-doc-consistency.mjs` 与 `scripts/check-contract-drift.mjs` **在仓库里都不存在**，门禁是空的。

在没有基线的仓库上继续写业务，等于把「能不能跑」和「口径对不对」都推到演示当天。本变更先把这三件事一次性收口：**让仓库能跑、让端口只有一个说法、让文档不再指着不存在的文件**。

## What Changes

- **端口口径收敛（一次性切换，不设双端口过渡）**
  - 网关维持 `8081`（与 `E-09` 现值一致），`18081` 降级为「第二实例演练端口」而不作为缺省；
  - CRED 由 `8086` 迁到 `8085`（CIVIC 裁剪后空出的位置），网关 `cred` 路由缺省目标同步为 `http://localhost:8085`；
  - `E-09` 重写为**裁剪后 8 个可部署服务 + 依赖件**的端口表，并与 `docs/architecture/02-架构与服务职责.md`、`docs/standards/06-环境搭建与本地运行.md`、根 `README.md`、各服务 `.env.example` 同批对齐。
- **死路由处置（BREAKING：`/gateway/routes` 返回清单变化）**
  - 删除指向不存在服务的 `civic` 路由；`cred` / `delivery` / `prod` / `trade` 四条骨架路由保留（服务存在且 `/health` 可达），但在运维接口与文档中显式标注「骨架·业务未落地」，不得据此声称链路就绪；
  - `platform-gateway` 规范中「已实现服务 = ACC/CIVIC/ASSIST/AICORE」与「`/api/v1/cred/**` 必须 404」两个陈述按裁剪后的现实改写。
- **本仓库可复现基线**
  - 依次跑通 `pnpm install --frozen-lockfile`、`pnpm lint`、`pnpm typecheck`、`pnpm test`、根 `mvn -q verify`、`services/{assist,aicore}` 的 `pytest`，把**真实结果**（通过/失败/跳过用例数、exit code、环境）写进 `BASELINE.md` 并标注日期；首次基线允许有红项，但红项必须逐条登记原因与归属，不得以「原仓库是绿的」替代。
- **工程化四件套补齐**
  - 根 `infra/docker-compose.yml`（MySQL 8 + Redis 7，前端与 Java 侧所需最小依赖）；
  - 补齐缺失的 `.env.example`：`services/acc`、`services/prod`、`services/trade`、`services/delivery`、`services/profile`（现有：根、`gateway`、`cred`、`aicore`、`assist`）；
  - `.github/workflows/pr-checks.yml` 单 job 复用既有命令（lint / typecheck / test / `mvn verify` / `openspec validate --strict`），不新增重复阶段；
  - `.githooks/pre-commit` 与 CI 同口径，校验失败即阻断。
- **文档漂移收口**
  - 恢复目录名 `docs/联调口径/`（86 处引用 vs 一次 `mv`），登记表内容不动；
  - 修正 `pom.xml` 描述（写「三个 Java 模块」却列了 8 个）、根 `README.md` 的「当前状态」、`docs/90-文件清单.md` 的目录树；
  - `docs/联调口径/{pending,env,contract}.md` 中指向已裁剪服务（CIVIC/DASH/TICKET/TRACE/SETTLE/EMP）的条目**冻结为 `已废弃`**，保留行以备追溯，不删除、不改编号。
- **合规债务：补齐两个门禁脚本（`contract-conformance` 既有需求，不新增规范）**
  - 实现 `scripts/check-doc-consistency.mjs`（版本 / 接口数 / 汇总章小节数 / `E-`、`P-`、`C-` 编号存在性四条断言）与 `scripts/check-contract-drift.mjs`，使既有的「派生文档一致性可机器校验」「门禁接入并在提交时阻断」两条需求真正可执行。

## Capabilities

### New Capabilities

- `delivery-baseline`: 交付基线——仓库在任意新环境上可复现地跑通并给出可核对结论：三条命令（前端 / Java / Python）与一致性门禁的通过判据、基线台账（日期 + 环境 + 用例数 + exit code）、依赖编排（compose）与环境模板齐备性、CI 与本地钩子同口径、以及「未跑过的数字不得当作结论」的记录纪律。

### Modified Capabilities

- `platform-gateway`: 路由清单与「已实现服务」口径按裁剪后现实改写（不含 CIVIC；骨架服务路由须显式标注未就绪）；`/gateway/routes` 断言的服务集合变化；端口登记一致性的义务补上「改端口必须同批改网关缺省、各端模板与登记表」，并新增「网关路由目标不得指向自身端口」的约束；内部接口守卫的覆盖对象补上 PROFILE 与 DELIVERY。

## Impact

**代码与配置（实施在 apply 阶段）**
- `services/gateway/src/main/resources/application.yml`：删 `civic` 路由、`cred` 目标改 `8085`、`internal-paths` 复核；
- `services/gateway/src/test/java/com/msz/gateway/**`：路由条数与目标地址断言、`GatewayOpsController` 的 `/gateway/routes` 用例同步；
- `services/cred/.env.example`：`SERVER_PORT=8085`；`services/cred/docs/README.md` 的启动端口说明；
- 新增 `infra/docker-compose.yml`、`.github/workflows/pr-checks.yml`、`.githooks/pre-commit`、`BASELINE.md`；
- 新增 `scripts/check-doc-consistency.mjs`、`scripts/check-contract-drift.mjs`；
- 新增 5 份 `.env.example`（acc / prod / trade / delivery / profile）。

**联调口径（唯一出处）**
- `docs/联调口径/env.md`：`E-09` 重写（8 服务 + 依赖件），新增/修订 CRED 端口条目；`docs/联调口径/pending.md`：新增 CRED 端口迁移的处置结论；
- `docs/联调口径/README.md` §5 索引与 `changelog.md` 各追加一行（日期 / 编号 / 变更 / 影响面 / 确认人）。

**文档（同批修正，避免出现第二份真相）**
- `docs/architecture/02-架构与服务职责.md` 端口表（`:8081` CRED 改为 `:8085`、`18081` 说明）；
- `docs/standards/06-环境搭建与本地运行.md` §二端口分配表与启动顺序；
- `README.md`「当前状态」、`docs/90-文件清单.md` 目录树、`pom.xml` 模块描述。

**对外可见行为**
- `GET /api/v1/cred/**` 经网关的缺省目标由 `localhost:8081`（自环）改为 `localhost:8085`；
- `GET /gateway/routes` 返回的清单由 8 条变 7 条（移除 civic）；
- CRED 启动端口由 `8086` 变 `8085`，凡写死 `8086` 的本地脚本、演练记录与文档须同批更新。

**验收影响**
- `mvn -q verify` 与 `pnpm test` 的**首次真实基线**是本变更的核心交付物之一；
- `openspec validate --strict` 全绿，`check-doc-consistency.mjs` 退出码 0。