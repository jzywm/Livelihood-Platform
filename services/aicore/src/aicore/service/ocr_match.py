"""有效期与经营类目比对（**纯函数**）。计划 5.4 / 工单 Task 4。

## 一、本模块只做两件事

1. **有效期判定**：从通道产出的字段里找 `有效期至`，解析成日期，与调用方传入的
   `today`、`expiring_days` 比对，给出四个取值之一；
2. **经营类目比对**：M1 **做不了**（见 §三），故**诚实降级**并在 `suggestions` 里说明。

## 二、规则表（工单逐字；每一行都有用例）

| 情形 | `validity` | `summary` |
|---|---|---|
| 字段存在且 `today + expiring_days <= 到期日` | `VALID` | 证照在有效期内 |
| 字段存在且 `today <= 到期日 < today + expiring_days` | `EXPIRING` | 证照即将到期 |
| 字段存在且 `到期日 < today` | `EXPIRED` | 证照已过期 |
| 无 `有效期至` 字段（如检测报告）| `UNKNOWN` | 该证照类型无有效期字段 |
| 值无法解析成日期 | `UNKNOWN` | 有效期格式无法识别 |

`suggestions`（**有效期规则**那部分；Q2-A 的固定文案恒追加在最后）逐行是：

1. 无；
2. `("有效期不足 {expiring_days} 天",)`（天数取**传入的**窗口，不是写死的常量）；
3. `("证照已过期，请人工核对",)`；
4. `("未识别到有效期字段，请人工核对",)`；
5. `("有效期格式无法识别，请人工核对",)`。

**三段区间互不重叠**：判定顺序是「先过期 → 再临期 → 否则有效」。故 `expiring_days`
取 0（配置层允许）时临期带为空、只剩有效/过期两档；取负值（配置层已用 `ge=0` 拦住，
这里是纯函数的兜底口径）**也不会**把已过期的证照判成有效——过期优先于阈值比较。

## 三、裁定 Q2-A：类目比对**诚实降级**（MUST NOT 冒充比对过）

契约的 `OcrRequest`（`openapi.yaml` 的 `OcrRequest`）**没有**「申报类目」入参 ⇒ M1 手里只有
证照自己识别出的 `经营范围` / `许可范围`，**没有**可比对的另一方。裁定：

- `category_match` **恒 `False`**；
- 恒在 `suggestions` **末尾**追加一条固定文案：「缺少申报类目，类目比对已转人工」。

**MUST NOT** 用任何自造规则（按 `doc_type` 猜类目、拿证照自己的经营范围自己和自己比、
把「识别到了经营范围」当成「比对通过」）冒充比对结果：那会让下游以为比对真的发生过，
而 `needsManualReview` 的置位（Task 3 的处理器按 `category_match is False` 判定）
就不再触发。规则表 `suggestions` 列描述的是**有效期规则**的产出，Q2-A 那条**恒追加**，
故 `VALID` 行的最终 `suggestions` 是 1 条而不是 0 条（两者说的是两件事，用例钉住了合成口径）。

## 四、裁定 R4：阈值只从参数来

`EXPIRING` 的窗口**可配，默认 30 天**，唯一来源是 `Settings.cert_expiring_days`
（由调用方传进来）。契约 `example` 与 `er.md` 注释里的「90 天」是**示例文本、非规范**，
MUST NOT 成为阈值来源。本模块**不读配置**（纯函数），也不内置默认值——
没有默认值，就不存在第二份会漂移的口径。

## 五、纯度（工单的 AST 断言 + 本项目的一贯取向）

**无 IO、无写库、不读系统时钟**：`today` 必须由调用方传入。本模块因此可以在
没有 MySQL / Redis / 系统时间的条件下被穷举测试，`EXPIRED` / `EXPIRING` 的边界
也不会随「今天几号」漂移（这类不可复现正是本项目反复踩过的形态）。
`doc_type` 在 M1 **不参与任何推断**（见 §三），保留它只为调用方契约稳定与 M2 真比对。

## 六、分层（`.importlinter` 契约 2）

`service` 只可与 `provider.base` 交互，而 `provider.results` **也在禁止之列**
（契约把 `aicore.provider` **整包**列为 forbidden）。故本模块**只吃契约形状的映射**
（`Mapping[str, Any]`，键名 `fieldName` / `value` / `confidence`，逐字取自
`openapi.yaml` 的 `OcrField`），**MUST NOT** import 通道的 dataclass。
调用方（处理器）把 `ProviderResult.fields` 过一遍 `to_jsonable` 即可。

## 七、字段值已是脱敏输出

`value` 是**脱敏后**的形态（`provider/mock.py::_masked_value`）。本模块
**MUST NOT 反脱敏、MUST NOT 落库原值**：它只看值，产物（`MatchOutcome`）里
不含任何字段值的副本——要看字段值请回 `ocr_result.fields_json`。
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any, Final, Literal

__all__ = ["VALID_UNTIL_FIELD_NAME", "MatchOutcome", "evaluate_match"]

#: 有效期字段名。**唯一出处**：判定、提示文案与用例都指向它。
#:
#: 为什么是模块常量而不是配置项：字段名是**通道契约**的一部分（`OcrField.fieldName`
#: 由通道决定），不是可调参数；做成配置只会多出一条「配错了却没人知道」的路径。
#: 它与 Mock 通道的实际产出一致（`provider/mock.py` 的三类证照字段模板与
#: `_UNKNOWN_DOC_FIELD_NAMES` 都含它），该一致性由用例**现读通道输出**比对。
VALID_UNTIL_FIELD_NAME: Final = "有效期至"

#: 类目比对降级的固定文案（裁定 Q2-A）。**恒追加**在 `suggestions` 末尾。
_MISSING_CATEGORY_SUGGESTION: Final = "缺少申报类目，类目比对已转人工"

#: 字段映射的两个键名（逐字取自 `openapi.yaml` 的 `OcrField`）。写成常量是为了让
#: 「键名抄错」只有一个地方可能发生；MUST NOT 改成 snake_case（那是跨服务契约）。
_FIELD_NAME_KEY: Final = "fieldName"
_FIELD_VALUE_KEY: Final = "value"

#: 有效期判定的四个取值（工单 §Interfaces 钉死）。
type Validity = Literal["VALID", "EXPIRING", "EXPIRED", "UNKNOWN"]


@dataclass(frozen=True, slots=True)
class MatchOutcome:
    """有效期与类目比对的产物（工单 §Interfaces 钉死的四个字段）。

    `frozen` + `slots`：结果一旦产出即不可改，且是**值语义**（「同输入同输出」因此
    可以直接用相等断言）；它会被处理器映射进 `ocr_result`，下游顺手改一个字段
    会让「返回的判定」与「落库的判定」不再同源。

    **刻意不含任何字段值**：字段值是脱敏输出，本模块 MUST NOT 落库原值，
    产物里也不留副本（见模块 docstring §七）。
    """

    validity: Validity
    category_match: bool
    summary: str
    suggestions: tuple[str, ...]


def _find_valid_until_field(fields: Sequence[Mapping[str, Any]]) -> Mapping[str, Any] | None:
    """找出 `有效期至` 那一条字段；没有则返回 `None`。

    **按字段名精确相等判定**（两侧各去一次空白），MUST NOT 用「看起来相关」的子串匹配：
    本项目已五次栽在「键看起来相关」的表面特征上。代价是通道若返回带前缀的名字
    （如「证照有效期至」），这里会落 `UNKNOWN` + 转人工——那是**安全降级**，
    好过把别的日期误当成有效期（后者会静默给出错误的 `VALID` / `EXPIRED`）。
    """
    for field in fields:
        name = field.get(_FIELD_NAME_KEY)
        if isinstance(name, str) and name.strip() == VALID_UNTIL_FIELD_NAME:
            return field
    return None


def _parse_date(value: object) -> date | None:
    """把字段值解析成日期；解析不了返回 `None`（由调用方落 `UNKNOWN` 那一档）。

    只用 `datetime.date.fromisoformat`（工单指定）：通道的口径是 ISO 8601 日期。
    非字符串（`None` / 数字 / 结构）一律**不解析**——先 `str()` 再解析等于给
    「值缺失」和「值非法」编一个统一说辞，而数字一旦被字符串化就可能恰好通过
    （`20260701` 是合法的 ISO 8601 基本格式），那是把通道的形状错误洗成正常值。

    **这不是「静默吞异常」**：失败被翻译成 `UNKNOWN` + 一句给人工看的提示，
    正是规则表第五行**要求**的降级；降级看得见（`summary` / `suggestions`），
    不写日志、不改状态、也不会被当成「有效」放行。
    """
    if not isinstance(value, str):
        return None
    try:
        return date.fromisoformat(value.strip())
    except ValueError:
        return None


def _classify(
    fields: Sequence[Mapping[str, Any]], *, expiring_days: int, today: date
) -> tuple[Validity, str, tuple[str, ...]]:
    """规则表（模块 docstring §二）的唯一实现处：返回 `(validity, summary, 规则文案)`。

    判定顺序即 §二 的「先过期 → 再临期 → 否则有效」：三段区间因此互不重叠、无缝覆盖，
    且过期的结论永远优先于阈值比较（负阈值不会把它改写）。
    """
    field = _find_valid_until_field(fields)
    if field is None:
        return "UNKNOWN", "该证照类型无有效期字段", ("未识别到有效期字段，请人工核对",)

    valid_until = _parse_date(field.get(_FIELD_VALUE_KEY))
    if valid_until is None:
        return "UNKNOWN", "有效期格式无法识别", ("有效期格式无法识别，请人工核对",)

    if valid_until < today:
        return "EXPIRED", "证照已过期", ("证照已过期，请人工核对",)
    if valid_until < today + timedelta(days=expiring_days):
        return "EXPIRING", "证照即将到期", (f"有效期不足 {expiring_days} 天",)
    return "VALID", "证照在有效期内", ()


def evaluate_match(
    fields: Sequence[Mapping[str, Any]],
    *,
    doc_type: str,
    expiring_days: int,
    today: date,
) -> MatchOutcome:
    """比对一张证照的**有效期**与**经营类目**（工单 §Interfaces 钉死的签名）。

    - `fields`：**契约形状**的字段序列（键名 `fieldName` / `value` / `confidence`），
      即 `to_jsonable(ProviderResult.fields)` 的产物——本模块不 import 通道类型
      （契约 2，见模块 docstring §六）；
    - `doc_type`：证照类型。M1 **不用它做任何推断**（Q2-A：没有申报类目就没法比对，
      按 `doc_type` 猜类目属于「冒充比对结果」）；保留它是为了让调用方契约稳定，
      M2 做真比对时不必改签名；
    - `expiring_days`：`EXPIRING` 的预警窗口（天），来源只能是
      `Settings.cert_expiring_days`（裁定 R4，见模块 docstring §四）；
    - `today`：**调用方传入的**「今天」（纯函数 MUST NOT 读系统时钟）。

    返回值是 `MatchOutcome`；`category_match` 恒 `False` 且 `suggestions` 末尾恒追加
    Q2-A 的固定文案（见模块 docstring §三）。本函数**无 IO、无写库、不读时钟、
    不改入参**，同输入必得同输出。
    """
    validity, summary, rule_suggestions = _classify(
        fields, expiring_days=expiring_days, today=today
    )
    return MatchOutcome(
        validity=validity,
        category_match=False,
        summary=summary,
        # 顺序：有效期规则的文案在前，Q2-A 的降级说明**恒在最后**（用例钉住该口径）。
        suggestions=(*rule_suggestions, _MISSING_CATEGORY_SUGGESTION),
    )
