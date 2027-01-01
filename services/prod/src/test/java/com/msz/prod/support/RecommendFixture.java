package com.msz.prod.support;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.recommend.RecommendQuery;
import com.msz.prod.application.recommend.RecommendSnapshotBuilder;
import com.msz.prod.application.recommend.RecommendSnapshotStore;
import com.msz.prod.application.recommend.RecommendSnapshotTask;
import com.msz.prod.application.support.CredSubjectResolver;
import com.msz.prod.application.support.ResolvingCreditReadPort;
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
 *
 * <p><b>两套装配，不得互相替代</b>（与 {@link ReadFixture} 同风格，design D3）：</p>
 * <ol>
 *   <li><b>生产链路</b>（{@link #builder()} / {@link #task()} / {@link #query()} /
 *       {@link #controller()}）：注入 {@link #resolvingCredit}，即带主体号解析装饰器的端口
 *       ——与 {@code OutboundClientConfiguration#creditReadPort} 的装配同构。凡断言「无信用分降级」
 *       （候选为空 / 不发 CRED 请求）的用例必须走这一套；</li>
 *   <li><b>端口级</b>（{@link #builderAssumingCredit()} / {@link #taskAssumingCredit()} /
 *       {@link #queryAssumingCredit()} / {@link #controllerAssumingCredit()}）：注入裸
 *       {@link #credit}，<b>假设</b>「解析点总能给出主体号」，只用于验证排序 / 过滤 / 形状
 *       等<b>规则本身</b>。名字里的 {@code AssumingCredit} 就是「这不是生产链路」的标记。</li>
 * </ol>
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

    /** 供应商绑定假件（P-66 方案②：{@code cred_subject_id} 权威映射由登记方写入）。 */
    public final FakeSupplierBindingMapper bindings = new FakeSupplierBindingMapper();

    private final SqlSessionFactory sessionFactory =
            FakeSessionFactory.of(items, bindings);

    private final ObjectMapper json = new ObjectMapper();

    /**
     * 推荐链路实际使用的 CRED 只读端口（<b>已带主体号解析装饰器</b>，与生产装配同构，design D3）。
     *
     * <p><b>为什么推荐链路也要包装饰器</b>：{@code RecommendSnapshotBuilder} 与其它六个调用面
     * 一样是按 {@link CreditReadPort} 注入的，生产里它拿到的是
     * {@code new ResolvingCreditReadPort(CredClient, CredSubjectResolver)}；若测试直接注入裸
     * {@link FakeCreditReadPort}，测的就是一条<b>生产不存在的链路</b>——把 {@code s_1} 当 CRED
     * 主体号直接查表拿到 92 分，而真实链路上 {@code s_1} 根本没有权威主体号（P-66 取证结论），
     * 快照里那些 {@code creditScore=92/70} 全是假绿。</p>
     *
     * <p>故本字段是 {@link #builder()} / {@link #task()} / {@link #query()} /
     * {@link #controller()} 实际注入的端口：供应商号先经 {@link CredSubjectResolver} 解析，
     * 解析不出即按「无信用分」降级（不入候选、不发 CRED 请求）。</p>
     *
     * <p><b>声明位置</b>：必须写在 {@link #sessionFactory} 之后——Java 禁止字段初始化表达式
     * 前向引用实例字段（{@code illegal forward reference}）。</p>
     */
    public final CreditReadPort resolvingCredit =
            new ResolvingCreditReadPort(credit, new CredSubjectResolver(sessionFactory));

    /**
     * 推荐快照存储（生产同一实现，只是 Redis 与 ObjectMapper 换替身）。
     *
     * @return 快照读写
     */
    public RecommendSnapshotStore store() {
        return new RecommendSnapshotStore(redis, json);
    }

    /**
     * 快照生成器（<b>生产装配</b>：带主体号解析的 {@link #resolvingCredit}）。
     *
     * <p>{@code s_} 前缀供应商号在 P-66 定档前一律解析不出主体号，故本生成器产出的快照
     * <b>不含任何候选行</b>——这正是「无信用分不入选」的落地面。要断言排序/分数本身，
     * 请用 {@link #builderAssumingCredit()}。</p>
     *
     * @return 快照生成器（与生产同构）
     */
    public RecommendSnapshotBuilder builder() {
        return new RecommendSnapshotBuilder(sessionFactory, resolvingCredit);
    }

    /**
     * 快照生成器（<b>端口级</b>：假设权威映射已定档，直接注入裸 {@link #credit}）。
     *
     * <p><b>名字即警告</b>：{@code AssumingCredit} 表示「假设解析点已能给出主体号」，只用于验证
     * 「信用分降序排序 / 同分按 itemId 稳定 / 只收 LISTED」这些<b>规则本身</b>——规则必须被锁住，
     * 否则规则写错只能等 P-66 定档后才暴露。</p>
     *
     * <p><b>MUST NOT 用它断言「无信用分降级」</b>：那等于把要证明的事预设成假的。降级口径必须用
     * {@link #builder()}（生产链路）。</p>
     *
     * @return 快照生成器（端口级替身，不代表生产链路）
     */
    public RecommendSnapshotBuilder builderAssumingCredit() {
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

    /** 定时任务（生产装配：带解析的端口，直接调用 {@code generateFor}，不等 02:00）。 */
    public RecommendSnapshotTask task() {
        return new RecommendSnapshotTask(clock, builder(), store());
    }

    /**
     * 定时任务（<b>端口级</b>：假设权威映射已定档，{@link #builderAssumingCredit()}）。
     *
     * <p>只用于验证「生成什么内容 / 键 / TTL」等规则；断言「无信用分降级」的用例必须用
     * {@link #task()}。</p>
     *
     * @return 定时任务（端口级替身，不代表生产链路）
     */
    public RecommendSnapshotTask taskAssumingCredit() {
        return new RecommendSnapshotTask(clock, builderAssumingCredit(), store());
    }

    /** 读路径用例（生产装配：带解析的端口）。 */
    public RecommendQuery query() {
        return new RecommendQuery(store(), builder(), clock);
    }

    /**
     * 读路径用例（<b>端口级</b>：假设权威映射已定档，{@link #builderAssumingCredit()}）。
     *
     * <p>只用于验证「版本回退 / 分页 / 品类筛选 / 排序定稿」等规则；断言「无信用分降级」的用例
     * 必须用 {@link #query()}。</p>
     *
     * @return 读路径用例（端口级替身，不代表生产链路）
     */
    public RecommendQuery queryAssumingCredit() {
        return new RecommendQuery(store(), builderAssumingCredit(), clock);
    }

    /** 读路径控制器（MockMvc standalone 用，生产装配：带解析的端口）。 */
    public RecommendController controller() {
        return new RecommendController(query());
    }

    /**
     * 读路径控制器（<b>端口级</b>：假设权威映射已定档，{@link #queryAssumingCredit()}）。
     *
     * <p>只用于验证响应形状 / 字段白名单 / 排序定稿等规则；断言「无信用分降级」的用例必须用
     * {@link #controller()}。</p>
     *
     * @return 读路径控制器（端口级替身，不代表生产链路）
     */
    public RecommendController controllerAssumingCredit() {
        return new RecommendController(queryAssumingCredit());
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
