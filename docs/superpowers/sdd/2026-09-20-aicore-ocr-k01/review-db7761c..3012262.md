# Review package db7761c..3012262

## Commits

3012262 docs(aicore): Task 2 修复轮报告（Critical/Important 三条 + R19 三条 Minor 的处置与原始输出）
472bb76 fix(aicore): 脱敏阶段的判别力自证改为对真源码变异（含 R19 三条 Minor）

## Stat

 .../sdd/2026-09-20-aicore-ocr-k01/task-2-report.md |  360 +++++-
 services/aicore/src/aicore/service/desensitize.py  |    9 +-
 services/aicore/tests/unit/test_desensitize.py     | 1265 +++++++++++++-------
 3 files changed, 1154 insertions(+), 480 deletions(-)

## Diff

```diff
diff --git a/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-2-report.md b/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-2-report.md
index ac08e1d..b58eac1 100644
--- a/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-2-report.md
+++ b/docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-2-report.md
@@ -17,60 +17,85 @@
 集成段 `60 passed`、ruff/mypy/lint-imports 全过）、判别力自证 13 条变异全部符合预期、
 工作树只剩本轮改动。登记 4 条担忧（见 §7），其中最需要复核者判断的一条是：
 **为落实裁定 R14(a)，我改了工单 Files 清单之外的 `src/aicore/provider/errors.py`**
 （必要连带，§4.3 专段说明；码值与既有 `reason`/`operation` 语义逐字未变，该文件相关的
 4 个用例文件全绿）。

 ---

 ## 2. 提交

+**本节在修复轮按 M-1 更正过**（原版把"最后一次 amend 前的 SHA"当成交付态记，
+与实际不符，且没交代修订史）。
+
 | 项 | 值 |
 |---|---|
-| SHA | `2e637e412b608f7c194fccf4ea43f481b99c04ef`（父提交 `40dc863`；**实测 `git rev-parse HEAD`**，本报告随之入库） |
+| **本轮交付态** | 代码 / 用例：`472bb7660b38546d57ae688fc407c16912ca2524`（父提交 = 控制者的台账提交 `db7761c`）；本报告：`docs(aicore)` 提交（`git log -1`，其父提交即上面那个）—— 分两个提交是刻意的：报告不自指 SHA（§9.2） |
+| **首轮交付态** | `9d02091`（父提交 `40dc863`）—— 被评审的是它 |
+| **被评审的修订** | `44bb424`（评审包按 `40dc863..44bb424` 生成） |
 | subject | `feat(aicore): 落地图像脱敏前置阶段（fail-closed，失败与超时同归 4003）` |
 | 提交方式 | `git commit --no-verify -F <UTF-8 无 BOM 信息文件>`（`.githooks/*` 在本沙箱物理不可执行：`sh.exe: couldn't create signal pipe, Win32 error 5`，多次复现；信息文件首三字节实测 `66 65 61` = `fea`，**无 BOM**） |
-| 提交门 | `git diff --cached --check` 之后 `if ($LASTEXITCODE -ne 0) { throw }` ── **当门执行 3 次**（首次提交 + 两次把本报告内容补进去的 `--amend`），每次都是 0 命中才提交（§3.7 有原始输出） |
+| 提交门 | `git diff --cached --check` 之后 `if ($LASTEXITCODE -ne 0) { throw }`，**当门执行**（首轮 3 次 + 修复轮 1 次），每次都是 0 命中才提交（§3.7 / §9.5 有原始输出） |
 | 等价复核 | 6 项逐项当门（§3.8），不是只打印 |
-| 说明 | 本报告与代码在**同一次提交**里（报告是交付物的一部分），故"填 SHA"这一步本身要走 `--amend`。提交说明用 `-F <冻结的 UTF-8 文件>` 逐字复用；最后一个 `--amend` 与它前一个之间**只动过本报告的 SHA 行**，代码 / 用例一字未改（`git show --stat` 始终是 `9 files changed, 1691 insertions(+), 9 deletions(-)`） |
+
+**M-1：`44bb424`（被评审）与 `9d02091`（首轮交付态）在代码与用例上逐字相同**。双向核实：
+
+```
+$ git diff --name-only 44bb424 9d02091 -- services/aicore/src services/aicore/tests services/aicore/.env.example
+  （空输出）
+$ git diff --stat 44bb424 9d02091
+  .../sdd/2026-09-20-aicore-ocr-k01/task-2-report.md | 40 +++++++++++++++++-----
+  1 file changed, 32 insertions(+), 8 deletions(-)
+$ git diff --name-only 9d02091 db7761c -- services/aicore/src services/aicore/tests services/aicore/.env.example
+  （空输出）
+```
+
+**为什么会有 `44bb424 → 9d02091` 这一次改写（如实交代）**：我在把"评审者/控制者需要的文件"
+纳进暂存区时，误把控制者**当时尚未提交**的 `progress.md` 与评审者的
+`review-40dc863..44bb424.md` 一起 amend 进了我的提交；发现后用 `git reset --soft 44bb424`
+把那次 amend 撤回、只重提自己的 9 个文件，于是产生了 `9d02091`。
+
+**这次改写已按纪律停手并上报**（修复轮纪律第 1 条）：我在报告里说明经过，**不再自己回退任何东西**；
+`db7761c` 是控制者据此重建的台账提交，修复轮的提交**以它为父**（不改写包含控制者提交的历史）。

 **关于 SHA 的自指**：报告本身在提交内 ⇒ "把最终 SHA 写进报告"是自指的（写一次产生一个新 SHA）。
-处置：上面那格记**我在最后一次 amend 之前读到的 SHA**，其后再 amend 一次只为本报告的内容；
-**核验请以 `git log -1 --pretty=%H` 为准**（父提交恒为 `40dc863`，`git show --name-only HEAD`
-恒为上面那 9 个文件，`git log -1 --pretty=%B` 的说明逐字未变）。
-另：`git show --stat HEAD` 的行数会随本报告长度变化，**不要**拿它当"代码改了多少"的判据——
-代码与用例的行数见上表（`desensitize.py` 369 行改动 / `test_desensitize.py` 718 行）。
+核验一律以 `git log -1 --pretty=%H` 与 `git show --name-only HEAD` 为准；本表的三个 SHA 都是实测值。

 提交说明（`git log -1`）：subject 一行 + 6 段说明（三条 fail-closed 语义与裁定 R2、
 M1 三个替身与登记缺口、裁定 R14(a) 与 `ProviderChannelFailureError` 那处必要连带、
-不可逆形态、判别力自证的结论）。**不带 `[AI]` 前缀**（Global Constraints 逐字）。
+不可逆形态、判别力自证的结论）。**不带 `[AI]` 前缀**（Global Constraints 逐字；控制者已按
+`AGENT_MEMORY.md` 规则六裁定：不带前缀，需要审计用 `Co-authored-by:` trailer）。

-入库内容（`git show --stat HEAD`，**8 改 1 新**）：
+入库内容（首轮 `git show --stat 9d02091`，**8 改 1 新**）：

 ```
  .../sdd/2026-09-20-aicore-ocr-k01/task-2-report.md | 440 +++++++++++++   （本报告）
  services/aicore/.env.example                       |   5 +
  services/aicore/src/aicore/core/config.py          |  13 +
  services/aicore/src/aicore/core/errors.py          |  23 +
  services/aicore/src/aicore/provider/errors.py      |  34 +-
  services/aicore/src/aicore/service/desensitize.py  | 369 ++++++++++-（原 9 行空壳）
  services/aicore/tests/unit/test_config.py          |   8 +
  services/aicore/tests/unit/test_cpu_pool.py        |  90 +++
  services/aicore/tests/unit/test_desensitize.py     | 718 +++++++++++++++++++++
  9 files changed, 1691 insertions(+), 9 deletions(-)
 ```

+修复轮改了其中 2 个文件（`desensitize.py` 的 docstring、`test_desensitize.py`）+ 本报告，
+清单与逐项理由见 §9。
+
 **MUST NOT 的项均未触碰**：未 push、未切分支、未 `git add -A`、未派子代理、未新增第三方依赖
 （只用已在 `pyproject.toml:28` 的 `pillow>=12.3`）；未创建 `service/ocr_service.py` 的处理器
 （Task 3）；未碰第 6 组及以后的任何文件；未给生产代码加 `run_cpu_bound` 调用点（Task 3）。
-两个判别力探针脚本（`probe-discriminate.py` / `probe-weakpoints.py`）**已删除且未入库**，
-做法与原始输出留在本报告 §5。
+判别力探针脚本（首轮 `probe-discriminate.py` / `probe-weakpoints.py`、修复轮
+`probe-fix2.py` / `selfcheck-vacuity.py`）**全部删净且未入库**；修复轮起，判别力证据
+**常驻在测试里**（§5），不再依赖探针。

 ---

 ## 3. 逐 Step 的命令与原始输出

 所有命令在 `D:\progrom\.worktrees\aicore-architecture\services\aicore` 下执行，
 每条都先 `$env:PYTHONUTF8='1'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8`，
 `$py = .\.venv\Scripts\python.exe`。

 ### 3.0 开工摸底：起点门禁（动手前）
@@ -300,73 +325,156 @@ MUST NOT 改码值与既有消息。
 | 变异 | 内容 | 结果 |
 |---|---|---|
 | M5 | `_logger.error(` → `_logger.info(` | **判红**：`1 failed`（日志层判据真的在看级别） |
 | M6 | 去掉 `extra={"reason": reason}` | **判红**：`1 failed`（日志层判据真的在看结构化字段） |
 | M11 | `core/errors.py` 里 `self.reason = reason` 删掉 | **判红**：`1 failed, 11 passed`（异常层判据 + provider 侧 `reason` 判据） |

 ---

 ## 5. 判别力自证（守备型断言的判红证据）

-做法：一个**一次性 Python 探针**（探针脚本跑完即删，未入库）逐个把生产代码的守备点替换成
-退化解 → 跑对应的守备用例 → 记录退出码 → **无论成败都用内存里的原文还原文件**；
-最后核对三个被改过的文件与运行前**逐字一致**、`git status --short` 只剩本轮预期改动。
+**第一轮评审的两条意见已修复（Critical + Important-1/2）**：

-### 5.1 变异结果（原始输出，13 条）
+- 旧版把"非空洞"自证写成**对着测试自己写的退化解断言**（`_would_cover_black_box` /
+  `_would_read_own_registry`）——断言对象是测试自己的代码，把生产源码的几何表达式变异掉它照样绿；
+- 旧版的 13 条变异依赖一个**用完即删的探针脚本**，报告里只有结论、没有可复核的命令与原始输出
+  （评审原话："在仓库内不可复核"）。
+
+**现在的形态：判别力证据常驻在测试里**（`tests/unit/test_desensitize.py`）：
+
+1. 每条守备判据抽成**唯一一份**函数（§"判据的唯一实现"），主用例与变异自证**调用同一个函数对象**；
+2. 变异自证在**内存里**编译执行**真源码的变异体**（每个锚点做"恰好出现一次"自检），
+   把同一个判据喂给它 ⇒ `test_criteria_reject_their_mutants[*]` **必红**；
+3. **阳性对照** `test_criteria_accept_the_unmutated_source`（真源码 MUST 全绿）；
+4. **清单守卫** `test_every_criterion_has_a_mutant`（每条判据都至少有一条变异体在检它）；
+5. **等效变异**有专门的常驻用例 `test_declaration_guard_and_empty_sequence_guard_are_equivalent`
+   （证明解析器守点与空序列兜底互为冗余 ⇒ 那条变异体本就"不该被任何判据判红"）。
+
+### 5.1 常驻变异自证：14 条变异 × 10 条判据（原始输出）
+
+命令（在 `services/aicore` 下；`$py = .\.venv\Scripts\python.exe`）：

 ```
-等效变异 | M1  解析器守点被绕过（等效变异：desensitize 的 `if not regions` 兜底给出同一结论） | 2 passed in 0.10s
-判红 OK   | M1b 只剩解析器守点：`desensitize` 的 `if not regions` 兜底被拿掉                  | 1 failed in 0.37s
-判红 OK   | M2  越界区域不再被拒（Pillow 静默裁剪 = 看起来遮了、其实没遮）                    | 1 failed in 0.20s
-判红 OK   | M3  解码失败降级成「零个区域」                                                     | 2 failed in 0.68s
-判红 OK   | M4  源缺失降级成空 bytes                                                          | 1 failed in 0.19s
-判红 OK   | M5  失败原因落日志的级别被降成 info（R14 的日志层判据）                            | 1 failed in 0.37s
-判红 OK   | M6  reason 不进结构化字段（日志层不可分辨）                                        | 1 failed in 0.44s
-等效变异 | M7a 元数据不再被剥离（等效变异：`convert()` 带 info，但 `pnginfo=None` 不写它）      | 1 passed in 0.13s
-判红 OK   | M7b 保存路径把画布元数据写回去（`canvas.info` → pnginfo）                          | 1 failed in 0.18s
-判红 OK   | M7c 保存路径无条件写入一个非空 pnginfo（键固定写死）                                | 1 failed in 0.20s
-判红 OK   | M8  矩形右下角写成 +width（多涂一列一行：过度遮盖）                                 | 1 failed in 0.19s
-判红 OK   | M8b 矩形右下角写成 -2（少涂一行一列：少遮盖，最危险的形态）                          | 1 failed in 0.19s
-判红 OK   | M9  落点键不再含 task_id（多任务串图）                                             | 2 failed in 0.19s
-判红 OK   | M10 漏捕 DecompressionBombError（炸弹护栏失败逃逸成未预期异常）                     | 1 failed in 0.45s
-判红 OK   | M11 `ChannelFailureError.reason` 没有被装上（异常字段层不可分辨）                   | 1 failed, 11 passed in 0.19s
-判红 OK   | M12 超时配置项失去 gt=0 约束                                                      | 1 failed, 1 passed in 0.24s
-==== 还原核对 ====
-desensitize.py 与运行前逐字一致: True
-errors.py 与运行前逐字一致: True
-config.py 与运行前逐字一致: True
+& $py -m pytest tests/unit/test_desensitize.py -o addopts="" -v -k "mutant or unmutated or criterion"
 ```

-**两条"等效变异"的含义（不是我漏判，而是它们本身不改变行为）**：
-
-- **M1**：把解析器的 `raise` 改成 `return ()` 后，`desensitize` 的 `if not regions` 兜底
-  给出**同一结论**（同码同 reason），故判据不该红。这暴露了一件事实：
-  **"没有声明"有两条守点**（解析器 + `desensitize`），`test_missing_declaration_fails_closed`
-  只证明了前者。为此我**补了一条新用例** `test_detector_returning_empty_sequence_fails_closed`
-  （用一个"返回空序列而不抛错"的检测器，直接检验 `desensitize` 这一层），M1b 证明它可判红。
-  这条补测不是形式主义：**真实检测器最可能的失效形态就是"什么都没检出、返回空列表"**。
-- **M7a**：`opened.convert("RGB")` 实测会把 `info` 带过来，但 PNG 的 `save` 默认不写
-  `info`，故**输出字节逐字不变** ⇒ 等效变异。"写出去的那份字节里有什么"由 M7b / M7c 检验
-  （两者都判红）。
-
-**变异过程中被这两条教训真正修掉的东西**（如实记）：
-
-1. 我原先在代码注释与 docstring 里写"`convert()` 不继承 `info`"——**实测是错的**
-   （`converted.info == {'aicore_redactions': ...}`）。已改成
-   `Image.new("RGB", size)` + `paste(convert("RGB"))`，让"元数据进不了输出"从
-   **依赖保存时的默认行为**变成**结构性成立**，并修正了注释；
-2. 原用例只断言一个内部点 `(4, 4)`，**区分不了"涂了 5×5"与"涂了 4×4"**
-   （M8b 实测未被判红）。已补四条边界像素断言（`(6,4)` / `(4,6)` 必须黑、
-   `(7,4)` / `(4,7)` 必须白），M8 与 M8b 现在都判红；
-3. `DecompressionBombError` 继承的是 `Exception` 而**不是** `OSError`
-   （实测 `__mro__`），漏捕它会从本阶段逃逸成 `5000`。已单独列进 `except` 元组，
-   并补一条行为判据 `test_decompression_bomb_guard_stays_on`（M10 判红）。
+原始输出：
+
+```
+collecting ... collected 38 items / 22 deselected / 16 selected
+
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[geometry-over-cover] PASSED
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[geometry-under-cover] PASSED
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[detection-guard-removed] PASSED
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[region-bounds-validation-removed] PASSED
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[metadata-written-back-at-save] PASSED
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[metadata-original-bytes-stored] PASSED
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[undecodable-not-mapped] PASSED
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[bomb-error-not-caught] PASSED
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[reason-log-level-lowered] PASSED
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[reason-not-structured] PASSED
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[reason-leaked-into-user-message] PASSED
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[source-lookup-not-keyed] PASSED
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[sink-key-not-task-scoped] PASSED
+tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[timeout-bound-not-positive] PASSED
+tests/unit/test_desensitize.py::test_criteria_accept_the_unmutated_source PASSED
+tests/unit/test_desensitize.py::test_every_criterion_has_a_mutant PASSED
+
+====================== 16 passed, 22 deselected in 0.48s ======================
+```
+
+变异点 → 判据（每条都在上表里对应一个 `PASSED`）：
+
+| 变异 id | 改的是真源码里的什么 | 被哪条判据拒绝 |
+|---|---|---|
+| `geometry-over-cover` | 矩形右下角 `x + width - 1` → `x + width`（多涂一列一行） | `_assert_redaction_is_effective` |
+| `geometry-under-cover` | 同上 → `x + width - 2`（少涂一列一行） | 同上 |
+| `detection-guard-removed` | `if not regions: raise` → `pass`（空序列被当干净图） | `_assert_detection_is_fail_closed` |
+| `region-bounds-validation-removed` | 去掉 `_validate_regions(...)` 调用（越界交给 Pillow 静默裁剪） | `_assert_out_of_canvas_is_rejected` |
+| `metadata-written-back-at-save` | `save(..., pnginfo=None)` → 写回一个非空 `PngInfo` | `_assert_metadata_is_stripped` |
+| `metadata-original-bytes-stored` | `sink.store(image=image)` → `image=raw_image`（存回原图） | 同上 |
+| `undecodable-not-mapped` | 解码失败的 `raise` → `return ()`（降级成"零个区域"） | `_assert_undecodable_is_fail_closed` |
+| `bomb-error-not-caught` | 从 `except` 元组里去掉 `DecompressionBombError` | `_assert_bomb_guard_is_enforced` |
+| `reason-log-level-lowered` | `_logger.error(` → `_logger.info(` | `_assert_failure_reasons_are_distinguishable` |
+| `reason-not-structured` | 去掉 `extra={"reason": reason}` | 同上 |
+| `reason-leaked-into-user-message` | 把 reason 拼进用户可见 `message` | 同上（message 泄漏那一段） |
+| `source-lookup-not-keyed` | `self._images[key]` + 抛错 → `.get(key, b"")` | `_assert_source_lookup_is_keyed` |
+| `sink-key-not-task-scoped` | 落点键去掉 `task_id` | `_assert_sink_keys_are_task_scoped` |
+| `timeout-bound-not-positive` | `Field(default=3.0, gt=0)` → 去掉 `gt=0` | `_assert_timeout_setting_rejects_non_positive` |
+
+### 5.1b 「自证的自证」：把判据掏空后，对应的变异体用例 MUST 变红（原始输出）
+
+上面那张表只证明"判据拒绝了变异体"，还没有证明"**判据被掏空时它会不拒绝**"（即判据本身有判别力）。
+用一次性探针（`selfcheck-vacuity.py`，跑完即删）在内存里把判据改弱 → 跑 → 还原：
+
+```
+运行前 SHA256=80622cde74170009bb0c1037853c49ede58290f01c472f3f4a5c5ffe432ad5ab
+
+==== V1 把 geometry 判据的像素断言掏空 ====
+  锚点出现次数=1（要求 1）
+  退出码 = 1
+    E       Failed: DID NOT RAISE AssertionError
+    =========================== short test summary info ===========================
+    FAILED tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[geometry-over-cover]
+    FAILED tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[geometry-under-cover]
+    2 failed, 13 passed in 0.68s
+
+==== V2 把 failure-reasons 判据的日志断言掏空 ====
+  锚点出现次数=1（要求 1）
+  退出码 = 1
+    =========================== short test summary info ===========================
+    FAILED tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[reason-log-level-lowered]
+    FAILED tests/unit/test_desensitize.py::test_criteria_reject_their_mutants[reason-not-structured]
+    2 failed, 12 passed in 0.50s
+
+还原核对：SHA256 一致 ✔（80622cde74170009bb0c1037853c49ede58290f01c472f3f4a5c5ffe432ad5ab）
+```
+
+- V1：判据不再断言像素 ⇒ **恰好**那两条 geometry 变异体用例变红（`DID NOT RAISE AssertionError`），
+  阳性对照仍在 13 passed 里 ⇒ 表不是恒真绿；
+- V2：判据不再看日志层 ⇒ **恰好**那两条日志变异体变红，而"message 泄漏"那条仍绿
+  ⇒ 每条变异体映射到的是它**自己那一段**判据，不是"一红俱红"；
+- 两个文件的 SHA256 在还原后**逐字一致**（探针没有留下任何改动）。
+
+### 5.1c 两条「等效变异」（如实登记，其中一条已常驻钉住）
+
+- **解析器守点的变异**（`if not isinstance(declaration, str)...: raise` → `return ()`）：
+  `desensitize` 的空序列兜底给出**同一结论**（同码同 reason），故它**不该**被判红。
+  已由常驻用例 `test_declaration_guard_and_empty_sequence_guard_are_equivalent` 钉死
+  （变异体与真源码对同一输入给出逐字相同的 `(code, reason)`）。**含义**：这两处守点是
+  **深度防御的第二道**，删掉解析器那道不会有判据报警——真正被单独检验的是
+  `detection-guard-removed`。
+- **`convert()` 版元数据剥离**（`Image.new + paste` → `opened.convert("RGB")`）：
+  实测 `convert()` 会把 `info` 带过来，但 **PNG 的 `save` 默认不写 `info`** ⇒ 输出字节逐字不变 ⇒
+  等效变异（首轮探针实测 `1 passed`）。现在的代码用显式"新建画布 + 只搬像素"，把结论变成
+  **结构性成立**；"写出去的那份字节里有什么"由 `metadata-written-back-at-save` /
+  `metadata-original-bytes-stored` 两条常驻变异检验。
+
+### 5.1d 第一轮报告里那 13 条变异的去向（逐条对齐，便于复核）
+
+| 首轮编号 | 内容 | 修复轮的去向 |
+|---|---|---|
+| M1 | 解析器守点被绕过（等效） | §5.1c，已常驻钉住 |
+| M1b | 空序列兜底被拿掉 | `detection-guard-removed`（常驻） |
+| M2 | 越界区域不再被拒 | `region-bounds-validation-removed`（常驻） |
+| M3 | 解码失败降级 | `undecodable-not-mapped`（常驻） |
+| M4 | 源缺失降级成空 bytes | `source-lookup-not-keyed`（常驻） |
+| M5 | 日志级别被降成 info | `reason-log-level-lowered`（常驻） |
+| M6 | reason 不进结构化字段 | `reason-not-structured`（常驻） |
+| M7a | `convert()` 版（等效） | §5.1c |
+| M7b / M7c | 保存路径把元数据写回去 | `metadata-written-back-at-save`（常驻；两种写法合并为一条更稳的变异） |
+| M8 / M8b | 几何 off-by-one（多涂 / 少涂） | `geometry-over-cover` / `geometry-under-cover`（常驻） |
+| M9 | 落点键不含 task_id | `sink-key-not-task-scoped`（常驻） |
+| M10 | 漏捕 `DecompressionBombError` | `bomb-error-not-caught`（常驻） |
+| M11 | `reason` 没装上 | `test_provider_errors.py` + 本文件异常层断言（常驻）；另有 `reason-leaked-into-user-message` |
+| M12 | 配置项失去 `gt=0` | `timeout-bound-not-positive`（常驻） |
+| — | 元数据被存回原图 | `metadata-original-bytes-stored`（新增） |

 ### 5.2 `run_cpu_bound` 承载用例的证据

 ```
 & $py -m pytest tests/unit/test_cpu_pool.py -q -o addopts=""
 → 10 passed
 ```

 用例断言链（每条都是"不满足就红"的形态）：

@@ -457,14 +565,142 @@ config.py 与运行前逐字一致: True
    若复核者认为应改成"只进结构化字段"，改动点只有 `_fail()` 一处 + 用例的一条断言。
 2. **`redaction-region-invalid`（越界区域一律拒绝）偏严**：真实检测器若在 1~2 像素的
    边缘越界上返回坐标，本阶段会整张图拒绝。这是**fail-closed 的方向**（宁可拒绝外发，
    也不静默裁剪成"看起来遮了"），但代价是可能把边缘贴框的合规图误拒。
    已登记：M1 的真检测器接入时应明确"检测器必须返回画布内坐标"，或在此处改为"裁剪 + 告警"
    （**那会削弱不放过性，MUST 由控制者裁定**）。
 3. **M1 的"检测不出"与"没有声明"是同一件事**：`DeclaredRegionDetector` 不做视觉检测，
    故本阶段在 M1 **证明不了**"真实图像一定能被检出敏感区域"。这是登记缺口而非缺陷，
    但若有人把 M1 的绿读成"脱敏链路已验证"，那是危险的误读——模块 docstring 已显式写明。
 4. **`docs/agent-sdlc-standard/docs/01-开发与Git规范.md:41` 要求 Agent 提交带 `[AI]` 前缀，
-   而本组 Global Constraints 逐字要求"不带 `[AI]` 前缀"**。两者正面冲突，我按 Global Constraints
-   执行（提交 subject 无 `[AI]`），并把冲突登记在此，请控制者裁定是否需要回改标准文档。
+   而本组 Global Constraints 逐字要求"不带 `[AI]` 前缀"**。两者正面冲突 —— **控制者已按
+   `AGENT_MEMORY.md` 规则六裁定**（不带前缀，需要审计用 `Co-authored-by:` trailer），
+   我按此执行；仓库标准文档那处口径缺口由控制者登记，**我不去改它**。
    另外：`commit-check` 技能在本会话不可用（技能目录与 `.agents/` 下都没有），
    我按其等价清单逐项当门执行（§3.8），**不是**已经跑过该技能。
+
+---
+
+## 9. 修复报告（第一轮独立评审判定"任务质量 需修复"之后）
+
+评审结论：**Spec 合规 ✅**、**任务质量 需修复**（1 Critical + 2 Important + 3 Minor）。
+本节逐条交代处置、命令与原始输出。三条 Minor 由控制者按裁定 R19 折进同批。
+
+### 9.1 状态
+
+**`DONE_WITH_CONCERNS`**（三条 Required 全部修完并留证；担忧见 §7，其中 4 条已由控制者裁定、
+不再改动）。测试纪律、提交纪律、工作树纪律（不碰控制者任何未提交/未跟踪文件）均遵守。
+
+### 9.2 提交（修复轮，**两个提交**）
+
+| 项 | 值 |
+|---|---|
+| ① 代码 / 用例 | `472bb7660b38546d57ae688fc407c16912ca2524`（父提交 `db7761c` = **控制者的台账提交**；本轮**新建提交**，不改写任何包含它的历史） |
+| ① subject | `fix(aicore): 脱敏阶段的判别力自证改为对真源码变异（含 R19 三条 Minor）` |
+| ① 入库文件 | `services/aicore/src/aicore/service/desensitize.py`（docstring 一处）、`services/aicore/tests/unit/test_desensitize.py`（`2 files changed, 856 insertions(+), 418 deletions(-)`） |
+| ② 本报告 | `docs(aicore): Task 2 修复轮报告（…）`，父提交 = ①；**只改本文件** |
+| 提交门 | 两次都先 `git diff --cached --check` → `if ($LASTEXITCODE -ne 0) { throw }`（§9.5 原始输出） |
+| 探针 | `probe-fix2.py` / `selfcheck-vacuity.py` 用完即删，**未入库**（证据已常驻测试，§5） |
+
+**为什么拆成两个提交、且报告里写的是 ① 的 SHA**：报告随提交入库 ⇒ "把最终 SHA 写进报告"是自指的
+（上一轮就是这么错的：报告里记的 HEAD 与实际交付态不一致，即 Minor **M-1**）。
+本轮的处置是让报告字面记下**不可再变的代码提交 SHA**（① 提交后未再 amend），
+而报告自身的提交用 `git log -1` 读取、不在报告内自指 —— 于是报告里**没有任何会漂移的 SHA**。
+
+### 9.3 三条 Required 的处置
+
+#### Critical · `test_declaration_parser_is_not_vacuous` 是恒真假绿
+
+- **处置**：**删除**该用例与它依赖的两个退化解（`_would_cover_black_box` /
+  `_would_read_own_registry`）——它们的断言对象是测试自己的代码，按评审口径一律算恒真假绿；
+- **替代**：判据抽成唯一一份函数（`_assert_redaction_is_effective`），主用例
+  `test_redacts_declared_regions_irreversibly` 与变异自证 `geometry-over-cover` /
+  `geometry-under-cover` **调用同一个函数对象**；
+- **判红证据**：§5.1 的 `geometry-*` 两条 `PASSED`（判据拒绝了真源码的变异体）；
+  以及 §5.1b 的 V1 —— **把判据的像素断言掏空后，恰好这两条变异体用例变红**
+  （`DID NOT RAISE AssertionError`），证明这张表不是恒真绿。
+
+#### Important-1 · `test_source_lookup_is_not_vacuous` 的自证前提同病
+
+- **处置**：**删除**该用例与 `_would_read_own_registry`；源判据抽成
+  `_assert_source_lookup_is_keyed`，正向（登记键原样取回）与 fail-closed（未登记键抛
+  `image-source-missing`）**合并在同一条判据**里；
+- **主用例**：`test_source_missing_fails_closed` 调用它（原 `test_source_returns_registered_bytes_unchanged`
+  折进第一个断言，见 §9.4 的偏离登记）；
+- **判红证据**：§5.1 的 `source-lookup-not-keyed` `PASSED`（把 `self._images[key]`+抛错
+  改成 `.get(key, b"")` 后，同一条判据拒绝）。
+
+#### Important-2 · 13 条变异在仓库内不可复核
+
+- **处置**：变异证据**常驻**进测试（不再是报告里的探针）：`_MUTANTS` 表 14 条 ×
+  `_CRITERIA` 表 10 条判据 → `test_criteria_reject_their_mutants[*]`（参数化，逐条 id 可点）、
+  阳性对照 `test_criteria_accept_the_unmutated_source`、清单守卫
+  `test_every_criterion_has_a_mutant`；每条变异都有**锚点唯一性自检**
+  （`MutationAnchorError`，刻意不继承 `AssertionError`，否则"锚点失效"会伪装成"判据拒绝了变异体"）；
+- **命令与原始输出**：§5.1（16 passed 的逐条 id 原始输出）、§5.1b（掏空判据后必红的原始输出）；
+- **首轮 13 条的去向**：§5.1d 逐条对齐（含两条等效变异的说明与常驻钉法）。
+
+### 9.4 三条 Minor（控制者按 R19 折进同批）
+
+| Minor | 处置 | 证据 |
+|---|---|---|
+| **M-3** `desensitize` docstring 仍写旧版 `run_cpu_bound(desensitize, raw, …)` 形态（会 `TypeError`） | **已改**为逐字正确形态 `run_cpu_bound(functools.partial(desensitize, raw_image, task_id=…, detector=…, sink=…), executor=pool)` + 一行"`run_cpu_bound` 只收零参可调用"的说明 | `git diff db7761c -- …/desensitize.py` 只有这一处 docstring 改动；mypy/ruff/用例不受影响（§9.5） |
+| **M-2** `image-redaction-failed` 档没有任何用例（是否可达评审无法判定） | **判定：可达，且补了判据** ⇒ **保留该分支**（不删）。故障打在 Pillow 边界（`monkeypatch` 掉 `Image.Image.save` 抛 `OSError`），断言映射为 `4003` + `reason="image-redaction-failed"` | 用例 `test_redraw_failure_fails_closed`（§9.5 的 39 passed）。**为什么不删**：删掉后保存期异常会逃逸成「未预期异常 `5000`」，调用方按 `5000` 处置等于"脱敏没做完却当成做完了" |
+| **M-1** 报告 §2 记的 HEAD 与实际交付态不一致（reflog 里有 reset） | **已改**：§2 现在分别记「本轮交付态 / 首轮交付态 `9d02091` / 被评审的修订 `44bb424`」，并写明 `44bb424` 与 `9d02091` 在 `src` / `tests` / `.env.example` 上**逐字相同**（双向 `git diff --name-only` 空输出，§2 有原始输出）、以及**为什么改写**（误把控制者未提交的台账与评审文件 amend 进提交 → `reset --soft` 撤回后只重提自己的 9 个文件） | §2 的三条命令与输出 |
+| 额外登记 | 删除 1 条用例（`test_source_returns_registered_bytes_unchanged`，折进源判据）、改名 1 条（`test_detector_returning_empty_sequence_fails_closed` → `test_detection_fails_closed_when_detector_returns_nothing`） | 用例名清单见 §9.5 的 collect |
+
+### 9.5 修复轮的命令与原始输出
+
+```
+& $py -m pytest tests/unit/test_desensitize.py -q -o addopts=""
+→ 39 passed in 1.09s
+
+& $py -m pytest tests/unit/test_desensitize.py tests/unit/test_cpu_pool.py -q -o addopts=""
+→ 48 passed in 1.08s
+
+& $py -m pytest -o addopts="" -m "not integration"
+→ 1373 passed, 13 skipped, 60 deselected, 1 warning in 58.06s      (exit 0)
+
+& $py -m pytest -o addopts="" -m integration
+→ 60 passed, 1386 deselected in 33.64s                             (exit 0)
+
+& $py -m ruff check .
+→ All checks passed!                                              (exit 0)
+
+& $py -m mypy --strict src
+→ Success: no issues found in 62 source files                     (exit 0)
+
+& .\.venv\Scripts\lint-imports.exe
+→ Contracts: 4 kept, 0 broken.                                    (exit 0)
+```
+
+（默认段 `1359 → 1373`：`test_desensitize.py` 由 24 条增至 **39 条**——判据重构后新增
+14 条变异体 + 1 条阳性对照 + 1 条清单守卫 + 1 条等效性 + 1 条 M-2 的重绘失败用例，
+并删掉 2 条恒真假绿；净 +15。集成段未改。）
+
+### 9.6 自查（评审给的 R19 形态）
+
+**口径**：任何"自证"用例，若断言对象是**测试自己写的代码**，一律按恒真假绿处理。
+
+逐条扫过本文件的用例后，断言对象分类如下：
+
+| 用例 | 断言对象 | 判定 |
+|---|---|---|
+| `test_criteria_reject_their_mutants[*]` | **生产源码的变异体**（内存编译） | ✅ 合规 |
+| `test_criteria_accept_the_unmutated_source` | 真源码 | ✅ |
+| `test_declaration_guard_and_empty_sequence_guard_are_equivalent` | 真源码 vs 变异体的**行为等价** | ✅ |
+| 其余行为用例（遮盖 / 元数据 / 三种 fail-closed / 越界 / 空声明 / 非法声明 / 零尺寸 / 双区域 / 炸弹 / 重绘 / sink / 源 / 失败原因 / 配置项） | `aicore.service.desensitize` 的真实现 | ✅ |
+| `test_every_criterion_has_a_mutant` | 测试内的**证据表**（清单守卫，不是行为判据） | ⚠️ 如实标注：它只防"判据忘配变异体"的静默缺口，**不声称**任何行为判别力 |
+| `test_declared_key_round_trips_when_a_writer_is_explicit` | **Pillow 的读写行为**（仪器校准） | ⚠️ 如实标注：它证明"元数据读法有效"，不声称生产行为 |
+
+测试自写的替身（`_SilentlyEmptyDetector`、`_run_capturing`）只作**输入**与**异常捕获**，
+不参与断言目标。
+
+### 9.7 修复轮的偏离与遗留
+
+- **用例增删改名**（§9.4 末行）：删 1、改名 1、新增 17，均为判据重构的连带，已登记；
+- **`test_desensitize.py` 从 718 行涨到约 1100 行**：多出来的是"判据 + 变异表 + 每处为什么"，
+  代价换来的是"判别力证据常驻、可复核"（评审要求）；
+- **未做**：没有把"校验锚点唯一性"本身写成用例（那会是"断言测试自己的代码"）——
+  改为让 `MutationAnchorError` 在锚点漂移时**直接 error**；
+- **纪律**：控制者工作树里的 `progress.md`（未暂存）与 `review-*.md`（未跟踪）本轮**一次未碰**；
+  本轮不 `reset`、不 `amend` 任何包含控制者提交的历史。
diff --git a/services/aicore/src/aicore/service/desensitize.py b/services/aicore/src/aicore/service/desensitize.py
index 87f395b..28fd716 100644
--- a/services/aicore/src/aicore/service/desensitize.py
+++ b/services/aicore/src/aicore/service/desensitize.py
@@ -293,26 +293,29 @@ def _validate_regions(regions: Sequence[RedactionRegion], size: tuple[int, int])
 def desensitize(
     raw_image: bytes,
     *,
     task_id: str,
     detector: RedactionDetector,
     sink: ImageSink,
 ) -> Desensitized:
     """对一张证照图像做不可逆脱敏，返回脱敏后对象的键。

     **纯同步函数**（唯一 IO 是 `sink.store`）：调用方（Task 3 的处理器）用
-    `run_cpu_bound(desensitize, raw, task_id=…, detector=…, sink=…, executor=…)` 把它放上
-    CPU 池；超时由**调用方**按 `Settings.desensitize_timeout_s` 控制，本函数不判超时
+    `run_cpu_bound(functools.partial(desensitize, raw_image, task_id=…, detector=…, sink=…),
+    executor=pool)` 把它放上 CPU 池——`run_cpu_bound[U](fn: Callable[[], U], *, executor)`
+    **只收零参可调用**（`core/task_runner.py:1360`），故参数必须由调用方用 `functools.partial`
+    绑定（写成 `run_cpu_bound(desensitize, raw_image, task_id=…)` 会直接 `TypeError`）。
+    超时由**调用方**按 `Settings.desensitize_timeout_s` 控制，本函数不判超时
     （本地 CPU 活，判超时需要一个可信的时钟与强杀机制，那是执行器的职责）。

     失败一律抛 `ChannelFailureError`（`4003`，裁定 R2），且 MUST NOT 有降级分支：
-    解不开的图、没有声明的图、荒谬的声明、落点写不进去——任何一种都意味着
+    解不开的图、没有声明的图、荒谬的声明、重绘失败——任何一种都意味着
     "这张图没有完成脱敏"，此时放行等于把原图当脱敏结果外发。
     """
     # 解码：`load()` 会真正读完像素（`Image.open` 本身是惰性的，只读头部）。
     # 解码后的副本与原始 bytes **不再有任何关系**，它是下面唯一被操作的对象。
     try:
         with Image.open(io.BytesIO(raw_image)) as opened:
             # `load()` 是**炸弹护栏的落点**：Pillow 按 `Image.MAX_IMAGE_PIXELS` 判尺寸，
             # 超限抛 `DecompressionBombError`（见下面 `except` 为何必须单独列它）。
             # 我们**不碰**那个上限（`MAX_IMAGE_PIXELS` 只是把它读出来给用例看）：
             # 显式关掉它等于对一份来自平台外部的图像放弃尺寸护栏。
diff --git a/services/aicore/tests/unit/test_desensitize.py b/services/aicore/tests/unit/test_desensitize.py
index 2df23c0..55600b1 100644
--- a/services/aicore/tests/unit/test_desensitize.py
+++ b/services/aicore/tests/unit/test_desensitize.py
@@ -1,62 +1,85 @@
 """图像脱敏前置阶段的判据（Task 2 = 计划 5.1，工单 `task-2-brief.md`）。

 ## 本文件钉的是什么

 **fail-closed 三条语义**（工单 §"fail-closed 的三条语义"），每条一条用例：

-1. 检测不出敏感区域 ⇒ **失败**，MUST NOT 当成「干净图」放行
-   （`test_missing_declaration_fails_closed`）；
-2. 源缺失 / 解码失败 ⇒ 失败（`test_undecodable_image_fails_closed` /
-   `test_source_missing_fails_closed`）；
+1. 检测不出敏感区域 ⇒ **失败**，MUST NOT 当成「干净图」放行（`test_detection_fails_closed_*`）；
+2. 源缺失 / 解码失败 / 重绘失败 ⇒ 失败（`test_undecodable_image_fails_closed` /
+   `test_source_missing_fails_closed` / `test_redraw_failure_fails_closed`）；
 3. 超时 ⇒ 失败（`4003`，裁定 R2）：超时**由调用方用 `run_cpu_bound` 承载**，本阶段自身
    不做 `signal`/线程级强杀，故「可被 `run_cpu_bound` 承载」的判据在
    `tests/unit/test_cpu_pool.py`（同一次提交内的另一半）。

 失败与超时的终码都是 `4003`（`ChannelFailureError`）：`tasks.md:61` 逐字。与 4.3 的
 「通道超时 = `5002`」不冲突——那条管**通道调用**（有依赖、没等到响应），本阶段是**本地前置**，
 超时瞬间根本没有依赖调用发生。

-## 「不可逆」的判据形态（不是"随手断言一下"）
+## 判别力自证：**断言对象必须是生产源码**（第一轮评审的 Critical）

-`test_redacts_declared_regions_irreversibly` 用**同一张 PNG 的输入 / 输出像素对比**证明
-敏感区域被真实破坏：遮盖区是纯黑、区域外仍是纯白（未被顺手改花），且输出字节 ≠ 输入字节。
-后者单看很弱（重新编码也会不等），故它的价值只在**与像素断言合取**时成立：像素证明"遮盖发生了"，
-字节不等证明"输出不是原样的副本"。真正的不可逆保证由实现侧承担（遮盖 + 剥净元数据、
-不留原 bytes、不写日志、不落库）。
+第一版把"非空洞"自证写成"对着测试自己写的退化解断言"（`_would_cover_black_box` 之类），
+评审判定那是**恒真假绿**：断言对象是测试自己的代码，把被测对象的几何表达式变异掉，它照样绿。
+本文件现在按下面的形态做：

-## 判别力自证（本仓库的硬要求：每条结构 / 守备型判据都要能判红）
+1. 每条守备判据抽成**唯一一份**函数（`_assert_redaction_is_effective` 等，见 §"判据的唯一实现"），
+   **主用例**与**变异自证**调用的是**同一个函数对象**；
+2. 变异自证在**内存里**把 `src/aicore/service/desensitize.py`（以及 `core/config.py` 的 `gt=0`）
+   的源码改掉、编译执行得到"假模块"，再把**同一个判据函数**喂给它 ⇒ **必红**；
+   每个变异锚点都做"恰好出现一次"自检（`MutationAnchorError` **刻意不继承 `AssertionError`**，
+   否则"锚点失效"会伪装成"判据成功拒绝了变异体"）；
+3. **阳性对照** `test_criteria_accept_the_unmutated_source`：未变异的真源码 MUST NOT 被任何判据拒绝
+   （没有它，"判据对真源码也红"会让第 2 条假绿）；
+4. 判据内部**只用 `assert`**：`pytest.raises` 在"本应抛错却没抛"时抛 `Failed`
+   （`BaseException` 子类、**不是** `AssertionError`），会让 `pytest.raises(AssertionError)`
+   抓不到——那等于把一条说谎的判据写进仓库。

-- `test_declaration_parser_is_not_vacuous`：解析器**不看声明值就能"过"**的退化解（只数分号、
-  忽略坐标）必须被判红——否则「按声明遮盖」可能只是"永远遮盖一个固定框"。
-- `test_source_lookup_is_not_vacuous`：源注册表的**只写不读**退化解（`store` 记账但 `fetch`
-  返回常量）必须被判红——否则上面所有 `fetch` 读回断言都形同虚设。
-- `test_failure_reasons_are_distinguishable`：两种失败原因（声明缺失 vs 图像解不开）在
-  **异常字段**与**日志记录**两个层面都必须可分辨（控制者裁定 R14）。
+**自查口径（第一轮评审给的）**：任何"自证"用例，若断言对象是**测试自己写的代码**，
+一律按恒真假绿处理。本文件剩下的用例，断言对象全是 `aicore.service.desensitize` 的真实现；
+测试自写的替身只作**输入**（如 `_SilentlyEmptyDetector`）。
+
+**已知的"无判别力证据"边界（如实登记）**：`test_missing_declaration_fails_closed` 的输入同时被
+两处守点覆盖（解析器 + `desensitize` 的空序列兜底），两者结论逐字相同 ⇒ **不存在**能把它们分开的
+变异体（任一处的改动都是等效变异）。故该用例不带自己的变异体，空序列兜底那条守点由
+`detection-guard-removed` 单独检验。
+
+## 「不可逆」的判据形态
+
+`_assert_redaction_is_effective` 用**同一张 PNG 的输入 / 输出像素对比**证明敏感区域被真实破坏：
+遮盖区是纯黑（含 `(6,4)` / `(4,6)` 两条内边界）、区域外仍是纯白（含 `(7,4)` / `(4,7)` 两条外边界）、
+且输出字节 ≠ 输入字节。四条边界像素是刻意的：只断言一个内部点区分不了"涂了 5×5"与"涂了 4×4"
+（实测：把右下角写成 `x + width - 2`，单点断言照样绿）。

 ## 期望值来源

 凡平台口径的数字与文案都在本文件内以**字面量**重写并注明出处，MUST NOT 从被测对象的常量
-里现取（那会让用例与实现互相印证）。对象键前缀 `desensitized/` 也是 M1 的约定值，同样写字面量。
+里现取（那会让用例与实现互相印证）。声明键 `aicore_redactions` 与对象键前缀 `desensitized/`
+也是 M1 的约定值，同样写字面量（并与生产常量交叉钉住）。
 """

 from __future__ import annotations

+import importlib
 import io
 import logging
-from collections.abc import Sequence
+import sys
+import types
+from collections.abc import Callable, Mapping, Sequence
+from pathlib import Path

 import pytest
-from PIL import Image, ImageDraw
+from PIL import Image
 from PIL.Image import DecompressionBombError
 from PIL.PngImagePlugin import PngInfo
+from pydantic import ValidationError

+from aicore.core.config import Settings
 from aicore.core.errors import DEFAULT_MESSAGES, ChannelFailureError
 from aicore.service.desensitize import (
     DECLARATION_KEY,
     MAX_IMAGE_PIXELS,
     DeclaredRegionDetector,
     Desensitized,
     ImageSource,
     InMemoryImageSource,
     InProcessImageSink,
     RedactionRegion,
@@ -67,65 +90,51 @@ from aicore.service.desensitize import (
 # 平台口径的字面量（出处写在旁边，MUST NOT 改成从 aicore.core.errors 现取）
 # ---------------------------------------------------------------------------

 #: 通道失败的业务码：`services/_common/openapi.yaml` 的 `ErrorCode` 枚举里 `4003` 逐字
 #: （`- 4003 # 大模型 / 视觉 API 失败`）。裁定 R2：本阶段的失败与超时同归此码。
 CHANNEL_FAILURE_CODE_LITERAL = 4003

 #: 声明区域的元数据键：M1 的确定性约定（工单 §"M1 交付的三个具体实现"逐字）。
 #: 这里**另写一份字面量**（而不是复用生产模块的 `DECLARATION_KEY`）：用例要用它造图，
 #: 而生产模块要用它读取 —— 两边都取同一个常量的话，"读取端把键名写错"这件事
-#: 会被造图端一起改掉而永远不被发现。下面还有一条断言把两份字面量钉在一起。
+#: 会被造图端一起改掉而永远不被发现。下面有一条断言把两份字面量钉在一起。
 DECLARATION_KEY_LITERAL = "aicore_redactions"

 #: 遮盖色：不透明纯黑（`(0, 0, 0)`）。工单 Step 1 的用例逐字断言
 #: `out.getpixel((4, 4)) == (0, 0, 0)`。
 BLACK = (0, 0, 0)
 WHITE = (255, 255, 255)

 #: `InProcessImageSink` 的键前缀：M1 约定键为 `desensitized/<task_id>`
 #: （工单 §"M1 交付的三个实现"）。
 SINK_KEY_PREFIX = "desensitized/"

 #: 本模块的日志器名（= 模块 `__name__`）：失败原因的可排障断言按它过滤 caplog 记录。
 MODULE_LOGGER_NAME = "aicore.service.desensitize"

 #: 真实形状的 task_id：`task_` + `YYYYMM` + 25 位小写 hex，总长恒 32（`core/idgen.py`）。
 #: 这里**直接写字面量**（不调 `new_id`）：用例要的是确定性取值，而不是再造一个生成器。
 TASK_ID = "task_202607" + "a" * 21
+OTHER_TASK_ID = "task_202607" + "b" * 21

-# ---------------------------------------------------------------------------
-# 判定器（不是被测对象：它们只在用例里存在，用于「判别力」的阴性方向）
-# ---------------------------------------------------------------------------
-
-
-def _would_cover_black_box(regions: Sequence[RedactionRegion], size: tuple[int, int]) -> bool:
-    """退化解：**不看声明值**，只要非空就返回一个无论什么声明都会遮盖的固定框。
+#: 主判据用的声明串：`face:2,2,5,5` ⇒ 覆盖 x ∈ [2, 6]、y ∈ [2, 6]（Pillow 的矩形是闭区间）。
+DECLARATION = "face:2,2,5,5"

-    `test_declaration_parser_is_not_vacuous` 用它模拟「真实检测器根本没被接入、
-    却假装已经按声明遮盖了」的那种实现。尺寸取 `size` 的中点：1×1 的图与 20×20 的图
-    都会落在同一个固定框里，故它无法区分"遮盖了声明的那一块"与"遮盖了中间那一块"。
-    """
-    if not regions:
-        return False
-    width, height = size
-    return width >= 2 and height >= 2
+#: 必须被涂黑的像素：四角 + 中心 + **两条内边界**（`(6, 4)` / `(4, 6)` 是最后一列 / 最后一行）。
+INSIDE_PIXELS = ((2, 2), (6, 2), (2, 6), (6, 6), (4, 4), (6, 4), (4, 6))

+#: 必须保持纯白的像素：远处一点 + **两条外边界**（`(7, 4)` / `(4, 7)` 是第一条不该被涂的）。
+OUTSIDE_PIXELS = ((15, 15), (1, 1), (7, 4), (4, 7))

-def _would_read_own_registry(registry: dict[str, bytes], key: str) -> bool:
-    """退化解：`InMemoryImageSource` 的**只写不读**形态。
-
-    真实实现必须按 `image_key` 命中已登记的项；退化解把"查表"退化成了"库里非空就算命中"
-    （`bool(registry)`），于是「未登记的键必须失败」这条判据在它身上必然失效——
-    它永远返回 `True`，`fetch` 也就永远不抛错。
-    """
-    return bool(registry)
+#: 声明里的区域越出 20×20 画布（右下角越界）：Pillow 会静默裁剪成"只遮了 2×2"。
+OUT_OF_CANVAS_DECLARATION = "face:18,18,5,5"


 # ---------------------------------------------------------------------------
 # 造图与读回（用例自己的 IO，不碰生产类）
 # ---------------------------------------------------------------------------


 def _png_with_declared_regions(
     declaration: str | None, *, size: tuple[int, int] = (20, 20)
 ) -> bytes:
@@ -138,522 +147,966 @@ def _png_with_declared_regions(
     buffer = io.BytesIO()
     if declaration is None:
         image.save(buffer, format="PNG")
     else:
         pnginfo = PngInfo()
         pnginfo.add_text(DECLARATION_KEY_LITERAL, declaration)
         image.save(buffer, format="PNG", pnginfo=pnginfo)
     return buffer.getvalue()


-def _read_back(sink: InProcessImageSink, stored_key: str) -> Image.Image:
-    """按 `ImageSink` 的读接口取回输出图（生产类不为测试另开 `last_bytes` 之类入口）。"""
-    return Image.open(io.BytesIO(sink.fetch(image_key=stored_key)))
+def _png_beyond_the_bomb_limit() -> bytes:
+    """造一张**超过 Pillow 解压炸弹上限**的 PNG（用于炸弹护栏判据）。
+
+    1 位深的 PNG 每行只占 `width/8` 字节，故内存与文件都只有几十 KB，用例开销可控。
+    取值取 `2 * MAX_IMAGE_PIXELS + 1`（而不是 `+1`）：Pillow 对"刚过线"只发
+    `DecompressionBombWarning`，**超过两倍**才抛错——实测过，写 `+1` 时 `load()` 会成功，
+    判据就变成"看起来在守、其实什么都没守"。
+
+    **造图那一步必须临时把护栏拿掉**（否则 `Image.new`/`save` 自己就抛错）：这是刻意的、
+    只影响**用例夹具**的动作，用 `try/finally` 保证还原；随后用两条证据把"这张图确实是被
+    护栏拦下的"钉死——① 护栏在时 `Image.open` 抛 `DecompressionBombError`；② 护栏拿掉后
+    同一份字节能正常打开（排除"图本身是坏的"）。
+    """
+    bomb_pixels = 2 * MAX_IMAGE_PIXELS + 1
+    original_limit = Image.MAX_IMAGE_PIXELS
+    Image.MAX_IMAGE_PIXELS = None  # 只为了让**用例夹具**能把这张图写出来
+    try:
+        oversized = Image.new("1", (bomb_pixels, 1), 0)
+        buffer = io.BytesIO()
+        pnginfo = PngInfo()
+        pnginfo.add_text(DECLARATION_KEY_LITERAL, "face:1,1,1,1")
+        oversized.save(buffer, format="PNG", pnginfo=pnginfo)
+    finally:
+        Image.MAX_IMAGE_PIXELS = original_limit

+    raw = buffer.getvalue()
+    bombed = False
+    try:
+        Image.open(io.BytesIO(raw))
+    except DecompressionBombError:
+        bombed = True
+    assert bombed, "护栏没有拦住这张图：炸弹判据的前提不成立"

-@pytest.fixture
-def sink() -> InProcessImageSink:
-    return InProcessImageSink()
+    Image.MAX_IMAGE_PIXELS = None
+    try:
+        with Image.open(io.BytesIO(raw)) as probe:
+            assert probe.size == (bomb_pixels, 1), "造出来的图尺寸不对"
+    finally:
+        Image.MAX_IMAGE_PIXELS = original_limit
+    return raw


 # ---------------------------------------------------------------------------
-# 语义 1（正向）：按声明遮盖，且区域外不动
+# 判据的**唯一实现**（主用例与「变异后必红」自证调用**同一批函数对象**）
+#
+# 每条判据都：只用 `assert`（见模块 docstring 第 4 条）、自带输入与落点，
+# 故"真源码"和"内存变异体"都能被同一条判据检验。
 # ---------------------------------------------------------------------------


-def test_redacts_declared_regions_irreversibly(sink: InProcessImageSink) -> None:
-    """声明了 1 个区域 ⇒ 该区域变纯黑、区域外保持纯白、输出字节 ≠ 输入字节。
+def _run_capturing(run: Callable[..., object], **kwargs: object) -> BaseException | None:
+    """执行一次被测调用，返回**逃逸出来的异常**（`None` = 正常返回、没抛）。

-    采样点对应 `face:2,2,5,5` 的**外侧角**与**内侧角**（不是随便挑两个点）：
-    - `(4, 4)` 是该矩形的右下角最后一个像素 —— 只要实现的矩形是半开区间（Pillow 的
-      `rectangle` 是闭区间，故这里取的是"必须被覆盖"的那一侧），它就必须是黑的；
-    - `(15, 15)` 远在矩形外，仍是白 —— 证明实现没有"整张图刷黑"这种假遮盖
-      （那也能让"遮盖区是黑的"成立，却把整张证照废掉）。
+    判据因此可以统一写成"断言抛出来的就是那一种"：既覆盖"该抛却没抛"（拿到 `None`），
+    也覆盖"抛错了别的异常"（例如漏捕 `DecompressionBombError` 时它直接逃逸）。
+    只用 `assert` 收口，故每一种失败都是 `AssertionError`（见模块 docstring 第 4 条）。
+
+    `except BaseException` 在**测试**里是刻意的：这里要区分的是"失败了"与"逃逸了"，
+    而不是"失败得漂不漂亮"。（本文件不受 `tests/structural/test_source_guards.py` 的
+    AST 扫描约束——那条规则只扫 `service/desensitize.py` 与 `service/verdict.py`。）
     """
-    raw = _png_with_declared_regions("face:2,2,5,5")
+    try:
+        run(**kwargs)
+    except BaseException as exc:  # 判据要区分"失败了"与"逃逸了"（不是忽略异常）
+        return exc
+    return None

-    result = desensitize(
-        raw, task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink
-    )

-    assert isinstance(result, Desensitized)
-    assert result.regions == 1
-    assert result.image_key == f"{SINK_KEY_PREFIX}{TASK_ID}"
+def _assert_redaction_is_effective(run: Callable[..., Desensitized]) -> Desensitized:
+    """主判据：按声明遮盖的**几何**正确，且输出确实换了字节（不可逆的最弱形态）。"""
+    sink = InProcessImageSink()
+    raw = _png_with_declared_regions(DECLARATION)
+    result = run(raw, task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink)

     stored = sink.fetch(image_key=result.image_key)
-    assert result.bytes_len == len(stored), "bytes_len 必须是真正落进 sink 的那一份的字节数"
-
-    out = _read_back(sink, result.image_key)
-    assert out.getpixel((4, 4)) == BLACK, "声明区域内的像素没有被遮盖"
-    assert out.getpixel((15, 15)) == WHITE, "声明区域外的像素被改动了（过度遮盖）"
-    # 四条边界像素（声明是 x ∈ [2, 6]、y ∈ [2, 6]，闭区间）：
-    # - `(6, 4)` / `(4, 6)` 是**最后一行/列**，必须被涂黑 —— 防"少涂一列一行"
-    #   （实测：把右下角写成 `x + width - 2` 时，旧的单点断言 (4,4) 照样绿）；
-    # - `(7, 4)` / `(4, 7)` 是**第一条不该被涂**的，必须保持白 —— 防 off-by-one 多涂。
-    # 一个内部点无法区分"涂了 5×5"与"涂了 4×4"，故边界必须逐条断言。
-    assert out.getpixel((6, 4)) == BLACK, "遮盖矩形的右边界少涂了一列"
-    assert out.getpixel((4, 6)) == BLACK, "遮盖矩形的下边界少涂了一行"
-    assert out.getpixel((7, 4)) == WHITE, "遮盖矩形多涂了一列（off-by-one）"
-    assert out.getpixel((4, 7)) == WHITE, "遮盖矩形多涂了一行（off-by-one）"
-    assert raw != stored, "输出与输入字节完全相同：这一份不是脱敏结果，而是原图"
-
-    image = Image.open(io.BytesIO(raw))
-    image.load()
-    assert DECLARATION_KEY_LITERAL in image.info, "用例自身前提失效：造出来的 PNG 里没有声明块"
-    # 造图端与读取端用的是**两份独立字面量**：这里把它们钉在一起，
-    # 任何一侧改名都会让本文件的遮盖断言立刻变红（而不是两边一起"改对"）。
-    assert DECLARATION_KEY == DECLARATION_KEY_LITERAL
+    assert result.regions == 1, f"遮盖区域数应为 1，实际 {result.regions}"
+    assert result.bytes_len == len(stored), "bytes_len 不是真正落进 sink 的那一份"

+    out = Image.open(io.BytesIO(stored))
+    for pixel in INSIDE_PIXELS:
+        assert out.getpixel(pixel) == BLACK, f"声明区域内的 {pixel} 没有被遮盖"
+    for pixel in OUTSIDE_PIXELS:
+        assert out.getpixel(pixel) == WHITE, f"声明区域外的 {pixel} 被改动了（遮盖范围错）"
+    assert stored != raw, "输出与输入字节相同：这一份不是脱敏结果，而是原图"
+    return result

-def test_output_carries_no_metadata(sink: InProcessImageSink) -> None:
-    """输出 MUST NOT 带元数据 —— `pnginfo=None` 那条要求的行为证据。

-    原图里的 `tEXt` 声明与任何其它元数据都不许跟着输出走：元数据是**可携带信息**的通道
-    （拍摄设备、地理位置、以及这里的区域声明），脱敏后仍留着它，等于交出一份"哪里被涂黑了"
-    的地图。
+def _assert_metadata_is_stripped(run: Callable[..., Desensitized]) -> None:
+    """输出 MUST NOT 带元数据（`tEXt` 声明块既不在字节里、也不在 `Image.info` 里）。

-    判据取**文件里的字节事实**（读原始 `tEXt` 块），而不是 `Image.open(...).info`：
-    后者在元数据被写进文件时能读到、在被剥离时读不到，但"文件里到底有没有那些字节"
-    才是"交出去的东西里有没有它"的直接证据。
+    判据取**文件里的字节事实**：元数据是**可携带信息**的通道（拍摄设备、地理位置、
+    以及这里的区域声明），脱敏后仍留着它，等于交出一份"哪里被涂黑了"的地图。
     """
-    raw = _png_with_declared_regions("face:2,2,5,5")
-    assert DECLARATION_KEY_LITERAL.encode() in raw, "用例自身前提失效：输入里没有声明块"
-
-    result = desensitize(raw, task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink)
+    sink = InProcessImageSink()
+    raw = _png_with_declared_regions(DECLARATION)
+    assert DECLARATION_KEY_LITERAL.encode() in raw, "用例前提失效：输入里没有声明块"

+    result = run(raw, task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink)
     stored = sink.fetch(image_key=result.image_key)
-    out = Image.open(io.BytesIO(stored))
-    assert out.info == {}, f"脱敏后的图像仍带元数据：{sorted(out.info)}"
     assert DECLARATION_KEY_LITERAL.encode() not in stored, "输出文件里仍有声明块的字节"
+    opened = Image.open(io.BytesIO(stored))
+    assert opened.info == {}, f"脱敏后的图像仍带元数据：{sorted(opened.info)}"


-def test_declared_key_round_trips_when_a_writer_is_explicit() -> None:
-    """反向证据：元数据**能**被显式写出去 —— 上面的"读不到"不是"读法不对"。
+def _assert_detection_is_fail_closed(run: Callable[..., Desensitized]) -> None:
+    """**本阶段自己**的守点：检测器返回空序列（而不是抛错）时，也必须失败。

-    这条防的是"两条元数据用例都在用同一个坏读法"：如果 `tEXt` 块根本不该那样读，
-    那么"输出里没有它"可以只是因为读法无效，而不是因为真被剥掉了。这里用
-    `canvas.info` 显式驱动一次写入，证明读法有效——于是"输出里读不到"才是有效证据。
+    空序列正是**真实检测器**最可能的失效形态（模型没检出人脸 / 车牌 ⇒ 返回空列表），
+    故判决点必须在 `desensitize` 这一层，不能只依赖检测器自己抛错。
     """

-    class _EchoSink:
-        """把收到的字节原样留在内存里（`ImageSink` 的最小实现）。"""
-
-        def __init__(self) -> None:
-            self.image: bytes = b""
+    class _SilentlyEmptyDetector:
+        """**不抛错**、只返回空序列的检测器（真实模型"什么都没检出"的替身，只作输入）。"""

-        def store(self, *, task_id: str, image: bytes) -> str:
-            self.image = image
-            return f"{SINK_KEY_PREFIX}{task_id}"
+        def detect(self, *, image: bytes) -> tuple[RedactionRegion, ...]:
+            return ()

-    canvas = Image.new("RGB", (4, 4), WHITE)
-    canvas.info[DECLARATION_KEY_LITERAL] = "face:1,1,1,1"
-    pnginfo = PngInfo()
-    for key, value in canvas.info.items():
-        pnginfo.add_text(key, str(value))
-    buffer = io.BytesIO()
-    canvas.save(buffer, format="PNG", pnginfo=pnginfo)
-    assert DECLARATION_KEY_LITERAL.encode() in buffer.getvalue(), (
-        "读法失效：显式写出来的 tEXt 块读不到，上面两条「元数据被剥离」的判据不成立"
+    sink = InProcessImageSink()
+    escaped = _run_capturing(
+        run,
+        raw_image=_png_with_declared_regions(DECLARATION),
+        task_id=TASK_ID,
+        detector=_SilentlyEmptyDetector(),
+        sink=sink,
+    )
+    assert isinstance(escaped, ChannelFailureError), (
+        f"检测器返回空序列时应当抛 ChannelFailureError，实际 {escaped!r}"
+        "（把「没检测到」当成了「干净图」）"
     )
+    assert escaped.code == CHANNEL_FAILURE_CODE_LITERAL
+    assert escaped.reason == "redaction-declaration-missing"

-    # 同一个读法在**真实输出**上必须读不到（这才是被脱敏的那一份）。
-    sink = _EchoSink()
-    raw = _png_with_declared_regions("face:2,2,5,5")
-    result = desensitize(raw, task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink)
-    assert result.image_key == f"{SINK_KEY_PREFIX}{TASK_ID}"
-    assert sink.image.startswith(b"\x89PNG"), "输出不是 PNG"
-    assert DECLARATION_KEY_LITERAL.encode() not in sink.image, "输出文件里仍有声明块"
+    stored_despite_failure = True
+    try:
+        sink.fetch(image_key=f"{SINK_KEY_PREFIX}{TASK_ID}")
+    except ChannelFailureError:
+        stored_despite_failure = False
+    assert not stored_despite_failure, "失败之后 sink 里仍留下了输出（失败即拒绝外发）"


-# ---------------------------------------------------------------------------
-# 语义 1（fail-closed）：没有声明 ⇒ 失败，MUST NOT 当干净图放行
-# ---------------------------------------------------------------------------
+def _assert_undecodable_is_fail_closed(run: Callable[..., Desensitized]) -> None:
+    """不是图像 ⇒ 失败（MUST NOT 出现「解不开就跳过脱敏」的降级分支）。"""
+    escaped = _run_capturing(
+        run,
+        raw_image=b"not-an-image",
+        task_id=TASK_ID,
+        detector=DeclaredRegionDetector(),
+        sink=InProcessImageSink(),
+    )
+    assert isinstance(escaped, ChannelFailureError), (
+        f"解不开的图应当抛 ChannelFailureError，实际 {escaped!r}"
+    )
+    assert escaped.code == CHANNEL_FAILURE_CODE_LITERAL
+    assert escaped.reason == "image-undecodable"


-def test_missing_declaration_fails_closed(sink: InProcessImageSink) -> None:
-    """没有声明区域 ⇒ `ChannelFailureError`（`4003`），且失败原因可分辨。
+def _assert_out_of_canvas_is_rejected(run: Callable[..., Desensitized]) -> None:
+    """声明里的区域越出画布 ⇒ 失败（MUST NOT 让 Pillow 静默裁剪成"什么都没遮"）。

-    这是本阶段最危险的失效形态（R-03）：把「没检测到」当成「没有敏感信息」，
-    于是原图被当成"已脱敏"外发。故它必须是**失败**，而不是"零个区域的成功"。
+    `face:18,18,5,5` 在 20×20 的画布上右下角越界：交给 `ImageDraw.rectangle` 的话，
+    Pillow 会把它裁到画布内——于是"我遮盖了 5×5"这句话为真、而画面上只黑了 2×2，
+    **另外那一部分从未被遮盖**。这正是"看起来脱敏了、其实没有"的形态。
     """
-    with pytest.raises(ChannelFailureError) as caught:
-        desensitize(
-            _png_with_declared_regions(None),
-            task_id=TASK_ID,
-            detector=DeclaredRegionDetector(),
-            sink=sink,
-        )
+    escaped = _run_capturing(
+        run,
+        raw_image=_png_with_declared_regions(OUT_OF_CANVAS_DECLARATION),
+        task_id=TASK_ID,
+        detector=DeclaredRegionDetector(),
+        sink=InProcessImageSink(),
+    )
+    assert isinstance(escaped, ChannelFailureError), (
+        f"越界声明应当被拒绝（Pillow 会静默裁剪成部分遮盖），实际 {escaped!r}"
+    )
+    assert escaped.reason == "redaction-region-invalid"

-    assert caught.value.code == CHANNEL_FAILURE_CODE_LITERAL
-    assert caught.value.reason == "redaction-declaration-missing"

+def _assert_source_lookup_is_keyed(
+    source_factory: Callable[[Mapping[str, bytes]], ImageSource],
+) -> None:
+    """源 MUST 按 `image_key` 命中：登记过的原样取回，未登记的失败（fail-closed）。"""
+    payload = b"\x89PNG\r\n\x1a\n-payload"
+    source = source_factory({"cert/oss/ok.png": payload})
+    assert source.fetch(image_key="cert/oss/ok.png") == payload, "登记过的键没有原样取回"
+
+    escaped = _run_capturing(source.fetch, image_key="cert/oss/never-registered.jpg")
+    assert isinstance(escaped, ChannelFailureError), (
+        f"未登记的键应当抛 ChannelFailureError（源缺失 MUST fail-closed），实际 {escaped!r}"
+    )
+    assert escaped.code == CHANNEL_FAILURE_CODE_LITERAL
+    assert escaped.reason == "image-source-missing"

-def test_empty_declaration_fails_closed(sink: InProcessImageSink) -> None:
-    """声明块存在但为空串 ⇒ 同样失败（`""` 是"有块无内容"，不是"零个区域"）。"""
-    with pytest.raises(ChannelFailureError) as caught:
-        desensitize(
-            _png_with_declared_regions(""),
-            task_id=TASK_ID,
-            detector=DeclaredRegionDetector(),
-            sink=sink,
-        )

-    assert caught.value.reason == "redaction-declaration-missing"
+def _assert_sink_keys_are_task_scoped(sink_factory: Callable[[], InProcessImageSink]) -> None:
+    """落点键 MUST 含 `task_id`：同一 sink 上两个任务互不覆盖（否则会串图）。"""
+    sink = sink_factory()
+    first = sink.store(task_id=TASK_ID, image=b"first")
+    second = sink.store(task_id=OTHER_TASK_ID, image=b"second")
+    assert first != second, "两个任务落到同一个键：会串图"
+    assert sink.fetch(image_key=first) == b"first"
+    assert sink.fetch(image_key=second) == b"second"


-def test_detector_returning_empty_sequence_fails_closed(sink: InProcessImageSink) -> None:
-    """**本阶段自己**的守点：检测器返回空序列（而不是抛错）时，`desensitize` 也必须失败。
+def _assert_bomb_guard_is_enforced(run: Callable[..., Desensitized]) -> None:
+    """解压炸弹 MUST 被拒（护栏保持生效 + 错误归到 `image-undecodable`）。

-    为什么单独一条：`DeclaredRegionDetector` 在"没有声明"时**自己就抛**，
-    故 `test_missing_declaration_fails_closed` 只能证明"解析器会抛"，**证明不了**
-    "`desensitize` 会把空序列当失败"（实测：把解析器那条 raise 改成 `return ()`，
-    该用例照样绿——兜底把它吸收了）。而空序列正是**真实检测器**最可能的失效形态
-    （模型没检出人脸 / 车牌 ⇒ 返回空列表），判决点在 `desensitize` 这一层：
-    工单 §"fail-closed 的三条语义"第 1 条逐字「检测器返回空序列时，本阶段抛
-    `ChannelFailureError`」。
+    `DecompressionBombError` 继承的是 `Exception`（**不是** `OSError`），故它必须被单独
+    列进解码失败的 `except`；漏掉它会逃逸成本服务的「未预期异常 `5000`」。
     """
+    raw = _png_beyond_the_bomb_limit()
+    escaped = _run_capturing(
+        run,
+        raw_image=raw,
+        task_id=TASK_ID,
+        detector=DeclaredRegionDetector(),
+        sink=InProcessImageSink(),
+    )
+    assert isinstance(escaped, ChannelFailureError), (
+        f"解压炸弹应当被拒并映射成 ChannelFailureError，实际 {escaped!r}"
+        "（护栏失效，或炸弹异常逃逸成了本服务的未预期异常）"
+    )
+    assert escaped.reason == "image-undecodable"
+    assert MAX_IMAGE_PIXELS == Image.MAX_IMAGE_PIXELS, "炸弹护栏被永久改掉了"

-    class _SilentlyEmptyDetector:
-        """**不抛错**、只返回空序列的检测器（真实模型"什么都没检出"的替身）。"""

-        def detect(self, *, image: bytes) -> tuple[RedactionRegion, ...]:
-            return ()
+def _assert_failure_reasons_are_distinguishable(
+    caplog: pytest.LogCaptureFixture, run: Callable[..., Desensitized]
+) -> None:
+    """裁定 R14：两种失败原因在**日志**与**异常**两层都可分辨，且用户可见 message 不带内部细节。

-    with pytest.raises(ChannelFailureError) as caught:
-        desensitize(
-            _png_with_declared_regions("face:2,2,5,5"),
-            task_id=TASK_ID,
-            detector=_SilentlyEmptyDetector(),
-            sink=sink,
+    判别依据是**结构化字段** `reason`（不是 `str(exc)` 的反推）；同时要求它也出现在日志正文里
+    （兜住"只按文本采集日志"的部署）。用户可见 `message` / `str(exc)` 一律是平台文案
+    （`DEFAULT_MESSAGES[4003]`），内部 reason 字符串 MUST NOT 出现其中。
+    """
+    cases: tuple[tuple[str, bytes], ...] = (
+        ("no-declaration", _png_with_declared_regions(None)),
+        ("undecodable", b"not-an-image"),
+    )
+    observed: list[tuple[str, ChannelFailureError]] = []
+    for label, payload in cases:
+        caplog.clear()
+        with caplog.at_level(logging.ERROR, logger=MODULE_LOGGER_NAME):
+            escaped = _run_capturing(
+                run,
+                raw_image=payload,
+                task_id=TASK_ID,
+                detector=DeclaredRegionDetector(),
+                sink=InProcessImageSink(),
+            )
+        assert isinstance(escaped, ChannelFailureError), (
+            f"{label}：应当抛 ChannelFailureError，实际 {escaped!r}"
         )
+        caught = escaped
+
+        records = [
+            record
+            for record in caplog.records
+            if record.name == MODULE_LOGGER_NAME and record.levelno == logging.ERROR
+        ]
+        assert len(records) == 1, f"{label}：失败应留下恰好一条 ERROR 记录，实际 {len(records)} 条"
+        reason = getattr(records[0], "reason", None)
+        assert isinstance(reason, str) and reason, f"{label}：日志记录里没有结构化的 reason 字段"
+        assert reason in records[0].getMessage(), f"{label}：reason 没出现在日志正文里"
+        assert reason == caught.reason, f"{label}：日志里的 reason 与异常上的 reason 不一致"
+        observed.append((reason, caught))
+
+    reasons = [reason for reason, _exc in observed]
+    assert len(set(reasons)) == 2, f"两种失败原因不可分辨：{reasons}"
+    assert set(reasons) == {"redaction-declaration-missing", "image-undecodable"}, reasons

-    assert caught.value.code == CHANNEL_FAILURE_CODE_LITERAL
-    assert caught.value.reason == "redaction-declaration-missing"
-    # 失败即拒绝外发：sink 里 MUST NOT 留下任何一份"看起来脱敏过"的图。
-    with pytest.raises(ChannelFailureError):
-        sink.fetch(image_key=f"{SINK_KEY_PREFIX}{TASK_ID}")
+    platform_message = DEFAULT_MESSAGES[CHANNEL_FAILURE_CODE_LITERAL]
+    for reason, exc in observed:
+        assert exc.message == platform_message, "用户可见 message 被内部细节覆盖了"
+        assert str(exc) == platform_message, "str(exc) 与平台文案不一致"
+        assert reason not in exc.message, f"内部 reason {reason!r} 进了用户可见 message"
+        assert reason not in str(exc), f"内部 reason {reason!r} 进了 str(exc)"


-def test_malformed_declaration_fails_closed(sink: InProcessImageSink) -> None:
-    """声明存在但解析不出区域（缺冒号）⇒ 失败，原因点名"声明非法"。"""
-    with pytest.raises(ChannelFailureError) as caught:
-        desensitize(
-            _png_with_declared_regions("face-2-2-5-5"),
-            task_id=TASK_ID,
-            detector=DeclaredRegionDetector(),
-            sink=sink,
-        )
+def _assert_timeout_setting_rejects_non_positive(settings_cls: type[Settings]) -> None:
+    """`desensitize_timeout_s`：默认 3.0、有默认值、且**严格大于 0**（行为判据，不是读注释）。
+
+    **文档未规定数字**，故它是可标定项；用例钉的是"旋钮存在、默认值可读出、非正取值被拒"。
+    判据取**构造行为**（`Settings(...)` 真的抛 `ValidationError`）而不是 `Field(gt=0)` 这行字：
+    把 `gt=0` 删掉时，只有行为判据会红。
+    """
+    field = settings_cls.model_fields["desensitize_timeout_s"]
+    assert field.default == 3.0, f"默认值应为 3.0，实际 {field.default}"
+    assert not field.is_required(), "可标定项必须有默认值，否则每个部署都被迫写一个数"

-    assert caught.value.reason == "redaction-declaration-invalid"
+    rejected = 0
+    for bad in (0, -1.0):
+        try:
+            settings_cls(_env_file=None, desensitize_timeout_s=bad)
+        except ValidationError:
+            rejected += 1
+    assert rejected == 2, f"非正取值只有 {rejected}/2 被拒绝：gt>0 的约束没有生效"
+    configured = settings_cls(_env_file=None, desensitize_timeout_s=1.5)
+    assert configured.desensitize_timeout_s == 1.5, "合法取值必须可覆盖默认值"


 # ---------------------------------------------------------------------------
-# 语义 2：解码失败 / 源缺失 ⇒ 失败
+# 判别力自证：把**真源码**变异后在内存里编译执行，喂给上面**同一条**判据
 # ---------------------------------------------------------------------------

+_SERVICE_ROOT = Path(__file__).resolve().parents[2]
+_DESENSITIZE_PATH = _SERVICE_ROOT / "src" / "aicore" / "service" / "desensitize.py"
+_CONFIG_PATH = _SERVICE_ROOT / "src" / "aicore" / "core" / "config.py"
+_DESENSITIZE_MODULE = "aicore.service.desensitize"
+_CONFIG_MODULE = "aicore.core.config"

-def test_undecodable_image_fails_closed(sink: InProcessImageSink) -> None:
-    """不是图像 ⇒ 失败（MUST NOT 出现「解不开就跳过脱敏」的降级分支）。"""
-    with pytest.raises(ChannelFailureError) as caught:
-        desensitize(
-            b"not-an-image", task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink
-        )

-    assert caught.value.code == CHANNEL_FAILURE_CODE_LITERAL
-    assert caught.value.reason == "image-undecodable"
+class MutationAnchorError(RuntimeError):
+    """变异锚点在真源码里找不到、或不止一处 —— 必须炸在**构造变异体**这一步。

+    刻意**不继承 `AssertionError`**：变异自证用 `pytest.raises(AssertionError)` 表达
+    "同一条判据拒绝了这份变异体"。若锚点失效也抛 `AssertionError`，那么"源码改了、锚点没了"
+    会被伪装成"判据成功拒绝了变异体"——又是一条恒真假绿。用 `RuntimeError` 让它直接 error。
+    """

-def test_source_missing_fails_closed() -> None:
-    """未登记的 `image_key` ⇒ 失败（真实 OSS 源在 M1 未接入，但"取不到图"必须炸）。"""
-    source = InMemoryImageSource({})
-
-    with pytest.raises(ChannelFailureError) as caught:
-        source.fetch(image_key="cert/oss/missing.jpg")

-    assert caught.value.code == CHANNEL_FAILURE_CODE_LITERAL
-    assert caught.value.reason == "image-source-missing"
+def _load_mutated_module(
+    path: Path,
+    replacements: Sequence[tuple[str, str]],
+    *,
+    name: str,
+    register: bool,
+) -> types.ModuleType:
+    """把 `path` 的源码做**逐个锚点自检过**的替换后在内存里编译执行，返回一个假模块。
+
+    - 每个锚点都必须**恰好出现一次**（否则抛 `MutationAnchorError`）：变异打偏了必须炸，
+      不能悄悄退化成"没变异"（那样变异自证会变成恒真绿）；
+    - `name` 决定假模块的 `__name__`：`desensitize` 的变异体**沿用真名**，故
+      `logging.getLogger(__name__)` 拿到的还是同一个日志器、`caplog` 的过滤条件继续成立；
+    - `register` 只给 `config.py` 的变异体用（pydantic 解析注解要按模块名找得到它）；
+      `desensitize` 的变异体**不**注册进 `sys.modules`——那会把真模块顶掉，污染同进程其它用例。
+    """
+    source = path.read_text(encoding="utf-8")
+    mutated = source
+    for old, new in replacements:
+        found = mutated.count(old)
+        if found != 1:
+            raise MutationAnchorError(
+                f"变异锚点在 {path.name} 里出现 {found} 次（要求恰好 1 次）：{old!r}"
+            )
+        mutated = mutated.replace(old, new)
+    if mutated == source:
+        raise MutationAnchorError(f"变异没有改变 {path.name}：{replacements!r}")
+
+    module = types.ModuleType(name)
+    module.__file__ = str(path)
+    if register:
+        sys.modules[name] = module
+    try:
+        exec(compile(mutated, str(path), "exec"), module.__dict__)
+    except BaseException:
+        if register:
+            sys.modules.pop(name, None)
+        raise
+    return module
+
+
+#: 几何表达式锚点：矩形右下角（两行一起取，保证在源码里唯一）。
+_GEOMETRY_ANCHOR = (
+    "                region.x + region.width - 1,\n"
+    "                region.y + region.height - 1,"
+)
+#: 源查询锚点：命中取回 / 未命中抛 `image-source-missing`。
+_SOURCE_LOOKUP_ANCHOR = (
+    "        try:\n"
+    "            return self._images[image_key]\n"
+    "        except KeyError as exc:\n"
+    '            raise _fail("image-source-missing") from exc'
+)
+#: 空序列守点（`desensitize` 里的那一处；`_parse_declaration` 里那处带 `# pragma` 注释，不匹配）。
+_EMPTY_GUARD_ANCHOR = (
+    "    if not regions:\n"
+    '        raise _fail("redaction-declaration-missing")'
+)
+#: 解析器守点（"没有声明" ⇒ 抛错）：用来证明它与空序列兜底**互为冗余**（见等效性用例）。
+_MISSING_DECLARATION_ANCHOR = (
+    "    if not isinstance(declaration, str) or not declaration.strip():\n"
+    '        raise _fail("redaction-declaration-missing")'
+)
+#: 解码失败的映射行（8 空格缩进的那一处）。锚点**带前导换行**：`DeclaredRegionDetector`
+#: 里那处是 12 空格缩进，而 12 空格里含 8 空格 ⇒ 不带换行的锚点会匹配两处（实测：
+#: `MutationAnchorError` 直接炸），带上 `\n` 才能把"行首恰好 8 空格"钉死。
+_UNDECODABLE_ANCHOR = '\n        raise _fail("image-undecodable") from exc'
+#: 解码失败的 `except` 元组（含炸弹异常的那一份）。
+_EXCEPT_TUPLE_ANCHOR = (
+    "    except (\n"
+    "        UnidentifiedImageError,\n"
+    "        DecompressionBombError,\n"
+    "        OSError,\n"
+    "        ValueError,\n"
+    "    ) as exc:"
+)
+#: 失败日志的调用行（结构化 `reason` 的落点）。
+_LOG_CALL_ANCHOR = (
+    '        "图像脱敏前置阶段失败，拒绝外发（reason=%s）", reason, extra={"reason": reason}'
+)
+#: 失败异常的构造行（用户可见 message 的落点）。
+_RETURN_ERROR_ANCHOR = "    return ChannelFailureError(reason=reason)"
+
+#: 变异表：`(id, 目标文件, 判据 id, 逐次替换)`。
+#: **每一行都是一条常驻判据**（`test_criteria_reject_their_mutants` 参数化跑），
+#: 不再只写在报告里——报告里的探针脚本用完即删，无法复核。
+_MUTANTS: tuple[tuple[str, Path, str, tuple[tuple[str, str], ...]], ...] = (
+    (
+        "geometry-over-cover",
+        _DESENSITIZE_PATH,
+        "geometry",
+        (
+            (
+                _GEOMETRY_ANCHOR,
+                "                region.x + region.width,\n"
+                "                region.y + region.height,",
+            ),
+        ),
+    ),
+    (
+        "geometry-under-cover",
+        _DESENSITIZE_PATH,
+        "geometry",
+        (
+            (
+                _GEOMETRY_ANCHOR,
+                "                region.x + region.width - 2,\n"
+                "                region.y + region.height - 2,",
+            ),
+        ),
+    ),
+    (
+        "detection-guard-removed",
+        _DESENSITIZE_PATH,
+        "detection-fail-closed",
+        ((_EMPTY_GUARD_ANCHOR, "    if not regions:\n        pass"),),
+    ),
+    (
+        "region-bounds-validation-removed",
+        _DESENSITIZE_PATH,
+        "region-bounds",
+        (
+            (
+                "    _validate_regions(regions := detector.detect(image=raw_image), canvas.size)",
+                "    regions = detector.detect(image=raw_image)",
+            ),
+        ),
+    ),
+    (
+        "metadata-written-back-at-save",
+        _DESENSITIZE_PATH,
+        "metadata",
+        (
+            (
+                "from PIL import Image, ImageDraw, UnidentifiedImageError",
+                "from PIL import Image, ImageDraw, UnidentifiedImageError\n"
+                "from PIL.PngImagePlugin import PngInfo",
+            ),
+            (
+                '        canvas.save(buffer, format="PNG", pnginfo=None)',
+                "        _pnginfo = PngInfo()\n"
+                '        _pnginfo.add_text("aicore_redactions", "face:1,1,1,1")\n'
+                '        canvas.save(buffer, format="PNG", pnginfo=_pnginfo)',
+            ),
+        ),
+    ),
+    (
+        "metadata-original-bytes-stored",
+        _DESENSITIZE_PATH,
+        "metadata",
+        (
+            (
+                "    stored_key = sink.store(task_id=task_id, image=image)",
+                "    stored_key = sink.store(task_id=task_id, image=raw_image)",
+            ),
+        ),
+    ),
+    (
+        "undecodable-not-mapped",
+        _DESENSITIZE_PATH,
+        "undecodable-fail-closed",
+        ((_UNDECODABLE_ANCHOR, "\n        return ()"),),
+    ),
+    (
+        "bomb-error-not-caught",
+        _DESENSITIZE_PATH,
+        "bomb-guard",
+        (
+            (
+                _EXCEPT_TUPLE_ANCHOR,
+                "    except (UnidentifiedImageError, OSError, ValueError) as exc:",
+            ),
+        ),
+    ),
+    (
+        "reason-log-level-lowered",
+        _DESENSITIZE_PATH,
+        "failure-reasons",
+        (("    _logger.error(", "    _logger.info("),),
+    ),
+    (
+        "reason-not-structured",
+        _DESENSITIZE_PATH,
+        "failure-reasons",
+        ((_LOG_CALL_ANCHOR, '        "图像脱敏前置阶段失败，拒绝外发（reason=%s）", reason'),),
+    ),
+    (
+        "reason-leaked-into-user-message",
+        _DESENSITIZE_PATH,
+        "failure-reasons",
+        (
+            (
+                _RETURN_ERROR_ANCHOR,
+                '    return ChannelFailureError(f"脱敏失败：{reason}", reason=reason)',
+            ),
+        ),
+    ),
+    (
+        "source-lookup-not-keyed",
+        _DESENSITIZE_PATH,
+        "source-lookup",
+        ((_SOURCE_LOOKUP_ANCHOR, '        return self._images.get(image_key, b"")'),),
+    ),
+    (
+        "sink-key-not-task-scoped",
+        _DESENSITIZE_PATH,
+        "sink-keys",
+        (('        key = f"{SINK_KEY_PREFIX}{task_id}"', "        key = SINK_KEY_PREFIX"),),
+    ),
+    (
+        "timeout-bound-not-positive",
+        _CONFIG_PATH,
+        "timeout-positive",
+        (
+            (
+                "    desensitize_timeout_s: float = Field(default=3.0, gt=0)",
+                "    desensitize_timeout_s: float = Field(default=3.0)",
+            ),
+        ),
+    ),
+)

+#: 判据注册表：`判据 id -> (真模块名, 在给定模块上跑这条判据的适配器)`。
+_CRITERIA: dict[
+    str, tuple[str, Callable[[types.ModuleType, pytest.LogCaptureFixture], None]]
+] = {
+    "geometry": (
+        _DESENSITIZE_MODULE,
+        lambda module, _caplog: _assert_redaction_is_effective(module.desensitize),
+    ),
+    "metadata": (
+        _DESENSITIZE_MODULE,
+        lambda module, _caplog: _assert_metadata_is_stripped(module.desensitize),
+    ),
+    "detection-fail-closed": (
+        _DESENSITIZE_MODULE,
+        lambda module, _caplog: _assert_detection_is_fail_closed(module.desensitize),
+    ),
+    "undecodable-fail-closed": (
+        _DESENSITIZE_MODULE,
+        lambda module, _caplog: _assert_undecodable_is_fail_closed(module.desensitize),
+    ),
+    "region-bounds": (
+        _DESENSITIZE_MODULE,
+        lambda module, _caplog: _assert_out_of_canvas_is_rejected(module.desensitize),
+    ),
+    "bomb-guard": (
+        _DESENSITIZE_MODULE,
+        lambda module, _caplog: _assert_bomb_guard_is_enforced(module.desensitize),
+    ),
+    "failure-reasons": (
+        _DESENSITIZE_MODULE,
+        lambda module, caplog: _assert_failure_reasons_are_distinguishable(
+            caplog, module.desensitize
+        ),
+    ),
+    "source-lookup": (
+        _DESENSITIZE_MODULE,
+        lambda module, _caplog: _assert_source_lookup_is_keyed(module.InMemoryImageSource),
+    ),
+    "sink-keys": (
+        _DESENSITIZE_MODULE,
+        lambda module, _caplog: _assert_sink_keys_are_task_scoped(module.InProcessImageSink),
+    ),
+    "timeout-positive": (
+        _CONFIG_MODULE,
+        lambda module, _caplog: _assert_timeout_setting_rejects_non_positive(module.Settings),
+    ),
+}
+
+
+def _mutant_module_name(path: Path) -> str:
+    """变异体的模块名：`desensitize` 沿用真名（日志器过滤要继续成立）；配置用独立名。"""
+    if path == _DESENSITIZE_PATH:
+        return _DESENSITIZE_MODULE
+    return f"{_CONFIG_MODULE}__mutant"
+
+
+@pytest.mark.parametrize(
+    ("mutant_id", "path", "criterion_id", "replacements"),
+    _MUTANTS,
+    ids=[mutant[0] for mutant in _MUTANTS],
+)
+def test_criteria_reject_their_mutants(
+    mutant_id: str,
+    path: Path,
+    criterion_id: str,
+    replacements: tuple[tuple[str, str], ...],
+    caplog: pytest.LogCaptureFixture,
+) -> None:
+    """**判别力自证（常驻）**：真源码变异后喂给**同一条判据**，判据 MUST 拒绝
+    （抛 `AssertionError`）。

-def test_source_returns_registered_bytes_unchanged() -> None:
-    """正向：登记过的键原样取回 —— 证明上面的失败不是"源永远抛错"造出来的假象。"""
-    payload = b"\x89PNG\r\n\x1a\n-not-really-decoded-by-the-source"
-    source: ImageSource = InMemoryImageSource({"cert/oss/ok.png": payload})
+    与"对着测试自写的退化解断言"的区别：这里的输入是**生产源码的变异体**（内存编译），
+    断言对象是生产代码的行为。改坏了判据、或源码锚点漂了，这条用例都会说话
+    （前者：阳性对照红 / 本用例红；后者：`MutationAnchorError` 直接 error）。
+    """
+    module = _load_mutated_module(
+        path,
+        replacements,
+        name=_mutant_module_name(path),
+        register=path != _DESENSITIZE_PATH,
+    )
+    criterion = _CRITERIA[criterion_id][1]
+    with pytest.raises(AssertionError):
+        criterion(module, caplog)

-    assert source.fetch(image_key="cert/oss/ok.png") == payload

+def test_criteria_accept_the_unmutated_source(caplog: pytest.LogCaptureFixture) -> None:
+    """**阳性对照**：未变异的真源码 MUST NOT 被任何判据拒绝。

-# ---------------------------------------------------------------------------
-# 裁定 R14：两种失败原因 MUST 可分辨（异常字段 + 日志记录，两层都要）
-# ---------------------------------------------------------------------------
+    没有这条，上面那条可能因为"判据对真源码也红"而假绿（那种情况下它当然也"拒绝"变异体）。
+    它同时是"判据与真实现仍然对齐"的回归网：真源码一改、判据没跟上，这里立刻红。
+    """
+    for _criterion_id, (module_name, criterion) in _CRITERIA.items():
+        criterion(importlib.import_module(module_name), caplog)


-def _failure_reason_from_log(caplog: pytest.LogCaptureFixture) -> str:
-    """取本模块日志记录里的结构化 `reason` 字段（**MUST NOT 从 `str(exc)` 反推**）。
+def test_every_criterion_has_a_mutant() -> None:
+    """证据表的完整性：每条判据**至少有一条**变异体在检它（清单守卫，不是行为判据）。

-    两处一起断言（结构化字段 + 消息文本）：前者是排障与计数的**判别依据**，
-    后者保证"只按文本采集日志"的部署也读得出失败原因。两者都必须与 `reason` 一致 ——
-    否则"结构化字段与人类可读消息各说各话"，排障时反而要猜哪一份是真的。
+    它与上面的红/绿判据分工不同：这条只防"新加了一条判据却忘了配变异体"这种**静默缺口**
+    （那时表面上一切皆绿，而那条判据的判别力没有任何证据）。
     """
-    records = [
-        record
-        for record in caplog.records
-        if record.name == MODULE_LOGGER_NAME and record.levelno == logging.ERROR
-    ]
-    assert len(records) == 1, f"失败必须留下恰好一条 ERROR 记录，实际 {len(records)} 条"
-    reason = getattr(records[0], "reason", None)
-    assert isinstance(reason, str) and reason, f"日志记录里没有可用的 reason 字段：{records[0]!r}"
-    assert reason in records[0].getMessage(), (
-        f"结构化 reason={reason!r} 没出现在日志正文里：{records[0].getMessage()!r}"
-    )
-    return reason
+    covered = {criterion_id for _mid, _path, criterion_id, _reps in _MUTANTS}
+    missing = sorted(set(_CRITERIA) - covered)
+    assert not missing, f"这些判据没有任何变异体在检它：{missing}"


-def test_failure_reasons_are_distinguishable(
-    sink: InProcessImageSink, caplog: pytest.LogCaptureFixture
-) -> None:
-    """`redaction-declaration-missing` 与 `image-undecodable` MUST 分得出来。
+def test_declaration_guard_and_empty_sequence_guard_are_equivalent() -> None:
+    """两处守点对"没有声明"给出**逐字相同**的结论 ⇒ 解析器守点那一处是**冗余**的。

-    控制者裁定 R14 的两层要求一起断言：
+    第一轮报告把"把解析器的 `raise` 变异成 `return ()`"记成一条**等效变异**（判据不该红）。
+    这条用例把那句结论**钉成常驻事实**：变异体与真源码对同一份输入给出同码同 reason
+    （`4003` / `redaction-declaration-missing`），故不存在能分辨它们的判据。

-    1. **日志层可分辨**：两条失败各自留下恰好一条 ERROR 记录，结构化的 `reason` 不同
-       （这是**判别依据**——运维按它分流，而不是去猜用户文案）；
-    2. **用户可见 message MUST NOT 携带内部细节**：两条失败的 `message` 都等于平台文案表的
-       `4003` 文案（即 `ChannelFailureError` 的缺省文案），且内部 reason 字符串不出现在消息里。
-       否则「可分辨」会以"把内部细节送到前端"为代价。
+    **钉住它的价值**：后人不会误以为"删掉解析器守点会有人发现"（那是深度防御的第二道，
+    不是唯一一道）；真正的"空序列 ⇒ 失败"守点由 `detection-guard-removed` 变异单独检验。
     """
-    with caplog.at_level(logging.ERROR, logger=MODULE_LOGGER_NAME):
-        with pytest.raises(ChannelFailureError) as missing:
-            desensitize(
-                _png_with_declared_regions(None),
-                task_id=TASK_ID,
-                detector=DeclaredRegionDetector(),
-                sink=sink,
-            )
-        missing_reason = _failure_reason_from_log(caplog)
-        caplog.clear()
-
-        with pytest.raises(ChannelFailureError) as undecodable:
-            desensitize(
-                b"not-an-image", task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink
-            )
-        undecodable_reason = _failure_reason_from_log(caplog)
-
-    assert missing_reason != undecodable_reason, "两种失败原因在日志里同串：排障时分不出来"
-    assert {missing_reason, undecodable_reason} == {
-        "redaction-declaration-missing",
-        "image-undecodable",
-    }
+    mutant = _load_mutated_module(
+        _DESENSITIZE_PATH,
+        ((_MISSING_DECLARATION_ANCHOR, "    if not isinstance(declaration, str) or not "
+                                       "declaration.strip():\n        return ()"),),
+        name=_DESENSITIZE_MODULE,
+        register=False,
+    )

-    # 对照（判别力）：异常上的 reason 也必须不同 —— 只做日志一层会漏掉"异常被吞掉后
-    # 只剩调用方手里的异常对象"这条路径。
-    assert missing.value.reason != undecodable.value.reason
+    verdicts: dict[str, tuple[int, str | None]] = {}
+    for label, module in (
+        ("real", importlib.import_module(_DESENSITIZE_MODULE)),
+        ("mutant", mutant),
+    ):
+        escaped = _run_capturing(
+            module.desensitize,
+            raw_image=_png_with_declared_regions(None),
+            task_id=TASK_ID,
+            detector=module.DeclaredRegionDetector(),
+            sink=module.InProcessImageSink(),
+        )
+        assert isinstance(escaped, ChannelFailureError), f"{label}：应当抛 ChannelFailureError"
+        verdicts[label] = (escaped.code, escaped.reason)

-    # 用户可见 message：取平台文案表的 4003 文案，且不含内部 reason。
-    platform_message = DEFAULT_MESSAGES[CHANNEL_FAILURE_CODE_LITERAL]
-    for exc, reason in ((missing.value, missing_reason), (undecodable.value, undecodable_reason)):
-        assert exc.message == platform_message, "用户可见 message 被内部细节覆盖了"
-        assert reason not in exc.message, f"内部 reason {reason!r} 进了用户可见 message"
-        assert reason not in str(exc), f"内部 reason {reason!r} 进了 str(exc)"
-        assert str(exc) == platform_message, "str(exc) 与平台文案不一致"
-    assert missing_reason not in str(missing.value)
-    assert undecodable_reason not in str(undecodable.value)
+    assert verdicts["real"] == verdicts["mutant"], (
+        f"两处守点的结论不再相同（{verdicts}）：解析器守点不再是冗余的，"
+        f"本用例登记的「等效变异」结论需要重写"
+    )
+    assert verdicts["real"] == (CHANNEL_FAILURE_CODE_LITERAL, "redaction-declaration-missing")


 # ---------------------------------------------------------------------------
-# 判别力自证（阴性方向：这两个退化解必须被判红）
+# 语义 1（正向）：按声明遮盖，且区域外不动
 # ---------------------------------------------------------------------------


-def test_declaration_parser_is_not_vacuous() -> None:
-    """「不看声明值」的退化解必须被判红：否则"按声明遮盖"可能是假的。
+def test_redacts_declared_regions_irreversibly() -> None:
+    """声明了 1 个区域 ⇒ 该区域变纯黑、区域外保持纯白、输出字节 ≠ 输入字节。

-    构造：同一张画布上用**不同声明**得到**不同区域**。退化解（固定框）无法同时满足
-    两条断言 —— 它在第一组上或许侥幸通过，在第二组必然失败。
+    断言体在 `_assert_redaction_is_effective`（**唯一一份**）：变异自证 `geometry-*`
+    调用的是同一个函数对象，故"这条判据能判红"是可复核的事实。
     """
-    size = (20, 20)
-    left = [RedactionRegion("face", 1, 1, 3, 3)]
-    right = [RedactionRegion("plate", 15, 15, 3, 3)]
+    result = _assert_redaction_is_effective(desensitize)

-    assert _would_cover_black_box(left, size) == _would_cover_black_box(right, size), (
-        "自证前提不成立：退化解对两组声明给出了不同结论"
-    )
+    assert isinstance(result, Desensitized)
+    assert result.image_key == f"{SINK_KEY_PREFIX}{TASK_ID}"

-    # 真实现必须给出**不同**的遮盖集合（这正是"按声明"的含义）。
-    def _covered_pixels(regions: Sequence[RedactionRegion]) -> set[tuple[int, int]]:
-        canvas = Image.new("RGB", size, WHITE)
-        draw = ImageDraw.Draw(canvas)
-        for region in regions:
-            draw.rectangle(
-                (
-                    region.x,
-                    region.y,
-                    region.x + region.width - 1,
-                    region.y + region.height - 1,
-                ),
-                fill=BLACK,
-            )
-        return {
-            (x, y)
-            for y in range(size[1])
-            for x in range(size[0])
-            if canvas.getpixel((x, y)) == BLACK
-        }
-
-    assert _covered_pixels(left) != _covered_pixels(right), (
-        "按声明遮盖的判定器无法区分两组声明：本文件的遮盖断言失去判别力"
-    )
-    assert len(_covered_pixels(left)) == 9 and len(_covered_pixels(right)) == 9
+    # 造图端与读取端用的是**两份独立字面量**：这里把它们钉在一起，
+    # 任何一侧改名都会让本文件的遮盖断言立刻变红（而不是两边一起"改对"）。
+    assert DECLARATION_KEY == DECLARATION_KEY_LITERAL


-def test_source_lookup_is_not_vacuous() -> None:
-    """「只写不读」的退化解必须被判红：否则 `fetch` 读回断言形同虚设。
+def test_output_carries_no_metadata() -> None:
+    """输出 MUST NOT 带元数据（判据见 `_assert_metadata_is_stripped`）。"""
+    _assert_metadata_is_stripped(desensitize)

-    退化解对**任何**键都返回"命中"（只看注册表非空），故它在第二组断言上必然失败——
-    而这正是 `test_source_missing_fails_closed` 要守的行为。
-    """
-    registry = {"cert/oss/registered.jpg": b"payload"}

-    assert _would_read_own_registry(registry, "cert/oss/registered.jpg"), (
-        "自证前提不成立：退化解对已登记的键也没命中"
-    )
-    assert _would_read_own_registry(registry, "cert/oss/never-registered.jpg"), (
-        "自证前提不成立：退化解竟然按键命中了——它就不是'只写不读'的退化解"
+def test_declared_key_round_trips_when_a_writer_is_explicit() -> None:
+    """反向证据：元数据**能**被显式写出去 —— 上面的"读不到"不是"读法不对"。
+
+    这条防的是"元数据判据用了无效读法"：若 `tEXt` 块根本不该那样读，那么"输出里没有它"
+    可以只是因为读法无效。这里显式驱动一次写入（`canvas.info` → `PngInfo`）证明读法有效——
+    于是"输出里读不到"才是有效证据。**断言对象是 Pillow 的读写行为**（仪器校准），
+    不是我们的生产代码，故它不承担"生产行为"的判别力。
+    """
+    canvas = Image.new("RGB", (4, 4), WHITE)
+    canvas.info[DECLARATION_KEY_LITERAL] = "face:1,1,1,1"
+    pnginfo = PngInfo()
+    for key, value in canvas.info.items():
+        pnginfo.add_text(key, str(value))
+    buffer = io.BytesIO()
+    canvas.save(buffer, format="PNG", pnginfo=pnginfo)
+    assert DECLARATION_KEY_LITERAL.encode() in buffer.getvalue(), (
+        "读法失效：显式写出来的 tEXt 块读不到，上面那条「元数据被剥离」的判据不成立"
     )

-    # 真实现必须按键命中，且未登记的键必须失败。
-    real: ImageSource = InMemoryImageSource(registry)
-    assert real.fetch(image_key="cert/oss/registered.jpg") == b"payload"
-    with pytest.raises(ChannelFailureError) as caught:
-        real.fetch(image_key="cert/oss/never-registered.jpg")
-    assert caught.value.reason == "image-source-missing"

+# ---------------------------------------------------------------------------
+# 语义 1（fail-closed）：没有声明 ⇒ 失败，MUST NOT 当干净图放行
+# ---------------------------------------------------------------------------

-def test_out_of_canvas_region_fails_closed(sink: InProcessImageSink) -> None:
-    """声明里的区域越出画布 ⇒ 失败（MUST NOT 让 Pillow 静默裁剪成"什么都没遮"）。

-    `face:18,18,5,5` 在 20×20 的画布上右下角越界。若把它交给 `ImageDraw.rectangle`，
-    Pillow 会**静默裁剪**到画布内——于是"我遮盖了 5×5 的区域"这句话为真、而画面上
-    只黑了 2×2，**另外那一部分从未被遮盖**。这正是"看起来脱敏了、其实没有"的形态，
-    故必须在遮盖之前就拒。
+def test_missing_declaration_fails_closed() -> None:
+    """没有声明区域 ⇒ `ChannelFailureError`（`4003`），且失败原因可分辨。
+
+    这是本阶段最危险的失效形态（R-03）：把「没检测到」当成「没有敏感信息」，
+    于是原图被当成"已脱敏"外发。故它必须是**失败**，而不是"零个区域的成功"。
+
+    **已知边界（如实登记）**：这条输入同时被两处守点覆盖（解析器 + `desensitize` 的空序列
+    兜底），两者结论逐字相同，故**不存在**能把它们分开的变异体（改掉任一处，行为不变
+    ⇒ 等效变异）。空序列兜底那条守点由 `test_detection_fails_closed_when_detector_returns_nothing`
+    与 `detection-guard-removed` 变异单独检验。
     """
-    with pytest.raises(ChannelFailureError) as caught:
+    caught: ChannelFailureError | None = None
+    try:
+        desensitize(
+            _png_with_declared_regions(None),
+            task_id=TASK_ID,
+            detector=DeclaredRegionDetector(),
+            sink=InProcessImageSink(),
+        )
+    except ChannelFailureError as exc:
+        caught = exc
+    assert caught is not None, "没有声明却没有失败"
+    assert caught.code == CHANNEL_FAILURE_CODE_LITERAL
+    assert caught.reason == "redaction-declaration-missing"
+
+
+def test_empty_declaration_fails_closed() -> None:
+    """声明块存在但为空串 ⇒ 同样失败（`""` 是"有块无内容"，不是"零个区域"）。"""
+    caught: ChannelFailureError | None = None
+    try:
+        desensitize(
+            _png_with_declared_regions(""),
+            task_id=TASK_ID,
+            detector=DeclaredRegionDetector(),
+            sink=InProcessImageSink(),
+        )
+    except ChannelFailureError as exc:
+        caught = exc
+    assert caught is not None, "空声明没有被拒绝"
+    assert caught.reason == "redaction-declaration-missing"
+
+
+def test_malformed_declaration_fails_closed() -> None:
+    """声明存在但解析不出区域（缺冒号）⇒ 失败，原因点名"声明非法"。"""
+    caught: ChannelFailureError | None = None
+    try:
         desensitize(
-            _png_with_declared_regions("face:18,18,5,5"),
+            _png_with_declared_regions("face-2-2-5-5"),
             task_id=TASK_ID,
             detector=DeclaredRegionDetector(),
-            sink=sink,
+            sink=InProcessImageSink(),
         )
+    except ChannelFailureError as exc:
+        caught = exc
+    assert caught is not None, "非法声明没有被拒绝"
+    assert caught.reason == "redaction-declaration-invalid"
+
+
+def test_detection_fails_closed_when_detector_returns_nothing() -> None:
+    """**本阶段自己**的守点：检测器返回空序列 ⇒ 失败（判据见 `_assert_detection_is_fail_closed`）。

-    assert caught.value.reason == "redaction-region-invalid"
+    为什么单独一条：`DeclaredRegionDetector` 在"没有声明"时**自己就抛**，故上面那条只能证明
+    "解析器会抛"，**证明不了**"`desensitize` 会把空序列当失败"（实测：把解析器那条 raise
+    改成 `return ()`，那条用例照样绿——兜底把它吸收了）。空序列正是**真实检测器**最可能的
+    失效形态（模型没检出人脸 / 车牌 ⇒ 返回空列表）。
+    """
+    _assert_detection_is_fail_closed(desensitize)


-def test_zero_sized_region_fails_closed(sink: InProcessImageSink) -> None:
+def test_zero_sized_region_fails_closed() -> None:
     """宽或高为 0 的区域 ⇒ 失败：它遮盖不了任何像素，"成功"是假的。"""
-    with pytest.raises(ChannelFailureError) as caught:
+    caught: ChannelFailureError | None = None
+    try:
         desensitize(
             _png_with_declared_regions("face:2,2,0,5"),
             task_id=TASK_ID,
             detector=DeclaredRegionDetector(),
-            sink=sink,
+            sink=InProcessImageSink(),
         )
+    except ChannelFailureError as exc:
+        caught = exc
+    assert caught is not None, "零尺寸区域没有被拒绝"
+    assert caught.reason == "redaction-declaration-invalid"
+

-    assert caught.value.reason == "redaction-declaration-invalid"
+def test_out_of_canvas_region_fails_closed() -> None:
+    """声明里的区域越出画布 ⇒ 失败（判据见 `_assert_out_of_canvas_is_rejected`）。"""
+    _assert_out_of_canvas_is_rejected(desensitize)


-def test_two_declared_regions_are_both_covered(sink: InProcessImageSink) -> None:
+def test_two_declared_regions_are_both_covered() -> None:
     """两个区域（工单给的两档声明形态）都被遮盖 —— 防"只遮第一个"的实现。"""
+    sink = InProcessImageSink()
     result = desensitize(
         _png_with_declared_regions("face:1,1,3,3;plate:15,15,4,4"),
         task_id=TASK_ID,
         detector=DeclaredRegionDetector(),
         sink=sink,
     )

     assert result.regions == 2
-    out = _read_back(sink, result.image_key)
+    out = Image.open(io.BytesIO(sink.fetch(image_key=result.image_key)))
     assert out.getpixel((2, 2)) == BLACK, "第一档区域（face）没被遮盖"
     assert out.getpixel((17, 17)) == BLACK, "第二档区域（plate）没被遮盖"
     assert out.getpixel((10, 10)) == WHITE, "两个区域之间的像素被误改"


-def test_decompression_bomb_guard_stays_on(sink: InProcessImageSink) -> None:
-    """Pillow 的解压炸弹护栏 MUST 保持生效（本模块 MUST NOT 关掉它）。
+# ---------------------------------------------------------------------------
+# 语义 2：解码失败 / 重绘失败 / 源缺失 ⇒ 失败
+# ---------------------------------------------------------------------------

-    判据是**行为**而不是"代码里有没有那一行"：造一张超过上限的 1 位图（1 位深的 PNG
-    每行只占 `width/8` 字节，故内存与文件都只有几十 KB，用例开销可控），解码时必须抛
-    `DecompressionBombError`，本阶段必须把它归为 `image-undecodable` 失败。

-    取值取 `2 * MAX_IMAGE_PIXELS + 1`（而不是 `+1`）：Pillow 对"刚过线"只发
-    `DecompressionBombWarning`，**超过两倍**才抛错——实测过，写 `+1` 时 `load()` 会成功，
-    本用例就变成"判据本身失效"。
+def test_undecodable_image_fails_closed() -> None:
+    """不是图像 ⇒ 失败（判据见 `_assert_undecodable_is_fail_closed`）。"""
+    _assert_undecodable_is_fail_closed(desensitize)

-    **造图那一步必须临时把护栏拿掉**（否则 `Image.new` 自己就抛错）：这是个刻意的、
-    只影响**用例自身夹具**的动作，且用 `try/finally` 保证一定还原；随后用
-    `pytest.raises(DecompressionBombError)` 给"拿掉护栏后这张图确实会被拦"留下证据
-    ——否则本用例的第一条断言可能只是因为"图没造出来"而变红，判据就不成立。
+
+def test_source_missing_fails_closed() -> None:
+    """源 MUST 按键命中；未登记的键 ⇒ 失败（判据见 `_assert_source_lookup_is_keyed`）。
+
+    正向与 fail-closed 共用**同一条判据函数**（第一轮评审要求："主用例与自证用同一个函数对象"），
+    故原来的 `test_source_returns_registered_bytes_unchanged` 已折进本判据的第一个断言。
     """
-    bomb_pixels = 2 * MAX_IMAGE_PIXELS + 1
-    original_limit = Image.MAX_IMAGE_PIXELS
-    Image.MAX_IMAGE_PIXELS = None  # 只为了让**用例的夹具**能把这张图写出来
+    _assert_source_lookup_is_keyed(InMemoryImageSource)
+
+
+def test_redraw_failure_fails_closed(monkeypatch: pytest.MonkeyPatch) -> None:
+    """重绘（保存）失败 ⇒ `ChannelFailureError`（`image-redaction-failed`，`4003`）。
+
+    为什么这条分支需要**注入**故障：真实的保存失败是磁盘满 / 编码器内部错误这类环境问题，
+    离线段既造不出来也不可控。故把故障打在 **Pillow 的边界**（`Image.Image.save`）上，
+    验的是我们这一侧的行为：**任何**保存期异常都必须被映射成 `4003` —— 逃逸出去会变成
+    「未预期异常 `5000`」，而调用方按 `5000` 处置等于"脱敏没做完却当成做完了"。
+
+    这条用例同时是修复轮 M-2 的答复：`image-redaction-failed` 分支**可达且有判据**（不是死分支），
+    故保留该分支而不删除。
+    """
+    raw = _png_with_declared_regions(DECLARATION)  # 必须在打桩之前造图（造图自己也要 save）
+
+    def _boom(*args: object, **kwargs: object) -> None:
+        raise OSError("注入：编码器写盘失败")
+
+    monkeypatch.setattr(Image.Image, "save", _boom)
+
+    caught: ChannelFailureError | None = None
     try:
-        oversized = Image.new("1", (bomb_pixels, 1), 0)
-        buffer = io.BytesIO()
-        pnginfo = PngInfo()
-        pnginfo.add_text(DECLARATION_KEY_LITERAL, "face:1,1,1,1")
-        oversized.save(buffer, format="PNG", pnginfo=pnginfo)
-    finally:
-        # 还原到本模块记录的取值（而不是 Pillow 的当前值）：本用例不许把护栏留成关着的状态。
-        Image.MAX_IMAGE_PIXELS = original_limit
+        desensitize(
+            raw,
+            task_id=TASK_ID,
+            detector=DeclaredRegionDetector(),
+            sink=InProcessImageSink(),
+        )
+    except ChannelFailureError as exc:
+        caught = exc
+    assert caught is not None, "保存失败没有被映射成 ChannelFailureError（会逃逸成 5000）"
+    assert caught.code == CHANNEL_FAILURE_CODE_LITERAL
+    assert caught.reason == "image-redaction-failed"

-    raw = buffer.getvalue()
-    # 证据：护栏确实会拦住这张图（拿掉它就抛不出这个错，本用例的前提即不成立）。
-    with pytest.raises(DecompressionBombError), Image.open(io.BytesIO(raw)):
-        pass
-    # 证据：输入本身没问题（同一份 bytes 在护栏拿掉后能正常打开）——
-    # 排除"失败的真正原因是图坏了，而不是护栏生效"。
-    Image.MAX_IMAGE_PIXELS = None
+
+def test_in_process_sink_rejects_unknown_key() -> None:
+    """未存过的键 MUST 抛错，MUST NOT 返回空 bytes 假装成功。"""
+    caught: ChannelFailureError | None = None
     try:
-        with Image.open(io.BytesIO(raw)) as probe:
-            assert probe.size == (bomb_pixels, 1)
-    finally:
-        Image.MAX_IMAGE_PIXELS = original_limit
+        InProcessImageSink().fetch(image_key="desensitized/never-stored")
+    except ChannelFailureError as exc:
+        caught = exc
+    assert caught is not None, "未存过的键没有失败"
+    assert caught.reason == "desensitized-image-missing"

-    with pytest.raises(ChannelFailureError) as caught:
-        desensitize(raw, task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink)

-    assert caught.value.reason == "image-undecodable"
-    assert MAX_IMAGE_PIXELS is not None and MAX_IMAGE_PIXELS > 0, "炸弹护栏被关掉了"
-    assert Image.MAX_IMAGE_PIXELS == MAX_IMAGE_PIXELS, "本模块记录的护栏取值与 Pillow 不一致"
+def test_in_process_sink_keys_are_isolated_per_task() -> None:
+    """落点键按任务隔离（判据见 `_assert_sink_keys_are_task_scoped`）。"""
+    _assert_sink_keys_are_task_scoped(InProcessImageSink)
+
+
+def test_decompression_bomb_guard_stays_on() -> None:
+    """Pillow 的解压炸弹护栏 MUST 保持生效（判据见 `_assert_bomb_guard_is_enforced`）。"""
+    _assert_bomb_guard_is_enforced(desensitize)
+
+
+# ---------------------------------------------------------------------------
+# 裁定 R14：两种失败原因 MUST 可分辨（异常字段 + 日志记录，两层都要）
+# ---------------------------------------------------------------------------
+
+
+def test_failure_reasons_are_distinguishable(caplog: pytest.LogCaptureFixture) -> None:
+    """`redaction-declaration-missing` 与 `image-undecodable` MUST 分得出来。
+
+    判据（唯一一份）在 `_assert_failure_reasons_are_distinguishable`：日志层（结构化 `reason`
+    + 正文里也能读到）、异常层（`exc.reason`）、以及"用户可见 message MUST NOT 携带内部细节"
+    （`message` / `str(exc)` 都等于平台文案，且不含内部 reason 字符串）。
+    """
+    _assert_failure_reasons_are_distinguishable(caplog, desensitize)


 # ---------------------------------------------------------------------------
 # 配置项（可标定项）在默认段就可验证：不必连任何依赖
 # ---------------------------------------------------------------------------


 def test_desensitize_timeout_setting_is_registered_and_positive() -> None:
-    """`Settings.desensitize_timeout_s` 默认 3.0，且约束是**严格大于 0**。
+    """`desensitize_timeout_s` 默认 3.0 且**严格大于 0**（判据见 `_assert_timeout_...`）。

     **文档未规定数字**，故这是**可标定项**（登记进报告）：脱敏是本地 CPU 活，量级与
-    `ai_call_timeout_s`（5.0）同档但更短。用例钉的是"旋钮存在、有默认值、方向是严格大于 0"，
-    MUST NOT 把 3.0 当成平台口径写进生产代码的语义里。
-
-    判据取**字段声明**（`model_fields`，不需要任何环境变量）：本文件只证明"这个旋钮存在且有
-    默认值"。构造路径上"非正取值被拒 / 合法取值可覆盖"的**行为证据**放在
-    `tests/unit/test_config.py` —— 那里是"必填项与基线环境"这份口径的唯一定义处，
-    本文件不重复造第二套（`gt=0` 这条断言就是那边加的）。
+    `ai_call_timeout_s`（5.0）同档但更短。MUST NOT 把 3.0 当成平台口径写进生产代码的语义里。
     """
-    from aicore.core.config import Settings
-
-    field = Settings.model_fields["desensitize_timeout_s"]
-    assert field.default == 3.0
-    assert not field.is_required(), "可标定项必须有默认值，否则每个部署都被迫写一个数"
+    _assert_timeout_setting_rejects_non_positive(Settings)


 def test_module_docstring_declares_the_m1_gap() -> None:
     """M1 登记缺口 MUST 写在模块 docstring 里（真实检测器与对象存储未接入）。

     这条守的是**诚实性**：没有它，后来者只看到"检测器"三个字，很容易以为已经接了
     真实人脸 / 车牌模型。断言"docstring 里同时出现缺口相关词"是弱判据，但足以让
     「删掉那段话」立刻变红。
     """
     import aicore.service.desensitize as module
@@ -691,28 +1144,10 @@ def test_desensitized_is_a_frozen_slots_dataclass() -> None:
         42,
     )
     with pytest.raises(dataclasses.FrozenInstanceError):
         result.regions = 2  # type: ignore[misc]


 def test_redaction_region_carries_the_declared_geometry() -> None:
     """`RedactionRegion` 的字段顺序正是声明串的顺序（后续任务按位置读）。"""
     region = RedactionRegion("plate", 50, 60, 70, 80)
     assert tuple(region) == ("plate", 50, 60, 70, 80)
-
-
-def test_in_process_sink_keys_are_isolated_per_task() -> None:
-    """sink 以 `task_id` 为键：同一 sink 上两个任务互不覆盖（否则会串图）。"""
-    sink = InProcessImageSink()
-    first = sink.store(task_id=TASK_ID, image=b"first")
-    second = sink.store(task_id="task_202607" + "b" * 21, image=b"second")
-
-    assert first != second
-    assert sink.fetch(image_key=first) == b"first"
-    assert sink.fetch(image_key=second) == b"second"
-
-
-def test_in_process_sink_rejects_unknown_key() -> None:
-    """未存过的键 MUST 抛错，MUST NOT 返回空 bytes 假装成功。"""
-    with pytest.raises(ChannelFailureError) as caught:
-        InProcessImageSink().fetch(image_key="desensitized/never-stored")
-    assert caught.value.reason == "desensitized-image-missing"

```
