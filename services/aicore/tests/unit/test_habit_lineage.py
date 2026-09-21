"""习惯计算的 `modelMeta` **不写** `ai_task`（`tasks.md` 5.7 的验收句，Task 8 第三格）。

## 验收句逐字（`openspec/changes/implement-aicore-service/tasks.md:75`）

> 实现模型与 Prompt 血缘留痕（`ai_task.model_meta` 记录通道 / 供应商 / `modelVersion` /
> `promptVersion` / 阈值快照，并随任务查询返回；**与习惯计算的 `modelMeta` 区分**——
> 后者记算法版本 / 窗口天数 / 最小样本量 / 阈值快照，**不写 `ai_task``）；验证：…、
> **习惯计算血缘不写 `ai_task` 的断言通过**、…

## 两个 `modelMeta` 是**两个不同的东西**（名字像，落点完全不同）

| | 任务血缘（Task 8 本体的那一半） | 习惯计算血缘（本模块钉的那一半） |
|---|---|---|
| 落点 | `ai_task.model_meta`（**库列**） | 习惯计算回执的 `modelMeta`（**响应字段**） |
| 契约 | `er.md` §6.1 L331 的五键 | `openapi.yaml:1629-1632`（`additionalProperties: true`） |
| 记什么 | 通道 / 供应商 / 版本号 / 阈值快照 | 算法版本 / 窗口天数 / 最小样本量 |
| 谁存储 | 本服务（任务表） | **PROFILE**（`profile_habit` / `profile_habit_factor`） |

后者的"不落库"不是实现细节，而是**架构裁定**（`design.md` D10 / 边界基准 v2.0 §4.16-C16 /
`er.md` §5.3 L160「习惯权重计算通道 = 无状态（非本服务存储）」）：
AICORE 是**无状态计算器**，习惯数据的四权、个保法、PIA 义务都在 PROFILE；
放 AICORE 会产生**两份真相**，用户点「删除画像」时残留即破功。
`tasks.md:151`（10.9）把同一件事写成另一条验收句：「断言本服务**未建立任何用户长期记忆表**」。

## 本模块钉的两件**可判定**的事

1. **运行时**：一次习惯计算（含其路由层）期间，**一条打在任何 `ai_task_YYYYMM` 上的语句
   都没有发生**——用挂在 `before_cursor_execute` 上的 SQL 记录器证明"没发生"，
   并且**另有两条**证明这个记录器真的看得见 `ai_task`（否则"没记到"可能只是尺子没刻度，
   那是本组已抓出多次的恒真假绿）；
2. **静态**：`service/habit` 包里**没有一条通往 `ai_task` 的路径**——既不 import
   `aicore.repository.*` 的仓储 / 模型入口，也不出现 `ai_task` 这个物理表名的字符串字面量。

## 已知边界（如实登记，MUST NOT 被读成"习惯计算已经被验过了"）

- **`service/habit/engine.py` 与 `api/habit.py` 在 M1 当前阶段是单行 docstring 空壳**
  （`tasks.md` 第 10 组未开工）。故第 1 条钉的是**当前时点**的性质。第 10 组落地后
  同一条判据自动变强（那时计算会真的跑起来），但本模块 MUST NOT 声称"习惯计算端到端已验证"；
- 第 2 条是**静态**的：它拦得住 import 路径与字面量表名，而在**运行期动态拼出来**的表名
  （如 `text("insert into " + "ai_task" + "_202607")`——本静态判据看不见它，因为
  `"ai_task"` 与 `"_202607"` 是两个常量）只能由第 1 条在运行时盖住。两条方向互补，
  任一条单独都不完整。
"""

from __future__ import annotations

import ast
import importlib
from pathlib import Path
from typing import Any

import pytest
from sqlalchemy import event, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

PROJECT_ROOT = Path(__file__).resolve().parents[2]
SRC = PROJECT_ROOT / "src" / "aicore"

#: 习惯计算的落点（`design.md:139` 的 `habit/{engine,decay,evidence}.py` + 包入口）。
HABIT_PACKAGE = SRC / "service" / "habit"

#: 本服务**唯一**的任务表（物理名 = 逻辑名 + `_YYYYMM`）。血缘写它，习惯计算 MUST NOT 碰它。
TASK_TABLE_PREFIX = "ai_task"

#: 习惯包里 MUST NOT 出现的仓储 / 模型入口（import 形态的判据）。
FORBIDDEN_HABIT_IMPORTS: frozenset[str] = frozenset(
    {
        "aicore.repository",
        "aicore.repository.base",
        "aicore.repository.models",
        "aicore.repository.session",
        "aicore.repository.task_repo",
    }
)

#: 习惯包在本阶段**已知存在**的文件（非空下限，见 `test_the_habit_package_scan_is_not_empty`）。
EXPECTED_HABIT_FILES: frozenset[str] = frozenset({"__init__.py", "engine.py"})


# ---------------------------------------------------------------------------
# 工具
# ---------------------------------------------------------------------------


def _habit_files() -> list[Path]:
    """习惯包下的 `.py` 文件（调用方各自断言非空下限）。"""
    return sorted(HABIT_PACKAGE.glob("*.py"))


def _scan_names(statement: str) -> bool:
    """语句是否打在任务表上（物理名 `ai_task_YYYYMM` 或逻辑名 `ai_task`）。"""
    return TASK_TABLE_PREFIX in statement


def _habit_source_was_implemented() -> bool:
    """习惯接口是否已经落地（第 10 组接上之后**必须**改本模块的驱动方式）。"""
    source = (SRC / "api" / "habit.py").read_text(encoding="utf-8")
    return "@router" in source or "summarize" in source.split('"""')[-1]


# ---------------------------------------------------------------------------
# ① 运行时：一次习惯计算期间，`ai_task` 上一条语句都没有
# ---------------------------------------------------------------------------


def test_the_sql_recorder_sees_an_ai_task_write(sandbox_engine: Engine) -> None:
    """**记录器的判别力自证**：一次**故意的** `ai_task` 写入 MUST 被记到。

    下一条用例的判据是"一条都没记到"。而"没记到"有两种成因：① 真的没有写入；
    ② **记录器压根没接上**（事件名写错、挂在别的引擎上）。两者在断言层面长得一模一样。

    故这一条用一次故意的插入把 ② 排掉：**先证明尺子有刻度**，再用它去量"零写入"。
    这与本组（Task 7/8）反复抓出的"恒真假绿"是同一取向。
    """
    recorded: list[str] = []

    def _record(
        conn: Any, cursor: Any, statement: str, parameters: Any, context: Any, executemany: bool
    ) -> None:
        if _scan_names(statement):
            recorded.append(statement)

    event.listen(sandbox_engine, "before_cursor_execute", _record)
    try:
        with sandbox_engine.begin() as conn:
            conn.execute(
                text(
                    "insert into ai_task_202607 "
                    "(task_id, account_id, input_json, type, status, progress, "
                    " model_meta, is_eval_sample, created_at) values ("
                    ":task_id, 'acc_habit_probe', '{}', 'OCR', 'PROCESSING', 0, NULL, 0, "
                    "'2026-07-15 10:00:00.000000')"
                ),
                {"task_id": "task_202607" + "b" * 21},
            )
    finally:
        event.remove(sandbox_engine, "before_cursor_execute", _record)

    assert recorded, (
        "记录器没有看见那次故意的 `ai_task` 插入——尺子没有刻度，"
        "下一条「一条都没记到」的断言因此毫无意义（恒真假绿）"
    )
    assert recorded[0].lstrip().lower().startswith("insert"), (
        f"记到的不是那次插入：{recorded[0][:120]!r}"
    )


def test_the_recorder_ignores_a_non_task_table_when_asked(
    sandbox_engine: Engine,
) -> None:
    """**反向对照**：记录器**不是**"记下所有语句"，它按表名收口（判据才有"只盯任务表"的语义）。

    与上一条合起来构成一对：一次该记的（`ai_task`）记到了、一次不该记的没有记到。
    缺了反向对照，"记录器是不是把所有语句都记下来"这件事无从分辨——而若它真有那么宽，
    下一条"零记录"就会变成"整个请求一条 SQL 都没发"的同义词，判据的含义完全不同。
    """
    recorded: list[str] = []

    def _record(
        conn: Any, cursor: Any, statement: str, parameters: Any, context: Any, executemany: bool
    ) -> None:
        if _scan_names(statement):
            recorded.append(statement)

    event.listen(sandbox_engine, "before_cursor_execute", _record)
    try:
        with Session(sandbox_engine) as session:
            session.execute(text("select 1")).one()
    finally:
        event.remove(sandbox_engine, "before_cursor_execute", _record)

    assert recorded == [], f"记录器把非任务表的语句也记下来了：{recorded}"


def test_habit_summarize_lineage_is_not_written_to_ai_task(api_client: Any) -> None:
    """**验收句的落点**：一次习惯计算（含其路由层）期间，`ai_task` 上一条语句都没有。

    ## 前提（本阶段必须成立，否则本用例的驱动方式要改）

    习惯计算接口属**第 10 组**（`tasks.md:141-155`），M1 当前阶段 `api/habit.py` 是单行
    docstring 空壳。故本用例先断言这个前提，再对**路由层**与**计算层**各跑一次零写入观测：
    这样今天它证明的是**装配形态**（习惯计算这一侧没有任何通往任务表的写路径被接上），
    第 10 组落地后同一段驱动会真的走过新实现，断言自动变强。

    MUST NOT 为了让本用例"更有说服力"而给 `engine.py` 补一个实现——那是第 10 组的范围，
    越界改它属于伪造交付（本组报告须如实登记这一条边界）。
    """
    assert not _habit_source_was_implemented(), (
        "习惯接口已经不是空壳了（第 10 组已落地）：本用例的驱动方式必须改成"
        "「对真路由发一次真请求」，MUST NOT 继续用「路由为空 + 只 import 模块」这种弱驱动"
        "——否则它会以『什么都没跑』的形态一直绿下去"
    )

    engine: Engine = api_client.app.state.engine_factory._engine
    recorded = _drive_habit_side_and_record(engine, api_client)
    assert recorded == [], (
        f"一次习惯计算（含其路由层）期间，`ai_task` 上发生了 {len(recorded)} 条语句："
        f"{[s[:80] for s in recorded]}——裁定 D10 / 验收句逐字要求习惯计算的 `modelMeta`"
        f"（算法版本 / 窗口天数 / 最小样本量）**不写 `ai_task`**（tasks.md:75）"
    )


def _drive_habit_side_and_record(engine: Engine, api_client: Any) -> list[str]:
    """跑一次"习惯计算那一侧"的全部可调用面，返回期间打在 `ai_task` 上的语句。

    ## 覆盖面（以及为什么是这个形状）

    当前阶段习惯计算可调用的面只有两处，都在记录器开启期间被驱动：

    1. **路由层**：`api/habit.py` 的全部路由各打一遍（空壳阶段 0 条；第 10 组一接上就自动生效）；
    2. **计算层**：`service/habit` 包与其 `engine` 子模块各 import 一次（模块级语句是
       「import 时就发生的事」——一条模块级的 `TaskRepo().update_model_meta(...)` 会被这里抓到）。

    刻意**不构造 `Session` 去"调计算函数"**：`service/habit/__init__.py` 的模块 docstring
    逐字是「习惯计算纯函数包（**无 IO、无写库路径**）」，它今天不接受也不该接受会话。
    若第 10 组的实现需要会话，本函数的驱动方式要跟着改——**那正是"接口变了"该有的信号**，
    MUST NOT 用 `inspect` 猜参数把它糊过去（猜出来的调用等于没测）。

    ## 为什么最后要发一条真 SQL

    记录器挂在 `Engine` 上，只有引擎真的被用过才有事件。若整段驱动一次库访问都没有，
    "零记录"就可能只是"引擎没被碰过"——那是另一种恒真假绿。故末尾用一条**自己的读语句**
    证明这一次观测确实连着库（它不参与判据：`select 1` 不含表名，`_scan_names` 为假）。
    """
    recorded: list[str] = []

    def _record(
        conn: Any, cursor: Any, statement: str, parameters: Any, context: Any, executemany: bool
    ) -> None:
        if _scan_names(statement):
            recorded.append(statement)

    event.listen(engine, "before_cursor_execute", _record)
    try:
        for route in api_client.app.routes:
            path = getattr(route, "path", "")
            if "habit" not in path:
                continue
            api_client.post(
                path, json={}, headers={"X-Internal-Token": "test_internal_token"}
            )

        for module_name in ("aicore.service.habit", "aicore.service.habit.engine"):
            importlib.import_module(module_name)

        with Session(engine) as session:
            session.execute(text("select 1")).one()
    finally:
        event.remove(engine, "before_cursor_execute", _record)

    return recorded


# ---------------------------------------------------------------------------
# ② 静态：习惯包里没有一条通往 `ai_task` 的路径
# ---------------------------------------------------------------------------


def test_the_habit_package_never_imports_a_task_repository() -> None:
    """`service/habit` 包 MUST NOT import 任何任务仓储 / 模型入口（静态，AST 口径）。

    ## 为什么静态这一条不能省（运行时那条盖不住它）

    运行时那条只覆盖"**这一次跑到了**的代码"。习惯包今天是空壳，第 10 组会往里加函数——
    一个新函数里的 `TaskRepo().update_model_meta(...)` 在"没人调它"时运行时看不见，
    但它在源码里就是一条通往 `ai_task` 的路径（下一个人会以为那是既定设计）。
    静态判据把这条路径在**写下来的那一刻**就拦住。

    AST 而不是正则：正则会把注释与 docstring 里提到的 `aicore.repository.models` 也算成
    违规（本模块自己的 docstring 就提过），判据于是变成"谁写了注释谁违规"。
    AST 只看真的 import 语句。
    """
    violations: list[str] = []
    for path in _habit_files():
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom):
                names = [node.module or ""]
            else:
                names = []
            for name in names:
                if _is_task_repository_module(name):
                    violations.append(f"{path.name}:{node.lineno} 导入了 {name!r}")

    assert violations == [], (
        f"习惯计算包出现了通往任务表的 import 路径：{violations}——"
        f"`tasks.md:75` 的验收句要求习惯计算血缘（算法版本 / 窗口天数 / 最小样本量）"
        f"**不写 `ai_task`**；`er.md` §5.3 L160 把该通道定为「无状态（非本服务存储）」，"
        f"权威存储归 PROFILE（design.md D10 / 边界基准 v2.0 §4.16-C16）"
    )


def _is_task_repository_module(module: str) -> bool:
    """`module` 是否落在被禁的仓储 / 模型入口上（**判据本体**，自证喂的也是它）。"""
    if module in FORBIDDEN_HABIT_IMPORTS:
        return True
    return module.startswith(tuple(f"{entry}." for entry in FORBIDDEN_HABIT_IMPORTS))


def test_no_habit_module_mentions_the_task_table_literal() -> None:
    """习惯包里 MUST NOT 出现 `ai_task` 这个表名的**字符串字面量**（含 `text()` 里的裸 SQL）。

    补上 import 那条盖不住的形态：**不 import 任何仓储、直接手写 SQL**。
    `repository/base.py` 的 R1/R6 已经从分层上堵了仓储入口，但
    `session.execute(text("update ai_task_202607 set model_meta = …"))` 这样一行
    既不需要 import 仓储、也能绕开所有分层契约——只有"表名字面量"这一层看得见它。

    **只扫字符串字面量**（不扫注释与 docstring）：注释里提到本表名是合法的说明，
    MUST NOT 让"谁写了注释谁违规"。docstring 由 `_docstring_nodes` 排除。
    """
    offenders: list[str] = []
    for path in _habit_files():
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        docstrings = _docstring_nodes(tree)
        for node in ast.walk(tree):
            if not isinstance(node, ast.Constant) or not isinstance(node.value, str):
                continue
            if node in docstrings:
                continue
            if TASK_TABLE_PREFIX in node.value:
                offenders.append(f"{path.name}:{node.lineno} 字面量里出现 {TASK_TABLE_PREFIX}")

    assert offenders == [], (
        f"习惯包里出现了任务表名的字符串字面量：{offenders}——"
        f"那是一条不经过任何仓储的裸 SQL 写路径（import 判据看不见它）"
    )


def _docstring_nodes(tree: ast.Module) -> set[int]:
    """模块 / 类 / 函数体第一条语句若是字符串常量，返回它的 `id()` 集合。

    用 `id()` 而不是"遍历时比较 `body[0] is node`"：后者每一层都要回看整棵树，
    且对**函数** docstring 会漏（`ast.walk` 到的 `FunctionDef` 也要参与判断）。
    """
    found: set[int] = set()
    for node in ast.walk(tree):
        body = getattr(node, "body", None)
        if not isinstance(body, list) or not body:
            continue
        first = body[0]
        if (
            isinstance(first, ast.Expr)
            and isinstance(first.value, ast.Constant)
            and isinstance(first.value.value, str)
        ):
            found.add(id(first.value))
    return found


# ---------------------------------------------------------------------------
# ③ 两条静态判据的判别力自证 + 扫描范围下限
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("entry", sorted(FORBIDDEN_HABIT_IMPORTS))
def test_the_static_guard_actually_rejects_that_import(entry: str) -> None:
    """**静态守卫的判别力自证（参数化，逐入口一格）**：`from <entry> import …` ⇒ 必判违规。

    没有这一条，上面那条"违规清单为空"的断言可能是**恒真**的（比较写错、AST 遍历漏掉
    `ImportFrom`、常量表被清空）。故这里把**同一份判据本体** `_is_task_repository_module`
    在一个假源码上跑一遍，逐入口验证它真的拦得住。

    **一处如实登记的边界**：本用例复用的是**判据本体那个函数**，不是上面那条用例的
    文件遍历逻辑（那条读真实文件系统）。故"文件遍历坏了"只由下面的非空下限 + 上面那条
    对真实源码的正确性兜住，本用例不覆盖它。
    """
    fake = ast.parse(f"from {entry} import thing\n", filename="<fake>")
    node = fake.body[0]
    assert isinstance(node, ast.ImportFrom), "假源码没有解析成 ImportFrom，本用例前提不成立"
    module = node.module or ""
    assert _is_task_repository_module(module), (
        f"`from {entry} import …` 没有被判成违规入口——静态守卫对这一个入口是瞎的"
    )


def test_the_static_guard_allows_a_legitimate_import() -> None:
    """**阳性对照**：合法 import（如 `from collections.abc import Mapping`）MUST NOT 被判违规。

    缺了它，`_is_task_repository_module` 一旦写成 `return True`（或前缀比较写成恒真），
    上面那条参数化自证照样全绿，而真实判据会变成"谁 import 谁都违规"。
    """
    assert not _is_task_repository_module("collections.abc")
    assert not _is_task_repository_module("aicore.service.habit.engine")
    assert not _is_task_repository_module("sqlalchemy.orm")


def test_the_habit_package_scan_is_not_empty() -> None:
    """扫描范围**非空下限**：习惯包今天至少有 `__init__.py` 与 `engine.py`。

    与 `tests/structural/test_source_guards.py::MIN_SCANNED_FILES` 同一条取向：
    路径写错 / 包被搬走时，上面两条静态判据会静默收集到 0 个文件而全绿。
    """
    files = {path.name for path in _habit_files()}
    assert files >= EXPECTED_HABIT_FILES, (
        f"习惯包的文件集合是 {sorted(files)}，期望至少含 {sorted(EXPECTED_HABIT_FILES)}"
        f"（design.md:139 的落点）——扫描范围塌了的话上面两条静态判据没有意义"
    )
