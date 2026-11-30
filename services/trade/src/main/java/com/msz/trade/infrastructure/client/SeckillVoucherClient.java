package com.msz.trade.infrastructure.client;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.port.SeckillVoucherCommand;
import com.msz.trade.application.port.SeckillVoucherPort;
import com.msz.trade.application.port.SeckillVoucherResult;
import com.msz.trade.domain.support.TradeBusinessException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.MediaType;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * PROD 秒杀凭证核销客户端（任务 8.2）：{@link SeckillVoucherPort} 的唯一生产实现。
 *
 * <p><b>被调契约</b>（{@code services/prod/docs/openapi.yaml} 的
 * {@code POST /prod/internal/seckill/vouchers/{voucher}/consume}，C-18）：
 * 成功 → {@code Envelope<{actId, itemId, quantity}>}；失败语义见类尾映射表。
 * 一次性的保证在 PROD 侧（单条 Lua 原子取删），本类<b>不做</b>任何本地已用标记——
 * 跨域读删他人 Redis 键会把 PROD 的内部结构变成事实契约（design D6 不选备选①）。</p>
 *
 * <h2>失败映射（Ruling 5）</h2>
 * <table border="1">
 *   <caption>HTTP / 业务码 → TRADE 错误</caption>
 *   <tr><th>PROD 响应</th><th>TRADE 抛出</th><th>理由</th></tr>
 *   <tr><td>{@code 422}（业务码 3007）/ {@code 404}</td><td>{@code 3007}</td>
 *       <td>凭证不存在 / 已核销 / 已过期 / 件数坏 —— 业务性失败，与契约「校验失败按 3007」一致</td></tr>
 *   <tr><td>{@code 401} / 其它 {@code 4xx}</td><td>{@code 5002}</td>
 *       <td>内部凭据错 / 契约不符是部署问题，不能伪装成「凭证无效」让买家重试下单</td></tr>
 *   <tr><td>读超时 / 连不上</td><td>{@code 5002}</td><td>fail-closed：未确认核销成功不得建单</td></tr>
 *   <tr><td>{@code 5xx}</td><td>{@code 5002}</td><td>同上（PROD 5xx 时凭证可能已被取走，重试风险由调用方承担）</td></tr>
 *   <tr><td>信封 {@code code=3007}</td><td>{@code 3007}</td><td>同 422 口径（PROD 既有映射，不新增错误码）</td></tr>
 *   <tr><td>信封其它非 0 / data 缺失</td><td>{@code 5002}</td><td>响应不可信，不能当成核销成功</td></tr>
 * </table>
 *
 * <p><b>鉴权</b>：{@code X-Internal-Token}（E-44，与 PROD ``PROD_INTERNAL_TOKEN`` 同值，E-50）+
 * {@code X-Request-Id}；<b>不是</b> Bearer，不转发 {@code X-User-*}（内部 operation 只认内部 Token）。</p>
 *
 * <p><b>券已消费不可回滚</b>：本类成功返回即代表凭证已被 PROD 删除。调用方（下单用例）若在
 * 「核销成功之后、订单落库之前」失败（例如 {@code uk_idem} 命中或 DB 故障），该凭证无法退回——
 * 这是 design D6 选「PROD 内部核销」的既定代价，已在实现报告的 DEVIATION 中写明。</p>
 */
public class SeckillVoucherClient implements SeckillVoucherPort {

    /** 契约路径（C-18；服务内形态，不含网关 {@code /api/v1} 前缀）。 */
    static final String CONSUME_PATH = "/prod/internal/seckill/vouchers/{voucher}/consume";

    /** PROD 内部核销的「凭证无效」业务码（C-18：不新增错误码）。 */
    static final int VOUCHER_INVALID_CODE = ErrorCode.STATUS_NOT_ALLOWED;

    private static final Logger log = LoggerFactory.getLogger(SeckillVoucherClient.class);

    private static final ParameterizedTypeReference<ProdSeckillResponse<ConsumeData>> RESPONSE_TYPE =
            new ParameterizedTypeReference<>() {
            };

    private final RestClient restClient;

    private final String internalToken;

    /**
     * @param restClient    已绑定 PROD base URL 与读超时的客户端（由 {@code config/} 装配）
     * @param internalToken 内部 Token（E-44；空白视为未配置，不发头 → PROD 侧 401 → 本类 fail-closed 5002）
     */
    public SeckillVoucherClient(RestClient restClient, String internalToken) {
        this.restClient = restClient;
        this.internalToken = internalToken;
    }

    @Override
    public SeckillVoucherResult consume(SeckillVoucherCommand command) {
        String voucher = command == null || command.voucher() == null ? "" : command.voucher().trim();
        if (voucher.isEmpty()) {
            throw invalidVoucher("", "凭证号为空");
        }
        ProdSeckillResponse<ConsumeData> envelope;
        try {
            envelope = restClient.post()
                    .uri(CONSUME_PATH, voucher)
                    .headers(headers -> OutboundHeaders.applyInternal(headers, internalToken))
                    .contentType(MediaType.APPLICATION_JSON)
                    .retrieve()
                    .body(RESPONSE_TYPE);
        } catch (HttpClientErrorException e) {
            int status = e.getStatusCode().value();
            if (status == 404 || status == 422) {
                // 不存在 / 已核销 / 已过期 / 件数坏：业务性失败，契约口径 3007
                throw invalidVoucher(voucher, "PROD 返回 HTTP " + status + "（凭证无效或已核销）");
            }
            throw unavailable(voucher, e);
        } catch (ResourceAccessException e) {
            throw unavailable(voucher, e);
        } catch (RestClientException e) {
            // 5xx / 响应体不可解析：拿不到可信核销结果就 fail-closed
            throw unavailable(voucher, e);
        }
        return requireResult(envelope, voucher);
    }

    /** 信封与 data 的合法性：{@code code != 0} 或字段缺失都按失败处理（不把坏响应当成功）。 */
    private static SeckillVoucherResult requireResult(ProdSeckillResponse<ConsumeData> envelope, String voucher) {
        if (envelope == null) {
            throw unavailable(voucher, null);
        }
        if (envelope.code() == VOUCHER_INVALID_CODE) {
            throw invalidVoucher(voucher, "PROD 信封业务码 3007（凭证无效或已核销）");
        }
        if (envelope.code() != ErrorCode.OK) {
            throw unavailable(voucher, null);
        }
        ConsumeData data = envelope.data();
        if (data == null || data.itemId() == null || data.itemId().isBlank()) {
            throw unavailable(voucher, null);
        }
        return new SeckillVoucherResult(data.actId(), data.itemId().trim(), data.quantity());
    }

    /** 业务性失败：422 + 3007（凭证不存在 / 已核销 / 已过期 / 不匹配由调用方判）。 */
    private static TradeBusinessException invalidVoucher(String voucher, String detail) {
        return new TradeBusinessException(ErrorCode.STATUS_NOT_ALLOWED,
                "秒杀凭证校验失败（" + detail + "）：voucher=" + voucher);
    }

    /** 依赖不可用：504 + 5002（fail-closed，宁可拒绝也不把未核销当成已核销）。 */
    private static TradeBusinessException unavailable(String voucher, Exception cause) {
        String message = "PROD 秒杀凭证核销不可用（fail-closed）：voucher=" + voucher
                + (cause == null ? "" : " cause=" + cause.toString());
        log.warn(message);
        return new TradeBusinessException(ErrorCode.DEPENDENCY_TIMEOUT, message);
    }

    /** 平台统一信封（入向反序列化用；message / traceId / timestamp 不参与判断）。 */
    private record ProdSeckillResponse<T>(int code, String message, T data) {
    }

    /** PROD 核销成功响应体 {@code data}：字段与凭证 Hash 同名（C-18，不做名称映射）。 */
    private record ConsumeData(String actId, String itemId, int quantity) {
    }
}