package com.msz.prod.application.review;

/**
 * 审核人展示名派生（{@code er.md} §3「审核人 {@code reviewed_by} 脱敏」/ SEC-03）。
 *
 * <p>形态：{@code 审****<账户号后 2 位>}，与契约 {@code ReviewResult.reviewedBy} 示例
 * {@code 审****01} 同形。原始账户号<b>不可回显</b>，只保留末 2 位用于人工核对操作者。</p>
 *
 * <p>本类无状态、不读 Http 头（角色/账户由控制器取出后传入）；不复用
 * {@code SupplierNames}（那是供应商展示名，主体不同，不可混用）。</p>
 */
public final class ReviewerMask {

    /** 脱敏占位片段（与 SEC-03「脱敏」口径一致）。 */
    private static final String MASK = "审****";

    private ReviewerMask() {
    }

    /**
     * 按账户号派生脱敏审核人。
     *
     * @param accountId ACC 账户号
     * @return 脱敏展示名（不含原始账户号，最多 9 字符）
     */
    public static String of(long accountId) {
        String digits = Long.toString(Math.abs(accountId));
        String tail = digits.length() <= 2 ? digits : digits.substring(digits.length() - 2);
        return MASK + tail;
    }
}