package com.msz.delivery.controller.support;

import com.msz.delivery.domain.model.DeliveryErrorCode;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import jakarta.servlet.http.HttpServletRequest;

/**
 * 调用方身份解析（网关注入的受信头 {@code X-User-Id}）。
 *
 * <p>口径与 TRADE 的 {@code OrderCommandController#actor} 一致：请求头缺失/空白 → {@code 401 + 2001}
 * （fail-closed，不把「没有身份」当成任何人）；不是合法 {@code long} 账号号同样 {@code 401 + 2001}。
 * 本服务没有 {@code TrustedHeaderAuthFilter}，故在接入层直接读头，解析成功后把 {@code long} 交给用例层
 * 做「是否本单骑手/买家」的授权判定（{@code 403 + 2002} 只在用例层产生）。</p>
 */
public final class DeliveryCallers {

    /** 网关受信身份头（与 ACC/CRED/TRADE 同名）。 */
    public static final String USER_ID_HEADER = "X-User-Id";

    private DeliveryCallers() {
    }

    /**
     * 读取并解析调用方账号号。
     *
     * @param request 当前请求
     * @return 账号 ID（ACC bigint）
     * @throws DeliveryBusinessException 2001（头缺失/空白/非数字）
     */
    public static long requireUserId(HttpServletRequest request) {
        String raw = request == null ? null : request.getHeader(USER_ID_HEADER);
        if (raw == null || raw.isBlank()) {
            throw new DeliveryBusinessException(DeliveryErrorCode.UNAUTHORIZED, null,
                    "缺少 X-User-Id 身份头（网关注入缺失即 fail-closed）");
        }
        try {
            return Long.parseLong(raw.trim());
        } catch (NumberFormatException failure) {
            throw new DeliveryBusinessException(DeliveryErrorCode.UNAUTHORIZED, null,
                    "X-User-Id 不是合法账号号: " + raw);
        }
    }
}