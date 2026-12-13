package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.web.TraceId;
import com.msz.prod.application.item.ItemSkuQuery;
import com.msz.prod.application.port.ItemReviewPage;
import com.msz.prod.application.review.ItemReviewQuery;
import com.msz.prod.controller.support.ItemReviewViewMapper;
import com.msz.prod.controller.support.SkuViewMapper;
import com.msz.prod.pojo.vo.ItemReviewPageView;
import com.msz.prod.pojo.vo.SkuListView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 商品规格与评价的只读聚合控制器（契约 {@code item} tag 的两块读半边）：
 * {@code GET /prod/items/{itemId}/skus}（PRD-4）与
 * {@code GET /prod/items/{itemId}/reviews}（PRD-5）。
 *
 * <p><b>为何单独一个控制器</b>：这两条是商品详情页的「子资源」读接口，与选品广场/详情
 * 主读模型（{@link ItemReadController}）的用例、错误语义都不同；分文件避免与既有读接口组
 * 并行改同一个类。控制器只做「转用例入参 → 映射 View → 包 Envelope」，不写业务判断。</p>
 *
 * <p><b>返回类型</b>（G-09 / G-14）：公有方法只返回 {@code Envelope<*View>}，不出现
 * {@code domain} / {@code entity} / {@code bo} 类型。</p>
 */
@RestController
@RequestMapping("/prod/items")
public class ItemAggregateReadController {

    private final ItemSkuQuery itemSkuQuery;

    private final ItemReviewQuery itemReviewQuery;

    /**
     * @param itemSkuQuery    PRD-4 规格列表用例
     * @param itemReviewQuery PRD-5 评价只读聚合用例
     */
    public ItemAggregateReadController(ItemSkuQuery itemSkuQuery,
                                       ItemReviewQuery itemReviewQuery) {
        this.itemSkuQuery = itemSkuQuery;
        this.itemReviewQuery = itemReviewQuery;
    }

    /**
     * 商品规格列表（{@code GET /prod/items/{itemId}/skus}）：不分页全量返回；
     * 商品不存在 → 404 + 3006。
     */
    @GetMapping("/{itemId}/skus")
    public Envelope<SkuListView> skus(@PathVariable("itemId") String itemId,
                                      HttpServletRequest request) {
        return Envelope.ok(SkuViewMapper.toView(itemSkuQuery.list(itemId)), traceId(request));
    }

    /**
     * 商品评价只读聚合（{@code GET /prod/items/{itemId}/reviews}）：评价写在 TRADE，
     * 本接口只读聚合；TRADE 读失败时返回合法空聚合（不整体 5xx）。
     */
    @GetMapping("/{itemId}/reviews")
    public Envelope<ItemReviewPageView> reviews(
            @PathVariable("itemId") String itemId,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize,
            HttpServletRequest request) {
        ItemReviewPage result = itemReviewQuery.page(itemId, page, pageSize);
        return Envelope.ok(ItemReviewViewMapper.toView(result), traceId(request));
    }

    /** traceId 只读取、不生成（design D14）。 */
    private static String traceId(HttpServletRequest request) {
        return TraceId.read(request == null ? null : request.getHeader(TraceId.HEADER_NAME));
    }
}