package com.msz.profile.application.support;

import com.msz.common.api.ErrorCode;
import com.msz.profile.domain.support.ProfileBusinessException;

/**
 * 本人画像的身份口径：把网关注入的 {@code X-User-Id} 归一为库内 {@code account_id}，
 * 并执行跨账号自检（任务 3.3）。
 *
 * <p><b>身份来源唯一</b>：只认网关注入的 {@code X-User-Id}（ACC 账户号，字符串），不接受请求体
 * 或 query 自报的身份。本服务没有独立身份过滤器（{@code config/} 不在本组写域内），因此由
 * {@code controller/ProfileMeController} 读取请求头后调用本类判定，缺头即 fail-closed。</p>
 *
 * <p><b>错误码一律取平台既有码</b>（不新增码）：</p>
 * <ul>
 *   <li>缺失 / 空白 {@code X-User-Id} → {@code 2001}（HTTP 401，未登录，fail-closed）；</li>
 *   <li>非十进制或非正数账户号 → {@code 1002}（HTTP 400，参数格式错误）；</li>
 *   <li>query 自检参数指向他人账户 → {@code 2002}（HTTP 403，越权）。</li>
 * </ul>
 *
 * <p>本类是纯静态工具（无实例状态、无 IO），只依赖 {@code domain/support} 的业务异常与平台
 * {@code ErrorCode}；不查库、不生成标识。</p>
 */
public final class ProfileIdentity {

    /** 网关写入的身份头名（与 ACC / CRED / GATEWAY 全仓同口径）。 */
    public static final String USER_ID_HEADER = "X-User-Id";

    private ProfileIdentity() {
    }

    /**
     * 读取并校验本人账户号。
     *
     * @param headerValue 请求头 {@code X-User-Id} 原值（可空）
     * @return 库内 {@code profile.account_id}
     * @throws ProfileBusinessException 缺失/空白（2001）或非十进制/非正数（1002）
     */
    public static long requireAccountId(String headerValue) {
        if (headerValue == null || headerValue.isBlank()) {
            throw new ProfileBusinessException(ErrorCode.UNAUTHORIZED,
                    "缺少身份头 X-User-Id（未登录或网关未注入）");
        }
        String text = headerValue.trim();
        long accountId;
        try {
            accountId = Long.parseLong(text);
        } catch (NumberFormatException e) {
            throw new ProfileBusinessException(ErrorCode.PARAM_FORMAT,
                    "X-User-Id 不是十进制账户号");
        }
        if (accountId <= 0L) {
            throw new ProfileBusinessException(ErrorCode.PARAM_FORMAT,
                    "X-User-Id 必须是正数账户号");
        }
        return accountId;
    }

    /**
     * 跨账号自检：请求若显式携带 {@code accountId}（契约外自检参数，见控制器的类注释），
     * 必须与 {@code X-User-Id} 指向同一账户，否则拒绝。
     *
     * <p>不携带（{@code null}/空白）= 本人，直接通过；{@code /profile/me} 永远只返回本人数据，
     * 自检参数不会改变查询目标。</p>
     *
     * @param selfAccountId      由 {@link #requireAccountId} 得到的本人账户号
     * @param requestedAccountId 请求携带的 {@code accountId}（可空）
     * @throws ProfileBusinessException 账户号非法（1002）或指向他人（2002）
     */
    public static void requireSelf(long selfAccountId, String requestedAccountId) {
        if (requestedAccountId == null || requestedAccountId.isBlank()) {
            return;
        }
        String text = requestedAccountId.trim();
        long requested;
        try {
            requested = Long.parseLong(text);
        } catch (NumberFormatException e) {
            throw new ProfileBusinessException(ErrorCode.PARAM_FORMAT,
                    "accountId 不是十进制账户号");
        }
        if (requested != selfAccountId) {
            // 不回显请求方账户号（避免把他人账户号写进错误响应/日志）
            throw new ProfileBusinessException(ErrorCode.FORBIDDEN, "不得访问他人画像");
        }
    }
}