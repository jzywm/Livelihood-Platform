package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.PageResult;
import com.msz.common.web.TraceId;
import com.msz.prod.application.inquiry.InquiryFlow;
import com.msz.prod.application.inquiry.InquiryInboxQuery;
import com.msz.prod.controller.support.AccountHeader;
import com.msz.prod.controller.support.InquiryViewMapper;
import com.msz.prod.pojo.bo.InquiryCreated;
import com.msz.prod.pojo.bo.InquiryPage;
import com.msz.prod.pojo.dto.InquiryCreateBody;
import com.msz.prod.pojo.vo.InquiryItemView;
import com.msz.prod.pojo.vo.InquiryResultView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 询价接口控制器（契约 tag {@code favorite} 下的两个询价 operation）：
 * {@code POST /prod/inquiries}、{@code GET /prod/inquiries}。
 *
 * <p><b>收件箱归属</b>：{@code supplier_id} 只由 {@code application/support/SupplierBindingResolver}
 * 从 {@code X-User-Id} 解析——本控制器<b>刻意不声明 {@code supplierId} 查询参数</b>，
 * 客户端即使拼上该参数也不会参与过滤（R-03 数据隔离，design D13）。</p>
 *
 * <p><b>只读收件箱</b>：契约没有回应写接口，本控制器不提供 {@code PENDING → RESPONDED} 的写入口
 * （D2 = A2；{@code InquiryRules} 只收敛状态位与 {@code responded_at} 输出口径）。</p>
 *
 * <p><b>返回类型</b>（G-09 / G-14）：只返回 {@code Envelope<*View>} /
 * {@code Envelope<PageResult<*View>>}。</p>
 */
@RestController
@RequestMapping("/prod/inquiries")
public class InquiryController {

    private final InquiryFlow inquiryFlow;

    private final InquiryInboxQuery inquiryInboxQuery;

    /**
     * @param inquiryFlow       询价创建用例
     * @param inquiryInboxQuery 供应商收件箱用例
     */
    public InquiryController(InquiryFlow inquiryFlow, InquiryInboxQuery inquiryInboxQuery) {
        this.inquiryFlow = inquiryFlow;
        this.inquiryInboxQuery = inquiryInboxQuery;
    }

    /** 创建询价（{@code POST /prod/inquiries}）：返回 {@code inquiryId} + {@code PENDING}。 */
    @PostMapping
    public Envelope<InquiryResultView> create(@RequestBody InquiryCreateBody body,
                                              HttpServletRequest request) {
        long accountId = AccountHeader.accountId(request);
        InquiryCreated created = inquiryFlow.create(accountId, body);
        return Envelope.ok(new InquiryResultView(created.inquiryId(), created.status()),
                traceId(request));
    }

    /** 供应商询价收件箱（{@code GET /prod/inquiries}）：只返回本人收到的询价，可按状态筛选。 */
    @GetMapping
    public Envelope<PageResult<InquiryItemView>> inbox(
            @RequestParam(name = "page", required = false) Integer page,
            @RequestParam(name = "pageSize", required = false) Integer pageSize,
            @RequestParam(name = "status", required = false) String status,
            HttpServletRequest request) {
        long accountId = AccountHeader.accountId(request);
        InquiryPage result = inquiryInboxQuery.list(accountId, status, page, pageSize);
        PageResult<InquiryItemView> data = new PageResult<>(
                result.items().stream().map(InquiryViewMapper::toView).toList(),
                result.total(), result.page(), result.pageSize());
        return Envelope.ok(data, traceId(request));
    }

    /** traceId 只读取、不生成（design D14）。 */
    private static String traceId(HttpServletRequest request) {
        return TraceId.read(request == null ? null : request.getHeader(TraceId.HEADER_NAME));
    }
}