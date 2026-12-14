package com.msz.prod.support;

import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.seckill.SeckillActivityQuery;
import com.msz.prod.application.seckill.SeckillClock;
import com.msz.prod.application.seckill.SeckillOrderFlow;
import com.msz.prod.application.seckill.SeckillStatusCalibrationTask;
import com.msz.prod.application.seckill.SeckillStockGate;
import com.msz.prod.application.seckill.SeckillVoucherStore;
import com.msz.prod.application.support.CredSubjectResolver;
import com.msz.prod.application.support.ResolvingCreditReadPort;
import com.msz.prod.controller.GlobalExceptionHandler;
import com.msz.prod.controller.SeckillController;
import org.apache.ibatis.session.SqlSessionFactory;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

/**
 * 组 11（秒杀）的统一测试装配：{@link FakeSeckillActivityMapper} + {@link FakeSeckillSkuMapper} +
 * {@link FakeItemMapper} + {@link FakeCreditReadPort} + {@link FakeSeckillRedisOps} + 假时钟。
 *
 * <p><b>不连真库、不连真 Redis</b>：会话工厂由 {@link FakeSessionFactory#ofSeckill} 提供，
 * Redis 用按脚本意图实现的 {@link FakeSeckillRedisOps}，时刻由 {@link FakeSeckillClock} 钉死——
 * 开抢/结束边界、TTL 与 60s 校准都不用 sleep。</p>
 *
 * <p><b>标准场景</b>（{@link #seedOngoingActivity()}）：活动 {@code act_1} 关联 {@code item_9001}、
 * 秒杀价 {@code 99.00}、限购 {@code 2}、{@code 00:00~02:00} 进行中，库存 {@code stock=100/sold=10}，
 * 供应商 {@code s_1} 信用分 {@code 92}；当前时刻 {@code 00:30}。</p>
 */
public final class SeckillFixture {

    /** 标准场景的商品主键（DB 内 {@code long}）。 */
    public static final long ITEM_ID = 9001L;

    /** 标准场景的活动编号。 */
    public static final String ACT_ID = "act_1";

    /** 标准场景的商品号（契约形态）。 */
    public static final String ITEM_TEXT = "item_9001";

    /** 标准场景的库存行主键。 */
    public static final long SKU_ID = 11001L;

    /** 标准时刻：活动进行中（{@code 00:00 ≤ now < 02:00}）。 */
    public static final String NOW_ONGOING = "2026-11-11T00:30:00Z";

    /** 标准场景开始时间。 */
    public static final String START_AT = "2026-11-11T00:00:00Z";

    /** 标准场景结束时间。 */
    public static final String END_AT = "2026-11-11T02:00:00Z";

    /** 商品目录假件。 */
    public final FakeItemMapper items = new FakeItemMapper();

    /** 秒杀活动假件。 */
    public final FakeSeckillActivityMapper activities = new FakeSeckillActivityMapper();

    /** 秒杀活动库存假件。 */
    public final FakeSeckillSkuMapper skus = new FakeSeckillSkuMapper();

    /** CRED 只读假件（商品卡 {@code creditScore}）。 */
    public final FakeCreditReadPort credit = new FakeCreditReadPort();

    /**
     * 「权威映射已定档」的端口替身：<b>只给「信用分字段/排序/派生」这类与解析点无关的规则用</b>，
     * <b>不代表生产链路</b>。
     *
     * <p>秒杀列表与详情是 spec 点名的六个调用面之一，生产注入的是带 {@code CredSubjectResolver}
     * 装饰器的端口。{@code P-66} 定档前 {@code s_} 号一律解析不出 → 分数恒 0，故「商品卡带 92 分」
     * 这类断言只能在端口级替身上成立。理由与 {@code ReadFixture} 同名成员一致。</p>
     */
    public final FakeCreditReadPort creditAssumingAuthorityResolved = new FakeCreditReadPort();

    /** 供应商绑定假件（解析点读它判断「本域有无 ACTIVE 绑定」）。 */
    public final FakeSupplierBindingMapper bindings = new FakeSupplierBindingMapper();

    /** Redis 假件（预热 / 闸门 / 凭证）。 */
    public final FakeSeckillRedisOps redis = new FakeSeckillRedisOps();

    /** 可拨动的时钟（缺省 {@link #NOW_ONGOING}）。 */
    public final FakeSeckillClock clock = new FakeSeckillClock(NOW_ONGOING);

    /** 发号替身（凭证 {@code skv_} + 全局号）。 */
    public final FakeIdGenerator idGenerator = new FakeIdGenerator();

    private final SqlSessionFactory sessionFactory =
            FakeSessionFactory.ofSeckill(items, activities, skus, bindings);

    /**
     * 生产装配的信用端口（带主体号解析装饰器，与 {@code OutboundClientConfiguration} 同构）。
     *
     * <p>秒杀商品卡的 {@code creditScore} 走这条链路才是真实行为（{@code P-66} 定档前恒 0）。</p>
     */
    public final CreditReadPort resolvingCredit =
            new ResolvingCreditReadPort(credit, new CredSubjectResolver(sessionFactory));

    /** 预置标准场景（商品 + 进行中活动 + 库存 100/已售 10 + 供应商信用分）。 */
    public SeckillFixture seedOngoingActivity() {
        items.add(ITEM_ID, "s_1", "农资", "小麦种子", "128.00", "袋", "LISTED",
                "2026-11-01T10:00:00Z");
        creditAssumingAuthorityResolved.withProfile("s_1", 92.0d);
        credit.withProfile("s_1", 92.0d);
        activities.add(ACT_ID, ITEM_TEXT, "99.00", 2, "ONGOING", START_AT, END_AT);
        skus.add(SKU_ID, ACT_ID, "", 100, 10);
        return this;
    }

    /** 库存预热键。 */
    public String stockKey() {
        return com.msz.prod.application.seckill.SeckillRedisKeys.stockKey(ACT_ID, "");
    }

    /** 一人一单键（标准场景活动 {@link #ACT_ID}）。 */
    public String userKey(long accountId) {
        return userKey(ACT_ID, accountId);
    }

    /** 一人一单键（按指定活动，供查询用例断言「别的活动已抢件数互不串键」）。 */
    public String userKey(String actId, long accountId) {
        return com.msz.prod.application.seckill.SeckillRedisKeys.userKey(actId, accountId);
    }

    /** Redis 闸门。 */
    public SeckillStockGate gate() {
        return new SeckillStockGate(redis);
    }

    /** 凭证写入。 */
    public SeckillVoucherStore voucherStore() {
        return new SeckillVoucherStore(redis);
    }

    /** 会场查询用例（<b>生产装配</b>：带主体号解析装饰器 → {@code P-66} 定档前信用分恒 0）。 */
    public SeckillActivityQuery query() {
        return new SeckillActivityQuery(sessionFactory, resolvingCredit, gate(), clock);
    }

    /**
     * 会场查询用例（<b>端口级</b>：假设权威映射已定档，{@link #creditAssumingAuthorityResolved}）。
     *
     * <p>只用于验证「商品卡分数透出 / 排序 / 派生」这些<b>规则</b>；断言「无信用分降级」的用例
     * 必须用 {@link #query()}。</p>
     */
    public SeckillActivityQuery queryAssumingCredit() {
        return new SeckillActivityQuery(sessionFactory, creditAssumingAuthorityResolved, gate(), clock);
    }

    /** 秒杀下单用例。 */
    public SeckillOrderFlow orderFlow() {
        return new SeckillOrderFlow(sessionFactory, gate(), voucherStore(), clock, idGenerator);
    }

    /** 60s 校准任务。 */
    public SeckillStatusCalibrationTask calibration() {
        return new SeckillStatusCalibrationTask(sessionFactory, clock);
    }

    /** 供构造顺序敏感的用例使用（例如断言「先校准再查询」）。 */
    public SeckillClock clock() {
        return clock;
    }

    /**
     * 6 表共享的会话工厂替身（{@link FakeSessionFactory#ofSeckill}）。
     *
     * <p>暴露它是为了让「闸门替身 / 特殊时刻」用例用同一套内存账本自建
     * {@link SeckillOrderFlow}，而不是复制一份假件接线。</p>
     */
    public SqlSessionFactory sessionFactory() {
        return sessionFactory;
    }

    /** 走真实 DispatcherServlet 的 MockMvc（含统一错误出口；<b>生产装配</b>）。 */
    public MockMvc mvc() {
        return mvcFor(query());
    }

    /** 走真实 DispatcherServlet 的 MockMvc（<b>端口级</b>装配，假设权威映射已定档）。 */
    public MockMvc mvcAssumingCredit() {
        return mvcFor(queryAssumingCredit());
    }

    private MockMvc mvcFor(SeckillActivityQuery query) {
        return MockMvcBuilders.standaloneSetup(new SeckillController(query, orderFlow()))
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();
    }
}