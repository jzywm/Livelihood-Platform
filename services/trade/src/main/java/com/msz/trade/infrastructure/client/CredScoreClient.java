package com.msz.trade.infrastructure.client;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.msz.common.api.ErrorCode;
import com.msz.trade.application.port.CredScorePort;
import com.msz.trade.application.port.ReviewScoreCommand;
import java.math.BigDecimal;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.web.client.RestClient;

/**
 * CRED 评分事件客户端（任务 5.2）：{@link CredScorePort} 的唯一生产实现。
 *
 * <p><b>被调契约</b>：{@code POST /cred/score/events}（C-13，服务端间直连）。报文六字段全必填，
 * 本类固定 {@code source=TRADE}、{@code eventType=TRADE_REVIEW}，其余四个字段来自
 * {@link ReviewScoreCommand}：{@code subjectId} / {@code subjectType} / {@code points} /
 * {@code bizId}（{@code bizId} = 互评号，CRED 的幂等键，原样进入请求体）。</p>
 *
 * <p><b>失败语义 = best-effort</b>（design D11 / Ruling 2 / spec「CRED 不可用不阻断」）：
 * 无论 CRED 返回 {@code 5xx}、读超时、连接失败、响应体不可解析，本类都<b>只记 WARN、不抛出</b>；
 * 互评是既成事实，不回滚、不把接口变成 {@code 5xx}（{@code P-25}）。命令不完整时同样只记 WARN
 * 并跳过（不拼一个必被 CRED 拒收的报文）。</p>
 *
 * <p><b>鉴权</b>：{@code X-Internal-Token}（E-44，未配置不发）+ {@code X-Request-Id}；
 * <b>不是</b> Bearer，不转发 {@code X-User-*}（内部 operation 只认内部 Token）。</p>
 *
 * <p><b>日志可辨识文本</b>：失败固定含「CRED 评分事件上报失败」，并带 {@code bizId} 便于按互评号回查。</p>
 */
public class CredScoreClient implements CredScorePort {

    /** 契约路径（C-13；服务内形态）。 */
    static final String SCORE_EVENT_PATH = "/cred/score/events";

    /** 来源服务（C-13 固定值，不由调用方给，避免传错）。 */
    static final String SOURCE = "TRADE";

    /** 交易互评事件类型（C-13 建议枚举中的 TRADE 档）。 */
    static final String EVENT_TYPE = "TRADE_REVIEW";

    private static final Logger log = LoggerFactory.getLogger(CredScoreClient.class);

    private final RestClient restClient;

    private final String internalToken;

    /**
     * @param restClient    已绑定 CRED base URL 与读超时的客户端（由 {@code config/} 装配）
     * @param internalToken 内部 Token（可空；空则不发 {@code X-Internal-Token}）
     */
    public CredScoreClient(RestClient restClient, String internalToken) {
        this.restClient = restClient;
        this.internalToken = internalToken;
    }

    @Override
    public void publishReviewScore(ReviewScoreCommand cmd) {
        try {
            String missing = missingField(cmd);
            if (missing != null) {
                log.warn("CRED 评分事件未上报：命令字段缺失 {}（best-effort 跳过，不回滚互评） bizId={}",
                        missing, cmd == null ? "" : cmd.bizId());
                return;
            }
            CredEnvelope envelope = restClient.post()
                    .uri(SCORE_EVENT_PATH)
                    .headers(headers -> OutboundHeaders.applyInternal(headers, internalToken))
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(new ScoreEventBody(
                            cmd.subjectId().trim(),
                            cmd.subjectType().trim(),
                            EVENT_TYPE,
                            cmd.points(),
                            SOURCE,
                            cmd.bizId().trim()))
                    .retrieve()
                    .body(CredEnvelope.class);
            if (envelope != null && envelope.code() != ErrorCode.OK) {
                log.warn("CRED 评分事件上报失败（已降级，不回滚互评） bizId={} code={}",
                        cmd.bizId(), envelope.code());
            }
        } catch (Exception e) {
            // best-effort：超时 / 连接失败 / 5xx / 响应不可解析一律吞掉，互评主流程不受影响
            log.warn("CRED 评分事件上报失败（已降级，不回滚互评） bizId={} source={} cause={}",
                    cmd == null ? "" : cmd.bizId(), SOURCE, e.toString());
        }
    }

    /** 返回第一个缺失的必填字段名；齐全返回 {@code null}。 */
    private static String missingField(ReviewScoreCommand cmd) {
        if (cmd == null) {
            return "cmd";
        }
        if (cmd.subjectId() == null || cmd.subjectId().isBlank()) {
            return "subjectId";
        }
        if (cmd.subjectType() == null || cmd.subjectType().isBlank()) {
            return "subjectType";
        }
        if (cmd.points() == null) {
            return "points";
        }
        if (cmd.bizId() == null || cmd.bizId().isBlank()) {
            return "bizId";
        }
        return null;
    }

    /** CRED 统一信封（只取业务码）。 */
    private record CredEnvelope(int code) {
    }

    /** CRED 评分事件报文（六字段全必填；null 字段不输出，避免出现契约外形状）。 */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private record ScoreEventBody(
            String subjectId,
            String subjectType,
            String eventType,
            BigDecimal points,
            String source,
            String bizId) {
    }
}
