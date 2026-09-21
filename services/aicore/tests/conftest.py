"""全局测试夹具。

约定：测试内 MUST NOT 出现任意 sleep；等待一律走轮询断言或注入的时钟。
"""

from __future__ import annotations

import inspect
import os
import socket
import uuid
from collections.abc import AsyncIterator, Iterator
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import TYPE_CHECKING, Any

import pytest
from dotenv import dotenv_values
from fastapi import FastAPI
from sqlalchemy import text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session

from tests.support.db_sandbox import build_sqlite_engine

# ---------------------------------------------------------------------------
# 测试环境变量注入（Task 2.1 起必需）
#
# 为什么：`Settings` 的必填项**刻意不给默认值**（默认值会把配置错误隐藏到运行时），
# 没有可用配置时 `Settings()` 直接抛 ValidationError。CI 与全新 checkout 都没有
# `services/aicore/.env`，本地开发者则可能有且内容各不相同——若依赖 `.env`，
# 测试会随环境漂移、甚至在收集阶段就失败。故这里注入一组 test_* 占位值，
# 让**注入的环境变量**成为测试的唯一配置来源：进程环境在 pydantic-settings 中
# 优先于 `.env` 文件，本地即使存在 `.env` 也以这里为准。
#
# 位置约束（MUST）：本块必须在任何 `aicore` 导入之前。pytest 先导入 conftest、
# 后导入测试模块，而测试模块经 `aicore.main` 触发配置读取；本块一旦下移到文件尾部，
# 注入就等于没发生。下面的 `from aicore.main import create_app` 因此带 E402 豁免。
#
# 用 `setdefault` 而非赋值：真实环境（CI 指向真实 MySQL 等）仍可覆盖，
# 注入只兜「本机什么都没配」这一种情况。
#
# 值一律是 test_* 占位符，MUST NOT 出现真实凭据。
# ---------------------------------------------------------------------------
_TEST_ENV_DEFAULTS: dict[str, str] = {
    "AICORE_ENV": "test",
    "AICORE_MYSQL_HOST": "127.0.0.1",
    "AICORE_MYSQL_USER": "test_user",
    "AICORE_MYSQL_PASSWORD": "test_password",
    "AICORE_MYSQL_DATABASE": "aicore_test",
    # 连接池两项是 Task 3.4 起的**必填**字段（容量是部署决策，刻意不给默认值）：
    # 不注入的话，任何「清空 AICORE_* 再构造 Settings」的用例都会变成缺必填项而报错。
    "AICORE_MYSQL_POOL_SIZE": "5",
    "AICORE_MYSQL_MAX_OVERFLOW": "10",
    # 只读地址可空，但这里**注入一个具体地址**：让「有独立从库」这条分支成为默认环境，
    # 用例只在需要时显式传 `mysql_readonly_host=None` 去覆盖「回落主库」那条分支。
    # 注入值与主库同址（本机只有一个实例），但配置上是分开的两个地址——这正是
    # read_target_is_primary 要表达的区别：它看的是「配没配」，不是「地址是否相同」。
    "AICORE_MYSQL_READONLY_HOST": "127.0.0.1",
    "AICORE_MYSQL_READONLY_PORT": "3306",
    "AICORE_REDIS_HOST": "127.0.0.1",
    "AICORE_PROVIDER": "mock",
    "AICORE_INTERNAL_TOKEN": "test_internal_token",
    "AICORE_DAILY_QUOTA_PER_ACCOUNT": "1000",
    "AICORE_DAILY_BUDGET_TOTAL": "100000",
}

for _key, _value in _TEST_ENV_DEFAULTS.items():
    os.environ.setdefault(_key, _value)

# ---------------------------------------------------------------------------
# 真实 MySQL 的集成测试**专用的另一组环境变量**（Task 3.1 FIX-5 起必需）
#
# 两个问题要同时解决，故前缀既不能复用也不能"看起来像"应用配置：
#
# ① **不能复用 `AICORE_MYSQL_*`**：上面那块注入在 CI 与全新 checkout 里**必然生效**，
#    于是集成测试读 `AICORE_MYSQL_USER` 只会拿到 `test_user`，连库失败 → 走 `pytest.skip`
#    → **整条"真实库结构"门禁静默失效**。实测现场（skip 原因把它点破了）：
#        SKIPPED ... 需要真实 MySQL ... (1045, "Access denied for user 'test_user'@'localhost'")
#
# ② **更不能叫 `AICORE_TEST_MYSQL_*`**：`core/config.py` 的 `_UnknownEnvVarSource` 会
#    **拒绝任何未声明的 `AICORE_*` 变量**（Task 2.1 的防线，本身完全正确）。用它做集成测试
#    变量名会让每次应用启动都撞上"Extra inputs are not permitted" → `ConfigRejected`。
#    实测：全量套件 35 failed / 63 errors，阻断项正是这 5 个变量名。
#    **那不是防线太严，是命名侵入了应用配置的命名空间。**
#
# 故用**完全独立的前缀** `DSH_IT_MYSQL_*`（DSH integration-test）：既绕开应用配置命名空间，
# 又从名字上表明"这不是应用配置"。
#
# **口令不入库（安全红线）**：`DSH_IT_MYSQL_PASSWORD` MUST NOT 在本文件里给默认值——
# 那等于把凭据写进版本库。改为：
#   ① 显式设了 `DSH_IT_MYSQL_PASSWORD` 就用它；
#   ② 否则回落到 `AICORE_MYSQL_PASSWORD`（本机开发凭据只存在于**已被 gitignore 的 `.env`**）；
#   ③ 两者都没有 → 留空，集成用例的连通性探测会**显式 skip** 并说明缺哪个变量。
# 只回落到"口令"一项而不整体复用 `AICORE_MYSQL_*`：host/user/database 仍取演练库的专用缺省值，
# 否则又会退回上面①那个"假凭据导致假 skip"的坑。
# ---------------------------------------------------------------------------
_INTEGRATION_ENV_DEFAULTS: dict[str, str] = {
    "DSH_IT_MYSQL_HOST": "127.0.0.1",
    "DSH_IT_MYSQL_PORT": "3306",
    "DSH_IT_MYSQL_USER": "aicore_dev",
    "DSH_IT_MYSQL_DATABASE": "aicore_test",
}

for _key, _value in _INTEGRATION_ENV_DEFAULTS.items():
    os.environ.setdefault(_key, _value)

# 口令只认两个来源，**MUST NOT 有硬编码默认值**（那是把凭据写进版本库；commit-check 清单 B 红线）：
#   ① 环境里显式设了 `DSH_IT_MYSQL_PASSWORD`；
#   ② 否则读 **`.env` 文件本身**（本机开发凭据只存在于该文件，它已被 gitignore）。
#
# **为什么是"读文件"而不是 `os.environ["AICORE_MYSQL_PASSWORD"]`**（这里踩过一次，记录现场）：
# 本文件顶层那块 `_TEST_ENV_DEFAULTS` 已经把 `AICORE_MYSQL_PASSWORD=test_password` 注入了进程环境，
# 而 pydantic / os.environ **环境变量优先于 `.env`** —— 于是从环境读永远只能拿到 13 字符的
# `test_password`，连库被拒 1045，用例走 skip。实测两边的长度差异：
#     文件里那一行 = 15 字符（真实开发口令）
#     进程环境里 AICORE_MYSQL_PASSWORD = 13 字符（test_password 占位值）
# **本注释刻意不写口令原文**：凭据扫描器不区分"代码里的凭据"与"注释里的取证记录"，
# 写原文会被自己的门禁拦下（实测确实被拦）。
# 故这里用 `dotenv_values()` 直读文件（它**不合并**进程环境），绕开那个优先级陷阱。
if not os.environ.get("DSH_IT_MYSQL_PASSWORD"):
    _env_file = Path(__file__).resolve().parents[1] / ".env"
    if _env_file.is_file():
        _file_password = dotenv_values(_env_file).get("AICORE_MYSQL_PASSWORD")
        if _file_password:
            os.environ["DSH_IT_MYSQL_PASSWORD"] = _file_password

# 都取不到时保持为空：各集成用例自己的连通性探测会 skip 并说明缺哪个变量（不静默通过）。

# ---------------------------------------------------------------------------
# 真实 Redis 的集成测试**专用变量**（Task 4.7）
#
# 与上面 `DSH_IT_MYSQL_*` **完全同形、同一理由**（那段注释里的两个坑对 Redis 一字不差）：
# ① 不能复用 `AICORE_REDIS_*`——本文件顶部已把 `AICORE_REDIS_HOST` 注入成 `127.0.0.1`
#    占位值，集成用例读它只会拿到那个占位值，连不上就 `pytest.skip`，
#    于是「真实 Redis 上的租约语义」这道门禁**静默失效**；
# ② 不能叫 `AICORE_TEST_REDIS_*`——`core/config.py` 的 `_UnknownEnvVarSource` 会拒绝任何
#    未声明的 `AICORE_*` 变量（Task 2.1 的防线），用它会让每次应用启动都撞
#    "Extra inputs are not permitted" → `ConfigRejected`。
#
# **Redis 没有口令**（本机演练实例），故这里不需要 MySQL 那套 `.env` 回填逻辑；
# 若将来 CI 上的 Redis 要密码，届时按同一形状加 `DSH_IT_REDIS_PASSWORD`（**不给默认值**）。
# ---------------------------------------------------------------------------
_INTEGRATION_REDIS_DEFAULTS: dict[str, str] = {
    "DSH_IT_REDIS_HOST": "127.0.0.1",
    "DSH_IT_REDIS_PORT": "6379",
    "DSH_IT_REDIS_DB": "0",
}

for _key, _value in _INTEGRATION_REDIS_DEFAULTS.items():
    os.environ.setdefault(_key, _value)

# 必须在上面注入之后导入：pytest 导入本模块时即完成注入，测试模块随后才 import aicore。
from aicore.core.errors import AiCoreError  # noqa: E402
from aicore.core.lease import InMemoryLockStore  # noqa: E402
from aicore.core.task_runner import ClaimedTask, RunnerConfig, TaskRunner  # noqa: E402
from aicore.main import create_app  # noqa: E402
from aicore.repository.task_lease_store import SqlTaskLeaseStore  # noqa: E402
from aicore.service.task.registry import REGISTRY  # noqa: E402

if TYPE_CHECKING:
    from fastapi.testclient import TestClient


@pytest.fixture(scope="session")
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture
def app() -> FastAPI:
    return create_app()


@pytest.fixture
def client(app: FastAPI) -> Iterator[TestClient]:
    # TestClient 的导入**必须延后到夹具内部**：它在导入时会触发 starlette 的
    # StarletteDeprecationWarning（httpx/httpx2 迁移提示），而 pytest 应用
    # filterwarnings 的时机在 conftest 导入之后——在模块顶层导入会让该警告绕过过滤器。
    from fastapi.testclient import TestClient

    # 用 with 语句进入上下文，才会真正触发 lifespan（启动钩子）；直接构造不会触发。
    with TestClient(app) as c:
        yield c


# ---------------------------------------------------------------------------
# 会话级「零 socket 建连」守卫（控制者新增，P 阶段评审 B3 的修复）
#
# ## 它补的是哪个洞
#
# 原守卫装在 `tests/unit/test_provider_mock.py` 里（autouse，文件级）。评审用变异测试
# 证明：往 `src/aicore/provider/mock.py` 注入一次真实的 `socket.connect(("192.0.2.1", 9))` 后，
# **mock / real / selector 三个套件 48+51+35 全绿**——因为守卫只在 mock 那个文件里生效，
# 而 `mock.py` 在别的套件运行时**没有任何守卫在听**。
# 「某实现无网络依赖」是**实现的性质**，不是「某一个测试文件的性质」，
# 故守卫的必要作用域是**整个测试会话**，不是单个文件。
#
# ## 为什么必须按调用栈归因，而不是「一律拦下 connect」
#
# Windows 上 `asyncio.new_event_loop()` 会真的发起**一次回环 connect**
# （ProactorEventLoop 的 self-pipe：`_make_self_pipe` → `socketpair` →
# `_fallback_socketpair` → `csock.connect(("127.0.0.1", <随机端口>))`）。
# 控制者实测：`new_event_loop` 期间恰好 1 次 connect。
# pytest-asyncio 在**夹具阶段**就建循环，早于测试体，故「一律拦下」会让全部 async 用例 ERROR。
#
# ## 判据：目标地址 + 调用栈，**两者都要看**（控制者实测后定稿）
#
# 只看调用栈会误判：Windows 上 `asyncio.new_event_loop()` 会真的发起一次回环 connect
# （ProactorEventLoop 的 self-pipe：`_make_self_pipe` → `socketpair` →
# `_fallback_socketpair` → `csock.connect(("127.0.0.1", <随机端口>))`）。
# 控制者实测：`new_event_loop` 期间恰好 1 次 connect，目标是回环。
# 而**归因到帧**时，这次 connect 的最内层「本项目帧」可能落在测试自己的守卫上
# （`test_provider_real.py` 的 `_SocketGuard.connect` 就是一个项目帧）——
# 于是纯栈判据会把它误判成违规。实测证据：会话级守卫上线的第一次全量跑，
# 在 `test_health_stays_bare_and_still_echoes_trace_id` 的 teardown 报出
# **32 次违规，栈全部指向 `test_provider_real.py:269:connect`**（即守卫自己的转发帧）。
#
# 故判据取**合取**：
#   ① 目标**不是**环回 → 才可能是问题（回环流量既出不了本机，也产生不了计费调用）；
#   ② 栈里**出现过**本项目帧 → 才归咎于我们（纯 stdlib 发起的对外连接不是本层的责任）。
# 这条与 `test_provider_real.py` 的 `_SocketGuard` 口径一致（它按目标地址放行环回），
# 但更严一档：它放行一切环回，本守卫在「非环回 + 项目帧」时才判违规。
#
# ## 能力边界（如实登记，MUST NOT 被当作"已验证清白"）
#
# - 环回地址一律放行，故**抓不到**「本机另一个服务被误连」（如误连本机 Redis）——
#   那属于集成测试的正确性问题，不是本守卫的目标；
# - 抓不到「栈内既无本项目帧、也无 stdlib socket 帧」的连接（例如某个 C 扩展直接发起）。
# 后一条缺口在本项目被 `tests/structural/test_source_guards.py` 的规则 5 补上：
# 非 `provider/` 的文件**不得 import** `httpx`/`requests`/`aiohttp`。
# 两条守卫方向互补：项目代码要么在 `provider/` 内（栈内必有项目帧 → 被抓），
# 要么根本不 import 网络库（源码级拦住）。
#
# ### ⚠ 第三条边界：**asyncio 的非环回建连对本守卫不可见**（A6，独立评审实测）
#
# 本守卫 patch 的是 `socket.socket.connect`，而 Windows 上 `ProactorEventLoop` 的
# `create_connection` / `open_connection` 走的是 **C 层 `ConnectEx`**——**根本不经过**
# 被 patch 的那个方法。评审在真机上实测：
#
# ```
# event loop policy: _WindowsProactorEventLoopPolicy
# [A] 异步非环回建连 asyncio.open_connection('192.0.2.1', 9) -> TimeoutError
#     违规记录数 = 0        ← 看不见
# [B] 同步非环回建连 socket.connect('192.0.2.1', 9)          -> TimeoutError
#     违规记录数 = 1        ← 看得见（对照组）
# ```
#
# **这条比上面登记的两条更容易被误信**：项目代码里所有出向调用都是 `async` 的
# （`provider/` 的通道实现、将来任何 `httpx.AsyncClient` 调用），它们**恰好全在这条盲区里**。
# 故本守卫今天能给的保证**比它的名字弱**：它实际覆盖的是**同步**建连路径，
# 异步路径的"无外部模型调用"目前**只**由源码级规则 5（非 `provider/` 不得 import
# `httpx`/`requests`/`aiohttp`）兜住——那条是静态的，看不见"动态拼出来的 URL"之类。
#
# **控制者裁定（Task 4.7 修复轮 A6）**：本轮只**如实登记**这条边界，不要求真修
# （真修要 patch `loop.create_connection` 或挂审计钩子，且必须可判定）。
# 登记它的价值在于：后来者不会因为"守卫是绿的"就以为异步路径已经被证明清白。
# ---------------------------------------------------------------------------

_GUARD_SRC_DIR = Path(__file__).resolve().parents[1] / "src"
_GUARD_PROJECT_TOKENS = (str(_GUARD_SRC_DIR), str(Path(__file__).resolve().parent))


def _guard_is_loopback(address: object) -> bool:
    """目标是否落在环回地址上（self-pipe 与本地测试服务都走这里）。"""
    if not isinstance(address, tuple) or not address:
        return False
    host = str(address[0])
    return host.startswith("127.") or host in {"::1", "localhost", "0.0.0.0", "::"}


def _guard_has_project_frame() -> tuple[bool, tuple[str, ...]]:
    """栈里是否出现过本项目自己的帧（`tests/` 或 `src/aicore/`）。"""
    for frame in inspect.stack()[2:]:
        if any(token in frame.filename for token in _GUARD_PROJECT_TOKENS):
            return True, (f"{Path(frame.filename).name}:{frame.lineno}:{frame.function}",)
    return False, ()


#: 会话级违规账本。**跨文件累积**，故某实现被某个套件触发的问题会被记下来，
#: 而不是随该文件结束一起消失。
_SOCKET_VIOLATIONS: list[tuple[str, tuple[str, ...]]] = []


@pytest.fixture(scope="session", autouse=True)
def _session_socket_guard() -> Iterator[None]:
    """整个测试会话内，**本项目代码 MUST NOT 向环回之外发起 socket 建连**。

    建连一律**透传给真实实现**（不做「拦截即抛错」）：被记录的是事实，
    而不是被截断的行为——于是「有没有发生」与「谁发起的」成为两件可分别复核的事。
    """
    global _SOCKET_VIOLATIONS
    _SOCKET_VIOLATIONS = []
    real_connect = socket.socket.connect

    def _guard_spy(self: socket.socket, address: object) -> object:
        if not _guard_is_loopback(address):
            has_project_frame, frames = _guard_has_project_frame()
            if has_project_frame:
                _SOCKET_VIOLATIONS.append((str(address), frames))
        return real_connect(self, address)

    socket.socket.connect = _guard_spy  # type: ignore[method-assign]
    try:
        yield
    finally:
        socket.socket.connect = real_connect  # type: ignore[method-assign]

    assert _SOCKET_VIOLATIONS == [], (
        f"本项目代码在测试期间向环回之外发起了 {len(_SOCKET_VIOLATIONS)} 次 socket 建连"
        f"（provider 层要求全程无网络依赖）：\n"
        + "\n".join(f"  目标={target} 栈={frames}" for target, frames in _SOCKET_VIOLATIONS)
    )


@pytest.fixture(scope="session")
def socket_violations() -> list[tuple[str, tuple[str, ...]]]:
    """交出会话级违规账本，供「判别力自证」用例自己控制推进节奏。"""
    return _SOCKET_VIOLATIONS


# ---------------------------------------------------------------------------
# 经真组合根 + sqlite 沙盒的 API 夹具（Task 4.5 T1，控制者提供）
#
# ## 它解决什么
#
# `POST /aicore/ocr` 与 `GET /aicore/tasks/{taskId}` 是本服务**第一批需要数据库的真实路由**。
# 测它们要三件事同时成立：
#   ① 经**真组合根**（`create_app()` + 真 lifespan），否则又会绕开装配环节
#      —— L2（`app.state.settings` 未装配）正是靠"桩请求"躲过了一整轮；
#   ② 有**可写的库**，且要能验「写后立即读」；
#   ③ 不依赖外部 MySQL（默认段必须离线可跑，见 `design.md:282` 的离线保证）。
#
# ## 为什么用 sqlite 沙盒 + 替身，而不是真 MySQL
#
# 真 MySQL 路径由 `@pytest.mark.integration` 段覆盖（第 3 组的两段式约定）。
# 默认段用 `tests/support/db_sandbox.py` 的 sqlite 内存库——它按**物理表名**建表，
# 故分片路由这条路是真的在跑；三处"缩水"逐条记在该模块的 docstring 里。
#
# ## 替身的注入点
#
# 注入 `app.state.engine_factory`（**组合根约定的装配点**），而不是 patch 某个函数：
# 装配点是公开契约的一部分，替换它等价于替换部署形态；而 patch 函数会掩盖
# "路由到底从哪里取会话"这件事。
#
# **MUST NOT** 为测试给 `repository.session.EngineFactory` 加"可替换引擎"的入口
# ——那会把测试关切泄进生产类，且让"组合根注入"这条契约失去意义。
# ---------------------------------------------------------------------------


class _SandboxSessionFactory:
    """满足 `api/deps.py` 的 `SessionFactory` 形状的沙盒替身（**只实现被用到的方法**）。

    `write_session` 与 `primary_read_session` 都映射到**同一个** sqlite 引擎：
    沙盒只有一个库，"主/从"之分在这里没有对应物。这一点**不影响**被测行为——
    路由要的语义是"写后立即读能读到刚写的行"，用同一个引擎恰好给出该语义；
    而"轮询 MUST NOT 走从库"这条约束由 `.importlinter`/源码断言与真 MySQL 集成用例覆盖，
    不由本替身覆盖（**如实登记这个边界**，MUST NOT 把它当成"读写分离已验证"）。
    """

    def __init__(self, engine: Engine) -> None:
        self._engine = engine

    @contextmanager
    def write_session(self) -> Iterator[Session]:
        with Session(self._engine) as session:
            yield session
            session.commit()

    @contextmanager
    def primary_read_session(self) -> Iterator[Session]:
        with Session(self._engine) as session:
            yield session

    def dispose(self) -> None:
        """释放引擎：**由组合根在关停期对"自己装配的那个对象"调用**（`main.py` 的关停块）。

        与 `EngineFactory.dispose()` 同名同义。实现为空是因为**引擎的生命周期归本夹具**：
        `sandbox_engine` 夹具在 `finally` 里 `engine.dispose()`（与组合根"谁创建谁释放"
        同一条口径）。若写成 `self._engine.dispose()`，关停期会把夹具还没读完的内存库
        提前关掉，表现为"用例尾部随机关闭"。
        """


@pytest.fixture
def sandbox_engine() -> Iterator[Engine]:
    """沙盒引擎（每用例一个内存库，用例间零共享）。"""
    engine = build_sqlite_engine()
    try:
        yield engine
    finally:
        engine.dispose()


@pytest.fixture
def api_client(sandbox_engine: Engine) -> Iterator[TestClient]:
    """**经真组合根** + sqlite 沙盒的 API 客户端。

    顺序是硬要求：先 `with TestClient(app)` 触发 lifespan（装配 `app.state.settings`），
    **再**覆盖 `app.state.engine_factory` 为沙盒替身。
    反过来（先注入）会在 lifespan 里被真装配覆盖掉，而真装配指向 MySQL。
    """
    from fastapi.testclient import TestClient

    app = create_app()
    with TestClient(app) as client:
        app.state.engine_factory = _SandboxSessionFactory(sandbox_engine)
        yield client


# ---------------------------------------------------------------------------
# 处理器用例的口子：`handler_runner` + `spy_provider`（第 5 组 Task 3）
#
# ## 为什么必须另起一个夹具，而不是复用 `api_client`
#
# `main.py:133` 的判据是 `settings.env != "test"` 才装配执行器——**`env=test` 下
# 组合根里根本没有执行器**（默认段 MUST NOT 连 Redis，见 `design.md:282`）。
# 故「受理 → 执行器 → 处理器 → 落库」这条链路在接口用例里**不会被自动驱动**：
# 受理走 `api_client`，执行那一段必须由用例自己手推一轮。
#
# 本夹具就是那个「手推一轮」：**真实的 `TaskRunner`**（`store` = 真 `SqlTaskLeaseStore`
# 指向沙盒引擎、`locks` = `InMemoryLockStore`、`policies` = 真注册表），
# 处理器由调用方注入**真实现**。`run_one()` 里的三步等价于 `run_forever` 的一轮：
#
# 1. `store.list_claimable(limit=1, now=task.created_at)` —— **显式传 `now`**：
#    沙盒只建了 `2026-07` / `2026-08` 两张月表，而执行器的墙钟是今天
#    （`TaskRunner` 刻意**没有** `clock` 形参，理由见 `task_runner.py:515-529`），
#    直接用 `run_once()` 会去扫一张不存在的月表。故 `now` 取**那个任务自己的
#    `created_at`**——分片月的唯一来源就是它（`ShardKey` 口径），不是"凑一个能跑的值"；
# 2. `locks.acquire(...)` —— 真租约（内存实现，不碰 Redis）；取不到即断言失败，
#    MUST NOT 静默跳过（跳过会让用例变成"什么都没跑"的假绿）；
# 3. `runner.execute(...)` —— 真执行：`begin_attempt` / 心跳 / 任务级超时 / 失败分流
#    全都真的在跑。于是「处理器抛 4003」这件事真的会走到执行器的失败分流上。
#
# **异常不上抛**：`execute` 按契约把处理器抛出的 `AiCoreError` 分流成终态，
# 不重新抛出；故夹具把异常记在 `last_ai_core_error` 上供断言，
# 并把 `error_code` 以**字符串**形态记在 `last_error_code` 上
# （`ai_task.error_code` 列是 `String(16)`，`mark_failed` 传的就是字符串——
#  用 `"4003"` 断言与落库口径逐字一致，比 `4003` 少一层"数字还是字符串"的歧义）。
#
# ## 为什么替身只做 `spy_provider`，不做 sink / source / detector
#
# 后三者**已有生产的进程内替身**（`service/desensitize.py` 的 `InMemoryImageSource` /
# `InProcessImageSink` / `DeclaredRegionDetector`，M1 的登记缺口的正是它们），
# 用例直接实例化即可，不需要 conftest 再包一层。
# `spy_provider` 不同：它要的是「**调用记录**」，而生产 Mock 只暴露 `call_count`
# （计数拿不到"用的是哪个 imageKey、docType"这两个断言对象）。
# **MUST NOT** 为测试给生产类加"可替换引擎"入口（工单 §Step 3 逐字），故 spy 写在测试侧。
# ---------------------------------------------------------------------------


class RunnerHarness:
    """可在测试里手动驱动一轮的**真**执行器（见上方注释块的三步与两条口径）。

    `run_one(now=...)` 的 `now` 由**用例**给：它必须落在沙盒建了 `ocr_result_YYYYMM`
    的那个月（`2026-07`），而用例正是"把时钟钉进那个月"的人（`get_now` 的替身）。
    沙盒的 `2026-07` / `2026-08` 与执行器的墙钟（今天）不一致是**沙盒的缩水**，
    不是被测行为——故这个形参是"把测试现场对齐"，不是"给生产逻辑开后门"
    （`TaskRunner` 本身仍然没有 `clock` 形参，A9 的裁定未被触碰）。
    """

    def __init__(self, *, runner: TaskRunner, store: Any, locks: Any) -> None:
        self._runner = runner
        self._store = store
        self._locks = locks

    @property
    def inner(self) -> TaskRunner:
        """夹具持有的真执行器（排障用：夹具的行为等价于 `run_forever` 的一轮）。

        **F4（Task 3 修复轮 1）之后用例不再用它断言池的归属**：上一版断言
        `handler_pool.received == [handler_runner.inner.executor]`，那是"测试自证、恒真"
        （两侧都是夹具自己传的实参）。池归属改由**执行期的事实**判——
        `tests/api/test_ocr_pipeline.py::_CpuThreadProbe` 记录脱敏那一步的
        `threading.current_thread().name`，断言它带 `CPU_THREAD_PREFIX`。
        """
        return self._runner

    @property
    def last_error_code(self) -> str | None:
        """最近一次驱动里处理器抛出的**业务码字符串**（`None` = 没抛 / 没失败）。

        形态是 `str`（`"4003"`）而不是 `int`：`ai_task.error_code` 列是 `String(16)`，
        执行器写回时也是 `str(code)`（`task_runner.py::_handle_failure`），
        字符串口径与落库口径逐字一致，少一层"数字还是字符串"的歧义。

        取值来源：记录版执行器 `_CodeRecordingRunner.failure`（见那个类的 docstring）。
        """
        failure = _CodeRecordingRunner.failure
        return None if failure is None else str(failure.code)

    async def run_one(self, *, now: datetime) -> None:
        """领一轮并执行（无任务即断言失败——静默跳过会让用例变成假绿）。"""
        claimable = self._store.list_claimable(limit=1, now=now)
        assert claimable, (
            f"沙盒里没有可领取的任务（窗口 now={now.isoformat()}）：受理那一步没落行，"
            f"或用例给的 `now` 与沙盒建表的月份不一致"
        )
        task = claimable[0]
        claim = await self._locks.acquire(task.task_id, lease_ms=self._runner.config.lease_ms)
        assert claim is not None, f"租约取不到（{task.task_id}）：本夹具无法继续驱动"
        # 处理器抛出的业务码由 `handler_runner` 夹具装的记录版执行器捕获（见该夹具）。
        await self._runner.execute(task, claim=claim)


class _CodeRecordingRunner(TaskRunner):
    """记录「处理器抛出的业务码」的真执行器（**只加记录，不改被测行为**）。

    ## 为什么记录点必须在这里，而不是在处理器外面包一层

    工单 §Step 3 要的断言是 `handler_runner.last_error_code == "4003"`，而
    `execute` 的契约是「处理器失败 → 分流成终态，**不重新抛出**」
    （`task_runner.py:632-669`），故外面那一层**拿不到异常对象**。

    唯一同时满足"记到真值"与"处理器仍是真实现"的位置，是执行器把
    `handler_task.result()` 的异常取出来的那一处。故覆盖 `execute`：
    交给 `super()` 跑完（行为逐字不变），事后把处理器代理上的
    `last_exception`（**处理器自己抛出并捕获的那个对象**）抄到本执行器的实例上。

    **这条记录的语义边界（如实登记）**：它证明的是「处理器抛了 4003」，
    **不**证明「执行器把它落成了 FAILED + `error_code='4003'`」——后者的判据在
    `tests/unit/test_task_runner.py` 与 `test_task_lease_store.py`，本条用例不重复。

    `handler.last_exception` 是**用例侧处理器代理**（`tests/api/test_ocr_pipeline.py`
    的 `_RecordingHandler`）暴露的属性，不是生产类的测试后门：生产 `OcrTaskHandler`
    里没有任何"给测试看"的字段，`getattr(..., None)` 对没有该属性的处理器是**空操作**
    （例如别的用例注入的计数处理器），故它不会假装"记到了"什么。
    """

    #: 最近一次 `execute` 里处理器抛出的业务异常（`None` = 成功、或被兜底改写）。
    failure: AiCoreError | None = None

    def reset(self) -> None:
        """逐用例清空记录（模块级可变状态必须逐用例清，否则断言会读到上一轮的残留值）。"""
        type(self).failure = None

    async def execute(self, claimed: ClaimedTask, *, claim: Any = None) -> None:
        self.reset()
        await super().execute(claimed, claim=claim)
        failure = getattr(self._handlers.get(claimed.task_type), "last_exception", None)
        if isinstance(failure, AiCoreError):
            type(self).failure = failure


#: 夹具建的 CPU 池线程数。取一个小值即可：本夹具一个用例只驱动一轮，池容量不是判据；
#: **它的作用恰恰是"处理器必须把脱敏活交到注入的池里"**——处理器若自己另建一个池，
#: 用例就能从线程名（`cpu_pool` 的 `CPU_THREAD_PREFIX`）看出来。
_HARNESS_POOL_WORKERS = 2


class SpyOcrProvider:
    """记录 `recognize` 入参的 OCR 通道替身（**其余逐字委托**给被包住的真实现）。

    ## 为什么只能靠"记录"来判定"Provider 被调用了没有"

    `provider/base.py` 的通道没有统一的可观测面（生产 Mock 只有 `call_count`），
    而工单 §Step 1 的第二条用例要断言的正是「**脱敏失败时 Provider 未被调用**」
    ——那是合规红线 D4 / R-03 的验收句。故这里把入参记下来：
    `calls == []` 就是"一次都没发出去"的直接证据，`calls == [该 imageKey]`
    就是"发出去了、而且用的是脱敏后的键"。

    `name` / `model_version` / `prompt_version` / `model_meta` 用 `__getattr__`
    **透传**给被包住的真实现：替身只是加了一层记录，MUST NOT 变成"另一份通道实现"
    （另一份实现会让"血缘字段对不对"这件事没人验）。
    """

    def __init__(self, inner: Any) -> None:
        self._inner = inner
        #: 每次 `recognize` 的入参快照（`image_key` / `doc_type` / `timeout_s`）。
        self.calls: list[dict[str, Any]] = []

    def __getattr__(self, item: str) -> Any:
        return getattr(self._inner, item)

    async def recognize(
        self, *, image_key: str, doc_type: str, timeout_s: float
    ) -> Any:
        """记一次调用再原样委托（**不 catch、不改写返回值**）。"""
        self.calls.append(
            {"image_key": image_key, "doc_type": doc_type, "timeout_s": timeout_s}
        )
        return await self._inner.recognize(
            image_key=image_key, doc_type=doc_type, timeout_s=timeout_s
        )


@pytest.fixture
async def handler_runner(
    api_client: Any,
    build_handler: Any,
    spy_provider: Any,
) -> AsyncIterator[RunnerHarness]:
    """把**真处理器**放进一个可在测试里手动驱动一轮的真执行器。

    三个依赖的来源与理由：

    - `api_client`：要的是它**已经跑过 lifespan** 的 app——`app.state.settings`
      与 `app.state.engine_factory`（沙盒替身）都在那里。夹具顺序由 pytest 保证；
    - `spy_provider`：被执行器驱动的是**同一个** provider 实例，故用例对它的
      `calls` 断言与处理器真正发出的调用是**同一份事实**。用两个实例会让
      "调用记录"与"实际调用"变成两件事（那是本组抓过的"自证断言对象是测试自己"的形态）；
    - `build_handler`：**由测试文件注入的构造器**（一个 `Callable[..., TaskHandler]`）。
      conftest 不 import 测试模块的处理器工厂，测试模块也不 import conftest 的夹具体，
      方向是单向的：conftest 只知道"给我一个处理器，我把它装进真执行器"。
      于是**被测的是产线那条 `handle()`**，不是夹具里另写的一份等价物。

    ## 池的归属（与组合根同一条口径）

    池**先由执行器自建**（`executor` 缺省即 `cpu_pool(config.concurrency_limit)`），
    再取出来交给处理器：`runner.executor` 是公开属性（`task_runner.py:551`）。
    于是"执行器与处理器共用同一个池"这件事在夹具里就是**同一个对象**，
    而释放走 `runner.aclose()`（自建的池由它释放）——
    既不用手改私有标志（`_owned_executor`），也不必在夹具里再写一份关停顺序
    （组合根那条由 `test_main_assembly.py` 守）。

    记录版执行器 `_CodeRecordingRunner` 与真执行器逐字同行为（只多一行抄写异常），
    故 `last_error_code` 记的是处理器**真正抛出**的业务码。
    """
    factory = api_client.app.state.engine_factory
    store = SqlTaskLeaseStore(factory)
    locks = InMemoryLockStore()
    runner = _CodeRecordingRunner(
        store=store,
        locks=locks,
        handlers={},
        policies=dict(REGISTRY),
        config=RunnerConfig(
            lease_ms=30_000,
            max_retries=3,
            concurrency_limit=_HARNESS_POOL_WORKERS,
        ),
    )
    # 处理器与执行器共用**同一个**池对象（两个池会让"这次脱敏跑在哪个池里"失去可判定性）。
    # 先建执行器再填处理器：`handlers` 的构造参数**必须**在这里是空的，因为处理器要拿到
    # `runner.executor` 那个**由执行器自己建的**池（`cpu_pool(config.concurrency_limit)`）
    # 才能构造——在夹具里另调一次 `cpu_pool(...)` 会造出两个池，
    # 于是「处理器用的是哪个池」既不是执行器那个、也不可判定（工单 §Step 3 逐字禁止）。
    # 故这一处是**刻意的**私有赋值：`TaskRunner` 没有"构造后注册处理器"的公开方法
    # （生产上不需要：组合根在构造时就注好了），为一次性测试装配给它加一个方法
    # 等于给生产类开一个只为用例存在的入口，工单明确禁止。
    runner._handlers["OCR"] = build_handler(spy_provider, runner.executor)
    try:
        yield RunnerHarness(runner=runner, store=store, locks=locks)
    finally:
        await runner.aclose()


@pytest.fixture
def spy_provider(api_client: Any) -> Iterator[Any]:
    """记录 `recognize` 调用的 OCR 通道替身（**包住生产 Mock**，不是另写一个实现）。

    包装而不是另写：另写一个"只记录、随便返回点东西"的替身会让被测路径失去
    `provider=mock` 的真实产出（字段名、置信度区间、脱敏值形态全都不一样），
    于是"字段映射对不对"这件事就没人验了。故这里只拦一次调用、记下入参，
    其余逐字委托给**真 Mock**（它也是 `select_providers(mock)` 选出来的那个实现）。

    `select_providers` 是**组合根那条真实的选路**（本任务要接上的那根线）：
    替身不在选路之外自造，而是把选路的结果包一层，故用例同时证明
    「`provider=mock` 真的选出 OCR 通道」与「处理器用的就是它」。
    """
    from aicore.provider.selector import select_providers

    settings = api_client.app.state.settings
    providers = select_providers(settings)
    assert providers.ocr is not None, (
        "provider=mock 的部署应选出 OCR 通道（selector 的第一行）："
        "选不出来则本夹具无法构造，也说明选择矩阵被判据否证"
    )
    yield SpyOcrProvider(providers.ocr)


# ---------------------------------------------------------------------------
# 真实 Redis 的集成夹具（Task 4.7）
#
# ## 三条纪律（工单 §3.6）
#
# ① **每个用例换一个 key 前缀**（`aicore:test:<uuid>:`）：聚合门禁里同一台 Redis 上
#    可能同时跑着别的用例/别人手工起的键，固定前缀会让"A 的用例清掉了 B 的键"，
#    表现为随机的偶发失败；
# ② **用例结束清理自己的键**，且 **MUST NOT `FLUSHDB`**——那会清掉同机其它测试的状态
#    （与 MySQL 侧"只 DROP 自己建的演练月分片表，MUST NOT DROP DATABASE"逐字同款）；
# ③ **连不上时显式 skip 并说明**（缺哪个变量、连哪个地址），MUST NOT 静默通过
#    ——静默通过等于让"真实 Redis 上的租约语义"这道门禁在 CI 里永远不生效。
#
# ## 为什么 v1 兼容（`decode_responses` 与二进制前缀的取舍）
#
# 夹具只用 `decode_responses=False` 的裸客户端做三件事：`PING` 探测、`SET`/`PTTL` 这类
# 原始断言、以及按前缀 `SCAN` 清理。**不使用 `FLUSHDB`、不使用 `KEYS`**：
# `SCAN` 是指针式遍历，不会像 `KEYS` 那样在大 keyspace 上阻塞整个 Redis。
# ---------------------------------------------------------------------------

#: 集成用例的 key 前缀根。用例自造的键 MUST 以它开头，夹具的清理也**只**扫它。
REDIS_TEST_PREFIX_ROOT = "aicore:test:"


def redis_integration_target() -> tuple[str, int, int]:
    """`DSH_IT_REDIS_*` → `(host, port, db)`；默认值已由本文件顶部注入。"""
    return (
        os.environ.get("DSH_IT_REDIS_HOST", "127.0.0.1"),
        int(os.environ.get("DSH_IT_REDIS_PORT", "6379")),
        int(os.environ.get("DSH_IT_REDIS_DB", "0")),
    )


def redis_is_available() -> str | None:
    """探测本机 Redis 是否可用：可用返回 `None`，不可用返回**说明原因**的字符串。

    返回"原因"而不是布尔值：调用方（夹具）要把它直接交给 `pytest.skip`，
    让跳过原因在报告里能读出"连的是哪个地址、报的是什么错"。

    用**同步** `redis.Redis` 做探测（而夹具里的客户端是 `redis.asyncio`）：
    探测函数是普通函数、会被夹具与用例在任意位置调用；若它内部要 `await`，
    每个调用点都得改写成协程，而"探活"这件事本身不值得那个复杂度。
    """
    host, port, db = redis_integration_target()
    try:
        import redis as redis_sync

        client = redis_sync.Redis(host=host, port=port, db=db, socket_connect_timeout=1.0)
        try:
            client.ping()
        finally:
            client.close()
    except Exception as exc:
        return (
            f"需要真实 Redis（{host}:{port}/{db}）才能验证租约的原子性与过期语义："
            f"{type(exc).__name__}: {exc}"
        )
    return None


async def _drop_prefixed_keys(client: Any, prefix: str) -> None:
    """按前缀清掉本用例造的全部键（**只 SCAN 自己的前缀**，MUST NOT `KEYS` / `FLUSHDB`）。

    `SCAN` 是指针式遍历：不像 `KEYS` 那样在大 keyspace 上阻塞整个 Redis；
    `FLUSHDB` 会清掉同机其它测试的状态，故被工单 §3.6 明确禁止。
    """
    cursor = 0
    doomed: list[str] = []
    while True:
        cursor, keys = await client.scan(cursor=cursor, match=f"{prefix}*", count=100)
        doomed.extend(keys)
        if cursor == 0:
            break
    if doomed:
        await client.delete(*doomed)


@pytest.fixture
def redis_prefix() -> str:
    """本用例专属的 key 前缀（`aicore:test:<uuid>:`，**每个用例都不同**）。"""
    return f"{REDIS_TEST_PREFIX_ROOT}{uuid.uuid4().hex}:"


@pytest.fixture
async def redis_client(redis_prefix: str) -> AsyncIterator[Any]:
    """真实 Redis 的**原始**客户端（供 `PTTL` / `EXISTS` 这类原始事实断言）。

    连不上时显式 skip（理由见本段开头的纪律 ③）。用例结束按前缀清掉自己造的键。

    写成 `async` 夹具（`pytest-asyncio` 的 `asyncio_mode = "auto"`，见 pyproject）：
    `redis.asyncio` 的 `scan` / `delete` / `aclose` 都必须 `await`，
    而"清理"正是本夹具存在的主要理由——它不是可选的收尾，而是纪律 ② 的落点。
    """
    reason = redis_is_available()
    if reason is not None:
        pytest.skip(reason)
    from redis.asyncio import Redis as AsyncRedis

    host, port, db = redis_integration_target()
    # `decode_responses=True`：集成用例要断言键名/键值这类**文本**事实，
    # 拿到 bytes 会让每条断言都多一次 `.decode()`（漏一次就是"看起来不相等"的假红）。
    client = AsyncRedis(host=host, port=port, db=db, decode_responses=True)
    try:
        yield client
    finally:
        await _drop_prefixed_keys(client, redis_prefix)
        await client.aclose()


@pytest.fixture
async def redis_store(redis_prefix: str) -> AsyncIterator[Any]:
    """`RedisLockStore` 的实例（**用本用例专属的 key 前缀**，用例间零共享）。

    ## 清理写在本夹具里，**不依赖** `redis_client`

    实测踩过一次：清理逻辑原先只在 `redis_client` 的终结器里，而**只有同时请求
    `redis_client` 的用例**才会实例化那个夹具——只请求 `redis_store` 的用例跑完后，
    键**全部留在 Redis 上**（实测：`tests/integration/test_lease_redis.py` 跑完留下
    `:lease` / `:attempts` 残留键）。靠"记得也要请求 `redis_client`"来保证清理迟早会漏，
    故本夹具自带清理。`redis_client` 仍保留自己的清理（用它的用例同样需要兜底），
    两者都只扫**同一个前缀**，重复清理是幂等的。

    `RedisLockStore` 构造**不连接**（`redis.asyncio.Redis` 是惰性的），
    故这里额外做一次 `redis_is_available()` 探测：不探测的话，"Redis 没起"
    会以「用例运行到一半抛 ConnectionError」的形态出现，而不是一条清晰的 skip。
    """
    reason = redis_is_available()
    if reason is not None:
        pytest.skip(reason)
    from aicore.core.lease import RedisLockStore

    host, port, db = redis_integration_target()
    store = RedisLockStore(host=host, port=port, db=db, prefix=redis_prefix)
    try:
        yield store
    finally:
        # 关连接**之前**先把键清掉（关掉就没法发了）；清理只扫自己的前缀。
        await _drop_prefixed_keys(store.client, redis_prefix)
        await store.close()


# ---------------------------------------------------------------------------
# 真实 MySQL 的集成夹具（Task 4.7，供 `tests/integration/test_runner_redis.py` 用）
#
# 与 `tests/repository/test_repos.py::_require_mysql` 同一口径（`DSH_IT_MYSQL_*` + 显式 skip），
# 但抽到共享层：Task 4.7 的集成用例需要的是 `EngineFactory`（生产形状），
# 而不是那三个文件各自复制的裸 `Engine` 构造器。
# ---------------------------------------------------------------------------


def integration_settings(*, env: str = "test") -> Any:
    """集成用例的 `Settings`：MySQL 取 `DSH_IT_MYSQL_*`，Redis 取 `DSH_IT_REDIS_*`。

    `env` 默认 `"test"` 是**刻意的**：多数集成用例**自己要显式构造并驱动 `TaskRunner`**，
    不走 lifespan，故不需要让 `env` 变成别的值。

    **`env="dev"` 的用途**（本轮新增的形参）：`tests/integration/test_main_assembly.py`
    要覆盖**组合根的装配线**——而 `main.py` 的判据是 `settings.env != "test"` 才装配执行器。
    故那条用例必须能拿到一份**非 test**的 `Settings`。用 `"dev"` 而不是 `"prod"`：
    `core/config.py:86` 的 `_NON_PROD_ENVS = {"dev", "test"}` 允许 dev 配 mock 通道
    （`:23` 只有 `prod` + mock 才被拒），故 dev 是"能触发装配、又不触发布局校验"的那一档。

    **默认值不变** ⇒ 既有调用方的行为逐字不变。
    """
    from aicore.core.config import Settings

    host, port, db = redis_integration_target()
    mysql_host = os.environ.get("DSH_IT_MYSQL_HOST", "127.0.0.1")
    mysql_port = int(os.environ.get("DSH_IT_MYSQL_PORT", "3306"))
    return Settings(
        env=env,
        mysql_host=mysql_host,
        mysql_port=mysql_port,
        mysql_user=os.environ.get("DSH_IT_MYSQL_USER", "aicore_dev"),
        mysql_password=os.environ["DSH_IT_MYSQL_PASSWORD"],
        mysql_database=os.environ.get("DSH_IT_MYSQL_DATABASE", "aicore_test"),
        mysql_pool_size=5,
        mysql_max_overflow=10,
        mysql_readonly_host=mysql_host,
        mysql_readonly_port=mysql_port,
        redis_host=host,
        redis_port=port,
        redis_db=db,
        provider="mock",
        internal_token="test_internal_token",
        daily_quota_per_account=1000,
        daily_budget_total=100000,
    )


@pytest.fixture
def integration_engine_factory() -> Iterator[Any]:
    """真实 MySQL 的 `EngineFactory`（**生产形状**：写 / 只读 / 主库只读三个会话入口）。

    连不上时显式 skip 并说明缺哪个凭据 / 哪个地址（纪律 ③ 的 MySQL 版）。
    """
    if not os.environ.get("DSH_IT_MYSQL_PASSWORD"):
        pytest.skip(
            "未配置 DSH_IT_MYSQL_PASSWORD（或 .env 里的 AICORE_MYSQL_PASSWORD）："
            "集成用例需要真实演练库凭据；凭据 MUST NOT 硬编码进仓库"
        )
    from aicore.repository.session import EngineFactory

    try:
        factory = EngineFactory(integration_settings())
        with factory.write_session() as session:
            session.execute(text("SELECT 1"))
    except Exception as exc:
        pytest.skip(
            f"需要真实 MySQL（{os.environ.get('DSH_IT_MYSQL_DATABASE', 'aicore_test')}）"
            f"才能验证执行器的 SQL 落地：{type(exc).__name__}: {exc}"
        )
    try:
        yield factory
    finally:
        factory.dispose()
