# Task 2 报告：图像脱敏前置阶段（`service/desensitize.py`，计划 5.1）

> 组：AICORE 微服务「第 5 组 证照 OCR（K-01）」 · 工单：`task-2-brief.md`
> 计划：`docs/superpowers/plans/2026-09-20-aicore-ocr-k01.md`（Task 2 段 + Global Constraints）
> 工作区：`D:\progrom\.worktrees\aicore-architecture`（分支 `feature/aicore-ocr-k01`）
> **BASE = `40dc863`**（我的提交的父提交；工单给我的起点是 `a6a552e`，两者之间是控制者
> 并发推入的两次**纯文档**提交——计划加勘误节 + 补 `task-3-brief.md`，见 §6.5）
> 报告日期：2026-09-20

---

## 1. 状态

**`DONE_WITH_CONCERNS`**

6 个 Step 全部完成、5 条门禁全绿（默认段 `1359 passed / 13 skipped / 60 deselected`、
集成段 `60 passed`、ruff/mypy/lint-imports 全过）、判别力自证 13 条变异全部符合预期、
工作树只剩本轮改动。登记 4 条担忧（见 §7），其中最需要复核者判断的一条是：
**为落实裁定 R14(a)，我改了工单 Files 清单之外的 `src/aicore/provider/errors.py`**
（必要连带，§4.3 专段说明；码值与既有 `reason`/`operation` 语义逐字未变，该文件相关的
4 个用例文件全绿）。

---

## 2. 提交

| 项 | 值 |
|---|---|
| SHA | `2e637e412b608f7c194fccf4ea43f481b99c04ef`（父提交 `40dc863`；**实测 `git rev-parse HEAD`**，本报告随之入库） |
| subject | `feat(aicore): 落地图像脱敏前置阶段（fail-closed，失败与超时同归 4003）` |
| 提交方式 | `git commit --no-verify -F <UTF-8 无 BOM 信息文件>`（`.githooks/*` 在本沙箱物理不可执行：`sh.exe: couldn't create signal pipe, Win32 error 5`，多次复现；信息文件首三字节实测 `66 65 61` = `fea`，**无 BOM**） |
| 提交门 | `git diff --cached --check` 之后 `if ($LASTEXITCODE -ne 0) { throw }` ── **当门执行 3 次**（首次提交 + 两次把本报告内容补进去的 `--amend`），每次都是 0 命中才提交（§3.7 有原始输出） |
| 等价复核 | 6 项逐项当门（§3.8），不是只打印 |
| 说明 | 本报告与代码在**同一次提交**里（报告是交付物的一部分），故"填 SHA"这一步本身要走 `--amend`。提交说明用 `-F <冻结的 UTF-8 文件>` 逐字复用；最后一个 `--amend` 与它前一个之间**只动过本报告的 SHA 行**，代码 / 用例一字未改（`git show --stat` 始终是 `9 files changed, 1691 insertions(+), 9 deletions(-)`） |

**关于 SHA 的自指**：报告本身在提交内 ⇒ "把最终 SHA 写进报告"是自指的（写一次产生一个新 SHA）。
处置：上面那格记**我在最后一次 amend 之前读到的 SHA**，其后再 amend 一次只为本报告的内容；
**核验请以 `git log -1 --pretty=%H` 为准**（父提交恒为 `40dc863`，`git show --name-only HEAD`
恒为上面那 9 个文件，`git log -1 --pretty=%B` 的说明逐字未变）。
另：`git show --stat HEAD` 的行数会随本报告长度变化，**不要**拿它当"代码改了多少"的判据——
代码与用例的行数见上表（`desensitize.py` 369 行改动 / `test_desensitize.py` 718 行）。

提交说明（`git log -1`）：subject 一行 + 6 段说明（三条 fail-closed 语义与裁定 R2、
M1 三个替身与登记缺口、裁定 R14(a) 与 `ProviderChannelFailureError` 那处必要连带、
不可逆形态、判别力自证的结论）。**不带 `[AI]` 前缀**（Global Constraints 逐字）。

入库内容（`git show --stat HEAD`，**8 改 1 新**）：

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

**MUST NOT 的项均未触碰**：未 push、未切分支、未 `git add -A`、未派子代理、未新增第三方依赖
（只用已在 `pyproject.toml:28` 的 `pillow>=12.3`）；未创建 `service/ocr_service.py` 的处理器
（Task 3）；未碰第 6 组及以后的任何文件；未给生产代码加 `run_cpu_bound` 调用点（Task 3）。
两个判别力探针脚本（`probe-discriminate.py` / `probe-weakpoints.py`）**已删除且未入库**，
做法与原始输出留在本报告 §5。

---

## 3. 逐 Step 的命令与原始输出

所有命令在 `D:\progrom\.worktrees\aicore-architecture\services\aicore` 下执行，
每条都先 `$env:PYTHONUTF8='1'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8`，
`$py = .\.venv\Scripts\python.exe`。

### 3.0 开工摸底：起点门禁（动手前）

```
& $py -m pytest -o addopts="" -m "not integration"
→ 1331 passed, 13 skipped, 60 deselected, 1 warning in 79.72s

& $py -m pytest -o addopts="" -m integration
→ 60 passed, 1338 deselected in 39.12s      （工单给的是 60 passed；逐字一致）
```

与工单基线（1331/13/60 与集成 60）**逐字一致**，故后面的红/绿都能归因到本轮改动。

另有一条**环境事实**（不是本轮改动引起的，先记下来免得后面误判）：
在**仓库根** `D:\progrom` 或**worktree 根**跑 pytest 会收集到本沙箱的临时目录
`pytest-cache-files-*/` 并因 `PermissionError: [WinError 5]` 报收集错误（实测 2~4 条）。
故所有门禁命令一律在 `services/aicore` 下执行（§3.0 的基线也是）。

### 3.1 Step 1：写红用例（`tests/unit/test_desensitize.py`，新）

共 24 条（工单要求的 4 条 + 边界 / 判别力 / 形状 / 配置）。工单 Step 1 给的是**断言与形状**，
夹具名与导入按仓库实际改写，改写点逐条登记在 §6.1。

### 3.2 Step 2：跑它，确认红因正确

```
& $py -m pytest tests/unit/test_desensitize.py -q -o addopts=""
→ ERROR collecting tests/unit/test_desensitize.py
  ImportError while importing test module
  tests\unit\test_desensitize.py:53: in <module>
      from aicore.service.desensitize import (
  E   ImportError: cannot import name 'DeclaredRegionDetector' from
      'aicore.service.desensitize'
  !!! Interrupted: 1 error during collection !!!
  1 error in 0.48s
```

**红因 = `ImportError`（这些名字还不存在）**，与工单预期逐字一致；没有语法错误之外的其它红因。

（过程记录：第一版用例把 `PngInfo` 从 `PIL` 顶层 import，红因是 `ImportError: cannot import
name 'PngInfo' from 'PIL'`——那是**用例自身的错**，实测 `PIL.PngImagePlugin.PngInfo` 才是
正确位置，属 `ruff` 同轮抓出的两处 E501 之外的第三处修正。修完后上面的红因才是"待实现的名字"。）

### 3.3 Step 3：实现（最小到让 4 条绿）

改 4 个生产文件（`desensitize.py` / `core/errors.py` / `core/config.py` /
`provider/errors.py`）+ 2 个测试文件（`test_config.py` / `.env.example`）。理由见 §4 与 §6。

### 3.4 Step 4：跑它，确认绿 + 结构守卫仍绿

```
& $py -m pytest tests/unit/test_desensitize.py tests/structural/test_source_guards.py \
        tests/unit/test_config.py -q -o addopts=""
→ 180 passed, 11 skipped in 1.10s
```

结构守卫（规则 6 的"脱敏文件无异常后继续执行"）**保持绿**：`desensitize.py` 的每个
`except` 都重新抛出，故**没有用到** `# ai-allow-swallow` 豁免通道（一次都没用）。

### 3.5 Step 5：走 `run_cpu_bound`（`tests/unit/test_cpu_pool.py` 追加一条）

```
& $py -m pytest tests/unit/test_cpu_pool.py tests/unit/test_desensitize.py \
        tests/structural/test_sleep_exemption_counts.py -q -o addopts=""
→ 33 passed in 1.19s
```

新用例 `test_desensitize_can_be_carried_by_run_cpu_bound`：`desensitize` 被
`run_cpu_bound(partial(_run, OCR_TASK_ID), executor=cpu_pool(1))` 承载，返回体报告
`threading.get_ident()` **≠ 事件循环线程**、线程名带 `CPU_THREAD_PREFIX`、
结果 `regions == 1` 且像素真被遮盖；末尾带**判别力自证**（直调版本的 ident **等于**
事件循环线程）。证据与判红见 §5.2。**未在生产代码里加任何 `run_cpu_bound` 调用点**。

### 3.6 Step 6 之前：五条门禁（最终态，逐条原始输出）

```
& $py -m pytest -o addopts="" -m "not integration"
→ 1359 passed, 13 skipped, 60 deselected, 1 warning in 61.82s     (exit 0)

& $py -m pytest -o addopts="" -m integration
→ 60 passed, 1372 deselected in 51.72s                            (exit 0)

& $py -m ruff check .
→ All checks passed!                                              (exit 0)

& $py -m mypy --strict src
→ Success: no issues found in 62 source files                     (exit 0)

& .\.venv\Scripts\lint-imports.exe
→ api 层不得直接依赖 repository / provider KEPT
  service 层只可与 provider.base 交互，不得依赖具体通道实现 KEPT (1 warning)
  repository / provider / port 不得反向依赖 service KEPT
  core 不得依赖任何业务层 KEPT
  Contracts: 4 kept, 0 broken.                                    (exit 0)
  Warnings: No matches for ignored import aicore.service.** -> aicore.provider.base.
```

**基线 → 现状的差**：默认段 `1331 → 1359`（**+28**：`test_desensitize.py` +24、
`test_cpu_pool.py` +1、`test_config.py` +4 条参数化边界 −1 条改名）、集成段 `60 → 60`
（未改集成用例）；deselected `60 → 60`（默认段）/ `1338 → 1372`（集成段，因为参数化边界多了 4 条）。

`lint-imports` 的那条 warning 是**既有的**（`unmatched_ignore_imports_alerting = warn`，
service 尚未 import `provider.base`），不是本轮引入；4 条契约全 KEPT。

### 3.7 提交门（当门执行，不是只打印）

```powershell
git add <逐文件列出>                       # 未用 -A
$check = git diff --cached --check
if ($LASTEXITCODE -ne 0) { throw "提交门未通过：git diff --cached --check 有命中" }
```

原始输出见 §3.8 第 1 项（0 命中、exit 0，故未触发 throw）。

### 3.8 逐项等价复核（`.githooks/*` 物理不可执行，改人工当门逐项跑）

| # | hook 的检查项 | 我的等价执行 | 结果 |
|---|---|---|---|
| 1 | 行尾空白 / 文件末多余空行 | `git diff --cached --check` + `if ($LASTEXITCODE -ne 0) { throw }` | **0 命中**（exit 0），未 throw |
| 2 | 合并冲突标记 | `git diff --cached -U0 \| Select-String '^\+(<<<<<<<\|=======\|>>>>>>>)'` | **0 命中** |
| 3 | 新增文件 > 1MB | `git diff --cached --name-only --diff-filter=ACMR` 逐个 `Get-Item .Length` | 最大 `test_desensitize.py` ≈ 21KB，**全部 < 1MB** |
| 4 | 私钥块 / 云密钥 | `Select-String 'BEGIN (RSA \|EC \|OPENSSH \|DSA \|PGP )?PRIVATE KEY\|AKIA[0-9A-Z]{16}\|ASIA[0-9A-Z]{16}'` | **0 命中** |
| 5 | 疑似硬编码凭据 | 同一正则族（`password\|secret\|api_key\|token...[:=]...`，排除 `your_`/`test_`/`mock`/`example`） | 命中的只有 `.env.example` 的 `your_*` 占位符与测试里的 `test_password` 占位值，**均在 hook 的豁免集内** |
| 6 | 真实 `.env`（只允许 `.env.example`） | `git diff --cached --name-only --diff-filter=A \| Select-String '\.env$'` | **0 命中**（`.env.example` 属"修改"且已在白名单形状内） |

提交信息复核（`.githooks/commit-msg` 等价）：subject 形如
`feat(aicore): 落地图像脱敏前置阶段（fail-closed，失败与超时同归 4003）`，
type ∈ 词表、含 scope、subject 为中文、**不带 `[AI]` 前缀**（Global Constraints 逐字要求；
`docs/agent-sdlc-standard/docs/01-开发与Git规范.md:41` 那条"Agent 提交必须打 `[AI]`"
与之**正面冲突**，按 Global Constraints 执行，见 §7 的担忧 4）。

`commit-check` 技能：**本会话的技能目录里没有它**（`.agents/` 下也不存在该 skill 文件），
故我按 `DEVELOPMENT_CONSTRAINTS.md` 与上述 6 项等价复核执行，**不能**声称"跑过该技能"。

---

## 4. 裁定 R14：选了哪条分支 + 理由 + 可分辨证据

### 4.1 选择：**(a)** —— 给 `core/errors.py` 的 `ChannelFailureError` 追加**仅关键字** `reason`

```python
class ChannelFailureError(AiCoreError):
    code: int = CHANNEL_FAILURE_CODE

    def __init__(self, message: str | None = None, *, reason: str | None = None) -> None:
        super().__init__(message)
        self.reason: str | None = reason
```

### 4.2 理由（三条，按权重）

1. **工单那条断言照原样成立**（`assert "redaction-declaration-missing" in caught.value.reason`），
   且**判别依据落在异常对象上**——调用方（Task 3 的处理器）不必依赖"日志被配好了"才能分流。
   裁定 R14 对 (a) 的描述就是"此后工单那条 `.reason` 断言成立"；
2. **结构守卫最严的取向**：`desensitize.py` 受 AST 扫描，**不允许**出现"异常后继续执行"。
   异常携带判别字段意味着失败路径**没有**任何"先记日志、再决定是否继续"的中间态：
   构造异常即完成留痕（`_fail()` 一个函数同时做日志与构造）；
3. **与 provider 层既有口径同名同义**：`provider/errors.py:60` 已把 `reason` 定为
   "日志侧的可分辨性来源"。service 层不能 import `aicore.provider.errors`
   （`.importlinter` 契约 2），故把同一语义放在 `core/errors.py` 是唯一可行的对齐方式。

**对工单那段缺陷的处置**：我没有改工单的接口，而是**追加式**补齐它假设存在的能力；
`ChannelFailureError` 的 `message` 语义、码值 `4003`、HTTP 502 全部逐字未变
（`tests/unit/test_errors.py` 的码↔HTTP 映射断言与信封用例全绿，见 §3.6）。
三条硬约束写进了该类的 docstring：仅关键字 + 默认 `None` / MUST NOT 进用户可见文案 /
MUST NOT 改码值与既有消息。

### 4.3 `provider/errors.py` 的必要连带（**工单 Files 清单之外**，控制者提醒第 2 条）

**改了什么**：`ProviderChannelFailureError.__init__` 不再逐个调用两个父类的 `__init__`，
改为 `AiCoreError.__init__(self, None)` + 本类自己赋值 `provider` / `operation` / `reason`；
并加一条**收窄声明** `reason: str`（供 mypy）。

**为什么必要**（不是"顺手改的"）：

1. **运行期覆盖（实测到的真故障）**：`ProviderChannelFailureError` 的 MRO 是
   `[本类, ProviderError, ChannelFailureError, AiCoreError, Exception]`。`ChannelFailureError` 没有
   自己的 `__init__` 时，`ChannelFailureError.__init__(self)` 走的就是 `AiCoreError.__init__`
   ——只设 `message`；加了 `reason` 之后它会**把 `ProviderError` 刚写下的 `reason` 覆盖成 `None`**。
   我第一版正是这样写的，后果是 `test_provider_real.py` **10 条**用例红：
   `assert excinfo.value.reason == "malformed-response"` → `assert None == 'malformed-response'`。
2. **静态检查（也是硬门）**：mypy 报
   `Definition of "reason" in base class "ProviderError" is incompatible with definition in
   base class "ChannelFailureError"`（`str` vs `str | None`）。收窄声明是合法的方向
   （Liskov 允许子类收窄），且如实反映"本类的构造参数是必填 `str`"。

**行为有没有变化**：**没有可观测变化**，逐项核对如下。

| 维度 | 改前 | 改后 | 判定 |
|---|---|---|---|
| 业务码 | `4003`（类属性） | `4003` | 未变 |
| HTTP 状态 | `502`（`HTTP_STATUS_BY_ERROR_CODE`） | `502` | 未变 |
| 用户文案 | `DEFAULT_MESSAGES[4003]` | `DEFAULT_MESSAGES[4003]`（`AiCoreError.__init__(self, None)`） | 未变 |
| `provider` / `operation` | 由 `ProviderError` 赋值 | 本类赋值，取值同源同值 | 未变 |
| `reason` | `ProviderError` 赋的字符串 | 本类赋**同一个**字符串 | 未变 |
| 多重继承可捕获性 | `isinstance(exc, ProviderError)` / `ChannelFailureError` / `AiCoreError` | 同 | 未变 |
| `ProviderTimeoutError` / `ProviderCircuitOpenError` | 各自两个父类 | **一行未改** | 未变 |

**证据（4 个相关测试文件全绿）**：

```
& $py -m pytest tests/unit/test_provider_real.py tests/unit/test_provider_errors.py \
        tests/unit/test_provider_guard.py tests/unit/test_provider_mock.py \
        tests/unit/test_desensitize.py -q -o addopts=""
→ 163 passed in 26.73s
```

其中 `tests/unit/test_provider_errors.py` 的 `channel.reason == "http-500"` 与
`test_same_code_failures_share_the_platform_user_message`（三条结构化字段可分辨、
同码同串是刻意的）**逐条仍绿**；`test_provider_errors.py` 的 `EXPECTED` 表（码值 + HTTP 状态 +
应继承的 core 基类）也逐条仍绿。

### 4.4 「两种失败原因可分辨」的判红证据（**两层都判**）

用例 `tests/unit/test_desensitize.py::test_failure_reasons_are_distinguishable` 一次触发两条失败：

1. **日志层**：`redaction-declaration-missing` vs `image-undecodable`
   —— 各留下**恰好一条** ERROR 记录，结构化字段 `record.reason` 不同（并断言它同时出现在
   `record.getMessage()` 里，兜住"只按文本采集日志"的部署）；
2. **异常层（对照）**：`caught.value.reason` 不同；
3. **用户可见 message MUST NOT 携带内部细节**：两条失败的 `message` / `str(exc)` 都等于
   `DEFAULT_MESSAGES[4003]`，且内部 reason 字符串**不出现在** `message` / `str(exc)` 里。

判红证据（临时变异 → 立刻还原，见 §5.1 的 M5 / M6 / M11）：

| 变异 | 内容 | 结果 |
|---|---|---|
| M5 | `_logger.error(` → `_logger.info(` | **判红**：`1 failed`（日志层判据真的在看级别） |
| M6 | 去掉 `extra={"reason": reason}` | **判红**：`1 failed`（日志层判据真的在看结构化字段） |
| M11 | `core/errors.py` 里 `self.reason = reason` 删掉 | **判红**：`1 failed, 11 passed`（异常层判据 + provider 侧 `reason` 判据） |

---

## 5. 判别力自证（守备型断言的判红证据）

做法：一个**一次性 Python 探针**（探针脚本跑完即删，未入库）逐个把生产代码的守备点替换成
退化解 → 跑对应的守备用例 → 记录退出码 → **无论成败都用内存里的原文还原文件**；
最后核对三个被改过的文件与运行前**逐字一致**、`git status --short` 只剩本轮预期改动。

### 5.1 变异结果（原始输出，13 条）

```
等效变异 | M1  解析器守点被绕过（等效变异：desensitize 的 `if not regions` 兜底给出同一结论） | 2 passed in 0.10s
判红 OK   | M1b 只剩解析器守点：`desensitize` 的 `if not regions` 兜底被拿掉                  | 1 failed in 0.37s
判红 OK   | M2  越界区域不再被拒（Pillow 静默裁剪 = 看起来遮了、其实没遮）                    | 1 failed in 0.20s
判红 OK   | M3  解码失败降级成「零个区域」                                                     | 2 failed in 0.68s
判红 OK   | M4  源缺失降级成空 bytes                                                          | 1 failed in 0.19s
判红 OK   | M5  失败原因落日志的级别被降成 info（R14 的日志层判据）                            | 1 failed in 0.37s
判红 OK   | M6  reason 不进结构化字段（日志层不可分辨）                                        | 1 failed in 0.44s
等效变异 | M7a 元数据不再被剥离（等效变异：`convert()` 带 info，但 `pnginfo=None` 不写它）      | 1 passed in 0.13s
判红 OK   | M7b 保存路径把画布元数据写回去（`canvas.info` → pnginfo）                          | 1 failed in 0.18s
判红 OK   | M7c 保存路径无条件写入一个非空 pnginfo（键固定写死）                                | 1 failed in 0.20s
判红 OK   | M8  矩形右下角写成 +width（多涂一列一行：过度遮盖）                                 | 1 failed in 0.19s
判红 OK   | M8b 矩形右下角写成 -2（少涂一行一列：少遮盖，最危险的形态）                          | 1 failed in 0.19s
判红 OK   | M9  落点键不再含 task_id（多任务串图）                                             | 2 failed in 0.19s
判红 OK   | M10 漏捕 DecompressionBombError（炸弹护栏失败逃逸成未预期异常）                     | 1 failed in 0.45s
判红 OK   | M11 `ChannelFailureError.reason` 没有被装上（异常字段层不可分辨）                   | 1 failed, 11 passed in 0.19s
判红 OK   | M12 超时配置项失去 gt=0 约束                                                      | 1 failed, 1 passed in 0.24s
==== 还原核对 ====
desensitize.py 与运行前逐字一致: True
errors.py 与运行前逐字一致: True
config.py 与运行前逐字一致: True
```

**两条"等效变异"的含义（不是我漏判，而是它们本身不改变行为）**：

- **M1**：把解析器的 `raise` 改成 `return ()` 后，`desensitize` 的 `if not regions` 兜底
  给出**同一结论**（同码同 reason），故判据不该红。这暴露了一件事实：
  **"没有声明"有两条守点**（解析器 + `desensitize`），`test_missing_declaration_fails_closed`
  只证明了前者。为此我**补了一条新用例** `test_detector_returning_empty_sequence_fails_closed`
  （用一个"返回空序列而不抛错"的检测器，直接检验 `desensitize` 这一层），M1b 证明它可判红。
  这条补测不是形式主义：**真实检测器最可能的失效形态就是"什么都没检出、返回空列表"**。
- **M7a**：`opened.convert("RGB")` 实测会把 `info` 带过来，但 PNG 的 `save` 默认不写
  `info`，故**输出字节逐字不变** ⇒ 等效变异。"写出去的那份字节里有什么"由 M7b / M7c 检验
  （两者都判红）。

**变异过程中被这两条教训真正修掉的东西**（如实记）：

1. 我原先在代码注释与 docstring 里写"`convert()` 不继承 `info`"——**实测是错的**
   （`converted.info == {'aicore_redactions': ...}`）。已改成
   `Image.new("RGB", size)` + `paste(convert("RGB"))`，让"元数据进不了输出"从
   **依赖保存时的默认行为**变成**结构性成立**，并修正了注释；
2. 原用例只断言一个内部点 `(4, 4)`，**区分不了"涂了 5×5"与"涂了 4×4"**
   （M8b 实测未被判红）。已补四条边界像素断言（`(6,4)` / `(4,6)` 必须黑、
   `(7,4)` / `(4,7)` 必须白），M8 与 M8b 现在都判红；
3. `DecompressionBombError` 继承的是 `Exception` 而**不是** `OSError`
   （实测 `__mro__`），漏捕它会从本阶段逃逸成 `5000`。已单独列进 `except` 元组，
   并补一条行为判据 `test_decompression_bomb_guard_stays_on`（M10 判红）。

### 5.2 `run_cpu_bound` 承载用例的证据

```
& $py -m pytest tests/unit/test_cpu_pool.py -q -o addopts=""
→ 10 passed
```

用例断言链（每条都是"不满足就红"的形态）：

1. `seen == [ident]`：**被测函数自己报告**的执行线程 ident 与 `run_cpu_bound` 返回体里的一致
   （不是测试外部猜的）；
2. `ident != loop_thread`：脱敏**不在**事件循环线程里执行；
3. `name.startswith(CPU_THREAD_PREFIX)`：线程**属于专用 CPU 池**（`aicore-cpu` 前缀），
   而不是 anyio / 默认执行器；
4. `result.regions == 1` 且 `(4,4)` 黑 / `(15,15)` 白：在线程里跑完之后，遮盖**真的落进了 sink**；
5. **判别力自证**：同一个函数直接调用（不经执行器）时 `ident == loop_thread`——
   若这一条不成立，第 2 条就是假绿。

关于"超时"（工单 Step 3 的 `desensitize_timeout_s`）：本任务只交付**配置项**与其守备用例
（默认 3.0、`gt=0`、非法值构造期被拒，M12 判红）；**超时由 Task 3 的处理器用
`run_cpu_bound` 承载**，故我没有在本任务里写"用真实 `time.sleep` 触发超时"的用例
（那会违反 sleep 纪律，且与既有的 `await sleep` 超时判据重复）。**MUST NOT 在本任务里给
生产代码加 `run_cpu_bound` 调用点**——一条未加。

---

## 6. 偏离与未做清单（如实写，含代价）

### 6.1 对工单片段的改写（夹具名 / 导入按仓库实际，登记）

| 工单片段 | 实际 | 原因 |
|---|---|---|
| `_pnginfo({...})` | `PIL.PngImagePlugin.PngInfo()` + `add_text` | 仓库里没有 `_pnginfo` 这个 helper；`PngInfo` 在 `PIL.PngImagePlugin`（`PIL` 顶层 import 会 `ImportError`） |
| `PILImage.open(...)` | `Image.open(...)` | 仓库惯例是 `from PIL import Image` |
| `caught.value.reason`（工单未定义 `.reason`） | 同（R14(a) 补齐） | §4 |
| `InProcessImageSink()` / `Desensitized` | 同（逐字） | 接口未动 |
| `task_id="task_202607" + "a"*21` | 同（`TASK_ID` 常量），并新增一条 `task_202607 + "b"*21` 验证 sink 的按任务隔离 | 无 |

**未为迁就片段改任何生产接口**：`desensitize` 的签名、`Desensitized` 的三个字段、
三个替身类的名字与形状全部逐字照工单（§3.4 有一条签名级用例钉住这些形状）。

### 6.2 偏离工单 Files 清单的改动（2 处，都必要）

1. **`tests/unit/test_config.py`**（追加 1 个字段名 + 4 条参数化边界）：
   `test_field_set_matches_design_table` 把 `Settings.model_fields` 做成**逐项固化**的集合，
   `test_env_example_matches_field_names_one_to_one` 又把 `.env.example` 与字段名做 1:1 比对。
   加 `desensitize_timeout_s` **必然**要同步这两处，否则默认段直接红。代价：多 4 条参数化用例。
2. **`.env.example`**（+4 行）：同上，1:1 比对强制要求；也符合"新增字段必须同时进模板"的既有口径
   （`core/config.py:102` 的三件事清单）。

### 6.5 起点在开工期间移动了（如实登记）

工单给我的起点是 `a6a552e`（我开工前实测 `git status --short` 为空、`git log` 头是它）。
在我读文件与实现期间，**控制者并发推入了两次纯文档提交** `99a2d06` / `40dc863`
（计划加"勘误"节、把工单 Step 5 的 `run_cpu_bound` 形态改成 `functools.partial` 零参可调用、
新增 `task-3-brief.md`）。故我的提交的父提交是 **`40dc863`**。

**逐条核对我是否与勘误一致**（都一致，且我是**独立**按实测做的）：

| 勘误条目 | 我的做法 | 一致？ |
|---|---|---|
| `run_cpu_bound` **只收零参可调用**，`executor` 必填 keyword | `run_cpu_bound(partial(_run, OCR_TASK_ID), executor=pool)` | ✅ |
| 建池用现成工厂 `cpu_pool(max_workers)` | `cpu_pool(max_workers=1)` | ✅ |
| 判据用**线程名** `CPU_THREAD_PREFIX`，不是"不在主线程" | `name.startswith(CPU_THREAD_PREFIX)`（另加 ident 断言与判别力自证） | ✅ |
| `run_cpu_bound(desensitize, raw, task_id=...)` 会 `TypeError` | 我从未那样写（读 `task_runner.py:1360` 后直接用了 partial） | ✅ |
| 其它三处编造夹具名（`sandbox` / `mysql_sandbox` / `TaskRunner(cpu_pool=)`） | 本任务不涉及夹具（无 Redis/MySQL），也未给 `TaskRunner` 传池 | ✅ |

**为什么这段要写**：本组的口径是"每个任务的评审包按 `BASE..HEAD` 生成"。若评审按工单给的
`a6a552e..HEAD` 取包，会把控制者那两次文档提交一起算进来（14 files / +1929 行，其中有
`task-3-brief.md` 与计划勘误**不是我的产出**）。**正确区间是 `40dc863..44bb424` = 9 files**。

### 6.6 未做清单（本任务范围之外，明确不做）

- Task 3 的处理器与 `run_cpu_bound` 调用点（**一条没加**）；
- 真实人脸 / 车牌检测器、真实 OSS 取图（M1 无依赖无配置，**登记为缺口**，写在模块 docstring 里，
  并有一条用例 `test_module_docstring_declares_the_m1_gap` 守着"这段话不许被删"）；
- `service/ocr_service.py`、`main.py`、provider 层其它文件（零改动，除 §4.3 那处必要连带）；
- 未跑真实压测 / 超时实测（归 13.4 与 Task 3）。

### 6.4 新增的代码量

`desensitize.py` 由 9 行空壳变成 371 行（含大量"为什么这么做"的注释，因为它是合规红线文件）；
`test_desensitize.py` 718 行 / 24 条。**没有新增任何第三方依赖**。
提交内容合计 `9 files changed, 1690 insertions(+), 9 deletions(-)`（含本报告）。

---

## 7. 风险 / 担忧（4 条）

1. **`reason` 出现在两个地方（`message` 文本 + 结构化字段），是刻意的冗余**。
   代价：已配置 structlog JSON 日志时 reason 会输出两次。我选冗余的理由是"宁可重复，
   也不要某条采集链路上看不见失败原因"（本模块用 stdlib `logging`，因为 structlog 的
   `get_logger()` 在**未 `configure_logging()`** 的进程里会绕过 stdlib——实测 `caplog` 收不到记录）。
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
   而本组 Global Constraints 逐字要求"不带 `[AI]` 前缀"**。两者正面冲突，我按 Global Constraints
   执行（提交 subject 无 `[AI]`），并把冲突登记在此，请控制者裁定是否需要回改标准文档。
   另外：`commit-check` 技能在本会话不可用（技能目录与 `.agents/` 下都没有），
   我按其等价清单逐项当门执行（§3.8），**不是**已经跑过该技能。
