package com.msz.cred.controller;

import com.msz.common.api.Envelope;
import com.msz.cred.application.score.SupplierScoreService;
import com.msz.cred.controller.support.CredRequests;
import com.msz.cred.pojo.bo.ScoreDimItem;
import com.msz.cred.pojo.bo.SupplierScoreResult;
import com.msz.cred.pojo.dto.SupplierScoreRequest;
import com.msz.cred.pojo.vo.ScoreDimView;
import com.msz.cred.pojo.vo.SupplierScoreView;
import jakarta.servlet.http.HttpServletRequest;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 供应商信用分回写端点（CRED-15，契约 {@code x-external-interfaces} 的
 * {@code POST /cred/score/supplier}，openapi.yaml:1217-1255；服务端间接口，前端永不调用）。
 *
 * <p><b>鉴权在 Filter 层（design D6 + 任务 6.1）</b>：{@code X-Internal-Token} 由
 * {@code config/CredFilterConfiguration} 注册的 {@code InternalTokenFilter} 挂在本路径上校验，缺失/不匹配
 * 由过滤器直接写 401 + 2001 并<b>不触库</b>。因此本类（与 {@link SupplierScoreService}）：
 * <b>不</b>读取 {@code X-Internal-Token}、<b>不</b>判 401、<b>不</b>调用
 * {@link CredRequests#authContext}——内部接口的调用方（TRACE）没有 {@code X-User-*} 身份头，若在此处再做
 * 身份判定就会把合法回写误判成 401。</p>
 *
 * <p><b>薄控制器（G-04）</b>：只做「① 取 traceId；② 调应用用例；③ 结果 → {@code *View}；
 * ④ 包 {@link Envelope}」。不含校验分支、不含 SQL、不含事务，不 import {@code repository} /
 * {@code infrastructure} / {@code domain/model} / {@code domain/service}。</p>
 *
 * <p><b>响应</b>：{@code Envelope<SupplierScoreView>}（G-14）；契约未定义 {@code data} 结构，视图为落库值
 * 回显，与 {@code GET /cred/scores/{supplierId}} 的 {@code score} / {@code dims} 同源。</p>
 */
@RestController
public class SupplierScoreController {

    private final SupplierScoreService supplierScoreService;

    public SupplierScoreController(SupplierScoreService supplierScoreService) {
        this.supplierScoreService = supplierScoreService;
    }

    /**
     * 供应商信用分回写（幂等覆盖，不新增主体行）。
     *
     * @param request 契约报文（{@code supplierId} / {@code score} / {@code dims} 必填，{@code trusted} 可选）
     * @param http    当前请求（只用它读 traceId，读不到不生成、不拒绝）
     * @return 统一信封 + 落库值回显
     */
    @PostMapping("/cred/score/supplier")
    public Envelope<SupplierScoreView> writeBack(@RequestBody SupplierScoreRequest request,
                                                 HttpServletRequest http) {
        SupplierScoreResult result = supplierScoreService.writeBack(request, LocalDateTime.now());
        return Envelope.ok(
                new SupplierScoreView(result.supplierId(), result.score(), toDimViews(result.dims()),
                        result.trusted(), result.updatedAt()),
                CredRequests.traceId(http));
    }

    private static List<ScoreDimView> toDimViews(List<ScoreDimItem> dims) {
        List<ScoreDimView> views = new ArrayList<>(dims.size());
        for (ScoreDimItem dim : dims) {
            views.add(new ScoreDimView(dim.name(), dim.weight(), dim.score()));
        }
        return List.copyOf(views);
    }
}