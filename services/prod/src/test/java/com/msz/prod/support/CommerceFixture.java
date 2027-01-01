package com.msz.prod.support;

import com.msz.common.idempotency.IdempotencyExecutor;
import com.msz.prod.application.favorite.FavoriteFlow;
import com.msz.prod.application.favorite.FavoriteListQuery;
import com.msz.prod.application.inquiry.InquiryFlow;
import com.msz.prod.application.inquiry.InquiryInboxQuery;
import com.msz.prod.application.item.ItemDetailQuery;
import com.msz.prod.application.item.ItemSubmitFlow;
import com.msz.prod.application.item.MyItemQuery;
import com.msz.prod.application.market.MarketSearchQuery;
import com.msz.prod.application.review.ItemDelistFlow;
import com.msz.prod.application.review.ItemReviewFlow;
import com.msz.prod.application.review.ItemReviewTaskQuery;
import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.controller.FavoriteController;
import com.msz.prod.controller.GlobalExceptionHandler;
import com.msz.prod.controller.InquiryController;
import com.msz.prod.controller.ItemController;
import com.msz.prod.controller.ItemReadController;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 组 8 的统一测试装配：{@link FakeItemMapper} + {@link FakeSupplierBindingMapper} +
 * {@link FakeFavoriteMapper} + {@link FakeInquiryMapper} + 发号/留痕/幂等/CRED 假件，
 * 一次性构造收藏、询价、商品读写用例与 {@link MockMvc}。
 *
 * <p><b>不连真库、不连 Redis</b>：会话工厂由 {@link FakeSessionFactory} 提供（与生产路径
 * {@code session.getMapper(...)} 同形），月表由 {@link FakeFavoriteMapper} 按 {@code createdAt}
 * 的 UTC 月份模拟。</p>
 *
 * <p>账户约定（与 {@link WriteFixture} 同口径并补充 {@code 100005}）：{@code 100001 → s_1}、
 * {@code 100002 → s_2}、{@code 100005 → s_5}（均 {@code ACTIVE}），{@code 100004 → s_4}
 * （{@code DISABLED}，视为未绑定），{@code 100003} 未登记。</p>
 */
public final class CommerceFixture {

    /** 商品目录假件。 */
    public final FakeItemMapper items = new FakeItemMapper();

    /** 供应商绑定假件。 */
    public final FakeSupplierBindingMapper bindings = new FakeSupplierBindingMapper();

    /** 收藏月表假件。 */
    public final FakeFavoriteMapper favorites = new FakeFavoriteMapper();

    /** 询价单表假件。 */
    public final FakeInquiryMapper inquiries = new FakeInquiryMapper();

    /** 发号替身（记录 bizTag，按调用顺序返回 1、2、3…）。 */
    public final FakeIdGenerator idGenerator = new FakeIdGenerator();

    /** 留痕端口假件。 */
    public final FakeEvidencePort evidence = new FakeEvidencePort();

    /** 幂等 Store 假件。 */
    public final FakeIdempotencyStore idempotencyStore = new FakeIdempotencyStore();

    /** CRED 只读端口假件（构造读控制器需要，收藏/询价不用）。 */
    public final FakeCreditReadPort credit = new FakeCreditReadPort();

    private final SqlSessionFactory sessionFactory =
            FakeSessionFactory.of(items, bindings, favorites, inquiries);

    private final SupplierBindingResolver resolver = new SupplierBindingResolver(sessionFactory);

    private final IdempotencyExecutor executor =
            new IdempotencyExecutor(idempotencyStore, IdempotencyExecutor.DEFAULT_TTL_SECONDS);

    /** 预置绑定（种子/运维登记口径）。 */
    public CommerceFixture() {
        bindings.bind(100001L, "s_1", "ACTIVE")
                .bind(100002L, "s_2", "ACTIVE")
                .bind(100005L, "s_5", "ACTIVE")
                .bind(100004L, "s_4", "DISABLED");
    }

    /** 上架受理用例（无 AICORE 端口 / 无 Redis 时按「跳过图片审核」装配）。 */
    public ItemSubmitFlow submit() {
        return new ItemSubmitFlow(sessionFactory, resolver, idGenerator, executor,
                BeanProviders.absent(com.msz.prod.application.port.AiReviewPort.class),
                BeanProviders.absent(com.msz.common.redis.StringRedisOps.class));
    }

    /** 审核动作用例。 */
    public ItemReviewFlow review() {
        return new ItemReviewFlow(sessionFactory, resolver, evidence);
    }

    /** 主动下架用例。 */
    public ItemDelistFlow delist() {
        return new ItemDelistFlow(sessionFactory, resolver, evidence);
    }

    /** 我的商品用例。 */
    public MyItemQuery myItemQuery() {
        return new MyItemQuery(sessionFactory, resolver);
    }

    /** 收藏受理用例。 */
    public FavoriteFlow favoriteFlow() {
        return new FavoriteFlow(sessionFactory, idGenerator);
    }

    /** 我的收藏列表用例。 */
    public FavoriteListQuery favoriteListQuery() {
        return new FavoriteListQuery(sessionFactory);
    }

    /** 询价创建用例。 */
    public InquiryFlow inquiryFlow() {
        return new InquiryFlow(sessionFactory, idGenerator);
    }

    /** 供应商收件箱用例。 */
    public InquiryInboxQuery inquiryInboxQuery() {
        return new InquiryInboxQuery(sessionFactory, resolver);
    }

    /** 四类控制器 + 统一错误出口的 {@link MockMvc}（HTTP 契约/越权断言用）。 */
    public MockMvc mockMvc() {
        return MockMvcBuilders.standaloneSetup(
                        new ItemController(submit(), review(), delist()),
                        new ItemReadController(
                                new MarketSearchQuery(sessionFactory, credit),
                                myItemQuery(),
                                new ItemDetailQuery(sessionFactory, credit),
                                new ItemReviewTaskQuery(sessionFactory, resolver)),
                        new FavoriteController(favoriteFlow(), favoriteListQuery()),
                        new InquiryController(inquiryFlow(), inquiryInboxQuery()))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }
}
