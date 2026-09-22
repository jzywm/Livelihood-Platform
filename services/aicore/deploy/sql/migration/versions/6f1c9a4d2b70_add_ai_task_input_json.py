"""add ai_task.input_json

Revision ID: 6f1c9a4d2b70
Revises: 2523574bd75d
Create Date: 2026-09-20 11:40:00.000000

## 本迁移为什么长这样（三条硬约束，缺一条就会在生产上出事）

### 1. 目标是**已存在的** `ai_task_YYYYMM`，不是逻辑表 `ai_task`

三张分片表**不进迁移**（`env.py` 的 `include_object` 两个方向都排除它们）：
物理名带月份，月份是**运行期数据**。故本迁移 MUST NOT 写
`op.add_column("ai_task", ...)` —— 库里根本没有叫 `ai_task` 的表
（autogenerate 之所以生不出这条迁移，也是同一个原因：模型侧那张逻辑表被 `include_object` 挡住了）。

于是本迁移的做法是：**查 `information_schema.columns`，找出所有已经存在的
`ai_task_YYYYMM` 月表**，逐个幂等加列。结构定义仍然只有一处来源
（`deploy/sql/ddl/10_ai_task.template.sql` 的权威模板，列定义逐字抄自 `er.md` §6.1 v1.4）：
本文件**只**做"把那一列补到老月份表上"这一件事。

### 2. 幂等：`information_schema` 先查后加，**不做破坏性 DDL**

`ADD COLUMN` 没有 `IF NOT EXISTS`（MySQL 8 至今不支持），所以判存在这件事只能自己做。
不查就加，第二次跑会以 `ERROR 1060 Duplicate column name` 失败——
而"升级可以安全复跑"是本项目 `alembic upgrade head` 的既有口径
（`tests/repository/test_migration.py` 正面钉住它）。

**MUST NOT `DROP` / 重建月表**：月表里有任务行，重建即丢数据；
且 `er.md` §5.6 的演进路径是 expand-migrate-contract（双写 → 回灌 → 切读 → 收缩），
禁止破坏性 DDL 直上生产。故本迁移的 `upgrade()` 里**一个 `drop_*` 都没有**
（由 `tests/repository/test_migration.py` 的
`test_add_input_json_migration_is_idempotent_by_design` 守住）。

### 3. 列定义逐字对齐 `er.md` §6.1（三源 = er.md ↔ DDL 模板 ↔ `models.py`）

`json NULL DEFAULT NULL`。JSON 列**不带**字符集/排序规则（MySQL 的 JSON 类型是二进制存储，
写了也会被忽略）——这一点与权威模板里 `model_meta` 的写法一致。

**新月份表由建表流程带列，本迁移对它们是无事可做的 no-op**：`ensure_month_tables` /
`apply_ddl.py` 渲染的模板已经含 `input_json`（本任务改的就是模板），
所以"未来的月表"不需要任何迁移。本迁移只服务**已经建出来的月表**（生产上就是这种情况）。

## downgrade 为什么是显式 no-op

`env.py` 默认**拒绝** `alembic downgrade`（`expand-migrate-contract`，spec §2.3）；
演练要显式 `-x allow_downgrade=1`。真要撤这一列，得先确认没有月份的作业在写它，
而且撤列会把已落库的载荷一起丢掉——那是**运维决策**，不该由一个可被误敲的
`downgrade base` 顺手做掉。故这里不提供撤销路径，只留一条可读的提示
（`downgrade()` 必须存在：`test_migration.py` 把"缺函数"当成失败，防止纸面能力）。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# Alembic 的版本标识（revision 之间靠它们串成链）。
revision: str = "6f1c9a4d2b70"
down_revision: str | None = "2523574bd75d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

#: 要补的列（列定义逐字对齐 `er.md` §6.1 v1.4 与 DDL 模板）。
INPUT_JSON_COLUMN: str = "input_json"

#: 分片表的物理名前缀（月份后缀的判据在 `_user_tables` 里按"6 位数字"精确筛）。
_SHARDED_TABLE_PREFIX: str = "ai_task_"
#: 月份后缀的位数（`YYYYMM`）。
_MONTH_SUFFIX_LENGTH: int = 6

#: 目标库的库名从**当前连接**现取（`DATABASE()`），不写死：演练库是 `aicore_test`、
#: 生产是 `aicore`，写死会让迁移在"不是那个库"的环境里静默查不到表、从而**什么都没做却报成功**。
#:
#: 这里用 `LIKE 'ai_task%'` 而不是 `LIKE 'ai_task\_%'`：后者要依赖 MySQL 的
#: `NO_BACKSLASH_ESCAPES` 模式（默认下 `\_` 才是字面下划线），换个 sql_mode 语义就变了。
#: 前缀宽一点没关系——真正的判据在 Python 侧（`ai_task_` + **恰好** 6 位数字 + 全为数字）。
_FIND_MONTH_TABLES = sa.text(
    "SELECT table_name FROM information_schema.tables "
    "WHERE table_schema = DATABASE() "
    "AND table_name LIKE :prefix"
)

#: 某张表上是否已有该列。
_HAS_COLUMN = sa.text(
    "SELECT COUNT(*) FROM information_schema.columns "
    "WHERE table_schema = DATABASE() "
    "AND table_name = :table "
    "AND column_name = :column"
)


def _user_tables(connection: sa.Connection) -> list[str]:
    """当前库里形如 `ai_task_YYYYMM` 的表名（按名字排序，结果确定）。

    前缀只作粗筛，**真正的判据在这里**：后缀恰好 6 位且全为数字。
    只靠 LIKE 的话 `ai_taskx202607` / `ai_task_notes` 这类名字也会被算进来，
    本迁移就会在它们上面 `ADD COLUMN`（在别人的表上乱加列）。
    """
    rows = connection.execute(_FIND_MONTH_TABLES, {"prefix": f"{_SHARDED_TABLE_PREFIX}%"}).scalars()
    return [
        name
        for name in rows
        if name.startswith(_SHARDED_TABLE_PREFIX)
        and name[len(_SHARDED_TABLE_PREFIX) :].isdigit()
        and len(name) - len(_SHARDED_TABLE_PREFIX) == _MONTH_SUFFIX_LENGTH
    ]


def _has_input_json(connection: sa.Connection, table: str) -> bool:
    """`table` 上是否已经有 `input_json` 列。"""
    count = connection.execute(
        _HAS_COLUMN, {"table": table, "column": INPUT_JSON_COLUMN}
    ).scalar_one()
    return bool(count)


def upgrade() -> None:
    """给**已经存在**的每个 `ai_task_YYYYMM` 幂等补上 `input_json`。

    两类月表：**已存在**的（本迁移负责）与**将来才建**的（建表模板已含该列，本迁移无事可做）。
    没有月表时本迁移是空操作——不报错，也不"顺手建一张表"：建表不属迁移职责
    （物理名依赖月份，由 `sharding.ensure_month_tables` 在运行期现建）。
    """
    connection = op.get_bind()
    # 动态表名进不了参数绑定（标识符不是值），故这里只能拼进 DDL；
    # 表名**不是**用户输入——它来自 `information_schema` 且已按 `ai_task_` + 6 位数字筛过。
    month_tables = _user_tables(connection)
    for table in month_tables:
        if _has_input_json(connection, table):
            continue
        op.add_column(
            table,
            sa.Column(INPUT_JSON_COLUMN, sa.JSON(), nullable=True),
        )


def downgrade() -> None:
    """本迁移**不提供**撤销路径（显式 no-op，理由见模块 docstring）。

    不是"忘了写"：撤掉 `input_json` 会丢掉已落库的提交载荷，而 `env.py` 默认就拒绝
    `alembic downgrade`。真要在演练库上撤这一列，请显式手写 `ALTER TABLE ... DROP COLUMN`
    并自行确认没有作业在写它。
    """
    return
