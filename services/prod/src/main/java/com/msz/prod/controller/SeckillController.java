package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.PageResult;
import com.msz.common.web.TraceId;
import com.msz.prod.application.seckill.SeckillActivityQuery;
import com.msz.prod.application.seckill.SeckillOrderFlow;
import com.msz.prod.controller.support.AccountHeader;
import com.msz.prod.controller.support.MarketItemViewMapper;
import com.msz.prod.controller.support.PriceText;
import com.msz.prod.pojo.bo.SeckillActivityDetail;
import com.msz.prod.pojo.bo.SeckillActivityPage;
import com.msz.prod.pojo.bo.SeckillActivitySummary;
import com.msz.prod.pojo.bo.SeckillOrderOutcome;
import com.msz.prod.pojo.dto.SeckillOrderBody;
import com.msz.prod.pojo.vo.SeckillActivityDetailView;
import com.msz.prod.pojo.vo.SeckillActivityView;
import com.msz.prod.pojo.vo.SeckillOrderResultView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 秒杀接口（契约 tag {@code seckill} 的三个 operation）：
 * {@code GET /prod/seckill/activities}、{@code GET /prod/seckill/activities/{actId}}、
 * {@code POST /prod/seckill/activities/{actId}/order}。
 *
 * <p><b>职责边界</b>：控制器只做两件事——把 query/path/header/body 转成用例入参、把用例输出经
 * {@code controller/support} 的既有映射器转成 {@code *View} 后包进 {@link Envelope}。
 * 状态派生、库存求和、一人一单、乐观锁对账、凭证签发全在 {@code application/seckill}；
 * 错误统一由用例抛 {@code ReadFailureException}/{@code ProdBusinessException}，
 * 经 {@code GlobalExceptionHandler} 走「HTTP 状态 + 业务码」双轨出口（不新增 advice）。</p>
 *
 * <p><b>返回类型</b>（G-09 / G-14）：{@code Envelope<PageResult<SeckillActivityView>>}、
 * {@code Envelope<SeckillActivityDetailView>}、{@code Envelope<SeckillOrderResultView>}；
 * {@code @RequestBody} 类型 {@link SeckillOrderBody} 以 {@code Body} 结尾（G-10）。</p>
 *
 * <p><b>时间输出</b>：{@code startAt} / {@code endAt} / {@code serverTime} 按契约
 * {@code format: date-time} 输出 ISO-8601 字符串（{@code Instant.toString()}，
 * 与 {@code MyItemView.createdAt} 同口径）。</p>
 */
@RestController
@RequestMapping("/prod/seckill/activities")
public class SeckillController {

    private final SeckillActivityQuery activityQuery;

    private final SeckillOrderFlow orderFlow;

    /**
     * @param activityQuery 会场列表与详情用例
     * @param orderFlow     秒杀下单用例
     */
    public SeckillController(SeckillActivityQuery activityQuery, SeckillOrderFlow orderFlow) {
        this.activityQuery = activityQuery;
        this.orderFlow = orderFlow;
    }

    /**
     * 秒杀活动列表（进行中 / 预告；{@code status} 缺省返回进行中 + 预告，{@code ENDED} 需显式指定）。
     */
    @GetMapping
    public Envelope<PageResult<SeckillActivityView>> list(
            @RequestParam(name = "status", required = false) String status,
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize,
            HttpServletRequest request) {
        SeckillActivityPage result = activityQuery.list(status, page, pageSize);
        PageResult<SeckillActivityView> data = new PageResult<>(
                result.items().stream().map(SeckillController::toView).toList(),
                result.total(), result.page(), result.pageSize());
        return Envelope.ok(data, traceId(request));
    }

    /**
     * 秒杀活动详情（倒计时基准 {@code serverTime} / 已抢比例 / 每人限购 / 本账号已抢件数）：
     * 活动不存在 → 404 + 3006；{@code ENDED} 可查不可下单。
     */
    @GetMapping("/{actId}")
    public Envelope<SeckillActivityDetailView> detail(@PathVariable("actId") String actId,
                                                      HttpServletRequest request) {
        long accountId = AccountHeader.accountId(request);
        SeckillActivityDetail detail = activityQuery.detail(accountId, actId);
        SeckillActivityDetailView data = new SeckillActivityDetailView(
                toView(detail.activity()),
                detail.serverTime() == null ? null : detail.serverTime().toString(),
                detail.myPurchasedQuantity());
        return Envelope.ok(data, traceId(request));
    }

    /**
     * 秒杀扣活动库存（Redis 预热 + 一人一单 + Lua 扣减 + DB 乐观锁对账 + 凭证签发）。
     *
     * <p>{@code orderId} 恒为 {@code null}（本接口不代建 TRADE 订单）；前端以
     * {@code seckillVoucher} 调 {@code POST /trade/orders} 建单。</p>
     */
    @PostMapping("/{actId}/order")
    public Envelope<SeckillOrderResultView> order(@PathVariable("actId") String actId,
                                                  @RequestBody SeckillOrderBody body,
                                                  HttpServletRequest request) {
        long accountId = AccountHeader.accountId(request);
        SeckillOrderOutcome outcome = orderFlow.order(accountId, actId, body);
        SeckillOrderResultView data = new SeckillOrderResultView(
                outcome.orderId(),
                outcome.actId(),
                outcome.seckillVoucher(),
                outcome.deductStatus(),
                outcome.remainingStock());
        return Envelope.ok(data, traceId(request));
    }

    /** {@code SeckillActivitySummary} → {@link SeckillActivityView}（唯一映射点，复用商品卡映射器）。 */
    private static SeckillActivityView toView(SeckillActivitySummary summary) {
        return new SeckillActivityView(
                summary.actId(),
                MarketItemViewMapper.toView(summary.item()),
                PriceText.format(summary.seckillPrice()),
                summary.totalStock(),
                summary.remainingStock(),
                summary.soldRatio(),
                summary.purchaseLimit(),
                summary.status(),
                summary.startAt() == null ? null : summary.startAt().toString(),
                summary.endAt() == null ? null : summary.endAt().toString());
    }

    /** traceId 只读取、不生成（design D14）。 */
    private static String traceId(HttpServletRequest request) {
        return TraceId.read(request == null ? null : request.getHeader(TraceId.HEADER_NAME));
    }
}