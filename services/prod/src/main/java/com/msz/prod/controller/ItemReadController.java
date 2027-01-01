package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.PageResult;
import com.msz.common.web.TraceId;
import com.msz.prod.application.item.ItemDetailQuery;
import com.msz.prod.application.item.MyItemQuery;
import com.msz.prod.application.market.MarketSearchQuery;
import com.msz.prod.application.review.ItemReviewTaskQuery;
import com.msz.prod.controller.support.AccountHeader;
import com.msz.prod.controller.support.ItemReviewTaskViewMapper;
import com.msz.prod.controller.support.ItemDetailViewMapper;
import com.msz.prod.controller.support.MarketItemViewMapper;
import com.msz.prod.controller.support.MyItemViewMapper;
import com.msz.prod.pojo.bo.ItemDetailAggregate;
import com.msz.prod.pojo.bo.ItemReviewTaskPage;
import com.msz.prod.pojo.bo.MarketSearchResult;
import com.msz.prod.pojo.bo.MyItemPage;
import com.msz.prod.pojo.dto.MarketSearchCriteria;
import com.msz.prod.pojo.vo.ItemDetailResultView;
import com.msz.prod.pojo.vo.ItemReviewTaskItemView;
import com.msz.prod.pojo.vo.MarketItemView;
import com.msz.prod.pojo.vo.MyItemView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 商品目录读接口（契约 tag {@code market} / {@code item} 的读半边）：
 * {@code GET /prod/items}、{@code GET /prod/items/mine}、{@code GET /prod/items/{itemId}}。
 *
 * <p><b>职责边界</b>：控制器只做两件事——把 query/path/header 转成用例入参、把用例输出经
 * {@code controller/support} 映射成 {@code *View} 后包进 {@link Envelope}。筛选、排序、分页、
 * 归属判定、信用降级全在 {@code application/}；错误统一抛 {@code ReadFailureException}，
 * 由 {@code GlobalExceptionHandler} 走「HTTP 状态 + 业务码」双轨出口（全服务唯一错误出口）。</p>
 *
 * <p><b>返回类型</b>（G-09 / G-14）：公有方法只返回 {@code Envelope<PageResult<*View>>} /
 * {@code Envelope<*View>}，最内层类型均以 {@code View} 结尾；不出现 {@code domain} / {@code entity}。</p>
 *
 * <p><b>写接口不在这里</b>：上架/下架/审核由后续写接口组接入，避免两组并行改同一个类。</p>
 */
@RestController
@RequestMapping("/prod/items")
public class ItemReadController {

    private final MarketSearchQuery marketSearchQuery;

    private final MyItemQuery myItemQuery;

    private final ItemDetailQuery itemDetailQuery;

    private final ItemReviewTaskQuery itemReviewTaskQuery;

    /**
     * @param marketSearchQuery 选品广场检索用例
     * @param myItemQuery       我的商品用例
     * @param itemDetailQuery   商品详情用例
     * @param itemReviewTaskQuery 待审核商品列表用例
     */
    public ItemReadController(MarketSearchQuery marketSearchQuery,
                              MyItemQuery myItemQuery,
                              ItemDetailQuery itemDetailQuery,
                              ItemReviewTaskQuery itemReviewTaskQuery) {
        this.marketSearchQuery = marketSearchQuery;
        this.myItemQuery = myItemQuery;
        this.itemDetailQuery = itemDetailQuery;
        this.itemReviewTaskQuery = itemReviewTaskQuery;
    }

    /**
     * 选品广场检索（{@code GET /prod/items}）。
     *
     * <p>{@code lng} / {@code lat} / {@code distanceKm} 是契约既有参数，但本服务无供应商坐标
     * 数据源，只接受不参与筛选；契约也不允许 {@code MarketItem} 返回 {@code distanceKm}，
     * 故不存在「静默改排序」的路径。</p>
     */
    @GetMapping
    public Envelope<PageResult<MarketItemView>> search(
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize,
            @RequestParam(name = "category", required = false) String category,
            @RequestParam(name = "creditMin", required = false) Double creditMin,
            @RequestParam(name = "traceFull", required = false) Boolean traceFull,
            @RequestParam(name = "priceMin", required = false) String priceMin,
            @RequestParam(name = "priceMax", required = false) String priceMax,
            @RequestParam(name = "keyword", required = false) String keyword,
            @RequestParam(name = "sortBy", required = false) String sortBy,
            @RequestParam(name = "sortOrder", required = false) String sortOrder,
            @RequestParam(name = "lng", required = false) Double lng,
            @RequestParam(name = "lat", required = false) Double lat,
            @RequestParam(name = "distanceKm", required = false) Double distanceKm,
            HttpServletRequest request) {
        MarketSearchResult result = marketSearchQuery.search(new MarketSearchCriteria(
                page, pageSize, category, creditMin, traceFull, priceMin, priceMax, keyword,
                sortBy, sortOrder, lng, lat, distanceKm));
        PageResult<MarketItemView> data = new PageResult<>(
                MarketItemViewMapper.toViews(result.items()),
                result.total(), result.page(), result.pageSize());
        return Envelope.ok(data, traceId(request));
    }

    /**
     * 我的商品列表（{@code GET /prod/items/mine}）：{@code supplier_id} 只取归属解析链，
     * 可选的 {@code supplierId} 只做一致性自检（不一致 → 403 + 2002）。
     */
    @GetMapping("/mine")
    public Envelope<PageResult<MyItemView>> mine(
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize,
            @RequestParam(name = "status", required = false) String status,
            @RequestParam(name = "supplierId", required = false) String supplierId,
            HttpServletRequest request) {
        long accountId = AccountHeader.accountId(request);
        MyItemPage result = myItemQuery.list(accountId, supplierId, status, page, pageSize);
        PageResult<MyItemView> data = new PageResult<>(
                result.items().stream().map(MyItemViewMapper::toView).toList(),
                result.total(), result.page(), result.pageSize());
        return Envelope.ok(data, traceId(request));
    }

    /**
     * 待审核商品列表（{@code GET /prod/items/review}）：固定只返回 {@code REVIEWING}，
     * 按 {@code createdAt} 升序，结果只含契约 {@code ItemReviewTaskItem} 六个字段。
     *
     * <p><b>路径歧义（design D11）</b>：本字面量路由必须声明在 {@code /{itemId}} 之前并保留
     * 本注释，避免 {@code review} 被当作商品号解析成 404/3006；单测断言
     * {@code GET /prod/items/review} 不落到详情处理。</p>
     */
    @GetMapping("/review")
    public Envelope<PageResult<ItemReviewTaskItemView>> reviewTasks(
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize,
            HttpServletRequest request) {
        long accountId = AccountHeader.accountId(request);
        String role = request.getHeader(ItemController.USER_ROLE_HEADER);
        ItemReviewTaskPage result = itemReviewTaskQuery.list(accountId, role, page, pageSize);
        PageResult<ItemReviewTaskItemView> data = new PageResult<>(
                ItemReviewTaskViewMapper.toViews(result.items()),
                result.total(), result.page(), result.pageSize());
        return Envelope.ok(data, traceId(request));
    }

    /**
     * 商品透明详情（{@code GET /prod/items/{itemId}}）：{@code item} + {@code supplierProfile}；
     * 商品不存在 → 404 + 3006。
     */
    @GetMapping("/{itemId}")
    public Envelope<ItemDetailResultView> detail(@PathVariable("itemId") String itemId,
                                                 HttpServletRequest request) {
        ItemDetailAggregate aggregate = itemDetailQuery.detail(itemId);
        return Envelope.ok(ItemDetailViewMapper.toView(aggregate), traceId(request));
    }

    /** traceId 只读取、不生成（design D14）。 */
    private static String traceId(HttpServletRequest request) {
        return TraceId.read(request == null ? null : request.getHeader(TraceId.HEADER_NAME));
    }
}
