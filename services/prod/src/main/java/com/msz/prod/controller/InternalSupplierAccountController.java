package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.web.TraceId;
import com.msz.prod.application.supplier.SupplierAccountQuery;
import com.msz.prod.pojo.bo.SupplierAccountBinding;
import com.msz.prod.pojo.vo.SupplierAccountView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 卖家账户权威映射内部读端点（本变更 7.1；设计 {@code design.md} D5，口径 C-19）。
 *
 * <p><b>一个端点</b>：{@code GET /prod/internal/suppliers/{supplierId}/account}，服务端间通道
 * （TRADE → PROD 直连，不经网关）。前端永不调用：本端点<b>不进 {@code paths}</b>，只在
 * {@code services/prod/docs/openapi.yaml} 的 {@code x-external-interfaces.endpoints} 登记
 * （契约已由前一组合并，本类<b>不改契约</b>）。</p>
 *
 * <p><b>鉴权</b>：服务端间凭据 {@code X-Internal-Token}，由
 * {@code infrastructure/web/InternalTokenFilter} 在 {@code /prod/internal/**} 前缀上校验
 * （注册在 {@code config/ProdInternalFilterConfiguration}，本类<b>不重复实现</b>）；
 * 缺失/无效/未配置 Token → {@code 401 + 2001}，请求不会进入本方法。网关侧
 * {@code gateway.internal-paths} 已登记 {@code /api/v1/prod/internal/}，命中即 {@code 404 + 3006}、
 * 不经路由转发到本服务，服务侧 401 <b>仅作兜底</b>。</p>
 *
 * <p><b>响应</b>：{@code Envelope<SupplierAccountView>}，{@code data} 只有 {@code accountId} 与
 * {@code status} 两个字段，<b>与契约逐字一致、不加包装</b>；{@code status=DISABLED} 视同未绑定，
 * 由调用方 fail-closed（TRADE 侧 {@code 504 + 5002} 且不落单）。查无绑定行 →
 * {@code 404 + 3006}（经 {@link GlobalExceptionHandler} 既有映射，不新增错误码）。</p>
 *
 * <p><b>薄控制器</b>：取绑定、多条 {@code ACTIVE} 的取值裁决与 WARN、入参校验全在应用层
 * （{@link SupplierAccountQuery}）；本类只做路径入参转发与包 {@link Envelope}，不 import
 * {@code repository} / {@code infrastructure}（G-04）。</p>
 */
@RestController
@RequestMapping("/prod/internal/suppliers")
public class InternalSupplierAccountController {

    private final SupplierAccountQuery supplierAccountQuery;

    /**
     * @param supplierAccountQuery 卖家账户映射读取用例
     */
    public InternalSupplierAccountController(SupplierAccountQuery supplierAccountQuery) {
        this.supplierAccountQuery = supplierAccountQuery;
    }

    /**
     * 读取该供应商的绑定账户号与绑定状态（只读，幂等）。
     *
     * @param supplierId 供应商编号（路径参数，{@code s_} 前缀）
     * @param request    当前请求（只取 traceId）
     * @return 统一信封包裹的 {@code accountId} / {@code status}
     */
    @GetMapping("/{supplierId}/account")
    public Envelope<SupplierAccountView> account(@PathVariable("supplierId") String supplierId,
                                                 HttpServletRequest request) {
        SupplierAccountBinding binding = supplierAccountQuery.load(supplierId);
        return Envelope.ok(
                new SupplierAccountView(String.valueOf(binding.accountId()), binding.status()),
                TraceId.read(request == null ? null : request.getHeader(TraceId.HEADER_NAME)));
    }
}