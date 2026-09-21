### Task 5: `POST /aicore/ocr` 契约收口（Task 5.2）

> 路由本身在 Task 4.5 已落地（`api/ocr.py`）。本任务**不是重写**，而是把「契约逐项比对」与「响应结构校验」
> 两条验收句补成**现读文档**的判据，并把 Task 1 引入的 `scene` 落库纳入契约覆盖。

**Files:**
- Create: `services/aicore/tests/api/test_ocr_contract.py`
- Modify: `services/aicore/tests/api/test_ocr_submit.py`（幂等键路径与新载荷的一致性）

**Interfaces:**
- Consumes: `openapi.yaml` 的 `OcrRequest` / `TaskAccepted` / `OcrResult` 定义（**用例现读该文件**，MUST NOT 把字段名抄成常量）。
- Produces: 无生产代码变更（若发现契约已声明而实现缺失，按「先改契约再改代码」或登记缺口，二者选一并写进报告）。

- [ ] **Step 1: 写判据（3 条）**

```python
def test_request_schema_fields_match_the_contract_exactly() -> None:
    """请求模型的字段集合与 `OcrRequest.properties` **逐一相等**（现读契约，不抄常量）。"""
    spec = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    declared = spec["components"]["schemas"]["OcrRequest"]
    assert set(OcrRequest.model_fields) == set(declared["properties"])
    assert set(declared["required"]) <= set(OcrRequest.model_fields)


def test_task_accepted_response_matches_the_contract(client: TestClient) -> None:
    """受理回执 = `taskId` + 固定 `PROCESSING`，且 `taskId` 命中契约的 pattern。"""
    body = _submit(client, ...).json()["data"]
    spec = yaml.safe_load(OPENAPI.read_text(encoding="utf-8"))
    assert set(body) == set(spec["components"]["schemas"]["TaskAccepted"]["properties"])
    assert re.fullmatch(r"task_[0-9]{6}[0-9a-f]{21}", body["taskId"])
    assert body["status"] == "PROCESSING"


def test_scene_is_accepted_and_persisted_not_silently_dropped(
    api_client: TestClient, sandbox_engine: Engine
) -> None:
    """`scene` 由「校验后丢弃」改为进载荷：可选项给了就必须落库，没给则为 None。"""
    ...  # 断言 input_json["scene"] == "SUPERVISOR_REVIEW" / 缺省时为 None（三种枚举值抽查两种）
```

- [ ] **Step 2: 跑它，确认红因**

Run: `python -m pytest tests/api/test_ocr_contract.py -q -o addopts=""`
Expected: 第 3 条在 Task 1 之前会红、之后应绿；第 1/2 条应直接绿（契约字段早已一致）。**若第 1/2 条一开始就绿，报告里 MUST 说明它们守的是什么回归**（不是「测试已存在」）。

- [ ] **Step 3: 实现缺口（若有）**

按判据红因修：契约声明了而实现缺的字段，**先改 `openapi.yaml`**（唯一可手改源）再改代码；反之若实现多出契约没有的字段，删实现或补契约，二者必居其一并在报告里写明选了哪条与理由。

- [ ] **Step 4: 跑全 api 段**

Run: `python -m pytest tests/api -q -o addopts=""`
Expected: PASS。

- [ ] **Step 5: commit**

```bash
git add services/aicore/tests/api/test_ocr_contract.py services/aicore/tests/api/test_ocr_submit.py
git commit -m "test(aicore): 现读契约钉住 OCR 提交接口的字段与响应形状"
```

---
