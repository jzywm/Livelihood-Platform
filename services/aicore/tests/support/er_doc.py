"""权威文档的**现读**入口（测试共用的解析助手）。

## 为什么要有这个模块（Task 9 收口时新增）

`er.md` §6.1 的 `model_meta` 键清单是**跨服务契约**：Task 4.1 的
`tests/unit/test_provider_results.py` 与第 5 组的血缘判据都要拿它当期望值。
本仓的固定取向是**从文档现读**（抄常量等于把「文档写对了」验两遍，
验不出「代码与文档一起改错」）。

但同一份解析**写两遍**会让两份副本各自漂移——文档改了之后一份跟着改、
另一份没改，红的是哪一条就说不清，而"两处期望值不一致"本身就是最难查的形态。
故解析只在这里写一次，调用方各自决定拿它比什么。

## 边界（如实登记）

- 本模块**只提供解析**，不声称任何契约正确性；正确性由调用方的断言承担；
- 解析失败（`er.md` §6.1 那一行被改写）时**显式抛错**，MUST NOT 静默返回空集合
  ——空集合会让调用方的 `set(...) == ...` 变成"文档不存在也算通过"。
"""

from __future__ import annotations

import re
from pathlib import Path

#: `er.md` §6.1 的 `model_meta` 行形如：
#:   | model_meta | JSON | YES | — | NULL | **模型/Prompt 血缘（2026-09-16 增）**：
#:   `{channel, provider, modelVersion, promptVersion, thresholds（high/medium）}`；…
_MODEL_META_KEYS_PATTERN = re.compile(r"`\{(channel, provider[^}]*)\}`")


def model_meta_keys_from_er_md(er_md: Path) -> list[str]:
    """从 `er.md` **现读** `ai_task.model_meta` 的键清单（顺序与文档所写一致）。

    `thresholds` 在文档里写作 `thresholds（high/medium）`，括号内是**子键**说明、
    不是键名的一部分，故按「（」切掉（子键另有 `test_model_meta_thresholds_carries_high_and_medium`
    单独钉）。
    """
    text = er_md.read_text(encoding="utf-8")
    match = _MODEL_META_KEYS_PATTERN.search(text)
    assert match is not None, (
        f"在 {er_md} 里找不到 `{{channel, provider …}}` 形式的 model_meta 键清单："
        f"er.md §6.1 的该行被改写了，请人工核对后更新本助手"
        f"（MUST NOT 静默返回空集合：那会让「键集合恰好相等」的判据变成恒真）"
    )
    return [item.split("（")[0].strip() for item in match.group(1).split(",")]
