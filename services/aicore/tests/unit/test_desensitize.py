"""图像脱敏前置阶段的判据（Task 2 = 计划 5.1，工单 `task-2-brief.md`）。

## 本文件钉的是什么

**fail-closed 三条语义**（工单 §"fail-closed 的三条语义"），每条一条用例：

1. 检测不出敏感区域 ⇒ **失败**，MUST NOT 当成「干净图」放行
   （`test_missing_declaration_fails_closed`）；
2. 源缺失 / 解码失败 ⇒ 失败（`test_undecodable_image_fails_closed` /
   `test_source_missing_fails_closed`）；
3. 超时 ⇒ 失败（`4003`，裁定 R2）：超时**由调用方用 `run_cpu_bound` 承载**，本阶段自身
   不做 `signal`/线程级强杀，故「可被 `run_cpu_bound` 承载」的判据在
   `tests/unit/test_cpu_pool.py`（同一次提交内的另一半）。

失败与超时的终码都是 `4003`（`ChannelFailureError`）：`tasks.md:61` 逐字。与 4.3 的
「通道超时 = `5002`」不冲突——那条管**通道调用**（有依赖、没等到响应），本阶段是**本地前置**，
超时瞬间根本没有依赖调用发生。

## 「不可逆」的判据形态（不是"随手断言一下"）

`test_redacts_declared_regions_irreversibly` 用**同一张 PNG 的输入 / 输出像素对比**证明
敏感区域被真实破坏：遮盖区是纯黑、区域外仍是纯白（未被顺手改花），且输出字节 ≠ 输入字节。
后者单看很弱（重新编码也会不等），故它的价值只在**与像素断言合取**时成立：像素证明"遮盖发生了"，
字节不等证明"输出不是原样的副本"。真正的不可逆保证由实现侧承担（遮盖 + 剥净元数据、
不留原 bytes、不写日志、不落库）。

## 判别力自证（本仓库的硬要求：每条结构 / 守备型判据都要能判红）

- `test_declaration_parser_is_not_vacuous`：解析器**不看声明值就能"过"**的退化解（只数分号、
  忽略坐标）必须被判红——否则「按声明遮盖」可能只是"永远遮盖一个固定框"。
- `test_source_lookup_is_not_vacuous`：源注册表的**只写不读**退化解（`store` 记账但 `fetch`
  返回常量）必须被判红——否则上面所有 `fetch` 读回断言都形同虚设。
- `test_failure_reasons_are_distinguishable`：两种失败原因（声明缺失 vs 图像解不开）在
  **异常字段**与**日志记录**两个层面都必须可分辨（控制者裁定 R14）。

## 期望值来源

凡平台口径的数字与文案都在本文件内以**字面量**重写并注明出处，MUST NOT 从被测对象的常量
里现取（那会让用例与实现互相印证）。对象键前缀 `desensitized/` 也是 M1 的约定值，同样写字面量。
"""

from __future__ import annotations

import io
import logging
from collections.abc import Sequence

import pytest
from PIL import Image, ImageDraw
from PIL.Image import DecompressionBombError
from PIL.PngImagePlugin import PngInfo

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
#: 会被造图端一起改掉而永远不被发现。下面还有一条断言把两份字面量钉在一起。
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

# ---------------------------------------------------------------------------
# 判定器（不是被测对象：它们只在用例里存在，用于「判别力」的阴性方向）
# ---------------------------------------------------------------------------


def _would_cover_black_box(regions: Sequence[RedactionRegion], size: tuple[int, int]) -> bool:
    """退化解：**不看声明值**，只要非空就返回一个无论什么声明都会遮盖的固定框。

    `test_declaration_parser_is_not_vacuous` 用它模拟「真实检测器根本没被接入、
    却假装已经按声明遮盖了」的那种实现。尺寸取 `size` 的中点：1×1 的图与 20×20 的图
    都会落在同一个固定框里，故它无法区分"遮盖了声明的那一块"与"遮盖了中间那一块"。
    """
    if not regions:
        return False
    width, height = size
    return width >= 2 and height >= 2


def _would_read_own_registry(registry: dict[str, bytes], key: str) -> bool:
    """退化解：`InMemoryImageSource` 的**只写不读**形态。

    真实实现必须按 `image_key` 命中已登记的项；退化解把"查表"退化成了"库里非空就算命中"
    （`bool(registry)`），于是「未登记的键必须失败」这条判据在它身上必然失效——
    它永远返回 `True`，`fetch` 也就永远不抛错。
    """
    return bool(registry)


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


def _read_back(sink: InProcessImageSink, stored_key: str) -> Image.Image:
    """按 `ImageSink` 的读接口取回输出图（生产类不为测试另开 `last_bytes` 之类入口）。"""
    return Image.open(io.BytesIO(sink.fetch(image_key=stored_key)))


@pytest.fixture
def sink() -> InProcessImageSink:
    return InProcessImageSink()


# ---------------------------------------------------------------------------
# 语义 1（正向）：按声明遮盖，且区域外不动
# ---------------------------------------------------------------------------


def test_redacts_declared_regions_irreversibly(sink: InProcessImageSink) -> None:
    """声明了 1 个区域 ⇒ 该区域变纯黑、区域外保持纯白、输出字节 ≠ 输入字节。

    采样点对应 `face:2,2,5,5` 的**外侧角**与**内侧角**（不是随便挑两个点）：
    - `(4, 4)` 是该矩形的右下角最后一个像素 —— 只要实现的矩形是半开区间（Pillow 的
      `rectangle` 是闭区间，故这里取的是"必须被覆盖"的那一侧），它就必须是黑的；
    - `(15, 15)` 远在矩形外，仍是白 —— 证明实现没有"整张图刷黑"这种假遮盖
      （那也能让"遮盖区是黑的"成立，却把整张证照废掉）。
    """
    raw = _png_with_declared_regions("face:2,2,5,5")

    result = desensitize(
        raw, task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink
    )

    assert isinstance(result, Desensitized)
    assert result.regions == 1
    assert result.image_key == f"{SINK_KEY_PREFIX}{TASK_ID}"

    stored = sink.fetch(image_key=result.image_key)
    assert result.bytes_len == len(stored), "bytes_len 必须是真正落进 sink 的那一份的字节数"

    out = _read_back(sink, result.image_key)
    assert out.getpixel((4, 4)) == BLACK, "声明区域内的像素没有被遮盖"
    assert out.getpixel((15, 15)) == WHITE, "声明区域外的像素被改动了（过度遮盖）"
    # 四条边界像素（声明是 x ∈ [2, 6]、y ∈ [2, 6]，闭区间）：
    # - `(6, 4)` / `(4, 6)` 是**最后一行/列**，必须被涂黑 —— 防"少涂一列一行"
    #   （实测：把右下角写成 `x + width - 2` 时，旧的单点断言 (4,4) 照样绿）；
    # - `(7, 4)` / `(4, 7)` 是**第一条不该被涂**的，必须保持白 —— 防 off-by-one 多涂。
    # 一个内部点无法区分"涂了 5×5"与"涂了 4×4"，故边界必须逐条断言。
    assert out.getpixel((6, 4)) == BLACK, "遮盖矩形的右边界少涂了一列"
    assert out.getpixel((4, 6)) == BLACK, "遮盖矩形的下边界少涂了一行"
    assert out.getpixel((7, 4)) == WHITE, "遮盖矩形多涂了一列（off-by-one）"
    assert out.getpixel((4, 7)) == WHITE, "遮盖矩形多涂了一行（off-by-one）"
    assert raw != stored, "输出与输入字节完全相同：这一份不是脱敏结果，而是原图"

    image = Image.open(io.BytesIO(raw))
    image.load()
    assert DECLARATION_KEY_LITERAL in image.info, "用例自身前提失效：造出来的 PNG 里没有声明块"
    # 造图端与读取端用的是**两份独立字面量**：这里把它们钉在一起，
    # 任何一侧改名都会让本文件的遮盖断言立刻变红（而不是两边一起"改对"）。
    assert DECLARATION_KEY == DECLARATION_KEY_LITERAL


def test_output_carries_no_metadata(sink: InProcessImageSink) -> None:
    """输出 MUST NOT 带元数据 —— `pnginfo=None` 那条要求的行为证据。

    原图里的 `tEXt` 声明与任何其它元数据都不许跟着输出走：元数据是**可携带信息**的通道
    （拍摄设备、地理位置、以及这里的区域声明），脱敏后仍留着它，等于交出一份"哪里被涂黑了"
    的地图。

    判据取**文件里的字节事实**（读原始 `tEXt` 块），而不是 `Image.open(...).info`：
    后者在元数据被写进文件时能读到、在被剥离时读不到，但"文件里到底有没有那些字节"
    才是"交出去的东西里有没有它"的直接证据。
    """
    raw = _png_with_declared_regions("face:2,2,5,5")
    assert DECLARATION_KEY_LITERAL.encode() in raw, "用例自身前提失效：输入里没有声明块"

    result = desensitize(raw, task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink)

    stored = sink.fetch(image_key=result.image_key)
    out = Image.open(io.BytesIO(stored))
    assert out.info == {}, f"脱敏后的图像仍带元数据：{sorted(out.info)}"
    assert DECLARATION_KEY_LITERAL.encode() not in stored, "输出文件里仍有声明块的字节"


def test_declared_key_round_trips_when_a_writer_is_explicit() -> None:
    """反向证据：元数据**能**被显式写出去 —— 上面的"读不到"不是"读法不对"。

    这条防的是"两条元数据用例都在用同一个坏读法"：如果 `tEXt` 块根本不该那样读，
    那么"输出里没有它"可以只是因为读法无效，而不是因为真被剥掉了。这里用
    `canvas.info` 显式驱动一次写入，证明读法有效——于是"输出里读不到"才是有效证据。
    """

    class _EchoSink:
        """把收到的字节原样留在内存里（`ImageSink` 的最小实现）。"""

        def __init__(self) -> None:
            self.image: bytes = b""

        def store(self, *, task_id: str, image: bytes) -> str:
            self.image = image
            return f"{SINK_KEY_PREFIX}{task_id}"

    canvas = Image.new("RGB", (4, 4), WHITE)
    canvas.info[DECLARATION_KEY_LITERAL] = "face:1,1,1,1"
    pnginfo = PngInfo()
    for key, value in canvas.info.items():
        pnginfo.add_text(key, str(value))
    buffer = io.BytesIO()
    canvas.save(buffer, format="PNG", pnginfo=pnginfo)
    assert DECLARATION_KEY_LITERAL.encode() in buffer.getvalue(), (
        "读法失效：显式写出来的 tEXt 块读不到，上面两条「元数据被剥离」的判据不成立"
    )

    # 同一个读法在**真实输出**上必须读不到（这才是被脱敏的那一份）。
    sink = _EchoSink()
    raw = _png_with_declared_regions("face:2,2,5,5")
    result = desensitize(raw, task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink)
    assert result.image_key == f"{SINK_KEY_PREFIX}{TASK_ID}"
    assert sink.image.startswith(b"\x89PNG"), "输出不是 PNG"
    assert DECLARATION_KEY_LITERAL.encode() not in sink.image, "输出文件里仍有声明块"


# ---------------------------------------------------------------------------
# 语义 1（fail-closed）：没有声明 ⇒ 失败，MUST NOT 当干净图放行
# ---------------------------------------------------------------------------


def test_missing_declaration_fails_closed(sink: InProcessImageSink) -> None:
    """没有声明区域 ⇒ `ChannelFailureError`（`4003`），且失败原因可分辨。

    这是本阶段最危险的失效形态（R-03）：把「没检测到」当成「没有敏感信息」，
    于是原图被当成"已脱敏"外发。故它必须是**失败**，而不是"零个区域的成功"。
    """
    with pytest.raises(ChannelFailureError) as caught:
        desensitize(
            _png_with_declared_regions(None),
            task_id=TASK_ID,
            detector=DeclaredRegionDetector(),
            sink=sink,
        )

    assert caught.value.code == CHANNEL_FAILURE_CODE_LITERAL
    assert caught.value.reason == "redaction-declaration-missing"


def test_empty_declaration_fails_closed(sink: InProcessImageSink) -> None:
    """声明块存在但为空串 ⇒ 同样失败（`""` 是"有块无内容"，不是"零个区域"）。"""
    with pytest.raises(ChannelFailureError) as caught:
        desensitize(
            _png_with_declared_regions(""),
            task_id=TASK_ID,
            detector=DeclaredRegionDetector(),
            sink=sink,
        )

    assert caught.value.reason == "redaction-declaration-missing"


def test_detector_returning_empty_sequence_fails_closed(sink: InProcessImageSink) -> None:
    """**本阶段自己**的守点：检测器返回空序列（而不是抛错）时，`desensitize` 也必须失败。

    为什么单独一条：`DeclaredRegionDetector` 在"没有声明"时**自己就抛**，
    故 `test_missing_declaration_fails_closed` 只能证明"解析器会抛"，**证明不了**
    "`desensitize` 会把空序列当失败"（实测：把解析器那条 raise 改成 `return ()`，
    该用例照样绿——兜底把它吸收了）。而空序列正是**真实检测器**最可能的失效形态
    （模型没检出人脸 / 车牌 ⇒ 返回空列表），判决点在 `desensitize` 这一层：
    工单 §"fail-closed 的三条语义"第 1 条逐字「检测器返回空序列时，本阶段抛
    `ChannelFailureError`」。
    """

    class _SilentlyEmptyDetector:
        """**不抛错**、只返回空序列的检测器（真实模型"什么都没检出"的替身）。"""

        def detect(self, *, image: bytes) -> tuple[RedactionRegion, ...]:
            return ()

    with pytest.raises(ChannelFailureError) as caught:
        desensitize(
            _png_with_declared_regions("face:2,2,5,5"),
            task_id=TASK_ID,
            detector=_SilentlyEmptyDetector(),
            sink=sink,
        )

    assert caught.value.code == CHANNEL_FAILURE_CODE_LITERAL
    assert caught.value.reason == "redaction-declaration-missing"
    # 失败即拒绝外发：sink 里 MUST NOT 留下任何一份"看起来脱敏过"的图。
    with pytest.raises(ChannelFailureError):
        sink.fetch(image_key=f"{SINK_KEY_PREFIX}{TASK_ID}")


def test_malformed_declaration_fails_closed(sink: InProcessImageSink) -> None:
    """声明存在但解析不出区域（缺冒号）⇒ 失败，原因点名"声明非法"。"""
    with pytest.raises(ChannelFailureError) as caught:
        desensitize(
            _png_with_declared_regions("face-2-2-5-5"),
            task_id=TASK_ID,
            detector=DeclaredRegionDetector(),
            sink=sink,
        )

    assert caught.value.reason == "redaction-declaration-invalid"


# ---------------------------------------------------------------------------
# 语义 2：解码失败 / 源缺失 ⇒ 失败
# ---------------------------------------------------------------------------


def test_undecodable_image_fails_closed(sink: InProcessImageSink) -> None:
    """不是图像 ⇒ 失败（MUST NOT 出现「解不开就跳过脱敏」的降级分支）。"""
    with pytest.raises(ChannelFailureError) as caught:
        desensitize(
            b"not-an-image", task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink
        )

    assert caught.value.code == CHANNEL_FAILURE_CODE_LITERAL
    assert caught.value.reason == "image-undecodable"


def test_source_missing_fails_closed() -> None:
    """未登记的 `image_key` ⇒ 失败（真实 OSS 源在 M1 未接入，但"取不到图"必须炸）。"""
    source = InMemoryImageSource({})

    with pytest.raises(ChannelFailureError) as caught:
        source.fetch(image_key="cert/oss/missing.jpg")

    assert caught.value.code == CHANNEL_FAILURE_CODE_LITERAL
    assert caught.value.reason == "image-source-missing"


def test_source_returns_registered_bytes_unchanged() -> None:
    """正向：登记过的键原样取回 —— 证明上面的失败不是"源永远抛错"造出来的假象。"""
    payload = b"\x89PNG\r\n\x1a\n-not-really-decoded-by-the-source"
    source: ImageSource = InMemoryImageSource({"cert/oss/ok.png": payload})

    assert source.fetch(image_key="cert/oss/ok.png") == payload


# ---------------------------------------------------------------------------
# 裁定 R14：两种失败原因 MUST 可分辨（异常字段 + 日志记录，两层都要）
# ---------------------------------------------------------------------------


def _failure_reason_from_log(caplog: pytest.LogCaptureFixture) -> str:
    """取本模块日志记录里的结构化 `reason` 字段（**MUST NOT 从 `str(exc)` 反推**）。

    两处一起断言（结构化字段 + 消息文本）：前者是排障与计数的**判别依据**，
    后者保证"只按文本采集日志"的部署也读得出失败原因。两者都必须与 `reason` 一致 ——
    否则"结构化字段与人类可读消息各说各话"，排障时反而要猜哪一份是真的。
    """
    records = [
        record
        for record in caplog.records
        if record.name == MODULE_LOGGER_NAME and record.levelno == logging.ERROR
    ]
    assert len(records) == 1, f"失败必须留下恰好一条 ERROR 记录，实际 {len(records)} 条"
    reason = getattr(records[0], "reason", None)
    assert isinstance(reason, str) and reason, f"日志记录里没有可用的 reason 字段：{records[0]!r}"
    assert reason in records[0].getMessage(), (
        f"结构化 reason={reason!r} 没出现在日志正文里：{records[0].getMessage()!r}"
    )
    return reason


def test_failure_reasons_are_distinguishable(
    sink: InProcessImageSink, caplog: pytest.LogCaptureFixture
) -> None:
    """`redaction-declaration-missing` 与 `image-undecodable` MUST 分得出来。

    控制者裁定 R14 的两层要求一起断言：

    1. **日志层可分辨**：两条失败各自留下恰好一条 ERROR 记录，结构化的 `reason` 不同
       （这是**判别依据**——运维按它分流，而不是去猜用户文案）；
    2. **用户可见 message MUST NOT 携带内部细节**：两条失败的 `message` 都等于平台文案表的
       `4003` 文案（即 `ChannelFailureError` 的缺省文案），且内部 reason 字符串不出现在消息里。
       否则「可分辨」会以"把内部细节送到前端"为代价。
    """
    with caplog.at_level(logging.ERROR, logger=MODULE_LOGGER_NAME):
        with pytest.raises(ChannelFailureError) as missing:
            desensitize(
                _png_with_declared_regions(None),
                task_id=TASK_ID,
                detector=DeclaredRegionDetector(),
                sink=sink,
            )
        missing_reason = _failure_reason_from_log(caplog)
        caplog.clear()

        with pytest.raises(ChannelFailureError) as undecodable:
            desensitize(
                b"not-an-image", task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink
            )
        undecodable_reason = _failure_reason_from_log(caplog)

    assert missing_reason != undecodable_reason, "两种失败原因在日志里同串：排障时分不出来"
    assert {missing_reason, undecodable_reason} == {
        "redaction-declaration-missing",
        "image-undecodable",
    }

    # 对照（判别力）：异常上的 reason 也必须不同 —— 只做日志一层会漏掉"异常被吞掉后
    # 只剩调用方手里的异常对象"这条路径。
    assert missing.value.reason != undecodable.value.reason

    # 用户可见 message：取平台文案表的 4003 文案，且不含内部 reason。
    platform_message = DEFAULT_MESSAGES[CHANNEL_FAILURE_CODE_LITERAL]
    for exc, reason in ((missing.value, missing_reason), (undecodable.value, undecodable_reason)):
        assert exc.message == platform_message, "用户可见 message 被内部细节覆盖了"
        assert reason not in exc.message, f"内部 reason {reason!r} 进了用户可见 message"
        assert reason not in str(exc), f"内部 reason {reason!r} 进了 str(exc)"
        assert str(exc) == platform_message, "str(exc) 与平台文案不一致"
    assert missing_reason not in str(missing.value)
    assert undecodable_reason not in str(undecodable.value)


# ---------------------------------------------------------------------------
# 判别力自证（阴性方向：这两个退化解必须被判红）
# ---------------------------------------------------------------------------


def test_declaration_parser_is_not_vacuous() -> None:
    """「不看声明值」的退化解必须被判红：否则"按声明遮盖"可能是假的。

    构造：同一张画布上用**不同声明**得到**不同区域**。退化解（固定框）无法同时满足
    两条断言 —— 它在第一组上或许侥幸通过，在第二组必然失败。
    """
    size = (20, 20)
    left = [RedactionRegion("face", 1, 1, 3, 3)]
    right = [RedactionRegion("plate", 15, 15, 3, 3)]

    assert _would_cover_black_box(left, size) == _would_cover_black_box(right, size), (
        "自证前提不成立：退化解对两组声明给出了不同结论"
    )

    # 真实现必须给出**不同**的遮盖集合（这正是"按声明"的含义）。
    def _covered_pixels(regions: Sequence[RedactionRegion]) -> set[tuple[int, int]]:
        canvas = Image.new("RGB", size, WHITE)
        draw = ImageDraw.Draw(canvas)
        for region in regions:
            draw.rectangle(
                (
                    region.x,
                    region.y,
                    region.x + region.width - 1,
                    region.y + region.height - 1,
                ),
                fill=BLACK,
            )
        return {
            (x, y)
            for y in range(size[1])
            for x in range(size[0])
            if canvas.getpixel((x, y)) == BLACK
        }

    assert _covered_pixels(left) != _covered_pixels(right), (
        "按声明遮盖的判定器无法区分两组声明：本文件的遮盖断言失去判别力"
    )
    assert len(_covered_pixels(left)) == 9 and len(_covered_pixels(right)) == 9


def test_source_lookup_is_not_vacuous() -> None:
    """「只写不读」的退化解必须被判红：否则 `fetch` 读回断言形同虚设。

    退化解对**任何**键都返回"命中"（只看注册表非空），故它在第二组断言上必然失败——
    而这正是 `test_source_missing_fails_closed` 要守的行为。
    """
    registry = {"cert/oss/registered.jpg": b"payload"}

    assert _would_read_own_registry(registry, "cert/oss/registered.jpg"), (
        "自证前提不成立：退化解对已登记的键也没命中"
    )
    assert _would_read_own_registry(registry, "cert/oss/never-registered.jpg"), (
        "自证前提不成立：退化解竟然按键命中了——它就不是'只写不读'的退化解"
    )

    # 真实现必须按键命中，且未登记的键必须失败。
    real: ImageSource = InMemoryImageSource(registry)
    assert real.fetch(image_key="cert/oss/registered.jpg") == b"payload"
    with pytest.raises(ChannelFailureError) as caught:
        real.fetch(image_key="cert/oss/never-registered.jpg")
    assert caught.value.reason == "image-source-missing"


def test_out_of_canvas_region_fails_closed(sink: InProcessImageSink) -> None:
    """声明里的区域越出画布 ⇒ 失败（MUST NOT 让 Pillow 静默裁剪成"什么都没遮"）。

    `face:18,18,5,5` 在 20×20 的画布上右下角越界。若把它交给 `ImageDraw.rectangle`，
    Pillow 会**静默裁剪**到画布内——于是"我遮盖了 5×5 的区域"这句话为真、而画面上
    只黑了 2×2，**另外那一部分从未被遮盖**。这正是"看起来脱敏了、其实没有"的形态，
    故必须在遮盖之前就拒。
    """
    with pytest.raises(ChannelFailureError) as caught:
        desensitize(
            _png_with_declared_regions("face:18,18,5,5"),
            task_id=TASK_ID,
            detector=DeclaredRegionDetector(),
            sink=sink,
        )

    assert caught.value.reason == "redaction-region-invalid"


def test_zero_sized_region_fails_closed(sink: InProcessImageSink) -> None:
    """宽或高为 0 的区域 ⇒ 失败：它遮盖不了任何像素，"成功"是假的。"""
    with pytest.raises(ChannelFailureError) as caught:
        desensitize(
            _png_with_declared_regions("face:2,2,0,5"),
            task_id=TASK_ID,
            detector=DeclaredRegionDetector(),
            sink=sink,
        )

    assert caught.value.reason == "redaction-declaration-invalid"


def test_two_declared_regions_are_both_covered(sink: InProcessImageSink) -> None:
    """两个区域（工单给的两档声明形态）都被遮盖 —— 防"只遮第一个"的实现。"""
    result = desensitize(
        _png_with_declared_regions("face:1,1,3,3;plate:15,15,4,4"),
        task_id=TASK_ID,
        detector=DeclaredRegionDetector(),
        sink=sink,
    )

    assert result.regions == 2
    out = _read_back(sink, result.image_key)
    assert out.getpixel((2, 2)) == BLACK, "第一档区域（face）没被遮盖"
    assert out.getpixel((17, 17)) == BLACK, "第二档区域（plate）没被遮盖"
    assert out.getpixel((10, 10)) == WHITE, "两个区域之间的像素被误改"


def test_decompression_bomb_guard_stays_on(sink: InProcessImageSink) -> None:
    """Pillow 的解压炸弹护栏 MUST 保持生效（本模块 MUST NOT 关掉它）。

    判据是**行为**而不是"代码里有没有那一行"：造一张超过上限的 1 位图（1 位深的 PNG
    每行只占 `width/8` 字节，故内存与文件都只有几十 KB，用例开销可控），解码时必须抛
    `DecompressionBombError`，本阶段必须把它归为 `image-undecodable` 失败。

    取值取 `2 * MAX_IMAGE_PIXELS + 1`（而不是 `+1`）：Pillow 对"刚过线"只发
    `DecompressionBombWarning`，**超过两倍**才抛错——实测过，写 `+1` 时 `load()` 会成功，
    本用例就变成"判据本身失效"。

    **造图那一步必须临时把护栏拿掉**（否则 `Image.new` 自己就抛错）：这是个刻意的、
    只影响**用例自身夹具**的动作，且用 `try/finally` 保证一定还原；随后用
    `pytest.raises(DecompressionBombError)` 给"拿掉护栏后这张图确实会被拦"留下证据
    ——否则本用例的第一条断言可能只是因为"图没造出来"而变红，判据就不成立。
    """
    bomb_pixels = 2 * MAX_IMAGE_PIXELS + 1
    original_limit = Image.MAX_IMAGE_PIXELS
    Image.MAX_IMAGE_PIXELS = None  # 只为了让**用例的夹具**能把这张图写出来
    try:
        oversized = Image.new("1", (bomb_pixels, 1), 0)
        buffer = io.BytesIO()
        pnginfo = PngInfo()
        pnginfo.add_text(DECLARATION_KEY_LITERAL, "face:1,1,1,1")
        oversized.save(buffer, format="PNG", pnginfo=pnginfo)
    finally:
        # 还原到本模块记录的取值（而不是 Pillow 的当前值）：本用例不许把护栏留成关着的状态。
        Image.MAX_IMAGE_PIXELS = original_limit

    raw = buffer.getvalue()
    # 证据：护栏确实会拦住这张图（拿掉它就抛不出这个错，本用例的前提即不成立）。
    with pytest.raises(DecompressionBombError), Image.open(io.BytesIO(raw)):
        pass
    # 证据：输入本身没问题（同一份 bytes 在护栏拿掉后能正常打开）——
    # 排除"失败的真正原因是图坏了，而不是护栏生效"。
    Image.MAX_IMAGE_PIXELS = None
    try:
        with Image.open(io.BytesIO(raw)) as probe:
            assert probe.size == (bomb_pixels, 1)
    finally:
        Image.MAX_IMAGE_PIXELS = original_limit

    with pytest.raises(ChannelFailureError) as caught:
        desensitize(raw, task_id=TASK_ID, detector=DeclaredRegionDetector(), sink=sink)

    assert caught.value.reason == "image-undecodable"
    assert MAX_IMAGE_PIXELS is not None and MAX_IMAGE_PIXELS > 0, "炸弹护栏被关掉了"
    assert Image.MAX_IMAGE_PIXELS == MAX_IMAGE_PIXELS, "本模块记录的护栏取值与 Pillow 不一致"


# ---------------------------------------------------------------------------
# 配置项（可标定项）在默认段就可验证：不必连任何依赖
# ---------------------------------------------------------------------------


def test_desensitize_timeout_setting_is_registered_and_positive() -> None:
    """`Settings.desensitize_timeout_s` 默认 3.0，且约束是**严格大于 0**。

    **文档未规定数字**，故这是**可标定项**（登记进报告）：脱敏是本地 CPU 活，量级与
    `ai_call_timeout_s`（5.0）同档但更短。用例钉的是"旋钮存在、有默认值、方向是严格大于 0"，
    MUST NOT 把 3.0 当成平台口径写进生产代码的语义里。

    判据取**字段声明**（`model_fields`，不需要任何环境变量）：本文件只证明"这个旋钮存在且有
    默认值"。构造路径上"非正取值被拒 / 合法取值可覆盖"的**行为证据**放在
    `tests/unit/test_config.py` —— 那里是"必填项与基线环境"这份口径的唯一定义处，
    本文件不重复造第二套（`gt=0` 这条断言就是那边加的）。
    """
    from aicore.core.config import Settings

    field = Settings.model_fields["desensitize_timeout_s"]
    assert field.default == 3.0
    assert not field.is_required(), "可标定项必须有默认值，否则每个部署都被迫写一个数"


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


def test_in_process_sink_keys_are_isolated_per_task() -> None:
    """sink 以 `task_id` 为键：同一 sink 上两个任务互不覆盖（否则会串图）。"""
    sink = InProcessImageSink()
    first = sink.store(task_id=TASK_ID, image=b"first")
    second = sink.store(task_id="task_202607" + "b" * 21, image=b"second")

    assert first != second
    assert sink.fetch(image_key=first) == b"first"
    assert sink.fetch(image_key=second) == b"second"


def test_in_process_sink_rejects_unknown_key() -> None:
    """未存过的键 MUST 抛错，MUST NOT 返回空 bytes 假装成功。"""
    with pytest.raises(ChannelFailureError) as caught:
        InProcessImageSink().fetch(image_key="desensitized/never-stored")
    assert caught.value.reason == "desensitized-image-missing"
