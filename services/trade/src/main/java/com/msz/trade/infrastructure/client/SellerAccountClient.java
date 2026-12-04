package com.msz.trade.infrastructure.client;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.port.SellerAccountPort;
import com.msz.trade.domain.support.TradeBusinessException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

/**
 * 卖家账户权威映射客户端（任务 7.2 / design D5 / 口径 C-19）：{@link SellerAccountPort} 的唯一生产实现。
 *
 * <p><b>被调契约</b>（{@code services/prod/docs/openapi.yaml} 的
 * {@code x-external-interfaces} → {@code GET /prod/internal/suppliers/{supplierId}/account}）：
 * 成功 → {@code 200 + data{accountId, status}}，{@code accountId} 是 {@code supplier_binding.account_id}
 * 的十进制字符串（bigint UNSIGNED，可能超出 JS 安全整数，故契约用 string）；{@code status=DISABLED}
 * 表示已解绑（有行、留痕）。</p>
 *
 * <h2>失败映射（父 agent Ruling D，逐条对齐 tasks 7.2）</h2>
 * <table border="1">
 *   <caption>PROD 响应 → TRADE 语义</caption>
 *   <tr><th>PROD 响应</th><th>TRADE 结果</th></tr>
 *   <tr><td>{@code 404 + 3006}（无绑定行）</td><td>{@code 504 + 5002}，不落单</td></tr>
 *   <tr><td>{@code 200 + status=DISABLED}（已解绑）</td><td>{@code 504 + 5002}，不落单</td></tr>
 *   <tr><td>读超时 / 连不上 / {@code 5xx} / 其它非 2xx</td><td>{@code 504 + 5002}，不落单</td></tr>
 *   <tr><td>信封不可解析、{@code code != 0}、缺 {@code accountId}、{@code accountId} 非十进制</td>
 *       <td>{@code 504 + 5002}，不落单</td></tr>
 *   <tr><td>{@code 200 + status=ACTIVE + 合法 accountId}</td><td>返回账户号</td></tr>
 * </table>
 *
 * <p><b>MUST NOT 猜账户号</b>：本类<b>没有</b>任何「截取供应商号尾部数字」「默认 0」「失败返回 0」
 * 的兜底分支——映射拿不到就抛 {@code 5002}，让下单失败。供应商号里的数字（如
 * {@code s_20260825001}）与 ACC 账户号（如 {@code 100001}）没有数值关系。</p>
 *
 * <p><b>鉴权</b>：内部 operation，发 {@code X-Internal-Token}（E-44）+ {@code X-Request-Id}，
 * <b>不是</b> Bearer，不透传 {@code X-User-*}。</p>
 */
public class SellerAccountClient implements SellerAccountPort {

    /** 契约路径（服务内形态，不含网关 {@code /api/v1} 前缀）。 */
    static final String ACCOUNT_PATH = "/prod/internal/suppliers/{supplierId}/account";

    /** 绑定生效的唯一状态值（C-19；其余一律 fail-closed）。 */
    static final String STATUS_ACTIVE = "ACTIVE";

    private static final Logger log = LoggerFactory.getLogger(SellerAccountClient.class);

    private static final ParameterizedTypeReference<ProdResponse<SupplierAccountData>> RESPONSE_TYPE =
            new ParameterizedTypeReference<>() {
            };

    private final RestClient restClient;

    private final String internalToken;

    /**
     * @param restClient    已绑定 PROD base URL 与读超时的客户端（由 {@code config/TradeOutboundConfiguration} 装配）
     * @param internalToken 内部 Token（E-44；空白视为未配置，不发头 → PROD 401 → 本类 fail-closed 5002）
     */
    public SellerAccountClient(RestClient restClient, String internalToken) {
        this.restClient = restClient;
        this.internalToken = internalToken;
    }

    @Override
    public long resolveAccountId(String supplierId) {
        String id = supplierId == null ? "" : supplierId.trim();
        if (id.isEmpty()) {
            // 商品读没给供应商号 = 上游数据缺失，不能猜账户号
            throw unavailable(supplierId, "PROD 商品缺少供应商号（supplierId），无法解析卖家账户");
        }
        ProdResponse<SupplierAccountData> envelope;
        try {
            envelope = restClient.get()
                    .uri(ACCOUNT_PATH, id)
                    .headers(headers -> OutboundHeaders.applyInternal(headers, internalToken))
                    .retrieve()
                    .body(RESPONSE_TYPE);
        } catch (HttpClientErrorException.NotFound e) {
            // PROD 无绑定行 → 404 + 3006；TRADE 侧一律按依赖失败 fail-closed（Ruling D）
            throw unavailable(id, "PROD 无绑定（404 + 3006）");
        } catch (ResourceAccessException e) {
            throw unavailable(id, "映射服务读超时 / 连不上：" + e);
        } catch (RestClientException e) {
            // 5xx / 其余 4xx / 响应体不可解析
            throw unavailable(id, "映射服务不可用或响应不可解析：" + e);
        }
        return requireActiveAccount(envelope, id);
    }

    /** 信封 + {@code status} + {@code accountId} 三重校验，任何一项不满足都 fail-closed。 */
    private static long requireActiveAccount(ProdResponse<SupplierAccountData> envelope, String supplierId) {
        if (envelope == null) {
            throw unavailable(supplierId, "映射服务响应为空");
        }
        if (envelope.code() == ErrorCode.OBJECT_NOT_FOUND) {
            // 兜底：PROD 若把 404 装进 200 信封（code=3006），同样按依赖失败处理
            throw unavailable(supplierId, "PROD 无绑定（信封 code=3006）");
        }
        if (envelope.code() != ErrorCode.OK) {
            throw unavailable(supplierId, "映射服务信封业务码异常：" + envelope.code());
        }
        SupplierAccountData data = envelope.data();
        if (data == null) {
            throw unavailable(supplierId, "映射服务响应缺少 data");
        }
        if (!STATUS_ACTIVE.equals(data.status())) {
            // DISABLED（已解绑）与其他非 ACTIVE 值：视同未绑定，绝不继续下单
            throw unavailable(supplierId, "绑定状态不是 ACTIVE（status=" + data.status() + "）");
        }
        String rawAccountId = data.accountId() == null ? "" : data.accountId().trim();
        if (rawAccountId.isEmpty()) {
            throw unavailable(supplierId, "映射服务响应缺少 accountId");
        }
        long accountId;
        try {
            accountId = Long.parseLong(rawAccountId);
        } catch (NumberFormatException e) {
            // 响应不可解析（例如契约示例里的 acc_ 前缀）：不能猜，只能 fail-closed
            throw unavailable(supplierId, "accountId 不是十进制账户号：" + rawAccountId);
        }
        if (accountId <= 0L) {
            throw unavailable(supplierId, "accountId 非正数：" + rawAccountId);
        }
        log.debug("卖家账户映射命中 supplierId={} accountId={}", supplierId, accountId);
        return accountId;
    }

    /** 依赖不可用：504 + 5002（fail-closed；调用方据此不落单）。 */
    private static TradeBusinessException unavailable(String supplierId, String detail) {
        String message = "解析卖家账户失败（fail-closed，不落单）：supplierId=" + supplierId
                + " detail=" + detail;
        log.warn(message);
        return new TradeBusinessException(ErrorCode.DEPENDENCY_TIMEOUT, message);
    }

    /** 平台统一信封（入向反序列化用；message / traceId / timestamp 不参与判断）。 */
    private record ProdResponse<T>(int code, String message, T data) {
    }

    /** PROD {@code SupplierAccountView}：只声明本服务用到的两个字段。 */
    private record SupplierAccountData(String accountId, String status) {
    }
}