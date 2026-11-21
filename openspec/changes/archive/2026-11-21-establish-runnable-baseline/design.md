# Design

## Context

- 仓库现状见 `proposal.md` 的 Why：搬迁后**本仓零验证**，且端口 / 路由 / 文档三方口径已经分裂。
- 已定的技术事实：8 个可部署 Java/Python 服务（gateway / acc / cred / assist / aicore / prod / trade / delivery / profile）+ `_common` 库；网关 8 条路由；Python 侧 `pyproject.toml` 管理依赖。
- 已占端口（来自各服务代码与模板，非文档）：`8080` ACC（Spring 缺省）、`8081` GATEWAY、`8082` ASSIST、`8083` AICORE、`8084` DELIVERY、`8086` PROD、`8087` TRADE、`8088` PROFILE；`8085` 因 CIVIC 裁剪而空出。CRED 无端口配置，仅 `.env.example` 写 `SERVER_PORT=8086`。
- 既有规范约束：AGENT_MEMORY 规则七（跨端口径只认 `docs/联调口径/`）、规则八（apply 走 fan-out）、`DEVELOPMENT_CONSTRAINTS.md` §3（覆盖率门槛）、`platform-gateway` 规范既有「端口与 E-09 一致」要求。
- 环境约束（实测）：Windows + `workspace-write` 沙箱下，子进程写 `D:\minsheng` 与 `vitest` 的 esbuild 子进程（`spawn EPERM`）、`mvn` 均会失败；跑基线必须用完全权限，且这条必须写进台账，否则下次会误判为代码缺陷。

## Goals / Non-Goals

**Goals:**
- 端口只有一个说法：`E-09` 是矩阵，网关缺省目标与各端模板是它的实现，二者不一致即门禁红。
- 网关不再有指向不存在服务或指向自身的路由；骨架服务与已实现服务在接口清单里可区分。
- 本仓的「绿」有据可查：三条命令 + 基线台账 + 同口径门禁。
- 文档不再引用不存在的路径（`docs/联调口径/` 与两个门禁脚本）。

**Non-Goals:**
- 不实现 PROD / TRADE / DELIVERY / PROFILE 的业务代码（它们的契约与骨架保持原样）。
- 不改任何 `openapi.yaml` / `er.md` 的契约内容（本变更只动口径、配置、工程件与文档）。
- 不做容器镜像化与编排上云（`deploy/Dockerfile` 的补齐不在本变更，只做本地 compose）。
- 不追求首轮基线全绿：允许红，但红必须逐条登记归属。

## Decisions

### D1 端口收敛：网关 `8081` 定档，CRED 迁 `8085`

- **选它**：网关保持代码现值 `8081`（与 `E-09` 现登记一致），把 CRED 从 `8086` 迁到裁剪后空出的 `8085`，网关 `cred` 路由缺省目标同步改 `8085`。
- **为什么不是「网关 18081 + CRED 8081」**：那要改网关 `server.port`、全部 curl / 演练脚本、前端 base 端口，还要先推翻 `E-09` 的 `8081=GATEWAY`；`18081` 的历史来源是「双进程演练的第二个实例」，不是缺省端口，把它当缺省属于把演练配置升格为口径。
- **为什么不是「CRED 保持 8086、PROD 迁 8089」**：要动 4 个骨架服务的端口与 `E-09` 的 8089 占位，改动面是本方案的 3 倍，且 PROD 的 `8086` 已被 `docs/architecture/02` 与代码双重引用。
- **代价**：CRED 的 `8086` 散落在 `DEV_ENV.md`、`changelog` 历史行、演练记录里；历史行不回改，只在登记表标注「自 2026-11-21 起 8085」。

### D2 死路由：删 `civic`，保留四条骨架路由并标注「未就绪」

- **选它**：`civic` 指向的服务在仓内不存在，删除路由条目；`cred` / `delivery` / `prod` / `trade` 有代码模块与 `/health`，路由保留。
- **为什么不是「保留 civic 等未来恢复」**：规范已写「不存在的服务不得留生效路由」，留着就是下一个会话的假线索；ADR-001 的翻盘条件是「重新启用监管服务」，届时按变更新建即可。
- **为什么不是「骨架路由也全删」**：链路演练（`/health` 可达、超时档、熔断实例）需要真实路由存在；删光会让「网关 8 条 → 4 条」的回归测试失去对象。
- **标注方式**：运维接口 `/gateway/routes` 的返回与 `docs/architecture/02` 的职责卡都写明「骨架·业务未落地」，不得据此声称联调就绪。

### D3 端口表的唯一出处

- **选它**：`docs/联调口径/env.md` 的 `E-09` 作为唯一矩阵；`docs/architecture/02`、`docs/standards/06`、根 `README.md`、各 `services/*/.env.example` 只**引用**（写「见 E-09」），不再各自铺一张表。
- **为什么**：本次事故的根因就是四处各有一张表；再让它们各自维护，等于把同一颗钉子埋第二次。

### D4 基线怎么算「跑过」

- **选它**：三条命令 + 台账 `BASELINE.md`；每次执行必须记录日期、OS、Node / JDK / Maven / Python 版本、权限级别、各模块用例数（总数 / 通过 / 跳过 / 失败）、退出码。
- **为什么不是「跑一次记个结论就行」**：本项目的历史战绩（280、410、1529 用例）都是原仓库的，无法核对；台账的作用是让「绿」可被复查，而不是多一份宣言。
- **权限级别要写进台账**：Windows 沙箱下 `vitest` 与 `mvn` 需完全权限，否则会得到「红」的假象——这与代码质量无关，必须与真实失败区分。

### D5 依赖编排放根 `infra/`

- **选它**：新建 `infra/docker-compose.yml`，MySQL 8 宿主端口 `3307`（避开本机既存的 `3306`）+ Redis 7 `6379`，用 `profiles` 区分「最小依赖」与「可选服务」。
- **为什么不是「沿用 `services/gateway/deploy/docker-compose.yml`」**：那份是网关视角的下游桩编排，clone 即跑需要的是「依赖件」而不是某个服务的私有编排；两处并存必然漂移（本次事故同款）。

### D6 环境模板一服务一份

- **选它**：`acc` / `prod` / `trade` / `delivery` / `profile` 各建 `.env.example`，变量取值一律来自 `E-xx`；登记表没有的先立 `P-xx` 再写模板。
- **为什么不是「共用根 `.env.example`」**：那正是 `P-06` 登记过的坑（移动端与服务端变量混在一起，端边界立刻模糊）。

### D7 门禁：CI 单 job + 本地 pre-commit 同口径

- **选它**：`.github/workflows/pr-checks.yml` 一个 job 串行跑 lint / typecheck / test / `openspec validate --strict`；`.githooks/pre-commit` 调同一组命令。
- **为什么不是「多 job 并行」**：既有规范明确「不新增重复流水线阶段」；且前置 install 只有一次，拆 job 反而重复装依赖。
- **Java 侧的取舍**：`mvn verify` 放进 CI 会拉长到数分钟且需 JDK + 依赖缓存；**首版先纳入**，若超过 runner 时限再降级为「仅本地基线 + CI 跑 `mvn -q -DskipTests compile`」，这个取舍写在任务里由实测决定。

### D8 恢复目录名而不是改 86 处引用

- **选它**：`git mv docs/contracts docs/联调口径`。
- **为什么**：引用方包括 `AGENT_MEMORY.md`、`.dsh/skills/integration-contract`、`openspec/specs/{platform-gateway,contract-conformance}`、`docs/standards/*` 与各服务 `README`；改引用是 86 处且每次新增文档都可能再写错，改目录名是 1 次。

### D9 门禁脚本先「只报告」再「阻断」

- **选它**：`check-doc-consistency.mjs` 与 `check-contract-drift.mjs` 先用 `--report` 模式跑一轮，产出差异清单；修完差异后再接入 pre-commit / CI 的阻断路径。
- **为什么**：文档数字本来就漂移（`pom.xml` 描述、`90-文件清单`、各服务 README 的接口数），直接阻断会让第一次提交就卡死，最后被人以 `--no-verify` 绕过——门禁一旦可绕过就等于没有。

### D10 已裁剪服务的口径条目「冻结」不删除

- **选它**：`pending.md` / `env.md` / `contract.md` 中指向 CIVIC / DASH / TICKET / TRACE / SETTLE / EMP 的行改状态为 `已废弃`，保留行与编号。
- **为什么不是删行**：编号一经分配不复用是既有约定；删行会让历史 `changelog` 与 `AI_DEV_LOG` 的引用变成悬空。

## Risks / Trade-offs

- **[改 CRED 端口会打断既有演练脚本与历史记录]** → 全仓检索 `8086` 并列入任务清单；历史 `AI_DEV_LOG` 与 `changelog` 不回改，只在 `E-09` 标注生效日期与旧值。
- **[首轮基线大面积红，看起来像「改砸了」]** → 台账按模块逐条登记，红项各自转独立变更；本变更的验收是「有据可查」而不是「全绿」。
- **[目录 `mv` 影响 git 历史与并行会话]** → 用 `git mv` 保留历史；改动前确认无其他会话在写 `docs/contracts/`（本仓当前工作树干净）。
- **[门禁首跑红、被人绕过]** → 采 D9 的两段式接入；`--no-verify` 绕过时 CI 必须给出同样判定。
- **[CI 里 Java 构建超时]** → 实测后决定保留 `mvn verify` 还是降级为 `compile`；无论哪种，本地基线台账都记 `verify` 结果。
- **[端口改了但部署文档没改]** → 把「改端口必须同批改四处」写进 `platform-gateway` 规范（已在本变更 delta 中），由门禁的编号存在性检查兜底。

## Migration Plan

1. 先改口径：`E-09` 重写 + 新增 CRED 端口迁移的 `P` 条目 + `changelog` 一行（口径先行，代码后跟）。
2. 再改实现：网关删 `civic` 路由、`cred` 目标改 `8085`；CRED `.env.example` 改 `8085`。
3. 同步文档：`docs/architecture/02`、`docs/standards/06`、`README.md`、`docs/90-文件清单.md`、`pom.xml` 描述。
4. 恢复 `docs/联调口径/` 目录名。
5. 跑基线（完全权限），写 `BASELINE.md`。
6. 补 `infra/docker-compose.yml`、5 份 `.env.example`、CI 与本地钩子。
7. 门禁脚本先 `--report` 出清单，修平差异后切阻断，`openspec validate --strict` 收口。

**Rollback**：端口回退只需改三处（`E-09`、网关 `cred` 路由、CRED 模板），不涉及数据结构；`infra/`、`.github/`、`.githooks/` 与两个脚本是纯新增，删除即回退；目录名 `mv` 反向执行即恢复。

## Open Questions

- CI 是否就以 GitHub Actions 落地：若仓库暂无远端，先落 `.githooks/pre-commit` 与脚本、workflow 文件按标准写法提交但不触发，等有远端再启用。
- `mvn verify` 在 CI runner 上的耗时是否可接受，留待首次运行实测决定（见 D7 的降级路径）。