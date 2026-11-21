package com.msz.cred.application.port;

import java.time.LocalDate;

/**
 * ACC 实名只读端口（design D11）。实名结果只由 ACC 回传，CRED 不做人工降级（R-02）。
 * 本阶段为 stub：任意账户返回 VERIFIED + 固定出生日期；真实接口定档后替换实现。
 */
public interface AccPort {

    /** 读取账户的实名结果；账户不存在或查询失败时返回 UNKNOWN。 */
    RealnameProfile realnameProfile(String accountId);

    /** 实名状态：VERIFIED 已完成 / INCOMPLETE 未完成 / UNKNOWN 未知（查询失败降级）。 */
    enum RealnameState { VERIFIED, INCOMPLETE, UNKNOWN }

    /** 实名回传结果：状态 + 出生日期 + 实名人姓名与证件号（R-02：证件号经实名回传回填，CRED 不落明文）。 */
    record RealnameProfile(RealnameState state, LocalDate birthDate, String name, String idNo) {
        /** 是否实名完成。 */
        public boolean verified() {
            return state == RealnameState.VERIFIED;
        }
    }
}