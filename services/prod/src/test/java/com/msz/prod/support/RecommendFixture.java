package com.msz.prod.support;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.recommend.RecommendQuery;
import com.msz.prod.application.recommend.RecommendSnapshotBuilder;
import com.msz.prod.application.recommend.RecommendSnapshotStore;
import com.msz.prod.application.recommend.RecommendSnapshotTask;
import com.msz.prod.controller.RecommendController;
import java.time.LocalDate;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * 今日推荐用例的统一装配：{@link FakeItemMapper} + {@link FakeCreditReadPort} +
 * {@link RecordingStringRedisOps} + {@link MutableRecommendClock}。
 *
 * <p><b>不连真库、不连真 Redis、不走真实 CRED</b>：会话工厂由 {@link FakeSessionFactory} 提供，
 * 信用分由组 5 端口的假件 {@link FakeCreditReadPort} 提供（不依赖任务 10.1 的真实客户端），
 * Redis 由内存替身提供（带调用记录，便于断言「只读一个版本」「不删旧键」）。</p>
 */
public final class RecommendFixture {

    /** 商品目录假件（内存行）。 */
    public final FakeItemMapper items = new FakeItemMapper();

    /** CRED 只读假件（组 5 端口的测试实现）。 */
    public final FakeCreditReadPort credit = new FakeCreditReadPort();

    /** Redis 六原语的内存替身（记录读写调用）。 */
    public final RecordingStringRedisOps redis = new RecordingStringRedisOps();

    /** 可拨动的「今天」。 */
    public final MutableRecommendClock clock = new MutableRecommendClock(LocalDate.of(2026, 11, 26));

    private final SqlSessionFactory sessionFactory =
            FakeSessionFactory.of(items, new FakeSupplierBindingMapper());

    private final ObjectMapper json = new ObjectMapper();

    /**
     * 推荐快照存储（生产同一实现，只是 Redis 与 ObjectMapper 换替身）。
     *
     * @return 快照读写
     */
    public RecommendSnapshotStore store() {
        return new RecommendSnapshotStore(redis, json);
    }

    /** 快照生成器（用 {@link #credit} 假件）。 */
    public RecommendSnapshotBuilder builder() {
        return new RecommendSnapshotBuilder(sessionFactory, credit);
    }

    /**
     * 用指定端口构造生成器（模拟 CRED 超时 / 异常）。
     *
     * @param port 信用只读端口替身
     * @return 快照生成器
     */
    public RecommendSnapshotBuilder builderWith(CreditReadPort port) {
        return new RecommendSnapshotBuilder(sessionFactory, port);
    }

    /** 定时任务（直接调用 {@code generateFor}，不等 02:00）。 */
    public RecommendSnapshotTask task() {
        return new RecommendSnapshotTask(clock, builder(), store());
    }

    /** 读路径用例。 */
    public RecommendQuery query() {
        return new RecommendQuery(store(), builder(), clock);
    }

    /** 读路径控制器（MockMvc standalone 用）。 */
    public RecommendController controller() {
        return new RecommendController(query());
    }

    /** 会话工厂（构造自定义生成器 / 读用例时复用）。 */
    public SqlSessionFactory sessionFactory() {
        return sessionFactory;
    }

    /** 快照 JSON 编解码器（与生产同款默认配置）。 */
    public ObjectMapper json() {
        return json;
    }

    /** 快照键（按生成日）。 */
    public static String keyOf(LocalDate day) {
        return RecommendSnapshotStore.keyOf(RecommendSnapshotStore.versionOf(day));
    }
}