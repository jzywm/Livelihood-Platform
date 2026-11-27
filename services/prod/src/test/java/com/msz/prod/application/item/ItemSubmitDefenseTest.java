package com.msz.prod.application.item;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowableOfType;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.msz.common.api.ErrorCode;
import com.msz.common.redis.StringRedisOps;
import com.msz.prod.application.port.AiReviewPort;
import com.msz.prod.domain.support.ProdBusinessException;
import com.msz.prod.pojo.bo.ItemSubmitOutcome;
import com.msz.prod.pojo.dto.ItemCreateBody;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.support.BeanProviders;
import com.msz.prod.support.WriteFixture;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 上架受理（{@link ItemSubmitFlow}）的<b>校验边界与防御分支</b>。
 *
 * <p>{@code ItemSubmitTest} / {@code ItemSubmitIdempotencyTest} / {@code ItemSubmitAiTaskTest} 覆盖
 * 正常受理、归属、批号、报告过期与幂等回放；本类补三类只有边界输入才走到的路径：</p>
 * <ul>
 *   <li><b>落库被拒</b>（{@code affected != 1}）⇒ {@code 5000}，且不把「未生效」说成成功；</li>
 *   <li><b>可选依赖为 null</b>（不是「空 provider」而是真的没注入）⇒ 跳过图片审核 / 任务号写入，
 *       受理照常成功；任务号写 Redis 抛异常也只记 WARN；</li>
 *   <li><b>校验链的边角</b>：批号缺失/空白、{@code reportKeys} 的四种 {@code expiredAt} 写法与非法写法、
 *       图片键的 null/空白/超 9 张截断、必填与可选字段的长度上限、JSON 列序列化失败。</li>
 * </ul>
 *
 * <p>所有断言都落在业务码 / 落库结果 / 写进 Redis 或 AICORE 的实际载荷上，不写空断言。</p>
 */
class ItemSubmitDefenseTest {

    private static final long ACCOUNT = 100001L;

    private static final String KEY = "idem-key-defense-";

    private WriteFixture fixture;

    @BeforeEach
    void setUp() {
        fixture = new WriteFixture();
    }

    @Test
    @DisplayName("请求体为 null → 1002，不触发归属解析、不落库")
    void nullBodyIsRejectedWith1002() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> fixture.submit().submit(ACCOUNT, KEY + "null-body", null),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(failure.getMessage()).contains("请求体为空");
        assertThat(fixture.items.rowCount()).isZero();
    }

    @Test
    @DisplayName("落库未生效（insert 返回 0）→ 5000，不把未生效说成成功")
    void insertRejectionIsReportedAsInternalError() {
        // FakeIdGenerator 首次返回 1：先占住 itemId=1，让 insert 走「已存在 → 0 行」。
        fixture.items.add(1L, "s_1", "农资", "已存在的商品", "1.00", "袋", "LISTED",
                "2026-01-01T00:00:00Z");

        ProdBusinessException failure = catchThrowableOfType(
                () -> fixture.submit().submit(ACCOUNT, KEY + "insert-zero", body("b_20260901001",
                        List.of(), List.of("oss/img-1.jpg"))),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.INTERNAL_ERROR);
        assertThat(failure.getMessage()).contains("上架落库未生效").contains("itemId=1");
        assertThat(fixture.items.rowCount()).isEqualTo(1);
        assertThat(fixture.items.row(1L).getName()).as("失败不得覆盖已存在的行").isEqualTo("已存在的商品");
    }

    @Test
    @DisplayName("AICORE provider 为 null（真的没注入）：跳过图片审核，受理成功")
    void nullAiProviderSkipsVisionReview() {
        ItemSubmitOutcome outcome = fixture.submitWith(null,
                        BeanProviders.present(StringRedisOps.class, fixture.redisOps))
                .submit(ACCOUNT, KEY + "null-ai", body("b_20260901001", List.of(),
                        List.of("oss/img-1.jpg")));

        assertThat(outcome.status()).isEqualTo("REVIEWING");
        assertThat(fixture.aiReview.submissions()).isZero();
        assertThat(fixture.redisOps.keys()).isEmpty();
        assertThat(fixture.items.rowCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("Redis provider 为 null（真的没注入）：图片审核照常提交，任务号不落键但受理成功")
    void nullRedisProviderKeepsAcceptance() {
        ItemSubmitOutcome outcome = fixture.submitWith(
                        BeanProviders.present(AiReviewPort.class, fixture.aiReview), null)
                .submit(ACCOUNT, KEY + "null-redis", body("b_20260901001", List.of(),
                        List.of("oss/img-1.jpg")));

        assertThat(outcome.status()).isEqualTo("REVIEWING");
        assertThat(fixture.aiReview.submissions()).isEqualTo(1);
        assertThat(fixture.redisOps.keys()).isEmpty();
        assertThat(fixture.items.rowCount()).isEqualTo(1);
    }

    @Test
    @DisplayName("任务号写 Redis 抛异常：只记 WARN，受理成功且 AI 结果不改写状态")
    void redisSetNxFailureDoesNotBlockAcceptance() {
        StringRedisOps failingRedis = mock(StringRedisOps.class);
        when(failingRedis.setNx(anyString(), anyString(), anyLong()))
                .thenThrow(new IllegalStateException("Redis 不可用（测试替身）"));

        ItemSubmitOutcome outcome = fixture.submitWith(
                        BeanProviders.present(AiReviewPort.class, fixture.aiReview),
                        BeanProviders.present(StringRedisOps.class, failingRedis))
                .submit(ACCOUNT, KEY + "redis-throws", body("b_20260901001", List.of(),
                        List.of("oss/img-1.jpg")));

        assertThat(outcome.status()).isEqualTo("REVIEWING");
        assertThat(fixture.aiReview.submissions()).isEqualTo(1);
        ItemEntity row = fixture.items.row(1L);
        assertThat(row.getStatus()).as("AI 只标记不决策（R-05/C8）").isEqualTo("REVIEWING");
    }

    @Test
    @DisplayName("图片键归一：null 与空白丢弃、只取前 9 张，bizType 固定 RAW_MATERIAL")
    void imageKeysAreFilteredAndTruncatedToNine() {
        List<String> images = new ArrayList<>();
        images.add(null);
        images.add("   ");
        for (int index = 1; index <= 10; index++) {
            images.add("oss/img-" + index + ".jpg");
        }

        fixture.submit().submit(ACCOUNT, KEY + "images", body("b_20260901001", List.of(), images));

        assertThat(fixture.aiReview.lastVisionSubmission()).isNotNull();
        assertThat(fixture.aiReview.lastVisionSubmission().imageKeys())
                .as("空元素剔除、超过 9 张截断")
                .containsExactly("oss/img-1.jpg", "oss/img-2.jpg", "oss/img-3.jpg",
                        "oss/img-4.jpg", "oss/img-5.jpg", "oss/img-6.jpg",
                        "oss/img-7.jpg", "oss/img-8.jpg", "oss/img-9.jpg");
        assertThat(fixture.aiReview.lastVisionSubmission().bizType())
                .isEqualTo(ItemSubmitFlow.AI_BIZ_TYPE)
                .isEqualTo("RAW_MATERIAL");
    }

    @Test
    @DisplayName("批号缺失/纯空白 → 1002（与格式非法同码，文案指出缺字段）")
    void missingOrBlankBatchIsRejectedWith1002() {
        for (String batchId : new String[] {null, "   "}) {
            ProdBusinessException failure = catchThrowableOfType(
                    () -> fixture.submit().submit(ACCOUNT, KEY + "batch-" + batchId,
                            body(batchId, List.of(), null)),
                    ProdBusinessException.class);

            assertThat(failure).isNotNull();
            assertThat(failure.code()).as("batchId=%s", batchId).isEqualTo(ErrorCode.PARAM_FORMAT);
            assertThat(failure.getMessage()).contains("缺少批号 batchId");
        }
        assertThat(fixture.items.rowCount()).isZero();
    }

    @Test
    @DisplayName("reportKeys.expiredAt 四种合法写法（缺失/空白/带偏移/纯日期）都放行并按 JSON 落库")
    void acceptedExpiredAtFormsAreStoredAsJson() {
        List<Object> reports = List.of(
                "oss/report-plain.pdf",
                Map.of("key", "oss/report-no-expiry.pdf"),
                Map.of("key", "oss/report-blank.pdf", "expiredAt", "   "),
                Map.of("key", "oss/report-offset.pdf", "expiredAt", "2099-01-01T00:00:00+08:00"),
                Map.of("key", "oss/report-date.pdf", "expiredAt", "2099-01-01"));

        ItemSubmitOutcome outcome = fixture.submit().submit(ACCOUNT, KEY + "reports",
                body("b_20260901001", reports, null));

        assertThat(outcome.status()).isEqualTo("REVIEWING");
        assertThat(fixture.items.row(1L).getReportKeys())
                .contains("oss/report-plain.pdf")
                .contains("report-offset.pdf")
                .contains("report-date.pdf");
    }

    @Test
    @DisplayName("expiredAt 无法解析 → 1002（不静默当成未声明有效期）且不落库")
    void unparseableExpiredAtIsRejectedWith1002() {
        ProdBusinessException failure = catchThrowableOfType(
                () -> fixture.submit().submit(ACCOUNT, KEY + "bad-expiry",
                        body("b_20260901001",
                                List.<Object>of(Map.of("key", "oss/report.pdf", "expiredAt", "不是时间")),
                                null)),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
        assertThat(failure.getMessage()).contains("expiredAt 无法解析");
        assertThat(fixture.items.rowCount()).isZero();
    }

    @Test
    @DisplayName("JSON 列含不可序列化元素（Instant 未注册 JavaTimeModule）→ 5000，不静默落 NULL")
    void jsonSerializationFailureIsReportedAsInternalError() {
        List<Object> reports = List.<Object>of(
                Map.of("key", "oss/report.pdf", "expiredAt", Instant.parse("2099-01-01T00:00:00Z")));

        ProdBusinessException failure = catchThrowableOfType(
                () -> fixture.submit().submit(ACCOUNT, KEY + "json-fail",
                        body("b_20260901001", reports, null)),
                ProdBusinessException.class);

        assertThat(failure).isNotNull();
        assertThat(failure.code()).isEqualTo(ErrorCode.INTERNAL_ERROR);
        assertThat(failure.getMessage()).contains("JSON 列序列化失败");
        assertThat(fixture.items.rowCount()).isZero();
    }

    @Test
    @DisplayName("必填/可选字段边界：category 缺失、price 纯空白、spec 超 100、unit 超 20 → 1002")
    void textAndPriceLimitsAreRejectedWith1002() {
        List<ItemCreateBody> illegal = List.of(
                new ItemCreateBody("s_1", null, "b_20260901001", null,
                        "小麦种子", null, "128.00", "袋", null),
                new ItemCreateBody("s_1", "农资", "b_20260901001", null,
                        "小麦种子", null, "   ", "袋", null),
                new ItemCreateBody("s_1", "农资", "b_20260901001", null,
                        "小麦种子", "规".repeat(101), "128.00", "袋", null),
                new ItemCreateBody("s_1", "农资", "b_20260901001", null,
                        "小麦种子", null, "128.00", "袋".repeat(21), null));

        int index = 0;
        for (ItemCreateBody body : illegal) {
            ProdBusinessException failure = catchThrowableOfType(
                    () -> fixture.submit().submit(ACCOUNT, KEY + "limits-" + index, body),
                    ProdBusinessException.class);
            assertThat(failure).as("第 %d 个边界请求体应被 1002 拦截", index).isNotNull();
            assertThat(failure.code()).isEqualTo(ErrorCode.PARAM_FORMAT);
        }
        assertThat(fixture.items.rowCount()).isZero();
    }

    /** 构造请求体：reportKeys / imageKeys 可空，其余字段取合法值。 */
    private static ItemCreateBody body(String batchId, List<Object> reportKeys, List<String> imageKeys) {
        return new ItemCreateBody("s_1", "农资", batchId, reportKeys,
                "小麦种子", "50kg/袋", "128.00", "袋", imageKeys);
    }
}