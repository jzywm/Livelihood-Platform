package com.msz.profile.application.profile;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.common.api.ErrorCode;
import com.msz.profile.application.support.ProfileAuditIdSource;
import com.msz.profile.domain.support.ProfileBusinessException;
import com.msz.profile.pojo.dto.BehaviorEventBody;
import com.msz.profile.pojo.entity.BehaviorDailyAgg;
import com.msz.profile.pojo.vo.EventIngestView;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

/**
 * 任务 2.2 / 2.3 验收：行为事件写入用例（{@link BehaviorEventService}）的幂等、脱敏与授权分支。
 *
 * <p><b>测试形态</b>：真实 Service + 内存 {@link InMemoryBehaviorEventDao}（模拟
 * {@code uk_account_source_event} 与 {@code uk_agg}）+ 内存 {@link InMemoryBehaviorAuthDao} +
 * Mockito 的发号器替身。不连 MySQL（design D9），真实库用例见
 * {@code repository/ProfileRepositoryMysqlTest} 的默认跳过口径。</p>
 *
 * <p><b>覆盖点</b></p>
 * <ul>
 *   <li>spec「同一窗口重复聚合只有一行」：同一 {@code eventId} 重试 → 行为表仍 1 行、聚合计数不涨、
 *       {@code received=0/deduplicated=1}；同日同类型同品类的两个不同事件 → 聚合仍 1 行、计数 2；</li>
 *   <li>spec「对话原文不入库」：{@code payload} 只含白名单字段（无 message/text/content 一类原文）；</li>
 *   <li>spec「未授权账户的事件被拒」：无 {@code BEHAVIOR} 授权行（未授权）或授权撤回 → 3007，
 *       且行为表与聚合表都不写行；</li>
 *   <li>入参：缺字段 1001；超长 / 控制字符 / 非 ISO-8601 时间 1002；月表窗口外 1003。</li>
 * </ul>
 */
class BehaviorEventServiceTest {

    private static final long ACCOUNT = 20260825001L;
    private static final String EVENT_TYPE = "VIEW";
    private static final String TOPIC_KEY = "CAT_FOOD_GRAIN";
    private static final String OBJECT_ID = "item_20260825001";
    private static final String TS = "2026-11-22T10:00:00Z";
    private static final LocalDate STAT_DATE = LocalDate.of(2026, 11, 22);
    private static final ObjectMapper JSON = new ObjectMapper();

    private InMemoryBehaviorEventDao eventDao;
    private InMemoryBehaviorAuthDao authDao;
    private BehaviorEventService service;

    @BeforeEach
    void setUp() {
        eventDao = new InMemoryBehaviorEventDao();
        authDao = new InMemoryBehaviorAuthDao();
        // 已授权行为数据（写入口放行的前提）
        authDao.seed(ACCOUNT, "BEHAVIOR", true);
        service = new BehaviorEventService(authDao, eventDao, idSource());
    }

    // ------------------------------------------------------- 2.2 幂等与聚合

    @Test
    @DisplayName("2.2 首次提交：received=1 / deduplicated=0，行为表 1 行、聚合 1 行且计数 1")
    void firstSubmitWritesOneEventAndOneAggRow() {
        EventIngestView view = service.ingest(body("evt_8f7e6d5c4b3a"));

        assertThat(view.received()).isEqualTo(1);
        assertThat(view.deduplicated()).isZero();
        assertThat(eventDao.eventRows()).as("首提只写一行行为事件").isEqualTo(1);
        assertThat(eventDao.aggRows()).as("日聚合按 账户×日×类型×品类 只有一行").isEqualTo(1);

        BehaviorDailyAgg agg = eventDao.aggOf(ACCOUNT, STAT_DATE, EVENT_TYPE, TOPIC_KEY);
        assertThat(agg).isNotNull();
        assertThat(agg.getEventCount()).isEqualTo(1);
        assertThat(agg.getCategoryCode()).as("topicKey 落 category_code（聚合键第四段）").isEqualTo(TOPIC_KEY);
        assertThat(agg.getDwellSeconds()).isZero();
        assertThat(agg.getPriceSum()).as("本变更无价格数据源，不臆造").isNull();
        assertThat(agg.getFactorSnapshot()).as("本变更不写因素快照，不臆造").isNull();
    }

    @Test
    @DisplayName("2.2 同一 eventId 重试：行为表仍 1 行、聚合计数仍 1，received=0 / deduplicated=1（R1 幂等落 DB）")
    void retrySameEventIdIsDeduplicatedAndNotCounted() {
        EventIngestView first = service.ingest(body("evt_dup_1"));
        EventIngestView retry = service.ingest(body("evt_dup_1"));

        assertThat(first.received()).isEqualTo(1);
        assertThat(first.deduplicated()).isZero();
        assertThat(retry.received()).as("重复提交不重复接收").isZero();
        assertThat(retry.deduplicated()).as("命中 uk_account_source_event → 去重计数 1").isEqualTo(1);

        assertThat(eventDao.eventRows()).as("重复提交后行为表行数仍为 1").isEqualTo(1);
        assertThat(eventDao.aggRows()).isEqualTo(1);
        assertThat(eventDao.aggEventCount(ACCOUNT, STAT_DATE, EVENT_TYPE, TOPIC_KEY))
                .as("去重时不得累加日聚合计数")
                .isEqualTo(1);
        assertThat(eventDao.shardRouteKeys).as("去重分支不写聚合，也不产生聚合路由调用").hasSize(1);
    }

    @Test
    @DisplayName("2.2 同窗口两个不同事件：聚合仍 1 行、计数累计到 2（覆盖原行而不是新增行）")
    void distinctEventsInSameWindowAccumulateOnOneRow() {
        service.ingest(body("evt_a"));
        EventIngestView second = service.ingest(body("evt_b"));

        assertThat(second.received()).isEqualTo(1);
        assertThat(eventDao.eventRows()).as("两条不同事件各写一行行为事件").isEqualTo(2);
        assertThat(eventDao.aggRows()).as("同一窗口重复聚合只有一行").isEqualTo(1);
        assertThat(eventDao.aggEventCount(ACCOUNT, STAT_DATE, EVENT_TYPE, TOPIC_KEY))
                .as("计数是累计值（1 + 1 = 2）而不是新增行")
                .isEqualTo(2);
    }

    @Test
    @DisplayName("2.2 聚合路由参数：stat_date 的 UTC 零点（按月分表路由键，任务 2.4）")
    void aggRouteKeyIsUtcStartOfDay() {
        service.ingest(body("evt_route"));

        assertThat(eventDao.shardRouteKeys).containsExactly(STAT_DATE.atStartOfDay());
        assertThat(eventDao.shardRouteKeys.get(0).toLocalDate()).isEqualTo(STAT_DATE);
    }

    @Test
    @DisplayName("2.2 并发重试撞唯一键：收敛成去重结果（不抛 3008、不落第二行）")
    void concurrentDuplicateKeyCollapsesToDeduplicated() {
        eventDao.failWithDuplicateKey = true;

        EventIngestView view = service.ingest(body("evt_race"));

        assertThat(view.received()).isZero();
        assertThat(view.deduplicated()).isEqualTo(1);
        assertThat(eventDao.eventRows()).isZero();
        assertThat(eventDao.aggRows()).isZero();
    }

    // ------------------------------------------------------- 2.3 脱敏与授权

    @Test
    @DisplayName("2.3 对话原文不入库：payload 只含白名单字段（eventType/topicKey/objectId/ts），查不到任何自由文本")
    void payloadCarriesOnlyWhitelistedFields() throws Exception {
        service.ingest(body("evt_payload"));

        String payload = eventDao.events.get(0).getPayload();
        JsonNode node = JSON.readTree(payload);
        Set<String> fields = new LinkedHashSet<>();
        node.fieldNames().forEachRemaining(fields::add);

        assertThat(fields).as("payload 只放白名单字段的规范化结果（R-06：对话原文不出域）")
                .containsExactlyInAnyOrder("eventType", "topicKey", "objectId", "ts");
        assertThat(node.path("eventType").asText()).isEqualTo(EVENT_TYPE);
        assertThat(node.path("topicKey").asText()).isEqualTo(TOPIC_KEY);
        assertThat(node.path("objectId").asText()).isEqualTo(OBJECT_ID);
        assertThat(node.path("ts").asText()).isEqualTo(TS);
        // 对话原文字段名一律不出现（spec「对话原文不入库」：行为表与聚合表都查不到原文）
        assertThat(payload).doesNotContain("message").doesNotContain("content").doesNotContain("text");
    }

    @Test
    @DisplayName("2.3 行为授权已撤回：拒绝写入（3007）且行为表与聚合表都不新增行")
    void revokedBehaviorAuthRejectsWithoutWritingRows() {
        authDao.seed(ACCOUNT, "BEHAVIOR", false);

        assertThatThrownBy(() -> service.ingest(body("evt_revoked")))
                .isInstanceOfSatisfying(ProfileBusinessException.class, e ->
                        assertThat(e.code()).as("R3：行为授权已撤回 → 3007").isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(eventDao.transactions).as("授权不通过时不得进入写事务").isZero();
        assertThat(eventDao.eventRows()).as("拒绝后不得写行为事件").isZero();
        assertThat(eventDao.aggRows()).as("拒绝后不得写日聚合").isZero();
    }

    @Test
    @DisplayName("2.3 无 BEHAVIOR 授权行（未授权）：拒绝写入（3007）且行为表与聚合表都不新增行（裁决 2）")
    void missingAuthRowRejectedWithoutWritingRows() {
        long neverAuthorized = 20260825999L;
        authDao = new InMemoryBehaviorAuthDao();
        service = new BehaviorEventService(authDao, eventDao, idSource());

        assertThatThrownBy(() -> service.ingest(new BehaviorEventBody(Long.toString(neverAuthorized),
                "evt_no_auth_row", EVENT_TYPE, TOPIC_KEY, OBJECT_ID, TS)))
                .isInstanceOfSatisfying(ProfileBusinessException.class, e ->
                        assertThat(e.code()).as("无授权行 = 未授权 → 3007").isEqualTo(ErrorCode.STATUS_NOT_ALLOWED));

        assertThat(eventDao.transactions).as("授权不通过时不得进入写事务").isZero();
        assertThat(eventDao.eventRows()).as("未授权账户不得写行为事件").isZero();
        assertThat(eventDao.aggRows()).as("未授权账户不得写日聚合").isZero();
    }

    @Test
    @DisplayName("2.3 行为授权已授权：放行并落一行（对照用例，证明上面的拒绝不是「一律拒绝」）")
    void authorizedAccountIsAccepted() {
        EventIngestView view = service.ingest(body("evt_authorized"));

        assertThat(view.received()).isEqualTo(1);
        assertThat(eventDao.eventRows()).isEqualTo(1);
        assertThat(eventDao.aggRows()).isEqualTo(1);
    }

    // ------------------------------------------------------------- 入参校验

    @Test
    @DisplayName("2.2 缺必填字段：1001（accountId / eventId / eventType / topicKey / ts 各一条）")
    void missingRequiredFieldsRejectedAs1001() {
        assertCode(() -> service.ingest(null), ErrorCode.PARAM_MISSING);
        assertCode(() -> service.ingest(new BehaviorEventBody(null, "e", EVENT_TYPE, TOPIC_KEY, null, TS)),
                ErrorCode.PARAM_MISSING);
        assertCode(() -> service.ingest(new BehaviorEventBody(Long.toString(ACCOUNT), "  ", EVENT_TYPE,
                TOPIC_KEY, null, TS)), ErrorCode.PARAM_MISSING);
        assertCode(() -> service.ingest(new BehaviorEventBody(Long.toString(ACCOUNT), "e", null,
                TOPIC_KEY, null, TS)), ErrorCode.PARAM_MISSING);
        assertCode(() -> service.ingest(new BehaviorEventBody(Long.toString(ACCOUNT), "e", EVENT_TYPE,
                null, null, TS)), ErrorCode.PARAM_MISSING);
        assertCode(() -> service.ingest(new BehaviorEventBody(Long.toString(ACCOUNT), "e", EVENT_TYPE,
                TOPIC_KEY, null, "  ")), ErrorCode.PARAM_MISSING);
        assertThat(eventDao.eventRows()).isZero();
    }

    @Test
    @DisplayName("2.3 字段非法：超长 / 控制字符 / 非 ISO-8601 / 非十进制账户 → 1002")
    void malformedFieldsRejectedAs1002() {
        String longEventId = "e".repeat(65);
        String longTopicKey = "t".repeat(33);
        String controlChar = "CAT\u0007FOOD";
        assertCode(() -> service.ingest(body(longEventId)), ErrorCode.PARAM_FORMAT);
        assertCode(() -> service.ingest(new BehaviorEventBody(Long.toString(ACCOUNT), "e", EVENT_TYPE,
                longTopicKey, null, TS)), ErrorCode.PARAM_FORMAT);
        assertCode(() -> service.ingest(new BehaviorEventBody(Long.toString(ACCOUNT), "e", EVENT_TYPE,
                controlChar, null, TS)), ErrorCode.PARAM_FORMAT);
        assertCode(() -> service.ingest(new BehaviorEventBody(Long.toString(ACCOUNT), "e", EVENT_TYPE,
                TOPIC_KEY, null, "2026-11-22 10:00:00")), ErrorCode.PARAM_FORMAT);
        assertCode(() -> service.ingest(new BehaviorEventBody("not-a-number", "e", EVENT_TYPE,
                TOPIC_KEY, null, TS)), ErrorCode.PARAM_FORMAT);
        assertThat(eventDao.eventRows()).isZero();
    }

    @Test
    @DisplayName("2.4 月表窗口外：1003（需新增月表迁移，不在本变更范围），且不写任何行")
    void outOfWindowTsRejectedAs1003() {
        assertCode(() -> service.ingest(new BehaviorEventBody(Long.toString(ACCOUNT), "e", EVENT_TYPE,
                TOPIC_KEY, null, "2027-02-01T00:00:00Z")), ErrorCode.PARAM_RANGE);
        assertCode(() -> service.ingest(new BehaviorEventBody(Long.toString(ACCOUNT), "e", EVENT_TYPE,
                TOPIC_KEY, null, "2025-11-30T00:00:00Z")), ErrorCode.PARAM_RANGE);
        assertThat(eventDao.eventRows()).isZero();
        assertThat(eventDao.transactions).isZero();
    }

    @Test
    @DisplayName("2.2 API 口径 acc_ 前缀账户号可解析；UTC 时区偏移按同一瞬时归日")
    void accPrefixedAccountAndOffsetAccepted() {
        EventIngestView view = service.ingest(new BehaviorEventBody("acc_" + ACCOUNT, "evt_prefix",
                EVENT_TYPE, TOPIC_KEY, null, "2026-11-22T18:00:00+08:00"));

        assertThat(view.received()).isEqualTo(1);
        // +08:00 的 18:00 = UTC 10:00，仍属 2026-11-22（UTC 日历日）
        assertThat(eventDao.events.get(0).getCreatedAt()).isEqualTo(LocalDateTime.of(2026, 11, 22, 10, 0));
        assertThat(eventDao.aggRows()).isEqualTo(1);
    }

    // ------------------------------------------------------------------ 夹具

    private static void assertCode(ThrowingCall call, int expectedCode) {
        assertThatThrownBy(call::run)
                .as("期望业务码 %s", expectedCode)
                .isInstanceOfSatisfying(ProfileBusinessException.class,
                        e -> assertThat(e.code()).isEqualTo(expectedCode));
    }

    private static BehaviorEventBody body(String eventId) {
        return new BehaviorEventBody(Long.toString(ACCOUNT), eventId, EVENT_TYPE, TOPIC_KEY, OBJECT_ID, TS);
    }

    /** 发号器替身：单调递增，避免用例依赖进程环境变量（真实发号器读 PROFILE_WORKER_ID）。 */
    private static ProfileAuditIdSource idSource() {
        ProfileAuditIdSource source = Mockito.mock(ProfileAuditIdSource.class);
        AtomicLong sequence = new AtomicLong(1000L);
        Mockito.when(source.nextAuditId()).thenAnswer(invocation -> sequence.incrementAndGet());
        return source;
    }

    /** 可抛受检/非受检异常的调用（断言业务码用）。 */
    @FunctionalInterface
    private interface ThrowingCall {
        void run();
    }
}