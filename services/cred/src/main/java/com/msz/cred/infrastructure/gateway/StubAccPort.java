package com.msz.cred.infrastructure.gateway;

import com.msz.cred.application.port.AccPort;
import java.time.LocalDate;

/**
 * ACC 实名端口 stub：stub：不发起真实网络请求；真实 ACC 实名接口定档后替换。
 *
 * <p>对任意账户返回 {@code VERIFIED} + 固定出生日期 {@code 1990-01-01} 与固定实名信息，
 * 使商户入驻 3001 实名闸门与人员建档 3010 年龄分支在无真实 ACC 接口时仍可跑通。</p>
 */
public final class StubAccPort implements AccPort {

    private static final LocalDate STUB_BIRTH_DATE = LocalDate.of(1990, 1, 1);
    private static final String STUB_NAME = "李伟华";
    private static final String STUB_ID_NO = "110101199001011234";

    @Override
    public RealnameProfile realnameProfile(String accountId) {
        return new RealnameProfile(RealnameState.VERIFIED, STUB_BIRTH_DATE, STUB_NAME, STUB_ID_NO);
    }
}