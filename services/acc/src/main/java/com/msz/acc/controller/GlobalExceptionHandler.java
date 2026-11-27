package com.msz.acc.controller;

import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.infrastructure.auth.AccessDeniedException;
import com.msz.acc.infrastructure.auth.AuthException;
import com.msz.acc.infrastructure.auth.session.SessionStoreUnavailableException;
import com.msz.acc.infrastructure.gateway.ChannelTimeoutException;
import com.msz.acc.infrastructure.gateway.ChannelUnavailableException;
import com.msz.acc.infrastructure.logging.LogMasker;
import com.msz.acc.infrastructure.tx.TransactionBoundaryFilter;
import com.msz.acc.infrastructure.web.TraceIds;
import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.ErrorResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

import java.io.PrintWriter;
import java.io.StringWriter;
import java.util.concurrent.TimeoutException;

/**
 * 全局异常 → 统一 Envelope/错误码映射（S5）。
 *
 * <p>映射口径（HTTP 状态 × 业务码）：1xxx→400；2001→401；2002/2003→403；3006→404；其余 3xxx→422；
 * 4xxx→502；5xxx→500。5xxx 细节只进日志，响应 message 统一口径（ErrorCode.message）。</p>
 *
 * <p>响应体构造（design D6：共享构造，不共享 handler 类）：本 servlet 侧 handler 保留，
 * 但响应体一律经 {@link ErrorResponse#of(int, String)} 产出——message 取 ErrorCode 默认口径，
 * traceId 按 D5 只读取、不生成。</p>
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    /**
     * 异常消息的日志脱敏器（spec「刷新令牌不落日志」）：异常消息可能携带调用方回显的参数，
     * 落日志前统一按凭据键（含 {@code refreshToken}）与令牌形态脱敏。
     */
    private static final LogMasker LOG_MASKER = new LogMasker();

    @ExceptionHandler(AccBusinessException.class)
    public ResponseEntity<Envelope<Object>> handleBusiness(AccBusinessException e, HttpServletRequest request) {
        return fail(e.code(), statusOf(e.code()), request, e);
    }

    @ExceptionHandler(AuthException.class)
    public ResponseEntity<Envelope<Object>> handleAuth(AuthException e, HttpServletRequest request) {
        return fail(ErrorCode.UNAUTHORIZED, HttpStatus.UNAUTHORIZED, request, e);
    }

    @ExceptionHandler(AccessDeniedException.class)
    public ResponseEntity<Envelope<Object>> handleAccessDenied(AccessDeniedException e, HttpServletRequest request) {
        return fail(ErrorCode.FORBIDDEN, HttpStatus.FORBIDDEN, request, e);
    }

    @ExceptionHandler(MissingServletRequestParameterException.class)
    public ResponseEntity<Envelope<Object>> handleMissingParameter(MissingServletRequestParameterException e,
                                                                   HttpServletRequest request) {
        return fail(ErrorCode.PARAM_MISSING, HttpStatus.BAD_REQUEST, request, e);
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<Envelope<Object>> handleTypeMismatch(MethodArgumentTypeMismatchException e,
                                                               HttpServletRequest request) {
        return fail(ErrorCode.PARAM_FORMAT, HttpStatus.BAD_REQUEST, request, e);
    }

    @ExceptionHandler({MethodArgumentNotValidException.class, ConstraintViolationException.class,
            HttpMessageNotReadableException.class})
    public ResponseEntity<Envelope<Object>> handleInvalidBody(Exception e, HttpServletRequest request) {
        return fail(ErrorCode.PARAM_FORMAT, HttpStatus.BAD_REQUEST, request, e);
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<Envelope<Object>> handleIllegalArgument(IllegalArgumentException e,
                                                                  HttpServletRequest request) {
        return fail(ErrorCode.PARAM_RANGE, HttpStatus.BAD_REQUEST, request, e);
    }

    @ExceptionHandler(DuplicateKeyException.class)
    public ResponseEntity<Envelope<Object>> handleDuplicateKey(DuplicateKeyException e, HttpServletRequest request) {
        return fail(ErrorCode.IDEMPOTENCY_CONFLICT, HttpStatus.UNPROCESSABLE_ENTITY, request, e);
    }

    @ExceptionHandler(DataAccessException.class)
    public ResponseEntity<Envelope<Object>> handleDataAccess(DataAccessException e, HttpServletRequest request) {
        return fail(ErrorCode.DB_ERROR, HttpStatus.INTERNAL_SERVER_ERROR, request, e);
    }

    @ExceptionHandler({TimeoutException.class, ChannelTimeoutException.class})
    public ResponseEntity<Envelope<Object>> handleTimeout(Exception e, HttpServletRequest request) {
        return fail(ErrorCode.DEPENDENCY_TIMEOUT, HttpStatus.INTERNAL_SERVER_ERROR, request, e);
    }

    @ExceptionHandler(ChannelUnavailableException.class)
    public ResponseEntity<Envelope<Object>> handleChannelUnavailable(ChannelUnavailableException e,
                                                                     HttpServletRequest request) {
        return fail(ErrorCode.CHANNEL_FAILED, HttpStatus.BAD_GATEWAY, request, e);
    }

    /**
     * 会话存储不可用（spec「Session store unavailable fails fast」）：**503 + 5003**，
     * 登录/换发/登出快速失败且未签发任何 token（不降级为无法吊销的本地兜底）。
     *
     * <p>复用「依赖不可用」码 5003（不新增错误码，与 PDD v1.18 §6.2 注一致）；细节只进日志，
     * 响应 message 统一口径。</p>
     */
    @ExceptionHandler(SessionStoreUnavailableException.class)
    public ResponseEntity<Envelope<Object>> handleSessionStoreUnavailable(SessionStoreUnavailableException e,
                                                                         HttpServletRequest request) {
        return fail(ErrorCode.GATEWAY_UNAVAILABLE, HttpStatus.SERVICE_UNAVAILABLE, request, e);
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<Envelope<Object>> handleUnexpected(Exception e, HttpServletRequest request) {
        // 失败信号：异常已被本处理器转为错误 Envelope，事务边界须据此回滚（否则失败请求会提交半成品）
        TransactionBoundaryFilter.markRollbackOnly(request);
        String traceId = TraceIds.of(request);
        // 不把原始 Throwable 交给日志框架：它的 message 与 cause 链可能回显 refreshToken 等凭据原文
        log.error("未捕获异常 [traceId={}] exception={} message={} stack={}", traceId,
                e.getClass().getName(), maskedMessage(e), maskedStackTrace(e));
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ErrorResponse.of(ErrorCode.INTERNAL_ERROR, traceId));
    }

    /**
     * 统一失败响应：状态码分段由调用方决定，响应体一律经 {@link ErrorResponse} 构造
     * （message 取 {@link ErrorCode#message(int)} 默认口径，traceId 只读取不生成）。
     */
    private ResponseEntity<Envelope<Object>> fail(int code, HttpStatus status,
                                                  HttpServletRequest request, Exception e) {
        // 失败信号：同上——错误 Envelope 一经产出，本请求的事务边界必须回滚而非提交
        TransactionBoundaryFilter.markRollbackOnly(request);
        String traceId = TraceIds.of(request);
        // 脱敏后再落日志：异常消息可能回显请求参数，MUST NOT 出现 refreshToken 等凭据原文
        String maskedMessage = maskedMessage(e);
        if (code >= 5000) {
            // 同样不传原始 Throwable：栈里的异常 message 未经脱敏，会绕过上面的处理
            log.error("映射 5xxx [traceId={}] code={} exception={} message={} stack={}", traceId, code,
                    e.getClass().getName(), maskedMessage, maskedStackTrace(e));
        } else {
            log.warn("映射业务码 [traceId={}] code={} message={}", traceId, code, maskedMessage);
        }
        return ResponseEntity.status(status).body(ErrorResponse.of(code, traceId));
    }

    /** 异常消息脱敏（{@code refreshToken} 等凭据原文与其片段不得进入日志）。 */
    private static String maskedMessage(Throwable e) {
        return LOG_MASKER.mask(e == null ? null : e.getMessage());
    }

    /**
     * 脱敏后的异常栈：仅在 5xx / 兜底分支使用，**不**把原始 {@code Throwable} 交给日志框架。
     *
     * <p>栈文本里的异常 message 与 cause 链同样可能携带凭据，故整体再过一遍 {@link LogMasker}。</p>
     */
    private static String maskedStackTrace(Throwable e) {
        if (e == null) {
            return "";
        }
        StringWriter writer = new StringWriter();
        e.printStackTrace(new PrintWriter(writer));
        return LOG_MASKER.mask(writer.toString());
    }

    private static HttpStatus statusOf(int code) {
        if (code < 2000) {
            return HttpStatus.BAD_REQUEST;
        }
        if (code == ErrorCode.UNAUTHORIZED) {
            return HttpStatus.UNAUTHORIZED;
        }
        if (code < 3000) {
            return HttpStatus.FORBIDDEN;
        }
        if (code == ErrorCode.OBJECT_NOT_FOUND) {
            return HttpStatus.NOT_FOUND;
        }
        if (code < 4000) {
            return HttpStatus.UNPROCESSABLE_ENTITY;
        }
        if (code < 5000) {
            return HttpStatus.BAD_GATEWAY;
        }
        return HttpStatus.INTERNAL_SERVER_ERROR;
    }
}
