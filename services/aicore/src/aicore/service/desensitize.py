"""图像脱敏前置阶段（计划 5.1，Task 2）。

【合规红线 D4 / R-03】脱敏失败或超时 MUST 拒绝外发，MUST NOT 出现「异常后继续执行」
的降级分支——本文件受 tests/structural/test_source_guards.py 的 AST 扫描强制。
确需吞掉异常时，必须在该 except 行加 `# ai-allow-swallow: <理由>` 显式豁免（理由必填）。
兼容写法 `# noqa: ai-allow-swallow: <理由>` 同样被接受，但会让 ruff 报 noqa 指令告警，新代码用前者。

## ⚠ M1 登记缺口（MUST NOT 被读成「已经做了真实人脸 / 车牌检测」）

本模块的三个实现都是 **M1 的确定性替身**：

- `DeclaredRegionDetector` 读的是图像里**已声明**的区域（PNG `tEXt` 块
  `aicore_redactions`），它**不做任何视觉检测**——真实的人脸 / 车牌模型在 M1 **未接入**
  （无依赖、无配置、无模型文件），故"检测不出敏感区域"在 M1 的形态就是"没有声明"；
- `InMemoryImageSource` 是**进程内注册表**，真实的 OSS / 对象存储取图在 M1 **未接入**
  （无依赖、无配置，台账 F4）；
- `InProcessImageSink` 是**进程内注册表**，脱敏结果不落对象存储、不落库。

于是 M1 端到端能离线跑（Mock 通道不读字节），但**"真实图像一定能被检出敏感区域"这件事
在 M1 未被证明**——它依赖 M1 之后的检测器接入，本文件不为此背书。
把上面的声明串当契约也是错的：它是 M1 的**确定性约定**，仅为让"按声明遮盖"可被判定。

## fail-closed 三条语义（逐条对应一条红用例）

1. **检测不出敏感区域 ⇒ 失败**：`detector.detect()` 返回空序列即抛 `ChannelFailureError`。
   MUST NOT 当成「没有敏感信息」放行——把「没检测到」当「干净」，正是 R-03 最危险的失效形态；
2. **源缺失 / 解码失败 / 重绘失败 ⇒ 失败**（同上 `4003`）：本文件不存在"降级继续"的分支；
3. **超时 ⇒ 失败**（`4003`，裁定 R2）：超时**不在本函数里判**。`desensitize` 是**纯同步函数**，
   唯一 IO 是 `sink.store`；超时由调用方（Task 3 的处理器）用 `run_cpu_bound` 承载，
   等待上界取 `Settings.desensitize_timeout_s`。本函数自身不做 `signal` / 线程级强杀。

裁定 R2 的依据：`tasks.md:61` 逐字「失败/超时 ⇒ `4003`」。与 4.3 的「通道超时 = `5002`」不冲突
——那条管**通道调用**（有依赖、没等到响应），本阶段是**本地前置**，超时瞬间根本没有依赖调用发生。

## 失败原因可分辨（控制者裁定 R14）

同码 `4003` 的不同成因 MUST 在日志层面分得出来，而**异常的用户可见 message MUST NOT 携带
内部细节**：

- 判别依据走**结构化字段** `reason`（`redaction-declaration-missing` /
  `image-undecodable` / `image-source-missing` / `redaction-declaration-invalid` /
  `redaction-region-invalid` / `desensitized-image-missing`），它同时挂在
  `ChannelFailureError.reason`（关键字参数）与 ERROR 日志记录的结构化 `reason` 字段上；
- `message` 一律是平台文案（`core/errors.py` 的 `DEFAULT_MESSAGES[4003]`），
  内部 reason 字符串 MUST NOT 出现在 `message` / `str(exc)` 里。

## 不可逆（脱敏的物理形态）

遮盖用**不透明**纯黑矩形；输出画布是 `Image.new(...)` **新建**出来的（`paste` 只搬像素），
保存时 `pnginfo=None`——故原图的声明、EXIF 之类元数据**结构性地**进不了输出
（不是"依赖保存时的默认行为"）。不留原图 bytes、不写原图或 `imageKey` 到日志、不落库。
输出里不存在"哪里被涂黑"的地图。
"""

from __future__ import annotations

import io
import logging
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Literal, NamedTuple, Protocol, cast

from PIL import Image, ImageDraw, UnidentifiedImageError
from PIL.Image import DecompressionBombError

from aicore.core.errors import ChannelFailureError

#: 声明区域的元数据键：M1 的确定性约定（工单逐字），**不是**平台契约。
DECLARATION_KEY = "aicore_redactions"

#: 两档敏感区域。真实检测器在 M1 未接入（见模块 docstring 的登记缺口）。
RedactionKind = Literal["face", "plate"]
_KINDS: frozenset[str] = frozenset({"face", "plate"})

#: 遮盖色：不透明纯黑。用纯色而非模糊 / 马赛克：模糊是可逆的（且对文字仍然可读），
#: 而本阶段的验收句是"不可逆"。
BLACK = (0, 0, 0)

#: `InProcessImageSink` 的键前缀：M1 约定键为 `desensitized/<task_id>`（工单逐字）。
SINK_KEY_PREFIX = "desensitized/"

#: Pillow 的解压炸弹上限（像素数），**只读地把当前生效值暴露出来**。
#:
#: 为什么要有这个名字：越界保护是"我们**没有**做的那件事"（不设 `Image.MAX_IMAGE_PIXELS = None`），
#: 而"某处没有代码"无法被阅读到，也无法被断言。把它读成常量并配一条用例
#: （`test_decompression_bomb_guard_stays_on`），"护栏还在"才成为可判定的事实。
#: MUST NOT 在任何地方给它 / `Image.MAX_IMAGE_PIXELS` 赋值——那正是本常量要防的事。
#: 注意：`DecompressionBombError` 继承的是 `Exception`（**不是** `OSError`），
#: 故它必须被单独列进解码失败的 `except` 元组里，否则会逃逸成未预期异常（`5000`）。
MAX_IMAGE_PIXELS = Image.MAX_IMAGE_PIXELS

#: 业务日志器。**这里用 stdlib 的 `logging` 而不是 `core/logging.py` 的 `get_logger`**，
#: 是一个已实测过的取舍（不是随手写的）：
#:
#: - `reason` 必须是真的**结构化字段**（裁定 R14 要求"日志层面可分辨"），故走
#:   `logger.error(..., extra={"reason": reason})`：这一条把字段挂到 `LogRecord` 上，
#:   `caplog`、stdlib 处理器、以及 `core/logging.py` 的 structlog 渲染链（它按属性读
#:   `LogRecord`）都能取到；
#: - 而 structlog 的 `get_logger()` 在**尚未 `configure_logging()`** 的进程里会落到
#:   structlog 的默认 `PrintLogger`，**绕过 stdlib 日志系统**：实测此时 `caplog` 收不到
#:   任何记录、`logging` 的处理链也拿不到结构化字段。本模块的日志是**合规红线的失败证据**，
#:   不能只在"组合根跑过 lifespan"之后才可见；
#: - 消息串里也带上 reason（`%s` 参数化占位，不拼字符串）：万一某个部署的日志采集只按
#:   文本匹配，失败原因同样读得出来——代价是已配置 JSON 日志时 reason 出现两次
#:   （一次在 `message`、一次在 `reason` 字段）。这个代价是**刻意接受**的：
#:   宁可冗余，也不要"某条链路上看不见失败原因"。
_logger = logging.getLogger(__name__)


class ImageSource(Protocol):
    """原始图像来源（M1 是进程内注册表；真实对象存储未接入）。"""

    def fetch(self, *, image_key: str) -> bytes: ...


class RedactionRegion(NamedTuple):
    """一个敏感区域：`kind` 是两档之一，其余四个字段是**像素**坐标（闭区间）。"""

    kind: RedactionKind
    x: int
    y: int
    width: int
    height: int


class RedactionDetector(Protocol):
    """敏感区域检测器。返回**空序列**即触发语义 1 的失败（见 `desensitize`）。"""

    def detect(self, *, image: bytes) -> Sequence[RedactionRegion]: ...


class ImageSink(Protocol):
    """脱敏后图像的落点。`store` 返回脱敏后对象的键（交给 Provider 的那个）。"""

    def store(self, *, task_id: str, image: bytes) -> str: ...


@dataclass(frozen=True, slots=True)
class Desensitized:
    """脱敏阶段的产出（可观测字段随结果返回，供调用方写日志与用例断言）。"""

    image_key: str
    """脱敏后对象的键（交给 Provider 的那个）。"""

    regions: int
    """实际遮盖的区域数。"""

    bytes_len: int
    """脱敏后图像的字节数。"""


def _fail(reason: str) -> ChannelFailureError:
    """构造一条 fail-closed 失败：**结构化 reason 落日志**，用户可见 message 走平台文案。

    为什么 reason 只进日志与异常字段、不进 message：message 会被信封送到前端
    （`core/errors.py` 的 4003 文案是评审过的用户文案），把内部成因拼进去等于
    用"可排障"换"泄漏内部细节"。可分辨性由 `reason` 这个结构化字段承担。

    MUST NOT 记录图像内容或 `image_key`（合规红线：`image_key` 是对象键，同样不进日志正文）。
    """
    _logger.error(
        "图像脱敏前置阶段失败，拒绝外发（reason=%s）", reason, extra={"reason": reason}
    )
    return ChannelFailureError(reason=reason)


def _parse_declaration(declaration: object) -> tuple[RedactionRegion, ...]:
    """把 `"face:10,20,30,40;plate:50,60,70,80"` 解析成区域序列。

    没有声明（键不存在 / 非字符串 / 纯空白）⇒ `redaction-declaration-missing`；
    有声明但解析不出区域（缺分隔符、档位未知、数值非法、宽高非正）
    ⇒ `redaction-declaration-invalid`。

    两者**刻意分开**：前者是"检测器没跑"（M1 的替身在真实检测器缺席时的形态），
    后者是"声明写错了"——运维的处置动作不同，日志里必须分得出来。
    """
    if not isinstance(declaration, str) or not declaration.strip():
        raise _fail("redaction-declaration-missing")

    regions: list[RedactionRegion] = []
    for chunk in declaration.split(";"):
        marker = chunk.strip()
        if not marker:
            raise _fail("redaction-declaration-invalid")
        kind, separator, payload = marker.partition(":")
        if not separator or kind.strip() not in _KINDS:
            raise _fail("redaction-declaration-invalid")
        numbers = payload.split(",")
        if len(numbers) != 4:
            raise _fail("redaction-declaration-invalid")
        try:
            x, y, width, height = (int(item.strip()) for item in numbers)
        except ValueError as exc:
            raise _fail("redaction-declaration-invalid") from exc
        if width <= 0 or height <= 0:
            raise _fail("redaction-declaration-invalid")
        # `cast` 的理由：`_KINDS` 与 `RedactionKind` 是同一份取值表的两处写法，上面的
        # `in _KINDS` 已经完成了运行期判定；mypy 看不出这层关系（`frozenset[str]` 不含字面量信息），
        # 故在此显式收窄，而不是把 `RedactionRegion.kind` 放宽成 `str`（那会让下游失去档位信息）。
        regions.append(
            RedactionRegion(cast("RedactionKind", kind.strip()), x, y, width, height)
        )

    # 由构造路径保证非空（空 marker / 非法 marker 上面都已抛错）：
    # 这里只是兜底，防"将来有人放宽上面的分支"时静默返回空序列（语义 1 的守点）。
    if not regions:  # pragma: no cover - 构造路径不可达，保留为不变量
        raise _fail("redaction-declaration-missing")
    return tuple(regions)


class DeclaredRegionDetector:
    """M1 的**确定性替身**：读图像里已声明的敏感区域，不做任何视觉检测。

    真实的人脸 / 车牌检测器在 M1 **未接入**（见模块 docstring 的登记缺口）。
    本类只负责"读出声明"，**不负责判定声明是否荒谬**（越界 / 尺寸）——那是
    `desensitize` 在拿到画布尺寸之后的事。
    """

    def detect(self, *, image: bytes) -> tuple[RedactionRegion, ...]:
        try:
            with Image.open(io.BytesIO(image)) as opened:
                opened.load()
                declaration = opened.info.get(DECLARATION_KEY)
        except (UnidentifiedImageError, OSError, ValueError) as exc:
            raise _fail("image-undecodable") from exc
        return _parse_declaration(declaration)


class InMemoryImageSource:
    """M1 的**进程内**图像源替身（真实的 OSS / 对象存储取图在 M1 未接入，台账 F4）。"""

    __slots__ = ("_images",)

    def __init__(self, images: Mapping[str, bytes] | None = None) -> None:
        self._images: dict[str, bytes] = dict(images or {})

    def register(self, *, image_key: str, image: bytes) -> None:
        """登记一张图（M1 的替身入口；真实实现由对象存储承担同一语义）。"""
        self._images[image_key] = image

    def fetch(self, *, image_key: str) -> bytes:
        """取回原图；未登记的键 ⇒ 失败（MUST NOT 回空 bytes 让下游"看起来正常"）。"""
        try:
            return self._images[image_key]
        except KeyError as exc:
            raise _fail("image-source-missing") from exc


class InProcessImageSink:
    """M1 的**进程内**落点替身，并提供 `fetch(key)` 供用例读回。

    键固定为 `desensitized/<task_id>`：同一 sink 上多个任务互不覆盖（否则会串图）。
    `fetch` 与真实实现的读接口同名同义，故用例不必给生产类加 `last_bytes` 之类测试专用入口。
    """

    __slots__ = ("_images",)

    def __init__(self) -> None:
        self._images: dict[str, bytes] = {}

    def store(self, *, task_id: str, image: bytes) -> str:
        key = f"{SINK_KEY_PREFIX}{task_id}"
        self._images[key] = image
        return key

    def fetch(self, *, image_key: str) -> bytes:
        """读回脱敏后的字节；未存过的键 ⇒ 失败（MUST NOT 返回空 bytes 假装成功）。"""
        try:
            return self._images[image_key]
        except KeyError as exc:
            raise _fail("desensitized-image-missing") from exc


def _validate_regions(regions: Sequence[RedactionRegion], size: tuple[int, int]) -> None:
    """每个区域都必须完整落在画布内，且至少覆盖一个像素。

    **为什么要拒，而不是让 Pillow 裁剪**：完全落在画布外的矩形会被静默裁成空集——
    于是"遮盖了"这句话为真、而画面上什么都没变；部分越界则意味着声明与图像不是同一张
    （最可能是图像被替换过），此时"按这份声明脱敏"已经没有意义。两者都必须失败。
    """
    width, height = size
    for region in regions:
        inside = (
            region.x >= 0
            and region.y >= 0
            and region.x + region.width <= width
            and region.y + region.height <= height
        )
        if not inside:
            raise _fail("redaction-region-invalid")


def desensitize(
    raw_image: bytes,
    *,
    task_id: str,
    detector: RedactionDetector,
    sink: ImageSink,
) -> Desensitized:
    """对一张证照图像做不可逆脱敏，返回脱敏后对象的键。

    **纯同步函数**（唯一 IO 是 `sink.store`）：调用方（Task 3 的处理器）用
    `run_cpu_bound(functools.partial(desensitize, raw_image, task_id=…, detector=…, sink=…),
    executor=pool)` 把它放上 CPU 池——`run_cpu_bound[U](fn: Callable[[], U], *, executor)`
    **只收零参可调用**（`core/task_runner.py:1360`），故参数必须由调用方用 `functools.partial`
    绑定（写成 `run_cpu_bound(desensitize, raw_image, task_id=…)` 会直接 `TypeError`）。
    超时由**调用方**按 `Settings.desensitize_timeout_s` 控制，本函数不判超时
    （本地 CPU 活，判超时需要一个可信的时钟与强杀机制，那是执行器的职责）。

    失败一律抛 `ChannelFailureError`（`4003`，裁定 R2），且 MUST NOT 有降级分支：
    解不开的图、没有声明的图、荒谬的声明、重绘失败——任何一种都意味着
    "这张图没有完成脱敏"，此时放行等于把原图当脱敏结果外发。
    """
    # 解码：`load()` 会真正读完像素（`Image.open` 本身是惰性的，只读头部）。
    # 解码后的副本与原始 bytes **不再有任何关系**，它是下面唯一被操作的对象。
    try:
        with Image.open(io.BytesIO(raw_image)) as opened:
            # `load()` 是**炸弹护栏的落点**：Pillow 按 `Image.MAX_IMAGE_PIXELS` 判尺寸，
            # 超限抛 `DecompressionBombError`（见下面 `except` 为何必须单独列它）。
            # 我们**不碰**那个上限（`MAX_IMAGE_PIXELS` 只是把它读出来给用例看）：
            # 显式关掉它等于对一份来自平台外部的图像放弃尺寸护栏。
            opened.load()
            # **剥净元数据**：`Image.new(...)` 的 `info` 是空字典，`paste` 只搬像素，
            # 故新画布不持有原图的任何元数据。
            # 为什么不写 `opened.convert("RGB")`：**实测 `convert()` 会把 `info` 一起带过来**
            # （`converted.info == {"aicore_redactions": ...}`）——于是"元数据已剥离"这句话
            # 只在"保存时不传 pnginfo"这个隐式默认上成立。PNG 侧今天的事实是安全的
            # （用例断言 `out.info == {}`），但换成会吃 EXIF 的编码器就未必。
            # 用显式的"新建画布 + 只搬像素"，把结论从"依赖默认行为"变成**结构性成立**。
            canvas = Image.new("RGB", opened.size)
            canvas.paste(opened.convert("RGB"))
    except (
        UnidentifiedImageError,
        DecompressionBombError,
        OSError,
        ValueError,
    ) as exc:
        # 语义 2：解码失败即失败。`synth_error` / 越界像素之类在 Pillow 里也都归 `OSError`。
        # `DecompressionBombError` **必须单独列出**：它继承的是 `Exception`，不是 `OSError`
        # （实测 `PIL.Image.DecompressionBombError.__mro__`），漏掉它就会从本阶段逃逸成
        # 「未预期异常 5000」——那既不是脱敏失败的确切码，也让"拒绝外发"失去可判定的形态。
        raise _fail("image-undecodable") from exc

    _validate_regions(regions := detector.detect(image=raw_image), canvas.size)

    # **语义 1 的守点**：`detector` 可能"什么都没检出"而返回空序列（真实模型最可能的失效
    # 形态）——那是"没检测到"，MUST NOT 当成"没有敏感信息"。判决点必须在这里，
    # 不能只依赖检测器自己抛错（`DeclaredRegionDetector` 抛，但协议允许任何实现）。
    if not regions:
        raise _fail("redaction-declaration-missing")

    draw = ImageDraw.Draw(canvas)
    for region in regions:
        # Pillow 的 `rectangle` 是**闭区间**，故右下角取 `x + width - 1`
        # （写 `x + width` 会多涂一列一行的相邻像素——过度遮盖同样是缺陷）。
        draw.rectangle(
            (
                region.x,
                region.y,
                region.x + region.width - 1,
                region.y + region.height - 1,
            ),
            fill=BLACK,
        )

    # 重绘失败 ⇒ 失败（语义 2 的最后一档）；与解码分开捕，故日志里分得出来。
    try:
        buffer = io.BytesIO()
        # `pnginfo=None`（默认不传即如此）是**刻意的**：不写任何辅助块，
        # 输出里不留"哪里被涂黑"的地图。显式写出来是为了让这条要求不被"顺手加个 pnginfo"改掉。
        canvas.save(buffer, format="PNG", pnginfo=None)
    except (OSError, ValueError) as exc:
        raise _fail("image-redaction-failed") from exc

    image = buffer.getvalue()
    stored_key = sink.store(task_id=task_id, image=image)
    return Desensitized(image_key=stored_key, regions=len(regions), bytes_len=len(image))
