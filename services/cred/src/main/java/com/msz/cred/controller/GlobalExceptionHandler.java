package com.msz.cred.controller;

import com.msz.common.api.Envelope;
import com.msz.common.api.ErrorCode;
import com.msz.common.web.ErrorResponse;
import com.msz.cred.controller.support.CredRequests;
import com.msz.cred.domain.support.CredBusinessException;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.SQLException;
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
 * CRED 统一错误出口（任务 7.1，design D13）：异常 → 统一 {@link Envelope} + 平台既有业务码。
 *
 * <p><b>映射口径（HTTP 状态 × 业务码，沿用 acc/civic 同一矩阵）</b></p>
 * <ul>
 *   <li>{@link CredBusinessException} 按 {@code code()} 分段：1xxx → 400；2001 → 401；
 *       2002 / 2003（鉴权段其余码，如 2004）→ 403；3006 → 404；其余 3xxx → 422；4xxx → 502；
 *       5xxx → 500（见 {@link #statusOf(int)}）。</li>
 *   <li>{@link DuplicateKeyException}（唯一键冲突，含同一营业执照重复入驻）→ 422 + 3008
 *       {@link ErrorCode#IDEMPOTENCY_CONFLICT}；冲突码属 3xxx 业务段，状态与分段矩阵一致。</li>
 *   <li>{@link DataAccessException}（含冲突以外的所有数据访问失败）→ 500 + 5001
 *       {@link ErrorCode#DB_ERROR}。</li>
 *   <li>{@link PersistenceException} / {@link SQLException}（本项目<b>没有 mybatis-spring</b>，
 *       真实 SQL 失败抛的是 MyBatis 原始异常而非 {@code DataAccessException}）→ 500 + 5001
 *       {@link ErrorCode#DB_ERROR}，与上一条同一码值口径。</li>
 *   <li>框架入参异常（R-10）：{@link MissingServletRequestParameterException} /
 *       {@link MethodArgumentTypeMismatchException} → 400 + 1001 {@link ErrorCode#PARAM_MISSING}；
 *       {@link org.springframework.http.converter.HttpMessageNotReadableException} → 400 + 1002
 *       {@link ErrorCode#PARAM_FORMAT}。</li>
 *   <li>兜底（R-10）：其余未受控 {@link Exception} → 500 + 5000 {@link ErrorCode#INTERNAL_ERROR}，
 *       异常 message / 堆栈只进日志，响应只含统一信封的 5 个键（不泄漏内部信息）。</li>
 * </ul>
 *
 * <p><b>不新增错误码</b>：本类只引用 {@link ErrorCode} 既有常量，不落任何码值字面量、不定义枚举
 * （design D13 与 cred-dev-env「不新增错误码」）。</p>
 *
 * <p><b>响应体</b>：一律经 {@link ErrorResponse#of(int, String)} 产出——{@code message} 取
 * {@link ErrorCode#message(int)} 默认文案，{@code data} 恒为 null，键序
 * code/message/data/traceId/timestamp 由 {@link Envelope} 组件顺序固定。</p>
 *
 * <p><b>traceId 只读不生成</b>：经 {@link CredRequests#traceId(HttpServletRequest)} 读取请求头
 * {@value com.msz.common.web.TraceId#HEADER_NAME}；合法值原样透传，缺失/空白/非法时为空串——
 * 不生成新标识、不拒绝请求（生成职责唯一归网关）。</p>
 *
 * <p><b>不抢过滤器层的路径</b>：{@code TrustedHeaderAuthFilter}（401 + 2001 / 403 + 2002）与
 * {@code InternalTokenFilter}（401 + 2001）在 {@code Filter} 层直接写响应，请求不会进入
 * {@code DispatcherServlet}，因此本 advice 永远不会看到这两类拒绝，也不会改写它们已写出的信封。
 * 本类只在「已进入 Controller 之后」的异常上生效。</p>
 *
 * <p><b>边界</b>：{@code controller/} 物理位置（07 号 §5 第 3 条：{@code @RestControllerAdvice} 属
 * handler 逻辑层，不新建 {@code handler/} 包）；不 import {@code repository} / {@code infrastructure}
 * （G-04），业务异常取 {@code domain/support}，traceId 读取取 {@code controller/support}。</p>
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    /**
     * 领域业务异常 → 按业务码分段映射 HTTP 状态（口径见 {@link #statusOf(int)}）。
     *
     * <p>异常自带 message 只进日志（4xx 记 warn / 5xx 记 error），响应 message 仍走
     * {@link ErrorResponse#of(int, String)} 的默认口径——避免把内部措辞（可能含库内标识）
     * 泄漏给调用方。</p>
     */
    @ExceptionHandler(CredBusinessException.class)
    public ResponseEntity<Envelope<Object>> handleBusiness(CredBusinessException e, HttpServletRequest request) {
        return fail(e.code(), statusOf(e.code()), request, e);
    }

    /**
     * 唯一键冲突 → 422 + 3008 {@code IDEMPOTENCY_CONFLICT}（design D13：不新增「重复入驻」专用码）。
     *
     * <p>必须显式声明：{@link DuplicateKeyException} 是 {@link DataAccessException} 的子类，
     * 不单独接住就会被下一个 handler 统一成 5001。</p>
     */
    @ExceptionHandler(DuplicateKeyException.class)
    public ResponseEntity<Envelope<Object>> handleDuplicateKey(DuplicateKeyException e, HttpServletRequest request) {
        return fail(ErrorCode.IDEMPOTENCY_CONFLICT, statusOf(ErrorCode.IDEMPOTENCY_CONFLICT), request, e);
    }

    /** 数据访问异常（冲突码已由上一个 handler 单独接走）→ 500 + 5001 {@code DB_ERROR}。 */
    @ExceptionHandler(DataAccessException.class)
    public ResponseEntity<Envelope<Object>> handleDataAccess(DataAccessException e, HttpServletRequest request) {
        return fail(ErrorCode.DB_ERROR, HttpStatus.INTERNAL_SERVER_ERROR, request, e);
    }

    /**
     * MyBatis / JDBC 的真实数据访问失败 → 500 + 5001 {@code DB_ERROR}（design D13，不新增码）。
     *
     * <p><b>为什么 {@link DataAccessException} 分支在本项目不可达</b>：CRED 手写
     * {@code SqlSessionFactory}、<b>没有 mybatis-spring</b>，MyBatis 抛出的原始异常不会被翻译成 Spring 的
     * {@code DataAccessException}——真实 SQL 失败（语法错、连接中断等）抛的是
     * {@link PersistenceException}，其 cause 通常是 {@link SQLException}。不显式接住就会落到
     * {@link #handleUnexpected} 被当成 5000，与映射矩阵「数据访问失败 → 5001」不符。</p>
     *
     * <p>{@link SQLException} 与 {@link PersistenceException} 合并进同一 handler：两者是同一语义
     * （数据库访问失败）的两个层次（JDBC 原生 / MyBatis 包装），分开写会让 5001 口径出现两处实现。
     * 响应体仍由 {@link ErrorResponse#of(int, String)} 产出——{@code data=null}，异常 message 与 SQL
     * 片段只进日志、不外泄（R-10）。</p>
     */
    @ExceptionHandler({PersistenceException.class, SQLException.class})
    public ResponseEntity<Envelope<Object>> handlePersistence(Exception e, HttpServletRequest request) {
        return fail(ErrorCode.DB_ERROR, HttpStatus.INTERNAL_SERVER_ERROR, request, e);
    }

    /**
     * 必填查询参数缺失 / 参数类型不匹配 → 400 + 1001 {@code PARAM_MISSING}（R-10）。
     *
     * <p>两者都是「调用方没给出可用入参」的同一语义，按裁决统一落参数段既有码 1001；
     * 直接抛到 Spring 只会得到默认错误体，不是统一信封。</p>
     */
    @ExceptionHandler({MissingServletRequestParameterException.class, MethodArgumentTypeMismatchException.class})
    public ResponseEntity<Envelope<Object>> handleBadParameter(Exception e, HttpServletRequest request) {
        return fail(ErrorCode.PARAM_MISSING, HttpStatus.BAD_REQUEST, request, e);
    }

    /**
     * 请求体不可解析（非法 JSON / 类型不符）→ 400 + 1002 {@code PARAM_FORMAT}（R-10）。
     *
     * <p>这是框架在进入 Controller 之前抛出的转换失败；不接住同样会落到 Spring 默认错误体。</p>
     */
    @ExceptionHandler(HttpMessageNotReadableException.class)
    public ResponseEntity<Envelope<Object>> handleUnreadableBody(HttpMessageNotReadableException e,
                                                                 HttpServletRequest request) {
        return fail(ErrorCode.PARAM_FORMAT, HttpStatus.BAD_REQUEST, request, e);
    }

    /**
     * 兜底：未受控异常 → 500 + 5000 {@code INTERNAL_ERROR}（R-10：统一信封必须覆盖最外层）。
     *
     * <p><b>不得泄漏内部信息</b>：异常 message / 堆栈只进日志，响应 message 恒为
     * {@link ErrorCode#message(int)} 默认文案（「内部错误」），响应体只有统一信封的 5 个键。</p>
     */
    @ExceptionHandler(Exception.class)
    public ResponseEntity<Envelope<Object>> handleUnexpected(Exception e, HttpServletRequest request) {
        return fail(ErrorCode.INTERNAL_ERROR, HttpStatus.INTERNAL_SERVER_ERROR, request, e);
    }

    /**
     * 业务码 → HTTP 状态：按平台分段区间判定（参数段 → 400；鉴权段内 2001 锚点 → 401、其余 → 403；
     * 业务段内 3006 锚点 → 404、其余 → 422；依赖段 → 502；系统段 → 500）。
     *
     * <p>段内锚点只经 {@link ErrorCode} 常量比较，本方法不落任何具体码值字面量。分段外的
     * {@code code < 2000}（含 0）落 400，与 acc/civic 同口径。</p>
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

    /**
     * 统一失败响应：先记日志再回写信封（不吞异常）。
     *
     * <p>日志分级：5xx 记 error + 异常类型与堆栈，4xx 记 warn + 异常类型与 message；5xx 的细节只进
     * 日志，响应 message 仍取 {@link ErrorCode#message(int)} 默认口径。</p>
     */
    private ResponseEntity<Envelope<Object>> fail(int code, HttpStatus status,
                                                  HttpServletRequest request, Exception e) {
        String traceId = CredRequests.traceId(request);
        if (status.is5xxServerError()) {
            log.error("映射错误 [traceId={}] code={} status={} type={}",
                    traceId, code, status.value(), e.getClass().getName(), e);
        } else {
            log.warn("映射错误 [traceId={}] code={} status={} type={} message={}",
                    traceId, code, status.value(), e.getClass().getName(), e.getMessage());
        }
        return ResponseEntity.status(status).body(ErrorResponse.of(code, traceId));
    }
}
