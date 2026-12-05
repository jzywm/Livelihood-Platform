package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.web.TraceId;
import com.msz.prod.application.supplier.SupplierPickupQuery;
import com.msz.prod.pojo.bo.SupplierPickup;
import com.msz.prod.pojo.bo.SupplierPickupPoint;
import com.msz.prod.pojo.vo.SupplierPickupPointView;
import com.msz.prod.pojo.vo.SupplierPickupView;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 供应商取货点内部读端点（本变更 2.2；设计 {@code design.md} D1，口径 C-21）。
 *
 * <p><b>一个端点</b>：{@code GET /prod/internal/suppliers/{supplierId}/pickup}，服务端间通道
 * （TRADE → PROD 直连，不经网关）。前端永不调用：本端点<b>不进 {@code paths}</b>，只在
 * {@code services/prod/docs/openapi.yaml} 的 {@code x-external-interfaces.endpoints} 登记
 * （不新增公开 operation、不改公开 operation 计数）。</p>
 *
 * <p><b>鉴权</b>：服务端间凭据 {@code X-Internal-Token}，由
 * {@code infrastructure/web/InternalTokenFilter} 在 {@code /prod/internal/**} 前缀上校验
 * （注册在 {@code config/ProdInternalFilterConfiguration}，本类<b>不重复实现</b>）；
 * 缺失/无效/未配置 Token → {@code 401 + 2001}，请求不会进入本方法。</p>
 *
 * <p><b>响应</b>：{@code Envelope<SupplierPickupView>}，{@code data} 为
 * {@code {supplierId, status, pickup}}，{@code pickup} 三项齐备时为对象、未登记（含部分登记）时为
 * {@code null}（该键<b>必须输出</b>，调用方据此判「无取货点」）；查无绑定行 →
 * {@code 404 + 3006}（经 {@link GlobalExceptionHandler} 既有映射，不新增错误码）；
 * {@code status=DISABLED} 按契约原样返回，<b>不视为未绑定</b>（由调用方 fail-closed）。</p>
 *
 * <p><b>薄控制器</b>：取绑定、多行裁决、三列齐备判定与入参校验全在应用层
 * （{@link SupplierPickupQuery}）；本类只做路径入参转发、用例输出到视图的字段搬运与包
 * {@link Envelope}，不 import {@code repository} / {@code infrastructure}（G-04）。</p>
 */
@RestController
@RequestMapping("/prod/internal/suppliers")
public class InternalSupplierPickupController {

    private final SupplierPickupQuery supplierPickupQuery;

    /**
     * @param supplierPickupQuery 取货点读取用例
     */
    public InternalSupplierPickupController(SupplierPickupQuery supplierPickupQuery) {
        this.supplierPickupQuery = supplierPickupQuery;
    }

    /**
     * 读取该供应商的绑定状态与取货点坐标（只读，幂等）。
     *
     * @param supplierId 供应商编号（路径参数，{@code s_} 前缀）
     * @param request    当前请求（只取 traceId）
     * @return 统一信封包裹的 {@code supplierId} / {@code status} / {@code pickup}
     */
    @GetMapping("/{supplierId}/pickup")
    public Envelope<SupplierPickupView> pickup(@PathVariable("supplierId") String supplierId,
                                               HttpServletRequest request) {
        SupplierPickup result = supplierPickupQuery.load(supplierId);
        return Envelope.ok(
                new SupplierPickupView(result.supplierId(), result.status(), toView(result.pickup())),
                TraceId.read(request == null ? null : request.getHeader(TraceId.HEADER_NAME)));
    }

    /** 用例层已保证「三列齐备才非 null」，这里只搬字段、不补默认值、不做精度转换。 */
    private static SupplierPickupPointView toView(SupplierPickupPoint point) {
        return point == null ? null : new SupplierPickupPointView(point.detail(), point.lng(), point.lat());
    }
}