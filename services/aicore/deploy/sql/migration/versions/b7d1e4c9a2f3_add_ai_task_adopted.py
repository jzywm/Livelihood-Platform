"""add ai_task.adopted / ai_task.adopted_at

Revision ID: b7d1e4c9a2f3
Revises: 6f1c9a4d2b70
Create Date: 2026-12-07 19:45:00.000000

## 本迁移为什么长这样（与 `6f1c9a4d2b70_add_ai_task_input_json.py` 同一形状）

P-42 缺口② / P-48 裁决要求把 OCR 的「采纳/确认」结论持久化。数据模型已定档为
**在 `ai_task` 上增两列**（任务与采纳 1:1，`task_id` 主键天然唯一，不新建采纳表）：

- `adopted` `tinyint(1) NOT NULL DEFAULT 0`；
- `adopted_at` `datetime(3) NULL DEFAULT NULL`（UTC，首次采纳时间）。

三条硬约束：

1. **目标是已存在的 `ai_task_YYYYMM` 月表**：三张分片表不进迁移，物理名带月份；
   故本迁移查 `information_schema` 找到所有月表，逐个补列。
2. **幂等**：`ADD COLUMN` 没有 `IF NOT EXISTS`，故先查 `information_schema.columns`
   再决定加不加；`upgrade head` 可以安全复跑。**MUST NOT** 出现任何 `drop_*`
   （`er.md` §5.6 的 expand-migrate-contract）。
3. **列定义逐字对齐 `er.md` §6.1 v1.6 与 DDL 模板**（三源 = er.md ↔ DDL 模板 ↔ models.py）。

新月份表由建表流程带列，本迁移对它们是无事可做的 no-op；本迁移只服务已经建出来的月表。

## downgrade 为什么是显式 no-op

与上一条加列迁移同一口径：撤列会丢掉已落库的采纳结论，而 `env.py` 默认拒绝
`alembic downgrade`。真要撤列是运维决策，不放进一个可被误敲的 `downgrade base`。
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import mysql

# Alembic 的版本标识（revision 之间靠它们串成链）。
revision: str = "b7d1e4c9a2f3"
down_revision: str | None = "6f1c9a4d2b70"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

#: 要补的两列（列名逐字对齐 `er.md` §6.1 v1.6 与 DDL 模板）。
ADOPTED_COLUMN: str = "adopted"
ADOPTED_AT_COLUMN: str = "adopted_at"

#: 分片表的物理名前缀与月份后缀位数（`ai_task_YYYYMM`）。
_SHARDED_TABLE_PREFIX: str = "ai_task_"
_MONTH_SUFFIX_LENGTH: int = 6

#: 当前库里的月表（库名从连接现取，演练库是 `aicore_test`、生产是 `aicore`）。
_FIND_MONTH_TABLES = sa.text(
    "SELECT table_name FROM information_schema.tables "
    "WHERE table_schema = DATABASE() "
    "AND table_name LIKE :prefix"
)

#: 某张表上是否已有某列。
_HAS_COLUMN = sa.text(
    "SELECT COUNT(*) FROM information_schema.columns "
    "WHERE table_schema = DATABASE() "
    "AND table_name = :table "
    "AND column_name = :column"
)


def _user_tables(connection: sa.Connection) -> list[str]:
    """当前库里形如 `ai_task_YYYYMM` 的表名（按名字排序，结果确定）。

    前缀只作粗筛：真正的判据是「`ai_task_` + 恰好 6 位数字」，
    避免在 `ai_task_notes` 这类别人的表上乱加列。
    """
    rows = connection.execute(
        _FIND_MONTH_TABLES, {"prefix": f"{_SHARDED_TABLE_PREFIX}%"}
    ).scalars()
    return [
        name
        for name in rows
        if name.startswith(_SHARDED_TABLE_PREFIX)
        and name[len(_SHARDED_TABLE_PREFIX) :].isdigit()
        and len(name) - len(_SHARDED_TABLE_PREFIX) == _MONTH_SUFFIX_LENGTH
    ]


def _has_column(connection: sa.Connection, table: str, column: str) -> bool:
    """`table` 上是否已经有 `column` 列。"""
    count = connection.execute(
        _HAS_COLUMN, {"table": table, "column": column}
    ).scalar_one()
    return bool(count)


def upgrade() -> None:
    """给**已经存在**的每个 `ai_task_YYYYMM` 幂等补上采纳两列。"""
    connection = op.get_bind()
    for table in _user_tables(connection):
        if not _has_column(connection, table, ADOPTED_COLUMN):
            op.add_column(
                table,
                sa.Column(
                    ADOPTED_COLUMN,
                    sa.Boolean(),
                    nullable=False,
                    server_default=sa.text("0"),
                ),
            )
        if not _has_column(connection, table, ADOPTED_AT_COLUMN):
            op.add_column(
                table,
                sa.Column(
                    ADOPTED_AT_COLUMN,
                    sa.DateTime().with_variant(mysql.DATETIME(fsp=3), "mysql"),
                    nullable=True,
                ),
            )


def downgrade() -> None:
    """本迁移**不提供**撤销路径（显式 no-op，理由见模块 docstring）。"""
    return