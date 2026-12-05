# testdata —— 压测测试数据（「跑什么」）

本目录是 `add-load-test-harness` 变更的测试数据落位点，口径来自
`openspec/changes/add-load-test-harness/design.md` **D11**。

- 分工：`perf/` 放「怎么跑」（JMeter 计划、造数脚本、运行手册），`testdata/` 放「跑什么」（号段清单、替身映射、报文模板、重置 SQL、生成物与快照）。
- 入库分级：**确定性、可 review 的小文件入库**；**生成物与快照不入库**，由 `perf/` 脚本一键重建（见 `.gitignore` 的 `testdata/` 段）。
- 命名约定：`<域>-<规模>-<形态>.<ext>`，规模后缀必须与该文件实际行数一致（如 `mobiles-10k.csv` = 10,000 行，`wallet_flow-100k.sql` = 100,000 行）。

## 1. 目录与文件清单

| 路径 | 用途 | 是否入库 | 生成方式 | 生命周期 | 消费方 |
|---|---|---|---|---|---|
| `accounts/mobiles-10k.csv` | 10,000 个测试手机号，一条用户旅程读一行 | **入库**（确定性小文件，约 117 KB） | 规则生成，命令见 §3 | 一次性生成后长期稳定；号段规则变更时才重生成 | `perf/` JMeter 计划的 CSV Data Set Config（任务 4.1） |
| `accounts/tokens-10k.csv` | 自签令牌，仅在「跳过登录」模式下顶替真令牌 | **不入库**（`.gitignore` 已忽略） | `perf/` 脚本用测试密钥批量签发 | 每轮按需生成，轮次结束即删；**禁止入库**（等同凭据） | `perf/` JMeter 计划的可选数据源 |
| `flows/wallet_flow-100k.sql` | 流水造数（读场景预灌 10 万行） | **不入库**（生成物，`.gitignore` 已忽略） | `perf/` 造数脚本生成（任务 3.5） | 每次预灌前重建；`reset-testdata.sql` 清理后失效 | `perf/` 造数脚本输出，导入 MySQL |
| `fixtures/wiremock/` | 实名通道 WireMock stub 映射（`POST /realname/authorize`、`GET /realname/result/{bizId}`） | **入库**（手工维护的映射，任务 3.3） | 手写映射文件，WireMock `--root-dir testdata/fixtures/wiremock` 启动 | 长期；替身契约变更时同步改 | WireMock 进程（压测前置依赖） |
| `fixtures/callback-template.json` | 实名回调报文模板（`nonce`/`timestamp`/`sign` 由 JMeter 实时填充） | **入库**（任务 3.6） | 手写模板 | 长期；回调契约变更时同步改 | `perf/` JMeter 计划（JSR223 签名后发回调） |
| `reset/reset-testdata.sql` | 按测试号段清理 `account`、`realname_record`、`wallet_binding` 与测试期流水 | **入库**（任务 3.4） | 手写 SQL；**禁止 `TRUNCATE`** | 每轮开跑前执行一次，轮次结束可再执行一次 | 压测运行手册的「重置」步骤 |
| `snapshots/` | `mysqldump` 快照归档 | **不入库**（`.gitignore` 已忽略） | `mysqldump`（任务 3.5），建议命名 `<库>-<轮次>-<yyyyMMddHHmm>.sql` | 每轮结束生成，按需保留/删除，不影响仓库状态 | 压测报告的证据附件、复跑对比 |

> `fixtures/`、`reset/` 下的具体文件属于任务 3.3 / 3.4 / 3.6 的写域，本文件只登记它们的**位置、入库策略与消费方**，不预写内容。

## 2. 目录骨架与 `.gitkeep`

D11 要求五个子目录齐全。其中 `flows/`、`snapshots/` 是**生成物目录**，内容一律不入库，但目录本身要能被 clone 后直接存在，
因此放 `.gitkeep` 占位并被 `.gitignore` 白名单保留：

| 目录 | 占位方式 | 说明 |
|---|---|---|
| `accounts/` | 无需占位（已有 `mobiles-10k.csv`） | 入库小文件目录 |
| `flows/` | `.gitkeep` | 生成物；`.gitignore` 写 `testdata/flows/*` + `!testdata/flows/.gitkeep` |
| `snapshots/` | `.gitkeep` | 生成物；`.gitignore` 写 `testdata/snapshots/*` + `!testdata/snapshots/.gitkeep` |
| `fixtures/` | `.gitkeep` | 入库文件目录，子目录 `wiremock/` 随任务 3.3 建立 |
| `reset/` | `.gitkeep` | 入库 SQL 目录，`reset-testdata.sql` 随任务 3.4 建立 |

`.gitkeep` 是零字节占位文件，仅用于让空目录进入版本库，不承载任何数据。

## 3. `accounts/mobiles-10k.csv` 规格与生成

### 3.1 格式

- 编码 UTF-8 **无 BOM**，行尾 **LF**，末尾有且仅有一个换行。
- 表头 1 行 + 数据 10,000 行，共 10,001 行；单列，列名 `mobile`。
- 注意：本仓 `core.autocrlf=true`，Windows 上 checkout 后工作区文件可能显示为 CRLF（提交进库的内容仍是 LF）；JMeter 读取不受影响。
  若要连工作区也强制 LF，需由仓库维护者把 `testdata/**/*.csv text eol=lf` 登记进 `.gitattributes` —— 本组写域不含该文件，未改。
- 单列是刻意选择：JMeter 的 CSV Data Set Config 只按列序号绑定变量，单列 + 变量名 `mobile` 可避免「多一列导致变量错位」的整轮假失败；
  号码本身可以由行序推出（见 §3.2），不需要 `index` 列，也不依赖它做断言。

### 3.2 号段规则（确定性，可复现）

- 复用仓库既有测试号段的 `138` 前缀（与既有测试号码 `13800138000`、`13800001111`、`13812345678` 同段，见
  `services/acc/docs/test-plan.md` §2.4「测试号段手机号」与 `scripts/seed-acc-account.mjs` 的默认号），不新造号段。
- 精确子块：**`138-0001-0000` ~ `138-0001-9999`**，即 `mobile = "1380001" + 4 位十进制序号（0000..9999）`。
  - 首号 `13800010000`，末号 `13800019999`，共 10,000 个，天然无重复。
  - 刻意避开仓库里已占用的测试号码：`13800138000`（UT / 演练夹具）、`13800001111`（`seed-acc-account.mjs` 默认号）、
    `13812345678`、`13812348000`、`13700137000`、`13900139000` —— 它们都不落在 `1380001xxxx` 块内。
- 号码符合 ACC 的入参校验 `^1[3-9]\d{9}$`（`SessionFlow` / `RegisterFlow` 的 `MOBILE_PATTERN`），可直接走真实注册与登录。
- **清理边界**：`reset-testdata.sql` MUST 只按 `1380001xxxx` 这个精确块删除（等价条件 `mobile_hash` 由这 10,000 个号码算出），
  MUST NOT 用 `mobile LIKE '138%'` 这类宽前缀，以免误伤同段联调数据。
- 规模自洽：线程数 500 × 每线程 20 次旅程 = 10,000 次，恰好一行号码一次旅程（D4）。改线程模型时必须同步改本文件行数与文件名后缀。

### 3.3 生成命令（覆盖式，重复执行结果字节一致）

```bash
node -e "const fs=require('fs');const lines=['mobile'];for(let i=0;i<10000;i++)lines.push('1380001'+String(i).padStart(4,'0'));fs.writeFileSync('testdata/accounts/mobiles-10k.csv',lines.join('\n')+'\n','utf8');"
```

校验命令（PowerShell，输出应为 `rows=10000 unique=10000 prefixBad=0`）：

```powershell
node -e "const fs=require('fs');const d=fs.readFileSync('testdata/accounts/mobiles-10k.csv','utf8').trim().split('\n').slice(1);const bad=d.filter(m=>!/^1380001\d{4}$/.test(m));console.log('rows='+d.length,'unique='+new Set(d).size,'prefixBad='+bad.length,'first='+d[0],'last='+d[d.length-1])"
```

## 4. 生命周期

1. **建库/新环境**：直接使用入库的 `accounts/mobiles-10k.csv` 与 `fixtures/**`、`reset/**`，无需生成任何东西。
2. **每轮开跑前**：执行 `reset/reset-testdata.sql`（按 §3.2 精确块清理），再按需生成 `flows/wallet_flow-100k.sql` 预灌读场景数据。
3. **轮次进行中**：`tokens-10k.csv` 仅在「跳过登录」调试模式使用，生成后放在原地，不入库、不外传。
4. **每轮结束**：`mysqldump` 快照落 `snapshots/`；令牌 CSV 删除；`flows/` 产物按需保留一轮用于复跑对比。
5. **收工**：`git status` 必须看不到 `flows/`、`snapshots/`、`tokens-10k.csv` 的任何文件；工作区只应有入库的小文件变更。

## 5. 维护约定

- 本目录新增文件前先确认三件事：是否确定性、是否可 review、是否有明确消费方；三者缺一就不入库。
- 任何「规模后缀」与实际行数不一致即视为缺陷（例如 `mobiles-10k.csv` 只有 9,999 行）。
- 号段、列名、文件路径是跨组契约：`perf/`（任务 4.x）、`testdata/reset`（任务 3.4）、WireMock（任务 3.3）都按本文件取值；
  改动必须先改本 README，再改消费方。