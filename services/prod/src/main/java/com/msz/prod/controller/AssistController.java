package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.web.TraceId;
import com.msz.prod.application.assist.AssistQuery;
import com.msz.prod.controller.support.AssistViewMapper;
import com.msz.prod.pojo.bo.AssistCandidateSet;
import com.msz.prod.pojo.dto.AssistRequestBody;
import com.msz.prod.pojo.vo.AssistResultView;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 采购决策辅助接口：{@code POST /prod/assist}（契约 tag {@code assist}）。
 *
 * <p>只做撮合与信息辅助：候选收敛（在售 + 信用分 ≥80 + {@code trustOnly}）在
 * {@code application/assist/AssistQuery}；控制器不参与定价、不代下单、不硬凑候选（R-08）。
 * 请求体类型 {@link AssistRequestBody} 以 {@code Body} 结尾（G-10）。</p>
 *
 * <p>返回类型 {@code Envelope<*View>}，最内层类型以 {@code View} 结尾（G-09 / G-14）。</p>
 */
@RestController
@RequestMapping("/prod/assist")
public class AssistController {

    private final AssistQuery assistQuery;

    /**
     * @param assistQuery 决策辅助用例
     */
    public AssistController(AssistQuery assistQuery) {
        this.assistQuery = assistQuery;
    }

    /** 采购需求 → 候选收敛 + 横向对比。 */
    @PostMapping
    public Envelope<AssistResultView> assist(@Valid @RequestBody AssistRequestBody body,
                                             HttpServletRequest request) {
        AssistCandidateSet result = assistQuery.assist(body);
        return Envelope.ok(AssistViewMapper.toView(result), TraceId.read(
                request == null ? null : request.getHeader(TraceId.HEADER_NAME)));
    }
}