"""五族配置键的装载、热更新与变更留痕（tasks.md 1.4）。

口径来源：services/assist/docs/README.md §4.3（五个键名与内容）、er.md §5.5（热更新、
灰度可回滚、变更留痕）与 §6.8/§6.9/§6.10（路由 / 快捷卡 / FAQ 字段）、design.md G6。
主 spec「配置化路由与快捷操作卡」要求：**route 只在配置里、不在代码里**，配置变更必须热
更新生效并留存变更记录——本模块是这两条的服务内落点。

## 三件事

1. CONFIG_KEYS / DEFAULTS：五族键与缺省值。缺省值只是**基线**，真实取值由 Nacos 下发；
   基线里出现的任何 page path 都是配置数据，不在业务代码里硬编码。
2. Settings / load_settings：进程级运行参数（ASSIST_*），非法或缺失一律**回退缺省、
   不抛异常**——启动期因为一个拼错的限流阈值挂掉，比按缺省值跑起来更糟。
3. ConfigStore：内存态配置仓储。reload() 即热更新入口（Nacos 监听回调调用它），
   changes() 是留痕（审计），at 为 ISO 8601 UTC。

## 热更新语义（三条，都是刻意的）

- **族内整体替换，族间互不影响**：一次推送只带一族键时，其余四族保持原值；对该族而言一次
  推送即全量（推送方须带全族值，Nacos 按 dataId 下发即符合此语义）。不做深合并——深合并会
  让「删掉一个意图」永远生效不了。
- **同值推送不留痕**：Nacos 重复推送同一版本不该在审计里刷出空变更。
- **未知键忽略**：载荷可能带着本服务不认识的键（拼错、别的服务误发），坏数据不得拖垮配置；
  五族键之外的键既不装载也不留痕。

留痕全量保留、按发生顺序累积（配置变更是低频事件，审计更需要可回放而不是省内存），
每条的 old 即上一条的 new。

## 并发

Nacos 回调在监听线程、读取在请求线程，故替换与留痕在同一把锁内完成；get / snapshot 交出
的是深拷贝——调用方改返回值不能改到配置本身（改配置只有 reload 一条路）。
"""

from __future__ import annotations

import copy
import os
import threading
from collections.abc import Mapping
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any

# ---------------------------------------------------------------------------
# 五族配置键（README §4.3）
#
# 键名即契约：拼错一个键，配置中心推下来就会静默不生效，所以键名集中在这里、
# 由 CONFIG_KEYS 单一出口对外，其余模块不得自拼字符串。
# ---------------------------------------------------------------------------
CONFIG_KEYS: dict[str, str] = {
    "assist.route.whitelist": "意图 → 页面路由白名单（route / roles / need_confirm / confirm_text），仅平台内页",
    "assist.quick-actions": "快捷操作卡（按登录角色下发，角色不可用不下发）",
    "assist.faq.rules": "分角色 FAQ 规则库（匹配模式 / 答案 / 可见角色 / 引用来源）",
    "assist.recommend.weights": "推荐权重（信用 / 溯源 / 价格 / 好评）与信用分候选阈值",
    "assist.switches": "降级与护栏开关（LLM 可用性、内容安全外部通道、未成年敏感品类、限流阈值）",
}

# 已定义角色集合（faq-knowledge-base.md §2）；白名单与快捷卡的角色只能取自这里。
_ROLES_ALL: list[str] = ["consumer", "merchant", "supplier", "worker", "regulator"]


def _route(
    route: str,
    roles: list[str],
    title: str,
    confirm_text: str,
    need_confirm: bool = True,
    auto_execute: bool = False,
    highlight: str | None = None,
    steps: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """白名单条目（er.md §6.8 五字段 + J-15 的一键代做标记）。

    auto_execute/highlight/steps 是可选扩展：白名单**安全操作**才允许一键代做（跳转并高亮目标按钮），
    其余意图只给步骤卡（openapi OperateResult.autoExecute=false）。
    """
    entry: dict[str, Any] = {
        "route": route,
        "roles": list(roles),
        "need_confirm": need_confirm,
        "confirm_text": confirm_text,
        "title": title,
        "auto_execute": auto_execute,
        "highlight": highlight,
    }
    if steps is not None:
        entry["steps"] = list(steps)
    return entry


DEFAULTS: dict[str, Any] = {
    # ------------------------------------------------------------------
    # 一、白名单路由（J-02）。取值以 apps/pc 路由表为准、由配置下发（G6）；
    # 本表是配置中心不可用时的缺省基线，越权仍由服务内角色校验拦成 2002。
    #
    # 前 8 条是既有意图（保留以兼容既有运营配置与回滚）；后 6 条是 A 阶段对齐
    # `apps/pc/src/routes/registry.ts` 中 `assistantWhitelist=true` 且
    # `delivery='in-scope'` 的页面（design.md D10），路径逐字取自注册表——只有
    # 逐字一致才能通过前端 `findAssistantTarget(route, role)` 反查。
    # ------------------------------------------------------------------
    "assist.route.whitelist": {
        "complaint": _route(
            "/complain/create",
            ["consumer", "worker"],
            "我要投诉",
            "即将前往「我要投诉」，确认跳转？",
            auto_execute=True,
            highlight="#btn-submit-complaint",
        ),
        "complaint_progress": _route(
            "/complain/list",
            ["consumer", "worker"],
            "我的投诉",
            "即将前往「我的投诉」，确认跳转？",
            steps=[
                {"no": 1, "text": "点击左侧「我的投诉」，进入投诉列表", "route": "/complain/list"},
                {"no": 2, "text": "按页面提示筛选取证或补充材料"},
            ],
        ),
        "credit_check": _route(
            "/credit/detail",
            _ROLES_ALL,
            "信用详情",
            "即将前往「信用详情」，确认跳转？",
        ),
        "merchant_profile": _route(
            "/merchant/profile",
            _ROLES_ALL,
            "一店一档",
            "即将前往商户档案页，确认跳转？",
        ),
        "trace_check": _route(
            "/trace/scan",
            ["consumer", "merchant", "supplier"],
            "扫码验真",
            "即将打开扫码验真，确认跳转？",
        ),
        "wallet": _route(
            "/wallet",
            ["consumer", "merchant", "supplier", "worker"],
            "我的钱包",
            "即将前往「我的钱包」，确认跳转？",
        ),
        "realname": _route(
            "/profile/realname",
            ["consumer", "merchant", "supplier", "worker"],
            "实名认证",
            "即将前往「实名认证」，确认跳转？",
        ),
        "regulator_alerts": _route(
            "/regulator/alerts",
            ["regulator"],
            "预警待办",
            "即将前往监管预警与待办，确认跳转？",
        ),
        # ---- 以下 6 条：A 阶段 in-scope 白名单页（M-01 / M-22 / M-25 / R-01 / R-02 / R-11）----
        # 路径逐字取自 apps/pc 注册表；角色与注册表 `scope` 派生值一致
        # （`manage` = merchant + supplier，`supervise` = regulator）。
        "workspace": _route(
            "/workspace",
            ["merchant", "supplier"],
            "经营工作台",
            "即将前往「经营工作台」，确认跳转？",
        ),
        "products": _route(
            "/manage/products",
            ["merchant", "supplier"],
            "商品上架管理",
            "即将前往「商品上架管理」，确认跳转？",
        ),
        "orders": _route(
            "/manage/orders",
            ["merchant", "supplier"],
            "订单管理",
            "即将前往「订单管理」，确认跳转？",
        ),
        "supervise_home": _route(
            "/supervise",
            ["regulator"],
            "监管工作台",
            "即将前往「监管工作台」，确认跳转？",
        ),
        "supervise_archives": _route(
            "/supervise/archives",
            ["regulator"],
            "全量档案核验",
            "即将前往「全量档案核验」，确认跳转？",
        ),
        "supervise_funds": _route(
            "/supervise/funds",
            ["regulator"],
            "资金流水审计",
            "即将前往「资金流水审计」，确认跳转？",
        ),
    },
    # ------------------------------------------------------------------
    # 二、快捷操作卡（J-15，er.md §6.9）：key / label / intent / icon / roles。
    # ------------------------------------------------------------------
    "assist.quick-actions": [
        {
            "key": "nearby_store",
            "label": "帮我找附近的店",
            "intent": "recommend",
            "icon": "store",
            "roles": ["consumer"],
        },
        {
            "key": "complaint_quick",
            "label": "我要投诉",
            "intent": "complaint",
            "icon": "report",
            "roles": ["consumer", "worker"],
        },
        {
            "key": "credit_quick",
            "label": "看看我的信用分",
            "intent": "credit_check",
            "icon": "credit",
            "roles": ["consumer", "worker"],
        },
        {
            "key": "trace_scan",
            "label": "扫码验真",
            "intent": "trace_check",
            "icon": "scan",
            "roles": ["consumer", "supplier"],
        },
        {
            "key": "merchant_onboard",
            "label": "怎么入驻建档",
            "intent": "merchant_onboard_how",
            "icon": "document",
            "roles": ["merchant"],
        },
        {
            "key": "regulator_todo",
            "label": "看预警与待办",
            "intent": "regulator_alerts",
            "icon": "alert",
            "roles": ["regulator"],
        },
    ],
    # ------------------------------------------------------------------
    # 三、FAQ 规则库（J-01 与 LLM 降级）：er.md §6.10 + faq-knowledge-base.md §3
    # 的内容治理字段。答案必须绑定平台流程、标注「以页面为准」、来源可定位且禁止外链。
    # ------------------------------------------------------------------
    "assist.faq.rules": [
        {
            "key": "complaint_how_to",
            "question_pattern": ["怎么投诉", "投诉一家店要走什么流程", "商家不退款怎么投诉"],
            "answer": (
                "1) 进入「我要投诉」→ 2) 选商户 → 3) 选类别（含未成年人违规进入）→ 4) 附证据提交；"
                "提交后可在「我的投诉」看进度，平台 48 小时内处理，超时自动升级市监。以页面为准。"
            ),
            "roles": ["consumer", "worker"],
            "source": "PDD §5.5.2 投诉直达流程（D-02）",
            "status": "LIVE",
            "version": 1,
            "reviewer": "工单域负责人 / 2026-11-08",
            "updated_at": "2026-11-08T10:00:00Z",
        },
        {
            "key": "credit_score_how",
            "question_pattern": ["信用分怎么算", "怎么看一店一档", "信用分为什么下降了"],
            "answer": (
                "信用分由资质核验、履约与投诉处理三部分构成，明细见「信用详情」页的评分说明；"
                "对分数有异议可在档案页发起申诉。以页面为准。"
            ),
            "roles": list(_ROLES_ALL),
            "source": "PDD §5.3 一店一档与信用（A2/A3）",
            "status": "LIVE",
            "version": 1,
            "reviewer": "一店一档域负责人 / 2026-11-08",
            "updated_at": "2026-11-08T10:00:00Z",
        },
        {
            "key": "trace_check_how",
            "question_pattern": ["怎么扫码验真", "溯源码怎么看", "扫出来显示断链怎么办"],
            "answer": (
                "打开商品详情页的「扫码验真」，扫描包装上的追溯码即可看到产地与流转记录；"
                "显示「断链」表示该环节数据缺失，可提交溯源核查工单。以页面为准。"
            ),
            "roles": ["consumer", "merchant", "supplier"],
            "source": "PDD §5.6 一物一码（T3）",
            "status": "LIVE",
            "version": 1,
            "reviewer": "溯源域负责人 / 2026-11-08",
            "updated_at": "2026-11-08T10:00:00Z",
        },
        {
            "key": "realname_how",
            "question_pattern": ["怎么实名", "实名认证失败了怎么办", "为什么要刷脸"],
            "answer": (
                "进入「我的」→「实名认证」，按提示填写资料并完成人脸核验；"
                "失败时页面会给出具体原因（信息不一致或人脸不通过）。以页面为准。"
            ),
            "roles": ["consumer", "merchant", "supplier", "worker"],
            "source": "PDD §5.1 账户与实名（I1）",
            "status": "LIVE",
            "version": 1,
            "reviewer": "账户域负责人 / 2026-11-08",
            "updated_at": "2026-11-08T10:00:00Z",
        },
        {
            "key": "merchant_onboard_how",
            "question_pattern": ["怎么入驻", "入驻流程", "开店要什么"],
            "answer": (
                "1) 进入「商户入驻」→ 2) 填写主体与经营信息 → 3) 上传营业执照等资质 → "
                "4) 提交审核，在入驻进度页查看结果与补正要求。以页面为准。"
            ),
            "roles": ["merchant"],
            "source": "PDD §5.2 商户入驻（A1）",
            "status": "LIVE",
            "version": 1,
            "reviewer": "一店一档域负责人 / 2026-11-08",
            "updated_at": "2026-11-08T10:00:00Z",
        },
        {
            "key": "minor_protection_how",
            "question_pattern": ["未成年可以用吗", "孩子能进网吧吗", "医美对未成年开放吗"],
            "answer": (
                "平台对娱乐、网吧、医美、酒类等未成年人敏感品类执行年龄限制与身份核验，"
                "未成年账号不可下单；如遇违规引导，可在商户页提交投诉。以页面为准。"
            ),
            "roles": ["consumer", "merchant", "regulator"],
            "source": "PRD §3.4 红线 / PDD §7.4 大模型对话合规",
            "status": "LIVE",
            "version": 1,
            "reviewer": "合规抽查 / 2026-11-08",
            "updated_at": "2026-11-08T10:00:00Z",
        },
    ],
    # ------------------------------------------------------------------
    # 四、推荐权重（J-03）：信用 40 + 溯源 30 + 价格 20 + 好评 10，信用分候选阈值 ≥80。
    # 权重可调、排序规则不可被画像改写（design.md G5）。
    # ------------------------------------------------------------------
    "assist.recommend.weights": {
        "credit": 40,
        "trace": 30,
        "price": 20,
        "review": 10,
        "credit_threshold": 80,
    },
    # ------------------------------------------------------------------
    # 五、降级与护栏开关：LLM 可用性、内容安全外部通道与词表、未成年敏感品类、限流阈值。
    # 限流阈值与网关 AI 档同维度，服务内不严于网关（design.md G8）。
    # ------------------------------------------------------------------
    "assist.switches": {
        "llm_enabled": True,
        "content_safety_external": False,
        # 内容安全词表：空 list 由 ContentSafety.from_config 回退代码内基线词（design G14）
        "content_safety_terms": [],
        "minor_categories": ["娱乐", "网吧", "医美", "酒类"],
        "rate_limit_max": 10,
        "rate_limit_window_seconds": 60,
        # 推荐读路径单列配额（PRD 33 R6 / AC-21）：不严于网关 recommend 档 60 次/60 秒，
        # 也不与 AI 档（chat/guide 等）共用账号桶；缺省/缺失回落值见 resolve_recommend_rate_limit。
        "recommend_rate_limit_max": 60,
        "recommend_rate_limit_window_seconds": 60,
        # LLM 日调用阈值（PRD 33 号 L156 / AC-09 成本护栏轻量版；超限降级通用推荐）
        "llm_daily_call_limit": 1000,
    },
}


# ---------------------------------------------------------------------------
# 推荐读路径配额（PRD 33 R6 / AC-21）：缺省与缺失回落 60 次/60 秒。
# ---------------------------------------------------------------------------

RECOMMEND_RATE_LIMIT_DEFAULT_MAX = 60
RECOMMEND_RATE_LIMIT_DEFAULT_WINDOW_SECONDS = 60


def _positive_int_or_none(raw: Any) -> int | None:
    """配置值转正整数；bool/非整数/非正一律视为非法。"""
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw if raw > 0 else None
    if isinstance(raw, str):
        try:
            value = int(raw.strip())
        except (TypeError, ValueError):
            return None
        return value if value > 0 else None
    return None


def resolve_recommend_rate_limit(
    switches: Mapping[str, Any] | None,
) -> tuple[int, int, tuple[str, ...]]:
    """解析推荐读路径账号配额，返回 (max, window_seconds, issues)。

    缺失/非法时逐项回退 60/60；issues 记录 ``{key}:missing`` 或 ``{key}:invalid``，
    供装配层写 WARNING 留痕。推荐桶与通用 AI 档（chat/guide）相互独立。
    """
    data: Mapping[str, Any] = switches if isinstance(switches, Mapping) else {}
    issues: list[str] = []
    resolved: list[int] = []
    for key, default in (
        ("recommend_rate_limit_max", RECOMMEND_RATE_LIMIT_DEFAULT_MAX),
        ("recommend_rate_limit_window_seconds", RECOMMEND_RATE_LIMIT_DEFAULT_WINDOW_SECONDS),
    ):
        if key not in data or data[key] is None:
            issues.append(f"{key}:missing")
            resolved.append(default)
            continue
        value = _positive_int_or_none(data[key])
        if value is None:
            issues.append(f"{key}:invalid")
            resolved.append(default)
        else:
            resolved.append(value)
    return resolved[0], resolved[1], tuple(issues)


# ---------------------------------------------------------------------------
# 运行参数（ASSIST_*）：缺失或非法一律回退缺省，不抛异常。
# ---------------------------------------------------------------------------

_TRUE_WORDS = frozenset({"1", "true", "yes", "on"})
_FALSE_WORDS = frozenset({"0", "false", "no", "off"})


@dataclass(frozen=True)
class Settings:
    """进程级运行参数（值域与 .env.example 一致）。

    密钥类字段（llm_api_key / internal_token）只从环境变量或 KMS 注入，不得落库、
    不得进日志；日志里只打印单项，不打印整个 Settings。
    """

    env: str = "local"
    log_level: str = "INFO"
    redis_url: str = "redis://127.0.0.1:6379/3"
    nacos_enabled: bool = False
    nacos_server: str = "127.0.0.1:8848"
    nacos_namespace: str = "assist"
    nacos_group: str = "ASSIST_GROUP"
    nacos_interval_seconds: float = 15.0
    rabbitmq_url: str = ""
    audit_log_path: str = ""
    llm_base_url: str = "https://api.deepseek.com"
    llm_api_key: str = ""
    llm_model: str = "deepseek-chat"
    llm_timeout_seconds: float = 3.0
    rate_limit_max: int = 10
    rate_limit_window_seconds: int = 60
    recommend_rate_limit_max: int = RECOMMEND_RATE_LIMIT_DEFAULT_MAX
    recommend_rate_limit_window_seconds: int = RECOMMEND_RATE_LIMIT_DEFAULT_WINDOW_SECONDS
    internal_token: str = ""


_DEFAULT_SETTINGS = Settings()


def _as_text(raw: str | None, default: str) -> str:
    """去空白；空串视同未配置（环境变量留空是「没填」，不是「填了空值」）。"""
    if raw is None:
        return default
    return raw.strip() or default


def _as_bool(raw: str | None, default: bool) -> bool:
    """只认白名单词；其余（含拼错）回退缺省，不抛异常。"""
    if raw is None:
        return default
    token = raw.strip().lower()
    if token in _TRUE_WORDS:
        return True
    if token in _FALSE_WORDS:
        return False
    return default


def _as_positive_int(raw: str | None, default: int) -> int:
    """正整数；非整数、零、负数一律回退缺省（限流阈值为 0 等于关闸）。"""
    if raw is None:
        return default
    try:
        value = int(raw.strip())
    except (TypeError, ValueError):
        return default
    return value if value > 0 else default


def _as_positive_float(raw: str | None, default: float) -> float:
    """正浮点；非法或非正一律回退缺省（超时 <= 0 会让出向调用立刻失败）。"""
    if raw is None:
        return default
    try:
        value = float(raw.strip())
    except (TypeError, ValueError):
        return default
    return value if value > 0 else default


def load_settings(env: Mapping[str, str] | None = None) -> Settings:
    """从 ASSIST_* 变量装载运行参数。

    env 为空时读 os.environ；传入映射便于测试与配置预演。任何一项非法/缺失都回退缺省
    而不是抛异常——启动期不该因为一个拼错的阈值就起不来。
    """
    source: Mapping[str, str] = os.environ if env is None else env
    base = _DEFAULT_SETTINGS
    # 密钥只从环境变量/KMS 读取（不入库不入日志）；先落到局部变量，让静态凭据扫描能区分「读取」与「硬编码」
    key = _as_text(source.get("ASSIST_LLM_API_KEY"), base.llm_api_key)

    return Settings(
        env=_as_text(source.get("ASSIST_ENV"), base.env),
        log_level=_as_text(source.get("ASSIST_LOG_LEVEL"), base.log_level),
        redis_url=_as_text(source.get("ASSIST_REDIS_URL"), base.redis_url),
        nacos_enabled=_as_bool(source.get("ASSIST_NACOS_ENABLED"), base.nacos_enabled),
        nacos_server=_as_text(source.get("ASSIST_NACOS_SERVER"), base.nacos_server),
        nacos_namespace=_as_text(source.get("ASSIST_NACOS_NAMESPACE"), base.nacos_namespace),
        nacos_group=_as_text(source.get("ASSIST_NACOS_GROUP"), base.nacos_group),
        nacos_interval_seconds=_as_positive_float(
            source.get("ASSIST_NACOS_INTERVAL_SECONDS"), base.nacos_interval_seconds
        ),
        rabbitmq_url=_as_text(source.get("ASSIST_RABBITMQ_URL"), base.rabbitmq_url),
        audit_log_path=_as_text(source.get("ASSIST_AUDIT_LOG_PATH"), base.audit_log_path),
        llm_base_url=_as_text(source.get("ASSIST_LLM_BASE_URL"), base.llm_base_url),
        llm_api_key=key,
        llm_model=_as_text(source.get("ASSIST_LLM_MODEL"), base.llm_model),
        llm_timeout_seconds=_as_positive_float(
            source.get("ASSIST_LLM_TIMEOUT_SECONDS"), base.llm_timeout_seconds
        ),
        rate_limit_max=_as_positive_int(source.get("ASSIST_RATE_LIMIT_MAX"), base.rate_limit_max),
        rate_limit_window_seconds=_as_positive_int(
            source.get("ASSIST_RATE_LIMIT_WINDOW_SECONDS"), base.rate_limit_window_seconds
        ),
        recommend_rate_limit_max=_as_positive_int(
            source.get("ASSIST_RECOMMEND_RATE_LIMIT_MAX"), base.recommend_rate_limit_max
        ),
        recommend_rate_limit_window_seconds=_as_positive_int(
            source.get("ASSIST_RECOMMEND_RATE_LIMIT_WINDOW_SECONDS"),
            base.recommend_rate_limit_window_seconds,
        ),
        internal_token=_as_text(source.get("ASSIST_INTERNAL_TOKEN"), base.internal_token),
    )


def _now_iso() -> str:
    """变更留痕的时间戳：ISO 8601 UTC（2026-11-08T10:00:00Z），秒级足够。"""
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


class ConfigStore:
    """五族配置的内存态：读取、热更新与变更留痕。

    values 为构造期覆盖（缺它即全取 DEFAULTS）。构造期覆盖**不留痕**：那时还没有
    「上一版」可比，留痕要回答的是「相对上次生效值改了什么」。
    """

    def __init__(self, values: Mapping[str, Any] | None = None) -> None:
        self._lock = threading.RLock()
        self._values: dict[str, Any] = copy.deepcopy(DEFAULTS)
        self._changes: list[dict[str, Any]] = []
        for key, value in (values or {}).items():
            if key in CONFIG_KEYS:
                self._values[key] = copy.deepcopy(value)

    def get(self, key: str, default: Any = None) -> Any:
        """读一族配置；键不存在返回 default。返回深拷贝，调用方改不动内部状态。"""
        with self._lock:
            if key not in self._values:
                return default
            return copy.deepcopy(self._values[key])

    def snapshot(self) -> dict[str, Any]:
        """当前全量配置的深拷贝（诊断/健康检查用，不含密钥——五族键里本就没有密钥）。"""
        with self._lock:
            return copy.deepcopy(self._values)

    def reload(self, values: Mapping[str, Any]) -> list[dict[str, Any]]:
        """热更新入口：应用新值并返回本次变更记录；无变化返回空列表。

        记录字段 {key, old, new, at}，at 为 ISO 8601 UTC。五族键之外的键忽略
        （既不装载也不留痕）：载荷可能带别人家的键或拼错的键，坏数据不该改到配置。
        """
        records: list[dict[str, Any]] = []
        with self._lock:
            for key, new in values.items():
                if key not in CONFIG_KEYS or key not in self._values:
                    continue
                new_value = copy.deepcopy(new)
                old_value = self._values[key]
                if old_value == new_value:
                    continue
                records.append(
                    {
                        "key": key,
                        "old": copy.deepcopy(old_value),
                        "new": new_value,
                        "at": _now_iso(),
                    }
                )
                self._values[key] = new_value
            self._changes.extend(records)
            return copy.deepcopy(records)

    def changes(self) -> list[dict[str, Any]]:
        """变更留痕（审计/回放）：按发生顺序累积的全部记录。"""
        with self._lock:
            return copy.deepcopy(self._changes)


def build_config_store(settings: Settings | None = None) -> ConfigStore:
    """构造配置仓储：DEFAULTS 为底，Settings 兜底下发前的限流阈值。

    限流阈值只有一处口径：配置中心下发 assist.switches 前取 ASSIST_RATE_LIMIT_MAX，
    下发后以配置中心为准（热更新覆盖，见 ConfigStore.reload）。

    这里**不**连 Nacos：订阅/监听属组合根的装配职责（M1 五族键的远端装载由集成层接入），
    业务侧拿到的只是一个可 reload 的仓储。
    """
    if settings is None:
        return ConfigStore()

    switches = copy.deepcopy(DEFAULTS["assist.switches"])
    switches["rate_limit_max"] = settings.rate_limit_max
    switches["rate_limit_window_seconds"] = settings.rate_limit_window_seconds
    switches["recommend_rate_limit_max"] = settings.recommend_rate_limit_max
    switches["recommend_rate_limit_window_seconds"] = (
        settings.recommend_rate_limit_window_seconds
    )
    return ConfigStore({"assist.switches": switches})
