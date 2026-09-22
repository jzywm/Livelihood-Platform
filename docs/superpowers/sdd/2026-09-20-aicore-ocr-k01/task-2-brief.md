### Task 2: 脱敏前置阶段（`service/desensitize.py`，Task 5.1）

**Files:**
- Modify: `services/aicore/src/aicore/service/desensitize.py`（9 行空壳 → 完整阶段）
- Test: `services/aicore/tests/unit/test_desensitize.py`（新）
- Modify: `services/aicore/src/aicore/core/config.py`（`desensitize_timeout_s`，见 Step 3）

**Interfaces（Produces，逐字签名，后续任务按此调用）:**

```python
class ImageSource(Protocol):
    def fetch(self, *, image_key: str) -> bytes: ...

class RedactionRegion(NamedTuple):
    kind: Literal["face", "plate"]
    x: int
    y: int
    width: int
    height: int

class RedactionDetector(Protocol):
    def detect(self, *, image: bytes) -> Sequence[RedactionRegion]: ...

class ImageSink(Protocol):
    def store(self, *, task_id: str, image: bytes) -> str: ...   # 返回脱敏后对象的键

@dataclass(frozen=True, slots=True)
class Desensitized:
    image_key: str        # 脱敏后对象的键（交给 Provider 的那个）
    regions: int          # 实际遮盖的区域数（可观测用）
    bytes_len: int

def desensitize(
    raw_image: bytes,
    *,
    task_id: str,
    detector: RedactionDetector,
    sink: ImageSink,
) -> Desensitized: ...
```

**fail-closed 的三条语义（本任务的核心，逐条要有红用例）:**

1. **检测不出敏感区域 ⇒ 失败**，MUST NOT 当成「没有敏感信息」放行 —— 检测器返回空序列时，本阶段抛 `ChannelFailureError`（`core/errors.py:386`，`4003`）。理由：D4 要的是「不放过」；把「没检测到」当「干净」正是 R-03 最危险的失效形态。
2. **源缺失 / 解码失败 / 重绘失败 ⇒ 失败**（同上 `4003`）；MUST NOT 出现 `except: pass` / 降级分支（AST 守卫扫描本文件）。
3. **超时 ⇒ 失败**（`4003`，见裁定 R2）：超时由调用方（处理器）用**已声明的任务超时**控制，本函数自身不做 `signal`/线程级强杀；`desensitize_timeout_s` 作为配置项供处理器传给 `run_cpu_bound` 的等待上界。

**M1 交付的三个具体实现（真实依赖只有 Pillow）:**

- `DeclaredRegionDetector`（实现 `RedactionDetector`）：从 Pillow 的图像信息里读**已声明**的敏感区域（`image.info["aicore_redactions"]`，形如 `"face:10,20,30,40;plate:50,60,70,80"`）；**没有该声明即抛错**（语义 1，`reason="redaction-declaration-missing"`）。真实 CV 检测器（人脸/车牌模型）在 M1 **不引入**，登记为缺口。
- `InMemoryImageSource`（实现 `ImageSource`）：进程内注册表 `Mapping[str, bytes]`；未登记的键抛 `ChannelFailureError`（`reason="image-source-missing"`）。真实 OSS 源在 M1 **不引入**（无依赖、无配置，台账 F4）。
- `InProcessImageSink`（实现 `ImageSink`）：进程内注册表，键为 `desensitized/<task_id>`，并提供 `fetch(key) -> bytes` 供**用例读回**（MUST NOT 给生产类加只服务测试的 `last_bytes` 之类入口——测试自己的读回走 `fetch`，与真实实现的读接口同名同义）。Mock 通道不读字节，故 P 阶段端到端可离线跑。

- [ ] **Step 1: 写红用例（4 条，一条一个语义）**

`tests/unit/test_desensitize.py`：

```python
def _png_with_declared_regions(declaration: str | None) -> bytes:
    """造一张 20x20 的真实 PNG；declaration=None 表示"没有声明区域"。"""
    image = Image.new("RGB", (20, 20), "white")
    buffer = io.BytesIO()
    if declaration is None:
        image.save(buffer, format="PNG")
    else:
        image.save(buffer, format="PNG", pnginfo=_pnginfo({"aicore_redactions": declaration}))
    return buffer.getvalue()


def test_redacts_declared_regions_irreversibly() -> None:
    raw = _png_with_declared_regions("face:2,2,5,5")
    sink = InProcessImageSink()
    result = desensitize(raw, task_id="task_202607" + "a" * 21,
                         detector=DeclaredRegionDetector(), sink=sink)
    assert result.regions == 1
    out = PILImage.open(io.BytesIO(sink.fetch(result.image_key)))
    assert out.getpixel((4, 4)) == (0, 0, 0)          # 遮盖后是纯黑
    assert out.getpixel((15, 15)) == (255, 255, 255)  # 区域外未被改动
    assert raw != sink.fetch(result.image_key)        # 输出与输入不同（不可逆的形态之一）


def test_missing_declaration_fails_closed() -> None:
    """没有声明区域 ⇒ 必须失败，MUST NOT 当成"干净图"放行。"""
    with pytest.raises(ChannelFailureError) as caught:
        desensitize(_png_with_declared_regions(None), task_id="task_202607" + "b" * 21,
                    detector=DeclaredRegionDetector(), sink=InProcessImageSink())
    assert caught.value.code == CHANNEL_FAILURE_CODE          # 4003
    assert "redaction-declaration-missing" in caught.value.reason  # 可分辨的失败原因


def test_undecodable_image_fails_closed() -> None:
    with pytest.raises(ChannelFailureError):
        desensitize(b"not-an-image", task_id="task_202607" + "c" * 21,
                    detector=DeclaredRegionDetector(), sink=InProcessImageSink())


def test_source_missing_fails_closed() -> None:
    with pytest.raises(ChannelFailureError):
        InMemoryImageSource({}).fetch(image_key="cert/oss/missing.jpg")
```

- [ ] **Step 2: 跑它，确认红因正确**

Run: `python -m pytest tests/unit/test_desensitize.py -q -o addopts=""`
Expected: FAIL（`ImportError`/`AttributeError`：这些名字还不存在），且 **MUST NOT** 出现语法错误之外的其它红因。

- [ ] **Step 3: 实现（最小到让 4 条绿）**

`Settings` 增加 `desensitize_timeout_s: float = Field(default=3.0, gt=0)`（依据：脱敏是本地 CPU 活、量级与 `ai_call_timeout_s`(5.0) 同档但更短；**文档未规定数字**，故取配置默认值并在此登记为可标定项）。实现要点：`Image.open` → 读声明 → 逐区域 `ImageDraw.rectangle(fill=(0,0,0))` → **剥净元数据**（用 `image.copy()` 后 `save(..., pnginfo=None)`）→ `sink.store(...)`。**MUST NOT** 保留任何可还原原图的路径（不留原 bytes、不写日志、不落库）。

- [ ] **Step 4: 跑它，确认绿 + 结构守卫仍绿**

Run: `python -m pytest tests/unit/test_desensitize.py tests/structural/test_source_guards.py -q -o addopts=""`
Expected: PASS（结构守卫的「脱敏文件无异常后继续执行」MUST 保持绿）。

- [ ] **Step 5: 走 `run_cpu_bound`（顺带关闭 4.8 的「零调用点」）**

本任务提供 `run_in_executor` 边界所需的**纯同步**函数（`desensitize` 本身）；调用点落在 Task 3 的处理器里，
形态是 **`run_cpu_bound(functools.partial(desensitize, raw, task_id=..., detector=..., sink=...), executor=pool)`**
——`run_cpu_bound[U](fn: Callable[[], U], *, executor: Executor)`（`task_runner.py:1360`）**只收零参可调用**，
参数必须由调用方用 `functools.partial` 绑定（本计划初稿在这里写成了 `run_cpu_bound(desensitize, raw, task_id=...)`，
那会直接 `TypeError`）。
本步只补一条**判据**：`tests/unit/test_cpu_pool.py` 追加一条「`desensitize` 可被 `run_cpu_bound` 承载且不在事件循环里跑」的用例。
**判据用线程名而不是"不在主线程"**：`core/task_runner.py:1343` 的 `cpu_pool()` 会给线程名带 `CPU_THREAD_PREFIX`
（形如 `aicore-cpu_0`），断言 `threading.current_thread().name` 命中该前缀比"不是主线程"强得多
（后者对"落到了 anyio 默认池"这种真实退化仍然为真）。

Run: `python -m pytest tests/unit/test_cpu_pool.py -q -o addopts=""`
Expected: PASS。

- [ ] **Step 6: commit**

```bash
git add services/aicore/src/aicore/service/desensitize.py services/aicore/src/aicore/core/config.py \
        services/aicore/tests/unit/test_desensitize.py services/aicore/tests/unit/test_cpu_pool.py
git commit -m "feat(aicore): 落地图像脱敏前置阶段（fail-closed，失败与超时同归 4003）"
```

---
