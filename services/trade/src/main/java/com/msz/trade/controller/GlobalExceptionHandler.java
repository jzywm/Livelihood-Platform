package com.msz.trade.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.ErrorResponse;
import com.msz.common.web.TraceId;
import com.msz.trade.domain.support.TradeBusinessException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolationException;
import java.util.concurrent.TimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/**
 * TRADE 统一错误出口（design D14）：唯一形态是「HTTP 状态 + 业务码」双轨，响应体一律经公共层
 * {@link ErrorResponse#of(int, String)} 构造（键序固定 {@code code/message/data/traceId/timestamp}，
 * {@code data} 恒 {@code null}）。
 *
 * <p><b>映射表（design D14 逐条，本组一次性落全，后续组只按码抛出、不再改本类）</b>：</p>
 * <table border="1">
 *   <caption>业务码 → HTTP 状态</caption>
 *   <tr><th>业务码</th><th>HTTP</th><th>语义 / 抛出点</th></tr>
 *   <tr><td>1001</td><td>400</td><td>参数缺失（缺 {@code Idempotency-Key} 等）</td></tr>
 *   <tr><td>1002</td><td>400</td><td>参数格式 / 枚举非法（含 Bean Validation）</td></tr>
 *   <tr><td>1003</td><td>400</td><td>枚举/范围非法；<b>含月表路由缺 {@code created_at}</b>（Ruling 3）</td></tr>
 *   <tr><td>2001</td><td>401</td><td>未登录 / Token 失效（内部 Token 缺失）</td></tr>
 *   <tr><td>2002 / 2003</td><td>403</td><td>越权 / IDOR；MFA 未通过（放款类敏感操作）</td></tr>
 *   <tr><td>3006</td><td>404</td><td>对象不存在</td></tr>
 *   <tr><td>3007</td><td>422</td><td>状态机不允许该操作（含重复互评）</td></tr>
 *   <tr><td>3008</td><td>409</td><td>幂等键冲突 / 同键跨场景</td></tr>
 *   <tr><td>3001~3009（除 3006/3007/3008）</td><td>422</td><td>其余业务规则</td></tr>
 *   <tr><td>4xxx</td><td>502</td><td>第三方依赖失败（真实名 / 通道 / AI / 短信）</td></tr>
 *   <tr><td>5002</td><td>504</td><td>依赖读超时 / 熔断（PROD 2000ms 等）</td></tr>
 *   <tr><td>5003</td><td>503</td><td>依赖方不可用</td></tr>
 *   <tr><td>5000 / 5001 / 其它 5xxx</td><td>500</td><td>内部错误 / 数据库错误</td></tr>
 * </table>
 *
 * <p><b>缺 {@code created_at} 为什么是 400 + 1003 而不是 500</b>：调用形态问题（调月表 Mapper
 * 却不肯给路由键），且必须<b>不落库</b>。实现走父 agent Ruling 3 方案 a：
 * {@code repository/ShardingKeySupport} 在 {@code openSession()} 之前抛
 * {@link TradeBusinessException}（1003），本类按码翻译。<b>不</b>把 {@code IllegalStateException}
 * 全局映射成 1003（那会把真正的程序缺陷报成 400，Ruling 3 明令禁止），故本类没有
 * {@code IllegalStateException} 的处理器分支，落到 {@link #handleUnexpected(Exception, HttpServletRequest)}
 * 的 500 兜底。</p>
 *
 * <p><b>后续组如何复用</b>：类 FQN 固定为 {@code com.msz.trade.controller.GlobalExceptionHandler}；
 * 业务代码只抛 {@link TradeBusinessException}（码取 {@code ErrorCode} 常量）或
 * {@code com.msz.common.idempotency.IdempotencyException}，本类不改映射表。若后续组需要按码直出，
 * 调 {@link #fail(int, HttpServletRequest)} 即可。</p>
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    /** 业务拒绝：码值由抛出方给出（1003 / 2002 / 2003 / 3006 / 3007 / 3008 …），本类只做状态翻译。 */
    @ExceptionHandler(TradeBusinessException.class)
    public ResponseEntity<Envelope<Object>> handleBusiness(TradeBusinessException e, HttpServletRequest request) {
        return fail(e.code(), request, e);
    }

    /** {@code @RequestParam} 缺失 → 1001。 */
    @ExceptionHandler(MissingServletRequestParameterException.class)
    public ResponseEntity<Envelope<Object>> handleMissingParameter(MissingServletRequestParameterException e,
                                                                  HttpServletRequest request) {
        return fail(ErrorCode.PARAM_MISSING, request, e);
    }

    /** Bean Validation / 类型不匹配 / 请求体不可解析 → 1002。 */
    @ExceptionHandler({MethodArgumentNotValidException.class, ConstraintViolationException.class,
            MethodArgumentTypeMismatchException.class, HttpMessageNotReadableException.class})
    public ResponseEntity<Envelope<Object>> handleInvalidArgument(Exception e, HttpServletRequest request) {
        return fail(ErrorCode.PARAM_FORMAT, request, e);
    }

    /** 依赖读超时 / 连不上（PROD 2000ms 读超时等）→ 504 + 5002，可重试（design D11）。 */
    @ExceptionHandler({TimeoutException.class, ResourceAccessException.class})
    public ResponseEntity<Envelope<Object>> handleDependencyTimeout(Exception e, HttpServletRequest request) {
        return fail(ErrorCode.DEPENDENCY_TIMEOUT, request, e);
    }

    /** 兜底：未分类异常 → 500 + 5000，细节只进日志（不向客户端泄漏堆栈）。 */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<Envelope<Object>> handleUnexpected(Exception e, HttpServletRequest request) {
        return fail(ErrorCode.INTERNAL_ERROR, request, e);
    }

    /**
     * 统一失败响应（供后续业务异常复用）：状态码由 {@link #statusOf(int)} 决定，
     * 响应体经 {@link ErrorResponse#of(int, String)} 产出。
     */
    public ResponseEntity<Envelope<Object>> fail(int code, HttpServletRequest request) {
        return fail(code, request, null);
    }

    /** 统一失败响应 + 日志分级（5xxx 记 ERROR 带堆栈，其余记 WARN）。 */
    public ResponseEntity<Envelope<Object>> fail(int code, HttpServletRequest request, Exception cause) {
        String traceId = TraceId.read(request == null ? null : request.getHeader(TraceId.HEADER_NAME));
        HttpStatus status = statusOf(code);
        if (code >= ErrorCode.INTERNAL_ERROR) {
            log.error("映射 5xxx [traceId={}] code={} status={} message={}",
                    traceId, code, status.value(), cause == null ? "" : cause.getMessage(), cause);
        } else {
            log.warn("映射业务码 [traceId={}] code={} status={} message={}",
                    traceId, code, status.value(), cause == null ? "" : cause.getMessage());
        }
        return ResponseEntity.status(status).body(ErrorResponse.of(code, traceId));
    }

    /**
     * 业务码 → HTTP 状态（包内可见以便单测逐条钉死映射表）。
     *
     * <p>分段边界一律用 {@link ErrorCode} 常量表达，不写字面量码值：1xxx→400、2001→401、
     * 2002/2003→403、3006→404、3008→409、其余 3xxx→422、4xxx→502、5002→504、5003→503、
     * 其余 5xxx→500（design D14）。</p>
     */
    static HttpStatus statusOf(int code) {
        if (code == ErrorCode.OK) {
            return HttpStatus.OK;
        }
        if (code < ErrorCode.UNAUTHORIZED) {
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
        if (code == ErrorCode.DEPENDENCY_TIMEOUT) {
            return HttpStatus.GATEWAY_TIMEOUT;
        }
        if (code == ErrorCode.GATEWAY_UNAVAILABLE) {
            return HttpStatus.SERVICE_UNAVAILABLE;
        }
        return HttpStatus.INTERNAL_SERVER_ERROR;
    }
}