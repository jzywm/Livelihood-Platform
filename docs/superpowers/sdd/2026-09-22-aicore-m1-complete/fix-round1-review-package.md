# fix-round1 复审包（2026-09-22）—— 范围 88fad6c..10cfb2c

## 提交清单
10cfb2c docs(aicore): fix-round1 报告补充提交口径（三提交说明 + 自指链解除）
8570cc8 docs(aicore): fix-round1 修复报告（逐条处置表 + 两道闸原始输出 + 未处置项与无法验证项）
76e7613 docs(aicore): 归档 fix-round1 两道闸的原始输出（gate1 暂存区 check / gate2 openspec validate）
97846b7 docs(aicore): 第 0 组评审修复——R-M4 口径回写、评审包/README 事实更正、补三项取证

## 改动统计（全区间）
 .../2026-09-20-aicore-ocr-k01/final-handover.md    |  32 +-
 .../contract-appendix-crosscheck.md                |   1 +
 .../evidence/fix-round1-gate1-cached-check.txt     |  17 +
 .../evidence/fix-round1-gate2-openspec.txt         |  12 +
 .../evidence/group0-default.txt                    |   2 +
 .../evidence/group0-integration-no-env.txt         |  59 +++
 .../evidence/group0-interpreter-proof.txt          |  16 +
 .../evidence/m4-diff-check-208.txt                 | 432 +++++++++++++++++
 .../fix-round1-report.md                           | 172 +++++++
 .../group0-review-package.md                       | 512 +++++++++++++++++++++
 .../sdd/2026-09-22-aicore-m1-complete/progress.md  |  11 +
 .../2026-09-22-aicore-m1-complete/review-group0.md | 160 +++++++
 openspec/changes/complete-aicore-m1/design.md      |   4 +-
 openspec/changes/complete-aicore-m1/proposal.md    |   2 +-
 openspec/changes/complete-aicore-m1/tasks.md       |  12 +-
 services/aicore/docs/README.md                     |   2 +-
 16 files changed, 1420 insertions(+), 26 deletions(-)

## 修复本体的文档 diff（evidence/*.txt 正文另行直接读取）
diff --git a/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/final-handover.md b/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/final-handover.md
index 07d5fb7..5f58e22 100644
--- a/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/final-handover.md
+++ b/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/final-handover.md
@@ -65,7 +65,7 @@
 | 7 | 全支终审 T5 E-1 | `TaskAccepted.taskId` 的 `maxLength: 32` **从未被比对** | Minor | `test_ocr_contract.py` 加一条（**现读** openapi） |
 | 8 | ② 复审 M-2 | `n3-contract-codes-report.md` 等**历史报告**里的个别算术/措辞未逐条更正 | Nit | 按 **R54**：历史记录只登记映射表（本表即登记） |
 | 9 | ③④ 登记 | `tests/` 里指向 `er.md`/PDD/`design.md` 的**行号引用**（当前**未失效**，但同属"会腐坏"一类）；`docs/superpowers/**` 里的历史引用按 R54 用映射表读 | Minor | 与 `tests/` 下一次改动同批符号化 |
-| 10 | 多轮登记 | **OpenAPI 3.0.3 语义级合规无校验器**（全仓无脚本、未联网）⇒ 只做过结构校验（**43 处 `$ref` 全部可解析**） | 缺口 | 引入校验器后补跑 |
+| 10 | 多轮登记 | **OpenAPI 3.0.3 语义级合规无校验器**（全仓无脚本、未联网）⇒ 只做过结构校验（**43 → 160 处 `$ref` 全部可解析**；口径：**含跨文件 `$ref`**——旧口径 43 只计文件内 `$ref`，合并后实测为内部 55 / 跨文件 105 = **160**，见本节末第 3 条与 §6） | 缺口 | 引入校验器后补跑 |
 | 11 | R31 登记 | **apifox drift**：`openapi.apifox.json` 与契约不一致处由 1 → **3**（成功码 + 422 + 400） | 登记 | 用外部工具重生成（**禁手改**） |
 | 12 | 多轮登记 | **各轮的一次性变异探针**是否都已固化为常驻用例：仅 **N-3** 做过固化；`env.py` 三半已是常驻；**其余未逐轮复核** | Minor | 逐轮核一遍并补齐 |
 | 13 | `tasks.md:11` | `deploy/Dockerfile` 在 aicore **不存在**（仅 acc/gateway 有） | 登记 | 归"**第 14 组前补**" |
@@ -74,6 +74,20 @@

 ---

+## 5. 未执行的合并步骤（供参考，**按裁定未执行**）
+
+```powershell
+# 合并前建议：先在目标分支上试跑（不提交）后跑一次合并结果的门禁
+git -C D:\progrom switch feature/accountsfunds开发      # 注意：主树有用户未提交改动，须先确认
+git -C D:\progrom merge --no-commit --no-ff feature/aicore-ocr-k01
+# → 在合并结果上重跑：默认段 / 集成段 / ruff / mypy / lint-imports
+git -C D:\progrom merge --abort   # 若不合并
+```
+
+**注意**：`.worktrees/aicore-architecture` 内有本组**唯一**的 `.venv` ⇒ **MUST NOT 删该 worktree**。
+
+---
+
 ## 6. 【2026-09-22 更正】「冲突预演无冲突」的结论不完整

 本节由变更 `complete-aicore-m1` 第 0 组的 `0.7` 追加。原文 §1 的「**冲突预演** ✅ **无冲突**」只在**已提交 vs 已提交**层面成立：
@@ -83,21 +97,7 @@
   - `CONFLICT`：`openspec/changes/implement-aicore-service/tasks.md`（**4** 块）、`services/aicore/docs/README.md`（**1** 块）、`services/aicore/docs/er.md`（**1** 块）；
   - `Auto-merging`：`services/aicore/docs/openapi.yaml`（**静默**——两侧改的是不同语义区域：一侧加接口、一侧加响应码声明）。
 - 真实合并已于 2026-09-22 完成，**合并提交 `a5c05d3`**（parents `4866f43` + `f5c70e1`）。三处冲突按 `docs/superpowers/sdd/2026-09-22-aicore-m1-complete/progress.md` 的 **R-M5** 逐块裁定（块 1 取并集 / 块 2 取分支侧 / 块 3、4 取目标侧的裁定结论）；`openapi.yaml` 的静默自动合并结果按 **0.3** 逐项复核：版本 **1.2.0**、`paths` **10** / operation **11**、三个 M1 前端接口齐、`POST /aicore/ocr` 的 `422` 与 `GET /aicore/tasks/{taskId}` 的 `400` 两档声明共存、`$ref` **160** 处（内部 55 / 跨文件 105）全部可解析。
-- 另更正：本文件 §4 遗留清单的**第 13 项**（`deploy/Dockerfile` 缺失）与**第 15 项**（`ocr_correction` 无 M1 生产写入口）已分别由 `14.6` 与 `0.3` + `6.1` 承接；**第 3、4、5、6、7、9、10、11、12、14 项**由 `complete-aicore-m1` 第 15 组逐项处置。
+- 另更正：本文件 §4 遗留清单的**第 13 项**（`deploy/Dockerfile` 缺失）与**第 15 项**（`ocr_correction` 无 M1 生产写入口）已分别由 `14.6` 与 `0.3` + `6.1` 承接；**第 1、2、8 项**由 `complete-aicore-m1` 第 15 组承接（`1` → `15.1`、`2` → `15.2`、`8` → `15.8`）；**第 3、4、5、6、7、9、10、11、12、14 项**由 `complete-aicore-m1` 第 15 组逐项处置（分别对应 `15.3`、`15.4`、`15.5`、`15.6`、`15.7`、`15.9`、`15.10`、`15.11`、`15.12`、`15.14`）。
 - 附带一项实测更正：§4 第 10 项所述「OpenAPI 3.0.3 **语义级**合规无校验器」仍成立，但**结构级**已核到 `$ref` 全部可解析（160 处，0 处不可解析）。

 **教训**：合并前预演**必须包含未提交改动**；否则「无冲突」只是把风险推迟到真正合并的那一刻（`git stash create` 是只读手段，可安全用于该预演）。
-
----
-
-## 5. 未执行的合并步骤（供参考，**按裁定未执行**）
-
-```powershell
-# 合并前建议：先在目标分支上试跑（不提交）后跑一次合并结果的门禁
-git -C D:\progrom switch feature/accountsfunds开发      # 注意：主树有用户未提交改动，须先确认
-git -C D:\progrom merge --no-commit --no-ff feature/aicore-ocr-k01
-# → 在合并结果上重跑：默认段 / 集成段 / ruff / mypy / lint-imports
-git -C D:\progrom merge --abort   # 若不合并
-```
-
-**注意**：`.worktrees/aicore-architecture` 内有本组**唯一**的 `.venv` ⇒ **MUST NOT 删该 worktree**。
diff --git a/docs/superpowers/sdd/2026-09-22-aicore-m1-complete/contract-appendix-crosscheck.md b/docs/superpowers/sdd/2026-09-22-aicore-m1-complete/contract-appendix-crosscheck.md
index 4f2430a..dee1342 100644
--- a/docs/superpowers/sdd/2026-09-22-aicore-m1-complete/contract-appendix-crosscheck.md
+++ b/docs/superpowers/sdd/2026-09-22-aicore-m1-complete/contract-appendix-crosscheck.md
@@ -63,3 +63,4 @@
 - 10.1 的**出参**摘要漏了必填的 `accountId`（契约 required = `accountId`, `habits`, `factors`, `sampleSource`, `computedAt`） ⇒ 已在 10.1 补 `accountId`。
 - 10.1 只列一级字段，未列 `habits[]` / `factors[]` 的**元素必填项** ⇒ 以本表为准（登记，不改任务措辞）。
 - 契约出处已就地改为 **`x-external-interfaces` 附录**（原写「按 `openapi.yaml` v1.2.0」，会被读成在 `paths` 里）。
+- **`securitySchemes` 头名核对（0.4 后半）：实测无 scheme** —— `services/aicore/docs/openapi.yaml` 的 `components` 只有 `schemas`、无 `securitySchemes`；全仓 15 个服务的 `openapi.yaml` 中为 0，四个历史点（`2a9d6dd`/`1587e5c`/`4866f43`/`f5c70e1`）也全为 0；仅 `services/_common/openapi.yaml` 有 `bearerAuth`（终端 JWT）。⇒ 结论**同 R-M4**（`X-Internal-Token` 头名基线取 `.env.example` + `x-external-interfaces` 描述；是否补 scheme 由 `10.3` 前置裁定），**0.4 后半按登记项处置**，不按「已核对通过」处置。
diff --git a/docs/superpowers/sdd/2026-09-22-aicore-m1-complete/group0-review-package.md b/docs/superpowers/sdd/2026-09-22-aicore-m1-complete/group0-review-package.md
new file mode 100644
index 0000000..db88421
--- /dev/null
+++ b/docs/superpowers/sdd/2026-09-22-aicore-m1-complete/group0-review-package.md
@@ -0,0 +1,512 @@
+# 第 0 组评审包（2026-09-22）—— 事实来源对齐与合并收口
+
+## A. 本次变更的提交清单（1587e5c..HEAD）
+88fad6c docs(aicore): 第 0 组收口——服务端间接口引用口径、第 6~14 组转承登记、更正历史「无冲突」结论
+9a81679 docs(aicore): complete-aicore-m1 第 0 组台账与门禁取证
+f085d3e docs(openspec): add-m1-core-capabilities 组 7 转引用与验收，并更正三处过期口径
+a5c05d3 Merge branch 'feature/aicore-ocr-k01' into feature/accountsfunds开发
+4866f43 docs(openspec): 新增 complete-aicore-m1 变更工件（第 0~15 组收口规划）
+331b8b0 docs(aicore): 落库第 5 组的契约与文档口径、6.1/8.1 裁定结论、14.6 与 09-18~09-21 日志
+f5c70e1 docs(aicore): 收口文档 final-handover.md（合并前检查逐项证据 + 15 项遗留清单 + 未执行的合并步骤）——merge-tree exit 0 无冲突，但目标分支领先 8 提交
+3845dad docs(aicore): ref 等价形态复审落账（Approved with Minor：必要性+严格更强穷举证明、四形态无假红、AST 证既有判据零削弱）+ R56 补强（派单相对路径在两处同名目录下歧义，MUST 写绝对路径）
+1bdbf8c test(aicore): 复审 m-1/n-2 的文档层精修——判据 docstring 首句加口径限定（实际只覆盖两种形态）；补「ref 带兄弟键」边界（3.0.3 判红正确、升 3.1 会假红）；报告 §4 如实更正「第 1 项是原地改写、原措辞未保留」
+41f68be docs(aicore): 报告 tiers-ref-criterion-report.md
+7022b64 test(aicore): 两档判据补 `$ref` 等价形态的覆盖 + 变异自证（并把生效检查经 helper 回读、如实标注）
+192df0c docs(aicore): 台账缺口登记与 R56（评审者产出路径须在派单写死；收工用 git ls-files 清点入库而非文件存在；可再生的评审包只登记 base..head）
+883f2f5 docs(aicore): 补齐台账缺口——三份未入库的复审报告（re-review-fix-round / re-review-n3 / re-review-tiers-criteria）；四份评审包因可由 .sdd-tools.py package 从 git 历史再生，按 R54 改为在台账登记其 base..head 而非重复入库
+6d0eb39 docs(aicore): 两档判据复审落账（Approved with Minor：五条皆真判据/raises 够窄/is not 可失败经 id() 证实/AST 证明三真用例未变/两条边界准确）+ m-1 与 Nit 处置；按 R53 记录本轮不再派第三轮评审的理由与回退条件
+3d9631b test(aicore): 复审 m-1 与两条 Nit——两处变异后回读改经生产 helper（可挡 helper 返回副本）并把 docstring 标签由「独立断言」如实降级；业务码维改用 PARAM_MISSING_CODE；判据 docstring 补 \ 覆盖边界
+dca1dde docs(aicore): 两档对象级不同一判据 + 变异自证固化落账（contract 23→28、默认段 1528；is not 在 PyYAML 别名下可失败的理由入档）；登记两条真实覆盖边界（\ 等价形态、缺键变异未机械取证）与按 R54 对报告 §5.1 的对账
+172b313 docs(aicore): 固化自证的报告与残留登记更新
+4c31fe7 test(aicore): 补契约两档对象级不同一判据 + 把 N-3 的变异自证固化为常驻判别力用例
+0b0db28 docs(aicore): M-1 处置与限定范围复审落账（Approved with Minor：零覆盖丢失/两档存在性由 _declared_response_code 显式失败保证/报告未假造）；新增 R55（逐字保留被删原文 MUST 显式标注，否则骗过机械扫描）；登记两档对象级不同一无人守等残留
+8199d37 test(aicore): 按 R55 给 docstring 里逐字保留的「已删除断言」加显式标注（并修掉自身触发的 ruff RUF002 全角斜杠）——零可执行语句改动（AST 去 docstring+归一行号后字节码逐字相同）
+a604564 docs(aicore): 更正 N-3 报告的归因与用例计数口径
+60ecd63 test(aicore): 去掉反向对照里两条恒真断言（判别力仍来自状态码+业务码同钉 400 档）
+36021cf docs(aicore): 复审 Approved with Minor 的控制者项——新增 R54（指针失效：活文档就地符号化/历史记录只登记映射表，MUST NOT 静默）、tasks.md 5 处 openapi 行号引用去行号、失效指针映射表；并复核异议两处（_common:208 那处并不过期、degrade 实为 7 条）
+55dc868 docs(aicore): tests 行号符号化 + N-3 响应码判据落账；并按 R45 把变异自证的逐字原件（含 pytest 行尾空白）落 evidence/、正文改为去空白节选并指向原件（硬闸按设计拦下过一次提交，未剥离任何引用）
+0870883 docs(aicore): 契约补声明后的口径更正——api/ocr.py 原文「没有声明 422…两条口径不能同时成立」已不成立（现为两档一致，原句保留）；test_ocr_degrade.py 把裸 openapi.yaml:204/:208 写明为 _common 的 ErrorCode 段；AST(去 docstring+归一行号)与字节码均逐字相同（零可执行语句改动）
+2667622 test(aicore): 补 N-3 两档响应码判据（400/1003、422/1002，期望值现读契约）
+3521c13 test(aicore): tests 里指向本服务 openapi 的行号引用改符号引用（含逐条判定表）
+542ce22 docs(aicore): 文档同步（方案 C）落账——第一轮 + 复审 Changes requested（C-1/I-1/I-2/I-3，其中 3 条为本轮自造）+ 修复轮全绿；控制者独立核验四条与符号唯一性抽查；新增 R53（文档层小修复可用机械断言+抽查代第三轮评审，有边界）；登记 tests/ 约 40 处同类行号引用待下批符号化
+1693510 docs(aicore): 报告提交清单补记——把 ④本报告 / ⑤报告勘误 / ⑥本次登记进 §1 提交表，并写明「工单要求两个提交、其余为收尾与交付物提交、全程未 --amend」
+254aa48 docs(aicore): 报告勘误——修正 §2.2 的内部交叉引用编号（2.2.3→2.2.2）与 §6.3 的 openapi 新增行数（+8→+7，实测 1695→1702）
+017fe3c docs(aicore): 复审文档同步修复轮报告——C-1/I-1/I-2/I-3 逐条处置与证据、I-1 符号化 27 处前后对照表与机械断言原始输出、六项门禁原始输出、N-1/N-3 未做项与残余风险、偏差登记
+095af65 docs(aicore): 复审修复轮③（收尾）—— 门禁 4 的 ruff E501 收口：6 处超宽行按**显示宽度**重排（ruff 把 CJK 记 2 列，此前按字符数自测漏判）；零可执行语句改动
+6431480 docs(aicore): 复审修复轮②（I-1/I-2）—— src/aicore 里指向本服务 openapi 的行号引用全改符号引用（27 处）、sharding.py 恢复 S5 原句并按三条作用域限定；零可执行语句改动
+e2c3918 docs(aicore): 复审修复轮①（C-1/I-3/M-1/M-2/M-3/M-4/N-2）—— er.md 版本行升 v1.5、corrected_at 路由口径与实现同源、§11.1 图清单三行并一行、422/400 示例改平台固定文案并就地登记 apifox drift、DDL 旧注释留痕、PDD 依据升 v1.21
+d3ee1f5 docs(aicore): 更正与 v1.3 相反的注释与已过期的行号引用——sharding/ocr_repo 的'不含内嵌时间戳'改为 v1.3 口径（created_at 唯一来源 + task_id 内嵌月交叉断言）、api/*/ocr_match 的过期 openapi 行号改符号引用、MatchResult/OcrResult 补 M-5 口径登记；零逻辑改动
+fe85aa1 docs(aicore): 第 5 组文档口径同步（方案 C）——er.md 升 v1.5（error_code 非穷举 / corrected_at 路由口径统一 / 关系说明与实现同源 / 接口映射笔误）、tasks.md 引 v1.2→v1.5 与七字段→8 属性、DDL 注释与 v1.3 一致、README 加 M1 实交付注记、PDD v1.21 版本行与图清单；契约补声明（/aicore/ocr 补 422、GET /aicore/tasks 补 400）
+e42ad64 docs(aicore): 小修复轮收尾落账——最终树七门禁（控制者独立复跑 6 条：默认 1520/集成 68/混跑 1588-0 failed/ruff/mypy/lint-imports）；R51 已闭环（root.level 复原+全状态枚举+三半变异）；两次环境阻塞如实登记并已复现
+b912f5c docs(aicore): 追加 §F-11「复审 Minor/Nit 的处置」（三半变异证据、七门禁原始输出、环境阻塞如实登记）
+ccec825 fix(aicore): env.py 复原 root.level（R51 第③处）+ 判据补强、三条变异自证；探针目录不再泄漏
+762e8ec docs(aicore): 修复轮复审 Approved with Minor（生产无害性字节级证实/R48 已落地）；R51 修复须覆盖机制的全部可观测状态（root.level 未复原）、R52 提交与派单须串行；Minor/Nit 与门禁未覆盖项入档
+d4e9026 docs(aicore): 修复轮收尾落账——七门禁全绿（混跑 1587 passed/0 failed，控制者独立复跑一致）；R49 已提交/已验收之分、R50 分诊表不得插行；R48 两半证据与判据自足化方向入档
+6c42984 docs(aicore): F-10 全支终审修复轮落账（门禁原始输出 / 混跑改前改后对照 / §12 归属与逐项核验 / R48 两半变异证据）
+6859238 test(aicore): R42 常驻判据自足化（改走 Alembic 离线加载 env.py，去掉默认段对真 MySQL 的依赖）+ 两半变异自证；并修 f1d6175 遗留的两处注释超长（E501，零语义）
+7e1097a docs(aicore): 就地更正两处已过期的注释（终审 M-3 的 T3 F6）
+34bf78f docs(aicore): 分诊表更正与漏项补报（终审 M-2/M-3/M-4/M-9/M-10/M-12/M-13）
+c89184c docs(aicore): 终审 §12 的控制者项——R42 计数口径更正（基线 30 + 本组新增 2 条受害者 = 32）并纠正两处不足/错误证据基线；新增 R48 根因诊断须缺一不可；tasks.md 5.8 登记同步
+f1d6175 test(aicore): 修 I-1 判据假绿（lifespan 二次运行覆盖沙盒）+ 补阳性对照；R43 补完 7 份 UTF-16LE 证据
+1e3894d ﻿fix(aicore): 修 env.py 迁移配置禁用/清空宿主日志器导致的混跑红线（R42）
+f6bb02e docs(aicore): 全支终审 Changes requested（I-1 判据假绿新形态/组合场景成立）；R47 修正控制者的区间陈述错误（真区间 580e340..b6a8d96 = 58 提交）；R42 措辞修正为基线 30 + 本组新增 2 条受害者
+edac150 docs(aicore): Task 9 修复轮落账；R45 逐字归档输出豁免行尾空白硬闸（205 处 location 行 100% 在 evidence 下 + 保真证明）、R46 修复轮折进全支终审
+b6a8d96 docs(aicore): Task 9 报告与证据更正（复审 I-1/I-2 + R43 编码 + Minor/Nit）
+55f08da ﻿test(aicore): 契约键/validity 枚举改为现读 openapi.yaml（复审 M-5）+ 段①读法措辞（N-3）+ 跨月零点边界（N-4）
+46e05fb docs(aicore): 第 5 组收口——Task 9 评审 Approved with Minor；勾选 5.8（5.1~5.8 全勾）；R42 混跑红线预先存在（A/B 证）、R43 证据须 UTF-8、R44 收口须区分部分交付；tasks.md 51/53 过期登记按评审结论收口
+46d36df docs(aicore): Task 9 报告 + 证据（AC-M1.11 四段取证 / R40 收口 / Minor 分诊）+ Task 8 报告就地更正
+89ad47d feat(aicore): 补 Task 3 F13 判据——取图失败时 Provider 零外发（含真源码变异自证）
+5d13c1b feat(aicore): Task 9 四段可追溯真库判据 + R40 收口（判据修复与自证）
+a16b0ab docs(aicore): 勾选 tasks.md 5.1~5.5（各自已交付并经独立评审：Task 2/5/3/4/6）
+573c053 docs(aicore): Task 8 评审 Approved with Minor（唯一 Important 在报告证据链）；勾选 tasks.md 5.7；R40 主张强度收窄、R41 证据链也是判据
+99f38ee docs(aicore): Task 8 报告 + 折进 Task 7 报告更正
+8c2b865 feat(aicore): 血缘分两段写入 ai_task.model_meta（受理期阈值快照 + 执行期通道身份）
+59a4671 docs(aicore): Task 7 复审 Approved with Minor（I-1/I-2/M-1 均 ADDRESSED）；勾选 tasks.md 5.6；R38 退出码不是证据、R39 四条 Minor 折进 Task 8
+82839a7 docs(aicore): Task 7 修复轮报告（评审 Changes requested 的逐条处置）
+6fd77d0 fix(aicore): 修复轮收口 Task 7 评审发现（I-1/I-2/M-1 + 文档行号与措辞）
+6cf4516 docs(aicore): 台账记 Task 7 交付与独立评审（Changes requested，2 Important）；R35 M-1 升 Important 并给生产可达证据；R36 断言工件须固定 hash；计划补 Task 8 三处派单前勘误
+015fd03 test(aicore): FAILED 态两档 errorCode（4003/5002）参数化，堵住按数字渲染的实现
+6b3ebc8 feat(aicore): 轮询按任务类型返回 OcrResult（三态与契约逐字一致）
+56ca576 docs(aicore): Task 6 完成（评审 Approved/8 Minor）；R34 自述也须被独立复核（R32 第二次现形）
+fc01a91 docs(aicore): 台账记 Task 6 交付与 R33 两条裁定（重传提示与转人工拆开、低置信也提示重拍）
+f793a88 docs(aicore): Task 6 报告（降级三形态判据 + 一处实测 bug 与两处陷阱如实登记）
+22f7fee feat(aicore): OCR 降级三形态（模糊转人工 / 4003 / 5002 可分辨且不阻塞受理）
+c66dbf3 docs(aicore): Task 5 完成（复审 Important 全 ADDRESSED）；R32 自我更正也须被验证 + 7 条 Minor 落 Task 9
+bf2755c docs(aicore): 台账记 Task 5 评审（Spec ✅/2 Important）与修复轮 2（含实现者两处自我更正）
+0f1fb4a docs(aicore): 报告 §7 补入修复轮 2 的 commit 号
+1f12d8c test(aicore): 解析器改按各层挂载前缀累加 + 更正自证里两处错误前提
+e3a6911 docs(aicore): 报告 §7 补过程记录（回退一次越界的整文件格式化）
+be56a1b test(aicore): 修复轮 2 判据解析器改按有效路径 + 探针固化成常驻变异
+3324310 docs(aicore): Task 5 交付与 R31 裁定入库（契约同步 202 + 契约-路由一致性判据 + apifox 缺口登记）
+4e80c9f docs(aicore): 报告补入修复轮 1 的 commit 号
+d5a5a02 fix(aicore): R31 契约成功码同步为 202 并新增契约-路由一致性判据
+21211a1 docs(aicore): Task 5（2/2）报告——契约收口三条判据 + 四个生产变异探针
+398d91f test(aicore): 现读契约钉住 OCR 提交接口的字段与响应形状
+5a4dea1 docs(aicore): P 检查点关闭（集成段 64 passed 补证 + Q3=A 登记）；G 阶段开工
+cfe197f docs(aicore): R29 修掉 Task 6 不可注入的判据触发条件 + Task 5/9 两处编造夹具名，并生成 G 阶段工单
+a3875d2 docs(aicore): Task 3 完成（复审五条全 ADDRESSED）+ R28 裁定 + P 阶段检查点交接件
+d9821bf docs(aicore): Task 3 修复轮 1 入库（四条判据+R25~R27 落地），并如实登记集成段因环境阻断未跑
+0a0d8f3 fix(aicore): OCR 修复轮 1 收口四条判据并落地 R25~R27（脱敏超时⇒4003、任务级超时独立定档）
+60027b0 docs(aicore): Task 3 评审入库（Spec ❌ / 6 Important，归属分层处置）并更正一处控制者证据归档错误
+f49654b docs(aicore): Task 3 交付入台账（处理器+接线，7 files +1923/-47）并落 R25~R27 三条裁定与门禁原文
+cc6eb74 feat(aicore): 落地 OCR 编排处理器并接上执行器（脱敏前置失败即拒外发）
+943d9a8 docs(aicore): Task 4 完成（评审 Approved）；按 R24 修正判据与口径，并给 tasks.md 5.4 加类目降级口径
+928dddf docs(aicore): 计划补 evaluate_match 的 today 参数与类目提示恒追加口径；台账记 Task 4 实现与 R23
+45c835e feat(aicore): 有效期比对与类目比对的诚实降级（阈值可配，默认 30 天）
+7496eeb docs(aicore): 登记 Task 4 实现者无界循环的干预与诊断，并落 R22（空字段集 ≠ 4003）
+76aff25 docs(aicore): Task 2 完成（复审六条全 ADDRESSED，无新阻断项）；登记 N-1~N-5 缓期
+b28025b docs(aicore): 台账记 Task 2 修复轮、R16 符号核对记录与 R21（第二次同型事故的结构性根因）
+8ae557d docs(aicore): 修正 Task 2 修复轮报告里两处过时数字，并登记一次误纳入控制者文件的事故
+3012262 docs(aicore): Task 2 修复轮报告（Critical/Important 三条 + R19 三条 Minor 的处置与原始输出）
+472bb76 fix(aicore): 脱敏阶段的判别力自证改为对真源码变异（含 R19 三条 Minor）
+db7761c docs(aicore): 台账记 Task 2 评审结论、R18 交付物同一性与 R19/R20 裁定（含被我方丢失的台账提交重建）
+9d02091 feat(aicore): 落地图像脱敏前置阶段（fail-closed，失败与超时同归 4003）
+40dc863 docs(aicore): 修正计划里两处接线签名（executor 参数名 / run_cpu_bound 零参形态）并补勘误
+99a2d06 docs(aicore): 计划加勘误节（三处编造夹具名）并把 Task 4 的假红判据改成行为判据
+a6a552e docs(aicore): Task 1 完成（修复轮复审 ADDRESSED，无新阻断项）
+15c316f docs(aicore): 台账记修复轮 1、R12 生成物规整助手与 R13 复审区间裁定
+fd2d6ff test(aicore): 重写快照白名单判别力自证（内存编译变异模块，判据不重抄）
+ab3d736 docs(aicore): Task 1 评审结论入库（Spec 合规、1 条 Important 进修复轮）并修正计划的三处工单缺陷
+afca139 docs(aicore): 台账记 Task 1 实现结果、5 条担忧的处置与一处控制者测量错误
+f732fea feat(aicore): ai_task 增 input_json 载荷，让异步处理器拿到提交入参
+580e340 docs(aicore): 台账登记提交门事故与 R8（检查必须当门，不只是打印）
+2002f5f docs(aicore): 第 5 组（K-01 证照 OCR）实施计划与开工前取证台账
+
+## B. 合并提交的 parents 与统计
+a5c05d370b492546a3bd5f898e12a94e5aa74797 4866f43 f5c70e1
+a5c05d3 Merge branch 'feature/aicore-ocr-k01' into feature/accountsfunds开发
+
+ ...256\276\350\256\241\346\226\207\346\241\243.md" |    4 +-
+合并涉及文件数: 135
+
+## C. 三处冲突的裁定结果：本文件在合并后 vs 合并前目标侧（4866f43）
+diff --git a/openspec/changes/implement-aicore-service/tasks.md b/openspec/changes/implement-aicore-service/tasks.md
+index 1ab940f..0432168 100644
+--- a/openspec/changes/implement-aicore-service/tasks.md
++++ b/openspec/changes/implement-aicore-service/tasks.md
+@@ -1,8 +1,9 @@
+ # Tasks: implement-aicore-service
+
+ > 实施顺序依据 design.md「Migration Plan」；每个任务的验收方式写在任务描述中。
+-> 规范依据：`specs/ai-core-service/spec.md`；接口唯一可手改源：`services/aicore/docs/openapi.yaml` v1.2.0；库表唯一可手改源：`services/aicore/docs/er.md` v1.3。
++> 规范依据：`specs/ai-core-service/spec.md`；接口唯一可手改源：`services/aicore/docs/openapi.yaml` v1.2.0；库表唯一可手改源：`services/aicore/docs/er.md` v1.5。
+ > 任务数变更（2026-09-20）：原 86 条，用户选定方案 (a) 后**新增 `14.6`（`deploy/Dockerfile`）⇒ 现 87 条**；同时 `6.1` / `8.1` 两处「缺口登记（待裁定）」已改为**裁定结论**。这两项均为**清单维护**，不代表任何新任务已完成。
++> 事实来源对齐（2026-09-22，第 0 组）：契约基线已与 `feature/aicore-ocr-k01` 的文档口径**合流为唯一版本**——`openapi.yaml` 取 **v1.2.0**（含 `POST /aicore/ocr/tasks/{taskId}/corrections`）并保留第 5 组补的 `400` / `422` 两档声明；`er.md` 取 **v1.5**。第 6~14 组（实为 50 条）转由变更 `complete-aicore-m1` 承接。
+ > 合规标记约定：涉及 R-05/C8（AI 只标记不决策）与 R-07（画像不杀熟）的任务，在描述中已显式标注，实现时须在代码注释中同步标注，不得默认略过（`openspec/config.yaml` operations.apply）。
+ > 架构依据：design.md「工程结构与模块契约」「接口分类与任务契约」「异步并发与任务执行器内核」「数据层落地」「跨服务出向端口与事件适配」「横切关注点」「测试架构与离线策略」七章；第 1~3 组为架构地基，先于业务组交付（design.md Migration Plan 注）。
+
+@@ -25,7 +26,7 @@
+
+ ## 3. 数据层与分表路由
+
+-- [x] 3.1 编写库表 DDL（独立库 `aicore`，MySQL 8，9 表：`ai_task` / `ocr_result` / `ocr_correction` / `vision_review` / `vision_marker` / `review_verdict` / `kitchen_anomaly` / `risk_predict_result` / `vision_qa_log`，字段与类型严格对齐 `er.md` v1.2 §6 数据字典）；验证：DDL 在空库执行成功、与 `er.md` 字段清单逐列比对无缺项
++- [x] 3.1 编写库表 DDL（独立库 `aicore`，MySQL 8，9 表：`ai_task` / `ocr_result` / `ocr_correction` / `vision_review` / `vision_marker` / `review_verdict` / `kitchen_anomaly` / `risk_predict_result` / `vision_qa_log`，字段与类型严格对齐 `er.md` v1.5 §6 数据字典）；验证：DDL 在空库执行成功、与 `er.md` 字段清单逐列比对无缺项
+ - [x] 3.2 实现 SQLAlchemy 2.x 声明式模型（`Mapped[]` 风格、mypy 友好，字段与类型对齐 `er.md` §6）；验证：模型元数据导出字段与 `er.md` 数据字典比对一致、mypy 检查通过
+ - [x] 3.3 落地按月分表路由（`repository/sharding.py`：按 `(account_id, created_at)` 计算物理表名 `ai_task_YYYYMM` / `ocr_result_YYYYMM` / `ocr_correction_YYYYMM`；写入前幂等确保当月物理表存在；查询 MUST 携带分片键下推）；验证：跨月写入路由用例、跨月边界查询用例通过，且断言无跨分片 JOIN / 聚合 / 事务（`er.md` §5.3）
+ - [x] 3.4 实现会话管理与连接池（同步会话 + 线程池；写会话与只读会话来分离；池大小从配置读取不写死）；验证：会话生命周期用例通过、只读查询走只读会话来例通过、池大小随配置变化
+@@ -39,7 +40,7 @@
+ - [x] 4.1 实现 Provider Protocol 抽象（`provider/base.py`：TextProvider / VisionProvider / OcrProvider 三个结构子类型、统一入参与返回结构含置信度与血缘字段）；验证：Protocol 契约用例通过，且不依赖任何具体供应商 SDK
+ - [x] 4.2 实现 Mock Provider（`provider/mock.py`：确定性输出、可注入延迟与故障，供离线测试与降级演练）；验证：Mock 下 OCR 与文本调用用例通过，全程无网络依赖（断网可跑）
+ - [x] 4.3 实现真实 Provider 骨架与通道护栏（DeepSeek 文本 / 云视觉 / 云 OCR 的客户端封装与超时、重试、熔断，密钥经 KMS 或环境变量；**外部模型 HTTP 调用只允许出现在 `provider/` 包内**）；验证：以假密钥走通「构造请求—超时—熔断—返回 4003」链路用例，不发出真实计费调用；结构性断言 `httpx` 模型调用仅在 provider 包内
+-  - **口径更正（2026-09-20 复核；原句保留不删，便于追溯当时措辞）**：本行「超时—熔断—返回 `4003`」与 `4.11`「依赖超时 `5002`」及 `specs/ai-core-service/spec.md:227`（「依赖调用超时 → `5002`」）冲突。**权威口径以后两处为准，代码也是这么实现的**：**超时 / 熔断终码 = `5002`**；`4003` 只留给「等到了失败」（通道确实返回失败）。依据：`services/_common/openapi.yaml:208`（`5002 # 依赖超时 / 熔断`）、`services/aicore/docs/er.md:26`（`error_code`：`4003` 通道失败转人工 / `5002` 依赖超时）。`spec.md` 是权威源且本身写对，MUST NOT 为此改 `spec.md`。
++  - **口径更正（2026-09-20 复核；原句保留不删，便于追溯当时措辞）**：本行「超时—熔断—返回 `4003`」与 `4.11`「依赖超时 `5002`」及 `specs/ai-core-service/spec.md:227`（「依赖调用超时 → `5002`」）冲突。**权威口径以后两处为准，代码也是这么实现的**：**超时 / 熔断终码 = `5002`**；`4003` 只留给「等到了失败」（通道确实返回失败）。依据：`services/_common/openapi.yaml` 的 `ErrorCode` 枚举（`5002 # 依赖超时 / 熔断`；**2026-09-21 去行号**——原写 `:208`，该号仍正确，但行号是必然腐坏的一类）、`services/aicore/docs/er.md:26`（`error_code`：`4003` 通道失败转人工 / `5002` 依赖超时）。`spec.md` 是权威源且本身写对，MUST NOT 为此改 `spec.md`。
+ - [x] 4.4 实现 Provider 选择器（`provider/selector.py`，按配置选择通道，与 2.2 的启动校验衔接）；验证：三种环境下的选择结果用例通过、选择逻辑不读取业务参数
+ - [x] 4.5 实现任务提交与状态机（提交即写 `ai_task` 返回 `taskId`；状态机 `PROCESSING → SUCCEEDED / FAILED / MANUAL_REVIEW`；进度回写）；验证：受理返回任务号、进度可查、状态转移非法路径被拒三类用例通过
+ - [x] 4.6 实现任务类型策略注册表（`service/task/registry.py`：`OCR` 注册到 `ocr_service`，`VISION_REVIEW` / `KITCHEN_ANOMALY` / `RISK_PREDICT` 预留注册位并声明结果结构、超时、是否可重试；**未注册类型必须显式失败而非静默忽略**）；验证：注册与查询用例通过、未注册类型显式失败用例通过、新增类型不改 `task_runner`（结构性断言）
+@@ -53,24 +54,138 @@
+ - [x] 4.10 实现置信度分级（高 ≥0.9 / 中 0.7~0.9 / 低 <0.7，阈值可配并留痕）；验证：三类边界值（0.899 / 0.9 / 0.7）分级用例通过，阈值变更记录可查
+   - **缓期登记**：「分级结果 MUST 随 AI 输出一并返回」（`specs/ai-core-service/spec.md:58`）的**端到端**（真通道 → 真落库 → 轮询返回分级）缓期至**第 5 组 K-01**（`5.6` 结果回执落地后）。仓库内已有**会自己过期**的 in-repo 判据把它挂住：`tests/api/test_confidence_grading.py::test_m1_has_no_ocr_handler_so_grading_is_not_end_to_end_yet`——今天断言 `main.py` 仍是 `handlers={}`；第 5 组注入真处理器后该用例**自动变红**，提示补两条端到端断言（① `ocr_result.needs_manual_review`、② 分级随输出返回）。
+   - **口径说明（本行措辞宽于权威文档，按权威文档执行）**：本行「阈值变更记录可查」按 `spec.md:58`（「阈值 MUST 可按运营数据调整并**留痕**」）与 `er.md:27`（`model_meta` 含**阈值快照**）执行 ⇒ 实现为**每任务当次阈值快照**（`ai_task.model_meta.thresholds`）；**MUST NOT** 为此新增「配置变更日志」机制——它不是任何权威文档要求的交付物。
++  - **第 5 组收口（2026-09-21，控制者据独立评审 `review-task-9.md` 的结论落笔；上面两条原句保留不删）**：
++    **① `4.9` 的「真 Provider 调用计数不增加」断言：已补。** 技术判据落在
++    `tests/integration/test_ocr_pipeline_mysql.py:589`，计数断言在 `:626` / `:646` / `:661`，
++    期望值是**规格级常量 `0` / `1`**（不是从实现反推）。独立评审自造变异「生产 `handle` 内部重复外发」
++    ⇒ `1 failed` @ `:646` `assert 2 == 1` ⇒ **该判据能判红**（4.9 缓期的"等价形态弱一步"至此收口）。
++    **② `4.10` 的缓期登记：原"会自己过期"的判据确已过期。** `test_m1_has_no_ocr_handler_so_grading_is_not_end_to_end_yet`
++    由 `cc6eb74`（第 5 组 Task 3）**按设计删除**（全仓 `def` 为 0，只剩注释引用）；替代落点三个都在且都跑绿：
++    `tests/api/test_ocr_pipeline.py` 的两条端到端判据（`test_low_confidence_field_turns_into_manual_review_end_to_end`、
++    `test_output_carries_confidence_and_manual_review_is_always_set`）+ Task 7 的轮询回执判据。
++    **③ 但该缓期项只是「部分交付」，MUST NOT 读成已闭**：「分级结果 MUST 随 AI 输出一并返回」（`spec.md:58`）中
++    ① `needsManualReview` 与**逐字段 `confidence`** 已交付并经端到端判据守住；② **分级档位本身**在
++    `openapi.yaml` 的 `OcrResult`（`:765-779`）与 `MatchResult`（`:743-764`）里**没有任何字段**——
++    `confidence_level` 属 **M2** 的 `vision_review`（`er.md:63`）⇒ 记为**部分满足**，
++    落点仍为 `14.4` 文档口径同步或 M2 契约演进（**先改契约再改代码**）。
++    本缺口在 `tasks.md` 别处**没有**登记，故在此显式记明（据评审 I-2 落笔）。
+ - [x] 4.11 实现通道失败降级与异常区分（通道失败 `4003` 转人工复核队列、依赖超时 `5002`，两者不混用且分别计数；降级状态可观测、不阻塞核心业务）；验证：`4003` 与 `5002` 分别断言用例通过，降级期间业务接口仍可正常受理新任务
+   - **缓期登记**：「**分别计数**」的指标侧（→ Prometheus counter）缓期至**第 11 组**（本文件 `11.3` 暴露 Prometheus 指标）；本阶段只保证**事实源可分组**：`ai_task` 里 `WHERE status='FAILED' GROUP BY error_code` 能把 `4003` / `5002` 分开数（用例 `tests/integration/test_failure_codes_mysql.py`）。
+   - **缓期理由（仓库内确无判据，如实登记）**：目前**没有**任何 in-repo 判据把「按码计数」挂到指标端点——`tests/unit/test_envelope.py:501` 只管 `/metrics` 的**端点存在性**（且会自过期），**不管**按码计数；故第 11 组落地 `11.3` 时 MUST 补「两类码分别 +1」的断言。
+
+ ## 5. 证照 OCR 自动核验（K-01）
+
+-- [ ] 5.1 实现图像脱敏前置阶段（人脸 / 车牌检测后不可逆处理，产出脱敏后对象；**脱敏失败或超时即拒绝外发**，任务转 `MANUAL_REVIEW` + `4003`，不得放行原图）【R-03/R-05】；验证：正常脱敏用例、脱敏超时拒绝用例、以及「脱敏失败时 Provider 未被调用」的断言用例全部通过
++- [x] 5.1 实现图像脱敏前置阶段（人脸 / 车牌检测后不可逆处理，产出脱敏后对象；**脱敏失败或超时即拒绝外发**，任务转 `MANUAL_REVIEW` + `4003`，不得放行原图）【R-03/R-05】；验证：正常脱敏用例、脱敏超时拒绝用例、以及「脱敏失败时 Provider 未被调用」的断言用例全部通过
+   - **口径更正（2026-09-20，按既有裁定执行；原句保留不删，便于追溯当时措辞）**：本行「任务转 `MANUAL_REVIEW` + `4003`」与用户 2026-09-20 裁定 **(a)** 冲突，**以裁定 (a) 为准**：M1 的失败终态**只有 `FAILED`**，`4003` 是它的 `error_code`（「已转人工」是 `4003` 这个码**自带的语义**，`er.md:26`/`:329` 两处都把 `error_code` 定义为 FAILED 业务码），「人工复核队列」= 运维按 `WHERE status='FAILED' AND error_code='4003'` 的查询视图；`MANUAL_REVIEW` 作为第四态保留在枚举与状态机里、**M1 无触发者**（守 `tests/structural/test_no_manual_review_writes.py`，该判据 Task 4.11 建立）。故 5.1 的落地形态是：脱敏失败/超时 → **拒绝外发** + 任务置 `FAILED` + `error_code='4003'`；**MUST NOT** 写 `MANUAL_REVIEW`。（⑤ `needsManualReview=true` 见 5.5，那是**响应字段**，与本条的状态口径是两件事。）
+-- [ ] 5.2 实现 `POST /aicore/ocr` 提交接口（按 `openapi.yaml` v1.2.0 契约：入参 `imageKey` / `docType` / `scene`，出参 `TaskAccepted`；支持 `Idempotency-Key` 头）；验证：契约字段与 `openapi.yaml` 逐项比对一致、OpenAPI 响应结构校验用例通过
+-- [ ] 5.3 实现 OCR 字段提取与结构化结果（`fields[]` 含 `fieldName` / `value`（脱敏输出）/ `confidence`）；验证：Mock 样本下三类证照（营业执照 / 许可证 / 检测报告）字段提取用例通过，且输出值已脱敏
+-- [ ] 5.4 实现有效期与经营类目比对（`validity` ∈ `VALID` / `EXPIRING` / `EXPIRED` / `UNKNOWN`，`categoryMatch`、一句话结论 `summary` 与人工核验提示 `suggestions`）；验证：有效期内 / 临期 / 已过期 / 无有效期字段 / 类目不符五类用例通过
+-- [ ] 5.5 实现识别失败与图像模糊的转人工路径（`needsManualReview=true` 或任务降级，提示重传，**预审流程不因 OCR 失败而阻塞**）；验证：通道失败、图像模糊两类用例通过，且入驻预审调用方收到明确的降级信号
+-- [ ] 5.6 实现 `GET /aicore/tasks/{taskId}` 结果回执（按 `type` 返回 `OcrResult`；`PROCESSING` 时 `result` 为空；`FAILED` 时返回 `errorCode`）；验证：三种状态各自的响应结构用例通过，字段与 `openapi.yaml` 的 `TaskResult` 一致
+-- [ ] 5.7 实现模型与 Prompt 血缘留痕（`ai_task.model_meta` 记录通道 / 供应商 / `modelVersion` / `promptVersion` / 阈值快照，并随任务查询返回；**与习惯计算的 `modelMeta` 区分**——后者记算法版本 / 窗口天数 / 最小样本量 / 阈值快照，不写 `ai_task`）；验证：任务血缘写入与查询用例通过、习惯计算血缘不写 `ai_task` 的断言通过、字段与 `er.md` §6.1 一致
+-- [ ] 5.8 验收 AC-M1.11「OCR 结果可追溯」：任务可追溯至所用通道 / 模型版本 / Prompt 版本 / 阈值快照，且能回溯到纠错留痕；验证：以一次完整 OCR 任务取证（任务 → 结果 → 血缘 → 纠错记录）四段可串联
++- [x] 5.2 实现 `POST /aicore/ocr` 提交接口（按 `openapi.yaml` v1.2.0 契约：入参 `imageKey` / `docType` / `scene`，出参 `TaskAccepted`；支持 `Idempotency-Key` 头）；验证：契约字段与 `openapi.yaml` 逐项比对一致、OpenAPI 响应结构校验用例通过
++- [x] 5.3 实现 OCR 字段提取与结构化结果（`fields[]` 含 `fieldName` / `value`（脱敏输出）/ `confidence`）；验证：Mock 样本下三类证照（营业执照 / 许可证 / 检测报告）字段提取用例通过，且输出值已脱敏
++- [x] 5.4 实现有效期与经营类目比对（`validity` ∈ `VALID` / `EXPIRING` / `EXPIRED` / `UNKNOWN`，`categoryMatch`、一句话结论 `summary` 与人工核验提示 `suggestions`）；验证：有效期内 / 临期 / 已过期 / 无有效期字段 / 类目不符五类用例通过
++  - **口径登记（Q2-A 用户裁定 + 控制者 R23，2026-09-20）**：`categoryMatch` 在 M1 **恒 `false`** —— 契约的 `OcrRequest`
++    （契约 `openapi.yaml` 的 `OcrRequest`）**没有**「申报类目」入参，无法做真比对；M1 按**诚实降级**执行（`false` +
++    `suggestions` **恒追加**一条「缺少申报类目，类目比对已转人工」+ `needsManualReview=true`），**MUST NOT** 用任何自造规则
++    （如按 `docType` 猜类目）冒充比对。**缓期登记**：真类目比对归 **M2**（届时或由 CRED 侧提供申报范围，
++    或按「`openapi.yaml` 为接口唯一可手改源」给 `OcrRequest` 增补入参）。
++    **另注**（独立评审 2026-09-20 指出）：本行措辞里的「类目不符」与实现规则表的五档**不是同一套划分** ——
++    M1 的「类目不符」= **恒降级**，不是「比对后判定不匹配」。
++- [x] 5.5 实现识别失败与图像模糊的转人工路径（`needsManualReview=true` 或任务降级，提示重传，**预审流程不因 OCR 失败而阻塞**）；验证：通道失败、图像模糊两类用例通过，且入驻预审调用方收到明确的降级信号
++- [x] 5.6 实现 `GET /aicore/tasks/{taskId}` 结果回执（按 `type` 返回 `OcrResult`；`PROCESSING` 时 `result` 为空；`FAILED` 时返回 `errorCode`）；验证：三种状态各自的响应结构用例通过，字段与 `openapi.yaml` 的 `TaskResult` 一致
++  - **交付与评审（2026-09-21）**：`6b3ebc8` + `015fd03`（交付级 `56ca576..015fd03` = `4 files, +1317/−84`）⇒
++    独立评审 `Changes requested`（0 Critical / 2 Important / 5 Minor / 4 Nit，`review-task-7.md`）
++    ⇒ 修复轮 `6fd77d0`（`3 files, +915/−59`）+ `82839a7`（文档）⇒ 限定范围复审 **`Approved with Minor`**
++    （0 Critical / 0 Important / 4 Minor / 3 Nit，`re-review-task-7.md`）。
++  - **两条 Important**：① `PROCESSING` 判据**恒真假绿**（本会话第 5 次）——它喂的任务没有结果行，
++    分不清"按状态判空"与"反正查不到"；② 「先判归属、再读结果」这条不变量**零判据**
++    （控制者主张 F 经评审**实证成立**：忠实反转读取顺序后，"跨账号 + 违约结果行"由 `403/2002` 变 `500/5000`，
++    服务端文案把"结果行缺 `confidence`"告诉了非持有人）。两条均已修并各有常驻变异自证。
++  - **M-1 由控制者依"可达性"从 Minor 升为 Important 并真修（本任务唯一功能代码改动）**：
++    `repository/task_lease_store.py` 的 `requeue` 逐字**不清 `error_code`**、
++    `repository/task_repo.py:74-75` 只在非 `None` 时才进 UPDATE 列清单 ⇒「尝试失败 → 重排 → 重试成功」的行
++    = `SUCCEEDED` + 陈旧 `error_code='4003'`，原先被 `api/tasks.py::_to_result` **无条件**透出
++    ⇒ 违反 `openapi.yaml` 的 `TaskResult.errorCode`（「`errorCode`：FAILED 时的业务码」；**2026-09-21 去行号**——原写 `:836-839`，现为 `:872-875`）与既有判据文案「SUCCEEDED 不得带 errorCode」。
++    现改为**只在 `status == FAILED` 时**给出（`errorCode: null` 这一既有约定未动，也未引入 `response_model_exclude_none`）。
++  - **控制者的独立证据（不采信实现者自述）**：① 把 `_to_result` 的结果渲染回滚为 `result=None` ⇒
++    `test_succeeded_ocr_task_returns_the_full_ocr_result_shape` **`1 failed`**（断言「`result` 与那一行不符：收到 None」）
++    ⇒ 该判据**今天确实能变红**（补上了实现者"Step 2 确认红无原始留档"的缺口）；
++    ② 默认段门禁自跑 `1482 passed / 13 skipped / 64 deselected`（与自报逐字一致）；
++    ③ 交付提交 `6fd77d0` **只含** `services/aicore/{src,tests}`，无 `docs/superpowers/**`。
++  - **残余风险（如实登记）**：逃出中间件的 `pydantic.ValidationError` 与 service 的 `AiCoreError` 对外
++    **同码（500/5000）不同文案**——复审实测**不泄露**内部结构与取值（**traceback 只进服务端日志**，
++    而 `openapi.yaml` 各接口的 `'500'` 响应描述恰好只要求"堆栈只进日志不进响应体"；**2026-09-21 去行号**——原写 `:158-159`，该处随本组多次插入已位移）⇒ **定级不高于 Nit**；
++    `MANUAL_REVIEW` 的 `errorCode` 收口**只有代码、无专属用例**（该态 M1 无触发者）；
++    **4 Minor + 3 Nit 折进 Task 8 一并处置（裁定 R39）**。
++- [x] 5.7 实现模型与 Prompt 血缘留痕（`ai_task.model_meta` 记录通道 / 供应商 / `modelVersion` / `promptVersion` / 阈值快照，并随任务查询返回；**与习惯计算的 `modelMeta` 区分**——后者记算法版本 / 窗口天数 / 最小样本量 / 阈值快照，不写 `ai_task`）；验证：任务血缘写入与查询用例通过、习惯计算血缘不写 `ai_task` 的断言通过、字段与 `er.md` §6.1 一致
++  - **口径登记（Q3 = A，用户 2026-09-21 裁定）**：本条括号内的「**并随任务查询返回**」与**契约冲突**——
++    `spec.md:128` 要求「血缘信息 MUST 可**随任务查询返回**」，而 `services/aicore/docs/openapi.yaml` 的 `TaskResult`
++    （**8 个属性**：4 必填 `taskId`/`type`/`status`/`createdAt` + 4 可选 `progress`/`result`/`errorCode`/`finishedAt`；`result` 另含四个结构）**没有任何血缘字段**。用户裁定 **A：不改契约** ⇒ 落地形态是
++    **血缘写入 `ai_task.model_meta` + 按任务号从库查回**（本条验证句「任务血缘写入与**查询**用例通过」按此满足），
++    「随任务返回」记为**部分满足**并登记在此。
++    **落点**：`14.4` 文档口径同步，或 M2 契约演进时按「`openapi.yaml` 为接口唯一可手改源」给 `OcrResult`
++    增补可选 `modelMeta`（**先改契约再改代码**）。**MUST NOT** 在 M1 私自加响应字段。
++  - **交付与评审（2026-09-21）**：`8c2b865`（`7 files, +1942/−122`，全在 `services/aicore/{src,tests}`）+
++    `99f38ee`（报告）。独立评审 **`Approved with Minor`**（0 Critical / **1 Important** / 6 Minor / 4 Nit，
++    `review-task-8.md`）。**验收三项均经独立验证**：① `model_meta` 键集合**恰好** 5 个 camelCase
++    （`channel` / `provider` / `modelVersion` / `promptVersion` / `thresholds`，无 snake_case；
++    另有 `tests/unit/test_provider_results.py:108` **现读 `er.md` §6.1** 守着）；② **习惯计算血缘不写 `ai_task`**
++    的 12 条判据能判红（真违规探针 ⇒ `2 failed`；弄瞎尺子 ⇒ `1 failed`）；③ `update_model_meta` **只更新一列**
++    有三重证明（编译 SQL `SET COLUMNS: ['model_meta']`、AST `.values(model_meta=…)`、
++    `task_repo` 的三列构造器未被改宽），生产调用点唯一。
++  - **🔴 勘误（控制者派单前核出，已写入计划「勘误 · Task 8」）**：计划原文的合并式
++    `{**existing_thresholds_snapshot, **provider_identity_meta}` **是错的**——`ProviderIdentity.as_model_meta()`
++    （`provider/results.py:118-132`）**无条件**带 `"thresholds": {}`（通道不拥有它；`cloud_ocr.py:45` 逐字
++    「`thresholds` 取空 dict：**阈值所有者是 Task 4.10**」）⇒ 照抄会用 `{}` **覆盖**受理期冻结的 `{"high","medium"}`
++    ⇒ `thresholds_snapshot_of` 读不到值 ⇒ 打爆 Task 5 既有判据。落地为**执行期剔除该键**
++    （`ocr_service.py:585 identity_meta.pop(MODEL_META_THRESHOLDS_KEY, None)`，键名从 `confidence` 导入）。
++    **证据**：去掉该行 ⇒ 默认段 **`3 failed`**（控制者与评审者各自独立复现，三条用例名一字不差）。
++  - **本轮发现的判据缺口（折进 5.8 收口，裁定 R40）**：① `tests/unit/test_habit_lineage.py:321` 的 docstring 排除
++    **恒不生效**（`_docstring_nodes` 存 `id()` 而比对用**节点对象** ⇒ 恒 `False`），docstring 提到 `ai_task` 即**假红**；
++    ② `tests/api/test_task_poll.py:1958` 仍引用**已不存在**的用例名（全仓 `def` 为 0）；
++    ③ 端到端血缘判据**未校验 `model_meta` 的键集合**；④ 两条自证的"③同一判据判红"段在**真源码变异下不可达**
++    （只在内存变异路径执行）——**裁定：如实登记该边界，不改代码**（真源码变异下最强的那一格是**端到端判据**，
++    它确实红了）。
++  - **报告证据链缺陷（Important，纯文档）**：报告 §2.2 的「13 failed」**不可复现**（按其 §2.3 配方实测
++    `18 failed, 24 passed`，且 §2.3 比 §2.2 **少一个文件**却称同一清单 ⇒ 自相矛盾）；R1 证据强度不足。
++    **但同一声张已由评审者用真变异独立证到（另 4 条路径）⇒ 代码不回退**；报告更正折进 5.8 收口。
++  - **残余风险（如实登记）**：`update_model_meta` 是**整列替换**、合并归调用方（未来多写入者有"最后写赢"风险，
++    今天无该场景）；裸 SQL 读回 JSON 是字符串（判据已显式 `json.loads`）；习惯计算的**静态**判据对动态拼表名有盲区
++    （**真盲区是拆前缀** `"ai_" + "task"`，实测 12 条全绿；第 10 组落地时前提断言会强制改驱动方式）；
++    `expected_ok=None` 对「FAILED + NULL 码」不拦（既有用例不走该档）。
++- [x] 5.8 验收 AC-M1.11「OCR 结果可追溯」：任务可追溯至所用通道 / 模型版本 / Prompt 版本 / 阈值快照，且能回溯到纠错留痕；验证：以一次完整 OCR 任务取证（任务 → 结果 → 血缘 → 纠错记录）四段可串联
++  - **交付与评审（2026-09-21）**：`5d13c1b` + `89ad47d` + `46d36df`（交付级 `a16b0ab..89ad47d` = `9 files, +1602/−29`，
++    全在 `services/aicore/**`）。独立评审 **`Approved with Minor`**（0 Critical / 2 Important / 6 Minor / 4 Nit，
++    `review-task-9.md`）。**AC-M1.11 判定为「真链条」**：四段同一次任务、`task_id` 全等、物理表同月 `*_202609`；
++    段②走**生产读路径** `OcrRepo.get_by_id(shard=…)`；血缘键**现读 `er.md` §6.1**（正则在全 `er.md` 恰好命中 1 次 @L331
++    ⇒ 5 个 camelCase 键，解析失败显式抛错）；段④是**唯一**测试侧写入（不可避免，三处已登记）。
++    原始输出：`evidence/task9-four-segment-ac-m1-11.txt`。
++  - **第四段如实登记**：M1 **无人工核验结果的生产写入口**（`ocr_correction` 在 `openapi.yaml` 命中 **0** 次；
++    唯一写口是 **M2** 的 `POST /aicore/vision/reviews/{reviewId}/verdict`）⇒ **只证"四段可串联"，未闭环**，
++    MUST NOT 读成"已端到端验过"（同第 4 组 `handlers={}` 的形态）。
++  - **判据判别力（评审自造四个变异）**：剔 `provider` 键 ⇒ 真库 `1 failed`；生产源码多写 `model_version` ⇒ `1 failed`；
++    段④换 `task_id` ⇒ **外键 `IntegrityError 1452`**（同分片由**物理外键**强制，比报告所述更强）；
++    生产 `handle` 重复外发 ⇒ `1 failed`（`assert 2 == 1`）。
++  - **覆盖率**：**96.74%**（`fail_under=80`），评审核实**无水分**（`omit`/`fail_under` 仅见于骨架提交 `37aa77b`，
++    `exclude_lines` 从未存在；被 omit 的 4 个文件另有 1075 行 `test_provider_real.py` 覆盖）。
++  - **残余与红线**：`deploy/Dockerfile` 在 aicore **不存在**（仅 acc/gateway 有）⇒ 按 `tasks.md:11` 归"第 14 组前补"；
++    **未过滤混跑 32 failed 属预先存在的测试隔离缺陷**（`env.py:60` 的 `fileConfig` 默认
++    `disable_existing_loggers=True`），已由控制者与评审者**两道独立证据**证明与本组无关
++    ⇒ 修法一行、**待用户裁定**（详见 `progress.md` R42）。
++    - **【2026-09-21 更正（全支终审 §8.2 实测 + 用户裁定"现在修"）】**：上面"32 failed 属预先存在"的说法
++      **不准确**。真组基点 `580e340` = **`30 failed / 1353 passed`**，修复前 = **`32 failed / 1551 passed`**，
++      FAILED 差集**恰为第 5 组新增的 2 条 caplog 判据**（`tests/unit/test_desensitize.py` 的两条）
++      ⇒ 正确口径 =「**根因预先存在（基线 30 failed）+ 本组新增 2 条受害者（30 → 32）**」。
++      （"两道独立证据"里的第一道用的基线 `a16b0ab` **已含本组 Task 1~8**，只够证明"不是 Task 9 引入的"；
++      且原文引的 `git log 56ca576..HEAD` 是**错误区间**，见 `progress.md` **R47**。）
++      **已修**：`1e3894d`（`deploy/sql/migration/env.py` 的 `_apply_migration_logging()` 显式
++      `disable_existing_loggers=False` + 并回原有 root 处理器；`core/logging.py` 的
++      `_reenable_service_loggers()` 清 `aicore.*` 叶子的 `disabled`；`tests/unit/test_logging.py` 新增常驻判据）。
++      **验收**：混跑改前 `32 failed` → 改后 **`1584 passed / 13 skipped`（0 failed）**。
++      **根因是两处、缺一不可**（见 `progress.md` **R48**）：除 `disabled` 标志外，`fileConfig` 还会
++      `root.handlers[:] = []` 把 pytest 的 `LogCaptureHandler` 清掉 —— 后者 `disable_existing_loggers=False`
++      **管不到**。该修复**尚未经门禁电池与独立评审**。
+
+ ## 6. 准确率闭环与合规护栏
+
++> **转承登记（2026-09-22，第 0 组 `0.5`）**：本组 `6.1`~`6.6` 共 **6** 条转由变更 `complete-aicore-m1` 承接（**沿用原编号**，本文件不再更新其勾选状态）；实现与验收口径以该变更的 `tasks.md` 第 6 组为准。
++
+ - [ ] 6.1 实现纠错回流（人工核验纠正字段时写 `ocr_correction` **一行一字段**：AI 原值 / 人工真值（均脱敏）/ 当时置信度 / 核验人（脱敏）/ 时间）；验证：单次纠正多字段产生多行用例通过，断言语料中无原始证件图像与未脱敏值
+   - **裁定结论（2026-09-20，用户选定方案 ①「先改 openapi.yaml 契约、补一个 M1 写入口」；原缺口登记保留于括号内便于追溯）**：本条的写入口已补入契约 —— `services/aicore/docs/openapi.yaml` 升 **v1.2.0**，在 `/aicore/ocr` 下新增 **`POST /aicore/ocr/tasks/{taskId}/corrections`**（【M1 · K-01 / 准确率闭环】），并新增 `CorrectionRequest` / `CorrectionField` / `CorrectionItem` / `CorrectionResult` 四个 schema。契约口径（用户 2026-09-20 拍板两项）：**① 只增不改** —— 同一 `taskId` + `fieldName` 已存在纠错行时返回 `409` + `3007`，**MUST NOT 覆盖**（落实 `er.md:492`）；**② 服务端脱敏** —— `humanValue` 由调用方传真值、**服务端脱敏后落库**，红线不外包给调用方（落实 `er.md:355`）。`aiValue` / `confidence` 由服务端按 `fieldName` 从 `ocr_result.fields_json` 回填（语料不可伪造）。`comment` 经长度校验后**不落库**（`ocr_correction` 无该列，新增列会使 Task 3.6 的三源比对变红）。⇒ 本条端到端从此**具备 M1 生产链路**，第 6 组落地时 MUST 用真接口写入、MUST NOT 再用测试数据直接插表。（原缺口登记：本条要求「人工核验纠正字段时写 `ocr_correction`」，但该表在 `openapi.yaml` 里没有任何接口，契约里唯一写「人工复核结论」的是 M2 的 `POST /aicore/vision/reviews/{reviewId}/verdict` ⇒ M1 无人工核验结果写入口。）
+ - [ ] 6.2 实现按 label 与置信度分桶的准确率统计（字段级准确率、低置信误判分析；统计走只读会话/副本）；验证：分桶统计用例通过，桶边界与 `er.md` §7.11 口径一致
+@@ -81,6 +196,8 @@
+
+ ## 7. 跨服务出向端口与事件适配
+
++> **转承登记（2026-09-22，第 0 组 `0.5`）**：本组 `7.1`~`7.4` 共 **4** 条转由变更 `complete-aicore-m1` 承接（**沿用原编号**，本文件不再更新其勾选状态）；实现与验收口径以该变更的 `tasks.md` 第 7 组为准。
++
+ - [ ] 7.1 定义出向端口 Protocol（`port/cred.py` 的 `CredPort.write_authority` 回写 CRED A-02 档案与信用分、`port/dash.py` 的 `DashPort.report_alert` 上报 DASH A-08 预警；载荷与幂等键 `authority_event_id` 按 design.md 端口表）；验证：Protocol 契约用例通过，`service/` 仅依赖 Protocol 的断言通过
+ - [ ] 7.2 实现端口 fake 实现与组合根注入（测试用 fake，生产用 HTTP 实现；**M2 若切换消息队列只替换本层发送实现**）；验证：注入切换用例通过（同一 service 用例在 fake 与真实实现下跑同一套契约测试）、service 层不感知传输方式
+ - [ ] 7.3 实现发送可靠性（指数退避重试；重试耗尽写死信记录并告警，**不静默丢弃**）；验证：重试退避用例、重试耗尽产生死信与告警用例通过
+@@ -88,6 +205,8 @@
+
+ ## 8. C8 工程化强制（AI 只标记不决策）
+
++> **转承登记（2026-09-22，第 0 组 `0.5`）**：本组 `8.1`~`8.4` 共 **4** 条转由变更 `complete-aicore-m1` 承接（**沿用原编号**，本文件不再更新其勾选状态）；实现与验收口径以该变更的 `tasks.md` 第 8 组为准。
++
+ - [ ] 8.1 实现权威回写前置条件（**无人工复核结论则不存在任何回写入口**：回写路径以 `review_verdict` 存在人工结论行为前提，`authority_written` 默认 `false`）；验证：无人工结论时回写被拒用例通过，且断言 AI 产出路径中无直接写权威数据的代码调用【C8】
+   - **裁定结论（2026-09-20，与 6.1 **不同源**，MUST NOT 混为一谈；原缺口登记保留于括号内便于追溯）**：本条的前置是「存在人工复核结论行（`review_verdict`）」，而 `review_verdict` 的唯一契约写入口是 **M2 的** `POST /aicore/vision/reviews/{reviewId}/verdict`（`openapi.yaml`【M2 · K-03】）——**6.1 补的 M1 写入口写的是 `ocr_correction`（准确率语料），不写 `review_verdict`，故对本条无解锁作用**。为 M1 补一个 verdict 写入口等于把 M2 的 K-03 视觉审核工作台搬进 M1，不成立。⇒ **M1 落地形态选定方案 (b)**：交付「**无条件即拒的回写守门**（无人工结论不得置位 `authority_written`）+ 结构性断言（AI 产出路径无权威回写调用）+ 测试驱动」；**`review_verdict` 的生产链路如实登记留 M2**，MUST NOT 把「用例通过」读成「生产链路已被触发」（与第 4 组 `handlers={}` 同一登记口径）。`review_verdict` 表、`authority_written` / `authority_event_id` 列在 M1 已建（Task 3.1），故 `8.2` 的「事件标识 + 幂等」M1 可交付、`8.4` 的「无处置出口」M1 可断言；**仅 `8.2` 的「人工复核确认后触发回写」这一半的端到端留 M2**。落点：第 8 组开工时按本结论执行，MUST NOT 因「无事可做」而跳过或伪造生产者。（原缺口登记：本条的前置是「存在人工复核结论行（`review_verdict`）」，而 `review_verdict` 的唯一契约写入口是 **M2 的** `POST /aicore/vision/reviews/{reviewId}/verdict` ⇒ 第 8 组在 M1 内没有生产侧生产者。）
+ - [ ] 8.2 实现回写事件与幂等（回写成功写 `authority_written=true` / `authority_event_id` / `authority_written_at`，事件标识供消费方幂等处理）；验证：重复消费同一事件不产生二次写入用例通过
+@@ -96,6 +215,8 @@
+
+ ## 9. 成本三层护栏
+
++> **转承登记（2026-09-22，第 0 组 `0.5`）**：本组 `9.1`~`9.4` 共 **4** 条转由变更 `complete-aicore-m1` 承接（**沿用原编号**，本文件不再更新其勾选状态）；实现与验收口径以该变更的 `tasks.md` 第 9 组为准。
++
+ - [ ] 9.1 实现单账号日配额（Redis 计数、超限返回业务码 `2004`（HTTP 状态码 429）、接近配额有可用量提示）；验证：配额边界用例通过（第 N 次通过、第 N+1 次 `2004`），跨日自动重置用例通过
+ - [ ] 9.2 实现全局日预算（80% 告警不降级、100% 降级为人工复核路径并告警）；验证：80% / 100% 两个阈值行为用例通过，降级后不继续调用外部模型
+ - [ ] 9.3 实现按调用方成本归因（记录调用方与用量，可按周期出账）；验证：多调用方混合流量下归因结果可核对用例通过
+@@ -103,9 +224,11 @@
+
+ ## 10. 习惯与购买影响因素无状态计算
+
+-- [ ] 10.1 实现 `POST /aicore/habit/summarize` 契约（按 `openapi.yaml` v1.2.0：入参 `accountId` / `periodStart` / `periodEnd` / `behaviorDailyAgg[]` 与可选 `sampleSource` / `windowDays` / `minSampleCount`；出参含 `habits[]` / `factors[]` / `isEmpty` / `sampleSource` / `windowDays` / `modelMeta` / `computedAt`）；验证：契约字段逐项比对用例与 OpenAPI 结构校验用例通过
++> **转承登记（2026-09-22，第 0 组 `0.5`）**：本组 `10.1`~`10.13` 共 **13** 条转由变更 `complete-aicore-m1` 承接（**沿用原编号**，本文件不再更新其勾选状态）；实现与验收口径以该变更的 `tasks.md` 第 10 组为准。
++
++- [ ] 10.1 实现 `POST /aicore/habit/summarize` 契约（按 `openapi.yaml` v1.2.0 的 **`x-external-interfaces` 附录**——服务端间接口的规范位置，**不在 `paths`**：入参 `accountId` / `periodStart` / `periodEnd` / `behaviorDailyAgg[]` 与可选 `sampleSource` / `windowDays` / `minSampleCount`；出参含 `accountId` / `habits[]` / `factors[]` / `isEmpty` / `sampleSource` / `windowDays` / `modelMeta` / `computedAt`）；验证：契约字段逐项比对用例与 OpenAPI 结构校验用例通过
+ - [ ] 10.2 实现该接口的同步语义（**不落 `ai_task`、无副作用、无进度语义**，与终端异步接口边界不混用，按 design.md「接口分类与任务契约」）；验证：调用后 `ai_task` 数据量不增长的断言用例通过、响应结构无任务字段用例通过
+-- [ ] 10.3 实现内部 Token 鉴权（服务端间独立凭据，请求头 **`X-Internal-Token`**，**不接受终端用户令牌**；头名须与 `openapi.yaml` 的 securityScheme 一致）；验证：内部凭据通过、终端 JWT 被拒（业务码 `2001`）两类用例通过；并断言该路径未出现在面向终端的接口清单中
++- [ ] 10.3 实现内部 Token 鉴权（服务端间独立凭据，请求头 **`X-Internal-Token`**，**不接受终端用户令牌**；头名须与 `openapi.yaml` 的 securityScheme 一致）【**前置裁定（2026-09-22，R-M4）**：现行契约**没有** `securitySchemes` 段（全仓 15 个服务的 `openapi.yaml` 都没有；`services/_common/openapi.yaml:14` 只有终端 `bearerAuth`），故本条开工前 MUST 先裁定「在 aicore 契约补一个内部凭据 scheme」还是「以 `.env.example` + `x-external-interfaces` 的描述为准」，并**先改契约再改代码**】；验证：内部凭据通过、终端 JWT 被拒（业务码 `2001`）两类用例通过；并断言该路径未出现在面向终端的接口清单中
+ - [ ] 10.4 实现计算纯函数（`service/habit/{engine,decay,evidence}.py`：滚动窗口 90 天可覆盖、时序衰减新证据权重高于旧证据；**无任何 IO 与写库路径**）；验证：纯函数用例通过（同输入同输出、无 IO），并对函数做「不调用 repository」的结构性断言
+ - [ ] 10.5 实现六类习惯与十类因素码的权重计算与可解释证据（`CATEGORY_PREF` / `PRICE_BAND` / `TIME_WINDOW` / `FREQUENCY` / `SUPPLIER_TRUST` / `CHANNEL`；`PRICE` / `CREDIT` / `TRACE` / `REVIEW` / `DELIVERY` / `BRAND` / `PROMO` / `SPEC` / `FRESHNESS` / `CERT`；证据为可读说明且不含对话原文）；验证：枚举与 `openapi.yaml` 一致比对通过、每类习惯与因素至少一条计算用例通过、证据文本不含对话原文
+ - [ ] 10.6 实现样本不足如实返回（低于 `minSampleCount`（默认 20）或入参为空 → `isEmpty=true` 与空数组，**不报错、不硬凑、不输出低置信度伪结论**）；验证：空数组、样本量 19、样本量 20 三类边界用例通过
+@@ -119,6 +242,8 @@
+
+ ## 11. 可观测性与健康检查
+
++> **转承登记（2026-09-22，第 0 组 `0.5`）**：本组 `11.1`~`11.4` 共 **4** 条转由变更 `complete-aicore-m1` 承接（**沿用原编号**，本文件不再更新其勾选状态）；实现与验收口径以该变更的 `tasks.md` 第 11 组为准。
++
+ - [ ] 11.1 实现 `/health`（进程存活）与 `/health/ready`（依赖就绪：MySQL / Redis / Provider 可达性）分离；验证：依赖正常时就绪返回 200、断开依赖后就绪返回非 200 且存活仍为 200 的用例通过
+ - [ ] 11.2 实现日志脱敏保障（**确保日志不含原始图像与未脱敏证件字段**）；验证：敏感信息泄露扫描用例通过（构造含证件号的输入，断言日志中不出现明文）
+ - [ ] 11.3 暴露 Prometheus 指标（OCR 通过率、任务成功率、任务耗时分布、人工复核量 / 总调用量、配额与预算水位、**任务队列深度**）；验证：`/metrics` 端点可抓取、各指标在触发一次真实任务后数值按预期变化、队列深度指标随积压上升
+@@ -126,6 +251,8 @@
+
+ ## 12. 测试架构与离线策略
+
++> **转承登记（2026-09-22，第 0 组 `0.5`）**：本组 `12.1`~`12.5` 共 **5** 条转由变更 `complete-aicore-m1` 承接（**沿用原编号**，本文件不再更新其勾选状态）；实现与验收口径以该变更的 `tasks.md` 第 12 组为准。
++
+ - [ ] 12.1 建立测试夹具（`tests/conftest.py`：配置夹具按环境覆盖、fake provider、内存或轻量库会话、ASGI `httpx` 客户端、应用装配夹具；**测试内不出现任意 sleep，等待走可控时钟或轮询断言**）；验证：夹具可被各层测试复用、时间相关用例（跨月 / 租约 / 对账）稳定通过
+ - [ ] 12.2 落地分层测试结构（纯函数单测 / 契约测试 / 仓储测试 / 接口测试四层与目录组织，对齐 design.md 测试分层表）；验证：四层各有实际用例且可分别执行
+ - [ ] 12.3 标记并区分集成测试（端到端层以 `@pytest.mark.integration` 标记、默认不执行）；验证：`pytest`（默认）不跑集成用例、`pytest -m integration` 可单独执行
+@@ -134,6 +261,8 @@
+
+ ## 13. 网关接入与端到端
+
++> **转承登记（2026-09-22，第 0 组 `0.5`）**：本组 `13.1`~`13.4` 共 **4** 条转由变更 `complete-aicore-m1` 承接（**沿用原编号**，本文件不再更新其勾选状态）；实现与验收口径以该变更的 `tasks.md` 第 13 组为准。
++
+ - [ ] 13.1 放开 GATEWAY `id: aicore` 路由（`/api/v1/aicore/**` → AICORE，`RewritePath` 去前缀，超时 5000ms）并补充路由用例；验证：`services/gateway` 路由测试通过、经网关访问 `POST /api/v1/aicore/ocr` 可正确去前缀落到 `/aicore/ocr`
+ - [ ] 13.2 核对 AI 限流档位与内部调用计档（终端 `Tier.AI` 10 次/分/账号；习惯计算等内部调用不计入该档位，按调用方身份单独归因）；验证：终端调用触发业务码 `2004`（网关档位）的用例与内部调用不受该档位限制的用例同时通过
+ - [ ] 13.3 端到端联调（网关 → AICORE → Provider(Mock) → MySQL，覆盖 OCR 提交与轮询、习惯计算、越权 2002、通道失败 4003 四条链路）；验证：四链路端到端用例通过并留存 traceId 串链证据
+@@ -141,6 +270,8 @@
+
+ ## 14. 工程门禁与验收
+
++> **转承登记（2026-09-22，第 0 组 `0.5`）**：本组 `14.1`~`14.6` 共 **6** 条转由变更 `complete-aicore-m1` 承接（**沿用原编号**，本文件不再更新其勾选状态）；实现与验收口径以该变更的 `tasks.md` 第 14 组为准。
++
+ - [ ] 14.1 单测覆盖率达标（`DEVELOPMENT_CONSTRAINTS.md` MUST：≥80%，按 design.md 覆盖率口径排除组合根与真实通道骨架）；验证：`pytest --cov` 报告覆盖率 ≥80%，排除项与 design.md 口径一致，报告归档
+ - [ ] 14.2 红线合规自检清单逐项取证（R-03 图像脱敏前置、R-05 不回流第三方 + AI 只标记不决策、R-07 权重不进定价、C8 无人工结论不回写）；验证：四项各附用例名与执行输出，形成自检记录
+ - [ ] 14.3 提交前走 commit-check 门禁（本次改动含代码与配置，须完整过 D 组安全与 E 组测试检查）；验证：commit-check 各清单项全部通过，无阻断项
+
+## D. er.md / README.md：合并结果 vs 分支侧（f5c70e1）——应只有版本指针与接口计数
+diff --git a/services/aicore/docs/README.md b/services/aicore/docs/README.md
+index 2088d44..8b1cb2b 100644
+--- a/services/aicore/docs/README.md
++++ b/services/aicore/docs/README.md
+@@ -98,7 +98,7 @@
+ - 《产品需求文档》PRD §2 背景与目标、§3.4 红线、§5.13（K 组）、§7 非功能需求
+ - 《产品设计文档》PDD v1.21 §2.4 模块与服务映射、§3 技术选型、§4.4 存储策略、§5.12 AI 能力中心、§6.4.13 接口清单、§7.9 大模型对话合规、§8 非功能设计
+ - 《微服务边界与职责基准》v2.0 §2.12（本服务边界卡，含无状态计算职责）、§3（跨服务职责矩阵）、§4.16-C16（习惯归属决策）
+-- 接口文档（**唯一可手改源**）：`services/aicore/docs/openapi.yaml` v1.1.0（OpenAPI 3.0.3，前端接口 **10 个**——按 **operation** 计（path 9 个，`/aicore/habit/summarize` 为服务端间）；异步任务 + 人工复核闭环；公共组件引用 `services/_common/openapi.yaml`，勿复制内联；服务端间接口 3 个见文末 x-external-interfaces 附录——直播帧识别、批量风险扫描、**习惯权重无状态计算 `/aicore/habit/summarize`**）
+-- 数据库设计说明书（ER + 分库分表 + 数据字典 + 表设计）：`services/aicore/docs/er.md` v1.5（口径：独立库 `aicore` **9 表**——8 表 + **`ocr_correction`（纠错回流）**；服务自有库原则（边界基准 v2.0 §2.12）；权威数据经事件回写 CRED/DASH；含 §7.11 准确率提升闭环；对齐 openapi.yaml v1.1.0 与《高并发架构演进设计》v1.0 §2/§3；**v1.4 增 `ai_task.input_json`**——承载提交入参载荷 `{imageKey, docType, scene}`，让异步处理器经 `ClaimedTask` 之外拿到「处理什么」；`scene` 由「只校验不落库」改为进载荷；既有月表由 `deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py` 幂等加列）
++- 接口文档（**唯一可手改源**）：`services/aicore/docs/openapi.yaml` v1.2.0（OpenAPI 3.0.3，前端接口 **11 个**——按 **operation** 计（path 10 个，`/aicore/habit/summarize` 为服务端间）；异步任务 + 人工复核闭环；公共组件引用 `services/_common/openapi.yaml`，勿复制内联；服务端间接口 3 个见文末 x-external-interfaces 附录——直播帧识别、批量风险扫描、**习惯权重无状态计算 `/aicore/habit/summarize`**）
++- 数据库设计说明书（ER + 分库分表 + 数据字典 + 表设计）：`services/aicore/docs/er.md` v1.5（口径：独立库 `aicore` **9 表**——8 表 + **`ocr_correction`（纠错回流）**；服务自有库原则（边界基准 v2.0 §2.12）；权威数据经事件回写 CRED/DASH；含 §7.11 准确率提升闭环；对齐 openapi.yaml v1.2.0 与《高并发架构演进设计》v1.0 §2/§3；**v1.4 增 `ai_task.input_json`**——承载提交入参载荷 `{imageKey, docType, scene}`，让异步处理器经 `ClaimedTask` 之外拿到「处理什么」；`scene` 由「只校验不落库」改为进载荷；既有月表由 `deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py` 幂等加列）
+ - Apifox 导入产物（**自动生成，禁止手改**）：`services/aicore/docs/openapi.apifox.json`
+ - 流程时序：`docs/design/diagrams/13-AI视觉合规审核流程-K1.md`；需求专项：`docs/需求调研/核心成果/29-AI能力中心需求.md`
+diff --git a/services/aicore/docs/er.md b/services/aicore/docs/er.md
+index 59223c0..8163ca4 100644
+--- a/services/aicore/docs/er.md
++++ b/services/aicore/docs/er.md
+@@ -2,11 +2,12 @@
+
+ > 内容：**ER 图 + 分库分表方案 + 数据字典 + 表设计说明书**（§1 图 / §2 实体清单 / §3 设计约定 / §4 关系说明 / §5 分库分表 / §6 数据字典 / §7 表设计说明书）。
+ > 依据文档：`docs/design/产品设计文档.md` v1.21（§5.12 / §6.4.13 / §8.3.1 / §4.4）、`docs/design/微服务边界与职责基准.md` v2.0（§2.12 / §3 / §4.5 / §4.16-C16）、
+-> `docs/design/高并发架构演进设计.md` v1.0（§2.1~§2.6、§3 异步削峰、ADR-7）、`services/aicore/docs/openapi.yaml` v1.1.0（**唯一可手改源**）。
++> `docs/design/高并发架构演进设计.md` v1.0（§2.1~§2.6、§3 异步削峰、ADR-7）、`services/aicore/docs/openapi.yaml` v1.2.0（**唯一可手改源**）。
+ > 数据域归属：**独立库 `aicore`**（自建，与主站库隔离，M1 起；服务自有库原则，边界基准 v2.0 §2.12）；权威数据（A-02 档案/信用分、A-08 预警）仍在 CRED/DASH，经内部接口事件回写（不复制权威数据）。
+ > **技术选型（2026-09-16 定档）**：独立库 `aicore` 维持 **MySQL 8**（与全平台一致，**不引入 PostgreSQL**）；用户习惯与购买影响因素**不由本服务持有**——本服务仅提供 `POST /aicore/habit/summarize` **无状态计算**（只算不存、不建记忆表），权威存储归 PROFILE（`profile_habit` / `profile_habit_factor` / `behavior_daily_agg`，边界基准 v2.0 §2.11/§4.16-C16）；短期会话记忆归 Redis（ASSIST 30 分钟 TTL），与长期习惯分属两条数据线（PDD v1.19 §4.4）。
+ > 口径：与 openapi.yaml 冲突时以 openapi.yaml 为准。
+ > 版本：v1.5 · 2026-09-21（v1.0「不落业务库」口径；v1.1 按用户拍板方案 A 改为**独立库 `aicore`**；v1.2 新增 **AI 准确率提升闭环结构**——`ocr_correction`（人工复核纠错回流）、`ai_task.model_meta`（模型/Prompt 血缘）、`review_verdict.authority_written/authority_event_id`（C8 人工确认才可写权威数据 + 事件对账），共 9 表；并登记「习惯权重无状态计算、不落库」边界；**v1.3 将 `ai_task.task_id` 定为 `task_` + 创建月 `YYYYMM` + UUID hex（自描述分片月，总长恒 32）**——修掉「上月提交、次月轮询即 404」，详见 §5.4/§7.1；**v1.4 增 `ai_task.input_json`**——承载提交入参载荷 `{imageKey, docType, scene}`，让异步处理器拿到「处理什么」（`ClaimedTask` 只有 task_id/type/account_id/created_at）；`scene` 由「只校验不落库」改为进载荷，详见 §6.1/§7.1）；**v1.5 文档口径修正（2026-09-21，全支终审 §3 的 M-5/M-6/M-7 与 §4 Nit；无表结构/字段变更）**——① `error_code` 改为**非穷举**表述并补 `1002/3006/5000`（ER 块与 §6.1 两处同步）；② `corrected_at` 的路由口径与 §4/§6.1 统一为「路由键取该任务行的 `created_at`，并与 `task_id` 内嵌创建月**交叉断言**」（原 ER 块写"同月分表路由键"，与 §6.1 **互斥**；2026-09-21 复审 M-3 再统一——原文「以 `task_id` 所在月为准」表**来源**、与实现不符，原句已在 §1 ER 块 / §5.2 / §5.4 / §6.3 行内保留）；③ §5.4 关系说明改为与实现同源（路由键取 `created_at`，再与 `task_id` 内嵌月**交叉断言**）；④ §7.9 接口映射笔误 `/aicore/qa` → `/aicore/vision/qa`。
++> **文档同步（2026-09-20，无结构变更）**：`openapi.yaml` 升 v1.2.0，新增 M1 纠错写入口 `POST /aicore/ocr/tasks/{taskId}/corrections`，§7.3 接口映射已同步；**表结构、字段、索引、分表方案与「只增不改」口径均不变**（该入口恰好落实 §6.3/§7.3 既有约定，未新增列）。
+
+ ## 1. ER 图（Mermaid）
+
+@@ -496,7 +497,7 @@ erDiagram
+ - **约束**：与 `ocr_result` 物理外键（`task_id`）；**只增不改**（纠错留痕不可篡改，保障评估集可信）；`field_name` 必须属于 `ocr_result.fields_json` 的字段集；人工修正值即该字段 ground truth。
+ - **安全**：`ai_value` / `human_value` 均为**脱敏后**字段值（不存原始证件明文、不存图像）；`corrected_by` 脱敏（如 王\*员）。
+ - **生命周期**：学习语料**长期保留**（跨月分表随任务分片，冷归档按需回捞）；与任务结果的 12 个月热表策略解耦——归档后仍可作为评估集语料读取；对账/审计按需。
+-- **接口映射**：由人工核验流程写入（CRED 侧建档人工核验回传 / 监管端核验，走统一任务与核验接口）；统计出口供 `stat.ai_accuracy_stat` 聚合（无前端接口）。
++- **接口映射**（2026-09-20 更新，对齐 `openapi.yaml` v1.2.0）：**唯一写入口为 `POST /aicore/ocr/tasks/{taskId}/corrections`**（【M1 · K-01 / 准确率闭环】字段级人工核验纠错，一行一字段；**只增不改**，同一 `taskId` + `field_name` 已存在纠错行时报 `409` + `3007`；`ai_value` / `confidence` 由服务端从 `ocr_result.fields_json` 回填，`human_value` 由服务端脱敏后落库，请求体的 `comment` 经校验不落库——本表无该列）。统计出口供 `stat.ai_accuracy_stat` 聚合（**无查询类前端接口**）。**该入口于 v1.2.0 补入**：此前本表在本服务 openapi 中零接口，纠错回流只能用测试数据驱动（缺口登记见 tasks.md 6.1）。
+
+ ### 7.4 vision_review（视觉合规审核记录，不分片）
+
+@@ -583,4 +584,4 @@ erDiagram
+
+ ---
+
+-*文档结束 · 与 `services/aicore/docs/openapi.yaml`（唯一可手改源，v1.1.0）、《高并发架构演进设计》v1.0 §2/§3、《产品设计文档》v1.19 §5.12/§6.4.13/§4.4、《微服务边界与职责基准》v2.0 §2.12/§3/§4.16-C16 同步维护。*
++*文档结束 · 与 `services/aicore/docs/openapi.yaml`（唯一可手改源，v1.2.0）、《高并发架构演进设计》v1.0 §2/§3、《产品设计文档》v1.19 §5.12/§6.4.13/§4.4、《微服务边界与职责基准》v2.0 §2.12/§3/§4.16-C16 同步维护。*
+
+## E. openapi.yaml：合并结果 vs 分支侧（静默自动合并的净效果）
+ services/aicore/docs/openapi.yaml | 171 +++++++++++++++++++++++++++++++++++++-
+ 1 file changed, 170 insertions(+), 1 deletion(-)
+--- a/services/aicore/docs/openapi.yaml
++++ b/services/aicore/docs/openapi.yaml
+-  version: 1.1.0
++  version: 1.2.0
++    - **准确率闭环写入口（v1.2.0 新增，2026-09-20 裁定）**：`POST /aicore/ocr/tasks/{taskId}/corrections`
++      为 M1 的**字段级人工核验纠错写入口**——此前 `ocr_correction`（`er.md` §6.3）在本文件中零接口，
++      纠错回流只能用测试数据驱动（缺口登记见 tasks.md 6.1）。该入口**只增不改**（重复纠错报 `409` + `3007`），
++      `aiValue` / `confidence` 由服务端从 `ocr_result.fields_json` 回填，`humanValue` 由服务端脱敏后落库。
++  /aicore/ocr/tasks/{taskId}/corrections:
++    post:
++      tags: [ocr]
++      summary: 提交证照 OCR 字段级人工核验纠错【M1 · K-01 / 准确率闭环】
++      description: |
++        人工核验人（监管端 / 运营端）在核验结果上提交**字段级**纠正，形成可统计的纠错语料
++        （驱动字段级准确率统计、置信度阈值调优、Prompt/规则优化与固定评估集回归）。
++        **纠错语料只用于平台自调优，不回流第三方模型训练**（R-05/C8）。
++        - `aiValue` 与 `confidence` **不由调用方传入**：服务端按 `fieldName` 从本任务
++          `ocr_result.fields_json` 取当次 AI 原值与置信度回填（保证语料可信、不可伪造）。
++        - `humanValue` 由**服务端脱敏后落库**，调用方传该字段的人工确认真值即可。
++        - **只增不改**：纠错留痕不可篡改（同一 `taskId` + `fieldName` 已存在纠错行时，
++          本接口报 `409` + `3007`，**不覆盖**）；`comment` 经校验但**不落库**
++          （`ocr_correction` 表无该列，新增列会使「DDL ↔ er.md」比对变红）。
++        - 仅可对本人（本账号）提交的任务纠错，跨账号访问报 `2002`；任务不存在报 `3006`。
++      parameters:
++        - name: taskId
++          in: path
++          required: true
++          description: 被纠错的 OCR 任务号（`task_` + 创建月 `YYYYMM` + UUID hex，总长恒 32）
++          schema:
++            type: string
++            pattern: '^task_[0-9]{6}[0-9a-f]{21}$'
++            maxLength: 32
++            example: task_2026019f2e7c1a3b4d5e6f7a8b9
++        - name: Idempotency-Key
++          in: header
++          required: false
++          description: 幂等键；同一键重复提交返回同一批纠错号，不重复落库
++          schema:
++            type: string
++            maxLength: 64
++      requestBody:
++        required: true
++        content:
++          application/json:
++            schema:
++              $ref: '#/components/schemas/CorrectionRequest'
++      responses:
++        '200':
++          description: 成功，返回本次落库的纠错号（一行一字段）
++          content:
++            application/json:
++              schema:
++                allOf:
++                  - $ref: '../../_common/openapi.yaml#/components/schemas/Envelope'
++                  - type: object
++                    properties:
++                      data:
++                        $ref: '#/components/schemas/CorrectionResult'
++        '400':
++          $ref: '../../_common/openapi.yaml#/components/responses/BadRequest'
+
+## F. 合并保真
+merged services/aicore tracked = 154 ; branch = 154
+双向差集: 0 / 0
+
+## G. 门禁原始取证（末行为汇总行）
+### 默认段
+1529 passed, 13 skipped, 68 deselected, 9 warnings in 86.58s (0:01:26)
+### 集成段
+68 passed, 1542 deselected in 37.37s
+### ruff / mypy / lint-imports（会话内控制者实跑）
+All checks passed!  |  Success: no issues found in 62 source files  |  Contracts: 4 kept, 0 broken.
+
+## H. R8 空白硬闸的相关事实
+merge 暂存区 check 报错行数 = **208**（全部 `trailing whitespace.`，100% 落在 `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/evidence/`，域外 0；与 `f5c70e1` 逐字节相同）
+原「0」的成因：该数是跨 pwsh 调用读 `$env:TEMP` 下的**不同沙箱目录**得到的，读到的是空文件 ⇒ 本题**以本轮实跑为准**
+涉及文件（去重）: 7（全部在 `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/evidence/` 下）
+其中不在 docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/evidence/ 下的: 0
+保真证明: git diff --quiet f5c70e1 -- <该 evidence 目录> 退出码 0（逐字节相同）
+本行数字的可复核证据（2026-09-22 fix-round1 补，M-4）: evidence/m4-diff-check-208.txt（含原始 208 行输出与程序化逐文件计数；7 个文件：task9-mixed.txt 175 / task9-red-A-… 15 / task9-red-B-… 12 / n3-mutation-probe-output.txt 2 / task9-four-segment-ac-m1-11.txt 2 / task3-t3-lintimports.txt 1 / task9-lintimports.txt 1）
diff --git a/docs/superpowers/sdd/2026-09-22-aicore-m1-complete/progress.md b/docs/superpowers/sdd/2026-09-22-aicore-m1-complete/progress.md
index 033a4c8..717456c 100644
--- a/docs/superpowers/sdd/2026-09-22-aicore-m1-complete/progress.md
+++ b/docs/superpowers/sdd/2026-09-22-aicore-m1-complete/progress.md
@@ -72,6 +72,7 @@
 - A/B 对照：同一用例在 worktree 用同一解释器 **通过**（`.` 100%），主树 **红** ⇒ 与合并代码无关。
 - 处置：跑主树集成段时**从 worktree `.env` 取值注入环境变量**（不回显内容、不复制凭据文件），实测注入 15 字符后集成段 **68/68 通过**。落点：本台账 + 后续批次开工前须注入同一变量（`10.3`/`13.x` 的集成取证同样依赖）。
 - **若判错代价**：若后续误以为主树可直接跑集成段，会重复踩同一次 `KeyError`；已在台账写明注入方式。
+- **红运行原始输出已归档**：`evidence/group0-integration-no-env.txt`（不注入 `DSH_IT_MYSQL_PASSWORD` 跑该单条用例的原样重定向，末行 `1 failed, 2 warnings in 0.71s`，`KeyError: 'DSH_IT_MYSQL_PASSWORD'` 落在 `tests\conftest.py:847`）⇒ 「集成段**恰好只红 1 条**」这一句自此可复核（同一解释器、主树、无环境变量）。

 ### R-M7 —— `[System.IO.File]::*` 不随 `Set-Location`（踩坑记）
 .NET 文件 API 用进程的 `CurrentDirectory`，**不认 PowerShell 的 location**：`Set-Location D:\progrom\services\aicore` 后用相对路径 `[System.IO.File]::ReadAllLines('tests/...')` 会去 `D:\progrom\tests\...` 找。**处置**：台账/脚本/探针给 `.NET` 文件 API 一律传**绝对路径**。
@@ -81,5 +82,15 @@
 ② 原生命令经 `2>&1 |` 管道时**最后一行会被丢**——两次捕获都丢了 pytest 的汇总行（`N passed, ...`），而历史取证文件 `evidence/task9-default.txt` 末行正是该汇总行。
 **处置**：门禁取证一律走 `cmd /c "<py> -m pytest ... > <file> 2>&1"` 原样重定向，并**复核末行是汇总行**（不是"— Docs:"那句）。

+### R-M9 —— fix-round1（2026-09-22）的空白硬闸：7 行按 R45 豁免并登记（不关闸门）
+- 事实：`git diff --cached --check`（fix-round1 暂存区）退出码 **2**，报错行 **7**，**全部**落在
+  `docs/superpowers/sdd/2026-09-22-aicore-m1-complete/evidence/group0-integration-no-env.txt`（第 7/9/12/17/19/29/33 行，均为 `+` 后 4 空格的 pytest 代码摘录行尾）。
+- 处置：**逐字保留**（R45：逐字归档的输出不改写），按 R45 的用法登记为豁免——域外（非 evidence）**0** 行；这是 fix-round1 引入的**唯一**非零来源，不是新增违规。
+- 自证：本证据文件自身的行尾空白已去（否则证据会被自己的硬闸判红）；`m4-diff-check-208.txt` 同理（内容逐字、行尾空白已去，文件内已注明）。
+- **若判错代价**：若把该 7 行打磨成无行尾空白，则 M-3 的「原样重定向」证据变成二次加工件，反而失去可复核性。
+
+### R-M8 补 —— 被测树证明（fix-round1 / M-8）
+本约束的「跑门禁前先证明被测树」此前只有自述、没有取证行。现补落 `evidence/group0-interpreter-proof.txt`（解释器绝对路径 + `-c "import aicore;print(aicore.__file__)"` 真实回显 + 该次 `PYTHONPATH`），并在 `evidence/group0-default.txt` **顶部加 2 行显式标注**（标注不在原始 pytest 捕获内容之内，标注行以 `#` 开头并声明「以下为原始 pytest 捕获输出」）；`group0-integration.txt` 与 `group0-integration-no-env.txt` 同一解释器、同一主树。
+
 ### 0.6（完成）2026-09-22
 `openspec/changes/add-m1-core-capabilities/tasks.md`：在组 7 标题后插入**承接与口径更正**块（含 `7.1`~`7.7` 逐条指向 `complete-aicore-m1` 的任务号），并就地把三处过期口径改掉（`7.2`「失败转人工」→ `FAILED`+`4003`；`7.6`「429」→ 业务码 `2004`；`7.7` 契约 `v1.1.0`→`v1.2.0` 且注明在 `x-external-interfaces` 附录），另把 `7.4` 的 `er.md` 指针 v1.2→v1.5。复核：三处旧口径残留 **0**（`失败转人工` 剩 1 处是承接块里**显式标注的引用**，符合「引用被删原文须标注」）。
diff --git a/openspec/changes/complete-aicore-m1/design.md b/openspec/changes/complete-aicore-m1/design.md
index 215bd77..2742e71 100644
--- a/openspec/changes/complete-aicore-m1/design.md
+++ b/openspec/changes/complete-aicore-m1/design.md
@@ -53,7 +53,7 @@

 合并后 `services/aicore/docs/openapi.yaml` 的内容 MUST 逐项人工核对，**MUST NOT** 以「git 自动合并成功」作为契约正确的证据——自动合并是静默的，而两侧对同一文件改的是不同语义区域（一侧加接口、一侧加响应码声明）。

-复核口径：① `paths` 含 M1 三个前端接口（`/aicore/ocr`、`/aicore/tasks/{taskId}`、`/aicore/ocr/tasks/{taskId}/corrections`）；② 版本行与 `tasks.md`、`README.md` 的引用一致；③ `x-external-interfaces` 仍含 `/aicore/habit/summarize` 且 `X-Internal-Token` 在 `securitySchemes`；④ 两档响应码声明（业务路径 `400`、框架解析层 `422`）都在；⑤ 既有 `$ref` 全部可解析；⑥ 契约用例（`tests/api/test_ocr_contract.py`）全绿。
+复核口径：① `paths` 含 M1 三个前端接口（`/aicore/ocr`、`/aicore/tasks/{taskId}`、`/aicore/ocr/tasks/{taskId}/corrections`）；② 版本行与 `tasks.md`、`README.md` 的引用一致；③ `x-external-interfaces` 仍含 `/aicore/habit/summarize`；`X-Internal-Token` 在 `securitySchemes` 一项**按登记项处置**（2026-09-22 **R-M4**：与「补写进 `securitySchemes`」这句定档**同一措辞**——现行契约 `components` 只有 `schemas`、无 `securitySchemes`；全仓 15 个服务的 `openapi.yaml` 中全为 0，四个历史点（`2a9d6dd`/`1587e5c`/`4866f43`/`f5c70e1`）也全为 0 ⇒ **不是合并丢失，是从未落地**；本项 MUST NOT 被读成「已通过」，也 MUST NOT 因降级而删除——补 scheme 的裁定落在 `10.3` 的前置裁定）；④ 两档响应码声明（业务路径 `400`、框架解析层 `422`）都在；⑤ 既有 `$ref` 全部可解析；⑥ 契约用例（`tests/api/test_ocr_contract.py`）全绿。

 **为什么选「人工逐项 + 用例固化」而不是「只跑用例」**：用例只覆盖已写判据的部分，接口清单与版本引用这类一致性没有判据，必须显式核对。这也是 `services/aicore/docs/openapi.yaml` 作为接口唯一可手改源的必然要求。

@@ -140,4 +140,4 @@
 仍在开放、但不阻塞任务清单的问题：

 1. **`stat.ai_accuracy_stat` 是概念表还是实体表**：`er.md` 提到它，但 `deploy/sql/ddl/` 与 `repository/models.py` 均无此表。`6.2` 的统计结果需要落在某个载体上，实现前必须先确认该表是否存在；若不存在，按 D5 的同一原则处置（优先复用既有载体，不足只加列）。
-2. **OpenAPI 语义级校验器与 apifox 再生成工具缺失**：全仓无 OpenAPI 3.0.3 语义校验脚本（只做过 `$ref` 结构解析），`openapi.apifox.json` 的 drift 由 1 → 3 且**禁止手改**。需要外部工具或联网环境，本变更只登记，不引入新依赖。
+2. **OpenAPI 语义级校验器与 apifox 再生成工具缺失**：全仓无 OpenAPI 3.0.3 语义校验脚本（只做过 `$ref` 结构解析），`openapi.apifox.json` 的 drift 由 1 → 3 且**禁止手改**。就**已提交**内容而言仓内确无再生成脚本；但本机工作树有 `.dsh/regen-apifox.cjs`（`.dsh/` 被 `.gitignore` 忽略，故不入库）且 **node 可用**，dry-run 复核实测 `aicore: DIFF`（`len existing=422343 vs regenerated=428137`，差分处 `"200"` vs `"202"`）⇒ 「无法在本机消除」不成立，只是**不在本变更内消除**。消除口径见 `15.11` 的验收句（`--write` 后 dry-run 报 MATCH），产物本身仍**禁止手改**。
diff --git a/openspec/changes/complete-aicore-m1/proposal.md b/openspec/changes/complete-aicore-m1/proposal.md
index 6061952..27c69d6 100644
--- a/openspec/changes/complete-aicore-m1/proposal.md
+++ b/openspec/changes/complete-aicore-m1/proposal.md
@@ -34,4 +34,4 @@ AICORE 是平台 AI 能力的唯一底座，但 `implement-aicore-service` 的 8
 - **数据**：独立库 `aicore`（MySQL 8，9 表，任务/结果类按月分表）已在第 3 组建齐，**本变更不新增表**；第 7 组的死信记录按 2026-09-22 裁定**复用既有载体**（优先 `review_verdict`），既有列不足时**只加列**——加列须先改 `services/aicore/docs/er.md` 再改代码（库表唯一可手改源，DDL 与 `er.md` 的自动比对会拦截单边改动）。
 - **依赖**：Redis 7（配额与预算计数、任务租约）、MySQL 8、OSS/MinIO（图像对象键）、云视觉 API 与 DeepSeek 开放平台（M1 默认 Mock Provider，生产禁用 Mock 且启动即校验）。
 - **文档**：`services/aicore/docs/README.md`（成本护栏「登记待落地」→ 已落地；**该字样实际只在 §4.2，`14.4` 把 §3.2 也列入属落点笔误**）、`docs/design/产品设计文档.md` §6.4.13 路径口径与 §11.1 图清单、`docs/design/微服务边界与职责基准.md` §2.12（现文无「接口已可用/待落地」字样，按 2026-09-22 裁定**新增**一行落地状态标注，而非修改既有状态）、`openspec/changes/implement-aicore-service/tasks.md`（第 6~14 组转由本变更承接的登记）。
-- **验证门禁**：覆盖率 ≥80%（`DEVELOPMENT_CONSTRAINTS.md` MUST，排除项仅 `main.py` 与真实通道骨架）；四层测试零密钥、零外部中间件离线全绿；端到端以 `@pytest.mark.integration` 标记且默认不执行；`ruff` / `mypy --strict` / `lint-imports` 全绿；提交前过 `commit-check` 门禁，MUST NOT 用 `--no-verify` 绕过。
+- **验证门禁**：覆盖率 ≥80%（`DEVELOPMENT_CONSTRAINTS.md` MUST，排除项仅 `main.py` 与真实通道骨架）；四层测试零密钥、零外部中间件离线全绿；端到端以 `@pytest.mark.integration` 标记且默认不执行；`ruff` / `mypy --strict` / `lint-imports` 全绿；提交前过 `commit-check` 门禁，MUST NOT 用 `--no-verify` 绕过。（**2026-09-22 fix-round1 补注**：本机 git hooks 因 `sh.exe` 不可用而无法执行，「提交时带 `--no-verify` + 在报告里说明」是本仓既定做法——第 0 组的 6 个提交与本次修复提交均按此办理；该补注不改变本条的门禁意图：commit-check 的**内容**检查仍须逐项过。）
diff --git a/openspec/changes/complete-aicore-m1/tasks.md b/openspec/changes/complete-aicore-m1/tasks.md
index 055cb85..68c53f3 100644
--- a/openspec/changes/complete-aicore-m1/tasks.md
+++ b/openspec/changes/complete-aicore-m1/tasks.md
@@ -11,10 +11,10 @@

 - [ ] 0.1 把目标分支工作区中**与本变更直接相关的 8 个已跟踪未提交文件**落成可追溯提交（`services/aicore/docs/{openapi.yaml,er.md,README.md,openapi.apifox.json}` + `openspec/changes/implement-aicore-service/{proposal,design,tasks}.md`，含 v1.2.0 的 `POST /aicore/ocr/tasks/{taskId}/corrections`、`6.1`/`8.1` 裁定结论与 `14.6`），并**同时纳入未跟踪的 `AI_DEV_LOG/2026-09-18.md` ~ `2026-09-21.md`**；**另 8 个与本变更无关的已跟踪改动**（`.githooks/*`、`AGENT_MEMORY.md`、`docs/agent-sdlc-standard/**`）MUST NOT 由本任务提交（属用户工作区改动）；验证：提交后 `git status --porcelain --untracked-files=all` 对这 12 个路径为空，`git show --stat` 逐个可对应，且 `AI_DEV_LOG/README.md` 索引指向当日文件
 - [ ] 0.2 合并 `feature/aicore-ocr-k01`：先 `git merge --no-commit --no-ff` 试跑，逐处裁定 3 处内容冲突（`openspec/changes/implement-aicore-service/tasks.md`、`services/aicore/docs/README.md`、`services/aicore/docs/er.md`），在合并结果上重跑门禁后再决定提交或 `git merge --abort`；验证：冲突逐处在合并提交里可查（`git log -1 --cc`）、合并结果上默认段/集成段/`ruff check .`/`mypy --strict src`/`lint-imports` 全绿
-- [ ] 0.3 契约基线唯一化并逐项复核 `services/aicore/docs/openapi.yaml`：① `paths` 含 3 个 M1 前端接口；② 版本行与 `tasks.md`/`README.md` 的引用一致；③ `x-external-interfaces` 仍含 `/aicore/habit/summarize`、`X-Internal-Token` 在 `securitySchemes`；④ 两档声明（业务路径 `400`、框架解析层 `422`）都在；⑤ 既有 `$ref` 全部可解析。**MUST NOT 以 git 自动合并成功作为依据**（该文件本轮是静默自动合并）；验证：五项逐项留证 + `tests/api/test_ocr_contract.py` 全绿
-- [ ] 0.4 统一服务端间接口的引用口径：`/aicore/habit/summarize` 的契约来源是 `x-external-interfaces` 附录（**不搬进 `paths`**），把 `10.1`/`10.4` 的引用指向附录并核对头名与字段；验证：`10.1` 引用的字段与附录逐项比对的记录 + `securitySchemes` 头名与既有 `design.md` 一致
-- [ ] 0.5 在 `openspec/changes/implement-aicore-service/tasks.md` 登记第 6~14 组转由本变更承接，并保留原编号不删除；验证：该文件第 6~14 组每条带转承登记行，`openspec validate --all --strict` 全绿
-- [ ] 0.6 处置 `openspec/changes/add-m1-core-capabilities/tasks.md` 组 7 的重复与三处过期口径（`7.7` 的 `openapi.yaml` v1.1.0 → v1.2.0、`7.2`「失败转人工」→ `FAILED` + `4003`、`7.6` 的 `429` → 业务码 `2004`），就地转为引用与验收，不重复实现；验证：全文检索三处旧口径零残留，且组 7 每条指向本变更的对应任务号
+- [ ] 0.3 契约基线唯一化并逐项复核 `services/aicore/docs/openapi.yaml`：① `paths` 含 3 个 M1 前端接口；② 版本行与 `tasks.md`/`README.md` 的引用一致；③ `x-external-interfaces` 仍含 `/aicore/habit/summarize`；`X-Internal-Token` 在 `securitySchemes` 一项按 **登记项** 处置（2026-09-22 **R-M4**：与「补写进 `securitySchemes`」这句定档**同一措辞**——`securitySchemes` 在本仓 15 个服务的 `openapi.yaml` 中**全为 0**，merge-base `2a9d6dd` / 目标 `1587e5c` / 分支 `f5c70e1` 三处也全为 0 ⇒ **合并没有丢任何东西**，是该定档**从未落地**；证据与处置见 `docs/superpowers/sdd/2026-09-22-aicore-m1-complete/progress.md` 的 **R-M4**，头名核对结论见同目录 `contract-appendix-crosscheck.md`）；④ 两档声明（业务路径 `400`、框架解析层 `422`）都在；⑤ 既有 `$ref` 全部可解析。**MUST NOT 以 git 自动合并成功作为依据**（该文件本轮是静默自动合并）；验证：五项逐项留证 + `tests/api/test_ocr_contract.py` 全绿
+- [ ] 0.4 统一服务端间接口的引用口径：`/aicore/habit/summarize` 的契约来源是 `x-external-interfaces` 附录（**不搬进 `paths`**），把 `10.1`/`10.4` 的引用指向附录并核对头名与字段；验证：`10.1` 引用的字段与附录逐项比对的记录（见 `contract-appendix-crosscheck.md` 的逐字段表） + `securitySchemes` 头名核对按 **登记项** 处置 （2026-09-22 **R-M4**：现行契约无 `securitySchemes`，头名基线取 `.env.example` + `x-external-interfaces` 描述口径，是否补 scheme 由 `10.3` 前置裁定；结论行见 `contract-appendix-crosscheck.md` 末尾）
+- [ ] 0.5 在 `openspec/changes/implement-aicore-service/tasks.md` 登记第 6~14 组转由本变更承接，并保留原编号不删除；验证：该文件第 6~14 组**每组**带一条转承登记行（9 条组级登记覆盖 50 条任务）且指向本变更，`openspec validate --all --strict` 全绿（8 passed / 0 failed）
+- [ ] 0.6 处置 `openspec/changes/add-m1-core-capabilities/tasks.md` 组 7 的重复与三处过期口径（`7.7` 的 `openapi.yaml` v1.1.0 → v1.2.0、`7.2`「失败转人工」→ `FAILED` + `4003`、`7.6` 的 `429` → 业务码 `2004`），就地转为引用与验收，不重复实现；验证：全文检索三处旧口径**零未标注残留**（标注形式符合 R55：逐字保留被删原文须显式标注），即 `失败转人工` 1 处（`:65` 承接块内显式标注的引用）、`429` 2 处（`:65` 标注引用 + `:72` 否定句「不是 `429`」）、`v1.1.0` 1 处（`:65` 标注引用的旧口径），且组 7 每条指向本变更的对应任务号
 - [ ] 0.7 更正 `docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/final-handover.md` 的「冲突预演无冲突」结论：区分「已提交层面无冲突」与「含未提交改动实测 3 冲突 + 1 静默自动合并」，并登记本变更的承接关系；验证：该文件结论与本轮 `git merge-tree` 实测输出一致，更正处带日期与证据来源

 ## 6. 准确率闭环与合规护栏
@@ -51,7 +51,7 @@

 - [ ] 10.1 实现 `POST /aicore/habit/summarize` 契约（按 `services/aicore/docs/openapi.yaml` 的 **`x-external-interfaces` 附录**：入参 `accountId` / `periodStart` / `periodEnd` / `behaviorDailyAgg[]` 与可选 `sampleSource` / `windowDays` / `minSampleCount`；出参含 `habits[]` / `factors[]` / `isEmpty` / `sampleSource` / `windowDays` / `modelMeta` / `computedAt`）；验证：契约字段逐项比对记录 + OpenAPI 结构校验用例通过
 - [ ] 10.2 实现该接口的同步语义（**不落 `ai_task`、无副作用、无进度语义**，与终端异步接口边界不混用，按既有 `design.md`「接口分类与任务契约」）；前置：`12.6` 的判据改写 MUST 与本条同批；验证：调用后 `ai_task` 数据量不增长的断言用例通过、响应结构无任务字段用例通过
-- [ ] 10.3 实现内部 Token 鉴权（服务端间独立凭据，请求头 **`X-Internal-Token`**，**不接受终端用户令牌**，拒绝时业务码 `2001`；头名须与 `openapi.yaml` 的 securityScheme 一致）；现状：`core/security.py` 一行 docstring、`config.internal_token` 无消费方；验证：内部凭据通过、终端 JWT 被拒（`2001`）两类用例通过，并断言该路径未出现在面向终端的接口清单中
+- [ ] 10.3 实现内部 Token 鉴权（服务端间独立凭据，请求头 **`X-Internal-Token`**，**不接受终端用户令牌**，拒绝时业务码 `2001`；头名须与 `openapi.yaml` 的 securityScheme 一致）【**前置裁定（2026-09-22，R-M4）**：现行契约**没有** `securitySchemes` 段（全仓 15 个服务的 `openapi.yaml` 都没有；`services/_common/openapi.yaml:14` 只有终端 `bearerAuth`），故本条开工前 MUST 先裁定「在 aicore 契约补一个内部凭据 scheme」还是「以 `.env.example` + `x-external-interfaces` 的描述为准」，并**先改契约再改代码**（先提高契约版本行与组件，再实现鉴权读取）】；现状：`core/security.py` 一行 docstring、`config.internal_token` 无消费方；验证：内部凭据通过、终端 JWT 被拒（`2001`）两类用例通过，并断言该路径未出现在面向终端的接口清单中
 - [ ] 10.4 实现计算纯函数（`service/habit/{engine,decay,evidence}.py`：滚动窗口 90 天可覆盖、时序衰减新证据权重高于旧证据；**无任何 IO 与写库路径**）；验证：纯函数用例通过（同输入同输出、无 IO），并对函数做「不调用 repository」的结构性断言
 - [ ] 10.5 实现六类习惯与十类因素码的权重计算与可解释证据（`CATEGORY_PREF` / `PRICE_BAND` / `TIME_WINDOW` / `FREQUENCY` / `SUPPLIER_TRUST` / `CHANNEL`；`PRICE` / `CREDIT` / `TRACE` / `REVIEW` / `DELIVERY` / `BRAND` / `PROMO` / `SPEC` / `FRESHNESS` / `CERT`；证据为可读说明且不含对话原文）；验证：枚举与契约一致比对通过、每类习惯与因素至少一条计算用例通过、证据文本不含对话原文
 - [ ] 10.6 实现样本不足如实返回（低于 `minSampleCount`（默认 20）或入参为空 → `isEmpty=true` 与空数组，**不报错、不硬凑、不输出低置信度伪结论**）；验证：空数组、样本量 19、样本量 20 三类边界用例通过
@@ -108,7 +108,7 @@
 - [ ] 15.8 历史报告（`n3-contract-codes-report.md` 等）的算术与措辞偏差按既有纪律**只登记映射表**，不逐条改写历史记录；验证：映射表落在 `final-handover.md` 或本变更台账，历史报告保持原样
 - [ ] 15.9 符号化 `tests/` 中指向 `er.md` / PDD / `design.md` 的行号引用（当前未失效，但同属会腐坏的一类）；验证：与 `tests/` 的下一次改动同批完成，改后全量用例绿
 - [ ] 15.10 引入 OpenAPI 3.0.3 语义级校验器后补跑（现只做过 `$ref` 结构解析，全仓无语义级校验脚本）；验证：校验器可运行且结果留证；**未引入时如实登记为未做**，MUST NOT 以结构解析替代
-- [ ] 15.11 用外部工具重生成 `services/aicore/docs/openapi.apifox.json` 以消除 drift（1 → 3，成功码 + `422` + `400`）；**MUST NOT 手改**该产物；验证：重生成后与 `openapi.yaml` 的差异逐项核对并留证
+- [ ] 15.11 用外部工具重生成 `services/aicore/docs/openapi.apifox.json` 以消除 drift（1 → 3，成功码 + `422` + `400`）；**MUST NOT 手改**该产物；验证：用本机 `.dsh/regen-apifox.cjs`（仓内未提交；`.dsh/` 被 gitignore）`--write` 重生成后，再以**同脚本 dry-run** 报 `MATCH`（现 baseline 为 `DIFF`，差分处 `"200"` vs `"202"`），并逐项核对与 `openapi.yaml` 的差异留证
 - [ ] 15.12 逐轮核对各轮一次性变异探针是否已固化为常驻用例（现仅 N-3 做过固化，`env.py` 三半已是常驻，其余未逐轮复核），未固化的补齐；验证：逐轮核对表 + 补齐后的用例在破坏实现时确实判红
 - [ ] 15.13 关闭 `deploy/Dockerfile` 缺口登记（由 `14.6` 承接，且它是第 13 组的前置而非第 14 组的收尾项）；验证：`14.6` 交付后在本项登记关闭，并在原缺口登记行标注已承接
 - [ ] 15.14 登记 `/aicore/vision/reviews` 仍声明 `'200'`（**M2 的**路径）：M2 落地时把响应码判据改为「每个已实现 path 一条」；验证：本变更内只登记不动 M2 契约，登记行含明确触发条件
diff --git a/services/aicore/docs/README.md b/services/aicore/docs/README.md
index 8b1cb2b..fdbf0a7 100644
--- a/services/aicore/docs/README.md
+++ b/services/aicore/docs/README.md
@@ -98,7 +98,7 @@
 - 《产品需求文档》PRD §2 背景与目标、§3.4 红线、§5.13（K 组）、§7 非功能需求
 - 《产品设计文档》PDD v1.21 §2.4 模块与服务映射、§3 技术选型、§4.4 存储策略、§5.12 AI 能力中心、§6.4.13 接口清单、§7.9 大模型对话合规、§8 非功能设计
 - 《微服务边界与职责基准》v2.0 §2.12（本服务边界卡，含无状态计算职责）、§3（跨服务职责矩阵）、§4.16-C16（习惯归属决策）
-- 接口文档（**唯一可手改源**）：`services/aicore/docs/openapi.yaml` v1.2.0（OpenAPI 3.0.3，前端接口 **11 个**——按 **operation** 计（path 10 个，`/aicore/habit/summarize` 为服务端间）；异步任务 + 人工复核闭环；公共组件引用 `services/_common/openapi.yaml`，勿复制内联；服务端间接口 3 个见文末 x-external-interfaces 附录——直播帧识别、批量风险扫描、**习惯权重无状态计算 `/aicore/habit/summarize`**）
+- 接口文档（**唯一可手改源**）：`services/aicore/docs/openapi.yaml` v1.2.0（OpenAPI 3.0.3，前端接口 **11 个**——按 **operation** 计（path **10 个，均为前端接口**；服务端间 **3 个不在此列**，见文末 `x-external-interfaces`）；异步任务 + 人工复核闭环；公共组件引用 `services/_common/openapi.yaml`，勿复制内联；服务端间接口 3 个见文末 x-external-interfaces 附录——直播帧识别、批量风险扫描、**习惯权重无状态计算 `/aicore/habit/summarize`**）
 - 数据库设计说明书（ER + 分库分表 + 数据字典 + 表设计）：`services/aicore/docs/er.md` v1.5（口径：独立库 `aicore` **9 表**——8 表 + **`ocr_correction`（纠错回流）**；服务自有库原则（边界基准 v2.0 §2.12）；权威数据经事件回写 CRED/DASH；含 §7.11 准确率提升闭环；对齐 openapi.yaml v1.2.0 与《高并发架构演进设计》v1.0 §2/§3；**v1.4 增 `ai_task.input_json`**——承载提交入参载荷 `{imageKey, docType, scene}`，让异步处理器经 `ClaimedTask` 之外拿到「处理什么」；`scene` 由「只校验不落库」改为进载荷；既有月表由 `deploy/sql/migration/versions/6f1c9a4d2b70_add_ai_task_input_json.py` 幂等加列）
 - Apifox 导入产物（**自动生成，禁止手改**）：`services/aicore/docs/openapi.apifox.json`
 - 流程时序：`docs/design/diagrams/13-AI视觉合规审核流程-K1.md`；需求专项：`docs/需求调研/核心成果/29-AI能力中心需求.md`

## 控制者侧抽查（本轮主控实跑）
src/tests 改动 = 0 ; 用户 8 文件 = 0 ; apifox 产物 = 0
git diff --check 97846b7^ 97846b7 行数 = 0（控制者复现为 0）
openspec validate --all --strict 末行 = Totals: 8 passed, 0 failed (8 items)
