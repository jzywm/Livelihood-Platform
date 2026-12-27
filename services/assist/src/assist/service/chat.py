"""对话主链路编排（J-01/J-04/J-05/J-06）。

链路：限流 → 脱敏前置 → 会话（仅存脱敏文本）→ 意图（FAQ 优先）→ FAQ/LLM 取答 →
内容安全（未成年标识来自 PROFILE）→ 强制 disclaimer。平台硬护栏在编排之外逐段强制执行。
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field

from assist.core.errors import AssistError, UpstreamFailed
from assist.core.metrics import counters
from assist.core.security import Identity
from assist.port.llm import LlmUnavailable
from assist.service.feedback import new_message_id
from assist.service.metrics_job import LLM_CALLS_TOTAL
from assist.service.recommend import RecommendOutcome
from assist.service.slots import (
    aggregate_slots,
    has_purchase_intent,
    recent_user_texts,
)

DISCLAIMER = "平台助手生成，请以页面信息为准"
BLOCKED_REPLY = "抱歉，该内容不符合平台规范，已为您拦截。如需帮助请换一种说法。"
HUMAN_ENTRY = "G-01 热线/工单"
MAX_HISTORY_TURNS = 10

#: 触发「指代解析」的口语词：命中后把会话里的 last_action 带入本轮 LLM 上下文
REFERENCE_TERMS = ("这个", "就它", "它", "那个", "上面那个")

#: title-only 动作卡的中文标题（RECOMMEND/CLARIFY 只下发 type + title）
RECOMMEND_TITLE = "为您找到符合条件的推荐，可在页面查看详情"
CLARIFY_TITLE = "请补充需求，我再为您筛选"

#: 明确意图短语 → 白名单意图键（tasks 5.2：不调用 LLM，直接走动作帧；路由仍取配置白名单）
DIRECT_INTENT_PHRASES: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("complaint_progress", ("打开我的投诉", "查看我的投诉", "投诉进度", "我的投诉")),
    ("wallet", ("打开我的钱包", "我的钱包")),
    ("credit_check", ("打开信用分", "信用分详情", "信用详情", "查看信用分")),
    ("trace_check", ("打开扫码验真", "扫码验真", "扫一扫验真")),
    ("realname", ("打开实名认证", "实名认证")),
    ("orders", ("打开我的订单", "查看我的订单", "我的订单")),
)


def match_direct_intent(text: str) -> str | None:
    """命中明确意图短语则返回白名单意图键（只查配置，不猜路径）。"""
    normalized = text.strip().strip("。！!？? ")
    for key, phrases in DIRECT_INTENT_PHRASES:
        if any(phrase in normalized for phrase in phrases):
            return key
    return None


#: 对话内推荐：品类缺失/未知时的追问文案（5.1）
ASYNC_CATEGORY_REPLY = "请告诉我想买的品类（当前支持食材、酒类）。"
UNKNOWN_CATEGORY_REPLY = (
    "暂不支持「{thing}」这个品类，当前可选品类为：食材、酒类。请换个品类或说明需求。"
)
DELIVERY_NOTE = "当前演示目录暂不支持时效筛选，已按品类与预算推荐。"


@dataclass
class ChatOutcome:
    message_id: str
    session_id: str
    reply: str
    intent: str | None
    intent_type: str
    citations: list[dict] = field(default_factory=list)
    suggestions: list[str] | None = None
    actions: list[dict] | None = None
    disclaimer: str = DISCLAIMER
    blocked: bool = False
    recommendations: list[dict] | None = None

    def to_reply(self) -> dict:
        payload = {
            "messageId": self.message_id,
            "sessionId": self.session_id,
            "reply": self.reply,
            "intent": self.intent,
            "intentType": self.intent_type,
            "citations": self.citations,
            "suggestions": self.suggestions,
            "actions": self.actions,
            "disclaimer": self.disclaimer,
        }
        # 仅对话内推荐附候选（5.1/4.2）；其他分支保持旧响应键不变
        if self.recommendations is not None:
            payload["recommendations"] = self.recommendations
        return payload


def _has_reference(text: str) -> bool:
    """本轮是否出现「这个 / 就它」等会话内指代。"""

    return any(term in text for term in REFERENCE_TERMS)


def build_llm_messages(
    history: list[str] | list[dict],
    text: str,
    last_action: dict | None = None,
) -> list[dict]:
    """把会话历史与本次（已脱敏）输入拼成 LLM 消息；历史上限 MAX_HISTORY_TURNS 轮。

    `history` 兼容旧的 `list[str]`（只含 user 消息）与新的 `list[dict]`
    （`{"role": "user"|"assistant", "content": ...}`）。带 last_action 时把它写进
    system 消息，供 LLM 解析「这个 / 就它」这类指代。
    """

    system = "你是民生甄选平台助手，只依据平台流程与文档回答，不编造。"
    if last_action:
        system += f"\n用户上一轮操作对象：{json.dumps(last_action, ensure_ascii=False)}"
    messages = [{"role": "system", "content": system}]
    for item in history[-(MAX_HISTORY_TURNS * 2) :]:
        if isinstance(item, dict):
            content = item.get("content")
            if content is None:
                continue
            role = str(item.get("role") or "user")
            messages.append({"role": role, "content": str(content)})
        else:
            messages.append({"role": "user", "content": str(item)})
    messages.append({"role": "user", "content": text})
    return messages


def offline_failure(faq_keys: list[str]) -> UpstreamFailed:
    """LLM 不可用/超时的兜底：4003 + FAQ 与人工入口指引（不纯 AI 硬答）。"""
    return UpstreamFailed(
        data={"fallback": "FAQ", "faqKeys": faq_keys, "humanEntry": HUMAN_ENTRY},
    )


def _navigate_title(title: str | None) -> str:
    return f"已为您找到「{title}」，点击直达" if title else "已为您找到可跳转页面，点击直达"


def build_actions(
    ctx, intent_type: str, intent_key: str | None, role: str
) -> list[dict] | None:
    """按意图生成服务端动作卡（design G12 / 任务 9.1）。

    口径：
    - NAVIGATE 的 route / needConfirm / 标题一律取自 `assist.route.whitelist`（Navigator）；
    - RECOMMEND / CLARIFY 只下发 type + title（title-only，避免前端复制业务字段）；
    - OPERATE 走 Operator：安全操作（auto_execute）才带 route，其余只给步骤卡；
    - FAQ / FALLBACK 以及未映射、越权意图不产卡，静默返回 None，绝不让对话失败。
    """

    if intent_type == "RECOMMEND":
        return [{"type": "RECOMMEND", "title": RECOMMEND_TITLE}]
    if intent_type == "CLARIFY":
        return [{"type": "CLARIFY", "title": CLARIFY_TITLE}]
    if not intent_key:
        # NAVIGATE / OPERATE 必须有意图键才能查白名单
        return None
    if intent_type == "NAVIGATE":
        try:
            navigated = ctx.navigator.resolve(intent_key, role)
        except AssistError:
            # 未映射（3006）/ 越权（2002）：对话照常回，只是不给跳转卡
            return None
        return [
            {
                "type": "NAVIGATE",
                "title": _navigate_title(navigated.title),
                "route": navigated.route,
                "needConfirm": navigated.need_confirm,
            }
        ]
    if intent_type == "OPERATE":
        try:
            operated = ctx.operator.execute(intent_key, role)
        except AssistError:
            return None
        entry_title = (ctx.navigator.entry(intent_key) or {}).get("title")
        action = {
            "type": "OPERATE",
            "title": f"已为您准备「{entry_title}」" if entry_title else "已为您准备可执行操作",
        }
        if operated.auto_execute and operated.route:
            action["route"] = operated.route
        return [action]
    return None


async def _recommend_from_chat(
    ctx,
    identity: Identity,
    session,
    history: list,
    text: str,
    message_id: str,
) -> ChatOutcome | None:
    """对话内推荐（tasks 5.1）：规则收敛槽位 → 候选池 → 模型串句最多 1 次。

    没有品类/预算槽位或没有购买意图时返回 None，交回既有主 LLM 路径。
    """
    texts = recent_user_texts(history, text, max_turns=3)
    slots = aggregate_slots(texts)
    if slots.unknown:
        return ChatOutcome(
            message_id=message_id,
            session_id=session.session_id,
            reply=UNKNOWN_CATEGORY_REPLY.format(thing=slots.unknown),
            intent="recommend",
            intent_type="CLARIFY",
        )
    if not slots.has_filter() or not has_purchase_intent(texts):
        return None
    if slots.category is None:
        return ChatOutcome(
            message_id=message_id,
            session_id=session.session_id,
            reply=ASYNC_CATEGORY_REPLY,
            intent="recommend",
            intent_type="CLARIFY",
        )
    result: RecommendOutcome = await ctx.recommender.recommend(
        identity.account_id,
        category=slots.category,
        budget_min=slots.budget_min,
        budget_max=slots.budget_max,
        limit=5,
        path="chat",
    )
    suggestions = [DELIVERY_NOTE] if slots.delivery else None
    if not result.candidates:
        return ChatOutcome(
            message_id=message_id,
            session_id=session.session_id,
            reply=result.notice or "当前条件下没有符合条件的商品，请调整品类或预算。",
            intent="recommend",
            intent_type="RECOMMEND",
            suggestions=suggestions,
            recommendations=[],
        )
    synthesis = await ctx.recommender.synthesize(
        result.candidates,
        role=identity.role,
        endpoint="/assist/chat",
    )
    first = result.candidates[0]
    await ctx.sessions.set_last_action(
        session.session_id,
        {
            "type": "RECOMMEND",
            "itemId": first.get("itemId"),
            "name": first.get("name"),
        },
    )
    return ChatOutcome(
        message_id=message_id,
        session_id=session.session_id,
        reply=synthesis.text,
        intent="recommend",
        intent_type="RECOMMEND",
        suggestions=suggestions,
        recommendations=result.candidates,
    )


async def handle_chat(ctx, identity: Identity, *, message: str, session_id: str | None = None) -> ChatOutcome:
    """一次对话请求的完整编排（SSE 由 api 层按帧包装同一结果）。"""
    ctx.limiter.check(identity.account_id)

    sanitized = ctx.desensitizer.run(message)
    session = await ctx.sessions.get_or_create(session_id, identity.account_id, identity.role)
    await ctx.latest_sessions.set(identity.account_id, session.session_id)
    # 历史与上轮动作必须在 append_turn 之前取快照：内存实现会就地修改 session 对象，
    # 否则本轮输入会在「历史」与「当前消息」里重复出现。
    history = list(session.turns) if session.turns else list(session.history)
    last_action = session.last_action
    await ctx.sessions.append_turn(session.session_id, "user", sanitized.text)

    llm_available = ctx.llm_enabled() and ctx.llm is not None
    # 只做「FAQ 优先」判定（llm_available=False 时不触达 LLM）；LLM 分支的意图与作答由同一次调用产出，
    # 避免同一请求两次计费（design G3 降本口径）。
    intent = await ctx.intent.classify(sanitized.text, identity.role, llm_available=False)

    message_id = new_message_id()
    outcome: ChatOutcome | None = None

    if intent.faq_hit is not None:
        rule = intent.faq_hit.rule
        outcome = ChatOutcome(
            message_id=message_id,
            session_id=session.session_id,
            reply=rule.answer,
            intent=rule.key,
            intent_type="FAQ",
            citations=[{"source": rule.source, "title": rule.key}],
        )
    if outcome is None:
        direct_key = match_direct_intent(sanitized.text)
        if direct_key is not None and direct_key in ctx.navigator.intents():
            entry = ctx.navigator.entry(direct_key) or {}
            outcome = ChatOutcome(
                message_id=message_id,
                session_id=session.session_id,
                reply=_navigate_title(entry.get("title")),
                intent=direct_key,
                intent_type="NAVIGATE",
            )
    if outcome is None:
        outcome = await _recommend_from_chat(
            ctx, identity, session, history, sanitized.text, message_id
        )
    if outcome is None:
        if not llm_available:
            raise offline_failure([])
        # 成本护栏：主 LLM 调用也受日阈值约束；超限/耗尽按 LLM 不可用回退
        if not ctx.llm_guard.try_acquire(
            "chat", role=identity.role, endpoint="/assist/chat"
        ):
            raise offline_failure([])
        counters().inc(LLM_CALLS_TOTAL)
        try:
            llm_reply = await ctx.llm.complete(  # type: ignore[union-attr]
                messages=build_llm_messages(
                    history,
                    sanitized.text,
                    last_action if _has_reference(sanitized.text) else None,
                ),
                timeout_seconds=ctx.settings.llm_timeout_seconds,
            )
        except LlmUnavailable:
            raise offline_failure([]) from None
        outcome = ChatOutcome(
            message_id=message_id,
            session_id=session.session_id,
            reply=llm_reply.text,
            intent=llm_reply.intent_key,
            intent_type=llm_reply.intent_type,
        )

    profile = await ctx.profile.minor_profile(identity.account_id)
    safety = await ctx.safety.check(
        outcome.reply,
        minor=profile.minor,
        age_known=profile.age_band is not None,
        categories=ctx.minor_categories(),
    )
    if safety.blocked:
        outcome.reply = BLOCKED_REPLY
        outcome.blocked = True
        outcome.citations = []

    # 动作卡在内容安全之后生成：被拦截的回答不再附带跳转/代做入口
    outcome.actions = (
        None
        if outcome.blocked
        else build_actions(ctx, outcome.intent_type, outcome.intent, identity.role)
    )
    await ctx.sessions.append_turn(session.session_id, "assistant", outcome.reply)

    ctx.feedback.register(outcome.message_id, identity.account_id)
    return outcome
