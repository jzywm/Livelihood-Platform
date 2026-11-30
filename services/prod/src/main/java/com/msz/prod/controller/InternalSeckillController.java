package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.web.TraceId;
import com.msz.prod.application.seckill.SeckillVoucherConsumeFlow;
import com.msz.prod.pojo.bo.SeckillVoucherConsumeOutcome;
import com.msz.prod.pojo.vo.SeckillVoucherConsumeView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 秒杀凭证内部核销端点（本变更 8.1；设计与裁决 {@code design.md} D6）。
 *
 * <p><b>一个端点</b>：{@code POST /prod/internal/seckill/vouchers/{voucher}/consume}，服务端间通道
 * （TRADE → PROD 直连，不经网关）。前端接口仍是 {@code /prod/seckill/activities/**}
 * （{@link SeckillController}），本类不向 {@code paths} 增加任何前端 operation。</p>
 *
 * <p><b>鉴权</b>：服务端间凭据 {@code X-Internal-Token}，由
 * {@code infrastructure/web/InternalTokenFilter} 在 {@code /prod/internal/**} 前缀上校验
 * （注册在 {@code config/ProdInternalFilterConfiguration}，本类<b>不重复实现</b>）；
 * 缺失/无效 → {@code 401 + 2001}，请求不会进入本方法。</p>
 *
 * <p><b>网关侧已闭环（2026-11-29）</b>：{@code gateway.internal-paths} 已登记
 * {@code /api/v1/prod/internal/}，网关命中该前缀即 {@code 404 + 3006}、不经路由转发到本服务
 * （见 {@code services/gateway/src/main/resources/application.yml}）；服务侧
 * {@code X-Internal-Token} 的 {@code 401 + 2001} <b>仅作兜底</b>，不是唯一防线。</p>
 *
 * <p><b>薄控制器</b>：一次性核销（单条 Lua 取并删）、凭证有效性、字段解析全在应用层
 * （{@link SeckillVoucherConsumeFlow}）；本类只做路径入参转发与包 {@link Envelope}，
 * 不 import {@code repository} / {@code infrastructure}（G-04）。</p>
 *
 * <p><b>返回</b>：{@code Envelope<SeckillVoucherConsumeView>}，{@code data} 为
 * {@code actId} / {@code itemId} / {@code quantity}；凭证不存在或已核销 → {@code 422 + 3007}
 * （经 {@link GlobalExceptionHandler} 的既有映射，不新增 422 映射）。</p>
 */
@RestController
@RequestMapping("/prod/internal/seckill")
public class InternalSeckillController {

    private final SeckillVoucherConsumeFlow consumeFlow;

    /**
     * @param consumeFlow 凭证核销用例（一次性取并删）
     */
    public InternalSeckillController(SeckillVoucherConsumeFlow consumeFlow) {
        this.consumeFlow = consumeFlow;
    }

    /**
     * 核销一张秒杀凭证（一次性；核销成功即失效）。
     *
     * <p>核销成功的含义是「凭证已被本服务原子取走并由本响应交给调用方」，因此同一凭证的第二次调用
     * 必然 {@code 422 + 3007}——这正是 TRADE 建单前防超卖的那道闸。</p>
     *
     * @param voucher 凭证号（路径参数，{@code skv_} 前缀，≤ {@code 64} 字符）
     * @param request 当前请求（只取 traceId）
     * @return 统一信封包裹的凭证三字段
     */
    @PostMapping("/vouchers/{voucher}/consume")
    public Envelope<SeckillVoucherConsumeView> consume(@PathVariable("voucher") String voucher,
                                                       HttpServletRequest request) {
        SeckillVoucherConsumeOutcome outcome = consumeFlow.consume(voucher);
        return Envelope.ok(
                new SeckillVoucherConsumeView(outcome.actId(), outcome.itemId(), outcome.quantity()),
                TraceId.read(request == null ? null : request.getHeader(TraceId.HEADER_NAME)));
    }
}