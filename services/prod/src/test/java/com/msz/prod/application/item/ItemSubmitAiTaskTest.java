package com.msz.prod.application.item;

import static org.assertj.core.api.Assertions.assertThat;

import com.msz.common.api.ErrorCode;
import com.msz.prod.application.port.AiReviewPort;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.pojo.bo.ItemSubmitOutcome;
import com.msz.prod.pojo.dto.ItemCreateBody;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.support.BeanProviders;
import com.msz.prod.support.WriteFixture;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * 收口修复验收：{@code POST /prod/items} 受理后的 AICORE 图片审核任务号写入。
 *
 * <p>断言三件事：</p>
 * <ol>
 *   <li>拿得到 {@link AiReviewPort} 且图片键非空 → 任务号写入
 *       {@code prod:aicore:task:{itemId}}（TTL 24h）；</li>
 *   <li>无端口 / 无图片键 → 不提交、不写键，受理照常成功；</li>
 *   <li>AI 提交异常 → <b>不阻断上架受理</b>，且商品状态仍停在 {@code REVIEWING}
 *       （R-05/C8：AI 只标记不决策，任务号不参与状态判定）。</li>
 * </ol>
 */
class ItemSubmitAiTaskTest {

    private static final long ACCOUNT = 100001L;

    private static final String KEY = "idem-key-ai-1";

    private WriteFixture fixture;

    @BeforeEach
    void setUp() {
        fixture = new WriteFixture();
    }

    @Test
    @DisplayName("受理后写 prod:aicore:task:item_1 = taskId，TTL 24h，商品仍 REVIEWING")
    void acceptedItemWritesAiTaskKey() {
        ItemSubmitOutcome outcome = fixture.submit().submit(ACCOUNT, KEY, body(List.of("oss/img-1.jpg")));

        assertThat(outcome.itemId()).isEqualTo("item_1");
        assertThat(fixture.aiReview.submissions()).as("一次上架提交一次图片审核").isEqualTo(1);

        String taskKey = ItemSubmitFlow.AI_TASK_KEY_PREFIX + outcome.itemId();
        assertThat(taskKey).isEqualTo("prod:aicore:task:item_1");
        assertThat(fixture.redisOps.get(taskKey)).isEqualTo("task-vision-1");
        assertThat(fixture.redisOps.ttlOf(taskKey)).as("TTL 24h").isEqualTo(86_400L);

        ItemEntity row = fixture.items.row(1L);
        assertThat(row.getStatus()).as("AI 结果不得改写 item.status（R-05/C8）").isEqualTo("REVIEWING");
    }

    @Test
    @DisplayName("图片键为空：不提交审核、不写任务号键，受理照常成功")
    void emptyImagesSkipVisionReview() {
        ItemSubmitOutcome outcome = fixture.submit().submit(ACCOUNT, KEY, body(List.of()));

        assertThat(outcome.status()).isEqualTo("REVIEWING");
        assertThat(fixture.aiReview.submissions()).isZero();
        assertThat(fixture.redisOps.keys()).isEmpty();
        assertThat(fixture.items.row(1L).getStatus()).isEqualTo("REVIEWING");
    }

    @Test
    @DisplayName("未装配 AICORE 端口（stub / 未配置）：跳过提交，不阻断上架受理")
    void missingAiPortSkipsReview() {
        ItemSubmitOutcome outcome = fixture.submitWithoutOptionalDependencies()
                .submit(ACCOUNT, KEY, body(List.of("oss/img-1.jpg")));

        assertThat(outcome.status()).isEqualTo("REVIEWING");
        assertThat(fixture.items.rowCount()).isEqualTo(1);
        assertThat(fixture.aiReview.submissions()).isZero();
        assertThat(fixture.redisOps.keys()).isEmpty();
    }

    @Test
    @DisplayName("AICORE 通道异常：记 WARN 继续，受理成功且不写任务号")
    void aiFailureDoesNotBlockAcceptance() {
        fixture.aiReview.failingWith(new ReadFailureException(ErrorCode.AI_API_FAILED, "AICORE 通道失败 502"));

        ItemSubmitOutcome outcome = fixture.submit().submit(ACCOUNT, KEY, body(List.of("oss/img-1.jpg")));

        assertThat(outcome.status()).as("AI 异常不阻断上架受理").isEqualTo("REVIEWING");
        assertThat(fixture.items.rowCount()).isEqualTo(1);
        assertThat(fixture.aiReview.submissions()).isZero();
        assertThat(fixture.redisOps.keys()).isEmpty();
        assertThat(fixture.items.row(1L).getStatus())
                .as("AI 异常更不得改写状态：仍是 REVIEWING").isEqualTo("REVIEWING");
    }

    @Test
    @DisplayName("只有端口没有 Redis：任务号不落键但受理成功（不阻断）")
    void missingRedisKeepsAcceptance() {
        ItemSubmitOutcome outcome = fixture.submitWith(
                        BeanProviders.present(AiReviewPort.class, fixture.aiReview),
                        BeanProviders.absent(com.msz.common.redis.StringRedisOps.class))
                .submit(ACCOUNT, KEY, body(List.of("oss/img-1.jpg")));

        assertThat(outcome.status()).isEqualTo("REVIEWING");
        assertThat(fixture.aiReview.submissions()).isEqualTo(1);
        assertThat(fixture.redisOps.keys()).isEmpty();
    }

    @Test
    @DisplayName("幂等重放不重复提交审核（首次执行段外无副作用）")
    void replayDoesNotResubmitReview() {
        fixture.submit().submit(ACCOUNT, KEY, body(List.of("oss/img-1.jpg")));
        ItemSubmitOutcome replay = fixture.submit().submit(ACCOUNT, KEY, body(List.of("oss/img-1.jpg")));

        assertThat(replay.itemId()).isEqualTo("item_1");
        assertThat(fixture.items.rowCount()).isEqualTo(1);
        assertThat(fixture.aiReview.submissions()).as("重放不新增审核任务").isEqualTo(1);
    }

    private static ItemCreateBody body(List<String> imageKeys) {
        return new ItemCreateBody("s_1", "农资", "b_20260901001",
                List.of(), "小麦种子", "50kg/袋", "128.00", "袋", imageKeys);
    }
}