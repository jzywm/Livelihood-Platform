package com.msz.trade.infrastructure.client;

import com.fasterxml.jackson.annotation.JsonInclude;
import com.msz.common.api.ErrorCode;
import com.msz.trade.application.port.ProfileEventCommand;
import com.msz.trade.application.port.ProfileEventPort;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.MediaType;
import org.springframework.web.client.RestClient;

/**
 * PROFILE 行为事件客户端（任务 5.3）：{@link ProfileEventPort} 的唯一生产实现。
 *
 * <p><b>被调契约</b>：{@code POST /profile/internal/events}（C-14 / {@code P-29}）。报文只允许六个
 * 字段（{@code additionalProperties: false}）：{@code accountId / eventId / eventType / topicKey /
 * objectId / ts}；本类逐项映射 {@link ProfileEventCommand}，<b>只发这六个字段</b>，
 * {@code bizId} 原样作为 {@code eventId}（幂等键），不夹带任何自由文本（R-06）。</p>
 *
 * <p><b>失败语义 = best-effort</b>（design D11 / Ruling 2 / spec「上报失败不阻断」）：CRED/PROFILE
 * 超时、{@code 5xx}、连接失败、响应不可解析，本类都<b>只记 WARN、不抛出</b>；下单 / 支付 / 验收
 * 主流程不受影响（{@code P-29}）。命令缺必填字段（PROFILE 契约必填 {@code topicKey}）时只记 WARN
 * 并跳过——不发送必被 {@code 400 + 1002} 拒收的报文，也不自拟品类码。</p>
 *
 * <p><b>鉴权</b>：{@code X-Internal-Token}（E-44，未配置不发）+ {@code X-Request-Id}；
 * <b>不是</b> Bearer，不转发 {@code X-User-*}。</p>
 *
 * <p><b>日志可辨识文本</b>：失败固定含「PROFILE 行为事件上报失败」，并带 {@code bizId}。</p>
 */
public class ProfileEventClient implements ProfileEventPort {

    /** 契约路径（服务内形态；网关命中内部前缀直接 404，本服务直连）。 */
    static final String EVENTS_PATH = "/profile/internal/events";

    private static final Logger log = LoggerFactory.getLogger(ProfileEventClient.class);

    private final RestClient restClient;

    private final String internalToken;

    /**
     * @param restClient    已绑定 PROFILE base URL 与读超时的客户端（由 {@code config/} 装配）
     * @param internalToken 内部 Token（可空；空则不发 {@code X-Internal-Token}）
     */
    public ProfileEventClient(RestClient restClient, String internalToken) {
        this.restClient = restClient;
        this.internalToken = internalToken;
    }

    @Override
    public void publish(ProfileEventCommand cmd) {
        try {
            String missing = missingField(cmd);
            if (missing != null) {
                log.warn("PROFILE 行为事件未上报：命令字段缺失 {}（best-effort 跳过，不阻断交易） bizId={}",
                        missing, cmd == null ? "" : cmd.bizId());
                return;
            }
            ProfileEnvelope envelope = restClient.post()
                    .uri(EVENTS_PATH)
                    .headers(headers -> OutboundHeaders.applyInternal(headers, internalToken))
                    .contentType(MediaType.APPLICATION_JSON)
                    .body(new BehaviorEventBody(
                            cmd.userId().trim(),
                            cmd.bizId().trim(),
                            cmd.eventType().trim(),
                            cmd.topicKey().trim(),
                            blankToNull(cmd.objectId()),
                            cmd.occurredAt().toString()))
                    .retrieve()
                    .body(ProfileEnvelope.class);
            if (envelope != null && envelope.code() != ErrorCode.OK) {
                log.warn("PROFILE 行为事件上报失败（已降级，不阻断交易） bizId={} code={}",
                        cmd.bizId(), envelope.code());
            }
        } catch (Exception e) {
            // best-effort：超时 / 连接失败 / 5xx / 响应不可解析一律吞掉
            log.warn("PROFILE 行为事件上报失败（已降级，不阻断交易） bizId={} cause={}",
                    cmd == null ? "" : cmd.bizId(), e.toString());
        }
    }

    /** 返回第一个缺失的契约必填字段名；齐全返回 {@code null}。 */
    private static String missingField(ProfileEventCommand cmd) {
        if (cmd == null) {
            return "cmd";
        }
        if (cmd.userId() == null || cmd.userId().isBlank()) {
            return "userId";
        }
        if (cmd.eventType() == null || cmd.eventType().isBlank()) {
            return "eventType";
        }
        if (cmd.bizId() == null || cmd.bizId().isBlank()) {
            return "bizId";
        }
        if (cmd.occurredAt() == null) {
            return "occurredAt";
        }
        if (cmd.topicKey() == null || cmd.topicKey().isBlank()) {
            return "topicKey";
        }
        return null;
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.trim();
    }

    /** PROFILE 统一信封（只取业务码）。 */
    private record ProfileEnvelope(int code) {
    }

    /** PROFILE 内部行为事件报文（只含契约声明的六个字段；null 字段不输出）。 */
    @JsonInclude(JsonInclude.Include.NON_NULL)
    private record BehaviorEventBody(
            String accountId,
            String eventId,
            String eventType,
            String topicKey,
            String objectId,
            String ts) {
    }
}
