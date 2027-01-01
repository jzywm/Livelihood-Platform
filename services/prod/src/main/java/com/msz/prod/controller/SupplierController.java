package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.web.TraceId;
import com.msz.prod.application.supplier.SupplierProfileQuery;
import com.msz.prod.application.supplier.SupplierMineQuery;
import com.msz.prod.controller.support.MarketItemViewMapper;
import com.msz.prod.controller.support.SupplierProfileViewMapper;
import com.msz.prod.controller.support.AccountHeader;
import com.msz.prod.pojo.bo.SupplierMineBinding;
import com.msz.prod.pojo.bo.SupplierProfileAggregate;
import com.msz.prod.pojo.vo.MarketItemView;
import com.msz.prod.pojo.vo.SupplierMineView;
import com.msz.prod.pojo.vo.SupplierProfileResultView;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 供应商主页读接口：{@code GET /prod/suppliers/{supplierId}}（契约 tag {@code supplier}）。
 *
 * <p>返回 {@code supplierProfile} / {@code creditDims} / {@code qualifications} / {@code items}；
 * {@code qualifications} 无权威数据源，固定空数组 {@code []}（C-09 已废弃，task 6.4）。
 * {@code supplierId} 在 {@code supplier_binding} 查无 → 404 + 3006（契约只声明 404）。</p>
 *
 * <p>返回类型为 {@code Envelope<*View>}，最内层类型以 {@code View} 结尾（G-09 / G-14）。</p>
 */
@RestController
@RequestMapping("/prod/suppliers")
public class SupplierController {

    private final SupplierProfileQuery supplierProfileQuery;

    private final SupplierMineQuery supplierMineQuery;

    /**
     * @param supplierProfileQuery 供应商主页聚合用例
     * @param supplierMineQuery    本人供应商绑定查询用例
     */
    public SupplierController(SupplierProfileQuery supplierProfileQuery,
                              SupplierMineQuery supplierMineQuery) {
        this.supplierProfileQuery = supplierProfileQuery;
        this.supplierMineQuery = supplierMineQuery;
    }

    /**
     * 本人供应商绑定（{@code GET /prod/suppliers/mine}）。
     *
     * <p>字面量路径必须声明在 {@code /{supplierId}} 之前，避免 {@code mine} 被当作供应商号解析；
     * 无 ACTIVE 绑定 → {@code 403 + 2002}；只读不写绑定行。</p>
     */
    @GetMapping("/mine")
    public Envelope<SupplierMineView> mine(HttpServletRequest request) {
        long accountId = AccountHeader.accountId(request);
        SupplierMineBinding binding = supplierMineQuery.load(accountId);
        return Envelope.ok(new SupplierMineView(binding.supplierId()),
                TraceId.read(request == null ? null : request.getHeader(TraceId.HEADER_NAME)));
    }

    /** 供应商主页聚合。 */
    @GetMapping("/{supplierId}")
    public Envelope<SupplierProfileResultView> profile(@PathVariable("supplierId") String supplierId,
                                                       HttpServletRequest request) {
        SupplierProfileAggregate aggregate = supplierProfileQuery.load(supplierId);
        List<MarketItemView> items = MarketItemViewMapper.toViews(aggregate.items());
        SupplierProfileResultView data = new SupplierProfileResultView(
                SupplierProfileViewMapper.toView(aggregate.profile()),
                SupplierProfileViewMapper.toViews(aggregate.creditDims()),
                List.of(),
                items);
        return Envelope.ok(data, TraceId.read(
                request == null ? null : request.getHeader(TraceId.HEADER_NAME)));
    }
}
