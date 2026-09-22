"""图像脱敏前置阶段的判据（Task 2 = 计划 5.1，工单 `task-2-brief.md`）。

## 本文件钉的是什么

**fail-closed 三条语义**（工单 §"fail-closed 的三条语义"），每条一条用例：

1. 检测不出敏感区域 ⇒ **失败**，MUST NOT 当成「干净图」放行（`test_detection_fails_closed_*`）；
2. 源缺失 / 解码失败 / 重绘失败 ⇒ 失败（`test_undecodable_image_fails_closed` /
   `test_source_missing_fails_closed` / `test_redraw_failure_fails_closed`）；
3. 超时 ⇒ 失败（`4003`，裁定 R2）：超时**由调用方用 `run_cpu_bound` 承载**，本阶段自身
   不做 `signal`/线程级强杀，故「可被 `run_cpu_bound` 承载」的判据在
   `tests/unit/test_cpu_pool.py`（同一次提交内的另一半）。

失败与超时的终码都是 `4003`（`ChannelFailureError`）：`tasks.md:61` 逐字。与 4.3 的
「通道超时 = `5002`」不冲突——那条管**通道调用**（有依赖、没等到响应），本阶段是**本地前置**，
超时瞬间根本没有依赖调用发生。

## 判别力自证：**断言对象必须是生产源码**（第一轮评审的 Critical）

第一版把"非空洞"自证写成"对着测试自己写的退化解断言"（`_would_cover_black_box` 之类），
评审判定那是**恒真假绿**：断言对象是测试自己的代码，把被测对象的几何表达式变异掉，它照样绿。
本文件现在按下面的形态做：

1. 每条守备判据抽成**唯一一份**函数（`_assert_redaction_is_effective` 等，见 §"判据的唯一实现"），
   **主用例**与**变异自证**调用的是**同一个函数对象**；
2. 变异自证在**内存里**把 `src/aicore/service/desensitize.py`（以及 `core/config.py` 的 `gt=0`）
   的源码改掉、编译执行得到"假模块"，再把**同一个判据函数**喂给它 ⇒ **必红**；
   每个变异锚点都做"恰好出现一次"自检（`MutationAnchorError` **刻意不继承 `AssertionError`**，
   否则"锚点失效"会伪装成"判据成功拒绝了变异体"）；
3. **阳性对照** `test_criteria_accept_the_unmutated_source`：未变异的真源码 MUST NOT 被任何判据拒绝
   （没有它，"判据对真源码也红"会让第 2 条假绿）；
4. 判据内部**只用 `assert`**：`pytest.raises` 在"本应抛错却没抛"时抛 `Failed`
   （`BaseException` 子类、**不是** `AssertionError`），会让 `pytest.raises(AssertionError)`
   抓不到——那等于把一条说谎的判据写进仓库。

**自查口径（第一轮评审给的）**：任何"自证"用例，若断言对象是**测试自己写的代码**，
一律按恒真假绿处理。本文件剩下的用例，断言对象全是 `aicore.service.desensitize` 的真实现；
测试自写的替身只作**输入**（如 `_SilentlyEmptyDetector`）。

**已知的"无判别力证据"边界（如实登记）**：`test_missing_declaration_fails_closed` 的输入同时被
两处守点覆盖（解析器 + `desensitize` 的空序列兜底），两者结论逐字相同 ⇒ **不存在**能把它们分开的
变异体（任一处的改动都是等效变异）。故该用例不带自己的变异体，空序列兜底那条守点由
`detection-guard-removed` 单独检验。

## 「不可逆」的判据形态

`_assert_redaction_is_effective` 用**同一张 PNG 的输入 / 输出像素对比**证明敏感区域被真实破坏：
遮盖区是纯黑（含 `(6,4)` / `(4,6)` 两条内边界）、区域外仍是纯白（含 `(7,4)` / `(4,7)` 两条外边界）、
且输出字节 ≠ 输入字节。四条边界像素是刻意的：只断言一个内部点区分不了"涂了 5×5"与"涂了 4×4"
（实测：把右下角写成 `x + width - 2`，单点断言照样绿）。

## 期望值来源

凡平台口径的数字与文案都在本文件内以**字面量**重写并注明出处，MUST NOT 从被测对象的常量
里现取（那会让用例与实现互相印证）。声明键 `aicore_redactions` 与对象键前缀 `desensitized/`
也是 M1 的约定值，同样写字面量（并与生产常量交叉钉住）。
"""

from __future__ import annotations

import importlib
import io
import logging
import sys
import types
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path

import pytest
from PIL import Image
from PIL.Image import DecompressionBombError
from PIL.PngImagePlugin import PngInfo
from pydantic import ValidationError

from aicore.core.config import Settings
from aicore.core.errors import DEFAULT_MESSAGES, ChannelFailureError
from aicore.service.desensitize import (
    DECLARATION_KEY,
    MAX_IMAGE_PIXELS,
    DeclaredRegionDetector,
    Desensitized,
    ImageSource,
    InMemoryImageSource,
    InProcessImageSink,
    RedactionRegion,
    desensitize,
)

# ---------------------------------------------------------------------------
# 平台口径的字面量（出处写在旁边，MUST NOT 改成从 aicore.core.errors 现取）
# ---------------------------------------------------------------------------

#: 通道失败的业务码：`services/_common/openapi.yaml` 的 `ErrorCode` 枚举里 `4003` 逐字
#: （`- 4003 # 大模型 / 视觉 API 失败`）。裁定 R2：本阶段的失败与超时同归此码。
CHANNEL_FAILURE_CODE_LITERAL = 4003

#: 声明区域的元数据键：M1 的确定性约定（工单 §"M1 交付的三个具体实现"逐字）。
#: 这里**另写一份字面量**（而不是复用生产模块的 `DECLARATION_KEY`）：用例要用它造图，
#: 而生产模块要用它读取 —— 两边都取同一个常量的话，"读取端把键名写错"这件事
#: 会被造图端一起改掉而永远不被发现。下面有一条断言把两份字面量钉在一起。
DECLARATION_KEY_LITERAL = "aicore_redactions"

#: 遮盖色：不透明纯黑（`(0, 0, 0)`）。工单 Step 1 的用例逐字断言
#: `out.getpixel((4, 4)) == (0, 0, 0)`。
BLACK = (0, 0, 0)
WHITE = (255, 255, 255)

#: `InProcessImageSink` 的键前缀：M1 约定键为 `desensitized/<task_id>`
#: （工单 §"M1 交付的三个实现"）。
SINK_KEY_PREFIX = "desensitized/"

#: 本模块的日志器名（= 模块 `__name__`）：失败原因的可排障断言按它过滤 caplog 记录。
MODULE_LOGGER_NAME = "aicore.service.desensitize"

#: 真实形状的 task_id：`task_` + `YYYYMM` + 25 位小写 hex，总长恒 32（`core/idgen.py`）。
#: 这里**直接写字面量**（不调 `new_id`）：用例要的是确定性取值，而不是再造一个生成器。
TASK_ID = "task_202607" + "a" * 21
OTHER_TASK_ID = "task_202607" + "b" * 21

#: 主判据用的声明串：`face:2,2,5,5` ⇒ 覆盖 x ∈ [2, 6]、y ∈ [2, 6]（Pillow 的矩形是闭区间）。
DECLARATION = "face:2,2,5,5"

#: 必须被涂黑的像素：四角 + 中心 + **两条内边界**（`(6, 4)` / `(4, 6)` 是最后一列 / 最后一行）。
INSIDE_PIXELS = ((2, 2), (6, 2), (2, 6), (6, 6), (4, 4), (6, 4), (4, 6))

#: 必须保持纯白的像素：远处一点 + **两条外边界**（`(7, 4)` / `(4, 7)` 是第一条不该被涂的）。
OUTSIDE_PIXELS = ((15, 15), (1, 1), (7, 4), (4, 7))

#: 声明里的区域越出 20×20 画布（右下角越界）：Pillow 会静默裁剪成"只遮了 2×2"。
OUT_OF_CANVAS_DECLARATION = "face:18,18,5,5"


# ---------------------------------------------------------------------------
# 造图与读回（用例自己的 IO，不碰生产类）
# ---------------------------------------------------------------------------


def _png_with_declared_regions(
    declaration: str | None, *, size: tuple[int, int] = (20, 20)
) -> bytes:
    """造一张真实 PNG；`declaration=None` 表示「没有声明区域」。

    声明以 **PNG 的 `tEXt` 块**写入（`PngInfo.add_text`），故「有没有声明」是**文件里的事实**，
    不是内存里的约定——被测实现必须真的从解码结果里读出来。
    """
    image = Image.new("RGB", size, WHITE)
    buffer = io.BytesIO()
    if declaration is None:
        image.save(buffer, format="PNG")
    else:
        pnginfo = PngInfo()
        pnginfo.add_text(DECLARATION_KEY_LITERAL, declaration)
        image.save(buffer, format="PNG", pnginfo=pnginfo)
    return buffer.getvalue()


def _png_beyond_the_bomb_limit() -> bytes:
    """造一张**超过 Pillow 解压炸弹上限**的 PNG（用于炸弹护栏判据）。

    1 位深的 PNG 每行只占 `width/8` 字节，故内存与文件都只有几十 KB，用例开销可控。
    取值取 `2 * MAX_IMAGE_PIXELS + 1`（而不是 `+1`）：Pillow 对"刚过线"只发
    `DecompressionBombWarning`，**超过两倍**才抛错——实测过，写 `+1` 时 `load()` 会成功，
    判据就变成"看起来在守、其实什么都没守"。

    **造图那一步必须临时把护栏拿掉**（否则 `Image.new`/`save` 自己就抛错）：这是刻意的、
    只影响**用例夹具**的动作，用 `try/finally` 保证还原；随后用两条证据把"这张图确实是被
    护栏拦下的"钉死——① 护栏在时 `Image.open` 抛 `DecompressionBombError`；② 护栏拿掉后
    同一份字节能正常打开（排除"图本身是坏的"）。
    """
    bomb_pixels = 2 * MAX_IMAGE_PIXELS + 1
    original_limit = Image.MAX_IMAGE_PIXELS
    Image.MAX_IMAGE_PIXELS = None  # 只为了让**用例夹具**能把这张图写出来
    try:
        oversized = Image.new("1", (bomb_pixels, 1), 0)
        buffer = io.BytesIO()
        pnginfo = PngInfo()
        pnginfo.add_text(DECLARATION_KEY_LITERAL, "face:1,1,1,1")
        oversized.save(buffer, format="PNG", pnginfo=pnginfo)
    finally:
        Image.MAX_IMAGE_PIXELS = original_limit

    raw = buffer.getvalue()
    bombed = False
    try:
        Image.open(io.BytesIO(raw))
    except DecompressionBombError:
        bombed = True
    assert bombed, "护栏没有拦住这张图：炸弹判据的前提不成立"

    Image.MAX_IMAGE_PIXELS = None
    try:
        with Image.open(io.BytesIO(raw)) as probe:
            assert probe.size == (bomb_pixels, 1), "造出来的图尺寸不对"
    finally:
        Image.MAX_IMAGE_PIXELS = original_limit
    return raw


# ---------------------------------------------------------------------------
# 判据的**唯一实现**（主用例与「变异后必红」自证调用**同一批函数对象**）
#
# 每条判据都：只用 `assert`（见模块 docstring 第 4 条）、自带输入与落点，
# 故"真源码"和"内存变异体"都能被同一条判据检验。
# ---------------------------------------------------------------------------


def _run_capturing(run: Callable[..., object], **kwargs: object) -> BaseException | None:
    """执行一次被测调用，返回**逃逸出来的异常**（`None` = 正常返回、没抛）。

    判据因此可以统一写成"断言抛出来的就是那一种"：既覆盖"该抛却没抛"（拿到 `None`），
    也覆盖"抛错了别的异常"（例如漏捕 `DecompressionBombError` 时它直接逃逸）。
    只用 `assert` 收口，故每一种失败都是 `AssertionError`（见模块 docstring 第 4 条）。

    `except BaseException` 在**测试**里是刻意的：这里要区分的是"失败了"与"逃逸了"，
    而不是"失败得漂不漂亮"。（本文件不受 `tests/structural/test_source_guards.py` 的
    AST 扫描约束——那条规则只扫 `service/desensitize.py` 与 `service/verdict.py`。）
    """
    try:
        run(**kwargs)
    except BaseException as exc:  # 判据要区分"失败了"与"逃逸了"（不是忽略异常）
        return exc
    return None


def _assert_redaction_is_effective(run: Callable[..., Desensitized]) -> Desensitized:
    """主判据：按声明遮盖的**几何**正确，且输出确实换了字节（不可逆的最弱形态）。"""
    sink = InProcessImageSink()
    raw = _png_with_declared_regions(DECLARATION)
    result = run(raw, task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink)

    stored = sink.fetch(image_key=result.image_key)
    assert result.regions == 1, f"遮盖区域数应为 1，实际 {result.regions}"
    assert result.bytes_len == len(stored), "bytes_len 不是真正落进 sink 的那一份"

    out = Image.open(io.BytesIO(stored))
    for pixel in INSIDE_PIXELS:
        assert out.getpixel(pixel) == BLACK, f"声明区域内的 {pixel} 没有被遮盖"
    for pixel in OUTSIDE_PIXELS:
        assert out.getpixel(pixel) == WHITE, f"声明区域外的 {pixel} 被改动了（遮盖范围错）"
    assert stored != raw, "输出与输入字节相同：这一份不是脱敏结果，而是原图"
    return result


def _assert_metadata_is_stripped(run: Callable[..., Desensitized]) -> None:
    """输出 MUST NOT 带元数据（`tEXt` 声明块既不在字节里、也不在 `Image.info` 里）。

    判据取**文件里的字节事实**：元数据是**可携带信息**的通道（拍摄设备、地理位置、
    以及这里的区域声明），脱敏后仍留着它，等于交出一份"哪里被涂黑了"的地图。
    """
    sink = InProcessImageSink()
    raw = _png_with_declared_regions(DECLARATION)
    assert DECLARATION_KEY_LITERAL.encode() in raw, "用例前提失效：输入里没有声明块"

    result = run(raw, task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink)
    stored = sink.fetch(image_key=result.image_key)
    assert DECLARATION_KEY_LITERAL.encode() not in stored, "输出文件里仍有声明块的字节"
    opened = Image.open(io.BytesIO(stored))
    assert opened.info == {}, f"脱敏后的图像仍带元数据：{sorted(opened.info)}"


def _assert_detection_is_fail_closed(run: Callable[..., Desensitized]) -> None:
    """**本阶段自己**的守点：检测器返回空序列（而不是抛错）时，也必须失败。

    空序列正是**真实检测器**最可能的失效形态（模型没检出人脸 / 车牌 ⇒ 返回空列表），
    故判决点必须在 `desensitize` 这一层，不能只依赖检测器自己抛错。
    """

    class _SilentlyEmptyDetector:
        """**不抛错**、只返回空序列的检测器（真实模型"什么都没检出"的替身，只作输入）。"""

        def detect(self, *, image: bytes) -> tuple[RedactionRegion, ...]:
            return ()

    sink = InProcessImageSink()
    escaped = _run_capturing(
        run,
        raw_image=_png_with_declared_regions(DECLARATION),
        task_id=TASK_ID,
        detector=_SilentlyEmptyDetector(),
        sink=sink,
    )
    assert isinstance(escaped, ChannelFailureError), (
        f"检测器返回空序列时应当抛 ChannelFailureError，实际 {escaped!r}"
        "（把「没检测到」当成了「干净图」）"
    )
    assert escaped.code == CHANNEL_FAILURE_CODE_LITERAL
    assert escaped.reason == "redaction-declaration-missing"

    stored_despite_failure = True
    try:
        sink.fetch(image_key=f"{SINK_KEY_PREFIX}{TASK_ID}")
    except ChannelFailureError:
        stored_despite_failure = False
    assert not stored_despite_failure, "失败之后 sink 里仍留下了输出（失败即拒绝外发）"


def _assert_undecodable_is_fail_closed(run: Callable[..., Desensitized]) -> None:
    """不是图像 ⇒ 失败（MUST NOT 出现「解不开就跳过脱敏」的降级分支）。"""
    escaped = _run_capturing(
        run,
        raw_image=b"not-an-image",
        task_id=TASK_ID,
        detector=DeclaredRegionDetector(),
        sink=InProcessImageSink(),
    )
    assert isinstance(escaped, ChannelFailureError), (
        f"解不开的图应当抛 ChannelFailureError，实际 {escaped!r}"
    )
    assert escaped.code == CHANNEL_FAILURE_CODE_LITERAL
    assert escaped.reason == "image-undecodable"


def _assert_out_of_canvas_is_rejected(run: Callable[..., Desensitized]) -> None:
    """声明里的区域越出画布 ⇒ 失败（MUST NOT 让 Pillow 静默裁剪成"什么都没遮"）。

    `face:18,18,5,5` 在 20×20 的画布上右下角越界：交给 `ImageDraw.rectangle` 的话，
    Pillow 会把它裁到画布内——于是"我遮盖了 5×5"这句话为真、而画面上只黑了 2×2，
    **另外那一部分从未被遮盖**。这正是"看起来脱敏了、其实没有"的形态。
    """
    escaped = _run_capturing(
        run,
        raw_image=_png_with_declared_regions(OUT_OF_CANVAS_DECLARATION),
        task_id=TASK_ID,
        detector=DeclaredRegionDetector(),
        sink=InProcessImageSink(),
    )
    assert isinstance(escaped, ChannelFailureError), (
        f"越界声明应当被拒绝（Pillow 会静默裁剪成部分遮盖），实际 {escaped!r}"
    )
    assert escaped.reason == "redaction-region-invalid"


def _assert_source_lookup_is_keyed(
    source_factory: Callable[[Mapping[str, bytes]], ImageSource],
) -> None:
    """源 MUST 按 `image_key` 命中：登记过的原样取回，未登记的失败（fail-closed）。"""
    payload = b"\x89PNG\r\n\x1a\n-payload"
    source = source_factory({"cert/oss/ok.png": payload})
    assert source.fetch(image_key="cert/oss/ok.png") == payload, "登记过的键没有原样取回"

    escaped = _run_capturing(source.fetch, image_key="cert/oss/never-registered.jpg")
    assert isinstance(escaped, ChannelFailureError), (
        f"未登记的键应当抛 ChannelFailureError（源缺失 MUST fail-closed），实际 {escaped!r}"
    )
    assert escaped.code == CHANNEL_FAILURE_CODE_LITERAL
    assert escaped.reason == "image-source-missing"


def _assert_sink_keys_are_task_scoped(sink_factory: Callable[[], InProcessImageSink]) -> None:
    """落点键 MUST 含 `task_id`：同一 sink 上两个任务互不覆盖（否则会串图）。"""
    sink = sink_factory()
    first = sink.store(task_id=TASK_ID, image=b"first")
    second = sink.store(task_id=OTHER_TASK_ID, image=b"second")
    assert first != second, "两个任务落到同一个键：会串图"
    assert sink.fetch(image_key=first) == b"first"
    assert sink.fetch(image_key=second) == b"second"


def _assert_bomb_guard_is_enforced(run: Callable[..., Desensitized]) -> None:
    """解压炸弹 MUST 被拒（护栏保持生效 + 错误归到 `image-undecodable`）。

    `DecompressionBombError` 继承的是 `Exception`（**不是** `OSError`），故它必须被单独
    列进解码失败的 `except`；漏掉它会逃逸成本服务的「未预期异常 `5000`」。
    """
    raw = _png_beyond_the_bomb_limit()
    escaped = _run_capturing(
        run,
        raw_image=raw,
        task_id=TASK_ID,
        detector=DeclaredRegionDetector(),
        sink=InProcessImageSink(),
    )
    assert isinstance(escaped, ChannelFailureError), (
        f"解压炸弹应当被拒并映射成 ChannelFailureError，实际 {escaped!r}"
        "（护栏失效，或炸弹异常逃逸成了本服务的未预期异常）"
    )
    assert escaped.reason == "image-undecodable"
    assert MAX_IMAGE_PIXELS == Image.MAX_IMAGE_PIXELS, "炸弹护栏被永久改掉了"


def _assert_failure_reasons_are_distinguishable(
    caplog: pytest.LogCaptureFixture, run: Callable[..., Desensitized]
) -> None:
    """裁定 R14：两种失败原因在**日志**与**异常**两层都可分辨，且用户可见 message 不带内部细节。

    判别依据是**结构化字段** `reason`（不是 `str(exc)` 的反推）；同时要求它也出现在日志正文里
    （兜住"只按文本采集日志"的部署）。用户可见 `message` / `str(exc)` 一律是平台文案
    （`DEFAULT_MESSAGES[4003]`），内部 reason 字符串 MUST NOT 出现其中。
    """
    cases: tuple[tuple[str, bytes], ...] = (
        ("no-declaration", _png_with_declared_regions(None)),
        ("undecodable", b"not-an-image"),
    )
    observed: list[tuple[str, ChannelFailureError]] = []
    for label, payload in cases:
        caplog.clear()
        with caplog.at_level(logging.ERROR, logger=MODULE_LOGGER_NAME):
            escaped = _run_capturing(
                run,
                raw_image=payload,
                task_id=TASK_ID,
                detector=DeclaredRegionDetector(),
                sink=InProcessImageSink(),
            )
        assert isinstance(escaped, ChannelFailureError), (
            f"{label}：应当抛 ChannelFailureError，实际 {escaped!r}"
        )
        caught = escaped

        records = [
            record
            for record in caplog.records
            if record.name == MODULE_LOGGER_NAME and record.levelno == logging.ERROR
        ]
        assert len(records) == 1, f"{label}：失败应留下恰好一条 ERROR 记录，实际 {len(records)} 条"
        reason = getattr(records[0], "reason", None)
        assert isinstance(reason, str) and reason, f"{label}：日志记录里没有结构化的 reason 字段"
        assert reason in records[0].getMessage(), f"{label}：reason 没出现在日志正文里"
        assert reason == caught.reason, f"{label}：日志里的 reason 与异常上的 reason 不一致"
        observed.append((reason, caught))

    reasons = [reason for reason, _exc in observed]
    assert len(set(reasons)) == 2, f"两种失败原因不可分辨：{reasons}"
    assert set(reasons) == {"redaction-declaration-missing", "image-undecodable"}, reasons

    platform_message = DEFAULT_MESSAGES[CHANNEL_FAILURE_CODE_LITERAL]
    for reason, exc in observed:
        assert exc.message == platform_message, "用户可见 message 被内部细节覆盖了"
        assert str(exc) == platform_message, "str(exc) 与平台文案不一致"
        assert reason not in exc.message, f"内部 reason {reason!r} 进了用户可见 message"
        assert reason not in str(exc), f"内部 reason {reason!r} 进了 str(exc)"


def _assert_timeout_setting_rejects_non_positive(settings_cls: type[Settings]) -> None:
    """`desensitize_timeout_s`：默认 3.0、有默认值、且**严格大于 0**（行为判据，不是读注释）。

    **文档未规定数字**，故它是可标定项；用例钉的是"旋钮存在、默认值可读出、非正取值被拒"。
    判据取**构造行为**（`Settings(...)` 真的抛 `ValidationError`）而不是 `Field(gt=0)` 这行字：
    把 `gt=0` 删掉时，只有行为判据会红。
    """
    field = settings_cls.model_fields["desensitize_timeout_s"]
    assert field.default == 3.0, f"默认值应为 3.0，实际 {field.default}"
    assert not field.is_required(), "可标定项必须有默认值，否则每个部署都被迫写一个数"

    rejected = 0
    for bad in (0, -1.0):
        try:
            settings_cls(_env_file=None, desensitize_timeout_s=bad)
        except ValidationError:
            rejected += 1
    assert rejected == 2, f"非正取值只有 {rejected}/2 被拒绝：gt>0 的约束没有生效"
    configured = settings_cls(_env_file=None, desensitize_timeout_s=1.5)
    assert configured.desensitize_timeout_s == 1.5, "合法取值必须可覆盖默认值"


# ---------------------------------------------------------------------------
# 判别力自证：把**真源码**变异后在内存里编译执行，喂给上面**同一条**判据
# ---------------------------------------------------------------------------

_SERVICE_ROOT = Path(__file__).resolve().parents[2]
_DESENSITIZE_PATH = _SERVICE_ROOT / "src" / "aicore" / "service" / "desensitize.py"
_CONFIG_PATH = _SERVICE_ROOT / "src" / "aicore" / "core" / "config.py"
_DESENSITIZE_MODULE = "aicore.service.desensitize"
_CONFIG_MODULE = "aicore.core.config"


class MutationAnchorError(RuntimeError):
    """变异锚点在真源码里找不到、或不止一处 —— 必须炸在**构造变异体**这一步。

    刻意**不继承 `AssertionError`**：变异自证用 `pytest.raises(AssertionError)` 表达
    "同一条判据拒绝了这份变异体"。若锚点失效也抛 `AssertionError`，那么"源码改了、锚点没了"
    会被伪装成"判据成功拒绝了变异体"——又是一条恒真假绿。用 `RuntimeError` 让它直接 error。
    """


def _load_mutated_module(
    path: Path,
    replacements: Sequence[tuple[str, str]],
    *,
    name: str,
    register: bool,
) -> types.ModuleType:
    """把 `path` 的源码做**逐个锚点自检过**的替换后在内存里编译执行，返回一个假模块。

    - 每个锚点都必须**恰好出现一次**（否则抛 `MutationAnchorError`）：变异打偏了必须炸，
      不能悄悄退化成"没变异"（那样变异自证会变成恒真绿）；
    - `name` 决定假模块的 `__name__`：`desensitize` 的变异体**沿用真名**，故
      `logging.getLogger(__name__)` 拿到的还是同一个日志器、`caplog` 的过滤条件继续成立；
    - `register` 只给 `config.py` 的变异体用（pydantic 解析注解要按模块名找得到它）；
      `desensitize` 的变异体**不**注册进 `sys.modules`——那会把真模块顶掉，污染同进程其它用例。
    """
    source = path.read_text(encoding="utf-8")
    mutated = source
    for old, new in replacements:
        found = mutated.count(old)
        if found != 1:
            raise MutationAnchorError(
                f"变异锚点在 {path.name} 里出现 {found} 次（要求恰好 1 次）：{old!r}"
            )
        mutated = mutated.replace(old, new)
    if mutated == source:
        raise MutationAnchorError(f"变异没有改变 {path.name}：{replacements!r}")

    module = types.ModuleType(name)
    module.__file__ = str(path)
    if register:
        sys.modules[name] = module
    try:
        exec(compile(mutated, str(path), "exec"), module.__dict__)
    except BaseException:
        if register:
            sys.modules.pop(name, None)
        raise
    return module


#: 几何表达式锚点：矩形右下角（两行一起取，保证在源码里唯一）。
_GEOMETRY_ANCHOR = (
    "                region.x + region.width - 1,\n"
    "                region.y + region.height - 1,"
)
#: 源查询锚点：命中取回 / 未命中抛 `image-source-missing`。
_SOURCE_LOOKUP_ANCHOR = (
    "        try:\n"
    "            return self._images[image_key]\n"
    "        except KeyError as exc:\n"
    '            raise _fail("image-source-missing") from exc'
)
#: 空序列守点（`desensitize` 里的那一处；`_parse_declaration` 里那处带 `# pragma` 注释，不匹配）。
_EMPTY_GUARD_ANCHOR = (
    "    if not regions:\n"
    '        raise _fail("redaction-declaration-missing")'
)
#: 解析器守点（"没有声明" ⇒ 抛错）：用来证明它与空序列兜底**互为冗余**（见等效性用例）。
_MISSING_DECLARATION_ANCHOR = (
    "    if not isinstance(declaration, str) or not declaration.strip():\n"
    '        raise _fail("redaction-declaration-missing")'
)
#: 解码失败的映射行（8 空格缩进的那一处）。锚点**带前导换行**：`DeclaredRegionDetector`
#: 里那处是 12 空格缩进，而 12 空格里含 8 空格 ⇒ 不带换行的锚点会匹配两处（实测：
#: `MutationAnchorError` 直接炸），带上 `\n` 才能把"行首恰好 8 空格"钉死。
_UNDECODABLE_ANCHOR = '\n        raise _fail("image-undecodable") from exc'
#: 解码失败的 `except` 元组（含炸弹异常的那一份）。
_EXCEPT_TUPLE_ANCHOR = (
    "    except (\n"
    "        UnidentifiedImageError,\n"
    "        DecompressionBombError,\n"
    "        OSError,\n"
    "        ValueError,\n"
    "    ) as exc:"
)
#: 失败日志的调用行（结构化 `reason` 的落点）。
_LOG_CALL_ANCHOR = (
    '        "图像脱敏前置阶段失败，拒绝外发（reason=%s）", reason, extra={"reason": reason}'
)
#: 失败异常的构造行（用户可见 message 的落点）。
_RETURN_ERROR_ANCHOR = "    return ChannelFailureError(reason=reason)"

#: 变异表：`(id, 目标文件, 判据 id, 逐次替换)`。
#: **每一行都是一条常驻判据**（`test_criteria_reject_their_mutants` 参数化跑），
#: 不再只写在报告里——报告里的探针脚本用完即删，无法复核。
_MUTANTS: tuple[tuple[str, Path, str, tuple[tuple[str, str], ...]], ...] = (
    (
        "geometry-over-cover",
        _DESENSITIZE_PATH,
        "geometry",
        (
            (
                _GEOMETRY_ANCHOR,
                "                region.x + region.width,\n"
                "                region.y + region.height,",
            ),
        ),
    ),
    (
        "geometry-under-cover",
        _DESENSITIZE_PATH,
        "geometry",
        (
            (
                _GEOMETRY_ANCHOR,
                "                region.x + region.width - 2,\n"
                "                region.y + region.height - 2,",
            ),
        ),
    ),
    (
        "detection-guard-removed",
        _DESENSITIZE_PATH,
        "detection-fail-closed",
        ((_EMPTY_GUARD_ANCHOR, "    if not regions:\n        pass"),),
    ),
    (
        "region-bounds-validation-removed",
        _DESENSITIZE_PATH,
        "region-bounds",
        (
            (
                "    _validate_regions(regions := detector.detect(image=raw_image), canvas.size)",
                "    regions = detector.detect(image=raw_image)",
            ),
        ),
    ),
    (
        "metadata-written-back-at-save",
        _DESENSITIZE_PATH,
        "metadata",
        (
            (
                "from PIL import Image, ImageDraw, UnidentifiedImageError",
                "from PIL import Image, ImageDraw, UnidentifiedImageError\n"
                "from PIL.PngImagePlugin import PngInfo",
            ),
            (
                '        canvas.save(buffer, format="PNG", pnginfo=None)',
                "        _pnginfo = PngInfo()\n"
                '        _pnginfo.add_text("aicore_redactions", "face:1,1,1,1")\n'
                '        canvas.save(buffer, format="PNG", pnginfo=_pnginfo)',
            ),
        ),
    ),
    (
        "metadata-original-bytes-stored",
        _DESENSITIZE_PATH,
        "metadata",
        (
            (
                "    stored_key = sink.store(task_id=task_id, image=image)",
                "    stored_key = sink.store(task_id=task_id, image=raw_image)",
            ),
        ),
    ),
    (
        "undecodable-not-mapped",
        _DESENSITIZE_PATH,
        "undecodable-fail-closed",
        ((_UNDECODABLE_ANCHOR, "\n        return ()"),),
    ),
    (
        "bomb-error-not-caught",
        _DESENSITIZE_PATH,
        "bomb-guard",
        (
            (
                _EXCEPT_TUPLE_ANCHOR,
                "    except (UnidentifiedImageError, OSError, ValueError) as exc:",
            ),
        ),
    ),
    (
        "reason-log-level-lowered",
        _DESENSITIZE_PATH,
        "failure-reasons",
        (("    _logger.error(", "    _logger.info("),),
    ),
    (
        "reason-not-structured",
        _DESENSITIZE_PATH,
        "failure-reasons",
        ((_LOG_CALL_ANCHOR, '        "图像脱敏前置阶段失败，拒绝外发（reason=%s）", reason'),),
    ),
    (
        "reason-leaked-into-user-message",
        _DESENSITIZE_PATH,
        "failure-reasons",
        (
            (
                _RETURN_ERROR_ANCHOR,
                '    return ChannelFailureError(f"脱敏失败：{reason}", reason=reason)',
            ),
        ),
    ),
    (
        "source-lookup-not-keyed",
        _DESENSITIZE_PATH,
        "source-lookup",
        ((_SOURCE_LOOKUP_ANCHOR, '        return self._images.get(image_key, b"")'),),
    ),
    (
        "sink-key-not-task-scoped",
        _DESENSITIZE_PATH,
        "sink-keys",
        (('        key = f"{SINK_KEY_PREFIX}{task_id}"', "        key = SINK_KEY_PREFIX"),),
    ),
    (
        "timeout-bound-not-positive",
        _CONFIG_PATH,
        "timeout-positive",
        (
            (
                "    desensitize_timeout_s: float = Field(default=3.0, gt=0)",
                "    desensitize_timeout_s: float = Field(default=3.0)",
            ),
        ),
    ),
)

#: 判据注册表：`判据 id -> (真模块名, 在给定模块上跑这条判据的适配器)`。
_CRITERIA: dict[
    str, tuple[str, Callable[[types.ModuleType, pytest.LogCaptureFixture], None]]
] = {
    "geometry": (
        _DESENSITIZE_MODULE,
        lambda module, _caplog: _assert_redaction_is_effective(module.desensitize),
    ),
    "metadata": (
        _DESENSITIZE_MODULE,
        lambda module, _caplog: _assert_metadata_is_stripped(module.desensitize),
    ),
    "detection-fail-closed": (
        _DESENSITIZE_MODULE,
        lambda module, _caplog: _assert_detection_is_fail_closed(module.desensitize),
    ),
    "undecodable-fail-closed": (
        _DESENSITIZE_MODULE,
        lambda module, _caplog: _assert_undecodable_is_fail_closed(module.desensitize),
    ),
    "region-bounds": (
        _DESENSITIZE_MODULE,
        lambda module, _caplog: _assert_out_of_canvas_is_rejected(module.desensitize),
    ),
    "bomb-guard": (
        _DESENSITIZE_MODULE,
        lambda module, _caplog: _assert_bomb_guard_is_enforced(module.desensitize),
    ),
    "failure-reasons": (
        _DESENSITIZE_MODULE,
        lambda module, caplog: _assert_failure_reasons_are_distinguishable(
            caplog, module.desensitize
        ),
    ),
    "source-lookup": (
        _DESENSITIZE_MODULE,
        lambda module, _caplog: _assert_source_lookup_is_keyed(module.InMemoryImageSource),
    ),
    "sink-keys": (
        _DESENSITIZE_MODULE,
        lambda module, _caplog: _assert_sink_keys_are_task_scoped(module.InProcessImageSink),
    ),
    "timeout-positive": (
        _CONFIG_MODULE,
        lambda module, _caplog: _assert_timeout_setting_rejects_non_positive(module.Settings),
    ),
}


def _mutant_module_name(path: Path) -> str:
    """变异体的模块名：`desensitize` 沿用真名（日志器过滤要继续成立）；配置用独立名。"""
    if path == _DESENSITIZE_PATH:
        return _DESENSITIZE_MODULE
    return f"{_CONFIG_MODULE}__mutant"


@pytest.mark.parametrize(
    ("mutant_id", "path", "criterion_id", "replacements"),
    _MUTANTS,
    ids=[mutant[0] for mutant in _MUTANTS],
)
def test_criteria_reject_their_mutants(
    mutant_id: str,
    path: Path,
    criterion_id: str,
    replacements: tuple[tuple[str, str], ...],
    caplog: pytest.LogCaptureFixture,
) -> None:
    """**判别力自证（常驻）**：真源码变异后喂给**同一条判据**，判据 MUST 拒绝
    （抛 `AssertionError`）。

    与"对着测试自写的退化解断言"的区别：这里的输入是**生产源码的变异体**（内存编译），
    断言对象是生产代码的行为。改坏了判据、或源码锚点漂了，这条用例都会说话
    （前者：阳性对照红 / 本用例红；后者：`MutationAnchorError` 直接 error）。
    """
    module = _load_mutated_module(
        path,
        replacements,
        name=_mutant_module_name(path),
        register=path != _DESENSITIZE_PATH,
    )
    criterion = _CRITERIA[criterion_id][1]
    with pytest.raises(AssertionError):
        criterion(module, caplog)


def test_criteria_accept_the_unmutated_source(caplog: pytest.LogCaptureFixture) -> None:
    """**阳性对照**：未变异的真源码 MUST NOT 被任何判据拒绝。

    没有这条，上面那条可能因为"判据对真源码也红"而假绿（那种情况下它当然也"拒绝"变异体）。
    它同时是"判据与真实现仍然对齐"的回归网：真源码一改、判据没跟上，这里立刻红。
    """
    for _criterion_id, (module_name, criterion) in _CRITERIA.items():
        criterion(importlib.import_module(module_name), caplog)


def test_every_criterion_has_a_mutant() -> None:
    """证据表的完整性：每条判据**至少有一条**变异体在检它（清单守卫，不是行为判据）。

    它与上面的红/绿判据分工不同：这条只防"新加了一条判据却忘了配变异体"这种**静默缺口**
    （那时表面上一切皆绿，而那条判据的判别力没有任何证据）。
    """
    covered = {criterion_id for _mid, _path, criterion_id, _reps in _MUTANTS}
    missing = sorted(set(_CRITERIA) - covered)
    assert not missing, f"这些判据没有任何变异体在检它：{missing}"


def test_declaration_guard_and_empty_sequence_guard_are_equivalent() -> None:
    """两处守点对"没有声明"给出**逐字相同**的结论 ⇒ 解析器守点那一处是**冗余**的。

    第一轮报告把"把解析器的 `raise` 变异成 `return ()`"记成一条**等效变异**（判据不该红）。
    这条用例把那句结论**钉成常驻事实**：变异体与真源码对同一份输入给出同码同 reason
    （`4003` / `redaction-declaration-missing`），故不存在能分辨它们的判据。

    **钉住它的价值**：后人不会误以为"删掉解析器守点会有人发现"（那是深度防御的第二道，
    不是唯一一道）；真正的"空序列 ⇒ 失败"守点由 `detection-guard-removed` 变异单独检验。
    """
    mutant = _load_mutated_module(
        _DESENSITIZE_PATH,
        ((_MISSING_DECLARATION_ANCHOR, "    if not isinstance(declaration, str) or not "
                                       "declaration.strip():\n        return ()"),),
        name=_DESENSITIZE_MODULE,
        register=False,
    )

    verdicts: dict[str, tuple[int, str | None]] = {}
    for label, module in (
        ("real", importlib.import_module(_DESENSITIZE_MODULE)),
        ("mutant", mutant),
    ):
        escaped = _run_capturing(
            module.desensitize,
            raw_image=_png_with_declared_regions(None),
            task_id=TASK_ID,
            detector=module.DeclaredRegionDetector(),
            sink=module.InProcessImageSink(),
        )
        assert isinstance(escaped, ChannelFailureError), f"{label}：应当抛 ChannelFailureError"
        verdicts[label] = (escaped.code, escaped.reason)

    assert verdicts["real"] == verdicts["mutant"], (
        f"两处守点的结论不再相同（{verdicts}）：解析器守点不再是冗余的，"
        f"本用例登记的「等效变异」结论需要重写"
    )
    assert verdicts["real"] == (CHANNEL_FAILURE_CODE_LITERAL, "redaction-declaration-missing")


# ---------------------------------------------------------------------------
# 语义 1（正向）：按声明遮盖，且区域外不动
# ---------------------------------------------------------------------------


def test_redacts_declared_regions_irreversibly() -> None:
    """声明了 1 个区域 ⇒ 该区域变纯黑、区域外保持纯白、输出字节 ≠ 输入字节。

    断言体在 `_assert_redaction_is_effective`（**唯一一份**）：变异自证 `geometry-*`
    调用的是同一个函数对象，故"这条判据能判红"是可复核的事实。
    """
    result = _assert_redaction_is_effective(desensitize)

    assert isinstance(result, Desensitized)
    assert result.image_key == f"{SINK_KEY_PREFIX}{TASK_ID}"

    # 造图端与读取端用的是**两份独立字面量**：这里把它们钉在一起，
    # 任何一侧改名都会让本文件的遮盖断言立刻变红（而不是两边一起"改对"）。
    assert DECLARATION_KEY == DECLARATION_KEY_LITERAL


def test_output_carries_no_metadata() -> None:
    """输出 MUST NOT 带元数据（判据见 `_assert_metadata_is_stripped`）。"""
    _assert_metadata_is_stripped(desensitize)


def test_declared_key_round_trips_when_a_writer_is_explicit() -> None:
    """反向证据：元数据**能**被显式写出去 —— 上面的"读不到"不是"读法不对"。

    这条防的是"元数据判据用了无效读法"：若 `tEXt` 块根本不该那样读，那么"输出里没有它"
    可以只是因为读法无效。这里显式驱动一次写入（`canvas.info` → `PngInfo`）证明读法有效——
    于是"输出里读不到"才是有效证据。**断言对象是 Pillow 的读写行为**（仪器校准），
    不是我们的生产代码，故它不承担"生产行为"的判别力。
    """
    canvas = Image.new("RGB", (4, 4), WHITE)
    canvas.info[DECLARATION_KEY_LITERAL] = "face:1,1,1,1"
    pnginfo = PngInfo()
    for key, value in canvas.info.items():
        pnginfo.add_text(key, str(value))
    buffer = io.BytesIO()
    canvas.save(buffer, format="PNG", pnginfo=pnginfo)
    assert DECLARATION_KEY_LITERAL.encode() in buffer.getvalue(), (
        "读法失效：显式写出来的 tEXt 块读不到，上面那条「元数据被剥离」的判据不成立"
    )


# ---------------------------------------------------------------------------
# 语义 1（fail-closed）：没有声明 ⇒ 失败，MUST NOT 当干净图放行
# ---------------------------------------------------------------------------


def test_missing_declaration_fails_closed() -> None:
    """没有声明区域 ⇒ `ChannelFailureError`（`4003`），且失败原因可分辨。

    这是本阶段最危险的失效形态（R-03）：把「没检测到」当成「没有敏感信息」，
    于是原图被当成"已脱敏"外发。故它必须是**失败**，而不是"零个区域的成功"。

    **已知边界（如实登记）**：这条输入同时被两处守点覆盖（解析器 + `desensitize` 的空序列
    兜底），两者结论逐字相同，故**不存在**能把它们分开的变异体（改掉任一处，行为不变
    ⇒ 等效变异）。空序列兜底那条守点由 `test_detection_fails_closed_when_detector_returns_nothing`
    与 `detection-guard-removed` 变异单独检验。
    """
    caught: ChannelFailureError | None = None
    try:
        desensitize(
            _png_with_declared_regions(None),
            task_id=TASK_ID,
            detector=DeclaredRegionDetector(),
            sink=InProcessImageSink(),
        )
    except ChannelFailureError as exc:
        caught = exc
    assert caught is not None, "没有声明却没有失败"
    assert caught.code == CHANNEL_FAILURE_CODE_LITERAL
    assert caught.reason == "redaction-declaration-missing"


def test_empty_declaration_fails_closed() -> None:
    """声明块存在但为空串 ⇒ 同样失败（`""` 是"有块无内容"，不是"零个区域"）。"""
    caught: ChannelFailureError | None = None
    try:
        desensitize(
            _png_with_declared_regions(""),
            task_id=TASK_ID,
            detector=DeclaredRegionDetector(),
            sink=InProcessImageSink(),
        )
    except ChannelFailureError as exc:
        caught = exc
    assert caught is not None, "空声明没有被拒绝"
    assert caught.reason == "redaction-declaration-missing"


def test_malformed_declaration_fails_closed() -> None:
    """声明存在但解析不出区域（缺冒号）⇒ 失败，原因点名"声明非法"。"""
    caught: ChannelFailureError | None = None
    try:
        desensitize(
            _png_with_declared_regions("face-2-2-5-5"),
            task_id=TASK_ID,
            detector=DeclaredRegionDetector(),
            sink=InProcessImageSink(),
        )
    except ChannelFailureError as exc:
        caught = exc
    assert caught is not None, "非法声明没有被拒绝"
    assert caught.reason == "redaction-declaration-invalid"


def test_detection_fails_closed_when_detector_returns_nothing() -> None:
    """**本阶段自己**的守点：检测器返回空序列 ⇒ 失败（判据见 `_assert_detection_is_fail_closed`）。

    为什么单独一条：`DeclaredRegionDetector` 在"没有声明"时**自己就抛**，故上面那条只能证明
    "解析器会抛"，**证明不了**"`desensitize` 会把空序列当失败"（实测：把解析器那条 raise
    改成 `return ()`，那条用例照样绿——兜底把它吸收了）。空序列正是**真实检测器**最可能的
    失效形态（模型没检出人脸 / 车牌 ⇒ 返回空列表）。
    """
    _assert_detection_is_fail_closed(desensitize)


def test_zero_sized_region_fails_closed() -> None:
    """宽或高为 0 的区域 ⇒ 失败：它遮盖不了任何像素，"成功"是假的。"""
    caught: ChannelFailureError | None = None
    try:
        desensitize(
            _png_with_declared_regions("face:2,2,0,5"),
            task_id=TASK_ID,
            detector=DeclaredRegionDetector(),
            sink=InProcessImageSink(),
        )
    except ChannelFailureError as exc:
        caught = exc
    assert caught is not None, "零尺寸区域没有被拒绝"
    assert caught.reason == "redaction-declaration-invalid"


def test_out_of_canvas_region_fails_closed() -> None:
    """声明里的区域越出画布 ⇒ 失败（判据见 `_assert_out_of_canvas_is_rejected`）。"""
    _assert_out_of_canvas_is_rejected(desensitize)


def test_two_declared_regions_are_both_covered() -> None:
    """两个区域（工单给的两档声明形态）都被遮盖 —— 防"只遮第一个"的实现。"""
    sink = InProcessImageSink()
    result = desensitize(
        _png_with_declared_regions("face:1,1,3,3;plate:15,15,4,4"),
        task_id=TASK_ID,
        detector=DeclaredRegionDetector(),
        sink=sink,
    )

    assert result.regions == 2
    out = Image.open(io.BytesIO(sink.fetch(image_key=result.image_key)))
    assert out.getpixel((2, 2)) == BLACK, "第一档区域（face）没被遮盖"
    assert out.getpixel((17, 17)) == BLACK, "第二档区域（plate）没被遮盖"
    assert out.getpixel((10, 10)) == WHITE, "两个区域之间的像素被误改"


# ---------------------------------------------------------------------------
# 语义 2：解码失败 / 重绘失败 / 源缺失 ⇒ 失败
# ---------------------------------------------------------------------------


def test_undecodable_image_fails_closed() -> None:
    """不是图像 ⇒ 失败（判据见 `_assert_undecodable_is_fail_closed`）。"""
    _assert_undecodable_is_fail_closed(desensitize)


def test_source_missing_fails_closed() -> None:
    """源 MUST 按键命中；未登记的键 ⇒ 失败（判据见 `_assert_source_lookup_is_keyed`）。

    正向与 fail-closed 共用**同一条判据函数**（第一轮评审要求："主用例与自证用同一个函数对象"），
    故原来的 `test_source_returns_registered_bytes_unchanged` 已折进本判据的第一个断言。
    """
    _assert_source_lookup_is_keyed(InMemoryImageSource)


def test_redraw_failure_fails_closed(monkeypatch: pytest.MonkeyPatch) -> None:
    """重绘（保存）失败 ⇒ `ChannelFailureError`（`image-redaction-failed`，`4003`）。

    为什么这条分支需要**注入**故障：真实的保存失败是磁盘满 / 编码器内部错误这类环境问题，
    离线段既造不出来也不可控。故把故障打在 **Pillow 的边界**（`Image.Image.save`）上，
    验的是我们这一侧的行为：**任何**保存期异常都必须被映射成 `4003` —— 逃逸出去会变成
    「未预期异常 `5000`」，而调用方按 `5000` 处置等于"脱敏没做完却当成做完了"。

    这条用例同时是修复轮 M-2 的答复：`image-redaction-failed` 分支**可达且有判据**（不是死分支），
    故保留该分支而不删除。
    """
    raw = _png_with_declared_regions(DECLARATION)  # 必须在打桩之前造图（造图自己也要 save）

    def _boom(*args: object, **kwargs: object) -> None:
        raise OSError("注入：编码器写盘失败")

    monkeypatch.setattr(Image.Image, "save", _boom)

    caught: ChannelFailureError | None = None
    try:
        desensitize(
            raw,
            task_id=TASK_ID,
            detector=DeclaredRegionDetector(),
            sink=InProcessImageSink(),
        )
    except ChannelFailureError as exc:
        caught = exc
    assert caught is not None, "保存失败没有被映射成 ChannelFailureError（会逃逸成 5000）"
    assert caught.code == CHANNEL_FAILURE_CODE_LITERAL
    assert caught.reason == "image-redaction-failed"


def test_in_process_sink_rejects_unknown_key() -> None:
    """未存过的键 MUST 抛错，MUST NOT 返回空 bytes 假装成功。"""
    caught: ChannelFailureError | None = None
    try:
        InProcessImageSink().fetch(image_key="desensitized/never-stored")
    except ChannelFailureError as exc:
        caught = exc
    assert caught is not None, "未存过的键没有失败"
    assert caught.reason == "desensitized-image-missing"


def test_in_process_sink_keys_are_isolated_per_task() -> None:
    """落点键按任务隔离（判据见 `_assert_sink_keys_are_task_scoped`）。"""
    _assert_sink_keys_are_task_scoped(InProcessImageSink)


def test_decompression_bomb_guard_stays_on() -> None:
    """Pillow 的解压炸弹护栏 MUST 保持生效（判据见 `_assert_bomb_guard_is_enforced`）。"""
    _assert_bomb_guard_is_enforced(desensitize)


# ---------------------------------------------------------------------------
# 裁定 R14：两种失败原因 MUST 可分辨（异常字段 + 日志记录，两层都要）
# ---------------------------------------------------------------------------


def test_failure_reasons_are_distinguishable(caplog: pytest.LogCaptureFixture) -> None:
    """`redaction-declaration-missing` 与 `image-undecodable` MUST 分得出来。

    判据（唯一一份）在 `_assert_failure_reasons_are_distinguishable`：日志层（结构化 `reason`
    + 正文里也能读到）、异常层（`exc.reason`）、以及"用户可见 message MUST NOT 携带内部细节"
    （`message` / `str(exc)` 都等于平台文案，且不含内部 reason 字符串）。
    """
    _assert_failure_reasons_are_distinguishable(caplog, desensitize)


# ---------------------------------------------------------------------------
# 配置项（可标定项）在默认段就可验证：不必连任何依赖
# ---------------------------------------------------------------------------


def test_desensitize_timeout_setting_is_registered_and_positive() -> None:
    """`desensitize_timeout_s` 默认 3.0 且**严格大于 0**（判据见 `_assert_timeout_...`）。

    **文档未规定数字**，故这是**可标定项**（登记进报告）：脱敏是本地 CPU 活，量级与
    `ai_call_timeout_s`（5.0）同档但更短。MUST NOT 把 3.0 当成平台口径写进生产代码的语义里。
    """
    _assert_timeout_setting_rejects_non_positive(Settings)


def test_module_docstring_declares_the_m1_gap() -> None:
    """M1 登记缺口 MUST 写在模块 docstring 里（真实检测器与对象存储未接入）。

    这条守的是**诚实性**：没有它，后来者只看到"检测器"三个字，很容易以为已经接了
    真实人脸 / 车牌模型。断言"docstring 里同时出现缺口相关词"是弱判据，但足以让
    「删掉那段话」立刻变红。
    """
    import aicore.service.desensitize as module

    docstring = module.__doc__ or ""
    assert "M1" in docstring
    assert "确定性替身" in docstring
    assert "未接入" in docstring


# ---------------------------------------------------------------------------
# 契约形状（工单逐字签名）：把"后续任务按此调用"这件事钉住
# ---------------------------------------------------------------------------


def test_desensitize_is_synchronous_and_keyword_only() -> None:
    """`desensitize` 是**纯同步函数**，后续参数 key-only（Task 3 的调用点据此写）。"""
    import inspect

    signature = inspect.signature(desensitize)
    assert not inspect.iscoroutinefunction(desensitize), "本阶段是纯同步函数，不许变协程"
    assert signature.parameters["raw_image"].kind is inspect.Parameter.POSITIONAL_OR_KEYWORD
    for name in ("task_id", "detector", "sink"):
        assert signature.parameters[name].kind is inspect.Parameter.KEYWORD_ONLY, name


def test_desensitized_is_a_frozen_slots_dataclass() -> None:
    """`Desensitized` 的三个字段与"不可变"的形状（工单逐字）。"""
    import dataclasses

    result = Desensitized(image_key=f"{SINK_KEY_PREFIX}{TASK_ID}", regions=1, bytes_len=42)
    assert (result.image_key, result.regions, result.bytes_len) == (
        f"{SINK_KEY_PREFIX}{TASK_ID}",
        1,
        42,
    )
    with pytest.raises(dataclasses.FrozenInstanceError):
        result.regions = 2  # type: ignore[misc]


def test_redaction_region_carries_the_declared_geometry() -> None:
    """`RedactionRegion` 的字段顺序正是声明串的顺序（后续任务按位置读）。"""
    region = RedactionRegion("plate", 50, 60, 70, 80)
    assert tuple(region) == ("plate", 50, 60, 70, 80)
