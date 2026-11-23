"""习惯证据的时间衰减与置信度折减（纯函数，无 IO、无写库路径）。

口径来自 `openspec/changes/implement-profile-habits/design.md` D3：

- 时间衰减：`0.5 ** (days_ago / 30)`，即 30 天前的证据权重减半、60 天前剩四分之一；
- 最小样本量 20：样本量低于阈值时置信度必须折减（spec「样本不足返回低置信度」），
  不得以少量样本给出高置信结论。

design 未钉死的边角取值（本组取舍见交付说明的 DEVIATION）：

- `days_ago` 为负（未来日期，数据异常）按 0 处理，权重取 1.0，不放大单条证据；
- 置信度 = `min(1, sample_count / min_sample_count)`，未达阈值时再乘 0.5 的折减系数。
  故 19 条为 0.475、20 条为 1.0：阈值处刻意保留陡降，避免「差一条也算够」；
  达到最小样本量后按比例封顶为 1.0。

本模块只做纯计算（R2）：不 import 数据库 / 缓存 / HTTP 客户端，不读写文件，不打日志。
"""

from __future__ import annotations

#: 时间衰减半衰期（天）：`design.md` D3 的 `0.5 ** (days_ago / 30)`。
HALF_LIFE_DAYS = 30

#: 习惯结论生效的最小样本量（条决策事件）：`design.md` D3 的 20。
MIN_SAMPLE_COUNT = 20

#: 未达最小样本量时的置信度折减系数（spec「样本不足返回低置信度」）。
_INSUFFICIENT_SAMPLE_PENALTY = 0.5


def decay_weight(days_ago: int, *, half_life_days: int = HALF_LIFE_DAYS) -> float:
    """返回距今天 `days_ago` 天的证据衰减权重，闭区间 (0, 1]。

    公式逐字取自 `design.md` D3：`0.5 ** (days_ago / 30)`。
    未来日期（`days_ago < 0`）按 0 天处理，权重取 1.0；`half_life_days` 非正数属调用方错误。
    """
    if half_life_days <= 0:
        raise ValueError("half_life_days 必须为正数")
    normalized_days = max(0, days_ago)
    return 0.5 ** (normalized_days / half_life_days)


def is_sample_sufficient(
    sample_count: int, *, min_sample_count: int = MIN_SAMPLE_COUNT
) -> bool:
    """样本量是否达到「习惯结论生效」的最小值（`>= min_sample_count`）。"""
    if min_sample_count <= 0:
        raise ValueError("min_sample_count 必须为正数")
    return sample_count >= min_sample_count


def confidence(sample_count: int, *, min_sample_count: int = MIN_SAMPLE_COUNT) -> float:
    """按样本量返回结论置信度，闭区间 [0, 1]。

    口径（design 只定「低于 20 折减」，曲线为本组取值，见 DEVIATION）：

    - `sample_count <= 0`：0.0（没有样本就没有置信度）；
    - `sample_count < min_sample_count`：`min(1, n / min) * 0.5`，样本不足必须明显示弱；
    - `sample_count >= min_sample_count`：`min(1, n / min)`，封顶 1.0。
    """
    if min_sample_count <= 0:
        raise ValueError("min_sample_count 必须为正数")
    if sample_count <= 0:
        return 0.0
    capped = min(1.0, sample_count / min_sample_count)
    if sample_count < min_sample_count:
        return capped * _INSUFFICIENT_SAMPLE_PENALTY
    return capped
