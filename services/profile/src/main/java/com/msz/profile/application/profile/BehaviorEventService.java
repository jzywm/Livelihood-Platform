package com.msz.profile.application.profile;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.domain.support.MonthlyTableRoute;
import com.msz.profile.domain.support.ProfileBusinessException;
import com.msz.profile.pojo.dto.BehaviorEventBody;
import com.msz.profile.pojo.entity.BehaviorDailyAgg;
import com.msz.profile.pojo.entity.BehaviorEvent;
import com.msz.profile.pojo.entity.ProfileAuth;
import com.msz.profile.pojo.vo.EventIngestView;
import com.msz.profile.repository.BehaviorEventDao;
import com.msz.profile.repository.BehaviorEventMappers;
import com.msz.profile.repository.ProfileAuthDao;
import java.sql.SQLIntegrityConstraintViolationException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.Map;
import org.apache.ibatis.exceptions.PersistenceException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

/**
 * 行为事件写入用例（任务 2.2 / 2.3；契约 {@code POST /profile/internal/events}，design D2）。
 *
 * <p><b>幂等（R1：落 DB，不放 Redis）</b>：调用方幂等键是 {@code eventId}，落
 * {@code behavior_event.source_event_id}（雪花 {@code event_id} 是 PROFILE 自发号，二者分离，
 * {@code er.md} §5.4 / §6.4）。同一 {@code accountId + eventId} 重试：</p>
 * <ol>
 *   <li>先在同一月表按 {@code uk_account_source_event} 点查——命中即返回
 *       {@code received=0 / deduplicated=1}，<b>不</b>新建行为行、<b>不</b>累加聚合计数；</li>
 *   <li>未命中则写 {@code behavior_event}（只增）并按 账户 × 日 × 类型 × 品类 幂等 upsert
 *       {@code behavior_daily_agg}（{@code uk_agg} 命中即覆盖原行、{@code event_count} 累加）；</li>
 *   <li>并发重试若撞上唯一键（点查与插入之间被另一请求抢先），把 {@code PersistenceException} 收敛成
 *       同一个去重结果，<b>不</b>对外返回 {@code 3008}（契约：重复提交不按资金类「幂等键冲突」处理）。</li>
 * </ol>
 *
 * <p><b>脱敏（R2 / R-06：对话原文不出域）</b>：请求 DTO 只有白名单字段，本类落库前<b>重新组装</b>
 * {@code payload}：只放 {@code eventType} / {@code topicKey} / {@code objectId} / {@code ts} 的规范化结果，
 * 不复制任何自由文本；写进 {@code behavior_event} 与 {@code behavior_daily_agg} 的都不含对话原文。
 * 未声明字段在 DTO 反序列化阶段即被拒绝（{@code 400 + 1002}），不会被静默剥离。</p>
 *
 * <p><b>授权（R3，父 agent 裁决 2「未授权即拒绝」）</b>：写前读 {@code profile_auth} 的 {@code BEHAVIOR}
 * 授权行——<b>无授权行</b>（未授权）或<b>已撤回/关闭</b>都拒绝：{@code 3007}（状态不允许该操作），
 * 记 WARN 日志说明拒绝原因（「未授权（无 BEHAVIOR 授权记录）」/「行为授权已撤回」），
 * <b>不写任何行</b>（行为事件与日聚合都不新增）。这与读路径「{@code BEHAVIOR} 无授权行 = 未授权」的
 * 既有口径一致（{@code ProfileViewAssembler} 只把 {@code REALNAME} / {@code MANUAL} 视为协议默认授权）。
 * 未成年人 {@code 3010} 暂不实现：本服务拿不到可信的未成年标识（{@code GET /profile/internal/profile}
 * 首版恒 {@code minorFlag=false}，ACC 无出生日期，design D8「不臆造年龄」），等身份域提供标识后启用。</p>
 *
 * <p><b>分表（任务 2.4）</b>：两个 Mapper 的 SQL 写裸表名，运行期由 {@code MonthlyShardingInterceptor}
 * 按 {@code created_at} / {@code stat_date} 改写；本类在写入前用
 * {@link MonthlyTableRoute#requireInWindow} 守卫月表窗口（窗口外明确 {@code 400 + 1003}，
 * 不静默路由到不存在的物理表）。</p>
 */
@Service
public class BehaviorEventService {

    private static final Logger log = LoggerFactory.getLogger(BehaviorEventService.class);

    /** 行为数据授权来源（{@code er.md} §6.2 的 {@code source_type} 枚举）。 */
    static final String SOURCE_BEHAVIOR = "BEHAVIOR";

    /** 账户号 API 前缀（{@code er.md} §6.1：内部 bigint ↔ 对外 {@code acc_} 前缀字符串）。 */
    private static final String ACCOUNT_PREFIX = "acc_";

    /** 契约字段长度上限（{@code openapi.yaml} 内部附录 {@code POST /profile/internal/events}）。 */
    static final int MAX_EVENT_ID_LENGTH = 64;
    static final int MAX_EVENT_TYPE_LENGTH = 32;
    static final int MAX_TOPIC_KEY_LENGTH = 32;
    static final int MAX_OBJECT_ID_LENGTH = 64;

    /** 单条事件对日聚合的计数增量（单事件接入，恒 1）。 */
    private static final int EVENT_COUNT_DELTA = 1;

    /** 只做树模型序列化，不注册自定义模块（{@code payload} 结构由本类显式控制）。 */
    private static final ObjectMapper JSON = new ObjectMapper();

    private final ProfileAuthDao profileAuthDao;

    private final BehaviorEventDao behaviorEventDao;

    private final ProfileAuditIdSource idSource;

    public BehaviorEventService(ProfileAuthDao profileAuthDao, BehaviorEventDao behaviorEventDao,
                                ProfileAuditIdSource idSource) {
        this.profileAuthDao = profileAuthDao;
        this.behaviorEventDao = behaviorEventDao;
        this.idSource = idSource;
    }

    /**
     * 接收一条行为事件：校验 → 授权 → 幂等落库 + 日聚合。
     *
     * @param body 内部事件报文（{@link BehaviorEventBody}；可为 null 表示没有请求体）
     * @return 契约结果 {@code {received, deduplicated}}
     * @throws ProfileBusinessException 缺字段（1001）/字段非法或超出月表窗口（1002、1003）/授权已撤回（3007）
     */
    public EventIngestView ingest(BehaviorEventBody body) {
        // 1) 必填（1001）
        String rawAccountId = requirePresent(body == null ? null : body.accountId(), "accountId");
        String rawEventId = requirePresent(body == null ? null : body.eventId(), "eventId");
        String rawEventType = requirePresent(body == null ? null : body.eventType(), "eventType");
        String rawTopicKey = requirePresent(body == null ? null : body.topicKey(), "topicKey");
        String rawTs = requirePresent(body == null ? null : body.ts(), "ts");

        // 2) 归一与格式（1002）
        long accountId = parseAccountId(rawAccountId);
        String eventId = requireToken(rawEventId, "eventId", MAX_EVENT_ID_LENGTH);
        String eventType = requireToken(rawEventType, "eventType", MAX_EVENT_TYPE_LENGTH);
        String topicKey = requireToken(rawTopicKey, "topicKey", MAX_TOPIC_KEY_LENGTH);
        String objectId = optionalToken(body == null ? null : body.objectId(), "objectId", MAX_OBJECT_ID_LENGTH);
        Instant occurredAt = parseTs(rawTs);
        LocalDateTime createdAt = LocalDateTime.ofInstant(occurredAt, ZoneOffset.UTC);
        LocalDate statDate = createdAt.toLocalDate();
        requireInShardWindow(occurredAt, createdAt);

        // 3) 授权（3007）：已撤回/关闭 → 拒绝写入，记拒绝原因
        requireBehaviorAuthorized(accountId, eventId);

        // 4) 幂等落库（DB 唯一键 + 同键 upsert）
        BehaviorEvent event = newEvent(accountId, eventId, eventType, payloadOf(eventType, topicKey, objectId, occurredAt), createdAt);
        BehaviorDailyAgg agg = newDailyAgg(accountId, statDate, eventType, topicKey, createdAt);
        try {
            return behaviorEventDao.inTransaction(mappers -> writeOnce(mappers, event, agg));
        } catch (PersistenceException e) {
            if (!isDuplicateKey(e)) {
                throw e;
            }
            // 并发重试：点查与插入之间被另一请求抢先写入同一 (account_id, source_event_id)
            log.info("行为事件并发重试命中唯一键 uk_account_source_event，按已处理去重返回 [accountId={} eventId={}]",
                    accountId, eventId);
            return new EventIngestView(0, 1);
        }
    }

    /**
     * 同一事务内：先判重（命中即去重返回，不写任何行），否则写事件 + 幂等累加日聚合。
     *
     * @param mappers 两张月表 Mapper
     * @param event   事件行
     * @param agg     聚合行
     * @return 契约结果（首提 {@code received=1}，重复 {@code deduplicated=1}）
     */
    private static EventIngestView writeOnce(BehaviorEventMappers mappers, BehaviorEvent event,
                                             BehaviorDailyAgg agg) {
        BehaviorEvent existing = mappers.event()
                .selectBySourceEventId(event.getAccountId(), event.getSourceEventId(), event.getCreatedAt());
        if (existing != null) {
            log.info("行为事件重复提交（命中 uk_account_source_event），不新增行、不累加计数 "
                            + "[accountId={} eventId={}]",
                    event.getAccountId(), event.getSourceEventId());
            return new EventIngestView(0, 1);
        }
        mappers.event().insert(event);
        // 聚合路由参数：同日 UTC 零点（stat_date 是 DATE 列，拦截器只吃 LocalDateTime，见 Mapper 注释）
        mappers.agg().upsert(agg, agg.getStatDate().atStartOfDay());
        return new EventIngestView(1, 0);
    }

    // ------------------------------------------------------------------ 授权

    /**
     * 行为数据授权守卫：<b>未授权即拒绝</b>（父 agent 裁决 2：spec 的 Scenario 是「未授权账户的事件被拒」，
     * 不只是「已撤回」；且本服务读路径对 {@code BEHAVIOR} 的既有口径就是「无授权行 = 未授权」）。
     *
     * <p>三种情形：</p>
     * <ul>
     *   <li>无 {@code BEHAVIOR} 授权行 → 拒绝：未授权（无 BEHAVIOR 授权记录）；</li>
     *   <li>有行但 {@code authorized=false}（已撤回/关闭）→ 拒绝：行为授权已撤回；</li>
     *   <li>有行且 {@code authorized=true} → 放行。</li>
     * </ul>
     *
     * <p>拒绝一律 {@code 3007}（状态不允许该操作）、记 WARN 日志说明拒绝原因，且<b>不写任何行</b>
     * （行为事件与日聚合都不新增）。</p>
     *
     * @param accountId 账户
     * @param eventId   调用方事件号（只用于日志，便于排查被拒的具体事件）
     * @throws ProfileBusinessException 3007（未授权 / 行为授权已撤回）
     */
    private void requireBehaviorAuthorized(long accountId, String eventId) {
        ProfileAuth auth = profileAuthDao.selectByAccountAndSource(accountId, SOURCE_BEHAVIOR);
        if (auth == null) {
            log.warn("拒绝行为事件写入：未授权（无 BEHAVIOR 授权记录）[accountId={} eventId={}]",
                    accountId, eventId);
            throw new ProfileBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                    "未授权（无 BEHAVIOR 授权记录），拒绝写入行为事件");
        }
        if (auth.isAuthorized()) {
            return;
        }
        log.warn("拒绝行为事件写入：行为数据授权已撤回 [accountId={} eventId={} revokedAt={}]",
                accountId, eventId, auth.getRevokedAt());
        throw new ProfileBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                "行为数据授权已撤回，拒绝写入行为事件（spec 未授权账户的事件被拒）");
    }

    // ------------------------------------------------------------------ 校验

    /** 必填字段：缺失或空白 → 1001（不静默当成空串）。 */
    private static String requirePresent(String value, String field) {
        if (value == null || value.isBlank()) {
            throw new ProfileBusinessException(ErrorCode.PARAM_MISSING, "请求体缺少必填字段 " + field);
        }
        return value;
    }

    /**
     * 必填短文本字段：去空白后校验长度与字符集（控制字符一律拒绝）。
     *
     * @throws ProfileBusinessException 1002
     */
    private static String requireToken(String value, String field, int maxLength) {
        String text = value.trim();
        if (text.isEmpty()) {
            throw new ProfileBusinessException(ErrorCode.PARAM_MISSING, "请求体缺少必填字段 " + field);
        }
        checkToken(text, field, maxLength);
        return text;
    }

    /** 可选短文本字段：缺失/空白 → null；否则校验长度与字符集。 */
    private static String optionalToken(String value, String field, int maxLength) {
        if (value == null) {
            return null;
        }
        String text = value.trim();
        if (text.isEmpty()) {
            return null;
        }
        checkToken(text, field, maxLength);
        return text;
    }

    /**
     * 长度与字符集校验（R2：超长 / 控制字符拒绝）。
     *
     * @throws ProfileBusinessException 1002
     */
    private static void checkToken(String text, String field, int maxLength) {
        if (text.length() > maxLength) {
            throw new ProfileBusinessException(ErrorCode.PARAM_FORMAT,
                    field + " 超长（上限 " + maxLength + "，实际 " + text.length() + "）");
        }
        for (int i = 0; i < text.length(); i++) {
            char ch = text.charAt(i);
            if (ch < 0x20 || ch == 0x7F) {
                throw new ProfileBusinessException(ErrorCode.PARAM_FORMAT,
                        field + " 含控制字符（不接受任何自由文本或转义序列）");
            }
        }
    }

    /** {@code acc_20260825001} / {@code 20260825001} → 库内 bigint（正数；否则 1002）。 */
    private static long parseAccountId(String raw) {
        String text = raw.trim();
        if (text.regionMatches(true, 0, ACCOUNT_PREFIX, 0, ACCOUNT_PREFIX.length())) {
            text = text.substring(ACCOUNT_PREFIX.length());
        }
        long accountId;
        try {
            accountId = Long.parseLong(text);
        } catch (NumberFormatException e) {
            throw new ProfileBusinessException(ErrorCode.PARAM_FORMAT, "accountId 不是十进制账户号");
        }
        if (accountId <= 0L) {
            throw new ProfileBusinessException(ErrorCode.PARAM_FORMAT, "accountId 必须是正数账户号");
        }
        return accountId;
    }

    /**
     * 解析 {@code ts}：UTC ISO-8601（{@code 2026-11-22T10:00:00Z}，也接受 {@code +08:00} 偏移）。
     *
     * <p>不带时区的「本地时间」一律拒绝（1002）：{@code stat_date} 与 {@code created_at} 都按 UTC
     * 归集，猜测时区会把事件算到错误的日和月表。</p>
     *
     * @throws ProfileBusinessException 1002
     */
    private static Instant parseTs(String raw) {
        try {
            return OffsetDateTime.parse(raw.trim()).toInstant();
        } catch (RuntimeException e) {
            throw new ProfileBusinessException(ErrorCode.PARAM_FORMAT,
                    "ts 不是 ISO-8601 时间（需带时区，如 2026-11-22T10:00:00Z）");
        }
    }

    /**
     * 月表窗口守卫：{@code created_at} 的 UTC 年月必须落在 V2 迁移建出的月表窗口内。
     *
     * @throws ProfileBusinessException 1003（超出窗口 202512~202701，需新增迁移）
     */
    private static void requireInShardWindow(Instant occurredAt, LocalDateTime createdAt) {
        try {
            MonthlyTableRoute.requireInWindow(MonthlyTableRoute.EVENT_TABLE,
                    MonthlyTableRoute.monthOfCreatedAt(occurredAt));
            MonthlyTableRoute.requireInWindow(MonthlyTableRoute.AGG_TABLE,
                    MonthlyTableRoute.monthOfStatDate(createdAt.toLocalDate()));
        } catch (IllegalStateException e) {
            throw new ProfileBusinessException(ErrorCode.PARAM_RANGE, e.getMessage());
        }
    }

    // ------------------------------------------------------------------ 组装

    /** 新的行为事件行（{@code event_id} 用本服务唯一雪花源发号；只增不改）。 */
    private BehaviorEvent newEvent(long accountId, String sourceEventId, String eventType,
                                   String payload, LocalDateTime createdAt) {
        BehaviorEvent event = new BehaviorEvent();
        event.setEventId(idSource.nextAuditId());
        event.setAccountId(accountId);
        event.setSourceEventId(sourceEventId);
        event.setEventType(eventType);
        event.setPayload(payload);
        event.setCreatedAt(createdAt);
        return event;
    }

    /**
     * 新的日聚合行：同一 账户 × 日 × 类型 × 品类 由 {@code uk_agg} 覆盖累加，{@code agg_id} 只在首次插入生效。
     *
     * <p>{@code price_sum} / {@code price_band} / {@code factor_snapshot} / {@code dwell_seconds} 留空或 0：
     * 本变更没有价格与停留数据源，<b>不臆造</b>因素值（{@code er.md} §6.5 的可空列）。</p>
     */
    private BehaviorDailyAgg newDailyAgg(long accountId, LocalDate statDate, String eventType,
                                         String topicKey, LocalDateTime aggregatedAt) {
        BehaviorDailyAgg agg = new BehaviorDailyAgg();
        agg.setAggId(idSource.nextAuditId());
        agg.setAccountId(accountId);
        agg.setStatDate(statDate);
        agg.setEventType(eventType);
        agg.setCategoryCode(topicKey);
        agg.setEventCount(EVENT_COUNT_DELTA);
        agg.setDwellSeconds(0);
        agg.setAggregatedAt(aggregatedAt);
        return agg;
    }

    /**
     * {@code behavior_event.payload}：<b>只</b>放白名单字段的规范化结果（R2 / R-06）。
     *
     * <p>结构化字段固定为 {@code eventType} / {@code topicKey} / {@code objectId}（有值时）/ {@code ts}；
     * <b>不</b>接受、也<b>不</b>透传任何自由文本——对话原文在落库前即被丢弃于入口之外
     * （未声明字段直接 400，不存在「先收下再脱敏」的路径）。</p>
     */
    private static String payloadOf(String eventType, String topicKey, String objectId, Instant occurredAt) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("eventType", eventType);
        payload.put("topicKey", topicKey);
        if (objectId != null) {
            payload.put("objectId", objectId);
        }
        payload.put("ts", occurredAt.toString());
        try {
            return JSON.writeValueAsString(payload);
        } catch (JsonProcessingException e) {
            // 理论上不会发生（全是 String 值）：按库错误处理，不吞
            throw new ProfileBusinessException(ErrorCode.DB_ERROR, "行为事件 payload 序列化失败");
        }
    }

    /** 唯一键冲突判定：MyBatis 的 {@link PersistenceException} 原因链里是否含 JDBC 完整性约束异常。 */
    private static boolean isDuplicateKey(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof SQLIntegrityConstraintViolationException) {
                return true;
            }
            if (cause.getCause() == cause) {
                break;
            }
        }
        return false;
    }
}