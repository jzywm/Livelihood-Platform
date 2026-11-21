package com.msz.cred.controller;

import com.msz.common.api.Envelope;
import com.msz.cred.application.score.RedBlackQueryService;
import com.msz.cred.controller.support.CredRequests;
import com.msz.cred.pojo.bo.RedBlackPageSummary;
import com.msz.cred.pojo.bo.RedBlackSummary;
import com.msz.cred.pojo.vo.RedBlackItemView;
import com.msz.cred.pojo.vo.RedBlackPageView;
import jakarta.servlet.http.HttpServletRequest;
import java.util.ArrayList;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 红黑榜公示端点（CRED-14：{@code GET /cred/redblack}，openapi.yaml:550）。
 *
 * <p><b>筛选与本分页</b>：{@code type} / {@code listType} / {@code category} 组合筛选；{@code page} /
 * {@code pageSize} 经 {@link CredRequests#normalizePage}（公共 {@code PageResult} 构造器口径，
 * {@code pageSize=200 → 100} 且不报错）归一后再交应用层，服务内不二次夹紧（design D10）。</p>
 *
 * <p><b>口径 P-14 / P-19（design D12）</b>：本方法<b>不声明</b> {@code from} / {@code to} 时间窗参数
 * （契约 parameters 里没有，传入也被忽略）；响应 {@link RedBlackItemView} <b>不含</b>排队/分流字段
 * （契约与 er.md 都没有这些列），代码处标注对应 P 编号。</p>
 *
 * <p><b>G-09 / G-14</b>：返回 {@code Envelope<RedBlackPageView>}，分页字段扁平携带在 View 内，
 * 不用 {@code Envelope<PageResult<...>>}。不含 SQL、不含业务判断；traceId 只读不生成。</p>
 */
@RestController
public class RedBlackController {

    private final RedBlackQueryService redBlackQueryService;

    public RedBlackController(RedBlackQueryService redBlackQueryService) {
        this.redBlackQueryService = redBlackQueryService;
    }

    /**
     * 红黑榜分页查询（脱敏公示）。
     *
     * @param page     页码（可空，公共层归一：{@code <=0 → 1}）
     * @param pageSize 每页条数（可空，公共层归一：上限 100）
     * @param type     主体类型筛选（可空；MERCHANT / PERSON / SUPPLIER）
     * @param listType 红/黑榜筛选（可空；RED / BLACK）
     * @param category 品类筛选（可空，自由文本，口径 P-21 不设枚举）
     * @return 统一信封 + {@link RedBlackPageView}
     */
    @GetMapping("/cred/redblack")
    public Envelope<RedBlackPageView> list(
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize,
            @RequestParam(name = "type", required = false) String type,
            @RequestParam(name = "listType", required = false) String listType,
            @RequestParam(name = "category", required = false) String category,
            HttpServletRequest request) {
        CredRequests.Paging paging = CredRequests.normalizePage(page, pageSize);
        RedBlackPageSummary summary = redBlackQueryService.page(
                type, listType, category, paging.page(), paging.pageSize());
        return Envelope.ok(toView(summary), CredRequests.traceId(request));
    }

    private static RedBlackPageView toView(RedBlackPageSummary summary) {
        List<RedBlackItemView> items = new ArrayList<>(summary.list().size());
        for (RedBlackSummary item : summary.list()) {
            items.add(new RedBlackItemView(item.subjectId(), item.name(), item.subjectType(),
                    item.score(), item.listType(), item.reason(), item.updatedAt()));
        }
        return new RedBlackPageView(List.copyOf(items), summary.total(),
                summary.page(), summary.pageSize());
    }
}