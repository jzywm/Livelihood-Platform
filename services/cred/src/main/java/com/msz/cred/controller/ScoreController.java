package com.msz.cred.controller;

import com.msz.common.api.Envelope;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.application.score.ScoreMineService;
import com.msz.cred.application.score.ScoreQueryService;
import com.msz.cred.controller.support.CredRequests;
import com.msz.cred.pojo.bo.CreditScoreSummary;
import com.msz.cred.pojo.bo.ScoreDeductionItem;
import com.msz.cred.pojo.bo.ScoreDimItem;
import com.msz.cred.pojo.vo.CreditScoreView;
import com.msz.cred.pojo.vo.ScoreDeductionView;
import com.msz.cred.pojo.vo.ScoreDimView;
import com.msz.cred.pojo.vo.ScoreMineView;
import jakarta.servlet.http.HttpServletRequest;
import java.util.ArrayList;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

/**
 * 信用分查询端点（契约 {@code score} tag 的两个前端 operation）。
 *
 * <ul>
 *   <li>{@code GET /cred/scores/{subjectId}}（CRED-12，openapi.yaml:498）：按主体号返回
 *       {@code score} / {@code dims} / {@code updatedAt}；主体不存在 → 3006。</li>
 *   <li>{@code GET /cred/score/mine}（CRED-13，openapi.yaml:529）：按登录主体自动定位，返回
 *       信用分 + 可申诉的 {@code deductions}。</li>
 * </ul>
 *
 * <p><b>薄控制器（G-04）</b>：只做四件事——① 把路径业务号原值交给应用用例（前缀解析与 1002 口径的唯一
 * 出处是 {@code domain/support/BusinessNo}，{@link CredRequests#subjectId} 与它同源）；② 取鉴权上下文
 * （{@link CredRequests#authContext}，缺失 → 2001）；③ 调应用用例；④ 结果 → {@link Envelope} +
 * {@code *View}。不含 SQL、不含事务、不含业务判断；
 * 不 import {@code repository} / {@code infrastructure} / {@code domain/model}。</p>
 *
 * <p><b>不接受身份入参（CRED-13）</b>：{@code /cred/score/mine} 的方法签名只有请求对象——
 * 没有 {@code accountId} / {@code subjectId} 查询参数，身份唯一来源是过滤器写入的
 * {@link AuthContext}；调用方在 query string 里附带任何身份参数都不会参与定位。</p>
 *
 * <p><b>traceId</b>：只读取不生成（{@link CredRequests#traceId}）。</p>
 */
@RestController
public class ScoreController {

    private final ScoreQueryService scoreQueryService;
    private final ScoreMineService scoreMineService;

    public ScoreController(ScoreQueryService scoreQueryService, ScoreMineService scoreMineService) {
        this.scoreQueryService = scoreQueryService;
        this.scoreMineService = scoreMineService;
    }

    /**
     * 信用分构成查询（CRED-12）。
     *
     * @param subjectId 契约路径入参（{@code m_} / {@code p_} 前缀或纯数字；前缀只用于路由，主体类型
     *                  以 {@code credit_score.subject_type} 为权威）
     * @return 统一信封 + {@link CreditScoreView}
     */
    @GetMapping("/cred/scores/{subjectId}")
    public Envelope<CreditScoreView> score(@PathVariable("subjectId") String subjectId,
                                           HttpServletRequest request) {
        CreditScoreSummary summary = scoreQueryService.query(subjectId);
        return Envelope.ok(toView(summary), CredRequests.traceId(request));
    }

    /**
     * 我的信用分（CRED-13）：无任何身份入参，按登录主体定位；无档案 → 3006。
     *
     * @return 统一信封 + {@link ScoreMineView}（含 {@code deductions}）
     */
    @GetMapping("/cred/score/mine")
    public Envelope<ScoreMineView> mine(HttpServletRequest request) {
        AuthContext authContext = CredRequests.authContext(request);
        return Envelope.ok(toMineView(scoreMineService.mine(authContext)),
                CredRequests.traceId(request));
    }

    private static CreditScoreView toView(CreditScoreSummary summary) {
        return new CreditScoreView(summary.subjectId(), summary.subjectType(), summary.score(),
                toDimViews(summary.dims()), summary.updatedAt());
    }

    private static ScoreMineView toMineView(CreditScoreSummary summary) {
        return new ScoreMineView(summary.subjectId(), summary.subjectType(), summary.score(),
                toDimViews(summary.dims()), summary.updatedAt(),
                toDeductionViews(summary.deductions()));
    }

    private static List<ScoreDimView> toDimViews(List<ScoreDimItem> dims) {
        List<ScoreDimView> views = new ArrayList<>(dims.size());
        for (ScoreDimItem dim : dims) {
            views.add(new ScoreDimView(dim.name(), dim.weight(), dim.score()));
        }
        return List.copyOf(views);
    }

    private static List<ScoreDeductionView> toDeductionViews(List<ScoreDeductionItem> deductions) {
        List<ScoreDeductionView> views = new ArrayList<>(deductions.size());
        for (ScoreDeductionItem deduction : deductions) {
            views.add(new ScoreDeductionView(deduction.reason(), deduction.points(),
                    deduction.at(), deduction.appealable()));
        }
        return List.copyOf(views);
    }
}