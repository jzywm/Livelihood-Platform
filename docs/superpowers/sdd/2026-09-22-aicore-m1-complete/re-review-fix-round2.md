# fix-round2 限定范围独立复审报告（只读复审，2026-09-22）

> 复审范围：变更 `complete-aicore-m1` 第 0 组的**修复轮 2**。新增区间 `10cfb2c..c97febf`（`3688fdb` → `c2769f6` → `c97febf`）；整合区间 `88fad6c..c97febf`。
> 复审者无该会话历史；被评审方的自述（`fix-round1-report.md` / `progress.md`）与控制者自述一律**不采信**，每条结论均来自本轮实跑命令。
> 唯一写入：本文件。未 `add/commit/checkout/merge/stash/reset/switch/push`，未创建/修改/删除其他文件。未跑完整测试套件（仅只读 git / 只读读文件 / `openspec validate`）。

## 摘要（先给结论）

- **12 条发现：12 ADDRESSED / 0 NOT ADDRESSED / 0 PARTIAL**（`M-3` 已由 PARTIAL 转 ADDRESSED）。
- **修复轮质量：`Approved with Minor`**
- **NB-1 硬验收：通过** —— 域外命中数 **0**。
- **新破坏计数：1**（均为文档级、零功能/零证据风险）：`fix-round1-report.md:4`、`:101`、`:175` 三处把 HEAD 相对命令（`git log -1` / `git diff --name-only 88fad6c..HEAD`）冻结为会失效的字面值，在 `3688fdb` 与 `c97febf` 上均已不可机械复现（与 round1 的 `NB-2` 同一类，见 §⑤ `NB-R2-1`）。结构化新破坏（白名单 / 空白闸 / validate / status / reflog）= **0**。

---

## ① 复审方法（本轮实跑的命令）

工作区 `D:\progrom`；shell：PowerShell 5.1；解释器按派单（本轮**未**动用解释器，无 YAML 解析需求）。**未跑**测试套件。

| # | 命令（要点） | 实测结果 |
|---|---|---|
| 1 | `git log -5 --format='%h %p %s'`；`git reflog -8` | 父链线性 `88fad6c→97846b7→76e7613→8570cc8→10cfb2c→3688fdb→c2769f6→c97febf`；reflog 8 条全为 `commit:`，**无 `commit (amend)` / reset / rebase / checkout** |
| 2 | `git diff --check 88fad6c c97febf`（NB-1 硬验收） | 退出码 **2**、原始 **14** 行、报错行 **7**、涉及文件 **1**、**域外 0**（详见 §②） |
| 3 | 同闸对 5 个区间复跑 | `88fad6c..10cfb2c` = 14/2/域外 7（整改前基线）；`88fad6c..3688fdb` = 7/1/**0**；`88fad6c..c2769f6` = 7/1/**0**；`88fad6c..c97febf` = 7/1/**0** |
| 4 | `git diff --name-only 3688fdb c97febf -- docs/.../evidence/` | **空（COUNT=0）** ⇒ 最后两提交零证据改动 |
| 5 | `git diff --name-status 10cfb2c c97febf` | **3** 项：`A .../evidence/fix-round2-gate1-diff-check.txt`、`M .../fix-round1-report.md`、`M .../progress.md` ⇒ round2 对 `evidence/` **只新增不修改** |
| 6 | `git diff --name-only 88fad6c c97febf` | **17** 个路径，全部落在白名单（16 个 round1 路径 + 新增 `evidence/fix-round2-gate1-diff-check.txt`） |
| 7 | 白名单否定检查（同上区间） | `services/aicore/src`、`services/aicore/tests` = **空**；`services/aicore/docs/openapi.apifox.json` = **空**；`.githooks` + `AGENT_MEMORY.md` + `docs/agent-sdlc-standard` = **空**；`services/**` 仅命中 `services/aicore/docs/README.md` |
| 8 | `openspec validate --all --strict` | 末行 `Totals: 8 passed, 0 failed (8 items)`，退出码 **0** |
| 9 | `git status --porcelain --untracked-files=no` | 恰好 **9** 行 = 用户 8 个无关改动（`.githooks/{README.md,commit-msg,pre-commit}`、`AGENT_MEMORY.md`、`docs/agent-sdlc-standard/**` ×4）+ `progress.md` 的「停止点」未提交改动（`git diff` 实测 `+20` 行，纯追加） |
| 10 | 独立复跑 M-4 闸：`git diff --check a5c05d3^1 a5c05d3` | 退出码 2、原始 **416** 行、报错行 **208**、涉及文件 **7**、**域外 0** ⇒ 与 `evidence/m4-diff-check-208.txt` 头部断言逐项相同 |
| 11 | `evidence/*` 全部 8 个文件读前 3 字节 | 全部 **UTF-8 无 BOM**（含 round2 新增件） |
| 12 | 逐条复核 12 条发现的落点（读文件 + `grep` 带行号） | 见 §④ 表；`grep` 实测 `转承登记` = **9** 行（`:187/199/208/218/227/245/254/264/273`，6+4+4+4+13+4+5+4+6 = **50**） |
| 13 | `git diff --name-only 88fad6c 10cfb2c` / `88fad6c 3688fdb` / `88fad6c HEAD` | **16** / **17** / **17** ⇒ round1 的 16 正确，但 `..HEAD` 形式在 `3688fdb` 起即为 17（见 `NB-R2-1`） |
| 14 | `git show --stat 3688fdb / c2769f6 / c97febf` | `3688fdb` = 3 files, `+88 −23`（与报告 `:216` 自述一致）；`c2769f6` = 1 file `+16`；`c97febf` = 2 files `+5 −5` |

> 说明：PowerShell 5.1 下 `Get-Content` 读无 BOM 的 UTF-8 会按 ANSI 解码出乱码，故凡涉中文行一律改用行号可靠的 `read` / `grep` 工具取数；§② 的计数器用程序统计（`-match 'trailing whitespace'`），不引自述。

---

## ② NB-1 硬验收（最重要）

### 2.1 命令与原始输出

```
PS> git diff --check 88fad6c c97febf
EXITCODE=2
TOTAL_LINES=14
docs/superpowers/sdd/2026-09-22-aicore-m1-complete/evidence/group0-integration-no-env.txt:7: trailing whitespace.
+····
docs/superpowers/sdd/2026-09-22-aicore-m1-complete/evidence/group0-integration-no-env.txt:9: trailing whitespace.
+····
docs/superpowers/sdd/2026-09-22-aicore-m1-complete/evidence/group0-integration-no-env.txt:12: trailing whitespace.
+····
docs/superpowers/sdd/2026-09-22-aicore-m1-complete/evidence/group0-integration-no-env.txt:17: trailing whitespace.
+····
docs/superpowers/sdd/2026-09-22-aicore-m1-complete/evidence/group0-integration-no-env.txt:19: trailing whitespace.
+····
docs/superpowers/sdd/2026-09-22-aicore-m1-complete/evidence/group0-integration-no-env.txt:29: trailing whitespace.
+····
docs/superpowers/sdd/2026-09-22-aicore-m1-complete/evidence/group0-integration-no-env.txt:33: trailing whitespace.
+tests\integration\test_submit_mysql.py:427:· (行尾 1 个空格，以 · 占位)
```

（以上为标准输出**全部 14 行**；报错行与内容行成对出现，见 §③ B1。**表示约定**：`·` = 1 个行尾空格占位符，**不是**字面字符——本报告位于 `evidence/` 之外，按 `R-M10`（`progress.md:98-102`）MUST NOT 复制带行尾空白的逐字输出；逐字原文（含真实行尾空白）见 `evidence/fix-round1-gate1-cached-check.txt` 与 `evidence/group0-integration-no-env.txt`，本报告写入后自检行尾空白命中 = 0。）

### 2.2 计数口径

| 指标 | 实测值 |
|---|---|
| 退出码 | **2**（有空白错误即为 2；非 0，未当「通过」） |
| 原始输出行数 | **14**（= 报错行 7 + 内容行 7） |
| 报错行数 | **7**（全部 `trailing whitespace.`） |
| 涉及文件（去重） | **1** |
| 每文件命中行数 | `docs/superpowers/sdd/2026-09-22-aicore-m1-complete/evidence/group0-integration-no-env.txt` = **7**（`:7/:9/:12/:17/:19/:29/:33`） |
| 域外（非 `evidence/`）命中行数 | **0** |

### 2.3 判定

- **「100% 落在 `evidence/` 下」：成立**。7 个报错行同一文件、同一目录；域外命中 **0** 行（逐行过滤 `-notmatch '2026-09-22-aicore-m1-complete/evidence/'` 输出为空）。
- 整改前同一口径（`88fad6c..10cfb2c`）实测为 **14 报错行 / 2 文件 / 域外 7 行**（`fix-round1-report.md:121/123/125/127/129/131/133`），与 round1 复审 `NB-1` 的记载一致；round2 把这 7 行域外命中清零，**整改生效**。
- **证据保真：通过**。`git diff --name-only 3688fdb c97febf -- docs/.../evidence/` = **空**；且 `git diff --name-status 10cfb2c c97febf` 显示整个 round2 区间对 `evidence/` 只有 `A`（新增 round2 自查归档）而无 `M` ⇒ **没有任何既有 `evidence/*.txt` 逐字内容被改动**，不存在「为消空白而改证据」的伪造行为，MUST NOT 未被触碰。
- 另核：round2 自身区间 `git diff --check 10cfb2c c97febf` 与 `git diff --check 3688fdb c97febf` 均 **退出码 0、输出 0 行** ⇒ round2 未引入任何新的空白命中。

---

## ③ 4 项处置裁决（逐项给 文件:行 证据）

| # | 要求 | 裁决 | 证据（文件:行） |
|---|---|---|---|
| **B1** | 闸①引用改为「报错行清单 + 指向唯一逐字归档」，不再复制带行尾空白的内容行 | **ADDRESSED** | `fix-round1-report.md:117` 明写「原文**逐字**（含行尾空白）见 `evidence/fix-round1-gate1-cached-check.txt`（该文件为唯一逐字归档；本报告不再复制一份带行尾空白的引用…）」；`:119-121` 只保留报错行清单表（`:7/:9/:12/:17/:19/:29/:33`，共 7 行）；`:123` 给出退出码与去向。原 `:120-134` 的 `+    ` / `+tests\...:427: ` 内容行已在树中消失 —— 由 §② 的全局闸（域外 0）机械证明 |
| **B2** | `progress.md` 关于「集成段恰好只红 1 条」收窄（单条已归档 / 整段未归档不入证据链） | **ADDRESSED** | `progress.md:75`：「⇒ 自此可复核的是「**该单条用例在无口令下必红**」这一条（同一解释器、主树、无环境变量）；「集成段**整段恰好只红 1 条**」**未归档、不入证据链**（本条证据只覆盖单条运行，`1 failed` 不能推出整段红数）」；归档件 `evidence/group0-integration-no-env.txt` 末行实测 `1 failed, 2 warnings in 0.71s`（单条），与该收窄一致 |
| **B3** | `progress.md` 的「域外 0 / 唯一非零来源」限定到 `97846b7` 暂存区口径；新增轮级纪律 `R-M10` 可执行 | **ADDRESSED** | `progress.md:88`：「**本条口径仅指提交 `97846b7` 的暂存区检查**（`git diff --cached --check`，暂存区 = 该提交内容）：该次报错行 **7/7** 全在该 evidence 文件内、域外 **0**。**轮级区间**（`88fad6c..10cfb2c`）的分布不适用本条，见 `re-review-fix-round1.md` 的 **NB-1** 与本台账 **R-M10** 的整改」；`progress.md:98-102` 为 R-M10：纪律句 + `MUST NOT` + 「本次违反与整改」+ 「若判错代价」，可执行性由本轮独立复跑佐证（`git diff --check 88fad6c 3688fdb` → 域外 0） |
| **B4** | 报告头部自述 HEAD/父提交与 `88fad6c..HEAD` 路径数按实况更正（16 个） | **ADDRESSED（实质）/ 附带 1 类残留** | `fix-round1-report.md:4` 已改为「`fix-round1-report.md` 自身所在提交 = `8570cc8`（其父 `76e7613`）；其后另有报告补充提交 `10cfb2c`（其父 `8570cc8`）」——两条历史事实经 `git log --oneline -- <该文件>` 与父链核对**为真**（`8570cc8` 父 `76e7613`、`10cfb2c` 父 `8570cc8`）；`:101` 已改为「区间 `88fad6c..10cfb2c` 共 **16** 个路径」——`git diff --name-only 88fad6c 10cfb2c` 实测 = **16**，**数字为真**。**残留**：`:4` 引用的 `git log -1 --format='%h %p %s'` 冻结输出与非限定的 `88fad6c..HEAD` 计数在 HEAD 上均已失效（见 §⑤ `NB-R2-1`） |

**附带确认（非本轮要求，顺手核）**：`fix-round1-report.md:216` 关于 round2 的自述「`3688fdb`（其父 `10cfb2c`；3 files changed, 88 insertions(+), 23 deletions(-)）」与 `git show --stat 3688fdb` **逐项相同**；`:218` 「本节文字不含对本节所在提交自身哈希的引用」——本节只引用 `3688fdb`（它提交之后的提交），**为真**。

---

## ④ 12 条发现的最终态

| 条 | 最终态 | 本轮独立复核的落点（文件:行 / 提交） |
|---|---|---|
| **I-1** | **ADDRESSED** | `tasks.md:14`（0.3③ 带 R-M4 登记项 + 指路）、`:15`（0.4 后半同处置）、`:54`（`10.3` 前置裁定「先改契约再改代码」）、`design.md:56`、`contract-appendix-crosscheck.md:66`（结论行「实测无 scheme … 0.4 后半按登记项处置」）；提交 `97846b7` |
| **M-1** | **ADDRESSED** | `design.md:143`（已提交仓内无脚本；本机 `.dsh/regen-apifox.cjs` + `DIFF (len existing=422343 vs regenerated=428137)`）、`tasks.md:111`（`--write` 后 dry-run 报 `MATCH` 的验收句）；`openapi.apifox.json` 在本轮所有区间**零命中** |
| **M-2** | **ADDRESSED** | `tasks.md:16`（每组一条组级登记、9 条覆盖 50 条）；`grep` 实测 `转承登记` = **9** 行、合计 **50**；`openspec validate` = `8 passed, 0 failed` |
| **M-3** | **ADDRESSED**（由 PARTIAL 转正） | 原发现 = 无原始红输出；`evidence/group0-integration-no-env.txt` 已归档真实 pytest 输出（末行 `1 failed, 2 warnings in 0.71s`）；round1 判 PARTIAL 的**连接句**已在 `progress.md:75` 收窄为「该单条用例…必红；整段红数未归档、不入证据链」；`evidence/` 在 round2 零改动（§② 2.3） |
| **M-4** | **ADDRESSED** | `group0-review-package.md:507`（208 报错行 / 域外 0）、`:508`（原「0」成因）、`:509`（涉及文件 7）、`:512`（指向新证据）；本轮**独立复跑** `git diff --check a5c05d3^1 a5c05d3` = 退出码 2 / 原始 416 / 报错 **208** / 文件 **7** / 域外 **0** |
| **M-5** | **ADDRESSED** | `tasks.md:17`（「零**未标注**残留」+ 三处行号）；`grep` 实测 `失败转人工`/`429`/`v1.1.0` 命中 `:65`（三处）与 `:72`（否定句），与验收句**逐项相同** |
| **M-6** | **ADDRESSED** | `final-handover.md:100`（「**第 1、2、8 项**…（`1` → `15.1`、`2` → `15.2`、`8` → `15.8`）」+ 其余 10 项对应 `15.3…15.14`） |
| **M-7** | **ADDRESSED** | `services/aicore/docs/README.md:101`（「path **10 个，均为前端接口**；服务端间 **3 个不在此列**，见文末 `x-external-interfaces`」） |
| **M-8** | **ADDRESSED** | `evidence/group0-interpreter-proof.txt`（解释器绝对路径 + `-c "import aicore;print(aicore.__file__)"` 真实回显 + `PYTHONPATH` 口径）；`evidence/group0-default.txt:1-2` 为 `#` 开头标注、`:3` 起才是原始捕获输出；`progress.md:92-93` 登记 |
| **N-1** | **ADDRESSED** | `final-handover.md` 读序实测 `## 1.`:9 → `## 2.`:26 → `## 3.`:41 → `## 4.`:55 → `## 5.`:77 → `## 6.`:91` |
| **N-2** | **ADDRESSED** | `final-handover.md:68`（「**43 → 160 处 `$ref` 全部可解析**；口径：**含跨文件 `$ref`**——内部 55 / 跨文件 105 = **160**」） |
| **N-3** | **ADDRESSED** | `group0-review-package.md`（512 行）与 `review-group0.md` 均已入库，且出现在 `git diff --name-only 88fad6c c97febf` 中 |

**汇总：12 ADDRESSED / 0 NOT ADDRESSED / 0 PARTIAL。** 本轮未发现任一 ADDRESSED 项被 round2 的改动反向破坏（round2 只动 3 个文件，其中 2 个非权威计划文件，且 §③ B1–B3 的收窄均朝「更可复核」方向）。

---

## ⑤ 新破坏（只看 round2 区间 `10cfb2c..c97febf`）

### D1 路径白名单：**通过**

- `git diff --name-status 10cfb2c c97febf` = **3** 项，全部在 `docs/superpowers/sdd/2026-09-22-aicore-m1-complete/**` 白名单内：
  `A .../evidence/fix-round2-gate1-diff-check.txt`、`M .../fix-round1-report.md`、`M .../progress.md`。
- 零命中：`services/aicore/src|tests`、其他服务、`services/aicore/docs/openapi.apifox.json`、用户 8 个无关文件（`.githooks/**`、`AGENT_MEMORY.md`、`docs/agent-sdlc-standard/**`）。
- 整合区间 `88fad6c..c97febf` = **17** 个路径，逐项均在白名单（16 + round2 新增证据 1）。

### D2 空白闸：**通过** —— `git diff --check 10cfb2c c97febf` 与 `+3688fdb` 均退出码 **0**、输出 **0** 行。

### D3 `openspec validate --all --strict`：**通过** —— 末行 `Totals: 8 passed, 0 failed (8 items)`，退出码 0。

### D4 `git status --porcelain --untracked-files=no`：**通过** —— 只剩用户 8 个 + 台账「停止点」改动（9 行，`+20` 纯追加），无 `services/**` 工作区改动。

### D5 无 `--amend` / reset / rebase：**通过** —— `git reflog -8` 8 条全为 `commit:`；`git log -5 --format='%h %p %s'` 父链线性无 merge/分叉。

### D6 证据编码：**通过** —— `evidence/` 下 8 个文件全部 UTF-8 **无 BOM**（含 round2 新增件）。

### NB-R2-1（本轮唯一新破坏，文档级）：HEAD 相对命令被冻结为会失效的字面值（3 处）

- `fix-round1-report.md:4`：引用 `git log -1 --format='%h %p %s'` → `10cfb2c 8570cc8 docs(...)`。实测 HEAD 为 `c97febf` 时该命令输出 `c97febf c2769f6 …`；在该行落地的提交 `3688fdb` 上输出 `3688fdb 10cfb2c …` ⇒ **在该行自己的提交里即已失效**。
- `fix-round1-report.md:101` 与 `:175`：引用 `git diff --name-only 88fad6c..HEAD | Measure-Object` 计数 = **16**。实测 `88fad6c..3688fdb` = **17**、`88fad6c..c97febf` = **17**（新增证据文件使其比 `10cfb2c` 时多 1）⇒ 命令与其冻结值不一致。
- **性质**：与 round1 的 `NB-2` **同一类**（「报告里不可机械复现的数字/命令引用」，`re-review-fix-round1.md:118`），且落在 round1 点名要求更正的同两行上；round2 更正了**数字与历史事实**（16 与两处父提交均为真），却保留了 `..HEAD` / `git log -1` 这种「写下即会漂移」的引用形式。同一文件 `:218` 已声明「本节不含对本节所在提交自身哈希的引用」，说明该教训已被识别，但 `:4` / `:101` / `:175` 未同步落实。
- **影响面**：**零**。它不涉及任何技术结论、不改变 §② 的域外 0、不动 `evidence/`、不影响 `M-1…M-4` 等实质数字（`:101` 的 16 对 `88fad6c..10cfb2c` 为真，可机械核验）。故计为 **Minor**，非 Critical/Important。
- **最小整改（1 次提交、3 行）**：把 `:4` 的输出行改为「（写 8570cc8/10cfb2c 两处父链时的 `git log -1` 输出，见父链 `git log --format='%h %p'`）」或直接删除该引用行；把 `:101` / `:175` 的 `88fad6c..HEAD` 改为 `88fad6c..10cfb2c`。

---

## ⑥ 判定

- **12 条：12 ADDRESSED / 0 NOT ADDRESSED / 0 PARTIAL**（`M-3` 由 PARTIAL 转 ADDRESSED）。
- **修复轮质量：`Approved with Minor`**
- **NB-1 硬验收：通过，域外命中数 = 0**（7 报错行 / 1 文件 / 全部 `trailing whitespace.` / 全部在 `evidence/` 下）；**既有 `evidence/*.txt` 逐字内容零改动**，无伪造证据。
- **新破坏计数：1** —— `NB-R2-1`（`fix-round1-report.md:4`、`:101`、`:175`，3 处 HEAD 相对命令的冻结引用；结构化新破坏 0）。
- **为何是 `Approved with Minor` 而非 `Changes requested`**：round1 提出的 4 项整改**全部实质落地**（B1 域外 7 → 0、B2/B3 两处台账口径收窄且新增可执行的 R-M10、B4 的数字与父链按实况更正为真），硬验收与全部结构性闸（白名单 / validate / status / reflog / 无 `src|tests` / 无 amend / 无 push / 证据 UTF-8 且未被改）**全过**；唯一残留是与 round1 `NB-2` 同类的 3 处命令引用漂移，属纯文档、零功能与零证据链风险，且不推翻任何实质结论。按本仓「不可机械复现的引用即缺陷」的尺度，**建议**在下一轮（或销第 0 组前的收尾提交）顺手修掉这 3 行，但**不构成阻断**，无需重做或回退。
- **对控制者的直接建议**：① 可将第 0 组按 `Approved` 处置并销项，同时把 `NB-R2-1` 的 3 行作为收尾提交一并修掉（避免第三次同类漂移）；② 收尾入库时注意 `progress.md` 的「停止点」节与 `re-review-fix-round1.md` / `fix-round1-review-package.md` / 本报告均**尚未入库**（本轮只读，未提交）；③ 若入库本报告与 round1 复审报告，需先重跑 `git diff --check <区间>`（这两份报告本身也不得含行尾空白，否则会重演 `NB-1`）。

---

### 附：本报告的只读边界

本轮只执行了只读 git（`log/show/diff/status/reflog/rev-parse` 与 `diff --check`/`--name-only`/`--name-status`/`--stat`）、只读文件读（`read` / `grep` / 只读字节检查）与 `openspec validate --all --strict`；**未**执行 `add/commit/checkout/merge/stash/reset/switch/push`，**未**跑测试套件，**未**改动任何既有文件（含 `evidence/*`、`.probe*`、`.review-*`）。唯一写入为本文件 `docs/superpowers/sdd/2026-09-22-aicore-m1-complete/re-review-fix-round2.md`。
