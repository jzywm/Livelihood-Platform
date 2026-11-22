package com.msz.profile.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.ErrorResponse;
import com.msz.profile.controller.support.ProfileRequests;
import com.msz.profile.domain.support.ProfileBusinessException;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.SQLException;
import java.util.Map;
import org.apache.ibatis.exceptions.PersistenceException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;

/**
 * 画像服务统一错误出口：异常 → 统一 {@link Envelope} + 平台既有业务码。
 *
 * <p><b>映射口径（HTTP 状态 × 业务码，沿用 acc / cred 同一矩阵）</b></p>
 * <ul>
 *   <li>{@link ProfileBusinessException} 按 {@code code()} 分段：1xxx → 400；2001 → 401；
 *       2002 / 2003（鉴权段其余码）→ 403；3006 → 404；其余 3xxx → 422；4xxx → 502；5xxx → 500
 *       （见 {@link #statusOf(int)}）。</li>
 *   <li>{@link DuplicateKeyException}（唯一键冲突，如 {@code uk_account_source} 并发写入）→ 422 + 3008
 *       {@link ErrorCode#IDEMPOTENCY_CONFLICT}；它与 {@link DataAccessException} 是父子关系，必须单列。</li>
 *   <li>{@link DataAccessException} / {@link PersistenceException} / {@link SQLException}
 *       （本项目没有 {@code mybatis-spring}，真实 SQL 失败抛 MyBatis 原始异常）→ 500 + 5001
 *       {@link ErrorCode#DB_ERROR}。</li>
 *   <li>框架入参异常：缺必填参数 / 参数类型不匹配 → 400 + 1001 {@link ErrorCode#PARAM_MISSING}；
 *       请求体不可解析 → 400 + 1002 {@link ErrorCode#PARAM_FORMAT}。</li>
 *   <li>兜底：其余未受控异常 → 500 + 5000 {@link ErrorCode#INTERNAL_ERROR}，异常 message / 堆栈只进日志。</li>
 * </ul>
 *
 * <p><b>不新增错误码</b>：只引用 {@link ErrorCode} 既有常量，不落码值字面量、不定义枚举。</p>
 *
 * <p><b>响应体</b>：一律经 {@link ErrorResponse#of(int, String, Map)} 产出——message 取
 * {@link ErrorCode#message(int)} 默认文案；参数段 {@code 1003}（枚举/范围非法）额外把异常自带的
 * 中文说明放进 {@code data.details.reason}（如「数据源 REALNAME 不可在此处切换」），使其对调用方
 * 可见而非只进日志；其余码 {@code data} 恒为 null。键序 code/message/data/traceId/timestamp 由
 * {@link Envelope} 组件顺序固定。</p>
 *
 * <p><b>traceId 只读不生成</b>：经 {@link ProfileRequests#traceId(HttpServletRequest)} 读取请求头；
 * 生成职责唯一归网关。</p>
 *
 * <p><b>不抢过滤器层的路径</b>：{@code InternalTokenFilter} 在 {@code Filter} 层直接写
 * 401 + 2001，请求不会进入 {@code DispatcherServlet}，本 advice 只在「已进入 Controller 之后」生效。</p>
 *
 * <p><b>落位</b>：{@code controller/}（07 号 §五 第 3 条：{@code @RestControllerAdvice} 属 handler
 * 逻辑层，不新建 {@code handler/} 包）；业务异常取 {@code domain/support}，traceId 读取取
 * {@code controller/support}，不 import {@code repository} / {@code infrastructure}（G-04）。</p>
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    /** 领域业务异常 → 按业务码分段映射 HTTP 状态；1003 的拒绝理由进 {@code data.details.reason}。 */
    @ExceptionHandler(ProfileBusinessException.class)
    public ResponseEntity<Envelope<Object>> handleBusiness(ProfileBusinessException e,
                                                           HttpServletRequest request) {
        return fail(e.code(), statusOf(e.code()), request, e, reasonOf(e));
    }

    /** 唯一键冲突 → 422 + 3008，不新增「重复授权」专用码。 */
    @ExceptionHandler(DuplicateKeyException.class)
    public ResponseEntity<Envelope<Object>> handleDuplicateKey(DuplicateKeyException e,
                                                               HttpServletRequest request) {
        return fail(ErrorCode.IDEMPOTENCY_CONFLICT, statusOf(ErrorCode.IDEMPOTENCY_CONFLICT), request, e);
    }

    /** Spring 数据访问异常（冲突码已由上一个 handler 接走）→ 500 + 5001。 */
    @ExceptionHandler(DataAccessException.class)
    public ResponseEntity<Envelope<Object>> handleDataAccess(DataAccessException e,
                                                             HttpServletRequest request) {
        return fail(ErrorCode.DB_ERROR, HttpStatus.INTERNAL_SERVER_ERROR, request, e);
    }

    /** MyBatis / JDBC 原始数据访问失败 → 500 + 5001（无 mybatis-spring，不会被翻译成 DataAccessException）。 */
    @ExceptionHandler({PersistenceException.class, SQLException.class})
    public ResponseEntity<Envelope<Object>> handlePersistence(Exception e, HttpServletRequest request) {
        return fail(ErrorCode.DB_ERROR, HttpStatus.INTERNAL_SERVER_ERROR, request, e);
    }

    /** 必填查询参数缺失 / 参数类型不匹配 → 400 + 1001。 */
    @ExceptionHandler({MissingServletRequestParameterException.class, MethodArgumentTypeMismatchException.class})
    public ResponseEntity<Envelope<Object>> handleBadParameter(Exception e, HttpServletRequest request) {
        return fail(ErrorCode.PARAM_MISSING, HttpStatus.BAD_REQUEST, request, e);
    }

    /** 请求体不可解析（非法 JSON / 类型不符）→ 400 + 1002。 */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<Envelope<Object>> handleUnreadableBody(HttpMessageNotReadableException e,
                                                                 HttpServletRequest request) {
        return fail(ErrorCode.PARAM_FORMAT, HttpStatus.BAD_REQUEST, request, e);
    }

    /** 兜底：未受控异常 → 500 + 5000，细节只进日志，不泄漏给调用方。 */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<Envelope<Object>> handleUnexpected(Exception e, HttpServletRequest request) {
        return fail(ErrorCode.INTERNAL_ERROR, HttpStatus.INTERNAL_SERVER_ERROR, request, e);
    }

    /**
     * 业务码 → HTTP 状态：按平台分段区间判定（参数段 → 400；鉴权段内 2001 锚点 → 401、其余 → 403；
     * 业务段内 3006 锚点 → 404、其余 → 422；依赖段 → 502；系统段 → 500）。
     *
     * <p>段内锚点只经 {@link ErrorCode} 常量比较，不落具体码值字面量；分段外（含 0）落 400。</p>
     */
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

    /** 统一失败响应：先记日志再回写信封（不吞异常）。 */
    private ResponseEntity<Envelope<Object>> fail(int code, HttpStatus status,
                                                  HttpServletRequest request, Exception e) {
        return fail(code, status, request, e, null);
    }

    /** 统一失败响应：{@code details} 落 {@code data}（空则 data=null）。 */
    private ResponseEntity<Envelope<Object>> fail(int code, HttpStatus status,
                                                  HttpServletRequest request, Exception e,
                                                  Map<String, String> details) {
        String traceId = ProfileRequests.traceId(request);
        if (status.is5xxServerError()) {
            log.error("映射错误 [traceId={}] code={} status={} type={}",
                    traceId, code, status.value(), e.getClass().getName(), e);
        } else {
            log.warn("映射错误 [traceId={}] code={} status={} type={} message={}",
                    traceId, code, status.value(), e.getClass().getName(), e.getMessage());
        }
        return ResponseEntity.status(status).body(ErrorResponse.of(code, traceId, details));
    }

    /**
     * 参数段 1003 的对外说明：把异常 message 放进 {@code data.details.reason}。
     *
     * <p>只对「枚举/范围非法」开放：这类说明由本服务主动构造（如「数据源 REALNAME 不可在此处切换」），
     * 不含库内标识或内部细节；其余码（2001/2002/3006/5001/5000 …）保持 {@code data=null}，
     * 不把内部 message 暴露给调用方。</p>
     */
    private static Map<String, String> reasonOf(ProfileBusinessException e) {
        String message = e.getMessage();
        if (e.code() != ErrorCode.PARAM_RANGE || message == null || message.isBlank()) {
            return null;
        }
        return Map.of("reason", message.trim());
    }
}