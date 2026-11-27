package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.PageResult;
import com.msz.common.web.TraceId;
import com.msz.prod.application.favorite.FavoriteFlow;
import com.msz.prod.application.favorite.FavoriteListQuery;
import com.msz.prod.controller.support.AccountHeader;
import com.msz.prod.controller.support.FavoriteViewMapper;
import com.msz.prod.pojo.bo.FavoriteCreated;
import com.msz.prod.pojo.bo.FavoritePage;
import com.msz.prod.pojo.dto.FavoriteCreateBody;
import com.msz.prod.pojo.vo.FavoriteItemView;
import com.msz.prod.pojo.vo.FavoriteResultView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 收藏接口控制器（契约 tag {@code favorite}）：{@code POST /prod/favorites}、
 * {@code GET /prod/favorites}。
 *
 * <p><b>职责边界</b>：控制器只取 {@code X-User-Id}、转交请求体/查询参数、把用例输出包进
 * {@link Envelope}；月表路由（UTC 月份）、跨月去重与归并、数据隔离全在
 * {@code application/favorite/}。错误统一由 {@link GlobalExceptionHandler} 输出
 * 「HTTP 状态 + 业务码」双轨。</p>
 *
 * <p><b>数据隔离</b>：账户号只来自 {@code X-User-Id}，接口不接受任何账户/供应商过滤参数
 * （R-03）；{@code account_id} 下推在用例内完成。</p>
 *
 * <p><b>返回类型</b>（G-09 / G-14）：只返回 {@code Envelope<*View>} /
 * {@code Envelope<PageResult<*View>>}，不出现 {@code entity}/{@code bo}/{@code dto}。</p>
 */
@RestController
@RequestMapping("/prod/favorites")
public class FavoriteController {

    private final FavoriteFlow favoriteFlow;

    private final FavoriteListQuery favoriteListQuery;

    /**
     * @param favoriteFlow      收藏受理用例
     * @param favoriteListQuery 我的收藏列表用例
     */
    public FavoriteController(FavoriteFlow favoriteFlow, FavoriteListQuery favoriteListQuery) {
        this.favoriteFlow = favoriteFlow;
        this.favoriteListQuery = favoriteListQuery;
    }

    /** 收藏商品/供应商（{@code POST /prod/favorites}）：成功返回 {@code favoriteId}。 */
    @PostMapping
    public Envelope<FavoriteResultView> create(@RequestBody FavoriteCreateBody body,
                                               HttpServletRequest request) {
        long accountId = AccountHeader.accountId(request);
        FavoriteCreated created = favoriteFlow.create(accountId, body);
        return Envelope.ok(new FavoriteResultView(created.favoriteId()), traceId(request));
    }

    /** 我的收藏列表（{@code GET /prod/favorites}）：跨月归并分页，只含本人行。 */
    @GetMapping
    public Envelope<PageResult<FavoriteItemView>> list(
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize,
            @RequestParam(name = "targetType", required = false) String targetType,
            HttpServletRequest request) {
        long accountId = AccountHeader.accountId(request);
        FavoritePage result = favoriteListQuery.list(accountId, targetType, page, pageSize);
        PageResult<FavoriteItemView> data = new PageResult<>(
                result.items().stream().map(FavoriteViewMapper::toView).toList(),
                result.total(), result.page(), result.pageSize());
        return Envelope.ok(data, traceId(request));
    }

    /** traceId 只读取、不生成（design D14）。 */
    private static String traceId(HttpServletRequest request) {
        return TraceId.read(request == null ? null : request.getHeader(TraceId.HEADER_NAME));
    }
}