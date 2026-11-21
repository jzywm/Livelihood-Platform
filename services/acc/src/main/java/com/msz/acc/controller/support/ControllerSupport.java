package com.msz.acc.controller.support;

import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.domain.model.Channel;
import com.msz.acc.domain.model.FlowDirection;
import com.msz.acc.domain.model.FlowType;
import com.msz.acc.domain.model.Role;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.infrastructure.auth.AccessDeniedException;
import com.msz.acc.infrastructure.auth.AuthContext;
import com.msz.acc.infrastructure.auth.AuthException;
import com.msz.acc.infrastructure.auth.FundsGuard;
import com.msz.acc.repository.AccountMapper;
import jakarta.servlet.http.HttpServletRequest;

import java.time.LocalDate;
import java.time.format.DateTimeParseException;

/**
 * 控制器公共校验（S5）：鉴权上下文/账户 ID、监管角色二次鉴权、内部 Token、日期解析、枚举口径。
 */
public final class ControllerSupport {

    public static final String INTERNAL_TOKEN_HEADER = "X-Internal-Token";
    public static final String ATTR_AUTH_CONTEXT = "authContext";

    private ControllerSupport() {
    }

    /**
     * 契约枚举校验（取代原先的 4 个手写字符串集合常量，见 tasks 2.17）：取值必须落在契约枚举内，否则 1003。
     *
     * <p>必须捕获 {@link IllegalArgumentException}：裸 {@code IllegalArgumentException} 会被
     * {@code GlobalExceptionHandler} 映射成 1002，而既有口径是 1003。</p>
     */
    public static Role requireRole(String role) {
        if (role == null || role.isBlank()) {
            throw new AccBusinessException(1003, "role 枚举非法");
        }
        try {
            return Role.valueOf(role);
        } catch (IllegalArgumentException e) {
            throw new AccBusinessException(1003, "role 枚举非法");
        }
    }

    /** 流水类型校验（openapi FlowType），非法 1003。 */
    public static FlowType requireFlowType(String type) {
        if (type == null || type.isBlank()) {
            throw new AccBusinessException(1003, "type 枚举非法");
        }
        try {
            return FlowType.valueOf(type);
        } catch (IllegalArgumentException e) {
            throw new AccBusinessException(1003, "type 枚举非法");
        }
    }

    /** 资金方向校验（openapi FlowDirection），非法 1003。 */
    public static FlowDirection requireDirection(String direction) {
        if (direction == null || direction.isBlank()) {
            throw new AccBusinessException(1003, "direction 枚举非法（IN/OUT）");
        }
        try {
            return FlowDirection.valueOf(direction);
        } catch (IllegalArgumentException e) {
            throw new AccBusinessException(1003, "direction 枚举非法（IN/OUT）");
        }
    }

    /** 收款通道校验（openapi Channel），非法 1003。 */
    public static Channel requireChannel(String channel) {
        if (channel == null || channel.isBlank()) {
            throw new AccBusinessException(1003, "channel 枚举非法（仅 WECHAT/ALIPAY）");
        }
        try {
            return Channel.valueOf(channel);
        } catch (IllegalArgumentException e) {
            throw new AccBusinessException(1003, "channel 枚举非法（仅 WECHAT/ALIPAY）");
        }
    }

    public static AuthContext requireAuth(HttpServletRequest request) {
        Object value = request.getAttribute(ATTR_AUTH_CONTEXT);
        if (!(value instanceof AuthContext ctx)) {
            throw new AuthException("缺少鉴权上下文");
        }
        return ctx;
    }

    /** 账户 ID（JWT sub）解析：非法 → AuthException（2001）。 */
    public static long accountIdOf(AuthContext ctx) {
        try {
            return Long.parseLong(ctx.accountId());
        } catch (NumberFormatException e) {
            throw new AuthException("账户 ID 非法");
        }
    }

    /** 监管二次鉴权：仅 REGULATOR（否则 403/2002）。 */
    public static void requireRegulator(AuthContext ctx) {
        if (!FundsGuard.canAccessFunds(ctx)) {
            throw new AccessDeniedException("仅监管角色可访问资金审计/对账");
        }
    }

    /**
     * 注销后不再通过认证（spec「Closed account is denied access」）：
     * closedAt 非空 → AccBusinessException(2001)（401）；否则返回账户（不存在返回 null，由调用方按原口径处理）。
     */
    public static AccountEntity requireActiveAccount(AccountMapper accountMapper, long accountId) {
        AccountEntity account = accountMapper.selectById(accountId);
        if (account != null && account.getClosedAt() != null) {
            throw new AccBusinessException(2001, "账户已注销");
        }
        return account;
    }

    /** 内部接口鉴权：X-Internal-Token 必须匹配配置，不匹配 → 403（2002）。 */
    public static void requireInternalToken(HttpServletRequest request, String expectedToken) {
        String actual = request.getHeader(INTERNAL_TOKEN_HEADER);
        if (expectedToken == null || !expectedToken.equals(actual)) {
            throw new AccessDeniedException("内部接口仅内网可调（X-Internal-Token 校验失败）");
        }
    }

    /** 可选日期参数解析：空白 → null；非法 → 1002。 */
    public static LocalDate parseDate(String value) {
        if (value == null || value.isBlank()) {
            return null;
        }
        try {
            return LocalDate.parse(value);
        } catch (DateTimeParseException e) {
            throw new AccBusinessException(1002, "日期格式非法（ISO 8601 yyyy-MM-dd）");
        }
    }
}
