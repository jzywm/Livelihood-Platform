"""任务 1.5：脱敏组件（正则 + 实体识别）与「原文不落盘」。

口径来源：`design.md` G7（脱敏在调 LLM 之前、原文不落任何持久化介质，日志只记脱敏后文本
与命中类型）、`er.md` §5.6（对话日志不沉淀原文）、tasks.md 1.5。
"""

from __future__ import annotations

import pytest

from assist.core.desensitize import DesensitizeResult, Desensitizer, desensitize

PHONE = "13812345678"
ID_CARD = "110101199003078888"
BANK_CARD = "6222020200112345678"
EMAIL = "zhang.san@example.com"
ADDRESS = "浙江省杭州市西湖区文三路100号"


def _assert_masked(original: str, plaintext: str) -> DesensitizeResult:
    """断言原文片段不出现在脱敏结果里，返回结果供进一步断言。"""
    result = Desensitizer().run(original)
    assert plaintext not in result.text
    return result


# --------------------------------------------------------------------------
# 各类别命中
# --------------------------------------------------------------------------


def test_phone_masked():
    result = _assert_masked(f"我的手机号是{PHONE}，打这个号联系我。", PHONE)

    assert result.text == "我的手机号是[手机号]，打这个号联系我。"
    assert result.hits == {"phone": 1}


def test_idcard_masked():
    result = _assert_masked(f"身份证号{ID_CARD}，请核对。", ID_CARD)

    assert result.text == "身份证号[身份证]，请核对。"
    assert result.hits == {"idcard": 1}


def test_idcard_with_x_check_digit_masked():
    """身份证校验位可能是 X（大写/小写），先于银行卡规则命中。"""
    result = _assert_masked("证件号码 11010119900307888X。", "11010119900307888X")

    assert result.text == "证件号码 [身份证]。"
    assert result.hits == {"idcard": 1}


def test_bankcard_masked():
    result = _assert_masked(f"卡号{BANK_CARD}已绑定。", BANK_CARD)

    assert result.text == "卡号[银行卡]已绑定。"
    assert result.hits == {"bankcard": 1}


def test_email_masked():
    result = _assert_masked(f"邮件发到{EMAIL}即可。", EMAIL)

    assert result.text == "邮件发到[邮箱]即可。"
    assert result.hits == {"email": 1}


@pytest.mark.parametrize(
    ("sentence", "raw_name"),
    [
        ("我叫张三丰，想做实名。", "张三丰"),
        ("姓名：李四", "李四"),
        ("姓名:王五，手机号另附", "王五"),
    ],
)
def test_name_masked(sentence, raw_name):
    result = _assert_masked(sentence, raw_name)

    assert "[姓名]" in result.text
    assert result.hits == {"name": 1}


def test_address_masked():
    """地址命中，且行政区划片段与门牌号一并脱掉。

    同一连续串里的引导词（此处「我住在」）会跟着一起替换：没有地名词典就判不出地址的
    左边界，宁可多脱不可漏脱（脱敏误伤的代价是可读性，漏判的代价是原文出域）。
    """
    result = _assert_masked(f"我住在{ADDRESS}，快递放门口。", ADDRESS)

    assert result.text == "[地址]，快递放门口。"
    assert "浙江省" not in result.text
    assert "文三路" not in result.text
    assert result.hits == {"address": 1}


# --------------------------------------------------------------------------
# 误伤：不该命中的不能命中
# --------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("sentence", "raw"),
    [
        ("查一下订单号 1234567 的进度", "1234567"),
        ("价格 59.9 元，比其他家便宜", "59.9"),
        ("平台规则的区别请以页面为准", "规则的区别"),
        ("城市里的餐厅都支持扫码验真", "城市里"),
        ("平均响应时间 200 毫秒", "200"),
        ("投诉编号 20261108001", "20261108001"),
    ],
)
def test_no_false_positive_on_ordinary_text(sentence, raw):
    """订单号/价格/规则表述等日常文本不应当被当成身份信息吞掉。"""
    result = Desensitizer().run(sentence)

    assert result.hits == {}
    assert result.text == sentence
    assert raw in result.text


def test_route_path_and_english_text_not_masked():
    """平台内路由与英文文案不触发任何规则（route 由配置下发，不能被脱敏改写）。"""
    text = "即将前往 /complain/create 页面，needConfirm=true。"

    assert Desensitizer().run(text).text == text


# --------------------------------------------------------------------------
# 计数、占位符与「原文不落盘」
# --------------------------------------------------------------------------


def test_hits_count_repeated_occurrences():
    result = Desensitizer().run(f"备用号码{PHONE}，主号码 13900001111。")

    assert result.hits == {"phone": 2}
    assert result.text == "备用号码[手机号]，主号码 [手机号]。"


def test_hits_aggregate_across_categories():
    text = f"我叫张三丰，手机{PHONE}，邮箱{EMAIL}。"
    result = Desensitizer().run(text)

    assert result.hits == {"phone": 1, "email": 1, "name": 1}
    assert "[姓名]" in result.text and "[手机号]" in result.text and "[邮箱]" in result.text
    assert set(result.hits) == {"phone", "email", "name"}, "未命中的类别不得留 0 计数"


def test_result_has_no_original_field():
    """结果对象不留原文：没有 original 字段，也就没有第二条落盘通道。"""
    result = Desensitizer().run(f"手机{PHONE}")

    assert not hasattr(result, "original")
    assert not hasattr(result, "raw")
    assert set(DesensitizeResult.__dataclass_fields__) == {"text", "hits"}


def test_result_repr_does_not_leak_plaintext():
    """repr/日志打印同样不能带出原文（审计日志只记脱敏后文本与命中类型）。"""
    result = Desensitizer().run(f"手机{PHONE}，身份证{ID_CARD}")

    rendered = repr(result)
    assert PHONE not in rendered
    assert ID_CARD not in rendered
    assert "[手机号]" in rendered and "[身份证]" in rendered


def test_result_is_frozen():
    result = desensitize(f"手机{PHONE}")
    with pytest.raises(Exception):
        result.text = "改写"  # type: ignore[misc]


# --------------------------------------------------------------------------
# extra_terms 与便捷函数
# --------------------------------------------------------------------------


def test_extra_terms_masked():
    """配置/调用方可追加敏感词（如特定机构名、商户名），同样替换为占位符并计数。"""
    result = Desensitizer(extra_terms=["甄选科技", "内部工单"]).run("甄选科技的内部工单已受理")

    assert result.text == "[敏感词]的[敏感词]已受理"
    assert result.hits == {"extra_term": 2}
    assert "甄选科技" not in result.text


def test_extra_terms_do_not_mask_categories():
    """追加词与内置规则叠加：两类都生效，各记各的计数。"""
    result = Desensitizer(extra_terms=["甄选科技"]).run(f"甄选科技客服电话{PHONE}")

    assert result.hits == {"phone": 1, "extra_term": 1}
    assert result.text == "[敏感词]客服电话[手机号]"


def test_extra_terms_blank_ignored():
    """空串/空白词不得把整段文本替换掉（配置误填的兜底）。"""
    text = f"手机{PHONE}"

    assert Desensitizer(extra_terms=["", "  "]).run(text).text == "手机[手机号]"


def test_desensitize_convenience_function_matches_class():
    """便捷函数与类同一实现：调用方不必为了走一次脱敏先建对象。"""
    text = f"我叫张三丰，住在民生甄选公寓，手机{PHONE}"

    assert desensitize(text) == Desensitizer().run(text)

    with_terms = desensitize(text, extra_terms=["民生甄选"])
    assert with_terms.hits == {"name": 1, "extra_term": 1, "phone": 1}
    assert "民生甄选" not in with_terms.text


def test_empty_text_yields_empty_result():
    result = Desensitizer().run("")

    assert result.text == ""
    assert result.hits == {}


def test_defaults_config_text_is_not_masked():
    """缺省配置（FAQ 答案、路由）过脱敏不应被误伤：否则下发的答案会被改写。"""
    from assist.core.config import DEFAULTS

    for rule in DEFAULTS["assist.faq.rules"]:
        blocked = Desensitizer().run(rule["answer"])
        assert blocked.hits == {}, f"FAQ 答案被误伤：{rule['key']} -> {blocked.text}"
