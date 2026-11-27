package com.msz.prod.support;

import com.msz.common.idempotency.IdempotencyExecutor;
import com.msz.common.redis.StringRedisOps;
import com.msz.prod.application.item.ItemSubmitFlow;
import com.msz.prod.application.port.AiReviewPort;
import com.msz.prod.application.review.ItemDelistFlow;
import com.msz.prod.application.review.ItemReviewFlow;
import com.msz.prod.application.support.SupplierBindingResolver;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.beans.factory.ObjectProvider;

/**
 * 组 7 写接口测试的统一装配：{@link FakeItemMapper} + {@link FakeSupplierBindingMapper} +
 * {@link FakeEvidencePort} + {@link FakeIdempotencyStore}，一次性构造三个写用例。
 *
 * <p><b>不连真库、不连 Redis</b>：会话工厂由 {@link FakeSessionFactory} 提供（与生产路径
 * {@code session.getMapper(...)} 同形），发号用递增替身，幂等用内存 Store，留痕用内存端口。</p>
 *
 * <p>账户约定：{@code 100001 → s_1}、{@code 100002 → s_2}（均 {@code ACTIVE}），
 * {@code 100003} 未登记；{@code 100004} 绑定已 {@code DISABLED}。</p>
 */
public final class WriteFixture {

    /** 商品目录假件（内存行，写方法按条件更新语义生效）。 */
    public final FakeItemMapper items = new FakeItemMapper();

    /** 供应商绑定假件。 */
    public final FakeSupplierBindingMapper bindings = new FakeSupplierBindingMapper();

    /** 留痕端口假件。 */
    public final FakeEvidencePort evidence = new FakeEvidencePort();

    /** 幂等 Store 假件。 */
    public final FakeIdempotencyStore idempotencyStore = new FakeIdempotencyStore();

    /** 发号替身（记录 bizTag，按调用顺序返回 1、2、3…）。 */
    public final FakeIdGenerator idGenerator = new FakeIdGenerator();

    /** AICORE 假件（上架受理后的图片审核提交；读接口用 {@link ReadFixture#assertAiUntouched()} 反向断言）。 */
    public final FakeAiReviewPort aiReview = new FakeAiReviewPort();

    /** Redis 假件（{@code prod:aicore:task:{itemId}} 任务号写入的观测点）。 */
    public final FakeStringRedisOps redisOps = new FakeStringRedisOps();

    private final SqlSessionFactory sessionFactory = FakeSessionFactory.of(items, bindings);

    private final SupplierBindingResolver resolver = new SupplierBindingResolver(sessionFactory);

    private final IdempotencyExecutor executor =
            new IdempotencyExecutor(idempotencyStore, IdempotencyExecutor.DEFAULT_TTL_SECONDS);

    /** 预置绑定：账户 100001 → s_1、100002 → s_2、100004 → s_4（DISABLED）。 */
    public WriteFixture() {
        bindings.bind(100001L, "s_1", "ACTIVE")
                .bind(100002L, "s_2", "ACTIVE")
                .bind(100004L, "s_4", "DISABLED");
    }

    /** 上架受理用例（装配 AICORE 端口 + Redis，用于断言 {@code prod:aicore:task:{itemId}} 写入）。 */
    public ItemSubmitFlow submit() {
        return submitWith(BeanProviders.present(AiReviewPort.class, aiReview),
                BeanProviders.present(StringRedisOps.class, redisOps));
    }

    /** 上架受理用例（无 AICORE 端口 / 无 Redis：图片审核整体跳过，受理照常成功）。 */
    public ItemSubmitFlow submitWithoutOptionalDependencies() {
        return submitWith(BeanProviders.absent(AiReviewPort.class),
                BeanProviders.absent(StringRedisOps.class));
    }

    /** 上架受理用例（任选装配，供「只有端口 / 只有 Redis」等组合断言）。 */
    public ItemSubmitFlow submitWith(ObjectProvider<AiReviewPort> aiReviewPorts,
                                     ObjectProvider<StringRedisOps> redisOpsProvider) {
        return new ItemSubmitFlow(sessionFactory, resolver, idGenerator, executor,
                aiReviewPorts, redisOpsProvider);
    }

    /** 审核动作用例（留痕端口为内存假件）。 */
    public ItemReviewFlow review() {
        return new ItemReviewFlow(sessionFactory, resolver, evidence);
    }

    /** 主动下架用例（留痕端口为内存假件）。 */
    public ItemDelistFlow delist() {
        return new ItemDelistFlow(sessionFactory, resolver, evidence);
    }
}