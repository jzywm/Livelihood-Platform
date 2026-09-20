### Task 4: 有效期与经营类目比对（`service/ocr_match.py`，Task 5.4）

**Files:**
- Modify: `services/aicore/src/aicore/service/ocr_match.py`（1 行空壳 → 纯函数）
- Modify: `services/aicore/src/aicore/core/config.py`（`cert_expiring_days: int = 30`）
- Test: `services/aicore/tests/unit/test_ocr_match.py`（新）

**Interfaces（Produces，逐字）:**

```python
VALID_UNTIL_FIELD_NAME: Final = "有效期至"     # 唯一出处；用例从 Mock 输出里现读比对，MUST NOT 两处各写一份

@dataclass(frozen=True, slots=True)
class MatchOutcome:
    validity: Literal["VALID", "EXPIRING", "EXPIRED", "UNKNOWN"]
    category_match: bool
    summary: str
    suggestions: tuple[str, ...]

def evaluate_match(
    fields: Sequence[Mapping[str, Any]],
    *,
    doc_type: str,
    expiring_days: int,
    today: date,
) -> MatchOutcome: ...
```

**规则（每条一个用例；`today` 必须由调用方传入——纯函数 MUST NOT 读系统时钟）:**

| 情形 | `validity` | `summary` | `suggestions` |
|---|---|---|---|
| 有效期字段存在且 `today + expiring_days <= 到期日` | `VALID` | 证照在有效期内 | `()` |
| 有效期字段存在且 `today <= 到期日 < today + expiring_days` | `EXPIRING` | 证照即将到期 | `("有效期不足 {expiring_days} 天",)` |
| 有效期字段存在且 `到期日 < today` | `EXPIRED` | 证照已过期 | `("证照已过期，请人工核对",)` |
| 无 `有效期至` 字段（如检测报告）| `UNKNOWN` | 该证照类型无有效期字段 | `("未识别到有效期字段，请人工核对",)` |
| 有效期值无法解析成日期 | `UNKNOWN` | 有效期格式无法识别 | `("有效期格式无法识别，请人工核对",)` |

**上表 `suggestions` 列只列「有效期档」的建议**；实际输出还要**恒追加**下面 Q2-A 那一条类目降级提示
（⇒ `VALID` 行的最终 `suggestions` 是 **1 条**而不是空元组——本计划初稿没写这句，被 Task 4 的实现者实测指出，
控制者已按 Q2-A 的原意确认为「恒追加」，并把口径补在此处；裁决见台账 R23）。

- **`categoryMatch` 一律 `False`**（Q2-A 裁定）：契约里 `OcrRequest` **没有**「申报类目」入参（`openapi.yaml:702-713` 无该字段），M1 无法做真比对 ⇒ 诚实降级并在 `suggestions` 里**恒追加**一条固定文案 `"缺少申报类目，类目比对已转人工"`（无论有效期档是哪一档）。**MUST NOT** 用任何自造规则（如按 `docType` 猜类目）冒充比对结果。缓期登记写入 `tasks.md` 的 5.4 下方（Task 9 一并提交）。
- `EXPIRING` 阈值只从 `Settings.cert_expiring_days` 来（裁定 R4）；契约 `example` 与 `er.md` 注释里的「90 天」是示例文本，MUST NOT 出现在代码里。

- [ ] **Step 1: 写红用例（上表 5 行 + 2 条纯度判据）**

```python
@pytest.mark.parametrize(
    ("valid_until", "today", "expected"),
    [
        ("2030-12-31", date(2026, 7, 1), "VALID"),
        ("2026-07-20", date(2026, 7, 1), "EXPIRING"),   # 19 天后到期 < 30 天阈值
        ("2026-06-30", date(2026, 7, 1), "EXPIRED"),
    ],
)
def test_validity_boundaries(valid_until: str, today: date, expected: str) -> None:
    outcome = evaluate_match([{"fieldName": VALID_UNTIL_FIELD_NAME, "value": valid_until,
                               "confidence": 0.95}], doc_type="BUSINESS_LICENSE",
                             expiring_days=30, today=today)
    assert outcome.validity == expected


def test_category_match_is_honestly_false_and_says_why() -> None:
    """Q2-A：没有申报类目入参 ⇒ 不许装作比对过。"""
    outcome = evaluate_match([], doc_type="PERMIT", expiring_days=30, today=date(2026, 7, 1))
    assert outcome.category_match is False
    assert "缺少申报类目，类目比对已转人工" in outcome.suggestions


def test_matcher_is_pure_no_io_and_no_clock() -> None:
    """纯函数判据：同输入同输出；签名里没有任何 IO/时钟入口（AST 正面断言）。"""
    first = evaluate_match([], doc_type="PERMIT", expiring_days=30, today=date(2026, 7, 1))
    second = evaluate_match([], doc_type="PERMIT", expiring_days=30, today=date(2026, 7, 1))
    assert first == second
    source = (SRC / "service" / "ocr_match.py").read_text(encoding="utf-8")
    tree = ast.parse(source)
    assert not [n for n in ast.walk(tree) if isinstance(n, ast.Import | ast.ImportFrom)
                and any(alias.name.startswith(("aicore.repository", "aicore.provider"))
                        for alias in n.names)]
    assert "datetime.now" not in source and "date.today" not in source


def test_expiring_threshold_is_a_parameter_not_a_hardcoded_constant() -> None:
    """裁定 R4：阈值只从参数（进而从 `Settings.cert_expiring_days`）来 —— 用**行为**钉住。

    **为什么不用 `assert "90" not in source` 这种字符串判据**（本计划初稿曾那么写）：
    ① 它是**表面特征**判据，不是出处判据 —— 一句"不要写成 90 天"的注释就能让它假红，
    而把 90 换成 `_NINETY` 又会让它假绿；② 本项目已五次栽在"键看起来相关的表面特征"上（台账 README 第 3 条）。
    行为判据同时守两件事：阈值**可注入**、且**随参数变化**（硬编码常量过不了这一条）。
    """
    fields = [{"fieldName": VALID_UNTIL_FIELD_NAME, "value": "2026-08-01", "confidence": 0.95}]
    loose = evaluate_match(fields, doc_type="BUSINESS_LICENSE", expiring_days=60, today=date(2026, 7, 1))
    strict = evaluate_match(fields, doc_type="BUSINESS_LICENSE", expiring_days=10, today=date(2026, 7, 1))
    assert (loose.validity, strict.validity) == ("EXPIRING", "VALID"), (
        "同一张证照在 60 天阈值下应判临期、在 10 天阈值下应判有效："
        "两档结论相同 ⇒ 阈值没有被真正使用（硬编码或参数被忽略）"
    )
```

- [ ] **Step 2: 跑它，确认红**

Run: `python -m pytest tests/unit/test_ocr_match.py -q -o addopts=""`
Expected: FAIL（`ImportError: evaluate_match`）。

- [ ] **Step 3: 实现（最小到让全部绿）**

日期解析用 `datetime.date.fromisoformat`（失败 ⇒ `UNKNOWN` 那一档）；字段值已是**脱敏输出**，比对 MUST NOT 反脱敏、MUST NOT 落库原值。

- [ ] **Step 4: 跑它 + 配置用例**

Run: `python -m pytest tests/unit/test_ocr_match.py tests/unit/test_config.py tests/unit/test_config_startup.py -q -o addopts=""`
Expected: PASS（新配置字段的默认值/校验有用例覆盖）。

- [ ] **Step 5: commit**

```bash
git add services/aicore/src/aicore/service/ocr_match.py services/aicore/src/aicore/core/config.py \
        services/aicore/tests/unit/test_ocr_match.py
git commit -m "feat(aicore): 有效期比对与类目比对的诚实降级（阈值可配，默认 30 天）"
```

---

### P 阶段检查点（用户确认后进 G 阶段）

四个任务的验收命令与原始输出必须齐备后再停下：`pytest -o addopts="" -m "not integration"` 全绿、
`pytest -o addopts="" -m integration` 全绿、`ruff check` / `mypy --strict src` / `lint-imports` 全绿、
覆盖率读数；并逐条对照 `tasks.md` 的 5.1 / 5.3 / 5.4 验收句给出「满足 / 部分满足 + 缺口」。**未确认前不动 G 阶段。**

---

### G 阶段开工前的待裁定（Q3，进 Task 8 之前必须定）

`spec.md:128` 逐字要求「血缘信息 MUST **可随任务查询返回**」，但契约的 `TaskResult`（`openapi.yaml:798-839`）
**没有任何血缘字段**（七字段：taskId/type/status/progress/result/errorCode/createdAt/finishedAt；`result` 的四个结构里也没有）。
两条权威在此冲突，两条分支都已写明，**裁定后按对应分支执行**：

- **Q3-A（不改契约）**：血缘只落 `ai_task.model_meta`、按任务号可**从库查回**（`tasks.md` 5.7 的验证句「写入与查询用例通过」按此满足）；
  「随任务返回」记为**部分满足**并登记进 `tasks.md` 5.7 下方（落点：`14.4` 文档口径同步或 M2 契约演进）。
- **Q3-B（改契约）**：给 `OcrResult` 加可选 `modelMeta`（对象，含 `channel`/`provider`/`modelVersion`/`promptVersion`/`thresholds`），
  按「接口唯一可手改源」**先改 `openapi.yaml` 再改代码**，并同步 `openapi.apifox.json` 与 PDD/README 口径。

---
