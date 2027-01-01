package com.msz.prod.support;

import com.msz.prod.application.assist.AssistQuery;
import com.msz.prod.application.item.ItemDetailQuery;
import com.msz.prod.application.item.ItemSkuQuery;
import com.msz.prod.application.item.MyItemQuery;
import com.msz.prod.application.market.MarketSearchQuery;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.review.ItemReviewQuery;
import com.msz.prod.application.review.ItemReviewTaskQuery;
import com.msz.prod.application.support.CredSubjectResolver;
import com.msz.prod.application.support.ResolvingCreditReadPort;
import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.application.supplier.SupplierProfileQuery;
import com.msz.prod.application.supplier.SupplierMineQuery;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * 组 6 读接口测试的统一装配：{@link FakeItemMapper} + {@link FakeSupplierBindingMapper} +
 * {@link FakeCreditReadPort} + {@link FakeAiReviewPort}，一次性构造五个用例。
 *
 * <p>测试<b>不连真库、不连 CRED/AICORE</b>：会话工厂由 {@link FakeSessionFactory} 提供，
 * 信用/红黑榜由 {@link FakeCreditReadPort} 提供，AI 端口由 {@link FakeAiReviewPort} 提供
 * （读接口本不应触发它，测试用 {@link #assertAiUntouched()} 做反向断言）。</p>
 */
public final class ReadFixture {

    /** 商品目录假件（内存行）。 */
    public final FakeItemMapper items = new FakeItemMapper();

    /** 供应商绑定假件（种子/运维登记的替身）。 */
    public final FakeSupplierBindingMapper bindings = new FakeSupplierBindingMapper();

    /** 商品规格假件（P-52）。 */
    public final FakeSkuMapper skus = new FakeSkuMapper();

    /** TRADE 评价只读假件（P-53）。 */
    public final FakeItemReviewReadPort itemReviews = new FakeItemReviewReadPort();

    /** CRED 只读假件（原始替身：按传入的 subjectId 直接查表，不做任何换算）。 */
    public final FakeCreditReadPort credit = new FakeCreditReadPort();

    /**
     * 「权威映射已定档」的端口替身：<b>只给那些与本变更无关的业务逻辑用</b>（品类收敛、价格区间、
     * {@code creditMin} 边界、{@code sortBy=CREDIT} 的同分兜底等），<b>不代表生产链路</b>。
     *
     * <p><b>为什么需要它，以及它为什么不是「绕过解析点」</b>：{@code P-66} 定档前，{@code s_} 前缀
     * 供应商号<b>永远</b>解析不出主体号（{@link CredSubjectResolver} fail-closed），六个调用面拿到的
     * 分数恒为 {@code 0}。于是任何「≥80 入选」「按分排序」「按分筛选」的断言都无法在真实端口上成立
     * ——但那些<b>筛选/排序规则本身</b>仍然必须被锁住，否则规则一旦写错只能等 {@code P-66} 定档后才
     * 暴露。故本替身<b>假设</b>「解析点总能给出主体号」来隔离被测逻辑：它是 {@link CreditReadPort}
     * 这一<b>端口契约</b>的替身（「如果 CRED 对该主体有分」），不声明任何换算规则、也不改商品行里的
     * 供应商号（调用面收到的仍然是 {@code s_1}，与生产一致）。</p>
     *
     * <p><b>MUST NOT 用它替代 fail-closed 用例</b>：凡断言「无信用分降级」（{@code creditScore=0} /
     * {@code trusted=false} / 候选为空 / 不发 CRED 请求）的用例，必须用 {@link #resolvingCredit}
     * ——那才是生产装配的链路。用本替身去断言「降级」等于把要证明的事预设成假的。</p>
     */
    public final FakeCreditReadPort creditAssumingAuthorityResolved = new FakeCreditReadPort();

    /** AICORE 假件（读接口不应触发）。 */
    public final FakeAiReviewPort aiReview = new FakeAiReviewPort();

    private final SqlSessionFactory sessionFactory = FakeSessionFactory.of(items, bindings, skus);

    private final SupplierBindingResolver resolver = new SupplierBindingResolver(sessionFactory);

    /**
     * CRED 只读端口（<b>已带主体号解析装饰器</b>，与生产装配同构，design D3 任务 3.2）。
     *
     * <p><b>为什么测试也要包装饰器</b>：六个调用面在生产里注入的是「带解析的端口」，
     * 若测试直接注入裸 {@link FakeCreditReadPort}，测的就是一条生产不存在的链路——
     * 例如把 {@code s_1} 当成 CRED 主体号直接查表拿到分数，而真实链路上 {@code s_1}
     * 根本没有权威主体号（P-66 取证结论）。那样测出来的绿是假绿。</p>
     *
     * <p>故本字段是调用面实际使用的端口：供应商号先经 {@link CredSubjectResolver} 解析，
     * 解析不出即按「无信用分」降级。测试要造「有信用分」的场景，应把画像打到
     * <b>权威主体号</b>（如 {@code m_500001}）上，并同步登记供应商绑定。</p>
     */
    public final CreditReadPort resolvingCredit =
            new ResolvingCreditReadPort(credit, new CredSubjectResolver(sessionFactory));

    /** 选品广场检索用例（生产装配：带解析的端口）。 */
    public MarketSearchQuery marketSearch() {
        return new MarketSearchQuery(sessionFactory, resolvingCredit);
    }

    /**
     * 选品广场检索用例（<b>端口级</b>：假设权威映射已定档，{@link #creditAssumingAuthorityResolved}）。
     *
     * <p>只用于验证「<b>分数筛选 / 分数排序规则本身</b>」；任何断言「无信用分降级」的用例必须用
     * {@link #marketSearch()}。</p>
     */
    public MarketSearchQuery marketSearchAssumingCredit() {
        return new MarketSearchQuery(sessionFactory, creditAssumingAuthorityResolved);
    }

    /** 我的商品用例（经真实归属解析器 + 绑定假件）。 */
    public MyItemQuery myItem() {
        return new MyItemQuery(sessionFactory, resolver);
    }

    /** 商品详情用例。 */
    public ItemDetailQuery itemDetail() {
        return new ItemDetailQuery(sessionFactory, resolvingCredit);
    }

    /** 商品规格列表用例（PRD-4）。 */
    public ItemSkuQuery itemSku() {
        return new ItemSkuQuery(sessionFactory);
    }

    /** 商品评价只读聚合用例（PRD-5）。 */
    public ItemReviewQuery itemReview() {
        return new ItemReviewQuery(sessionFactory,
                BeanProviders.present(com.msz.prod.application.port.ItemReviewReadPort.class, itemReviews));
    }

    /** 待审核商品列表用例（经真实归属解析器 + 绑定假件）。 */
    public ItemReviewTaskQuery itemReviewTasks() {
        return new ItemReviewTaskQuery(sessionFactory, resolver);
    }

    /** 商品评价只读聚合用例（未装配 TRADE 端口，模拟 stub profile）。 */
    public ItemReviewQuery itemReviewWithoutPort() {
        return new ItemReviewQuery(sessionFactory,
                BeanProviders.absent(com.msz.prod.application.port.ItemReviewReadPort.class));
    }

    /** 供应商主页用例（生产装配：带解析的端口）。 */
    public SupplierProfileQuery supplierProfile() {
        return new SupplierProfileQuery(sessionFactory, resolvingCredit);
    }

    /** 本人供应商绑定查询用例（经真实归属解析器 + 绑定假件，只读）。 */
    public SupplierMineQuery supplierMine() {
        return new SupplierMineQuery(resolver);
    }

    /**
     * 供应商主页用例（<b>端口级</b>：假设权威映射已定档，{@link #creditAssumingAuthorityResolved}）。
     *
     * <p>只用于验证「画像聚合 + 维度映射 + 阈值派生」本身；断言「无信用分降级」的用例必须用
     * {@link #supplierProfile()}。</p>
     */
    public SupplierProfileQuery supplierProfileAssumingCredit() {
        return new SupplierProfileQuery(sessionFactory, creditAssumingAuthorityResolved);
    }

    /** 决策辅助用例（生产装配：带解析的端口）。 */
    public AssistQuery assist() {
        return new AssistQuery(sessionFactory, resolvingCredit);
    }

    /**
     * 决策辅助用例（<b>端口级</b>：假设权威映射已定档，{@link #creditAssumingAuthorityResolved}）。
     *
     * <p>只用于验证「≥80 入选 / ≥85 trusted / 非竞价排序 / 价格区间拼装」这些<b>规则</b>；
     * 断言「无信用分不入选」的用例必须用 {@link #assist()}。</p>
     */
    public AssistQuery assistAssumingCredit() {
        return new AssistQuery(sessionFactory, creditAssumingAuthorityResolved);
    }

    /** 读接口不得触发 AI 审核提交（R-05/C8：读路径不改写商品终态）。 */
    public void assertAiUntouched() {
        if (aiReview.submissions() != 0) {
            throw new AssertionError("读接口不应提交 AICORE 任务，实际提交 " + aiReview.submissions() + " 次");
        }
    }
}
