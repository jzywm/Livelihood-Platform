# fix-round1 独立复审报告（只读复审，2026-09-22）

> 复审范围：变更 `complete-aicore-m1` 第 0 组的**修复轮 1**，区间 `88fad6c..10cfb2c`（4 个提交：`97846b7` / `76e7613` / `8570cc8` / `10cfb2c`）。
> 复审者无该会话历史；被评审方的自述（`fix-round1-report.md`、`progress.md`）一律**不采信**，每条结论都来自本轮实跑命令。
> 唯一写入：本文件。未 `add/commit/checkout/merge/stash/reset/switch/push`，未创建/修改/删除其他文件。未跑完整测试套件。

## 判定（摘要）

- **12 条发现：11 ADDRESSED / 0 NOT ADDRESSED / 1 PARTIAL**
- **修复轮质量：`Changes requested`**
- **新破坏计数：2** —— `NB-1` 空白闸命中行 50% 落在 `evidence/` 之外（7 行 / 1 文件，直接违反「100% 必须在 `evidence/` 下」的豁免纪律，并使 `progress.md:88` 的「域外 0」在轮级为假）；`NB-2` 交付物 `fix-round1-report.md` 的自述与 HEAD 不符（`git log -1` 已不是本报告所在提交）。
- 两条新破坏都是**纯文档级、零功能风险**，改 2 处即可（见 §③ 的「最小整改」）。

---

## ① 复审方法（本轮实跑的命令）

解释器：`D:\progrom\.worktrees\aicore-architecture\services\aicore\.venv\Scripts\python.exe`；shell：PowerShell 5.1；工作区 `D:\progrom`。**未跑**测试套件。

| # | 命令（要点） | 实测结果 |
|---|---|---|
| 1 | `git log --oneline 88fad6c..10cfb2c`；`git log -4 --format='%h %p %s'` | 4 个提交，父链线性 `88fad6c→97846b7→76e7613→8570cc8→10cfb2c`；无 merge/分支点 |
| 2 | `git reflog -8` + 读 `.git/logs/HEAD`、`.git/logs/refs/heads/**` | 窗口内只有 `commit:`，**无 `commit (amend)`、无 reset/rebase/checkout** |
| 3 | `git cat-file -t a067b52` / `git show --stat a067b52` | **`fatal: Not a valid object name`** ⇒ 早期报告里写的 `a067b52` 从未在库中存在（见 §④-7） |
| 4 | `git diff --name-only 88fad6c 10cfb2c` | **恰好 16 个**，与白名单逐项相同（见 §③ B2） |
| 5 | `git diff --check 88fad6c 10cfb2c` + 逐行归类 | 输出 **28 行 = 14 个报错行 + 14 个内容行**，涉及 **2** 个文件；**7 行（50%）在 `evidence/` 之外**（见 §③ B1） |
| 6 | `git diff --check a5c05d3^1 a5c05d3`（独立复跑） | 报错行 **208**、涉及文件 **7**、域外 **0** —— 与 `evidence/m4-diff-check-208.txt` 头部断言**逐项相同** |
| 7 | 对 `evidence/m4-diff-check-208.txt` 做「归档 vs 实跑」逐行比对（UTF-8 读、按 `\r\n\|\r\|\n` 切分） | 归档原始段 **416 行 = 实跑 416 行**，逐行 `TrimEnd(' ')` 后 **mismatch = 0** ⇒ 归档内容「仅去行尾空白」成立、无缺行 |
| 8 | `git diff --quiet f5c70e1 -- docs/.../2026-09-20-aicore-ocr-k01/evidence/` | 退出码 **0** ⇒ M-4 的「与 `f5c70e1` 逐字节相同」为真 |
| 9 | `node .dsh/regen-apifox.cjs aicore`（**dry-run，无 `--write`**） | `aicore: DIFF (len existing=422343 vs regenerated=428137)`、`first diff at offset 4071` —— 与 `design.md:143` 所写一致；跑后 `git status` 中 apifox **未被触碰** |
| 10 | `git diff --name-only 88fad6c 10cfb2c -- services/aicore/docs/openapi.apifox.json` | **空** ⇒ 产物未手改 |
| 11 | `git diff --name-only 88fad6c 10cfb2c -- services/aicore/src services/aicore/tests` | **空** ⇒ 零 `src/tests` 改动 |
| 12 | `git diff --name-only 88fad6c 10cfb2c -- .githooks AGENT_MEMORY.md docs/agent-sdlc-standard` | **空** ⇒ 用户 8 个无关文件零命中 |
| 13 | `git status --porcelain --untracked-files=no` | 只剩 8 行 ` M`（`.githooks/README.md`、`.githooks/commit-msg`、`.githooks/pre-commit`、`AGENT_MEMORY.md`、`docs/agent-sdlc-standard/**` 4 个） |
| 14 | `openspec validate --all --strict` | 末行 `Totals: 8 passed, 0 failed (8 items)`，退出码 **0** |
| 15 | 16 个 `services/*/docs/openapi.yaml` 逐个查 `securitySchemes` | 只有 `services/_common/openapi.yaml:14` 命中；其余 15 个 **0** ⇒ `tasks.md:14`/`design.md:56`/`crosscheck:66` 的 R-M4 事实为真 |
| 16 | 读 `services/_common/openapi.yaml:13-15` | `components:` / `securitySchemes:` / `bearerAuth:` ⇒ `10.3` 写的 `_common/openapi.yaml:14` 定位**正确** |
| 17 | 用指定的 venv 解释器解析 `services/aicore/docs/openapi.yaml` | `paths = 10`（`/aicore/kitchen/anomalies` 为 **GET**）、`x-external-interfaces.endpoints = 3`（`kitchen/anomalies` **POST**、`risk/scan` POST、`habit/summarize` POST）、`components` 只有 `schemas` |
| 18 | `Select-String` 计数：`implement-aicore-service/tasks.md` 的 `转承登记` | **9** 行组级登记（`:187/199/208/218/227/245/254/264/273`），声明 6+4+4+4+13+4+5+4+6 = **50** ⇒ `tasks.md:16` 新验收句成立 |
| 19 | `Select-String` 计数：`add-m1-core-capabilities/tasks.md` 的 `失败转人工`/`429`/`v1.1.0` | **1 / 2 / 1**，行号 `:65`（三处）与 `:72`（否定句）⇒ `tasks.md:17` 新验收句与行号**逐项命中** |
| 20 | 逐文件核 BOM 与行尾 | 16 个改动文件**全部无 BOM**；`group0-review-package.md` = CRLF(512)、`group0-default.txt`/`group0-integration-no-env.txt`/`group0-interpreter-proof.txt` = CRLF，其余 = LF —— 与 `fix-round1-report.md:8` 的自述一致 |
| 21 | 行号抽查：`tasks.md` L14/15/16/17/54/111、`design.md` L56/143、`README.md` L101、`final-handover.md` L100、`crosscheck.md` L66、`progress.md` L75 | 与修复报告 §① 声称的行号**全部相符** |
| 22 | 读 `evidence/group0-integration-no-env.txt` 尾部 + `Select-String 'conftest'` | 末行 `1 failed, 2 warnings in 0.71s`；`L44 E KeyError: 'DSH_IT_MYSQL_PASSWORD'`、`L35 tests\conftest.py:847: in integration_settings`；`services/aicore/tests/conftest.py:847 = mysql_password=os.environ["DSH_IT_MYSQL_PASSWORD"]` ⇒ 证据自洽 |
| 23 | 读 `evidence/fix-round1-gate1-cached-check.txt` 全文 | 头部 3 行 `#` 声明「仅去掉行尾空白/见 R-M9」；正文 14 行 = 7 报错行 + 7 内容行，行号 `7/9/12/17/19/29/33` —— 与 `git diff --check 88fad6c 10cfb2c -- <该文件>` 实测行号**逐一相同** |
| 24 | `git status -sb` + `git for-each-ref refs/remotes` | 本地 `10cfb2c` 领先 `origin/feature/accountsfunds开发`（`3e055d2`）**123** 个提交 ⇒ 远端不含本区间，无 push 痕迹 |

---

## ② 12 条发现逐条裁决

| 条 | 裁决 | 关键证据（文件:行 / 提交） | 说明 |
|---|---|---|---|
| **I-1** | **ADDRESSED** | `tasks.md:14`（0.3③）、`:15`（0.4 验证句）、`:54`（`10.3` 前置裁定）、`design.md:56`、`crosscheck.md:66`；提交 `97846b7` | 四处计划权威文件全部回写：0.3③ 与 0.4 后半改成「按 **登记项** 处置（R-M4…）」并**带指路**（`progress.md` 的 R-M4 + `crosscheck.md` 末尾结论行）；`10.3` 增【前置裁定（R-M4）】「开工前 MUST 先裁定…先改契约再改代码」；`crosscheck.md:66` 补了头名核对结论（无 `securitySchemes` ⇒ 同 R-M4）。**未删除验收项**：0.3 仍是五项 + 契约用例，0.4 仍要求逐字段记录 + 头名结论（diff `+8/-8`，无目标侧独有内容丢失）。降级属**带指路的登记项**，且与原报告 I-1「建议」的措辞一致。R-M4 事实本轮独立复核为真（§① #15/#17）。 |
| **M-1** | **ADDRESSED** | `design.md:143`、`tasks.md:111`；`openapi.apifox.json` 未改动 | `design.md:143` 改为「已提交仓内确无脚本；本机 `.dsh/regen-apifox.cjs`（被 gitignore）且 node 可用，dry-run 实测 DIFF…」——本轮**独立复跑 dry-run** 得到逐字相同的 `DIFF (len existing=422343 vs regenerated=428137)` / `first diff at offset 4071`；`15.11` 验收句已写明「`--write` 后同脚本 dry-run 报 `MATCH`」；产物零改动（§① #9/#10）。 |
| **M-2** | **ADDRESSED** | `tasks.md:16` | 「每条」→「每组带一条转承登记行（9 条组级登记覆盖 50 条任务）且指向本变更，`openspec validate --all --strict` 全绿（8 passed / 0 failed）」。本轮实测登记行 = **9**、合计 **50**、validate 末行 `8 passed, 0 failed`（§① #14/#18）。 |
| **M-3** | **PARTIAL** | 新增 `evidence/group0-integration-no-env.txt`（59 行）、`progress.md:75` | **已归档**原始红输出（真实 pytest 输出、末行 `1 failed, 2 warnings in 0.71s`、`KeyError` 与 `tests\conftest.py:847` 均在，§① #22）⇒ 原发现「无原始输出」已消除。**但** `progress.md:75` 仍写「⇒ 「集成段**恰好只红 1 条**」这一句自此可复核」：该证据只覆盖**单条**用例（`1 failed`），并未证明整段红数 = 1；`fix-round1-report.md:168` 自己也承认「整段 + 不注入」需另跑一次才可证。故「可复核」的**连接句**与证据范围不符 ⇒ 判 PARTIAL。 |
| **M-4** | **ADDRESSED** | `group0-review-package.md:507/509/512`、新增 `evidence/m4-diff-check-208.txt` | `:507` 已改为「报错行数 = **208**（全部 `trailing whitespace.`，100% 落在 `2026-09-20-aicore-ocr-k01/evidence/`，域外 0）」，`:509`「涉及文件（去重）: 7」，`:512` 指向新证据。本轮**独立复跑**该闸得 208/7/0，且归档与实跑**逐行比对 mismatch=0**（§① #6/#7/#8）；`m4-diff-check-208.txt` 头部的逐文件计数（175/15/12/2/2/1/1）与实跑**逐项相同**。 |
| **M-5** | **ADDRESSED** | `tasks.md:17` | 「零残留」→「零**未标注**残留（标注形式符合 R55）」，并给出 `失败转人工` 1 处（`:65`）、`429` 2 处（`:65` + `:72`）、`v1.1.0` 1 处（`:65`）。本轮实测计数与行号**逐项命中**（§① #19）。 |
| **M-6** | **ADDRESSED** | `final-handover.md:100`、`tasks.md:101/102/108`、`:103~114` | 已补「**第 1、2、8 项**由…承接（`1` → `15.1`、`2` → `15.2`、`8` → `15.8`）」并把原 10 项补成 `15.3`…`15.14`。逐项核对映射：§4 第 1 项（形状前提断言）= `15.1`、第 2 项（helper 命名）= `15.2`、第 8 项（历史报告只登记映射表）= `15.8`，另抽查第 3/4/5/6/7/9/10/11/12/14 项分别对上 `15.3/15.4/15.5/15.6/15.7/15.9/15.10/15.11/15.12/15.14`，**无错号**。 |
| **M-7** | **ADDRESSED** | `services/aicore/docs/README.md:101` | 括号改为「path **10 个，均为前端接口**；服务端间 **3 个不在此列**，见文末 `x-external-interfaces`）」，`/aicore/habit/summarize` 不再被算进 `paths`。实测 `paths=10` 且不含 `habit/summarize`（§① #17）。 |
| **M-8** | **ADDRESSED** | 新增 `evidence/group0-interpreter-proof.txt`（16 行）、`evidence/group0-default.txt` 顶部 2 行 `#` 标注、`progress.md:92` | 证明文件含**真实命令与回显**（`PS> … -c "import aicore;print(aicore.__file__)"` → worktree `src`；另给主树等价读数与 `pyproject.toml:93 pythonpath=["src"]` 的口径推理），`group0-default.txt` 顶部有 2 行显式标注且声明「以下为原始 pytest 捕获输出」，标注以 `#` 开头、**未混入**捕获内容。原发现「取证文件里没有证明行」已消除。 |
| **N-1** | **ADDRESSED** | `final-handover.md:77`（`## 5.`）、`:91`（`## 6.`） | 读序恢复 §1(:9) → §2(:26) → §3(:41) → §4(:55) → §5(:77) → §6(:91)；§1…§5 原序原内容不变，新节整块移到其后（diff 为纯移动，未重编号）。 |
| **N-2** | **ADDRESSED**（附带） | `final-handover.md:68` | 已改为「**43 → 160 处** `$ref` 全部可解析；口径：含跨文件 `$ref`——内部 55 / 跨文件 105 = 160」。原报告列为 Nit 的第 2 条，一并处置且措辞可机械核对。 |
| **N-3** | **ADDRESSED** | 提交 `97846b7`；`git ls-files --error-unmatch …` | `group0-review-package.md` 与 `review-group0.md` 均已入库（`87/160` 行、`??` 消失），并在 `git diff --name-only 88fad6c 10cfb2c` 中出现。选「入库」而非「只登记 base..head」，理由已在 `fix-round1-report.md:45` 登记。 |

---

## ③ 新破坏的独立检查

### B1 `git diff --check 88fad6c 10cfb2c`：**未通过「100% 落在 `evidence/` 下」**

- 输出 **28 行 = 14 个报错行 + 14 个对应内容行**，涉及 **2** 个文件：

| 文件 | 报错行数 |
|---|---|
| `docs/superpowers/sdd/2026-09-22-aicore-m1-complete/evidence/group0-integration-no-env.txt` | **7**（第 7/9/12/17/19/29/33 行） |
| `docs/superpowers/sdd/2026-09-22-aicore-m1-complete/fix-round1-report.md` | **7**（第 **121/123/125/127/129/131/133** 行） |

- **判定：不满足「100% 在 `evidence/` 下」**——14 个命中行中 **7 行（50%）落在 `evidence/` 之外**，即修复报告 §④ 逐字引用的闸①输出块（`fix-round1-report.md:120-134` 的 `+    ` 四空格行尾与 `+tests\integration\test_submit_mysql.py:427: ` 行）。
- **新破坏 `NB-1`**：`docs/superpowers/sdd/2026-09-22-aicore-m1-complete/fix-round1-report.md:121,123,125,127,129,131,133`（7 行，1 文件）。
- 连带事实错误：`progress.md:88` 写「域外（非 evidence）**0** 行；这是 fix-round1 引入的**唯一**非零来源，不是新增违规」——该句对**闸①那次运行**（暂存区 = `97846b7`）成立，但作为 **fix-round1 轮级**结论为**假**（报告自身另有 7 行域外命中）。
- 修复自述（`fix-round1-report.md:136`）已**明示**这 7 行是刻意保留的逐字引用，并声称「属同一豁免（R45）的适用对象」——但本轮纪律明确：豁免要求命中行 **100% 在 `evidence/` 下**，报告本体不满足；且 `evidence/fix-round1-gate1-cached-check.txt` 已用「去行尾空白」的方式给出同一输出，报告无需再做一次带空白的逐字引用。
- **最小整改**：把报告 `:120-134` 的引用改为指向 `evidence/fix-round1-gate1-cached-check.txt`（或同样去掉行尾空白，并在 `:136` 保留「原样含行尾空白见该证据文件」一句），并把 `progress.md:88` 的「域外 0 / 唯一非零来源」限定为「闸①（暂存区 = `97846b7`）这一次」。

### B2 路径白名单：**通过**

- `git diff --name-only 88fad6c 10cfb2c` = **恰好 16 个**，与任务书给的 16 个逐项相同（`services/aicore/docs/README.md`；`2026-09-20-aicore-ocr-k01/final-handover.md`；`2026-09-22-aicore-m1-complete/` 下 `contract-appendix-crosscheck.md`/`fix-round1-report.md`/`group0-review-package.md`/`progress.md`/`review-group0.md`；同目录 `evidence/` 下 6 个；`openspec/changes/complete-aicore-m1/{design,proposal,tasks}.md`），**无任何超出项**。
- `services/aicore/src|tests`、其他服务、用户 8 个无关文件（`.githooks/**`、`AGENT_MEMORY.md`、`docs/agent-sdlc-standard/**`）**全部零命中**（§① #11/#12）。

### B3 `openspec validate --all --strict`：**通过**

末行 `Totals: 8 passed, 0 failed (8 items)`，退出码 0。

### B4 `git status --porcelain --untracked-files=no`：**通过**

只剩用户那 8 个无关改动（`.githooks/README.md`、`.githooks/commit-msg`、`.githooks/pre-commit`、`AGENT_MEMORY.md`、`docs/agent-sdlc-standard/**` ×4）。

### B5 `git reflog -8` / `git log -4 --format='%h %p %s'`：**通过（无 amend / reset / rebase）**

- 窗口内 4 条 `commit:`，父链线性；**无 `commit (amend)`**、无 `reset:`/`rebase`/`checkout`；`.git/logs/refs/heads/**` 同样干净。
- 追加核查：早期版本报告（提交 `8570cc8` 的内容）曾写「第 3 个提交 `a067b52`」，但 `git cat-file -t a067b52` = **`Not a valid object name`** ⇒ 该哈希从未在库中存在，**不是** amend 留下的悬挂对象；`10cfb2c` 把它替换为「= `git log -1`」后，`a067b52` 已不在树中。**无 `--amend` 行为证据**（详见 §④-7 的残余说明）。

### B6 `proposal.md` 的 `--no-verify` 补注：**通过（加注，未删门禁意图）**

- diff 为**单行替换**，`MUST NOT 用 --no-verify 绕过` **原文保留**，仅追加「（**2026-09-22 fix-round1 补注**：本机 git hooks 因 `sh.exe` 不可用而无法执行…；该补注不改变本条的门禁意图：commit-check 的**内容**检查仍须逐项过。）」
- 该改动已在 `fix-round1-report.md:47-49` 的「一处报告未列、但一并处置」小节**透明登记**（并说明不计入发现数）。无静默削弱门禁的痕迹。

### B7 闸①归档的「仅去掉行尾空白」声明：**通过**

- 声明写在**归档文件头部**：`evidence/fix-round1-gate1-cached-check.txt:1-3`（第 3 行为「本文本内容逐字保留，仅去掉行尾空白（否则证据自污染）；见 `progress.md` 的 R-M9」）。
- 归档内容与该次运行声称的 **7 行**报错一致：正文 14 行 = 7 报错行 + 7 内容行，报错行号 `7/9/12/17/19/29/33`，与 `git diff --check 88fad6c 10cfb2c -- <该文件>` 实测的 7 个行号**逐一相同**；内容行较实跑少了 `+` 后的行尾空白（`+    ` → `+`），与「仅去行尾空白」一致。
- 注：报告内对同一输出的引用**未去空白**（`+    `），这正是 `NB-1` 的成因。

### NB-2（追加发现）交付物自述与 HEAD 不符

- `fix-round1-report.md:4`：「修复后 HEAD：**本报告自身所在提交**（= `git log -1 --format=%h`，其父为 `76e7613`）」。实测 HEAD = `10cfb2c`（**补充提交**），其父为 `8570cc8`；报告自身所在提交是 `8570cc8`（父 `76e7613`）。⇒ 括号内的「= `git log -1`」在最终树里**机械为假**（`10cfb2c` 的父不是 `76e7613`）。
- 同源：`fix-round1-report.md:101` 引用的 `git diff --name-only 88fad6c..HEAD` 现输出 **16** 个路径，而该句写「15 个路径」（15 = 提交 1+2 的路径数，不含报告自身与补充提交）。
- 与 `M-4` 同类（报告里不可机械复现的数字/命令引用），但属本轮**新引入**；`10cfb2c` 的「自指链解除」修掉了硬编码哈希，却留下「= `git log -1`」这处必然失效的写法。

---

## ④ 残余与未决

1. **`M-3` 的整段红数仍不可复核**（PARTIAL 的实质）：`evidence/group0-integration-no-env.txt` 只跑单条用例；`progress.md:75` 的「恰好只红 1 条…自此可复核」应改为「本条用例在无口令下必红（整段红数未归档）」。`fix-round1-report.md:168` 已自认此限，但台账未同步收窄。
2. **`I-1` 的降级性质**：0.3③ / 0.4 后半由「验收句」变为「登记项」，形式上是对验收条款的降权；鉴于 ① 原报告 I-1 的「建议」就是如此、② 四处均带指路（R-M4 + crosscheck 结论行）、③ 事实（无 `securitySchemes`，非合并丢失）本轮独立复核为真、④ 未删除任何条款，本轮**接受**该降级。提醒：变更归档时 0.3③ 仍是一个**永远无法机械判通过**的条款，须按登记项解释。
3. **`M-7` 的残留口径**：`/aicore/kitchen/anomalies` 同时是 `paths` 的 **GET**（前端）与 `x-external-interfaces` 的 **POST**（服务端间），故「服务端间 3 个不在此列」仍可能被读成「这 3 个 path 不在 `paths`」（对前者为假）。属**既往口径背景**（原报告 §⑤-7 已列为非本批发现），本次未新引入。
4. **`M-8` 的证据是「读数 + 口径推理」而非历史运行证明**：`group0-interpreter-proof.txt` 记的是本机该解释器的解析结果；`fix-round1-report.md:169` 已如实登记。
5. **修复报告 §⑤ 的 6 项自认「无法验证」本轮一项都未被补验**，其中 `§⑤-1`（`15.11` 的 `--write` 后 dry-run 报 `MATCH`）**未执行**——即 `15.11` 的新验收句目前只有「`DIFF` 可复现」这一半被证实（本轮已复现）。
6. **提交数**：区间实为 **4** 个提交（修复 2 + 报告 2）。`fix-round1-report.md:103` 只登记到「第 3 个提交（本报告自身）」，第 4 个（`10cfb2c`，报告补充）按自指原因无法自登记。若任务书确有「最多两个提交」的硬上限，则 4 个为超限；本轮无法看到原始任务书，故只作事实登记、不作裁决。
7. **`a067b52` 的来历未定**：早期报告（`8570cc8` 内容）写「第 3 个提交 `a067b52`（`1 file changed, 170 insertions(+)`）」，该哈希在库中不存在（§① #3），当前树已由 `10cfb2c` 移除。可判定的是：**没有** amend/reset 的 reflog 痕迹，故不是「rebase 后残留的旧哈希」；该数字属不可复核的自述，已被本轮自己修掉。
8. **未跑测试套件**（按派单）：`0.3⑥`/`tests/api/test_ocr_contract.py`、默认段/集成段门禁、`ruff`/`mypy`/`lint-imports` 均未复跑；本轮只验证了取证文件与其声明自洽。

---

## ⑤ 判定

- **12 条发现：11 ADDRESSED / 0 NOT ADDRESSED / 1 PARTIAL**（PARTIAL = `M-3`）。
- **修复轮质量：`Changes requested`**
- **新破坏计数：2**（`NB-1` 空白闸域外 7 行 / 1 文件；`NB-2` 交付物自述与 HEAD 不符）。
- **请求的整改（全部为文档级，改完即可转 `Approved`）**：
  1. 去掉 `fix-round1-report.md:121/123/125/127/129/131/133` 的行尾空白（或改指 `evidence/fix-round1-gate1-cached-check.txt`），使区间 `git diff --check` 的命中行 **100% 落在 `evidence/` 下**；
  2. 把 `progress.md:88` 的「域外 0 / 唯一非零来源」限定为「闸①（暂存区 = `97846b7`）」；
  3. 把 `progress.md:75` 的「恰好只红 1 条…自此可复核」收窄为「单条用例必红」；
  4. 修正 `fix-round1-report.md:4`（HEAD/父提交）与 `:101`（15 → 16 个路径）的自述。

**理由**：12 条发现实质全部落地（且四处权威文件的回写、`m4`/闸①两份归档的**保真度已逐行比对为 0 差异**、apifox 与 `src/tests` 零触碰、无 amend/push、白名单精确 16 个），但本轮**自己在空白闸豁免纪律上产生了 7 行域外命中**，并据以在台账写下轮级为假的「域外 0」，加之交付物自述与 HEAD 不符 —— 这与本仓「不可机械复现的数字/结论即证据链缺陷」的既有尺度同类。因整改面仅 4 处文档行、零功能与零验收风险，**不建议**回退或重做，仅要求补一次定点修正。

---

### 附：本报告的只读边界

本轮只执行了只读 git（`log/show/diff/status/ls-files/cat-file/rev-parse/reflog/for-each-ref/diff --check`）、只读文件读、`openspec validate`、`node .dsh/regen-apifox.cjs`（**dry-run，无 `--write`**）与解释器 YAML 解析；未执行 `add/commit/checkout/merge/stash/reset/switch/push`，未改动 `.probe*` / `.review-*` 等历史探针垃圾，唯一写入是本文件。
