package com.msz.trade.testsupport;

import com.msz.common.api.ErrorCode;
import com.msz.trade.application.port.SeckillVoucherCommand;
import com.msz.trade.application.port.SeckillVoucherPort;
import com.msz.trade.application.port.SeckillVoucherResult;
import com.msz.trade.domain.support.TradeBusinessException;

/**
 * 失败型秒杀凭证端口替身：{@code consume} 直接抛 {@link TradeBusinessException}。
 *
 * <p>用于证明「三性校验失败 → 422 + 3007、依赖不可达 → 504 + 5002，且订单一行不落」。
 * 错误码由用例指定（3007 业务性失败 / 5002 依赖失败），不在此硬编码业务语义。</p>
 */
public final class FailingSeckillVoucherPort implements SeckillVoucherPort {

    private final int code;

    private final String message;

    /**
     * @param code    抛出的业务码（3007 / 5002）
     * @param message 说明（进异常消息，便于失败时定位）
     */
    public FailingSeckillVoucherPort(int code, String message) {
        this.code = code;
        this.message = message;
    }

    /** 业务性失败：凭证不存在 / 已核销 / 已过期（PROD 侧 422 + 3007）。 */
    public static FailingSeckillVoucherPort invalid(String detail) {
        return new FailingSeckillVoucherPort(ErrorCode.STATUS_NOT_ALLOWED, detail);
    }

    /** 依赖不可达 / 超时 / 5xx（fail-closed 5002）。 */
    public static FailingSeckillVoucherPort unavailable(String detail) {
        return new FailingSeckillVoucherPort(ErrorCode.DEPENDENCY_TIMEOUT, detail);
    }

    @Override
    public SeckillVoucherResult consume(SeckillVoucherCommand command) {
        throw new TradeBusinessException(code, message + "（voucher="
                + (command == null ? "" : command.voucher()) + "）");
    }
}