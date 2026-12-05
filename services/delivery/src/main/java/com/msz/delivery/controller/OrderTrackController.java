package com.msz.delivery.controller;

import com.msz.common.api.Envelope;
import com.msz.delivery.application.track.TrackQueryService;
import com.msz.delivery.controller.support.DeliveryCallers;
import com.msz.delivery.controller.support.DeliveryRequests;
import com.msz.delivery.pojo.vo.TrackResultView;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.Objects;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 买家轨迹查询端点（{@code GET /delivery/orders/{orderId}/track}；契约
 * {@code services/delivery/docs/openapi.yaml} 约 211-270 行，任务 6.1 / 6.2 / 6.3）。
 *
 * <p><b>拒绝分支</b>（经 {@link GlobalExceptionHandler} 出信封）：缺/非法 {@code X-User-Id}
 * {@code 401 + 2001}（R19：服务只信任网关注入的身份头，缺失即未认证）；头存在但非本单买家
 * {@code 403 + 2002}；订单不存在 {@code 404 + 3006}。<b>拒绝响应体不含任何轨迹点字段</b>
 * （{@code points}/{@code hash}/{@code chainTail} 都不出现，6.2）。</p>
 *
 * <p><b>6.3 不接受客户端时间/月份参数</b>：契约只声明 {@code orderId}/{@code cursor}/{@code limit}；
 * 轨迹定位（订单月）由服务端按订单 {@code created_at} 完成。为把口径写死，本端点对
 * {@link #IGNORED_TIME_PARAMETERS} 中的同名查询参数<b>显式读取后丢弃</b>（只记 DEBUG，不落用例、
 * 不参与 SQL），即使客户端传 {@code ?month=1999-01} 也返回与不传时完全一致的结果。</p>
 *
 * <p><b>limit</b>：缺省 200、上限 500（契约 {@code default: 200 / maximum: 500}）；超上限由用例层
 * 截到 500，{@code <= 0} 与非法游标一律 {@code 400 + 1001}（契约 400 段只有 1001）。</p>
 *
 * <p><b>无轨迹</b>：{@code 200} + {@code points=[]}，不是 404。</p>
 */
@RestController
public class OrderTrackController {

    /**
     * 契约不声明、服务端显式忽略的客户端时间/月份类查询参数。
     *
     * <p>包含契约描述里点名的 {@code orderCreatedAt}（「只做服务端定位，前端无此入参」）与常见的
     * {@code month}/{@code date}/{@code from}/{@code to}：这些值一律不参与轨迹定位，只用于证明
     * 「传了也不影响结果」。</p>
     */
    private static final List<String> IGNORED_TIME_PARAMETERS =
            List.of("month", "date", "from", "to", "orderCreatedAt");

    private static final Logger log = LoggerFactory.getLogger(OrderTrackController.class);

    private final TrackQueryService queryService;

    public OrderTrackController(TrackQueryService queryService) {
        this.queryService = Objects.requireNonNull(queryService, "queryService");
    }

    /**
     * 查询本单轨迹的一段（买家视角）。
     *
     * @param orderId 配送单号（路径参数）
     * @param cursor  上一页 {@code nextCursor}（缺省从第一段开始）
     * @param limit   每段点数上限（缺省 200，上限 500）
     * @param http    当前请求（读 {@code X-User-Id}、traceId，并显式丢弃时间/月份参数）
     * @return 统一信封 + {@link TrackResultView}
     */
    @GetMapping("/delivery/orders/{orderId}/track")
    public Envelope<TrackResultView> track(@PathVariable("orderId") String orderId,
                                           @RequestParam(name = "cursor", required = false) String cursor,
                                           @RequestParam(name = "limit", required = false) Integer limit,
                                           HttpServletRequest http) {
        long consumerId = DeliveryCallers.requireUserId(http);
        ignoreClientTimeParameters(http);
        String traceId = DeliveryRequests.traceId(http);
        return Envelope.ok(queryService.query(consumerId, orderId, cursor, limit), traceId);
    }

    /**
     * 显式忽略客户端时间/月份参数（6.3）：只读不传，不改变轨迹定位与分段。
     *
     * <p>不在方法签名里声明这些参数，是为了让「契约没有的入参不进 Controller 的绑定面」这一点在
     * 代码结构上也成立；这里逐名读取一次，既证明「服务端知道这些参数存在且故意丢弃」，也让
     * {@code ?month=1999-01} 这类请求不会因为「未知参数」产生任何行为差异。</p>
     *
     * @param http 当前请求
     */
    private static void ignoreClientTimeParameters(HttpServletRequest http) {
        for (String name : IGNORED_TIME_PARAMETERS) {
            String value = http.getParameter(name);
            if (value != null) {
                log.debug("轨迹查询显式忽略客户端时间/月份参数 name={}（不参与定位，值不落日志）", name);
            }
        }
    }
}