# 限定范围复审 · 全支终审修复轮（`f6bb02e..6c42984`）

**结论：`Approved with Minor`**（0 Critical / 0 Important / 4 Minor / 6 Nit）

- 复审者：独立 subagent（只读；受控文件仅做**临时变异**并在每次变异后 `git checkout --` 还原，
  终态 `git status --porcelain` **为空**，见 §11）。
- 唯一写入：本文件（`.superpowers/sdd/2026-09-20-aicore-ocr-k01/re-review-fix-round.md`，该目录 `.gitignore` 为 `*`）。
- 解释器（**唯一**，所有门禁/变异/探针共用）：
  `D:\progrom\.worktrees\aicore-architecture\services\aicore\.venv\Scripts\python.exe`（`Python 3.14.6`）；
  `PYTHONUTF8=1`；工作目录 `services\aicore`（git 命令在 worktree 根）；门禁逐条单跑、无并发。
- **范围声明**：只审 `git diff f6bb02e..6c42984`（7 提交）中 `services/aicore/**` 的代码面；
  不重审整支。文档面只核 §F-9 / §F-10 / §12 / progress R42~R50 的可证伪陈述。

> **开工前的一处对账不符（如实登记）**：工单说 `HEAD = 6c42984`，实测
> `git rev-parse HEAD` = **`d4e9026`**（`6c42984` 的**子**提交，`docs(aicore): 修复轮收尾落账`，
> 只改 `progress.md` +58/0）。故"评审对象"按工单仍取 `f6bb02e..6c42984`，
> 但 §Minor-4 与 §Nit-5 的两条**只能落在 `d4e9026`**（`progress.md` 的收尾节）——已注明，
> 请工单方决定是否把它并入本轮。

---

## 0. 一句话结论与逐问导航

| 工单问题 | 结论 | 证据位置 |
|---|---|---|
| 1① 混跑是否归零 | **是**：`1587 passed, 13 skipped, 8 warnings`，`FAILED` 行 **0** | §1.1 |
| 1② 生产路径是否恒等变换、输出逐字不变 | **是（字节级）**：改前/改后 `upgrade head` 的 stdout/stderr **哈希相同**；真实进程里 `BEFORE root.handlers=[]` | §1.2 |
| 1③ 会不会掩盖别人的日志 | **部分会**：处理器/`disabled` 已修；**`root.level` 仍被改成 `WARNING` 且不复原**（实测 DEBUG→WARNING、INFO 记录丢失） | §1.3 / **Minor-1** |
| 2 R48 两半是否分别钉住 | **是**，我自己摘两次，各自红在**该红的那条断言**上；阳性对照绿 | §2 |
| 3 判据是否自足 | **是**（死端口下 `3 passed`/`53 passed`）；**无** skip/xfail/新 marker；阳性前提仍在且**单跑时非恒真**（`assert 0 == 20`） | §3 |
| 4 `6859238` 折行是否只动注释 | **是**，两处均为"同一句换行"，规范化后逐字相等 | §4 |
| 5 有无削弱既有判据 | **净 diff 无**（全仓 tests 只删 5 行，无一是断言）；范围**内**有一处**变宽**（绝对值→增量），已登记 | §5 |
| 6 有没有"恒真假绿" | 抽查 3 条：期望值均**不是**从被测实现反推（`openapi.yaml` / `alembic.ini` / 往返相等）；但**阳性前提是进程全局的**，可被更早的 `fileConfig` 预满足 | §6 / **Minor-3** |
| 7 门禁 | 默认段 / 混跑 / `ruff` **自跑复现**；另补集成段 / `mypy` / `lint-imports` / 覆盖率 | §7 |
| 8 报告与台账对账 | `--numstat` / `--shortstat` / `1596→1597→1600` **一字不差**；ruff 红定性**恰当**；"环境不可用"登记**诚实** | §8 |
| 9 R49 / R50 | **两条均成立** | §9 |
| 10 残余风险 | 补测：`ruff format --check`（新函数**空行不规范**，未覆盖）、`-W error`（仓库不可用，第三方遗留）、迁移**在线/离线**两条路径（均已实测） | §10 |

---

## 1. Q1 · `env.py` 的修复是否真的修掉混跑红线、且生产路径无害

### 1.1 ① 不加 `-m` 的混跑（自跑，原始小结行）

```
$ D:\progrom\.worktrees\aicore-architecture\services\aicore\.venv\Scripts\python.exe -m pytest -q -o addopts="" -p no:cacheprovider
1587 passed, 13 skipped, 8 warnings in 113.33s (0:01:53)          # exit=0
$ (Select-String -Path g2-mixed.txt -Pattern '^FAILED|^ERROR' | Measure-Object).Count
0
```

**与台账逐字一致**（`progress.md:1466` 的 `1587 passed / 13 skipped / 0 failed`）。
`1587 + 13 = 1600` 条参与，与默认段 `1519 + 13 + 68 = 1600`、集成段 `68 + 1532 = 1600` **三口径自洽**。

**因果验证（把修复摘掉、判据留着再跑一次混跑）**：把
`deploy/sql/migration/env.py` + `src/aicore/core/logging.py` 退回 `f6bb02e`、其余不动：

```
$ git checkout f6bb02e -- services/aicore/deploy/sql/migration/env.py services/aicore/src/aicore/core/logging.py
reverted files to f6bb02e; porcelain: [M  services/aicore/deploy/sql/migration/env.py M  services/aicore/src/aicore/core/logging.py]
$ <venv>\python.exe -m pytest -q -o addopts="" -p no:cacheprovider            # 混跑（不加 -m）
15 failed, 1572 passed, 13 skipped, 8 warnings in 114.41s (0:01:54)           # exit=1
FAILED tests/repository/test_session.py::test_read_target_is_visible_in_the_assembly_log
FAILED tests/unit/test_config_startup.py::test_dev_with_keyless_real_channel_is_allowed_but_warns[cloud_vision]
FAILED tests/unit/test_config_startup.py::test_dev_with_keyless_real_channel_is_allowed_but_warns[cloud_ocr]
FAILED tests/unit/test_config_startup.py::test_mock_fallback_constructs_and_warns[dev]
FAILED tests/unit/test_config_startup.py::test_mock_fallback_constructs_and_warns[test]
FAILED tests/unit/test_config_startup.py::test_mock_fallback_warning_is_assertable_via_log_not_stdout
FAILED tests/unit/test_config_startup.py::test_unregistered_real_channel_is_not_silently_accepted
FAILED tests/unit/test_desensitize.py::test_criteria_accept_the_unmutated_source
FAILED tests/unit/test_desensitize.py::test_failure_reasons_are_distinguishable
FAILED tests/unit/test_errors.py::test_validation_log_keeps_types_but_not_user_input
FAILED tests/unit/test_errors.py::test_unexpected_exception_traceback_is_logged
FAILED tests/unit/test_logging.py::test_log_level_is_scoped_to_the_service_namespace
FAILED tests/unit/test_logging.py::test_configuring_logging_restores_loggers_disabled_by_a_foreign_fileconfig
FAILED tests/unit/test_logging.py::test_env_py_guard_discriminates_on_disable_existing_loggers
FAILED tests/unit/test_logging.py::test_env_py_guard_discriminates_on_the_root_handler_merge
$ git checkout HEAD -- …（还原）；porcelain: []            # 期间泄漏的两个探针目录见 §11，已清理
```

失败**形状**与 R42 的诊断一致（全是"日志/捕获为空"）：

```
E           AssertionError: EngineFactory 装配时没有任何日志：只读目标无从核对
tests\repository\test_session.py:351: AssertionError
E       AssertionError: assert '[告警：provider-key-uncovered]' in ''
tests\unit\test_config_startup.py:177: AssertionError
```

⇒ **同一棵树、同一批判据，只把修复摘掉，红线立刻回来**（`15 failed`，`1572+15+13 = 1600` 条参与）——
这比"引用当时的 scratch 文件"强，因为它证明的是**当前交付树**上的因果关系。

**为什么这里是 15 而不是台账的 32（如实登记，不掩饰差异）**：交付树**自带的**盘问判据在
`tests/unit/test_logging.py` 里会**清理全局状态**（`_assert_env_load_kept_host_logging` 的 `finally`
逐个复原因子；autouse 夹具还原 `root.handlers` / `root.level`），而按收集顺序
`tests/unit/` 下 `config_startup < desensitize < errors < logging < task_runner`，
故**排在 `test_logging.py` 之后**的文件（如 `test_task_runner.py` 的 9 条）即使修复被摘掉也不再红。
⇒ 15 与 32 的差集 = "被交付树新增判据的清理副作用提前治好"的那一批；**结论不变**：
修复是那些红线的**因**，且当前混跑 `0 failed` 不是别的东西凑出来的。

### 1.2 ② 真实 `alembic upgrade head` 进程：改前 vs 改后**逐字**比对（本复审最用力的一条）

方法：`aicore_dev` 只对 `aicore_test`（演练库）有 `ALL`（实测 `SHOW GRANTS`／`SHOW DATABASES`，
**产品库 `aicore` 全程未触碰**），故在**演练库**上做 A/B：每次先把命名空间清空（`dropped N objects,
remaining = 0`），再跑**真的 CLI 入口** `python -m alembic -c alembic.ini upgrade head`
（两次都真的执行了两条迁移：`Running upgrade -> 2523574bd75d` / `-> 6f1c9a4d2b70`）。
stdout/stderr **分流到文件**（PowerShell `*>` 会给 stderr 加 `NativeCommandError` 装饰、
`Start-Process` 被沙箱拒；改用 `subprocess.run(stdout=file, stderr=file)`，**不走管道**）。

```
$ git checkout HEAD -- .../env.py        ; <empty namespace> ; python -m alembic -c alembic.ini upgrade head   -> A
$ git checkout f6bb02e -- .../env.py     ; <empty namespace> ; python -m alembic -c alembic.ini upgrade head   -> B
A: exit=0        B: exit=0

Get-FileHash A-out.txt,B-out.txt,A-err.txt,B-err.txt
B771C3F0701C5C74  A-out.txt  (140 B)        B771C3F0701C5C74  B-out.txt  (140 B)
175ACC09FF0BAFC1  A-err.txt  (318 B)       175ACC09FF0BAFC1  B-err.txt  (318 B)
stdout diff = 0 ; stderr diff = 0

$ Get-Content A-err.txt        # 逐字
INFO  [alembic.runtime.migration] Context impl MySQLImpl.
INFO  [alembic.runtime.migration] Will assume non-transactional DDL.
INFO  [alembic.runtime.migration] Running upgrade  -> 2523574bd75d, baseline schema
INFO  [alembic.runtime.migration] Running upgrade 2523574bd75d -> 6f1c9a4d2b70, add ai_task.input_json
```

**"root 起初无处理器"的直接取证**（把生产 CLI 入口跑起来，只在**加载 `env.py` 之前**包一层
`logging.config.fileConfig` 探针——`env.py` 的 `from logging.config import fileConfig` 在其模块
import 时才绑定，故包得住；这是真进程、真 CLI、真 `fileConfig`）：

```
[RR-INSTRUMENT] BEFORE fileConfig(fname='alembic.ini', kwargs={'disable_existing_loggers': False}): root.handlers=[] root.level=WARNING
[RR-INSTRUMENT] AFTER  fileConfig: root.handlers=[<StreamHandler <stderr> (NOTSET)>] root.level=WARNING
INFO  [alembic.runtime.migration] Context impl MySQLImpl.
INFO  [alembic.runtime.migration] Will assume non-transactional DDL.
```

⇒ **主张成立且是"实测"而非推论**：`handlers_before == []` ⇒ `finally` 里那次并回在**生产进程里
恒为空操作**；`root.level` 本来就已是 `WARNING`（stdlib 默认值），`fileConfig` 把它再设成 `WARNING`
亦为恒等。**故 `upgrade head` 的 stdout/stderr 逐字不变（哈希相同）**，不是"为测试改生产代码"。
A/B 用的两条迁移都真跑了 DDL，演练库收尾回到 `6f1c9a4d2b70 (head)`（实测，见 §11）。

### 1.3 ③ 会不会掩盖别人的日志？——**会，但只剩一个维度未修**（Minor-1）

三条独立探针（同一条真实代码路径：`command.upgrade(..., sql=True)` 在进程内加载真 `env.py`）：

**(a) 处理器会**累积**（不是"只补丢掉的"）**：

```
=== PROBE A: handler accumulation across repeated env.py loads ===
root.handlers before any load: []
[load1] n_root_handlers=1 order=['StreamHandler']
[load2] n_root_handlers=2 order=['StreamHandler', 'StreamHandler']
[load3] n_root_handlers=3 order=['StreamHandler', 'StreamHandler', 'StreamHandler']
[A] 'Context impl' rendered into stderr buffer 6 time(s) for 3 loads
```

`fileConfig` 每次都新建自己的 `StreamHandler` 并清空 `root.handlers`；**上一轮 `fileConfig` 装上的
那个在下一轮成了"被丢掉的"**，于是被并回 ⇒ 同一个进程里加载 N 次 `env.py`，root 上就有 N 个
渲染器，**每条日志被渲染 N 遍**（3 次加载 = 6 次渲染，即 1+2+3）。
根因是"判重"用 `handler not in root.handlers`，而 `fileConfig` 的处理器**不是幂等对象**。

**(b) `顺序保持"原有在前"` 是反的**（`env.py:94-95` 的陈述被证伪）：

```
[load-level] n_root_handlers=2 order=['StreamHandler', 'Rec']
```

`root.addHandler` 是**追加**，故最终顺序 = `[fileConfig 的 StreamHandler, 宿主原有的 Rec]`——
**宿主处理器在最后**，Alembic 自己的 `INFO [alembic…]` 由**第一个**（fileConfig 的）处理器先渲染。
陈述方向写反了（功能影响很小：仅同流输出的交错顺序）。

**(c) `root.level` 不复原 ⇒ 低于 `WARNING` 的宿主日志被静默丢掉**：

```
[B] before load: root.level=DEBUG aicore.rr_probe.effective=DEBUG
[B] after load: root.level=WARNING aicore.rr_probe.effective=WARNING
[B] records that reached a root handler: ['BEFORE-LOAD-INFO', 'Context impl MySQLImpl.', 'Generating static SQL',
                                          'Will assume non-transactional DDL.', 'Running upgrade  -> 2523574bd75d, baseline schema']
```

`AFTER-LOAD-INFO` **没能到达任何 root 处理器**——`fileConfig` 依 `[logger_root] level = WARNING`
把 root 级别压到 `WARNING`，而修复只保存/并回**处理器**、只复原 `disabled` 标志，**没有保存/复原
`root.level`**。于是 `env.py` 被加载之后，"继承 root 级别的服务日志器"发出的 INFO/DEBUG 全部消失
（本例 `aicore.rr_probe` 的 `effective` 由 DEBUG 变 WARNING）。
这与 `env.py:87-88` 的"修复后宿主进程的日志配置在本文件被加载之后依然**逐字可用**"**不一致**——
按 **R48**（根因诊断 MUST 缺一不可、每一处破坏 MUST 各自有判据）的标准，这是**第三处**未被修、
也**未被判据钉住**的"接管宿主日志"。

**为什么只判 Minor 而不是 Important**：① 不是本轮引入的**回归**（修复前后 `fileConfig` 都设 root 级别）；
② 生产路径上 root 起初即 `WARNING` ⇒ 恒等（§1.2 已实测）；③ 当前套件**无受害者**——`test_logging.py`
有一条 autouse 夹具 `_isolated_global_logging_state`（`tests/unit/test_logging.py:171-190`）在**每个用例后**
还原 `root.handlers` 与 `root.level`（实测见 §1.4），故本轮 1587 条全绿不是被它掩盖出来的。
**但如果有一条判据（或某个宿主脚本）依赖 root 低于 WARNING 的级别，它今天就会静默失效**——
这正是 R48 要防的形态，故 MUST 登记而不是放过。

### 1.4 累积效应在**交付套件内**被夹具吸收（如实登记，避免夸大）

自造一次性 pytest 插件（`-p rr_probe`，`pytest_sessionfinish` 打印宿主 root）在**交付套件**上实测：

```
$ ... -p rr_probe tests/unit/test_logging.py            # 该文件会加载 env.py 3 次
RR_PROBE root.handlers n=2 order=['_LiveLoggingNullHandler', '_FileHandler'] root.level=WARNING
53 passed in 0.60s
$ ... -p rr_probe tests/unit/test_logging.py -k "not env_py_guard and not configuring_logging_restores"   # 0 次
RR_PROBE root.handlers n=2 order=['_LiveLoggingNullHandler', '_FileHandler'] root.level=WARNING
50 passed, 3 deselected in 0.33s
```

⇒ **两次相同**（都只剩 pytest 的两个会话处理器）：`test_logging.py` 的 autouse 夹具把每次加载
新增的 `StreamHandler` 连同 `root.level` 一起还原了。故 §1.3(a)(c) 在**当前套件**里无害，
只对"同进程反复加载 `env.py` 的宿主"（运维脚本 / 程序化调用 alembic 的常驻进程）构成**潜在**缺陷。

---

## 2. Q2 · R48：两处破坏是否**分别**被钉住（我自己做的两次变异 + R38 三件套）

**做法**：直接变异**受控文件** `services/aicore/deploy/sql/migration/env.py`（逐字锚点、
`mutate.py` 自检"命中恰好 1 次"），只跑**阳性对照用例**
（`-k configuring_logging_restores`，即那条**未变异就该绿**的用例），每次跑完 `git checkout HEAD --` 还原。

**解释器（R38 三件套之③）**：`D:\progrom\.worktrees\aicore-architecture\services\aicore\.venv\Scripts\python.exe`
（同 §0；非裸 `python`）。

### 2.1 阳性对照（未变异）

```
$ python.exe -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider tests/unit/test_logging.py -k "configuring_logging_restores"
1 passed, 52 deselected in 0.26s          # exit=0
```

### 2.2 变异① 摘掉 `disable_existing_loggers=False`（`env.py:103`）

```
anchor hits = 1 ; mutated OK
E           AssertionError: 加载 `env.py` 时禁用了宿主进程的服务日志器——这正是 R42 混跑 32 failed 的根因
（`disable_existing_loggers` 必须是 `False`）：['aicore', 'aicore.core.config', 'aicore.core.errors',
'aicore.core.task_runner', 'aicore.main', 'aicore.provider._http', 'aicore.provider.cloud_ocr',
'aicore.provider.cloud_vision', 'aicore.provider.deepseek', 'aicore.provider.selector',
'aicore.repository.session', 'aicore.repository.task_lease_store', 'aicore.service.desensitize',
'aicore.service.ocr_service', 'aicore.service.task.submit']
E           assert not ['aicore', 'aicore.core.config', ...]
tests\unit\test_logging.py:626: AssertionError
1 failed, 52 deselected in 0.42s          # exit=1
restored: git status -> []
```

- ① **用例被真正收集**：`1 failed, 52 deselected`（不是 `error`／`no tests ran`）。
- ② 是**断言失败**而非收集/导入错误：`tests\unit\test_logging.py:626: AssertionError`（`assert not newly_disabled`）。
- ③ 解释器：见上。

### 2.3 变异② 摘掉"并回原有 root 处理器"（`env.py:104-107` 的 `finally` 体）

```
anchor hits = 1 ; mutated OK
E           AssertionError: `fileConfig` 把进程原有的 root 处理器清掉了、且没并回来——这一处
`disable_existing_loggers=False` 管不到（那个开关只管日志器对象），故必须有`finally` 里那次并回。
当前 root.handlers = [<StreamHandler <_TemporaryFileWrapper file=...dsh-pjgPcL\tmpb1zj18r5...> (NOTSET)>]
E           assert <StreamHandler (NOTSET)> in [<StreamHandler ... (NOTSET)>]
1 failed, 52 deselected in 0.41s          # exit=1
restored: git status -> []
```

- 分别性成立的关键：**变异②时"被禁用"那条断言是绿的**（输出显示执行流走到了 `assert sentinel in root.handlers`），
  即②确实由**另一条**断言（`test_logging.py:630`）钉住；反之变异①红在 `:626`，
  两条断言**一一对应两处破坏**，不是"任一处坏都红在同一条"。

### 2.4 与交付自带的两条"变异自证"用例的关系（交叉验证）

交付里另有 `test_env_py_guard_discriminates_on_disable_existing_loggers` /
`..._on_the_root_handler_merge`（`test_logging.py:747` / `:765`，对**副本树**做同样的两处变异并
`pytest.raises(AssertionError, match=…)`）；它们在交付树上是 `53 passed` 的一部分（实测，§3.2）。
我这轮做的是**对真文件**的第二次独立变异，结论一致。

---

## 3. Q3 · 判据是否真的自足（不依赖真 MySQL/Redis）、是否引入 skip/xfail

### 3.1 死端口下跑（`DSH_IT_MYSQL_PORT=1` / `DSH_IT_REDIS_PORT=1`）

```
$ $env:DSH_IT_MYSQL_PORT='1'; $env:DSH_IT_REDIS_PORT='1'
$ ... -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider tests/unit/test_logging.py -k "env_py_guard or configuring_logging_restores"
3 passed, 50 deselected in 0.29s          # exit=0
$ ... -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider tests/unit/test_logging.py
53 passed in 0.61s                        # exit=0
```

⇒ 不止那三条，**整个 `test_logging.py`（53 条）**在"3306/6379 指死"时全绿 ⇒ 离线加载这条路
（`command.upgrade(cfg, <基线 revision>, sql=True)`）**确实不建连接**，§F-10.3.2 的结论复现。

### 3.2 没有 skip / xfail / 新 marker

```
$ Select-String -Path tests\unit\test_logging.py -Pattern 'skip|xfail|importorskip'
L703: 连通性探测失败时它 `pytest.skip`——R42 的受害现场恰好在**默认段**，故本判据      # 仅 docstring 叙述
$ pyproject.toml markers: "integration: 需要真实 MySQL / Redis 的端到端用例，默认不执行"   # 无新增 marker
```

⇒ 新判据里**没有** `skip`/`xfail`/`importorskip`，也没有新 marker；新增用例全部落在默认段
（`-m "not integration"` 能收集到，实测 `3 passed, 50 deselected`）。

### 3.3 阳性前提仍在，且**单跑时不是恒真**——但它是"进程全局"的（Minor-3）

前提断言仍在（`test_logging.py:619`：`assert logging.getLogger("alembic").level == logging.INFO`）。
我做了**第三种变异**（把 `env.py:113` 的 `_apply_migration_logging(...)` 整个拿掉 ⇒ 那个
`fileConfig` 根本不再发生），同时在**测试侧**把 `_load_env_py_offline` 的装载暂停
（在 `test_logging.py` 的 `config = Config(str(ALEMBIC_INI))` 前插 `return`，**四条断言全留**）：

```
########## (b1) criterion alone, env.py never loaded ##########
E   AssertionError: 阳性前提不成立：`alembic.ini` 的 `[logger_alembic] level = INFO` 没生效 ⇒ 这一次根本没跑过 `fileConfig`，
下面那句『没被破坏』是空的
E   assert 0 == 20
1 failed, 52 deselected in 0.46s          # exit=1（前提真的会响）
########## (b2) same no-op, but after test_migration.py loaded env.py（同一 pytest 会话） ##########
2 passed, 71 deselected in 2.15s          # ← 前提被更早的 fileConfig 预满足 ⇒ 全绿
```

⇒ 结论分两半，都要说清：
- **默认段**（`test_migration.py` 的 6 条全是 `@pytest.mark.integration`，实测 marker 在 `:473/:506/:540/:579/:680/:703`）
  里它**是有效的**：b1 证明"没装载就红在前提上"。
- **混跑**里它**可能失效**：`tests/repository/test_migration.py` 在 `tests/unit/` **之前**收集，
  它加载 `env.py` 后 `alembic` 日志器级别**进程级残留** `INFO`，于是 b2 **全绿**。
  ⇒ `env.py:686-…` 那段 docstring 声称的"`env.py` 一旦不再被加载（**或 Alembic 换了加载方式**），
  它会**响亮地红**在前提上"**在混跑会话里不成立**——这正是它自称要堵的"假绿入口"。
  影响面有限（仍被两条变异自证与"两半断言"兜住），故记 **Minor-3**。

---

## 4. Q4 · `6859238` 对 `f1d6175` 两处 E501 的折行是否"只动注释"

```
$ git show 6859238 -- services/aicore/tests/api/test_task_poll.py
@@ -2119,7 +2119,8 @@ def _probe_client(api_client: TestClient) -> TestClient:
-    （终审实测 `1 passed`）；而在**凭证有效**的环境里它会反过来**假红**（真库里没有沙盒那行 ⇒ `404`）。
+    （终审实测 `1 passed`）；而在**凭证有效**的环境里它会反过来**假红**
+    （真库里没有沙盒那行 ⇒ `404`）。
@@ -2178,7 +2179,8 @@ def test_the_out_of_range_confidence_is_rejected_by_pydantic_over_http(
-      在同一变异下红在 `Failed: DID NOT RAISE ValidationError`（`tests/api/test_task_poll.py:2084`）。
+      在同一变异下红在 `Failed: DID NOT RAISE ValidationError`
+      （`tests/api/test_task_poll.py:2084`）。
```

逐行核（`git show f1d6175:…` 与 `git show 6859238:…` 落盘后逐字符比较）：

```
ch\poll-f1d6175.py L2122: chars=67 utf8bytes=141 wide=103     <- ruff 的 E501 用的是**显示宽度**（CJK 记 2）
ch\poll-f1d6175.py L2181: chars=91 utf8bytes=113 wide=102
pair1: normalized_equal=True (ignoring whitespace/newlines)
pair2: normalized_equal=True
new L2122: （终审实测 `1 passed`）；而在**凭证有效**的环境里它会反过来**假红**          # wide=71 < 100
new L2182/2183: 在同一变异下红在 …` / （`tests/api/test_task_poll.py:2084`）。
```

- 两处 hunk **都在 docstring 内**，`-`/`+` 两侧去掉换行与缩进后**逐字相等** ⇒ **无改写、无删减**，只插入了
  一个换行 + 缩进；`E501` 从 `103/102` 降到 `71/…`（实测 `ruff check .` 全过，§7）。
- **无断言行被改动**（该提交对 `test_task_poll.py` 只有这两处 hunk）。

---

## 5. Q5 · 有没有削弱既有判据？（穷举 tests 净 diff 的删除/改写行）

```
$ git diff -U0 f6bb02e..6c42984 -- services/aicore/tests | Select-String '^-' | ? { $_.Line -notmatch '^---' }
-    with TestClient(api_client.app, raise_server_exceptions=False) as client:
-        response = client.get(
-            f"/aicore/tasks/{task_id}", headers={ACCOUNT_ID_HEADER: ACCOUNT_ID}
-        )
-from collections.abc import Iterator
```

**净 diff 里被删除的行共 5 行，无一是断言**：

| # | 删除行 | 判定 |
|---|---|---|
| 1-4 | `with TestClient(...) as client:` + `response = client.get(...)`（3 行） | **等价且更严**：改为 `_probe_client(api_client).get(...)`（不进 `with` ⇒ 不二次跑 lifespan），并**新加**前提 `assert sandbox_engine_of(api_client) is sandbox_engine`（`:2211`）+ 新阳性对照用例（`:2229`） |
| 5 | `from collections.abc import Iterator` | 等价：改为 `Callable, Iterator` |

`--stat`：`4 files changed, 457 insertions(+), 5 deletions(-)`（`test_logging.py +310/-1`、
`test_task_poll.py +130/-4`、`test_ocr_submit.py +10/-0`、`test_failure_codes_integration +12/-0`）
⇒ 除上表外**全是新增**（含 `7e1097a` 的两处"就地更正"注释块，**零删除行**）。

**范围"内"的一处变宽（必须披露，判 Nit-1）**：`6859238` 把 `1e3894d` 的
`assert not disabled_by_migration`（**绝对**："加载后一个服务日志器都不许处于 disabled"）
改成 `assert not newly_disabled`（**增量**：先快照 `already_disabled`，只断言"这次加载**新**禁用了谁"）。
- 方向：**变宽**——它不再发现"装载前就已经被别的代码置 disabled"的状态；
- 但那是**别人的账**（本判据守的是 `env.py` 这一次加载的副作用），且变异①在**当前形态下照样红**
  （§2.2 实测）⇒ 无现实缺陷逃逸；仍按 R32/R34 的口径**登记**，不静默。

---

## 6. Q6 · 第 9 次"恒真假绿"抽查（≥3 条，期望值不得从被测实现反推）

| # | 判据 | 期望值的来源 | 判定 |
|---|---|---|---|
| 1 | `test_an_in_bounds_confidence_returns_200_over_the_same_route`（`:2229`）的 `confidence = 1.0` 与 `{fieldName,value,confidence}` | **现读契约**：`openapi.yaml:726 required: [fieldName, value, confidence]`、`:739 minimum: 0` / `:740 maximum: 1`（`maximum` 为**闭**端点 ⇒ `1.0` 必 ∉ 拒绝域） | **不是反推**；反过来它同时钉住"上界闭区间"（写 `le=0.99` 会红） |
| 2 | 阳性前提 `logging.getLogger("alembic").level == logging.INFO`（`:619`） | **静态配置** `alembic.ini [logger_alembic] level = INFO`（与实现无关；实测单跑时若 `fileConfig` 没跑会 `assert 0 == 20` 红，§3.3-b1） | **不是反推**；但进程全局（Minor-3） |
| 3 | `assert fields == IN_BOUNDS_RESULT["fields"]`（`:2255`） | **往返相等**：断言"响应体里的字段与**写进库的那一行**逐字相同"（数据由用例自己写入），不是抄实现的默认输出 | **不是反推** |
| 4（附带） | `payload["code"] == 0`（`:2261`） | 仓库既有约定（`["code"] == 0` 在 3 个 API 测试模块**共 5 处**既有使用；`test_logging.py` 亦有 `record["code"] == 0  # 调用方没给错误码，取平台默认值`） | 约定一致，非反推 |

**"恒真"排查**：新判据四条断言（前提 / 无新禁用 / 哨兵仍在 / caplog 真收到）中，**没有**形如
`isinstance(x, str)`、`len(x) >= 0`、"没抛异常即算过"的恒真项；每条都能被至少一次变异打红
（§2.2、§2.3、§3.3-b1 三次实测）。**唯一"会恒绿"的路径**是 §3.3-b2 的前提预满足，已单列 Minor-3。

---

## 7. Q7 · 门禁（自跑复现，原始小结行）

| # | 命令（cwd `services\aicore`；解释器同 §0；`PYTHONUTF8=1`） | 原始输出 | exit |
|---|---|---|---|
| 1 | `python -m pytest -q -o addopts="" -m "not integration" -p no:cacheprovider` | `1519 passed, 13 skipped, 68 deselected, 8 warnings in 79.88s (0:01:19)` | **0** |
| 2 | `python -m pytest -q -o addopts="" -p no:cacheprovider`（**混跑**） | `1587 passed, 13 skipped, 8 warnings in 113.33s (0:01:53)`；`FAILED|ERROR` 行 **0** | **0** |
| 3 | `python -m ruff check .` | `All checks passed!` | **0** |
| 4 | `python -m pytest -q -o addopts="" -m integration -p no:cacheprovider` | `68 passed, 1532 deselected in 35.29s` | **0** |
| 5 | `python -m mypy --strict src` | `Success: no issues found in 62 source files` | **0** |
| 6 | `.venv\Scripts\lint-imports.exe` | `Contracts: 4 kept, 0 broken.` | **0** |
| 7 | `python -m pytest --cov --cov-report=term-missing -p no:cacheprovider` | `TOTAL 3110 101 97%` + `Required test coverage of 80.0% reached. Total coverage: 96.75%` + `1519 passed, 13 skipped, 68 deselected, 8 warnings in 81.63s` | **0** |

**与台账对照**（`progress.md:1461-1470`）：七条**逐字一致**（默认段 `1519/13/68`、集成段 `68`、
混跑 `1587/13/0`、ruff、mypy 62、lint-imports 4 kept、覆盖率 `96.75%`）。

---

## 8. Q8 · 报告与台账对账

### 8.1 §F-10.2 的 `--numstat` / `--shortstat`（实测，与报告**一字不差**）

```
$ git diff --shortstat f1d6175..6859238
 7 files changed, 637 insertions(+), 82 deletions(-)                    # 报告：同
$ git diff --numstat f1d6175..6859238
36      7       docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/progress.md                       <- 报告略作 docs/.../progress.md
311     0       docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/task-9-report.md                  <- 报告 311/0 ✅
13      0       openspec/changes/implement-aicore-service/tasks.md                               <- 报告 13/0 ✅
10      0       services/aicore/tests/api/test_ocr_submit.py                                     <- 报告 10/0 ✅
4       2       services/aicore/tests/api/test_task_poll.py                                      <- 报告 4/2 ✅
12      0       services/aicore/tests/integration/test_failure_codes_mysql.py                    <- 报告 12/0 ✅
251     73      services/aicore/tests/unit/test_logging.py                                       <- 报告 251/73 ✅
$ git diff --shortstat f1d6175..6c42984
 7 files changed, 875 insertions(+), 82 deletions(-)                    # 报告：875 ✅（637 + 6c42984 自身 238）
$ git show --numstat --format='%h' 34bf78f / 7e1097a / 6c42984 / 1e3894d / f1d6175
34bf78f  311/0 task-9-report.md     7e1097a  10/0 test_ocr_submit.py + 12/0 test_failure_codes_mysql.py
6c42984  238/0 task-9-report.md     1e3894d  55/2 env.py + 44/1 logging.py + 130/0 test_logging.py
f1d6175  124/4 test_task_poll.py（另 7 份 evidence 为 Bin）
```

**唯一不影响结论的偏差**：`F-10.2` 的 numstat 把长路径写成 `docs/.../progress.md`（可读性省略），
**不是**逐字原文——本轮评审批次已多次以"逐字"为口径，故记 **Nit-6**（数字全对、文件名缩写）。

### 8.2 计数对齐 `1596 → 1597 → 1600`（实测自洽）

```
改前（§1.1 因果复现 / F-10.4 scratch）：32 + 1551 + 13 = 1596
改后：                                   1584 + 13        = 1597
本轮：                                   1587 + 13        = 1600
我自跑的三口径：默认段 1519+13+68 = 1600 ；混跑 1587+13 = 1600 ；集成段 68+1532 = 1600
本轮新增 test 函数（净 diff 恰好 4 个）：
+def test_an_in_bounds_confidence_returns_200_over_the_same_route(          # f1d6175
+def test_configuring_logging_restores_loggers_disabled_by_a_foreign_fileconfig(   # 1e3894d
+def test_env_py_guard_discriminates_on_disable_existing_loggers(            # 6859238
+def test_env_py_guard_discriminates_on_the_root_handler_merge(              # 6859238
⇒ 1515（默认段基线）+ 4 = 1519 ✅
```

### 8.3 "ruff 红 = 未验收提交的遗留"是否**恰当**：**恰当**

```
$ git show f1d6175:…/test_task_poll.py 落盘后按显示宽度扫描
L2122 wide=103 (>100)   L2181 wide=102 (>100)     # 与 R49/F-10.7 的 "103/102" 逐字相同
$ git show 6859238 -- …/test_task_poll.py          # 仅两处注释折行（§4）
$ python -m ruff check .  ->  All checks passed!   # 折行后全过
```

⇒ 两处 E501 **确由 `f1d6175` 引入**、**确由 `6859238` 消除**，且性质是"交付树当时没跑完 `ruff check`"的
遗留；把它定性为**"已提交 ≠ 已验收"**（而不是"环境问题"或"实现缺陷"）与事实相符。

### 8.4 "环境曾不可用 → 用户恢复后已复现"的登记是否**诚实**：**诚实**

- `F-10.3.1` 把当时那次运行明确标为"**已作废，保留原始输出**"（`1 failed, 1516 passed…`、
  `ConnectionRefusedError [WinError 10061]`），并写明"F-10.3 的七条门禁即**恢复后**的结果"；
- 七个数字（含 `1587 passed`）都是**恢复后**跑的，**没有**把恢复后的数字伪装成当时就有的；
- `F-10.3.1` 还自行更正了"`.env` 丢失"的误判（相对路径 + 错 cwd），属**就地更正**而非静默改写。
- 交叉验证：**我当时若跑同样命令也会红**——我用死端口复现了**当前树**"MySQL 不在就红在
  `10061`"的形态吗？不能：`6859238` 已把该用例自足化，死端口下**绿**（§3.1）。故那句话只能指
  `1e3894d` 的旧驱动（**我未复跑旧驱动的红**，见 §12 未验证项）。

---

## 9. Q9 · 控制者两条裁定的事实性

### 9.1 R49（"`f1d6175` 带入 2 处 E501，因门禁电池未跑完而未被发现 ⇒ 已提交 ≠ 已验收"）——**成立**

- 事实①：两处 E501 的**引入提交 = `f1d6175`**（§8.3，宽度 `103/102`，位置 `2122/2181`）。
- 事实②：**交付树当时没有 `ruff` 通过**（`ruff check` 会红；`6859238` 折行后才 `All checks passed!`）。
- 事实③：这两处**确实是在本轮接续者补跑门禁时才暴露**（`1e3894d` 之后的 `6859238` 才有那两处折行）。
- ⇒ 推论"未跑门禁的提交不是交付"**有实证支撑**（不是措辞游戏）。

### 9.2 R50（"分诊表补报若往表体插行，会同时推翻 §4 分布 / F-9.2『分布不变』/ §8.1『抽查 20/51』"）——**成立**

逐处核对（三条**都在**，且都是**可被插行破坏**的可核口径）：

```
# ① §4 表尾分布（task-9-report.md:313-316）
已修 14 条（#12/13/20/22/33/38/42/43/44/45/46/47/49/51）、
明确不改 15 条（#1/8/9/10/11/14/16/18/19/21/24/34/40/48/50）、
归后续组 18 条（#2/4/5/7/15/17/23/26/27/28/29/30/31/32/35/36/37/39）、
已闭 4 条（#3/6/25/41）。合计 51 行
# 我独立机械重算（按 `| N |` 行 + 末列首词分类）：
rows 51 contiguous True ; {'已修': 14, '明确不改': 15, '归后续组': 18, '已闭': 4} sum 51   ✅ 逐字相符
# ② F-9.2（:757）"`#39` 仍在'归后续组' ⇒ §4 表尾的分布（14 / 15 / 18 / 4）**不变**"
# ③ §8.1（whole-branch-review.md:497-499）"抽查 **20/51 行**"、"# 列 1..51 连续"
```

- 插两行 ⇒ ① 的"合计 51"与四类分子同时变；② 的"分布不变"不再成立；
  ③ 的 `20/51` 与"`#` 列 1..51 连续"（其后 `#41→#43` 之类的行号口径）一起失效 ⇒ **三条同时被推翻**。
- 而且交付选择的形态（`§F-9.4` 补报小节 + `§4` 表头指向块，并在 `:330` 写明"该表行数因此仍是 51，
  但覆盖的 finding 数增加 2 条"）与"原句保留不删 + 就地更正"的既有取向一致 ⇒ **裁定我同意**。

---

## 10. Q10 · 残余风险：当前门禁清单**没覆盖**、而我**实测**过的项

| 项 | 命令与原始输出 | 结论 |
|---|---|---|
| **`ruff format --check`（真空白网格，不在七门禁内）** | `python -m ruff format --check .` → `50 files would be reformatted, 85 files already formatted`（exit 1）。限定到**本轮动过的 6 个文件**：`5 files would be reformatted, 1 file already formatted` | 仓库级**预先存在**（且 `#1/#8` 已登记"本仓无 `[tool.ruff.format]`、不进 CI"）⇒ 不是本轮缺陷。**但本轮新代码有一处真的不规整**： |
| ↳ **本轮引入的一处** | `ruff format --check deploy/sql/migration/env.py` → `--> deploy\sql\migration\env.py:58:1`，提示在 `def _apply_migration_logging` 前**插入一个空行**（即 `config = context.config` 与该 `def` 之间**只有 1 个空行**，PEP8/本仓其他顶层 `def` 都是 2 个） | **Nit-2**：`ruff check` / `mypy` 都不管空行（ruff 未实现 E3xx），故**当前门禁不会红**；一行即可修 |
| **`-W error`（不在七门禁内）** | `… -W error tests/unit/test_logging.py` → `ERROR tests/unit/test_logging.py - starlette.exceptions.StarletteDeprecationWarning` + `Interrupted: 1 error during collection`（exit 2）；补 `-W "ignore::starlette…StarletteDeprecationWarning"` 后仍 `ERROR … DeprecationWarning: The anyio.abc.BlockingPortal…` | **该开关在本仓不可用**（两处**第三方** import 期弃用警告，`pyproject.toml` 的两条 `filterwarnings` 已被 `-W` 覆盖）⇒ **预先存在**，与本轮无关 |
| ↳ **把两条第三方警告显式排除后的有效测法** | `-W error -W "ignore::DeprecationWarning" -W "ignore::starlette.exceptions.StarletteDeprecationWarning"`：R42 三例 → `3 passed, 50 deselected in 0.29s`（exit 0）；整个文件 → `53 passed in 0.61s`（exit 0） | ✅ 本轮新增代码/判据**自身零警告**（这是 `-W error` 能给出的最强结论） |
| **迁移的离线 / 在线两条路径** | ① 在线：§1.2 的真 `upgrade head` A/B（**真 DDL**，哈希相同）；② 离线：§3.1 的死端口 `53 passed` + §1.3 探针（`sql=True` 渲染、`Announce` 打印、`BEFORE root.handlers=[]`） | 两条路径**都实测过**；离线路径**不建连接**（死端口全绿）与 docstring 所述一致 |
| **全新 checkout 下跑** | 未做（越权：需要 `git worktree add` / 变更 `.git`；且本轮无 `docs/superpowers/**` 之外的新增依赖） | 见 §12 未验证项 |
| 其它已补测门禁 | 集成段 / `mypy` / `lint-imports` / 覆盖率：见 §7 表 4~7（全部 exit 0，数字与台账逐字一致） | ✅ |

---

## 11. 受控文件与工作树终态（评审自身的行为证据）

- 本复审对受控文件的全部写入都是**临时变异**，每次都在同一条命令里
  `git checkout HEAD -- <file>` 还原并打印 `git status --porcelain`：

```
restored: git status -> []                     # 变异①后
restored: git status -> []                     # 变异②后
restored: []                                   # 预前提变异（env.py / test_logging.py）后
restored: []  env.py identical to HEAD? []      # A/B 退回 f6bb02e 再还原后
porcelain: []  ; env.py / logging.py 与 HEAD 逐字相同（git diff --stat HEAD 为空）
```

- 一次**由交付代码自身**产生、被我清理的未跟踪目录（见 Minor-2）：
  `.aicore-logging-probe-5100-ac5fd695/`（§5 那次整文件变异运行产生）；
  另一次（§1.1 的"摘掉修复"运行，两条变异自证用例同时失败）**一次泄漏两个**：
  `.aicore-logging-probe-5040-307960df/` 与 `.aicore-logging-probe-5040-a4519dd6/`
  （`porcelain` 当时为 `[?? … ?? …]`）。三次都由我 `Remove-Item` 清除；当前 `services/aicore` 下**只剩**
  `probe-7bz35wir`（CreationTime `2026/9/18 19:37:06`，**早于本轮**，且被 `.gitignore` 的
  `probe-*/` 覆盖）⇒ **不是**本轮产物。
- **无 `git add` / 无 `commit`**；未触碰产品库 `aicore`（只用了演练库 `aicore_test`，收尾 `alembic current`
  = `6f1c9a4d2b70 (head)`，MySQL/Redis 状态未变）。
- 本文件写在 gitignore 目录 `.superpowers/sdd/2026-09-20-aicore-ocr-k01/`（`.superpowers/sdd/.gitignore` = `*`），
  写入后 `git status --porcelain` 仍为空。

---

## 12. 未能验证的项（如实登记，MUST NOT 读成已验）

1. **`1e3894d` 旧驱动在"MySQL 不在"时确实红在 `10061`**：我只复现了"**当前树**（已自足化）在死端口下绿"，
   **没有**把测试文件退回 `1e3894d` 再停库复跑。`F-10.3.1` 的那段原始输出我按"过程记录"采信，未独立复现。
2. **`f1d6175` 当时 `ruff check` 逐字红在哪一行**：我用**显示宽度**（103/102）+ 折行后全过**间接证明**，
   **没有**在 `f1d6175` 整棵树上跑 `ruff check`（那需要另起 worktree / 改 `.git`，越权）。
   故"2 处且仅 2 处"只证到"这两处确实超长、且折行后无红"，**未证**"当时没有别的 ruff 红"。
3. **"改前 32 failed"的完整 FAILED 清单**是否与 `task9-mixed.txt` 的 32 条**逐字相同**：
   我复跑的近似基线（只把 `env.py` + `logging.py` 退回 `f6bb02e`、判据留在交付树）得到
   **`15 failed`**（§1.1 补充），**不是 32**——差异已给出可核解释（交付树自带判据的全局清理抑制了
   排在 `test_logging.py` 之后那一批），但**我没有**在 `f6bb02e` 整棵树上复跑，"32"这个数字本身
   只能采信 `task9-mixed.txt`。
4. **`ruff format` 若纳入 CI 会牵动多少行**：只测了"50 文件会被重排"这一层，未评估对判据的影响面。
5. **全新 checkout 复跑**（`git archive` 到仓库外再跑七门禁）：未做。
6. **`§F-10.2` 所述"两个 scratch 探针文件用完即删"**：文件已不存在，**不可复核**（只能采信报告）。

---

## 13. 分级清单（逐条：文件:行 + 命令与原始输出 + 为什么是问题 + 建议）

### Critical（0 条）

无。

### Important（0 条）

无。混跑红线**确已修掉**（§1.1）、生产路径**字节级恒等**（§1.2）、R48 两半**各自钉住**（§2）、
判据**自足**（§3）、七门禁**逐字复现**（§7）、§12 各项**逐条结清**（§9.2 与 §8.3）。

### Minor（4 条）

#### Minor-1 · `root.level` 不复原：`env.py` 仍会静默吞掉宿主低于 `WARNING` 的日志
- 位置：`services/aicore/deploy/sql/migration/env.py:100-107`（并回逻辑只覆盖处理器）与
  `env.py:87-88`（陈述"宿主进程的日志配置……依然**逐字可用**"）。
- 命令与原始输出（真 `env.py`、真离线加载）：

```
[B] before load: root.level=DEBUG aicore.rr_probe.effective=DEBUG
[B] after load: root.level=WARNING aicore.rr_probe.effective=WARNING
[B] records that reached a root handler: ['BEFORE-LOAD-INFO', 'Context impl MySQLImpl.', …]
（'AFTER-LOAD-INFO' 不在列表里 ⇒ INFO 记录根本没发出去）
```

- 为什么是问题：按 **R48**（根因 MUST 缺一不可、每处破坏各自有判据）的标准，"接管宿主日志"有**第三处**
  未被修也未被钉住；docstring 的"逐字可用"是**过度声称**。当前套件无受害者（autouse 夹具还原，
  §1.4），生产路径恒等（§1.2），故不阻断。
- 建议：把 `root.level` 与处理器一并快照/还原（`level_before = root.level; … finally: root.setLevel(level_before)`），
  并把判据的 caplog 探针从 `.error(...)` 换成在**加载前**把 root 置 `DEBUG` 后发一条 `.info(...)`（这样它会红）；
  或至少把 `env.py:87-88` 的措辞收窄为"处理器与 `disabled` 标志逐字可用"。

#### Minor-2 · 变异自证失败时，探针目录会**泄漏进工作树**且不被 `.gitignore` 覆盖
- 位置：`services/aicore/tests/unit/test_logging.py:570-579`（`created.append(root)` 在
  `assert source.count(old) == 1` **之后**）。
- 命令与原始输出：

```
$ ... pytest -q -o addopts="" -m "not integration" tests/unit/test_logging.py   # 树内 env.py 被变异①之后
3 failed, 50 passed in 0.80s
$ git status --porcelain
?? services/aicore/.aicore-logging-probe-5100-ac5fd695/
$ git check-ignore -v services/aicore/.aicore-logging-probe-5100-ac5fd695
check-ignore exit=1        # 未被忽略（.gitignore 只收容 `probe-*/`）
$ ... git status --porcelain        # §1.1 那次"摘掉修复"的混跑里同时泄漏两个：
[?? services/aicore/.aicore-logging-probe-5040-307960df/ ?? services/aicore/.aicore-logging-probe-5040-a4519dd6/]
```

- 为什么是问题：① 锚点失配（**正是 R48 变异自证的正常失效模式**：`env.py` 一旦重构锚点文字）会让夹具在
  `copytree` 之后、`created.append` 之前抛错 ⇒ `finally` 的 `shutil.rmtree` **永远看不到这个目录**；
  ② 该目录**不受 `.gitignore` 保护** ⇒ 直接污染本组反复使用的交付不变量（`git status --porcelain` 为空）；
  ③ 仓库内既有先例 `tests/repository/test_migration.py:465-470` 是"**先建目录、直接进 try/finally**"，
  本夹具**偏离**了该先例。
- 建议：把 `created.append(root)` 提到 `shutil.copytree` **之前**（`root.mkdir()` 后立刻登记），
  或把 `if mutate is not None:` 整块放进 `try/finally`；并顺手把目录名改成 `probe-aicore-logging-*`
  以命中既有 `.gitignore` 规则（`probe-*/`）——两者各一行。

#### Minor-3 · 判据的"阳性前提"是**进程全局**的，可被更早的 `fileConfig` 预满足
- 位置：`services/aicore/tests/unit/test_logging.py:619-622`；过度声称在
  `test_logging.py:686-…`（docstring："`env.py` 一旦不再被加载（或 Alembic 换了加载方式），它会**响亮地红**在前提上"）。
- 命令与原始输出（把 `_load_env_py_offline` 的装载暂停、四条断言全留）：

```
（单跑）  1 failed, 52 deselected in 0.46s   E AssertionError: 阳性前提不成立… E assert 0 == 20
（先跑 tests/repository/test_migration.py，同一会话）  2 passed, 71 deselected in 2.15s
```

- 为什么是问题：混跑时 `tests/repository/` 在 `tests/unit/` 之前，`alembic` 日志器级别**进程级残留**
  ⇒ 该判据自己**根本没加载 `env.py`** 也会全绿；docstring 明确声称它能堵住这个入口 ⇒ **声称不成立**。
  影响面有限（两半断言 + 两条变异自证仍在），但它恰好是本组一直在打的"假绿入口"。
- 建议：把前提做成**本次调用的 delta**：装载前 `logging.getLogger("alembic").setLevel(logging.NOTSET)`
  并在 `finally` 还原；或直接在判据里包一层 `logging.config.fileConfig` 计数（`env.py` 是
  `from logging.config import fileConfig`，包 `logging.config.fileConfig` 即生效），断言"本次恰好调用 1 次"。

#### Minor-4 · `progress.md` 收尾节的 `§12 六项` 与实际 5 项不符（**落在 `d4e9026`，不在工单范围**）
- 位置：`docs/superpowers/sdd/2026-09-20-aicore-ocr-k01/progress.md:1477`（`d4e9026` 写入）。
- 命令与原始输出：

```
$ Select-String whole-branch-review.md -Pattern '^\d+\. \*\*\['   -> L666/L667/L668/L670/L671  = 5 项
progress.md:1477: … **§12 六项全部结清。**
```

- 为什么是问题：§12 只有 5 个编号项（第 3 项捆了 M-2/M-3/M-4 三个 finding，但仍是"一项"）；
  "六项"是**对工件的陈述而未先固定标识**（R36/R47 同族）。
- 建议：改为"§12 **五项**（其中第 3 项含 M-2/M-3/M-4）+ §3 四条登记全部结清"。

### Nit（6 条）

#### Nit-1 · 范围**内**有一处判据由"绝对"变"增量"（变宽，但无逃逸）
- 位置：`test_logging.py:615-629`（`already_disabled` 快照 + `assert not newly_disabled`）；
  对照 `1e3894d` 的 `assert not disabled_by_migration`（无快照）。
- 命令与原始输出：见 §5 表 + §2.2（变异①在当前形态下**照样红**）。
- 为什么是问题：方向是**变宽**（不再发现"装载前已被别人禁用"的状态）；虽然是"别人的账"且不影响
  本轮要守的变异，但属"判据被改写"，按 R32/R34 必须登记。
- 建议：保留增量断言（更精准），**另加**一条"装载前后 `disabled` 集合之差 ⊆ ∅ 且装载前集合为空"的
  前提自证，或在注释里显式写明为何从绝对改成增量。

#### Nit-2 · 本轮新增函数前只有 1 个空行（`ruff format` 会重排，但门禁不管）
- 位置：`services/aicore/deploy/sql/migration/env.py:56-58`。
- 命令与原始输出：

```
$ python -m ruff format --check deploy/sql/migration/env.py
unformatted: File would be reformatted
  --> deploy\sql\migration\env.py:58:1
57 |
58 +
59 | def _apply_migration_logging(config_file_name: str) -> None:
```

- 为什么是问题：本仓其他顶层 `def` 都是 2 个空行（如 `:133`/`:135`），本处是**本轮引入**的不一致；
  `ruff check`（未实现 E3xx）与 `mypy` 都不会红 ⇒ 门禁清单覆盖不到（这正是工单 Q10 要的"低成本补测项"）。
- 建议：在该 `def` 前补一个空行（且不要让 `ruff format` 成为门禁——仓库已明确不纳入）。

#### Nit-3 · `env.py:94-95` 的"顺序保持'原有在前'"与实测相反
- 命令与原始输出：`[load-level] n_root_handlers=2 order=['StreamHandler', 'Rec']`（`root.addHandler` 是追加）。
- 为什么是问题：陈述与代码行为不符（R36/R47 同族的"陈述工件"）；功能影响仅是输出交错顺序。
- 建议：改成"并回的处理器排在 `fileConfig` 装上的那个**之后**"，或改为"顺序不保证"。

#### Nit-4 · 台账里"列出 14 个 / 15 个被禁用的日志器"是**会话状态相关**的数字
- 位置：`progress.md:1302`（"15 个"）、`progress.md:1440` 与 `task-9-report.md` §F-10.3.3（"14 个"）。
- 命令与原始输出（同一份当前代码，三种上下文）：

```
（单跑 R42 三例 -k）        E AssertionError: …：['aicore', 'aicore.core.config', … 共 15 项]
（单跑阳性对照 -k）        …：['aicore', 'aicore.core.config', … 共 15 项]
（整文件 53 条）           …：['aicore', 'aicore.__probe__.logging', 'aicore.core.config', … 共 16 项]
```

- 为什么是问题：列表成员取决于当时 `loggerDict` 里**已存在**哪些服务日志器（父级 `aicore`、
  探针日志器是否已建），故"14/15"不是可复现事实；判据本身只用 `match` 前缀、**不依赖**该数字
  ⇒ **不影响结论**，但台账写成了固定数字。
- 建议：在 F-10.3.3 / R42 处注明"该计数随会话已建日志器而变（实测 14~16）"，或给出产生它的那次上下文。

#### Nit-5 · 收尾节标题列的提交少一个（同样在 `d4e9026`）
- 位置：`progress.md:1427`（标题列 `1e3894d / f1d6175 / 34bf78f / 7e1097a / 6859238 / 6c42984` = 6 个）。
- 命令与原始输出：`git rev-list --count f6bb02e..6c42984` = **7**（缺 `c89184c`，控制者的台账更正提交）。
- 为什么是问题：与 §F-10.1 的表格（明确列了 `c89184c`）**自相矛盾**；属"标识未先固定"。
- 建议：标题补上 `c89184c`，或注明"标题只列实现者提交"。

#### Nit-6 · `F-10.2` 的 `--numstat` 用了路径缩写（数字全对，但非逐字）
- 位置：`task-9-report.md:1047-1053`（`docs/.../progress.md`）。
- 为什么是问题：本批次反复以"逐字归档"为口径，缩写路径让该段**不可逐字复现**。
- 建议：要么写全路径，要么明确标注"路径为可读性缩写，数字逐字"。

---

## 14. 对 R48 / R49 / R50 的复核结论

| 规则 | 复核结论 | 依据 |
|---|---|---|
| **R48**（根因诊断 MUST 缺一不可；两处破坏 MUST 各自有判据） | **成立，且本轮交付**：① 两处破坏**各自**有断言（`:626` / `:630`），我摘两次各自红在**该红的那条**上、阳性对照绿（§2.2/§2.3）；② 另有两条对副本树的变异自证（`:747`/`:765`）在交付树上绿。**但 R48 的标准未被贯彻到底**：`root.level` 这**第三处**接管宿主的机制既未修也未钉住（Minor-1，§1.3c）。 | §2、§1.3 |
| **R49**（"已提交 ≠ 已验收"） | **成立**：E501 的引入提交、交付树当时 `ruff` 会红、折行后才全过，三点均实测（§8.3/§9.1）。 | §4、§8.3 |
| **R50**（分诊表 MUST NOT 往表体插行） | **成立**：§4 分布 `14/15/18/4=51`（我独立机械重算逐字相符）、F-9.2 `:757` 的"分布不变"、§8.1 `:497-499` 的"抽查 20/51（`#` 列 1..51 连续）"三处**同时**会被插行推翻（§9.2）。 | §9.2 |

---

## 15. 复审者给出的最小修改建议（按性价比排序，各 ≤ 数行）

1. `env.py`：`level_before = root.level` + `finally: root.setLevel(level_before)`（Minor-1）；
2. `test_logging.py`：`created.append(root)` 提前到 `copytree` 之前（`root.mkdir()` 后），
   目录名改 `probe-aicore-logging-*`（Minor-2）；
3. `test_logging.py`：前提改为"本次调用确实跑过 `fileConfig`"的 delta 形态（Minor-3）；
4. `env.py:57-58`：补一个空行（Nit-2）；
5. `env.py:94-95`：把"原有在前"改成"原有在后/顺序不保证"（Nit-3）；
6. `progress.md`（`d4e9026`）：`§12 六项`→`五项`、标题补 `c89184c`、14/15 计数注明会话相关（Minor-4 / Nit-4 / Nit-5）。

以上 1~3 均为**判据/隔离**面的收口，不触碰任何生产语义；**均不阻断合并**。
