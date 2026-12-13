package com.msz.prod.support;

import com.msz.prod.application.assist.AssistQuery;
import com.msz.prod.application.item.ItemDetailQuery;
import com.msz.prod.application.item.ItemSkuQuery;
import com.msz.prod.application.item.MyItemQuery;
import com.msz.prod.application.market.MarketSearchQuery;
import com.msz.prod.application.review.ItemReviewQuery;
import com.msz.prod.application.support.SupplierBindingResolver;
import com.msz.prod.application.supplier.SupplierProfileQuery;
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

    /** CRED 只读假件。 */
    public final FakeCreditReadPort credit = new FakeCreditReadPort();

    /** AICORE 假件（读接口不应触发）。 */
    public final FakeAiReviewPort aiReview = new FakeAiReviewPort();

    private final SqlSessionFactory sessionFactory = FakeSessionFactory.of(items, bindings, skus);

    private final SupplierBindingResolver resolver = new SupplierBindingResolver(sessionFactory);

    /** 选品广场检索用例。 */
    public MarketSearchQuery marketSearch() {
        return new MarketSearchQuery(sessionFactory, credit);
    }

    /** 我的商品用例（经真实归属解析器 + 绑定假件）。 */
    public MyItemQuery myItem() {
        return new MyItemQuery(sessionFactory, resolver);
    }

    /** 商品详情用例。 */
    public ItemDetailQuery itemDetail() {
        return new ItemDetailQuery(sessionFactory, credit);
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

    /** 商品评价只读聚合用例（未装配 TRADE 端口，模拟 stub profile）。 */
    public ItemReviewQuery itemReviewWithoutPort() {
        return new ItemReviewQuery(sessionFactory,
                BeanProviders.absent(com.msz.prod.application.port.ItemReviewReadPort.class));
    }

    /** 供应商主页用例。 */
    public SupplierProfileQuery supplierProfile() {
        return new SupplierProfileQuery(sessionFactory, credit);
    }

    /** 决策辅助用例。 */
    public AssistQuery assist() {
        return new AssistQuery(sessionFactory, credit);
    }

    /** 读接口不得触发 AI 审核提交（R-05/C8：读路径不改写商品终态）。 */
    public void assertAiUntouched() {
        if (aiReview.submissions() != 0) {
            throw new AssertionError("读接口不应提交 AICORE 任务，实际提交 " + aiReview.submissions() + " 次");
        }
    }
}