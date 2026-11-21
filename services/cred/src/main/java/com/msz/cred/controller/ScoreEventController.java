package com.msz.cred.controller;

import com.msz.common.api.Envelope;
import com.msz.cred.application.score.ScoreEventService;
import com.msz.cred.controller.support.CredRequests;
import com.msz.cred.pojo.bo.ScoreEventResult;
import com.msz.cred.pojo.dto.ScoreEventRequest;
import com.msz.cred.pojo.vo.ScoreEventView;
import jakarta.servlet.http.HttpServletRequest;
import java.time.LocalDateTime;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/**
 * 评分事件上报端点（服务端间 {@code POST /cred/score/events}，契约
 * {@code x-external-interfaces}，openapi.yaml:1177-1216）。
 *
 * <p><b>薄控制器</b>：只做三件事——① 把 {@link ScoreEventRequest} 原样交给应用用例；② 调
 * {@link ScoreEventService}（幂等、夹紧、扣分明细追加都在应用层）；③ 结果映射为
 * {@link ScoreEventView} 并包进 {@link Envelope}，{@code traceId} 只读不生成
 * （{@link CredRequests#traceId}）。不含 Token 判断、不含 SQL、不含业务分支（G-04）。</p>
 *
 * <p><b>鉴权（design D6）</b>：{@code X-Internal-Token} 由 {@code InternalTokenFilter} 在 Filter 层校验，
 * 缺失/不匹配返回 401 且不进入本类；本类<b>不</b>自行校验 Token，也<b>不</b>自己产生 401。</p>
 *
 * <p><b>G-09 / G-14</b>：返回 {@code Envelope<ScoreEventView>}；{@code @RequestBody} 类型以
 * {@code Request} 结尾（07 号 §6.1 C-3）。</p>
 */
@RestController
public class ScoreEventController {

    private final ScoreEventService scoreEventService;

    public ScoreEventController(ScoreEventService scoreEventService) {
        this.scoreEventService = scoreEventService;
    }

    /**
     * 受理一条评分事件（首次生效 / 同 {@code source + bizId} 重放）。
     *
     * @param request 服务端间报文（契约六个字段均必填）
     * @param http    当前请求（只用于读取 traceId）
     * @return 统一信封 + {@link ScoreEventView}（写后分数与版本快照）
     */
    @PostMapping("/cred/score/events")
    public Envelope<ScoreEventView> report(@RequestBody ScoreEventRequest request,
                                           HttpServletRequest http) {
        ScoreEventResult result = scoreEventService.report(request, LocalDateTime.now());
        return Envelope.ok(
                new ScoreEventView(result.subjectId(), result.subjectType(), result.score(),
                        result.version(), result.updatedAt()),
                CredRequests.traceId(http));
    }
}