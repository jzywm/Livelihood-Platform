package com.msz.prod.application.review;

import com.msz.prod.application.item.ItemIdText;
import com.msz.prod.application.port.ItemReviewPage;
import com.msz.prod.application.port.ItemReviewReadPort;
import com.msz.prod.application.support.PageWindows;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.pojo.entity.ItemEntity;
import com.msz.prod.repository.ItemMapper;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;

/**
 * 商品评价只读聚合用例（PRD-5，{@code GET /prod/items/{itemId}/reviews}，契约
 * {@code ItemReviewPage}）。
 *
 * <p><b>归属</b>：评价写入归 TRADE（D23），PROD 不自存评价副本，只经
 * {@link ItemReviewReadPort} 读 TRADE 内部通道后直传（design D5）。</p>
 *
 * <p><b>降级</b>（D28/D29「取不到就是没有」）：读 TRADE 失败（超时 / 401 / 5xx / 信封不合法）
 * 时不把商品详情整体打成 5xx，而是返回 {@code reviewCount=0} 的合法空聚合；
 * <b>MUST NOT 伪造评价或好评率</b>。空聚合里的 {@code itemId} 仍是本次请求的商品号。</p>
 *
 * <p><b>商品不存在</b>：先查本域 {@code item} 表（权威存在性），查无 → {@code 404 + 3006}；
 * 编号形态非法同码。这与「TRADE 读失败」是两件事：后者降级、前者拒绝。</p>
 */
@Service
public class ItemReviewQuery {

    private static final Logger log = LoggerFactory.getLogger(ItemReviewQuery.class);

    private final SqlSessionFactory sessionFactory;

    private final ObjectProvider<ItemReviewReadPort> reviewPortProvider;

    /**
     * @param sessionFactory     7 表共享的 MyBatis 工厂
     * @param reviewPortProvider TRADE 评价只读端口（stub profile / 单测未装配时为空 → 空聚合）
     */
    public ItemReviewQuery(SqlSessionFactory sessionFactory,
                           ObjectProvider<ItemReviewReadPort> reviewPortProvider) {
        this.sessionFactory = sessionFactory;
        this.reviewPortProvider = reviewPortProvider;
    }

    /**
     * 读取单品评价聚合。
     *
     * @param rawItemId 路径参数（契约形态 {@code item_<雪花>}）
     * @param page      页码（缺省 1）
     * @param pageSize  每页条数（缺省 20、上限 100）
     * @return 评价聚合（TRADE 读失败时为合法空聚合）
     * @throws ReadFailureException 商品不存在或编号形态非法（{@code 404 + 3006}）
     */
    public ItemReviewPage page(String rawItemId, Integer page, Integer pageSize) {
        long itemId = ItemIdText.parse(rawItemId);
        String itemIdText = ItemIdText.of(itemId);
        try (SqlSession session = sessionFactory.openSession()) {
            ItemEntity item = session.getMapper(ItemMapper.class).selectById(itemId);
            if (item == null) {
                throw ReadFailureException.notFound("item 不存在：" + rawItemId);
            }
        }
        int effectivePage = PageWindows.page(page);
        int effectiveSize = PageWindows.pageSize(pageSize);
        ItemReviewReadPort port = reviewPortProvider.getIfAvailable();
        if (port == null) {
            log.warn("TRADE 评价只读端口未装配，评价区按「取不到就是没有」返回空聚合 itemId={}", itemIdText);
            return ItemReviewPage.empty(itemIdText, effectivePage, effectiveSize);
        }
        try {
            return port.read(itemIdText, effectivePage, effectiveSize);
        } catch (RuntimeException e) {
            log.warn("读取 TRADE 评价失败，按「取不到就是没有」降级为空聚合 itemId={} page={} pageSize={}：{}",
                    itemIdText, effectivePage, effectiveSize, e.getMessage(), e);
            return ItemReviewPage.empty(itemIdText, effectivePage, effectiveSize);
        }
    }
}