package com.msz.prod.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.idempotency.IdempotencyException;
import com.msz.common.web.ErrorResponse;
import com.msz.common.web.TraceId;
import com.msz.prod.application.support.ReadFailureException;
import com.msz.prod.domain.support.ProdBusinessException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolationException;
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

import java.util.concurrent.TimeoutException;

/**
 * PROD 统一错误出口（design §2.2 / 变更设计 D14）：唯一形态是「HTTP 状态 + 业务码」双轨，
 * 响应体一律经公共层 {@link ErrorResponse#of(int, String)} 构造。
 *
 * <p><b>响应体口径</b>：{@code ErrorResponse.of(code, traceId)} 产出 {@code Envelope<Object>}，
 * 键序固定 {@code code/message/data/traceId/timestamp}；{@code message} 取
 * {@link ErrorCode#message(int)}，{@code data} 恒 {@code null}，{@code traceId} 按
 * {@link TraceId#read(String)} 只读取不生成（缺失/非法留空串，不拒绝请求）。
 * 不用 {@code ErrorResponse.toJson}：它只接受 {@code data} 为 {@code Map<String,String>}，
 * 而业务错误要求 {@code data=null}。</p>
 *
 * <p><b>HTTP × 业务码映射</b>（码值全部来自 {@code com.msz.common.api.ErrorCode}，本类不自造码值）：</p>
 * <table border="1">
 *   <caption>错误码到 HTTP 状态的映射</caption>
 *   <tr><th>情形</th><th>HTTP</th><th>业务码</th></tr>
 *   <tr><td>缺 {@code Idempotency-Key}</td><td>400</td><td>1001</td></tr>
 *   <tr><td>入参格式/枚举非法（含校验器异常）</td><td>400</td><td>1002</td></tr>
 *   <tr><td>{@code IllegalArgumentException} / {@code IllegalStateException}
 *       （含月表路由缺 {@code created_at}）</td><td>400</td><td>1003</td></tr>
 *   <tr><td>越权 / 归属不符</td><td>403</td><td>2002</td></tr>
 *   <tr><td>对象不存在</td><td>404</td><td>3006</td></tr>
 *   <tr><td>其余 3xxx 业务规则（3003 / 3005 / 3007 等）</td><td>422</td><td>原码</td></tr>
 *   <tr><td>幂等键冲突 / 同键跨场景</td><td>409</td><td>3008</td></tr>
 *   <tr><td>依赖读超时 / 熔断</td><td>504</td><td>5002</td></tr>
 * </table>
 *
 * <p><b>扩展点（已首次落地）</b>：{@link ReadFailureException}（读路径的前置判定）与
 * {@link ProdBusinessException}（写路径的状态机/校验）在本类注册 {@code @ExceptionHandler}，
 * 统一转调 {@link #fail(int, HttpServletRequest, Exception)}，因此全服务<b>只有一个错误出口</b>：
 * 同一包络、同一映射表、同一套日志分级。组 6 曾用第二个 advice 承接读路径，
 * 本次已并入本类并删除该 advice（design D14「统一错误出口」）。</p>
 *
 * <p>本类不 import {@code com.msz.prod.infrastructure}
 * （07 号 G-04），故存证链尾失败等基础设施异常由用例侧翻译为业务码后再经本出口输出。</p>
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    /** 幂等执行器的 1001（缺键）与 3008（同键跨场景/首执未完成）原样按码映射。 */
    @ExceptionHandler(IdempotencyException.class)
    public ResponseEntity<Envelope<Object>> handleIdempotency(IdempotencyException e, HttpServletRequest request) {
        return fail(e.getCode(), request, e);
    }

    /**
     * 读路径业务拒绝（商品/供应商不存在 → 3006，无绑定/归属不符 → 2002，参数类 → 1002/1003/2001）：
     * 由 {@link ReadFailureException} 携带码值，映射仍走 {@link #statusOf(int)}，不复制第二张表。
     */
    @ExceptionHandler(ReadFailureException.class)
    public ResponseEntity<Envelope<Object>> handleReadFailure(ReadFailureException e, HttpServletRequest request) {
        return fail(e.code(), request, e);
    }

    /**
     * 写路径业务拒绝（状态机 3007、报告过期 3003、供应商未入驻 3005、越权 2002、参数 1002 等）：
     * 码值一律由用例/领域层给出（{@link ProdBusinessException#code()}），本类只做状态翻译。
     */
    @ExceptionHandler(ProdBusinessException.class)
    public ResponseEntity<Envelope<Object>> handleBusiness(ProdBusinessException e, HttpServletRequest request) {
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

    /**
     * 调用形态非法 → 1003（design §3 方案甲）：月表路由缺 {@code createdAt} 时
     * {@code MonthlyShardingInterceptor} 抛 {@code IllegalStateException}，这里显式翻成 400，
     * 不落 500（本变更 16 个 operation 无「按收藏号单键查」的调用面，该分支只作防御）。
     */
    @ExceptionHandler({IllegalArgumentException.class, IllegalStateException.class})
    public ResponseEntity<Envelope<Object>> handleIllegalArgument(RuntimeException e, HttpServletRequest request) {
        return fail(ErrorCode.PARAM_RANGE, request, e);
    }

    /** 依赖读超时 / 熔断（CRED 2000ms、AICORE 3000ms）→ 504 + 5002，可重试。 */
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
     * 2xxx→403、3006→404、3008→409、其余 3xxx→422、4xxx→502、5002→504、其余 5xxx→500。</p>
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
        return HttpStatus.INTERNAL_SERVER_ERROR;
    }
}