# 第 5 组（K-01 证照 OCR）交付收口：合并前检查 + 遗留清单

> 生成时间：2026-09-21（用户裁定"收口：做合并前检查 + 遗留清单，**不合并**"）
> 分支：`feature/aicore-ocr-k01` @ **`3845dad`**（工作树 `D:\progrom\.worktrees\aicore-architecture`，**干净**）
> 目标分支：`feature/accountsfunds开发` @ `1587e5c`（**未执行任何合并/推送**）

---

## 1. 合并前检查（逐项，全部控制者亲自跑出）

| 项 | 结论 | 证据 |
|---|---|---|
| 工作树干净 | ✅ | `git status --porcelain --untracked-files=all` → **空** |
| 分支与 HEAD | ✅ | `feature/aicore-ocr-k01` / `3845dad` |
| **冲突预演** | ✅ **无冲突** | `git merge-tree --write-tree --name-only feature/accountsfunds开发 HEAD` → **`exit 0`**，输出树 `231bab2…`（**未改动工作树**） |
| 分叉规模 | ⚠️ 已分叉 | merge-base `2a9d6dd`；**本支领先目标 103 提交**、**目标领先本支 8 提交** |
| 交付规模（vs merge-base） | — | **134 files changed, +53305 −323** |
| 敏感文件 | ✅ 无泄露 | 命中 2 个均为 **`.env.example`**（示例文件，本就该入库）；真实凭据 `services/aicore/.env`（776 B）**存在但未跟踪** |
| 交付提交里有无 `docs/superpowers/**` 混入代码提交 | ✅ | 逐轮核过（代码提交只含 `services/aicore/{src,tests,deploy,docs}`；报告在独立提交） |
| 门禁（**最终树**） | ✅ 全绿 | 见 §3 |

**⚠️ 因目标分支领先 8 提交**：即使 `merge-tree` 报无冲突，**合并后仍 MUST 在合并结果上重跑一次门禁**（本文件未做，因为按裁定不合并）。

---

## 2. 交付概览（当日六轮，各轮均过独立评审）

| 轮次 | 内容 | 关键提交 |
|---|---|---|
| ① | 第 5 组 K-01 证照 OCR **8 项**（`tasks.md` `5.1~5.8` 全勾） | Task 1~9 各组提交（见 `progress.md`） |
| ② | **文档口径同步（方案 C）** + 契约补声明（422/400） | `fe85aa1` / `d3ee1f5` → 复审 → `e2c3918`…`1693510` |
| ③ | `tests/` 行号引用符号化 + **N-3 两条响应码判据** | `3521c13` / `2667622` / `0870883` |
| ④ | **M-1 恒真断言处置** | `60ecd63` / `a604564` / `8199d37` |
| ⑤ | **两档「对象级不同一」判据** + 变异自证固化（`test_ocr_contract.py` 23→**28**） | `4c31fe7` / `172b313` |
| ⑥ | 判据推广到 **`$ref` 等价形态**（28→**29**） | `7022b64` / `41f68be` / `1bdbf8c` |

**新立纪律 R42 ~ R56**（15 条，全文见 `progress.md`）。最值得带走的六条：**R45**（逐字归档输出豁免行尾空白硬闸，但须落 `evidence/` + 保真证明）、**R49**（"已提交"≠"已验收"）、**R51**（修机制 MUST 覆盖其**全部可观测状态**）、**R54**（指针失效：活文档就地符号化、历史记录只登记映射表）、**R55**（逐字保留被删原文 MUST 显式标注）、**R56**（评审者产出路径 MUST 写**绝对路径**；收工 MUST 用 `git ls-files` 清点**入库**）。

---

## 3. 门禁（最终树 `3845dad`，控制者自跑，原始末行）

| 门禁 | 原始输出 |
|---|---|
| 默认段 `-m "not integration"` | **`1529 passed, 13 skipped, 68 deselected, 8 warnings`**（`FAILED` 行 **0**） |
| 集成段 `-m integration` | **`68 passed, 1542 deselected`** |
| `tests/api/test_ocr_contract.py` | **`29 passed`** |
| `tests/api/test_ocr_degrade.py` | `7 passed` |
| `ruff check .` | `All checks passed!` |
| `mypy --strict src` | `Success: no issues found in 62 source files` |
| `lint-imports.exe` | `Contracts: 4 kept, 0 broken` |

---

## 4. 遗留清单（登记未做；**MUST NOT 读成已验**）

| # | 来源 | 内容 | 级别 | 落点 |
|---|---|---|---|---|
| 1 | ⑥ 复审 n-1 | 新自证依赖真契约 `'400'` 带 `$ref`：形状若变 ⇒ `KeyError` 而**非**判据红（属**脆弱性**非缺陷） | Nit | 在该用例加一条**显式形状前提断言** |
| 2 | ⑥ 复审 n-3 | helper 命名 `_effective_declaration_identity` | Nit | 可选重命名 |
| 3 | ⑥ 登记 | **三种 `$ref` 形态未覆盖**：① 一边 `$ref` 一边内联目标内容；② `$ref` 包 `allOf`；③ 同目标不同写法（只比字符串）；④ `$ref` 带兄弟键（**3.0.3 判红正确、升 3.1 会假红**） | Minor | 需**真解引用** `services/_common/openapi.yaml` |
| 4 | 全支终审 M-9 | `service/task/query.py` 侧多写一个 `OcrField` 键时判据**看不到**（pydantic 静默丢弃） | Minor | `query.py` 出口自检（约 3 行补丁）+ 一条判据（**涉 `src/`**） |
| 5 | 全支终审 M-10 | 同一规则多处实现：naive→UTC 归一 **×3**、`level is None or LOW` **×3**、`Validity` 四值**两份声明** | Minor | 跨层收敛（待后续组） |
| 6 | 全支终审 M-12 | `MatchResult.validity` 四值在 `ocr_match.py` 与 `api/tasks.py` 各声明一次 | Minor | 收敛为 import |
| 7 | 全支终审 T5 E-1 | `TaskAccepted.taskId` 的 `maxLength: 32` **从未被比对** | Minor | `test_ocr_contract.py` 加一条（**现读** openapi） |
| 8 | ② 复审 M-2 | `n3-contract-codes-report.md` 等**历史报告**里的个别算术/措辞未逐条更正 | Nit | 按 **R54**：历史记录只登记映射表（本表即登记） |
| 9 | ③④ 登记 | `tests/` 里指向 `er.md`/PDD/`design.md` 的**行号引用**（当前**未失效**，但同属"会腐坏"一类）；`docs/superpowers/**` 里的历史引用按 R54 用映射表读 | Minor | 与 `tests/` 下一次改动同批符号化 |
| 10 | 多轮登记 | **OpenAPI 3.0.3 语义级合规无校验器**（全仓无脚本、未联网）⇒ 只做过结构校验（**43 → 160 处 `$ref` 全部可解析**；口径：**含跨文件 `$ref`**——旧口径 43 只计文件内 `$ref`，合并后实测为内部 55 / 跨文件 105 = **160**，见本节末第 3 条与 §6） | 缺口 | 引入校验器后补跑 |
| 11 | R31 登记 | **apifox drift**：`openapi.apifox.json` 与契约不一致处由 1 → **3**（成功码 + 422 + 400） | 登记 | 用外部工具重生成（**禁手改**） |
| 12 | 多轮登记 | **各轮的一次性变异探针**是否都已固化为常驻用例：仅 **N-3** 做过固化；`env.py` 三半已是常驻；**其余未逐轮复核** | Minor | 逐轮核一遍并补齐 |
| 13 | `tasks.md:11` | `deploy/Dockerfile` 在 aicore **不存在**（仅 acc/gateway 有） | 登记 | 归"**第 14 组前补**" |
| 14 | `tasks.md:8.x` | `/aicore/vision/reviews` 仍声明 `'200'`（**M2 的**） | 登记 | M2 落地时把判据改为"**每个已实现 path 一条**" |
| 15 | ① 登记 | `ocr_correction` 在 M1 **无生产写入口**（AC-M1.11 第四段只能测试驱动） | 登记 | 见 `tasks.md:6.1` 缺口登记（M2 verdict 接口） |

---

## 5. 未执行的合并步骤（供参考，**按裁定未执行**）

```powershell
# 合并前建议：先在目标分支上试跑（不提交）后跑一次合并结果的门禁
git -C D:\progrom switch feature/accountsfunds开发      # 注意：主树有用户未提交改动，须先确认
git -C D:\progrom merge --no-commit --no-ff feature/aicore-ocr-k01
# → 在合并结果上重跑：默认段 / 集成段 / ruff / mypy / lint-imports
git -C D:\progrom merge --abort   # 若不合并
```

**注意**：`.worktrees/aicore-architecture` 内有本组**唯一**的 `.venv` ⇒ **MUST NOT 删该 worktree**。

---

## 6. 【2026-09-22 更正】「冲突预演无冲突」的结论不完整

本节由变更 `complete-aicore-m1` 第 0 组的 `0.7` 追加。原文 §1 的「**冲突预演** ✅ **无冲突**」只在**已提交 vs 已提交**层面成立：

- 当时主树工作区有 **16 个已跟踪文件未提交**，其中 4 个分支也改过（`openspec/changes/implement-aicore-service/tasks.md`、`services/aicore/docs/{README.md,er.md,openapi.yaml}`）。
- 把这些未提交改动并入预演（`git stash create` 造临时提交、**不改工作树**）后，`git merge-tree --write-tree` 给出 **3 处内容冲突 + 1 处静默自动合并**：
  - `CONFLICT`：`openspec/changes/implement-aicore-service/tasks.md`（**4** 块）、`services/aicore/docs/README.md`（**1** 块）、`services/aicore/docs/er.md`（**1** 块）；
  - `Auto-merging`：`services/aicore/docs/openapi.yaml`（**静默**——两侧改的是不同语义区域：一侧加接口、一侧加响应码声明）。
- 真实合并已于 2026-09-22 完成，**合并提交 `a5c05d3`**（parents `4866f43` + `f5c70e1`）。三处冲突按 `docs/superpowers/sdd/2026-09-22-aicore-m1-complete/progress.md` 的 **R-M5** 逐块裁定（块 1 取并集 / 块 2 取分支侧 / 块 3、4 取目标侧的裁定结论）；`openapi.yaml` 的静默自动合并结果按 **0.3** 逐项复核：版本 **1.2.0**、`paths` **10** / operation **11**、三个 M1 前端接口齐、`POST /aicore/ocr` 的 `422` 与 `GET /aicore/tasks/{taskId}` 的 `400` 两档声明共存、`$ref` **160** 处（内部 55 / 跨文件 105）全部可解析。
- 另更正：本文件 §4 遗留清单的**第 13 项**（`deploy/Dockerfile` 缺失）与**第 15 项**（`ocr_correction` 无 M1 生产写入口）已分别由 `14.6` 与 `0.3` + `6.1` 承接；**第 1、2、8 项**由 `complete-aicore-m1` 第 15 组承接（`1` → `15.1`、`2` → `15.2`、`8` → `15.8`）；**第 3、4、5、6、7、9、10、11、12、14 项**由 `complete-aicore-m1` 第 15 组逐项处置（分别对应 `15.3`、`15.4`、`15.5`、`15.6`、`15.7`、`15.9`、`15.10`、`15.11`、`15.12`、`15.14`）。
- 附带一项实测更正：§4 第 10 项所述「OpenAPI 3.0.3 **语义级**合规无校验器」仍成立，但**结构级**已核到 `$ref` 全部可解析（160 处，0 处不可解析）。

**教训**：合并前预演**必须包含未提交改动**；否则「无冲突」只是把风险推迟到真正合并的那一刻（`git stash create` 是只读手段，可安全用于该预演）。
