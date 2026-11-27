package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.PageResult;
import com.msz.common.web.TraceId;
import com.msz.prod.application.recommend.RecommendQuery;
import com.msz.prod.controller.support.MarketItemViewMapper;
import com.msz.prod.pojo.bo.MarketSearchResult;
import com.msz.prod.pojo.vo.MarketItemView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 首页今日推荐接口（{@code GET /prod/items/recommended}，契约 tag {@code recommend} / {@code MarketPage}）。
 *
 * <p><b>复用而不另立 schema</b>（任务 9.3）：响应类型就是选品广场的
 * {@code PageResult<}{@link MarketItemView}{@code >}——{@code itemId} / {@code name} / {@code category} /
 * {@code price} / {@code unit} / {@code supplierName} / {@code creditScore} / {@code traceComplete} /
 * {@code imageKeys}，<b>没有</b>推荐位、{@code position}、画像理由等契约外字段。前端按 mock
 * 先行渲染的结构在切真实数据后不变（P-12）。</p>
 *
 * <p><b>纯读</b>：控制器只做「参数 → 用例 → 视图」三段转换；快照版本解析、跨日回退、冷启动回写、
 * 排序口径全在 {@code application/recommend/RecommendQuery}（design D8）。</p>
 *
 * <p><b>路径不与 {@code /prod/items/{itemId}} 冲突</b>：Spring 的字面量映射优先于变量映射，
 * 故本类的 {@code /prod/items/recommended} 不会被商品详情接口吞掉（用例 {@code RecommendShapeTest}
 * 同时注册两个控制器断言这一点）。</p>
 */
@RestController
@RequestMapping("/prod/items/recommended")
public class RecommendController {

    private final RecommendQuery recommendQuery;

    /**
     * @param recommendQuery 今日推荐读路径用例
     */
    public RecommendController(RecommendQuery recommendQuery) {
        this.recommendQuery = recommendQuery;
    }

    /**
     * 今日推荐卡片流（{@code page} / {@code pageSize} / {@code category}）。
     *
     * <p>数据不足时返回 {@code list=[]} 的合法 {@code MarketPage}（HTTP 200），不返回 500、
     * 也不降级成契约外结构。</p>
     */
    @GetMapping
    public Envelope<PageResult<MarketItemView>> recommended(
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize,
            @RequestParam(name = "category", required = false) String category,
            HttpServletRequest request) {
        MarketSearchResult result = recommendQuery.query(page, pageSize, category);
        PageResult<MarketItemView> data = new PageResult<>(
                MarketItemViewMapper.toViews(result.items()),
                result.total(), result.page(), result.pageSize());
        return Envelope.ok(data, TraceId.read(
                request == null ? null : request.getHeader(TraceId.HEADER_NAME)));
    }
}