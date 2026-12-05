package com.msz.delivery.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.ErrorResponse;
import com.msz.delivery.controller.support.DeliveryRequests;
import com.msz.delivery.domain.model.DeliveryErrorCode;
import com.msz.delivery.domain.model.DeliveryErrorReason;
import com.msz.delivery.domain.support.DeliveryBusinessException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolationException;
import java.util.Map;
import java.util.concurrent.TimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

/**
 * DELIVERY 统一错误出口（任务 2.2）：唯一形态是「HTTP 状态 + 业务码」双轨，响应体一律经公共
 * {@link ErrorResponse#of(int, String, Map)} 构造，键序固定
 * {@code code/message/data/traceId/timestamp}。
 *
 * <p><b>映射表（本服务承诺的 8 个码，后续组只按码抛出、不再改本类）</b>：</p>
 * <table border="1">
 *   <caption>业务码 → HTTP 状态</caption>
 *   <tr><th>业务码</th><th>HTTP</th><th>语义 / 对应 spec 场景</th></tr>
 *   <tr><td>1001 {@link DeliveryErrorCode#PARAM_MISSING}</td><td>400</td><td>缺 {@code Idempotency-Key}、缺取货/收货坐标（「缺坐标被拒绝」「缺幂等键被拒绝」）</td></tr>
 *   <tr><td>2001 {@link DeliveryErrorCode#UNAUTHORIZED}</td><td>401</td><td>未认证：内部建单的 {@code X-Internal-Token} 缺失/不匹配（fail-closed），或骑手/买家接口缺 {@code X-User-Id}（`docs/api/04-接口文档.md` §1.5、R14）</td></tr>
 *   <tr><td>2002 {@link DeliveryErrorCode#FORBIDDEN}</td><td>403</td><td>非本单骑手 / 非本单买家（越权）</td></tr>
 *   <tr><td>2004 {@link DeliveryErrorCode#RATE_LIMITED}</td><td>429</td><td>同一骑手去重窗口内重复心跳（「心跳超频被限流」）</td></tr>
 *   <tr><td>3006 {@link DeliveryErrorCode#OBJECT_NOT_FOUND}</td><td>404 / 405</td><td>对象不存在：<b>404</b> = 路由不存在 / 网关拦截 {@code /delivery/internal/**}（与 §1.5 的 {@code 404+3006} 一致）；<b>405</b> = 「此地址 + 此方法」不存在（地址存在但方法不匹配，见 {@link #handleMethodNotSupported}）</td></tr>
 *   <tr><td>3007 {@link DeliveryErrorCode#STATUS_NOT_ALLOWED}</td><td>422</td><td>状态闸门 / 围栏 / 送达后位置不可见；{@code data.reason} 取 {@link DeliveryErrorReason}（{@code STATUS_NOT_ALLOWED} / {@code GEOFENCE_FAILED} / {@code LOCATION_NOT_VISIBLE}）</td></tr>
 *   <tr><td>3008 {@link DeliveryErrorCode#IDEMPOTENCY_CONFLICT}</td><td>409</td><td>同一幂等键被不同业务意图占用（D8）</td></tr>
 *   <tr><td>5002 {@link DeliveryErrorCode#DEPENDENCY_TIMEOUT}</td><td>503</td><td>依赖超时/熔断打开或无可用实例（与 §1.5 的 {@code 503+5002} 一致；可重试）</td></tr>
 * </table>
 *
 * <p><b>为什么 400 段只有 1001</b>：本服务契约（{@code docs/openapi.yaml}）对这批接口的 400 只承诺
 * 1001；坐标缺失既可能来自显式校验，也可能来自 Bean Validation 的 {@code @NotNull}，两条路径都必须
 * 归到 1001，故 {@code MethodArgumentNotValid} / {@code ConstraintViolation} / 请求体不可解析 /
 * 参数类型不匹配统一按 1001 出。后续组若要区分 1002/1003，须先在契约登记再改本类。</p>
 *
 * <p><b>未交付 operation 的语义</b>（spec「未交付接口不伪造成功」）：本期只交付 4 公开 + 1 内部
 * operation，其余 34 个 operation 在 Spring MVC 层没有映射，请求落到静态资源兜底
 * {@code ResourceHttpRequestHandler} 并抛 {@link NoResourceFoundException}（GET/HEAD 与其它方法
 * 都一样，{@code POST /delivery/quote} 实测同样抛这个）。它是 {@link Exception} 的子类，若不单独接
 * 就会落进兜底 500 + 5000，把「没这个接口」谎报成「服务内部错误」；本类把它翻成
 * {@code 404 + 3006}（{@code docs/api/04-接口文档.md}：路由不存在 / 内部接口拦截 = {@code 404+3006}），
 * 响应体只有 {@code code/message/data=null/traceId/timestamp}，不含任何业务数据。
 * 兜底 {@link Exception} 仍保持 500 + 5000 不动。</p>
 *
 * <p><b>3007 的 data</b>：契约 {@code DeliveryErrorDetail} 要求 {@code data.reason}；本类把异常携带的
 * {@link DeliveryErrorReason} 映射成 {@code data}，非 3007 或未细分时 {@code data=null}（不伪造空对象）。</p>
 *
 * <p><b>位置</b>：{@code @RestControllerAdvice} 属 handler 逻辑层，按 07 号 §5 第 3 条留在
 * {@code controller/}，不新建 {@code handler/} 包；本类不 import {@code repository}/{@code infrastructure}
 * （G-04），traceId 读取走 {@code controller/support}。</p>
 *
 * <p><b>后续组怎么用</b>：业务代码只抛 {@link DeliveryBusinessException}（码取
 * {@link DeliveryErrorCode} 常量），或直接调 {@link #fail(int, HttpServletRequest)} /
 * {@link #fail(int, DeliveryErrorReason, HttpServletRequest)} 按码直出；本类不改映射表。</p>
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    /** 业务拒绝：码值由抛出方给出，本类只做「状态 + 信封」翻译。 */
    @ExceptionHandler(DeliveryBusinessException.class)
    public ResponseEntity<Envelope<Object>> handleBusiness(DeliveryBusinessException e,
                                                          HttpServletRequest request) {
        return fail(e.code(), e.reason(), request, e);
    }

    /** {@code @RequestParam} / 必填请求头缺失 → 400 + 1001。 */
    @ExceptionHandler(MissingServletRequestParameterException.class)
    public ResponseEntity<Envelope<Object>> handleMissingParameter(MissingServletRequestParameterException e,
                                                                  HttpServletRequest request) {
        return fail(DeliveryErrorCode.PARAM_MISSING, null, request, e);
    }

    /** 入参绑定/校验失败（含坐标缺失）→ 400 + 1001（理由见类注释「为什么 400 段只有 1001」）。 */
    @ExceptionHandler({MethodArgumentNotValidException.class, ConstraintViolationException.class,
            MethodArgumentTypeMismatchException.class, HttpMessageNotReadableException.class})
    public ResponseEntity<Envelope<Object>> handleInvalidRequest(Exception e, HttpServletRequest request) {
        return fail(DeliveryErrorCode.PARAM_MISSING, null, request, e);
    }

    /** 依赖读超时 / 连不上 → 503 + 5002（§1.5 的 {@code 503+5002} 口径，可重试）。 */
    @ExceptionHandler({TimeoutException.class, ResourceAccessException.class})
    public ResponseEntity<Envelope<Object>> handleDependencyTimeout(Exception e, HttpServletRequest request) {
        return fail(DeliveryErrorCode.DEPENDENCY_TIMEOUT, null, request, e);
    }

    /**
     * 未映射路由（未交付 operation）→ 404 + 3006。
     *
     * <p><b>为什么必须单独接</b>：Spring 6.2 对「没有任何 handler 匹配」的请求会退到静态资源兜底
     * {@code ResourceHttpRequestHandler}，它抛 {@link NoResourceFoundException}（GET/HEAD 与
     * 其它方法一样抛这个，{@code POST /delivery/quote} 实测同样如此）；该类是 {@link Exception}
     * 的子类，只靠下面那条兜底会让本期 34 个未交付 operation 全部变成 {@code 500+5000}
     * （实测堆栈见 G18 报告）。本方法把它翻成本服务承诺的 {@code 404 + 3006}
     * （{@code docs/api/04-接口文档.md}：路由不存在 / 内部接口拦截 = {@code 404+3006}）。</p>
     *
     * <p><b>解析优先级</b>：Spring 的 {@code ExceptionHandlerMethodResolver} 先按异常类型精确匹配，
     * 命中不到才沿异常继承链找「最近的」处理器，再并列时才用 {@code @Order} 判序——因此本方法与
     * {@link #handleUnexpected(Exception, HttpServletRequest)} 之间不存在歧义：
     * {@code NoResourceFoundException} 只会命中本方法，其余异常仍只命中兜底。源码顺序仍放在兜底
     * 之前，读代码时「更具体的在前、兜底压尾」一目了然。</p>
     *
     * <p>响应体 {@code data=null}：不返回路径、不含业务数据（spec「未交付接口不伪造成功」）。</p>
     */
    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<Envelope<Object>> handleNoResource(NoResourceFoundException e,
                                                             HttpServletRequest request) {
        return fail(DeliveryErrorCode.OBJECT_NOT_FOUND, null, request, e);
    }

    /**
     * 方法不匹配（地址存在、方法不在该地址的允许集合里）→ 405 + 3006。
     *
     * <p><b>为什么是 3006 而不是 1002</b>（裁决 R24）：按「此地址 + 此方法」这个组合看，请求的
     * 资源<b>不存在</b>——与上面「路由不存在 → 404 + 3006」同族，只是 HTTP 层用 405 精确表达
     * 「地址在、方法不对」。不用 {@code 1002 参数格式错误} 冒充：方法不是参数，把 405 说成
     * 「参数格式错误」会让客户端去改请求体而永远改不对。</p>
     *
     * <p><b>为什么必须单独接</b>：{@link HttpRequestMethodNotSupportedException} 是
     * {@link Exception} 的子类，不单独接就落进下面兜底变成 {@code 500 + 5000}——实测
     * {@code GET /delivery/internal/orders}（该路径只有 {@code POST}）正是这样被谎报成
     * 「服务内部错误」的。</p>
     *
     * <p><b>{@code Allow} 头</b>：本类<b>不设置、不改写</b>它——允许的方法集合属内部面的细节，
     * 响应体只走公共 {@link ErrorResponse} 形态、<b>不回显</b>允许的方法列表。实测（本组用例与
     * 起服 {@code curl -i}）：{@code @RestControllerAdvice} 命中后
     * {@code ExceptionHandlerExceptionResolver} 先于 {@code DefaultHandlerExceptionResolver}
     * 收口，Spring 不会补 {@code Allow}，故 405 上该头为缺省（与 404 分支的形态一致）。</p>
     *
     * <p>此分支在进入 handler 之前就抛了异常，因此不触达任何业务 bean、不落库、不碰 Redis。</p>
     */
    @ExceptionHandler(HttpRequestMethodNotSupportedException.class)
    public ResponseEntity<Envelope<Object>> handleMethodNotSupported(
            HttpRequestMethodNotSupportedException e, HttpServletRequest request) {
        return failWithStatus(HttpStatus.METHOD_NOT_ALLOWED, DeliveryErrorCode.OBJECT_NOT_FOUND,
                null, request, e);
    }

    /** 兜底：未分类异常 → 500 + 5000，细节只进日志（不向客户端泄漏堆栈或内部标识）。 */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<Envelope<Object>> handleUnexpected(Exception e, HttpServletRequest request) {
        return fail(ErrorCode.INTERNAL_ERROR, null, request, e);
    }

    /**
     * 统一失败响应（供后续组按码直出）：状态由 {@link #statusOf(int)} 决定，{@code data=null}。
     *
     * @param code    平台业务码（建议取 {@link DeliveryErrorCode} 常量）
     * @param request 当前请求（读 traceId 用）
     */
    public ResponseEntity<Envelope<Object>> fail(int code, HttpServletRequest request) {
        return fail(code, null, request, null);
    }

    /**
     * 统一失败响应 + 3007 细分原因。
     *
     * @param code    平台业务码
     * @param reason  3007 的 {@code data.reason}；其余码传 {@code null}
     * @param request 当前请求（读 traceId 用）
     */
    public ResponseEntity<Envelope<Object>> fail(int code, DeliveryErrorReason reason,
                                                 HttpServletRequest request) {
        return fail(code, reason, request, null);
    }

    /** 统一失败响应 + 日志分级（5xxx 记 ERROR 带堆栈，其余记 WARN）：状态由业务码推出。 */
    private ResponseEntity<Envelope<Object>> fail(int code, DeliveryErrorReason reason,
                                                  HttpServletRequest request, Exception cause) {
        return failWithStatus(statusOf(code), code, reason, request, cause);
    }

    /**
     * 统一失败响应 + 显式 HTTP 状态（少数码对应多个状态时用：3006 的路由不存在是 404、
     * 方法不匹配是 405，见 {@link #handleMethodNotSupported}）。
     */
    private ResponseEntity<Envelope<Object>> failWithStatus(HttpStatus status, int code,
                                                            DeliveryErrorReason reason,
                                                            HttpServletRequest request,
                                                            Exception cause) {
        String traceId = DeliveryRequests.traceId(request);
        if (code >= ErrorCode.INTERNAL_ERROR) {
            log.error("映射 5xxx [traceId={}] code={} status={} message={}",
                    traceId, code, status.value(), cause == null ? "" : cause.getMessage(), cause);
        } else {
            log.warn("映射业务码 [traceId={}] code={} status={} message={}",
                    traceId, code, status.value(), cause == null ? "" : cause.getMessage());
        }
        Map<String, String> details = reason == null ? null : Map.of("reason", reason.name());
        return ResponseEntity.status(status).body(ErrorResponse.of(code, traceId, details));
    }

    /**
     * 业务码 → HTTP 状态（包内可见以便单测逐条钉死映射表）。
     *
     * <p>前 8 个 case 是本服务承诺码的显式口径（2004 必须是 429，不能落进 2xxx 的 403 段；
     * 5002 按 §1.5 是 503 而不是 504——这是本类与 TRADE 分段表的两处实质差别）；其余码按
     * 平台分段兜底，避免后续组误用其他码时全部变 500。</p>
     */
    static HttpStatus statusOf(int code) {
        return switch (code) {
            case DeliveryErrorCode.PARAM_MISSING -> HttpStatus.BAD_REQUEST;
            case DeliveryErrorCode.UNAUTHORIZED -> HttpStatus.UNAUTHORIZED;
            case DeliveryErrorCode.FORBIDDEN -> HttpStatus.FORBIDDEN;
            case DeliveryErrorCode.RATE_LIMITED -> HttpStatus.TOO_MANY_REQUESTS;
            case DeliveryErrorCode.OBJECT_NOT_FOUND -> HttpStatus.NOT_FOUND;
            case DeliveryErrorCode.STATUS_NOT_ALLOWED -> HttpStatus.UNPROCESSABLE_ENTITY;
            case DeliveryErrorCode.IDEMPOTENCY_CONFLICT -> HttpStatus.CONFLICT;
            case DeliveryErrorCode.DEPENDENCY_TIMEOUT -> HttpStatus.SERVICE_UNAVAILABLE;
            default -> statusOfSegment(code);
        };
    }

    /** 平台分段兜底：0→200、1xxx→400、2001→401、其余 2xxx→403、3006→404、3008→409、其余 3xxx→422、4xxx→502、5xxx（5002/5003）→503、其余 5xxx→500。 */
    private static HttpStatus statusOfSegment(int code) {
        if (code == ErrorCode.OK) {
            return HttpStatus.OK;
        }
        if (code > 0 && code < ErrorCode.UNAUTHORIZED) {
            return HttpStatus.BAD_REQUEST;
        }
        if (code == ErrorCode.UNAUTHORIZED) {
            return HttpStatus.UNAUTHORIZED;
        }
        if (code < ErrorCode.REALNAME_INCOMPLETE) {
            return HttpStatus.FORBIDDEN;
        }
        if (code == ErrorCode.OBJECT_NOT_FOUND) {
            return HttpStatus.NOT_FOUND;
        }
        if (code == ErrorCode.IDEMPOTENCY_CONFLICT) {
            return HttpStatus.CONFLICT;
        }
        if (code < ErrorCode.THIRD_PARTY_REALNAME_FAILED) {
            return HttpStatus.UNPROCESSABLE_ENTITY;
        }
        if (code < ErrorCode.INTERNAL_ERROR) {
            return HttpStatus.BAD_GATEWAY;
        }
        if (code == ErrorCode.DEPENDENCY_TIMEOUT || code == ErrorCode.GATEWAY_UNAVAILABLE) {
            return HttpStatus.SERVICE_UNAVAILABLE;
        }
        return HttpStatus.INTERNAL_SERVER_ERROR;
    }
}