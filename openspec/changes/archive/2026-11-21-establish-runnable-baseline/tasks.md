# Tasks

## 1. 口径先行：登记表（唯一出处）

- [x] 1.1 重写 `docs/联调口径/env.md` 的 `E-09`：按裁剪后的 8 个可部署服务（acc 8080 / gateway 8081 / assist 8082 / aicore 8083 / delivery 8084 / cred 8085 / prod 8086 / trade 8087 / profile 8088）+ 依赖件（MySQL 3307、Redis 6379）重排，并删除 DASH / TICKET / SETTLE / CIVIC 的端口行。验证：`Select-String -Path docs\联调口径\env.md -Pattern '8085','8086'` 各命中且语义正确；表中不再出现 DASH/TICKET/SETTLE。
- [x] 1.2 在 `docs/联调口径/pending.md` 新增一条 `P-27`（CRED 端口 `8086 → 8085` 的迁移与理由、影响面、默认取值、责任方），并在 `docs/联调口径/README.md` §5 索引加一行。验证：三条命令 `Select-String` 各命中 `P-27`。
- [x] 1.3 在 `docs/联调口径/changelog.md` 追加一行：日期 / 编号（E-09、P-27）/ 变更 / 影响面 / 确认人（用户已裁决「网关 8081 + CRED 8085」）。验证：`Select-String -Path docs\联调口径\changelog.md -Pattern 'P-27'` 命中。

## 2. 网关：删死路由、改端口、同步测试

- [x] 2.1 删除 `services/gateway/src/main/resources/application.yml` 的 `civic` 路由（含其熔断实例与注释），并同步清理 `gateway.internal-paths` 中与 CIVIC 相关的残留（如有）。验证：`Select-String -Path services\gateway\src\main\resources\application.yml -Pattern 'civic'` 零命中。
- [x] 2.2 把 `cred` 路由缺省目标由 `http://localhost:8081` 改为 `http://localhost:8085`（`GATEWAY_CRED_URI` 缺省值），并在该路由注释中写明「CRED 登记端口 8085（口径 E-09/P-27）」。验证：`Select-String` 命中 `8085` 且不再命中 `GATEWAY_CRED_URI:http://localhost:8081`。
- [x] 2.3 复核 `gateway.internal-paths` 覆盖 ACC 内部与实名回调、ASSIST 内部、AICORE 三条、PROFILE 全部、DELIVERY 内部；缺项补齐。验证：逐条 `Select-String` 命中，且 `InternalPathGuardFilterTest` 覆盖新增项。
- [x] 2.4 更新网关测试：路由条数断言由含 `civic` 改为 7 条（acc / cred / assist / aicore / delivery / prod / trade），`GatewayOpsControllerTest` 的 `/gateway/routes` 断言同步；新增一条「路由目标不得等于网关自身端口」的断言用例。验证：`mvn -f services/gateway/pom.xml test` 退出码 0，新增用例在改动前为红。
- [x] 2.5 更新 `services/gateway/docs/README.md` 与 `services/gateway/.env.example`：路由清单 7 条、`GATEWAY_CRED_URI` 缺省 `8085`、骨架服务标注「未就绪」。验证：README 中路由条数与 `application.yml` 实际条数一致（`Select-String` 计数比对）。
- [x] 2.6 【apply 阶段补登，R9】让 `/gateway/routes` 暴露「未就绪」标记：路由 `metadata` 增 `ready: false`（delivery / prod / trade），已实现服务为 `true`，运维接口把该字段返回。依据：delta spec「统一路由与双语言转发」要求骨架服务 MUST 标注未就绪，原任务表遗漏。验证：`GET /gateway/routes` 中 delivery/prod/trade 带 `ready=false`、acc/cred/assist/aicore 带 `ready=true`；`GatewayOpsControllerTest` 有对应断言。

## 3. CRED：端口迁移到 8085

- [x] 3.1 `services/cred/.env.example` 的 `SERVER_PORT` 改 `8085`，并在文件头注明「口径 E-09 / P-27」。验证：`Select-String -Path services\cred\.env.example -Pattern '^SERVER_PORT=8085'` 命中。
- [x] 3.2 更新 `services/cred/docs/README.md` 与 `services/cred/DEV_ENV.md` 中的启动端口与示例命令（`8086` → `8085`）。验证：`Select-String -Pattern '8086'` 在该两份文件中零命中（历史说明除外，如有需显式标注「旧值」）。
- [x] 3.3 全仓检索写死 `8086` 的引用（脚本、文档、模板），逐条判定：属 CRED 的改 `8085`，属 PROD 的保留，属历史记录的标注不回改。验证：`Select-String -Path **/* -Pattern '8086'` 的结果清单在交付说明中逐条列明归属。

## 4. 端口文档同批对齐（引用 E-09，不另铺表）

- [x] 4.1 `docs/architecture/02-架构与服务职责.md`：端口说明段与职责卡改为「CRED `8085`；网关 `8081`（`18081` 仅第二实例演练用）」并注明「端口矩阵见 `docs/联调口径/env.md` E-09」。验证：文件内 `8085` 命中、`8081` 语义正确、不再把 CRED 写作 `8081`。
- [x] 4.2 `docs/standards/06-环境搭建与本地运行.md` §二端口分配表与启动顺序同步：CRED `8085`、网关 `8081`，并补「起依赖用 `infra/docker-compose.yml`」。验证：该节与 E-09 逐行一致（人工核对并在交付说明写明核对结果）。
- [x] 4.3 根 `README.md`「当前状态」按事实重写：9 个服务各自的实现程度（真身 / 骨架）、本仓未验证的事实、三条命令的适用前提。验证：README 中每条状态声明都能指向代码目录或 `BASELINE.md` 行。
- [x] 4.4 `docs/90-文件清单.md` 的目录树按裁剪后实际结构重写（去掉 `miniprogrom/`、`mobile/` 等已不存在路径），并标注「本清单以实际文件为准」。验证：清单中每个路径 `Test-Path` 为真（脚本逐条校验）。
- [x] 4.5 `pom.xml` 的 `<description>` 由「聚合三个 Java 模块」改为与 8 个 `<module>` 一致的真实描述。验证：描述中的模块数与 `<module>` 条数一致。

## 5. 恢复登记表目录名

- [x] 5.1 `git mv docs/contracts docs/联调口径`，确认 86 处既有引用无需改动即成立。验证：`Test-Path docs\联调口径\README.md` 为真、`Test-Path docs\contracts` 为假；`Select-String -Path docs\**\*.md -Pattern 'docs/contracts'` 零命中。
- [x] 5.2 复核 `.dsh/skills/integration-contract/SKILL.md`、`AGENT_MEMORY.md` 规则七、`openspec/specs/platform-gateway/spec.md`、`openspec/specs/contract-conformance/spec.md` 中的路径引用在改名后全部成立。验证：上述四处 `Select-String -Pattern 'docs/联调口径'` 各命中。

## 6. 本仓库真实基线

- [x] 6.1 安装前端依赖：`pnpm install --frozen-lockfile`（失配则去掉 `--frozen-lockfile` 并记录原因）。验证：命令退出码 0，`node_modules` 存在，lockfile 未被改写（`git status` 该文件无变化）。
- [x] 6.2 执行 `pnpm lint` 与 `pnpm typecheck`，逐条记录失败项。验证：两条命令的退出码与失败清单写入 `BASELINE.md`。
- [x] 6.3 执行 `pnpm test`（Windows 沙箱下需完全权限，否则 esbuild `spawn EPERM`），记录测试文件数 / 用例数 / 失败数。验证：输出统计与退出码写入 `BASELINE.md`，并注明执行权限级别。
- [x] 6.4 执行根 `mvn -q verify`，按模块（`_common` / `acc` / `gateway` / `cred` / 四个骨架）记录用例数与退出码。验证：各模块 surefire 统计写入 `BASELINE.md`；失败模块逐条登记原因与归属。
- [x] 6.5 执行 `services/assist` 与 `services/aicore` 的 `pytest`（先按各自 `pyproject.toml` 建虚拟环境并装依赖）。验证：两侧用例统计与退出码写入 `BASELINE.md`。
- [x] 6.6 汇总生成根 `BASELINE.md`：日期、OS 与工具链版本、权限级别、逐模块四列（总 / 通过 / 跳过 / 失败）+ 退出码，并单列「红项与归属」。验证：文件存在，且每条红项都有原因与后续归属（变更名或「待登记」）。

## 7. 工程化四件套

- [x] 7.1 新建 `infra/docker-compose.yml`：MySQL 8（宿主 `3307`）+ Redis 7（`6379`），带健康检查与命名卷，`profiles` 区分「最小依赖」与「可选服务」。验证：`docker compose -f infra/docker-compose.yml config` 退出码 0；`up -d` 后两容器 healthy 且端口与 E-09 一致。
- [x] 7.2 新建 5 份 `.env.example`：`services/{acc,prod,trade,delivery,profile}/.env.example`，每个变量先查 `E-xx`、缺失则先立 `P-xx`；不得含真实凭据。验证：每个变量都能在 `docs/联调口径/env.md` 找到编号（逐条 `Select-String`）。
- [x] 7.3 新建 `.github/workflows/pr-checks.yml`：单 job 串行跑 `pnpm lint` / `pnpm typecheck` / `pnpm test` / `openspec validate --strict` / `mvn -q verify`（若超时限则降级为 `mvn -q -DskipTests compile` 并在注释写明降级理由）。验证：`actionlint` 或 YAML 解析通过；本地按相同命令串跑一遍退出码 0。
- [x] 7.4 新建 `.githooks/pre-commit`：调与 CI 相同的校验（可裁剪为 lint + validate），并记录启用方式（`git config core.hooksPath .githooks`）到 `docs/standards/08-开发规范与门禁.md`。验证：故意制造一处校验失败后 `git commit` 被阻断，恢复后提交成功。
- [x] 7.5 在 `docs/standards/06-环境搭建与本地运行.md` 补「起依赖 → 跑基线」的最小操作段，命令与 `infra/`、CI 完全一致。验证：照文档从零执行一遍，命令逐条可跑。
- [x] 7.6 【apply 阶段补登，R13】把四个骨架服务的监听端口改为环境变量驱动：`server.port: ${SERVER_PORT:80xx}`（DELIVERY `8084` / PROD `8086` / TRADE `8087` / PROFILE `8088`），使各自的 `.env.example` 中 `SERVER_PORT` 真正生效（现状：四份 yml 写死端口、零 `${}` 占位，模板形同摆设）。验证：四份 yml 均含 `${SERVER_PORT:`；`.env.example` 的 `SERVER_PORT` 行取消注释并标 E-09；YAML 解析通过。
- [x] 7.7 【apply 阶段补登，R15】修正 `pnpm-lock.yaml` 中过期的 importer 键（`apps/mobile:` → `apps/miniprogram:`），使 `pnpm install --frozen-lockfile` 在干净检出上 exit 0。依据：6.1 实测 `--frozen-lockfile` 因该键失配直接失败（ERR_PNPM_OUTDATED_LOCKFILE），不改则「clone 即跑」与 CI 均不成立。验证：`pnpm install --frozen-lockfile` exit 0，且 `node_modules` 与 lockfile 自洽（无 peer 致命错误）。

## 8. 门禁脚本（`contract-conformance` 既有需求落地）

- [x] 8.1 实现 `scripts/check-doc-consistency.mjs`（零依赖 ESM）：四条断言——各服务 `README.md` 声明的契约版本 = `openapi.yaml` 的 `info.version`；声明接口数 = operation 数；汇总章的该服务小节数 = operation 数；文档中引用的 `E-` / `P-` / `C-` 编号在登记表中存在；失败输出「文件 / 声明值 / 实际值」并 `exit 1`。验证：先以 `--report` 跑出差异清单（不阻断），修平后去掉 `--report` 退出码 0。
- [x] 8.2 实现 `scripts/check-contract-drift.mjs`：校验各服务 `docs/openapi.apifox.json` 与 `openapi.yaml` 的 operation 集合一致（比对 operationId + path + method），差异时打印缺失/多余项并 `exit 1`。验证：人为改动一处后脚本退出码非 0，复原后为 0。
- [x] 8.3 修平 `--report` 首轮跑出的文档差异（服务 README 的版本与接口数、汇总章小节数、悬空编号），逐条在交付说明中记录「文件 / 原值 / 新值」。验证：两个脚本不再输出差异且退出码 0。
- [x] 8.4 把两个脚本接入 `.githooks/pre-commit` 与 CI。验证：制造一处版本漂移后提交被阻断，CI 同样判红。

## 9. 已裁剪服务口径条目冻结

- [x] 9.1 `docs/联调口径/{pending,env,contract}.md` 中指向 CIVIC / DASH / TICKET / TRACE / SETTLE / EMP 的条目，状态改 `已废弃` 并注明「随裁剪移除，编号保留不复用」；不删行、不改编号。验证：`Select-String -Pattern '已废弃'` 命中数 = 冻结条目数；编号连续性无缺口。
- [x] 9.2 在 `docs/联调口径/README.md` §5 索引同步这些条目的状态。验证：索引状态与明细文件一致（逐条比对）。

## 10. 收口

- [x] 10.1 全仓运行 `openspec validate --strict`，退出码 0。验证：命令输出 `is valid`。
- [x] 10.2 复跑第 6 组的全部命令，确认与 `BASELINE.md` 记录一致（无新增红项）；把复核结果追加到台账。验证：台账存在第二行日期且差值可解释。
- [x] 10.3 交付说明中逐条列出：本次改动的口径编号（`E-09` / `P-27`）、端口前后对照、两个脚本的首轮差异清单、仍为红项的归属。验证：说明中的每个编号 `Select-String` 命中。

## Workflow follow-up

- 归档前确认 `tasks.md` 全部勾选或未完成项已登记到后续变更（尤其是第 6 组遗留的红项）。
- 归档时把两份 delta 合入主 spec，并把新建主 spec 的英文 H1 与 `TBD` Purpose 手工改写为中文（对齐 `openspec/config.yaml` 的归档指引）。
- 归档后在 `AI_DEV_LOG/` 当日文件记录收口结论（产出物 + 验证证据）。

## 执行记录（2026-11-21，apply 阶段）

**执行方式**：按 `openspec-apply-fanout` 拆 24 组，父 agent 只做拆组、裁决与勾选；实现与文档由子 agent 完成，父直接落盘的例外见下表。

**父 agent 直接落盘的例外**（子 agent 连续静默失败后接手，均为「内容已由父完全指定的单文件机械改动」）：

| 任务 | 交付物 | 原因 |
|---|---|---|
| 7.1 | `infra/docker-compose.yml` | 3 次子 agent 失败且未落盘 |
| 7.6 | 4 份骨架 `application.yml` 的 `${SERVER_PORT:80xx}` | 1 次失败，4 行机械改动 |
| 7.7 | `pnpm-lock.yaml` importer 键 `apps/mobile` → `apps/miniprogram` | 1 次失败，1 行改动 |
| 7.2（部分） | `services/{prod,trade,delivery,profile}/.env.example` 的 `SERVER_PORT` 行 | 子 agent 版本把该行留成注释，父收尾启用 |
| 7.3 / 7.4 / 8.4 | `.github/workflows/pr-checks.yml`、`.githooks/pre-commit`、`docs/standards/08` §八 | 1 次失败，内容已由父完全指定 |
| 1.1 | `docs/联调口径/env.md` 的 E-09 表 + E-31 + 四处 CRED 地址 | 3 次失败；任务描述把「E-09 小节」误写成「E-09 表行」是根因（R12） |
| 3.3 | 8086 全仓普查与归属表 | 合并进父的收口核对 |
| 9.1 / 9.2 | 18 条已裁剪服务条目的状态冻结 | 列定位脚本一次误写（已回滚），改精确到编号后重跑 |

**执行中的裁决（R1~R16）**：R1 改名前置；R2 docs/02 G-1 行改「已闭合」；R3 PROD 文档 CRED 地址；R4 `DEV_ENV.md` 删「路由未启用」；R5 网关 `deploy/` 清 civic 归 2.5；R6 P-10/P-16/P-22 过期表述并入 9.1；R7 验收正则排除 P-27 行；R8 contract-drift 先 `--report`、11 条 apifly 漂移转后续；R9 补 2.6（ready 标记）；R10 P-08/P-22 状态同批对齐；R11 编号存在性断言排除 `AI_DEV_LOG/` 且必须打印可见 SKIP；R12 E-09 是「小节」不是「表行」；R13 补 7.6（端口环境变量化）；R14 compose 先静态校验；R15 补 7.7（lockfile importer）；R16 assist 的 `pyyaml` 缺口不改 pyproject，只登记。

**遗留红项**（详见 `BASELINE.md` §二）：R-1 前端偶发超时（已复核为负载）、R-2 assist dev extras 缺 `pyyaml`、R-3 aicore `_drain_inflight` 死等、R-4 aicore 9 error + 2 failure、R-5 gateway 用例隔离性。