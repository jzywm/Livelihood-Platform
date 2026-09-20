# Review package 7496eeb..45c835e

## Commits

45c835e feat(aicore): 有效期比对与类目比对的诚实降级（阈值可配，默认 30 天）

## Stat

 services/aicore/.env.example                    |   7 +
 services/aicore/src/aicore/core/config.py       |  16 +
 services/aicore/src/aicore/service/ocr_match.py | 212 +++++++++-
 services/aicore/tests/unit/test_config.py       |  28 ++
 services/aicore/tests/unit/test_ocr_match.py    | 507 ++++++++++++++++++++++++
 5 files changed, 769 insertions(+), 1 deletion(-)

## Diff

```diff
diff --git a/services/aicore/.env.example b/services/aicore/.env.example
index 0e50cce..1823894 100644
--- a/services/aicore/.env.example
+++ b/services/aicore/.env.example
@@ -64,10 +64,17 @@ AICORE_CONCURRENCY_LIMIT=4
 AICORE_LEASE_MS=30000
 AICORE_MAX_RETRIES=3

 # 置信度分级阈值（Task 4.10；出处 er.md §5.7 L301「✅ 已定（2026-09-11）：
 # HIGH ≥0.9 / MEDIUM 0.7~0.9 / LOW <0.7 —— 已定档，工作台运营期可调」）。
 # 两个字段只改"两条线画在哪"；边界归属（c >= high ⇒ HIGH、c >= medium ⇒ MEDIUM、
 # confidence 为 None ⇒ 不判级 + 转人工兜底）是**规则**，不在配置里，见
 # src/aicore/service/task/confidence.py 的模块 docstring。
 AICORE_CONFIDENCE_HIGH=0.9
 AICORE_CONFIDENCE_MEDIUM=0.7
+
+# 证照有效期预警阈值（计划 5.4 / Task 4，裁定 R4：**可配，默认 30 天**）。
+# 判定口径见 src/aicore/service/ocr_match.py 的规则表：到期日 >= today+本值 ⇒ VALID；
+# today <= 到期日 < today+本值 ⇒ EXPIRING；到期日 < today ⇒ EXPIRED。
+# 契约 example 与 er.md 注释里的「90 天」是**示例文本、非规范**，MUST NOT 作为取值来源。
+# 取 0 = 关掉提前预警（只判有效/过期；到期日当天仍算有效）；负值被字段级校验拒绝。
+AICORE_CERT_EXPIRING_DAYS=30
diff --git a/services/aicore/src/aicore/core/config.py b/services/aicore/src/aicore/core/config.py
index 33874c9..4709cfc 100644
--- a/services/aicore/src/aicore/core/config.py
+++ b/services/aicore/src/aicore/core/config.py
@@ -432,20 +432,36 @@ class Settings(BaseSettings):
     confidence_high: float = Field(default=0.9, ge=0, le=1)
     """置信度分级的**高**档下界：`c >= 本值` ⇒ `HIGH`（`er.md:301`：HIGH ≥0.9）。"""

     confidence_medium: float = Field(default=0.7, ge=0, le=1)
     """置信度分级的**中**档下界：`0.7 <= c < confidence_high` ⇒ `MEDIUM`（`er.md:301`）。

     小于本值 ⇒ `LOW`；`confidence is None` ⇒ **不判级**且转人工兜底
     （控制者裁定，见 `service/task/confidence.py` 的模块 docstring §二）。
     """

+    # ---- 证照有效期预警阈值（计划 5.4 / Task 4；裁定 R4）----
+    cert_expiring_days: int = Field(default=30, ge=0)
+    """证照「即将到期」（`EXPIRING`）的预警窗口（天），`service/ocr_match.py` 的唯一阈值来源。
+
+    判定口径（`service/ocr_match.py` 的规则表）：`today + 本值 <= 到期日` ⇒ `VALID`；
+    `today <= 到期日 < today + 本值` ⇒ `EXPIRING`；`到期日 < today` ⇒ `EXPIRED`。
+
+    **为什么有默认值**：30 天是裁定 R4 的定档初值，与 `circuit_error_ratio` 那一档同性质
+    （平台已定初值 + 可配/可标定）。契约 `example` 与 `er.md` 注释里的「90 天」是
+    **示例文本、非规范**，MUST NOT 作为阈值来源。
+
+    **为什么是 `ge=0` 而不是 `ge=1`**：0 是合法配置——预警带为空，证照只判
+    `VALID` / `EXPIRED` 两档（等价于关掉提前预警，而到期日当天仍算有效）。
+    负值无意义（预警带为负），故在字段级拒绝，绝不带着它去比对。
+    """
+
     # ---- MySQL 派生属性（读写分离的地址口径；本组成组放置，见各属性 docstring）----
     @property
     def mysql_dsn(self) -> str:
         """可安全写日志的 MySQL 目标串（**不含口令**）。

         仅供日志与排障（例如启动时打印目标库）；真实连接由后续任务用
         `mysql_password` 单独拼接。MUST NOT 在本串里回填口令。
         """
         return (
             f"mysql+pymysql://{self.mysql_user}@{self.mysql_host}:{self.mysql_port}"
diff --git a/services/aicore/src/aicore/service/ocr_match.py b/services/aicore/src/aicore/service/ocr_match.py
index 418bfb2..bb92b93 100644
--- a/services/aicore/src/aicore/service/ocr_match.py
+++ b/services/aicore/src/aicore/service/ocr_match.py
@@ -1 +1,211 @@
-"""有效期与经营类目比对（纯函数）。第 4 组实现。"""
+"""有效期与经营类目比对（**纯函数**）。计划 5.4 / 工单 Task 4。
+
+## 一、本模块只做两件事
+
+1. **有效期判定**：从通道产出的字段里找 `有效期至`，解析成日期，与调用方传入的
+   `today`、`expiring_days` 比对，给出四个取值之一；
+2. **经营类目比对**：M1 **做不了**（见 §三），故**诚实降级**并在 `suggestions` 里说明。
+
+## 二、规则表（工单逐字；每一行都有用例）
+
+| 情形 | `validity` | `summary` |
+|---|---|---|
+| 字段存在且 `today + expiring_days <= 到期日` | `VALID` | 证照在有效期内 |
+| 字段存在且 `today <= 到期日 < today + expiring_days` | `EXPIRING` | 证照即将到期 |
+| 字段存在且 `到期日 < today` | `EXPIRED` | 证照已过期 |
+| 无 `有效期至` 字段（如检测报告）| `UNKNOWN` | 该证照类型无有效期字段 |
+| 值无法解析成日期 | `UNKNOWN` | 有效期格式无法识别 |
+
+`suggestions`（**有效期规则**那部分；Q2-A 的固定文案恒追加在最后）逐行是：
+
+1. 无；
+2. `("有效期不足 {expiring_days} 天",)`（天数取**传入的**窗口，不是写死的常量）；
+3. `("证照已过期，请人工核对",)`；
+4. `("未识别到有效期字段，请人工核对",)`；
+5. `("有效期格式无法识别，请人工核对",)`。
+
+**三段区间互不重叠**：判定顺序是「先过期 → 再临期 → 否则有效」。故 `expiring_days`
+取 0（配置层允许）时临期带为空、只剩有效/过期两档；取负值（配置层已用 `ge=0` 拦住，
+这里是纯函数的兜底口径）**也不会**把已过期的证照判成有效——过期优先于阈值比较。
+
+## 三、裁定 Q2-A：类目比对**诚实降级**（MUST NOT 冒充比对过）
+
+契约的 `OcrRequest`（`openapi.yaml:702-713`）**没有**「申报类目」入参 ⇒ M1 手里只有
+证照自己识别出的 `经营范围` / `许可范围`，**没有**可比对的另一方。裁定：
+
+- `category_match` **恒 `False`**；
+- 恒在 `suggestions` **末尾**追加一条固定文案：「缺少申报类目，类目比对已转人工」。
+
+**MUST NOT** 用任何自造规则（按 `doc_type` 猜类目、拿证照自己的经营范围自己和自己比、
+把「识别到了经营范围」当成「比对通过」）冒充比对结果：那会让下游以为比对真的发生过，
+而 `needsManualReview` 的置位（Task 3 的处理器按 `category_match is False` 判定）
+就不再触发。规则表 `suggestions` 列描述的是**有效期规则**的产出，Q2-A 那条**恒追加**，
+故 `VALID` 行的最终 `suggestions` 是 1 条而不是 0 条（两者说的是两件事，用例钉住了合成口径）。
+
+## 四、裁定 R4：阈值只从参数来
+
+`EXPIRING` 的窗口**可配，默认 30 天**，唯一来源是 `Settings.cert_expiring_days`
+（由调用方传进来）。契约 `example` 与 `er.md` 注释里的「90 天」是**示例文本、非规范**，
+MUST NOT 成为阈值来源。本模块**不读配置**（纯函数），也不内置默认值——
+没有默认值，就不存在第二份会漂移的口径。
+
+## 五、纯度（工单的 AST 断言 + 本项目的一贯取向）
+
+**无 IO、无写库、不读系统时钟**：`today` 必须由调用方传入。本模块因此可以在
+没有 MySQL / Redis / 系统时间的条件下被穷举测试，`EXPIRED` / `EXPIRING` 的边界
+也不会随「今天几号」漂移（这类不可复现正是本项目反复踩过的形态）。
+`doc_type` 在 M1 **不参与任何推断**（见 §三），保留它只为调用方契约稳定与 M2 真比对。
+
+## 六、分层（`.importlinter` 契约 2）
+
+`service` 只可与 `provider.base` 交互，而 `provider.results` **也在禁止之列**
+（契约把 `aicore.provider` **整包**列为 forbidden）。故本模块**只吃契约形状的映射**
+（`Mapping[str, Any]`，键名 `fieldName` / `value` / `confidence`，逐字取自
+`openapi.yaml` 的 `OcrField`），**MUST NOT** import 通道的 dataclass。
+调用方（处理器）把 `ProviderResult.fields` 过一遍 `to_jsonable` 即可。
+
+## 七、字段值已是脱敏输出
+
+`value` 是**脱敏后**的形态（`provider/mock.py::_masked_value`）。本模块
+**MUST NOT 反脱敏、MUST NOT 落库原值**：它只看值，产物（`MatchOutcome`）里
+不含任何字段值的副本——要看字段值请回 `ocr_result.fields_json`。
+"""
+
+from __future__ import annotations
+
+from collections.abc import Mapping, Sequence
+from dataclasses import dataclass
+from datetime import date, timedelta
+from typing import Any, Final, Literal
+
+__all__ = ["VALID_UNTIL_FIELD_NAME", "MatchOutcome", "evaluate_match"]
+
+#: 有效期字段名。**唯一出处**：判定、提示文案与用例都指向它。
+#:
+#: 为什么是模块常量而不是配置项：字段名是**通道契约**的一部分（`OcrField.fieldName`
+#: 由通道决定），不是可调参数；做成配置只会多出一条「配错了却没人知道」的路径。
+#: 它与 Mock 通道的实际产出一致（`provider/mock.py` 的三类证照字段模板与
+#: `_UNKNOWN_DOC_FIELD_NAMES` 都含它），该一致性由用例**现读通道输出**比对。
+VALID_UNTIL_FIELD_NAME: Final = "有效期至"
+
+#: 类目比对降级的固定文案（裁定 Q2-A）。**恒追加**在 `suggestions` 末尾。
+_MISSING_CATEGORY_SUGGESTION: Final = "缺少申报类目，类目比对已转人工"
+
+#: 字段映射的两个键名（逐字取自 `openapi.yaml` 的 `OcrField`）。写成常量是为了让
+#: 「键名抄错」只有一个地方可能发生；MUST NOT 改成 snake_case（那是跨服务契约）。
+_FIELD_NAME_KEY: Final = "fieldName"
+_FIELD_VALUE_KEY: Final = "value"
+
+#: 有效期判定的四个取值（工单 §Interfaces 钉死）。
+type Validity = Literal["VALID", "EXPIRING", "EXPIRED", "UNKNOWN"]
+
+
+@dataclass(frozen=True, slots=True)
+class MatchOutcome:
+    """有效期与类目比对的产物（工单 §Interfaces 钉死的四个字段）。
+
+    `frozen` + `slots`：结果一旦产出即不可改，且是**值语义**（「同输入同输出」因此
+    可以直接用相等断言）；它会被处理器映射进 `ocr_result`，下游顺手改一个字段
+    会让「返回的判定」与「落库的判定」不再同源。
+
+    **刻意不含任何字段值**：字段值是脱敏输出，本模块 MUST NOT 落库原值，
+    产物里也不留副本（见模块 docstring §七）。
+    """
+
+    validity: Validity
+    category_match: bool
+    summary: str
+    suggestions: tuple[str, ...]
+
+
+def _find_valid_until_field(fields: Sequence[Mapping[str, Any]]) -> Mapping[str, Any] | None:
+    """找出 `有效期至` 那一条字段；没有则返回 `None`。
+
+    **按字段名精确相等判定**（两侧各去一次空白），MUST NOT 用「看起来相关」的子串匹配：
+    本项目已五次栽在「键看起来相关」的表面特征上。代价是通道若返回带前缀的名字
+    （如「证照有效期至」），这里会落 `UNKNOWN` + 转人工——那是**安全降级**，
+    好过把别的日期误当成有效期（后者会静默给出错误的 `VALID` / `EXPIRED`）。
+    """
+    for field in fields:
+        name = field.get(_FIELD_NAME_KEY)
+        if isinstance(name, str) and name.strip() == VALID_UNTIL_FIELD_NAME:
+            return field
+    return None
+
+
+def _parse_date(value: object) -> date | None:
+    """把字段值解析成日期；解析不了返回 `None`（由调用方落 `UNKNOWN` 那一档）。
+
+    只用 `datetime.date.fromisoformat`（工单指定）：通道的口径是 ISO 8601 日期。
+    非字符串（`None` / 数字 / 结构）一律**不解析**——先 `str()` 再解析等于给
+    「值缺失」和「值非法」编一个统一说辞，而数字一旦被字符串化就可能恰好通过
+    （`20260701` 是合法的 ISO 8601 基本格式），那是把通道的形状错误洗成正常值。
+
+    **这不是「静默吞异常」**：失败被翻译成 `UNKNOWN` + 一句给人工看的提示，
+    正是规则表第五行**要求**的降级；降级看得见（`summary` / `suggestions`），
+    不写日志、不改状态、也不会被当成「有效」放行。
+    """
+    if not isinstance(value, str):
+        return None
+    try:
+        return date.fromisoformat(value.strip())
+    except ValueError:
+        return None
+
+
+def _classify(
+    fields: Sequence[Mapping[str, Any]], *, expiring_days: int, today: date
+) -> tuple[Validity, str, tuple[str, ...]]:
+    """规则表（模块 docstring §二）的唯一实现处：返回 `(validity, summary, 规则文案)`。
+
+    判定顺序即 §二 的「先过期 → 再临期 → 否则有效」：三段区间因此互不重叠、无缝覆盖，
+    且过期的结论永远优先于阈值比较（负阈值不会把它改写）。
+    """
+    field = _find_valid_until_field(fields)
+    if field is None:
+        return "UNKNOWN", "该证照类型无有效期字段", ("未识别到有效期字段，请人工核对",)
+
+    valid_until = _parse_date(field.get(_FIELD_VALUE_KEY))
+    if valid_until is None:
+        return "UNKNOWN", "有效期格式无法识别", ("有效期格式无法识别，请人工核对",)
+
+    if valid_until < today:
+        return "EXPIRED", "证照已过期", ("证照已过期，请人工核对",)
+    if valid_until < today + timedelta(days=expiring_days):
+        return "EXPIRING", "证照即将到期", (f"有效期不足 {expiring_days} 天",)
+    return "VALID", "证照在有效期内", ()
+
+
+def evaluate_match(
+    fields: Sequence[Mapping[str, Any]],
+    *,
+    doc_type: str,
+    expiring_days: int,
+    today: date,
+) -> MatchOutcome:
+    """比对一张证照的**有效期**与**经营类目**（工单 §Interfaces 钉死的签名）。
+
+    - `fields`：**契约形状**的字段序列（键名 `fieldName` / `value` / `confidence`），
+      即 `to_jsonable(ProviderResult.fields)` 的产物——本模块不 import 通道类型
+      （契约 2，见模块 docstring §六）；
+    - `doc_type`：证照类型。M1 **不用它做任何推断**（Q2-A：没有申报类目就没法比对，
+      按 `doc_type` 猜类目属于「冒充比对结果」）；保留它是为了让调用方契约稳定，
+      M2 做真比对时不必改签名；
+    - `expiring_days`：`EXPIRING` 的预警窗口（天），来源只能是
+      `Settings.cert_expiring_days`（裁定 R4，见模块 docstring §四）；
+    - `today`：**调用方传入的**「今天」（纯函数 MUST NOT 读系统时钟）。
+
+    返回值是 `MatchOutcome`；`category_match` 恒 `False` 且 `suggestions` 末尾恒追加
+    Q2-A 的固定文案（见模块 docstring §三）。本函数**无 IO、无写库、不读时钟、
+    不改入参**，同输入必得同输出。
+    """
+    validity, summary, rule_suggestions = _classify(
+        fields, expiring_days=expiring_days, today=today
+    )
+    return MatchOutcome(
+        validity=validity,
+        category_match=False,
+        summary=summary,
+        # 顺序：有效期规则的文案在前，Q2-A 的降级说明**恒在最后**（用例钉住该口径）。
+        suggestions=(*rule_suggestions, _MISSING_CATEGORY_SUGGESTION),
+    )
diff --git a/services/aicore/tests/unit/test_config.py b/services/aicore/tests/unit/test_config.py
index d90cc79..17ae33b 100644
--- a/services/aicore/tests/unit/test_config.py
+++ b/services/aicore/tests/unit/test_config.py
@@ -68,20 +68,22 @@ EXPECTED_FIELDS = frozenset(
         "ai_call_timeout_s",
         "provider_max_retries",
         "circuit_error_ratio",
         "circuit_cooldown_s",
         # Task 4.10 的置信度分级两项（`er.md:301` 已定档 0.9 / 0.7，可配）。
         "confidence_high",
         "confidence_medium",
         # Task 2（计划 5.1）的脱敏等待上界：文档未规定数字，故与 4.3 的四项护栏同档
         # （有默认值、可覆盖、可标定）。
         "desensitize_timeout_s",
+        # 计划 5.4（Task 4）的证照有效期预警阈值：裁定 R4 定档初值 30 天，可配。
+        "cert_expiring_days",
     }
 )

 # 必填字段：MUST NOT 给默认值（硬规则 1）。
 # 连接池两项（Task 3.4）在列：容量是**部署决策**，给默认值等于替运维做决定，
 # 且「以为配了其实没配」会表现为连接耗尽——故与其它必填项同一档。
 # 只读地址两项**刻意不在列**：它们是可选能力（None = 没有独立从库），
 # 若定为必填，任何单实例环境都得把主库地址再写一遍——那是形式主义而非安全。
 REQUIRED_FIELDS = (
     "mysql_host",
@@ -244,20 +246,46 @@ def test_defaults_are_applied_when_only_required_values_given(
     assert settings.redis_db == 0
     assert settings.deepseek_api_key is None
     assert settings.budget_alert_ratio == 0.8
     assert settings.budget_degrade_ratio == 1.0
     assert settings.concurrency_limit == 4
     assert settings.lease_ms == 30000
     assert settings.max_retries == 3
     # Task 4.10：置信度分级阈值走 `er.md:301` 的已定档值（0.9 / 0.7）。
     assert settings.confidence_high == 0.9
     assert settings.confidence_medium == 0.7
+    # 计划 5.4（Task 4）：证照有效期预警窗口的定档初值 30 天（裁定 R4）。
+    assert settings.cert_expiring_days == 30
+
+
+def test_cert_expiring_days_is_configurable_and_rejects_negative_values(
+    monkeypatch: pytest.MonkeyPatch,
+) -> None:
+    """计划 5.4 的预警阈值：可从环境覆盖、`0` 合法（关掉提前预警）、负值字段级拒绝。
+
+    为什么要专门守负值：`ocr_match.evaluate_match` 是纯函数、不读配置，
+    配置层是**唯一**能拦住「预警带为负」的地方。漏拦的后果不是报错而是
+    一段没有意义的窗口（负带为空），而运营以为自己配了「提前 N 天预警」。
+    """
+    overridden = build_settings(
+        monkeypatch, env_extra={"AICORE_CERT_EXPIRING_DAYS": "60"}
+    )
+    assert overridden.cert_expiring_days == 60
+
+    # 0 = 关掉提前预警（证照只判有效 / 过期）——合法配置，MUST NOT 被当成配错。
+    assert build_settings(monkeypatch, cert_expiring_days=0).cert_expiring_days == 0
+
+    with pytest.raises(ValidationError) as excinfo:
+        build_settings(monkeypatch, cert_expiring_days=-1)
+    assert [err["loc"] for err in excinfo.value.errors()] == [("cert_expiring_days",)], (
+        "负阈值必须是**字段级**错误并点名该字段，而不是让服务带着它起来"
+    )


 def test_confidence_thresholds_reject_a_reversed_pair(
     monkeypatch: pytest.MonkeyPatch,
 ) -> None:
     """`confidence_medium > confidence_high` → 拒绝启动（跨字段规则 `confidence-order`）。

     与 `budget_degrade_ratio < budget_alert_ratio` 同一档：两个字段各自都在 `[0, 1]` 内，
     字段级校验看不出它们**相对**错了；而反序的后果是"中档区间变空 + `high` 以下一段被判成
     HIGH"——运营以为改了中档线，实际得到了另一个档位表，现场没有任何信号。
diff --git a/services/aicore/tests/unit/test_ocr_match.py b/services/aicore/tests/unit/test_ocr_match.py
new file mode 100644
index 0000000..1a67038
--- /dev/null
+++ b/services/aicore/tests/unit/test_ocr_match.py
@@ -0,0 +1,507 @@
+"""`service/ocr_match.py`（计划 5.4：有效期与经营类目比对）的纯函数用例。
+
+本文件钉住四件事：
+
+1. **规则表五种情形**（工单 §规则）：`VALID` / `EXPIRING` / `EXPIRED` /
+   无有效期字段 ⇒ `UNKNOWN` / 值无法解析 ⇒ `UNKNOWN`；
+2. **裁定 Q2-A 的诚实降级**：`category_match` 恒 `False`，并恒追加工单规定的固定文案。
+   用例特意喂「经营范围」这种一看就像类目的字段，仍必须是 `False`——任何
+   「按 `doc_type` 猜类目」或「拿证照自己的经营范围自己和自己比」的自造规则都会在此变红；
+3. **裁定 R4**：`EXPIRING` 阈值**可注入且随参数变化**（同一张证照 60 天阈值判临期、
+   10 天阈值判有效）——硬编码常量或忽略参数都过不了这条；
+4. **纯度**：同输入同输出 + AST 正面断言（不 import `repository` / `provider`、
+   源码里不出现时钟读取），并给守卫本身一份「能判红」的证据
+   （`test_purity_guards_discriminate_on_mutants`，合成变异样本）。
+
+## 期望值的出处
+
+- `summary` / `suggestions` 的期望值**逐字取自工单的规则表**，在本文件里写死：
+  MUST NOT 从被测模块 import 常量来比对——否则实现改一个字，用例跟着变绿。
+- `VALID_UNTIL_FIELD_NAME` 是字段名字面量的**唯一**出处，用例只能 import 它；
+  但它「是不是 Mock 通道真的会产出的字段名」不能靠这句话自证，故
+  `test_field_name_matches_the_mock_channel_output` **现读通道输出**比对
+  （工单要求：用例从 Mock 输出里现读比对，MUST NOT 两处各写一份）。
+  同理，`test_channel_output_is_a_contract_shaped_mapping` 把通道**真实产出**
+  （过一遍 `to_jsonable`，键名即 `openapi.yaml` 的 `OcrField`）喂进被测函数。
+
+## suggestions 的合成口径（本文件显式钉住的一条裁定后果）
+
+工单规则表的 `suggestions` 列是**有效期规则**的产出；Q2-A 的固定文案
+「缺少申报类目，类目比对已转人工」**恒追加在后**（`category_match` 恒 `False`）。
+于是 `VALID` 行的最终 `suggestions` 是 1 条而不是规则表里那个 `()`——
+两者都对，说的是两件事，本文件按「规则文案在前、类目降级文案恒在最后」断言。
+"""
+
+from __future__ import annotations
+
+import ast
+from dataclasses import FrozenInstanceError
+from datetime import date
+from pathlib import Path
+
+import pytest
+
+from aicore.core.config import Settings
+from aicore.provider.mock import MockOcrProvider
+from aicore.provider.results import to_jsonable
+from aicore.service.ocr_match import (
+    VALID_UNTIL_FIELD_NAME,
+    MatchOutcome,
+    evaluate_match,
+)
+
+SRC = Path(__file__).resolve().parents[2] / "src" / "aicore"
+OCR_MATCH_PATH = SRC / "service" / "ocr_match.py"
+
+#: 固定「今天」：纯函数 MUST NOT 读系统时钟，故每一处都显式传入。
+TODAY = date(2026, 7, 1)
+
+#: Q2-A 的固定文案（工单逐字），在用例里独立写出（不从被测模块 import）。
+MISSING_CATEGORY_SUGGESTION = "缺少申报类目，类目比对已转人工"
+
+#: Mock 通道的入参（与 `tests/unit/test_provider_mock.py` 用同一个键）。
+MOCK_IMAGE_KEY = "cert/oss/2026/01/abc123.jpg"
+
+#: 契约 2 禁止的 import 根：service 层只可与 `provider.base` 交互，本模块一个都不需要。
+_FORBIDDEN_IMPORT_ROOTS = ("aicore.repository", "aicore.provider")
+
+#: 相对 import（`from ..provider import base`）里的被导入包名：字面量不含 `aicore.` 前缀，
+#: 只查绝对前缀会漏掉这种写法，故单独列一份。
+_FORBIDDEN_RELATIVE_ROOTS = frozenset({"provider", "repository"})
+
+#: 时钟读取的方法名（`date` / `datetime` 上的三类读法）。
+_CLOCK_READ_ATTRS = ("now", "utcnow", "today")
+
+
+def _contract_field(value: object, *, name: str = VALID_UNTIL_FIELD_NAME) -> dict[str, object]:
+    """一条**契约形状**的字段（键名逐字取自 `openapi.yaml` 的 `OcrField`）。
+
+    service 侧只吃 `Mapping[str, Any]`，MUST NOT import 通道的 dataclass
+    （`.importlinter` 契约 2）；本辅助函数产出的正是那种映射。
+    """
+    return {"fieldName": name, "value": value, "confidence": 0.95}
+
+
+def _forbidden_import_from(node: ast.ImportFrom) -> list[str]:
+    """`ImportFrom` 的违规判定：绝对写法查前缀，相对写法查被导入包的第一段。"""
+    module = node.module or ""
+    if node.level > 0:
+        if module.split(".")[0] in _FORBIDDEN_RELATIVE_ROOTS:
+            return [f"{'.' * node.level}{module}"]
+        return []
+    if module.startswith(_FORBIDDEN_IMPORT_ROOTS):
+        return [module]
+    return []
+
+
+def find_forbidden_service_imports(source: str) -> list[str]:
+    """返回源码里违反契约 2 的 import（绝对与**相对**两种写法都要抓）。
+
+    比工单片段多守一处：`from ..provider import base` 这类相对 import 的字面量里
+    没有 `aicore.` 前缀，只查 `alias.name` 会漏掉它。相对层级 `level > 0` 时
+    `module` 就是被导入包的第一段（`provider` / `repository`）。
+    """
+    hits: list[str] = []
+    for node in ast.walk(ast.parse(source)):
+        if isinstance(node, ast.Import):
+            hits.extend(
+                alias.name for alias in node.names if alias.name.startswith(_FORBIDDEN_IMPORT_ROOTS)
+            )
+        elif isinstance(node, ast.ImportFrom):
+            hits.extend(_forbidden_import_from(node))
+    return hits
+
+
+def find_clock_reads(source: str) -> list[str]:
+    """返回源码里的**时钟读取调用**（`<X>.now()` / `<X>.utcnow()` / `<X>.today()`）。
+
+    按 AST 调用形状判定，而不是子串扫描：子串判据会被一句「不要用 ……」的注释假红，
+    也会被 `_now = None` 之类的写法绕过。这里只认真正的属性调用，
+    `d.today` 这种**取属性**（无调用）不算——判据必须对准「读了时钟」这个行为。
+    """
+    hits: list[str] = []
+    for node in ast.walk(ast.parse(source)):
+        func = node.func if isinstance(node, ast.Call) else None
+        if isinstance(func, ast.Attribute) and func.attr in _CLOCK_READ_ATTRS:
+            hits.append(f"{ast.unparse(func)}()")
+    return hits
+
+
+# ---------------------------------------------------------------------------
+# 1. 规则表（工单 §规则；表里每一行都有用例）
+# ---------------------------------------------------------------------------
+
+
+@pytest.mark.parametrize(
+    ("valid_until", "today", "expected"),
+    [
+        ("2030-12-31", date(2026, 7, 1), "VALID"),
+        ("2026-07-20", date(2026, 7, 1), "EXPIRING"),   # 19 天后到期 < 30 天阈值
+        ("2026-06-30", date(2026, 7, 1), "EXPIRED"),
+    ],
+)
+def test_validity_boundaries(valid_until: str, today: date, expected: str) -> None:
+    """工单 Step 1 给定的验收断言（逐字保留，作为「今天就能红」的接受标准）。"""
+    outcome = evaluate_match([{"fieldName": VALID_UNTIL_FIELD_NAME, "value": valid_until,
+                               "confidence": 0.95}], doc_type="BUSINESS_LICENSE",
+                             expiring_days=30, today=today)
+    assert outcome.validity == expected
+
+
+@pytest.mark.parametrize(
+    ("valid_until", "expected_validity", "expected_summary", "rule_suggestions"),
+    [
+        ("2030-12-31", "VALID", "证照在有效期内", ()),
+        ("2026-07-20", "EXPIRING", "证照即将到期", ("有效期不足 30 天",)),
+        ("2026-06-30", "EXPIRED", "证照已过期", ("证照已过期，请人工核对",)),
+    ],
+)
+def test_rule_table_rows_for_a_present_and_parsable_valid_until(
+    valid_until: str,
+    expected_validity: str,
+    expected_summary: str,
+    rule_suggestions: tuple[str, ...],
+) -> None:
+    """规则表前三行：`validity` / `summary` / `suggestions` 三项逐字对齐。
+
+    `suggestions` 的期望是「规则文案 + Q2-A 恒追加的那条」（见模块 docstring 末节）。
+    """
+    outcome = evaluate_match(
+        [_contract_field(valid_until)],
+        doc_type="BUSINESS_LICENSE",
+        expiring_days=30,
+        today=TODAY,
+    )
+    assert outcome.validity == expected_validity
+    assert outcome.summary == expected_summary
+    assert outcome.suggestions == (*rule_suggestions, MISSING_CATEGORY_SUGGESTION)
+
+
+def test_missing_valid_until_field_is_unknown_and_says_why() -> None:
+    """规则表第四行：没有 `有效期至` 字段（如检测报告）⇒ `UNKNOWN` + 转人工。"""
+    fields = [
+        {"fieldName": "报告编号", "value": "BG2026****01", "confidence": 0.9},
+        {"fieldName": "检测结论", "value": "所检项目符合示例标准要求", "confidence": 0.9},
+    ]
+    outcome = evaluate_match(fields, doc_type="INSPECTION_REPORT", expiring_days=30, today=TODAY)
+    assert outcome.validity == "UNKNOWN"
+    assert outcome.summary == "该证照类型无有效期字段"
+    assert outcome.suggestions == ("未识别到有效期字段，请人工核对", MISSING_CATEGORY_SUGGESTION)
+
+
+def test_empty_field_list_is_unknown_not_valid() -> None:
+    """空字段集**不是**「有效」：没有可核的有效期 ⇒ `UNKNOWN`（保守兜底，MUST NOT 默认放行）。"""
+    outcome = evaluate_match([], doc_type="PERMIT", expiring_days=30, today=TODAY)
+    assert outcome.validity == "UNKNOWN"
+    assert outcome.summary == "该证照类型无有效期字段"
+
+
+@pytest.mark.parametrize(
+    "bad_value",
+    [
+        "",                      # 空值（契约域要求非空，通道理论上不会给）
+        "2026-13-45",            # 月份/日越界
+        "2026年7月20日",          # 中文写法：不是 ISO 8601
+        "2030/12/31",            # 斜杠分隔：不是 ISO 8601
+        "****-**-**",            # 脱敏形态（日期被打星号）
+        "2026-07-01T00:00:00",   # 带时间的 ISO 8601：`date.fromisoformat` 不接受
+        20260701,                # 非字符串（int）：形状就是错的
+        None,                    # 缺失值
+    ],
+)
+def test_unparsable_valid_until_is_unknown_and_says_why(bad_value: object) -> None:
+    """规则表第五行：值无法解析成日期 ⇒ `UNKNOWN` + 转人工（MUST NOT 猜一个日期）。"""
+    outcome = evaluate_match(
+        [_contract_field(bad_value)],
+        doc_type="BUSINESS_LICENSE",
+        expiring_days=30,
+        today=TODAY,
+    )
+    assert outcome.validity == "UNKNOWN"
+    assert outcome.summary == "有效期格式无法识别"
+    assert outcome.suggestions == ("有效期格式无法识别，请人工核对", MISSING_CATEGORY_SUGGESTION)
+
+
+def test_field_without_a_confidence_key_is_still_accepted() -> None:
+    """字段映射可以有 `confidence`，也可以没有：有效期判定与置信度无关。"""
+    outcome = evaluate_match(
+        [{"fieldName": VALID_UNTIL_FIELD_NAME, "value": "2030-12-31"}],
+        doc_type="BUSINESS_LICENSE",
+        expiring_days=30,
+        today=TODAY,
+    )
+    assert outcome.validity == "VALID"
+    assert outcome.suggestions == (MISSING_CATEGORY_SUGGESTION,)
+
+
+@pytest.mark.parametrize(
+    ("valid_until", "expiring_days", "expected"),
+    [
+        ("2026-07-31", 30, "VALID"),     # 到期日 == today + 30 ⇒ 归 VALID（表里是 `<=`）
+        ("2026-07-30", 30, "EXPIRING"),  # 少一天 ⇒ EXPIRING（半开区间，边界只归一侧）
+        ("2026-07-01", 0, "VALID"),      # 窗口为 0：到期日当天仍算有效
+        ("2026-06-30", 0, "EXPIRED"),    # 差一天即过期
+        ("2026-06-30", -5, "EXPIRED"),   # 负阈值（配置层已用 ge=0 拦住）不得把已过期判成有效
+    ],
+)
+def test_band_edges_are_half_open_and_expired_wins(
+    valid_until: str, expiring_days: int, expected: str
+) -> None:
+    """边界归属：三段区间互不重叠、无缝覆盖；`EXPIRED` 的判定优先于阈值比较。
+
+    负阈值那一行是本用例的判别核心：若实现先算 `到期日 < today + 阈值` 再算过期，
+    一条**已经过期**的证照会掉进 `VALID`（静默放行过期证照）。
+    """
+    outcome = evaluate_match(
+        [_contract_field(valid_until)],
+        doc_type="BUSINESS_LICENSE",
+        expiring_days=expiring_days,
+        today=TODAY,
+    )
+    assert outcome.validity == expected
+
+
+# ---------------------------------------------------------------------------
+# 2. 裁定 R4：阈值可配、随参数变化（行为判据）
+# ---------------------------------------------------------------------------
+
+
+def test_expiring_threshold_is_a_parameter_not_a_hardcoded_constant() -> None:
+    """裁定 R4：阈值只从参数（进而从 `Settings.cert_expiring_days`）来 —— 用**行为**钉住。
+
+    **为什么不用 `assert "90" not in source` 这种字符串判据**（本计划初稿曾那么写）：
+    ① 它是**表面特征**判据，不是出处判据 —— 一句"不要写成 90 天"的注释就能让它假红，
+    而把 90 换成 `_NINETY` 又会让它假绿；② 本项目已五次栽在"键看起来相关的表面特征"上
+    （台账 README 第 3 条）。
+    行为判据同时守两件事：阈值**可注入**、且**随参数变化**（硬编码常量过不了这一条）。
+    """
+    fields = [{"fieldName": VALID_UNTIL_FIELD_NAME, "value": "2026-08-01", "confidence": 0.95}]
+    loose = evaluate_match(
+        fields, doc_type="BUSINESS_LICENSE", expiring_days=60, today=date(2026, 7, 1)
+    )
+    strict = evaluate_match(
+        fields, doc_type="BUSINESS_LICENSE", expiring_days=10, today=date(2026, 7, 1)
+    )
+    assert (loose.validity, strict.validity) == ("EXPIRING", "VALID"), (
+        "同一张证照在 60 天阈值下应判临期、在 10 天阈值下应判有效："
+        "两档结论相同 ⇒ 阈值没有被真正使用（硬编码或参数被忽略）"
+    )
+
+
+def test_expiring_suggestion_carries_the_injected_threshold() -> None:
+    """提示文案里的天数必须是**传入的那个值**：写死 `30` 的实现过不了本条。"""
+    outcome = evaluate_match(
+        [_contract_field("2026-08-01")],
+        doc_type="BUSINESS_LICENSE",
+        expiring_days=60,
+        today=TODAY,
+    )
+    assert outcome.validity == "EXPIRING"
+    assert "有效期不足 60 天" in outcome.suggestions
+
+
+def test_settings_is_the_threshold_source_and_its_default_is_thirty_days() -> None:
+    """R4 的**出处**判据：阈值来自 `Settings.cert_expiring_days`（定档初值 30 天）。
+
+    只读 `model_fields` 的默认值而不构造 `Settings`：构造需要一堆必填环境变量，
+    而本条要断言的只是「这个字段存在、默认 30」（与 `test_confidence.py` 的手法同款）。
+    30 是**裁定 R4 的定档初值**，逐字取自工单；契约 `example` 与 `er.md` 注释里的
+    「90 天」是示例文本、非规范，MUST NOT 作为阈值来源。
+    """
+    configured = Settings.model_fields["cert_expiring_days"].default
+    assert configured == 30
+
+    outcome = evaluate_match(
+        [_contract_field("2026-07-20")],
+        doc_type="BUSINESS_LICENSE",
+        expiring_days=int(configured),
+        today=TODAY,
+    )
+    assert outcome.validity == "EXPIRING"
+
+
+# ---------------------------------------------------------------------------
+# 3. 裁定 Q2-A：类目比对诚实降级（不许装作比对过）
+# ---------------------------------------------------------------------------
+
+
+@pytest.mark.parametrize(
+    "doc_type",
+    ["BUSINESS_LICENSE", "LICENSE", "INSPECTION_REPORT", "PERMIT", "UNRECOGNIZED_DOC"],
+)
+def test_category_match_is_honestly_false_and_says_why(doc_type: str) -> None:
+    """Q2-A：没有申报类目入参 ⇒ 不许装作比对过（每个 doc_type 都一样）。"""
+    outcome = evaluate_match([], doc_type=doc_type, expiring_days=30, today=TODAY)
+    assert outcome.category_match is False
+    assert outcome.suggestions.count(MISSING_CATEGORY_SUGGESTION) == 1
+
+
+def test_a_scope_field_in_the_payload_does_not_fabricate_a_category_match() -> None:
+    """Q2-A 的判别核心：**字段里就有**经营范围时，`category_match` 仍必须是 `False`。
+
+    契约的 `OcrRequest`（`openapi.yaml:702-713`）没有「申报类目」入参，M1 无从比对；
+    「拿证照上的经营范围自己和自己比」「按 `doc_type` 猜一个类目」都属于**冒充比对结果**
+    （工单 MUST NOT），任何这类自造规则都会让本用例变红。
+    """
+    fields = [
+        {
+            "fieldName": "经营范围",
+            "value": "食品销售；餐饮服务（依法须经批准的项目除外）",
+            "confidence": 0.9,
+        },
+        _contract_field("2030-12-31"),
+    ]
+    outcome = evaluate_match(fields, doc_type="BUSINESS_LICENSE", expiring_days=30, today=TODAY)
+    assert outcome.category_match is False
+    assert outcome.suggestions == (MISSING_CATEGORY_SUGGESTION,), (
+        "有效期判 VALID ⇒ 规则文案为空，剩下的恰好是 Q2-A 那一条固定文案"
+    )
+
+
+def test_outcome_is_an_immutable_value_object() -> None:
+    """结果对象一旦产出即不可改（`frozen`），且不携带 `__dict__`（`slots`）。
+
+    下游顺手改一个字段会让「返回的判定」与「落库/留痕的判定」不同源；
+    纯函数的同输入同输出也依赖值语义（相等即同值）。
+    """
+    outcome = evaluate_match([], doc_type="PERMIT", expiring_days=30, today=TODAY)
+    assert isinstance(outcome, MatchOutcome)
+    with pytest.raises(FrozenInstanceError):
+        outcome.validity = "VALID"  # type: ignore[misc]
+    assert not hasattr(outcome, "__dict__"), "slots=True 的结果对象不应有 __dict__"
+
+
+# ---------------------------------------------------------------------------
+# 4. 纯度：同输入同输出 + AST 正面断言 + 守卫自身的判别力
+# ---------------------------------------------------------------------------
+
+
+def test_matcher_is_pure_no_io_and_no_clock() -> None:
+    """纯函数判据：同输入同输出；签名里没有任何 IO/时钟入口（AST 正面断言）。"""
+    fields = [_contract_field("2030-12-31")]
+    first = evaluate_match(fields, doc_type="PERMIT", expiring_days=30, today=date(2026, 7, 1))
+    second = evaluate_match(fields, doc_type="PERMIT", expiring_days=30, today=date(2026, 7, 1))
+    assert first == second
+
+    source = OCR_MATCH_PATH.read_text(encoding="utf-8")
+    # 工单给定的两条子串断言（逐字保留）：源码里不出现时钟读取的写法。
+    assert "datetime.now" not in source and "date.today" not in source
+    # 更强的口径：按 AST 判「有没有真的 import 邻居层 / 真的调用时钟」。
+    assert find_forbidden_service_imports(source) == []
+    assert find_clock_reads(source) == []
+
+
+def test_purity_guards_discriminate_on_mutants() -> None:
+    """判别力自证：守卫必须能判红**真的**违规样本，而不是「真文件恰好干净」。
+
+    没有这一步，上面那条 `== []` 既可能是「守卫在工作」，也可能是「守卫恒返回空」——
+    两者在绿的时候长得一模一样。
+    """
+    mutants: dict[str, str] = {
+        "绝对 import provider": "from aicore.provider.results import OcrField\n",
+        "相对 import provider": "from ..provider import base\n",
+        "绝对 import repository": "import aicore.repository.task_store\n",
+        "相对 import repository": "from ..repository import task_repo\n",
+        "import provider 门面": "import aicore.provider\n",
+        "date 上的 today 调用": (
+            "from datetime import date\n"
+            "\n"
+            "\n"
+            "def f() -> date:\n"
+            "    return date.today()\n"
+        ),
+        "datetime 上的 now 调用": (
+            "import datetime\n"
+            "\n"
+            "\n"
+            "def f() -> datetime.datetime:\n"
+            "    return datetime.datetime.now()\n"
+        ),
+    }
+    for label, mutant in mutants.items():
+        flagged = find_forbidden_service_imports(mutant) or find_clock_reads(mutant)
+        assert flagged, f"守卫漏判了变异样本：{label}"
+
+    clean = (
+        "from datetime import date, timedelta\n\n\n"
+        "def f(day: date, window: int) -> date:\n"
+        "    return day + timedelta(days=window)\n"
+    )
+    assert find_forbidden_service_imports(clean) == []
+    assert find_clock_reads(clean) == []
+
+
+# ---------------------------------------------------------------------------
+# 5. 与真通道对齐：字段名现读比对 + 通道输出可直接喂进被测函数
+# ---------------------------------------------------------------------------
+
+
+async def test_field_name_matches_the_mock_channel_output() -> None:
+    """`VALID_UNTIL_FIELD_NAME` 的**唯一出处**判据：Mock 通道真的用这个名字。
+
+    工单要求「用例从 Mock 输出里现读比对，MUST NOT 两处各写一份」——故这里**不写**
+    那个中文字面量，而是拿通道**实际产出**的 `fieldName` 集合来比对。
+    同时把规则表第四行的例子（检测报告）钉在通道输出上：`INSPECTION_REPORT` 的字段集
+    **不含**有效期字段 ⇒ 该情形必然走 `UNKNOWN`（不是实现猜的）。
+    """
+    recognized: dict[str, tuple[str, ...]] = {}
+    for doc_type in ("BUSINESS_LICENSE", "LICENSE", "INSPECTION_REPORT", "UNRECOGNIZED_DOC"):
+        result = await MockOcrProvider().recognize(
+            image_key=MOCK_IMAGE_KEY, doc_type=doc_type, timeout_s=1.0
+        )
+        fields = result.fields
+        assert fields is not None, f"{doc_type} 的通道输出没有 fields 载荷"
+        recognized[doc_type] = tuple(field.fieldName for field in fields)
+
+    for doc_type in ("BUSINESS_LICENSE", "LICENSE", "UNRECOGNIZED_DOC"):
+        assert VALID_UNTIL_FIELD_NAME in recognized[doc_type], (
+            f"Mock 通道对 {doc_type} 不产出 {VALID_UNTIL_FIELD_NAME}："
+            f"被测常量与该通道口径已经对不上（实际字段：{recognized[doc_type]}）"
+        )
+    assert VALID_UNTIL_FIELD_NAME not in recognized["INSPECTION_REPORT"], (
+        f"检测报告竟然产出了有效期字段：{recognized['INSPECTION_REPORT']}——"
+        f"规则表第四行的例子随之失效，必须重新核对"
+    )
+
+
+@pytest.mark.parametrize("doc_type", ["BUSINESS_LICENSE", "LICENSE", "UNRECOGNIZED_DOC"])
+async def test_channel_output_is_a_contract_shaped_mapping(doc_type: str) -> None:
+    """通道真实产出 → `to_jsonable` → 直接喂进 `evaluate_match`（无需 import 通道类型）。
+
+    这条把「service 只吃契约形状的映射」从注释变成可跑的事实：
+    键名写错（如 `field_name` 这种 snake_case 写法）时，本用例会以
+    「找不到有效期字段 ⇒ UNKNOWN」失败，而不是静默降级成「无有效期字段」。
+
+    窗口取 0、`today` 取 `2026-01-01`：Mock 的日期恒落在 2026~2028 年（见
+    `provider/mock.py::_masked_value`），故**任何** doc_type 的产出都必然 `VALID`——
+    这条断言不依赖摘要派生出的具体月日，因而不会因哈希/日期取值而假红。
+    """
+    result = await MockOcrProvider().recognize(
+        image_key=MOCK_IMAGE_KEY, doc_type=doc_type, timeout_s=1.0
+    )
+    payload = to_jsonable(result.fields)
+    assert isinstance(payload, list)
+    for field in payload:
+        assert set(field) == {"fieldName", "value", "confidence"}, (
+            f"字段键名与 openapi.yaml 的 OcrField 不一致：{sorted(field)}"
+        )
+
+    outcome = evaluate_match(payload, doc_type=doc_type, expiring_days=0, today=date(2026, 1, 1))
+    assert outcome.validity == "VALID", (
+        f"{doc_type} 的通道输出没能被解析：{payload}（期望 VALID，实际 {outcome.summary}）"
+    )
+
+
+async def test_inspection_report_from_the_channel_degrades_to_unknown() -> None:
+    """回归到规则表第四行，但字段来自**通道真实产出**：检测报告 ⇒ `UNKNOWN` + 转人工。"""
+    result = await MockOcrProvider().recognize(
+        image_key=MOCK_IMAGE_KEY, doc_type="INSPECTION_REPORT", timeout_s=1.0
+    )
+    outcome = evaluate_match(
+        to_jsonable(result.fields),
+        doc_type="INSPECTION_REPORT",
+        expiring_days=30,
+        today=TODAY,
+    )
+    assert outcome.validity == "UNKNOWN"
+    assert outcome.summary == "该证照类型无有效期字段"

```
