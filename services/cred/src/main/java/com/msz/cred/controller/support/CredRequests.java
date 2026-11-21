package com.msz.cred.controller.support;

import com.msz.common.api.ErrorCode;
import com.msz.common.api.PageResult;
import com.msz.common.web.TraceId;
import com.msz.cred.application.port.AuthContext;
import com.msz.cred.domain.support.BusinessNo;
import com.msz.cred.domain.support.CredBusinessException;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;

/**
 * 接入层请求读取与归一（任务 1.8）：鉴权上下文、业务号前缀、分页、监管角色、traceId。
 *
 * <p><b>职责边界</b>：本类只做「从请求里取值 + 取值失败时抛平台既有错误码」，不含业务规则、不查库、
 * 不生成任何标识。控制器不得在方法体里重写这些口径（否则同一语义会出现多处实现而走样）。</p>
 *
 * <p><b>口径来源（逐项唯一出处）</b></p>
 * <ul>
 *   <li>鉴权上下文：{@code infrastructure/auth/TrustedHeaderAuthFilter} 写入的 {@code AuthContext}
 *       （design D6：四头过滤器，缺 {@code X-User-Id} → 401 + 2001）。{@code controller} 层按 07 号 §2.1
 *       不得 import {@code infrastructure}，故属性名以本类常量 {@link #ATTR_AUTH_CONTEXT} 固化，
 *       并由单测断言它与过滤器常量逐字相等。</li>
 *   <li>业务号：{@link BusinessNo}（design D4：{@code m_}/{@code p_} 前缀或裸数字都接受，前缀不匹配或
 *       非法 → 1002）。前缀只用于路由解析，主体类型以 {@code credit_score.subject_type} 为权威。</li>
 *   <li>分页：{@link PageResult} 构造器（design D10：归一在类型构造处完成，服务内不二次夹紧）。</li>
 *   <li>traceId：{@link TraceId#read}（spec「统一信封、分页与错误码」：只透传、不生成）。</li>
 *   <li>错误码：一律取 {@link ErrorCode} 既有常量（design D13：不新增码）。</li>
 * </ul>
 *
 * <p>纯静态工具类，无实例状态（{@code controller/support} 工具惯例，同 civic 的 {@code IdentityHeaders}）。</p>
 */
public final class CredRequests {

    /**
     * 鉴权上下文请求属性名（值 = {@code TrustedHeaderAuthFilter.ATTR_AUTH_CONTEXT}）。
     *
     * <p>刻意写字面量而不 import 过滤器：07 号 §2.1 禁止 {@code controller} 层 import
     * {@code infrastructure}（G-04 同口径），而该常量是过滤器与控制器之间唯一的约定点，故在此
     * 复述并由 {@code CredRequestsAuthTest} 断言两处逐字一致——任一侧改名都会立刻红灯。</p>
     */
    public static final String ATTR_AUTH_CONTEXT = "cred.authContext";

    /**
     * 监管角色名（值 = {@code domain/model/Role#REGULATOR} 的枚举名）。
     *
     * <p>同样因为 07 号 §2.1 禁止 {@code controller} 层 import {@code domain/model}，本类不复用
     * {@code Role} 类型，只比对枚举名；{@code CredRequestsRoleTest} 断言该字面量与
     * {@code Role.REGULATOR.name()} 相同。角色名同时是网关 {@code X-User-Role} 的取值契约。</p>
     */
    public static final String REGULATOR_ROLE = "REGULATOR";

    private CredRequests() {
    }

    /**
     * 读取并校验鉴权上下文（design D6）。
     *
     * @param request 当前请求
     * @return 身份事实（{@code accountId} 必为非空白）
     * @throws CredBusinessException 属性缺失、类型不符或 {@code accountId} 空白（2001 {@code UNAUTHORIZED}，
     *                              HTTP 401；对应「缺 {@code X-User-Id} → 401 + 2001」）
     */
    public static AuthContext authContext(HttpServletRequest request) {
        Object value = request.getAttribute(ATTR_AUTH_CONTEXT);
        if (!(value instanceof AuthContext ctx)) {
            throw new CredBusinessException(ErrorCode.UNAUTHORIZED, "缺少鉴权上下文（X-User-Id 未注入或已失效）");
        }
        if (ctx.accountId() == null || ctx.accountId().isBlank()) {
            throw new CredBusinessException(ErrorCode.UNAUTHORIZED, "鉴权上下文缺少账户号（X-User-Id 为空）");
        }
        return ctx;
    }

    /**
     * ACC 账户号（{@code X-User-Id}，字符串；design D6：账户号不是商户号/人员号）。
     *
     * @throws CredBusinessException 上下文缺失或账户号空白（2001）
     */
    public static String accountId(HttpServletRequest request) {
        return authContext(request).accountId();
    }

    /**
     * 商户号入参解析（design D4）：只接受 {@code m_} 前缀或裸十进制数字。
     *
     * @param raw 契约入参原值（可带首尾空白）
     * @return 库内 {@code merchant.merchant_id}
     * @throws CredBusinessException 前缀不匹配或数值非法（1002）
     */
    public static long merchantId(String raw) {
        return BusinessNo.parseAs(BusinessNo.MERCHANT, raw);
    }

    /**
     * 人员档案号入参解析（design D4）：只接受 {@code p_} 前缀或裸十进制数字。
     *
     * @param raw 契约入参原值（可带首尾空白）
     * @return 库内 {@code person.person_id}
     * @throws CredBusinessException 前缀不匹配或数值非法（1002）
     */
    public static long personId(String raw) {
        return BusinessNo.parseAs(BusinessNo.PERSON, raw);
    }

    /**
     * 评分主体号入参解析（design D4）：{@code credit_score.subject_id} 是裸 {@code long}，入参可能是
     * {@code m_} / {@code p_} / 裸数字三种形态，全部收敛到同一 {@code long}——主体类型由
     * {@code subject_type} 判定，此处只剥前缀，不做类型推断。
     *
     * @param raw 契约入参原值（可带首尾空白）
     * @return 库内 {@code credit_score.subject_id}
     * @throws CredBusinessException 未知前缀、空值或数值非法（1002）
     */
    public static long subjectId(String raw) {
        return BusinessNo.parse(raw);
    }

    /**
     * 分页归一（design D10 + spec「分页超限被夹紧」）：{@code page}/{@code pageSize} 的最终取值
     * <b>只</b>由 {@link PageResult} 构造器决定——本类不复写夹紧规则（不出现任何本地 min/max）。
     *
     * <p>缺失（{@code null}）按 {@code 0} 传入：{@code 0} 落在构造器的「{@code < 1}」分支，等价于
     * 「回落公共层默认」，因此调用方不需要先查 {@code ApiConventions}，也不会出现两处默认值。</p>
     *
     * <p>口径：{@code pageSize=500 → 100} 且<b>不报错</b>；{@code pageSize<=0} → 20；{@code page<=0} → 1。</p>
     *
     * @param page     请求页码（可空）
     * @param pageSize 请求每页条数（可空）
     * @return 归一后的页码与页大小（只含两个整数，列表与总数由调用方按视图装配）
     */
    public static Paging normalizePage(Integer page, Integer pageSize) {
        PageResult<?> normalized = new PageResult<>(List.of(), 0L,
                page == null ? 0 : page,
                pageSize == null ? 0 : pageSize);
        return new Paging(normalized.page(), normalized.pageSize());
    }

    /**
     * 监管角色校验（design D6 业务级越权的应用层判定入口之一）：仅 {@code REGULATOR} 通过。
     *
     * @param request 当前请求
     * @return 已通过校验的鉴权上下文（避免调用方再读一次属性）
     * @throws CredBusinessException 上下文缺失/账户号空白（2001）；角色不是 {@code REGULATOR}（2002
     *                              {@code FORBIDDEN}，HTTP 403）
     */
    public static AuthContext requireRegulator(HttpServletRequest request) {
        AuthContext ctx = authContext(request);
        if (ctx.role() == null || !REGULATOR_ROLE.equals(ctx.role().name())) {
            throw new CredBusinessException(ErrorCode.FORBIDDEN, "仅监管角色（REGULATOR）可访问该资源");
        }
        return ctx;
    }

    /**
     * traceId 读取（spec「统一信封、分页与错误码」、{@link TraceId}）：只读不生成。
     *
     * <p>请求头 {@value TraceId#HEADER_NAME} 合法时原样返回；缺失、空白或不合法返回
     * {@link TraceId#ABSENT}（空串，绝不返回 null，也绝不补一个新值——生成职责唯一归网关）。</p>
     */
    public static String traceId(HttpServletRequest request) {
        return TraceId.read(request.getHeader(TraceId.HEADER_NAME));
    }

    /**
     * 归一后的分页参数（值来自 {@link PageResult} 构造器，见 {@link #normalizePage}）。
     *
     * @param page     归一后页码（{@code >= 1}）
     * @param pageSize 归一后每页条数（{@code 1..100}）
     */
    public record Paging(int page, int pageSize) {
    }
}