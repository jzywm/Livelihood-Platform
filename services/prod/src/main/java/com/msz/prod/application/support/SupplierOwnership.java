package com.msz.prod.application.support;

import com.msz.common.api.ErrorCode;
import java.util.Objects;

/**
 * 上架归属校验的判定结果（任务 4.3）：把「{@code 422 + 3005}」与「{@code 403 + 2002}」两类边界
 * 收敛成<b>可测的返回值语义</b>，由组 6 / 组 7 的控制器在接线处翻译成 HTTP 状态与业务码，
 * 本组不写控制器。
 *
 * <p><b>判定表</b>（依据 spec「上架归属校验」与 design D6 第 6 条）：</p>
 * <table border="1">
 *   <caption>归属判定与契约口径</caption>
 *   <tr><th>{@link Verdict}</th><th>HTTP</th><th>业务码</th><th>含义</th></tr>
 *   <tr><td>{@link Verdict#BOUND}</td><td>200</td><td>0</td>
 *       <td>请求的 {@code supplierId} 已入驻且与本账号绑定一致，可继续后续校验</td></tr>
 *   <tr><td>{@link Verdict#SUPPLIER_NOT_REGISTERED}</td><td>422</td><td>3005</td>
 *       <td>{@code supplier_binding} 查无该 {@code supplier_id}（供应商未入驻）</td></tr>
 *   <tr><td>{@link Verdict#NOT_BOUND}</td><td>403</td><td>2002</td>
 *       <td>该账号无绑定行（或绑定已 {@code DISABLED}），拒绝上架</td></tr>
 *   <tr><td>{@link Verdict#MISMATCH}</td><td>403</td><td>2002</td>
 *       <td>已入驻但不是本账号绑定的供应商（伪造他人 {@code supplierId}）</td></tr>
 * </table>
 *
 * <p>业务码取自 {@code services/_common} 的 {@link ErrorCode}（2002 = {@link ErrorCode#FORBIDDEN}、
 * 3005 = {@link ErrorCode#MERCHANT_NOT_ONBOARDED}），不新造码值。</p>
 *
 * @param verdict    判定结论
 * @param supplierId 仅 {@link Verdict#BOUND} 时为解析/校验通过的供应商号，其余为 {@code null}
 */
public record SupplierOwnership(Verdict verdict, String supplierId) {

    /** 归属判定结论。 */
    public enum Verdict {

        /** 绑定一致：可继续后续校验，{@code item.supplier_id} 只写本值。 */
        BOUND(200, ErrorCode.OK),

        /** 账号无绑定 / 绑定 DISABLED：403 + 2002。 */
        NOT_BOUND(403, ErrorCode.FORBIDDEN),

        /** 归属不符：403 + 2002（不泄露「该供应商属于谁」）。 */
        MISMATCH(403, ErrorCode.FORBIDDEN),

        /** 供应商未入驻：422 + 3005（契约 {@code POST /prod/items} 的 422 口径）。 */
        SUPPLIER_NOT_REGISTERED(422, ErrorCode.MERCHANT_NOT_ONBOARDED);

        private final int httpStatus;

        private final int errorCode;

        Verdict(int httpStatus, int errorCode) {
            this.httpStatus = httpStatus;
            this.errorCode = errorCode;
        }

        /** 该判定对应的 HTTP 状态（控制器直接取用，不在控制器里重写判定）。 */
        public int httpStatus() {
            return httpStatus;
        }

        /** 该判定对应的业务码（2002 / 3005；通过为 0）。 */
        public int errorCode() {
            return errorCode;
        }
    }

    /** 校验通过：带上解析/校验一致的供应商号。 */
    public static SupplierOwnership bound(String supplierId) {
        return new SupplierOwnership(Verdict.BOUND, Objects.requireNonNull(supplierId, "supplierId"));
    }

    /** 账号无绑定（含绑定 DISABLED）：403 + 2002。 */
    public static SupplierOwnership notBound() {
        return new SupplierOwnership(Verdict.NOT_BOUND, null);
    }

    /** 归属不符（伪造他人 {@code supplierId}）：403 + 2002。 */
    public static SupplierOwnership mismatch() {
        return new SupplierOwnership(Verdict.MISMATCH, null);
    }

    /** 供应商未入驻：422 + 3005。 */
    public static SupplierOwnership supplierNotRegistered() {
        return new SupplierOwnership(Verdict.SUPPLIER_NOT_REGISTERED, null);
    }

    /** 是否允许继续（只有 {@link Verdict#BOUND} 为 {@code true}）。 */
    public boolean allowed() {
        return verdict == Verdict.BOUND;
    }

    /** HTTP 状态快捷方法（等价 {@code verdict().httpStatus()}）。 */
    public int httpStatus() {
        return verdict.httpStatus();
    }

    /** 业务码快捷方法（等价 {@code verdict().errorCode()}）。 */
    public int errorCode() {
        return verdict.errorCode();
    }
}