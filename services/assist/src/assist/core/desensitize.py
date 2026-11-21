"""脱敏组件（design.md G7 / er.md §5.6 / tasks.md 1.5）。

三条平台红线的第一条是**脱敏前置**：用户输入在进入 LLM、写日志、进 MQ 载荷之前先过这里，
原文不落任何持久化介质。因此本模块的结果对象只带脱敏后文本与命中类型计数，**不带原文**——
没有一个 original 字段，就没有第二条把原文写出去的通道（日志里打印结果对象也安全）。

## 分层：正则 + 实体识别

正则覆盖格式确定的标识（身份证、银行卡、手机号、邮箱），实体识别覆盖格式不确定的
（姓名、地址——靠上下文词与地址特征词判断）。顺序即优先级，先脱的先走：

1. 身份证（17 位 + 校验位，X 可为大小写）——必须先于银行卡，否则 18 位身份证会被当卡号；
2. 银行卡（16~19 位连续数字，前后不接数字）；
3. 手机号（1[3-9] 开头的 11 位，前后不接数字）；
4. 邮箱；
5. 姓名（「我叫 X」「姓名：X」两类上下文）；
6. 地址（含省/市/区/县 或 街道/路 等特征词、长度 >= 6 的连续串）；
7. extra_terms（调用方/配置追加的敏感词，字面替换）。

前面的替换结果是 [类别] 占位符，方括号不在任何规则或地址连续串的字符集里，所以后面的
规则不会把占位符再吃一遍，也不会跨过占位符拼出假地址。

## 地址为何不用单一正则

地址长度不定、可能夹数字，逐字特征匹配会把「规则的区别」「订单号1234567」这类日常文本
吞成 [地址]。故先按地址字符集切出 >= 6 的连续串，再判定它**像不像地址**：

- 有数字 且 串内出现行政级特征词（省/市/区/县）或通行级特征词（街道/路/街/巷/弄）→ 命中；
- 无数字时，行政级 + 通行级特征词合计 >= 2 → 命中（如「西湖区文三路」）；
- 只有「号/栋/楼/室」这类**编号后缀**、没有行政/通行特征词 → 不命中（那是订单号、编号）。

宁可漏判一处无特征词的地址，也不把每个编号与「地区/规则」误吞成 [地址]：脱敏误伤会
直接把答案改坏（FAQ 答案经配置下发，见 core/config.py）。

## 已知边界

规则是**文本层**的，不含身份证校验位算法与手机号归属地核实：形似即脱。脱敏的目标是
「原文不出域」，宁严勿宽；误伤一处会被上层告警看到，漏判则是合规问题。
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass

# 身份证：17 位数字 + 校验位（数字或 X/x），前后不接字母数字。
_ID_CARD_RE = re.compile(r"(?<![0-9A-Za-z])\d{17}[\dXx](?![0-9A-Za-z])")
# 银行卡：16~19 位连续数字，前后不接数字。
_BANK_CARD_RE = re.compile(r"(?<!\d)\d{16,19}(?!\d)")
# 手机号：1[3-9] 开头共 11 位，前后不接数字。
_PHONE_RE = re.compile(r"(?<!\d)1[3-9]\d{9}(?!\d)")
# 邮箱：够用即可，不做 RFC 5322 全量校验。
_EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
# 姓名：「我叫 X」「姓名：X」；X 为 2~4 个汉字且后面不再接汉字（避免吞掉整句）。
_NAME_RE = re.compile(r"(我叫|姓名\s*[:：]\s*)([\u4e00-\u9fa5]{2,4})(?=[^\u4e00-\u9fa5]|$)")
# 地址候选：地址字符集（汉字、数字、字母、短横）的连续串，长度 >= 6。
_ADDRESS_RUN_RE = re.compile(r"[\u4e00-\u9fa50-9A-Za-z-]{6,}")

# 地址特征词：行政级（省/市/区/县）与通行级（街道/路/街/巷/弄）才算「像地址」。
_ADMIN_MARKS = ("省", "自治区", "市", "区", "县")
_ROAD_MARKS = ("街道", "路", "街", "巷", "弄")
_DIGIT_RE = re.compile(r"\d")

PLACEHOLDER = {
    "idcard": "[身份证]",
    "bankcard": "[银行卡]",
    "phone": "[手机号]",
    "email": "[邮箱]",
    "name": "[姓名]",
    "address": "[地址]",
    "extra_term": "[敏感词]",
}


@dataclass(frozen=True)
class DesensitizeResult:
    """脱敏结果：只有脱敏后文本与命中计数。

    刻意不含 original：原文一旦挂在结果对象上，就会顺着日志/序列化再落一次盘，
    「原文不落盘」这条约束也就失效了。
    """

    text: str
    hits: dict[str, int]


def _looks_like_address(run: str) -> bool:
    """判定一个地址字符集连续串是否像地址（理由见模块 docstring）。"""
    admin = [mark for mark in _ADMIN_MARKS if mark in run]
    road = [mark for mark in _ROAD_MARKS if mark in run]
    has_digit = bool(_DIGIT_RE.search(run))

    if has_digit and (admin or road):
        return True
    if len(admin) + len(road) >= 2:
        return True
    # 只有编号后缀（号/栋/楼/室）而无行政/通行特征词时不算地址：那是订单号、投诉编号。
    return False


class Desensitizer:
    """按固定顺序跑一遍内置规则与追加词；一次调用一次计数。"""

    def __init__(self, extra_terms: Iterable[str] = ()) -> None:
        # 去空白并丢空串：配置误填空串不能把整段文本替换成占位符。
        terms = [term.strip() for term in (extra_terms or ())]
        self._extra_terms = tuple(term for term in terms if term)

    def run(self, text: str) -> DesensitizeResult:
        """脱敏一段文本；命中类别按出现次数累加进 hits。"""
        if not text:
            return DesensitizeResult(text="", hits={})

        hits: dict[str, int] = {}
        masked = text

        masked = self._sub(masked, _ID_CARD_RE, "idcard", hits)
        masked = self._sub(masked, _BANK_CARD_RE, "bankcard", hits)
        masked = self._sub(masked, _PHONE_RE, "phone", hits)
        masked = self._sub(masked, _EMAIL_RE, "email", hits)
        masked = self._sub_name(masked, hits)
        masked = self._sub_address(masked, hits)
        masked = self._sub_extra_terms(masked, hits)

        return DesensitizeResult(text=masked, hits=hits)

    @staticmethod
    def _sub(text: str, pattern: re.Pattern[str], category: str, hits: dict[str, int]) -> str:
        """整串替换为 [类别] 占位符，并按替换次数累加计数。"""
        label = PLACEHOLDER[category]

        def _replace(_match: re.Match[str]) -> str:
            hits[category] = hits.get(category, 0) + 1
            return label

        return pattern.sub(_replace, text)

    @staticmethod
    def _sub_name(text: str, hits: dict[str, int]) -> str:
        """只替换姓名本身，保留「我叫 / 姓名：」这类上下文词。"""

        def _replace(match: re.Match[str]) -> str:
            hits["name"] = hits.get("name", 0) + 1
            return match.group(1) + PLACEHOLDER["name"]

        return _NAME_RE.sub(_replace, text)

    @staticmethod
    def _sub_address(text: str, hits: dict[str, int]) -> str:
        """按地址特征词判定连续串，命中则整串替换。"""

        def _replace(match: re.Match[str]) -> str:
            run = match.group(0)
            if not _looks_like_address(run):
                return run
            hits["address"] = hits.get("address", 0) + 1
            return PLACEHOLDER["address"]

        return _ADDRESS_RUN_RE.sub(_replace, text)

    def _sub_extra_terms(self, text: str, hits: dict[str, int]) -> str:
        """追加敏感词的字面替换（配置/调用方给什么就脱什么）。"""
        masked = text
        for term in self._extra_terms:
            count = masked.count(term)
            if not count:
                continue
            hits["extra_term"] = hits.get("extra_term", 0) + count
            masked = masked.replace(term, PLACEHOLDER["extra_term"])
        return masked


def desensitize(text: str, extra_terms: Iterable[str] = ()) -> DesensitizeResult:
    """便捷入口：一次性脱敏（内部等价于 Desensitizer(extra_terms).run(text)）。"""
    return Desensitizer(extra_terms).run(text)
