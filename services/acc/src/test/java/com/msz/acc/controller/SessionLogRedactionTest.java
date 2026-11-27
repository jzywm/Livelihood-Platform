package com.msz.acc.controller;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.classic.spi.IThrowableProxy;
import ch.qos.logback.classic.spi.StackTraceElementProxy;
import ch.qos.logback.core.read.ListAppender;
import com.msz.acc.infrastructure.auth.AuthException;
import com.msz.acc.infrastructure.auth.JwtCodec;
import com.msz.acc.infrastructure.auth.session.SessionStoreUnavailableException;
import com.msz.acc.infrastructure.logging.LogMasker;
import com.msz.common.api.Envelope;
import jakarta.servlet.http.HttpServletRequest;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.LoggerFactory;
import org.springframework.http.ResponseEntity;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 日志脱敏守卫（tasks 3.2，spec「刷新令牌不落日志」）：把 {@code refreshToken} 纳入脱敏键集合后，
 * **访问日志形态**与**异常日志（含 5xx/兜底分支）**都不得出现令牌原文或其片段。
 *
 * <p>断言方式与 {@code SessionFlowTest} 的审计日志用例一致：挂 logback {@code ListAppender} 到真实
 * logger，检查**实际格式化后的日志文本**（mock 只能验证调用形状，无法证明消息里没有令牌）。</p>
 *
 * <p><b>为什么覆盖 5xx/兜底分支</b>：这两条分支最容易把原始 {@code Throwable} 交给日志框架，
 * 从而绕过 message 脱敏（栈里仍打印原始 message）。因此本类不仅断言最终文本无令牌，还断言捕获到的
 * 日志行**非空**，避免「什么也没记录却判通过」的空跑。</p>
 */
class SessionLogRedactionTest {

    private static final String SECRET = "acc-jwt-fixture-secret-0123456789";

    /** 固定时刻签发一条真实结构的 refresh（HS256 JWT，与生产同格式）。 */
    private static String refreshToken() {
        JwtCodec codec = new JwtCodec(Clock.fixed(
                Instant.ofEpochSecond(TestSessionTokens.FIXED_EPOCH_SECOND), ZoneOffset.UTC));
        Map<String, Object> claims = new LinkedHashMap<>();
        claims.put("sub", "1001");
        claims.put("role", "CONSUMER");
        claims.put("mfa", false);
        claims.put("jti", TestSessionTokens.REFRESH_JTI);
        claims.put("fam", TestSessionTokens.FAMILY_ID);
        claims.put("typ", "refresh");
        return codec.sign(claims, SECRET, 604_800L);
    }

    @Test
    @DisplayName("3.2 脱敏键集合包含 refreshToken（camelCase 与 snake_case 两种拼写）")
    void refreshTokenIsInSensitiveKeySet() {
        assertThat(LogMasker.SENSITIVE_KEYS).contains("refreshToken", "refresh_token");
    }

    @Test
    @DisplayName("3.2 访问日志（JSON 形态）中的 refreshToken 值整值替换为 ***，原文与片段均不残留")
    void accessLogJsonLineHasNoRefreshToken() {
        String token = refreshToken();
        String line = "INFO access method=POST path=/acc/auth/miniprogram/refresh body={\"refreshToken\":\""
                + token + "\"}";

        String masked = new LogMasker().mask(line);

        assertNoTokenOrFragment(masked, token);
        assertThat(masked).contains(LogMasker.REDACTED);
    }

    @Test
    @DisplayName("3.2 访问日志（key=value 形态）中的 refresh_token 同样整值脱敏")
    void accessLogKeyValueLineHasNoRefreshToken() {
        String token = refreshToken();
        String line = "INFO access path=/acc/auth/miniprogram/refresh refresh_token=" + token + " traceId=t-1";

        String masked = new LogMasker().mask(line);

        assertNoTokenOrFragment(masked, token);
        assertThat(masked).doesNotContain("eyJ");
    }

    @Test
    @DisplayName("3.2 401 异常日志：异常消息携带 refreshToken 时，写出前已脱敏（无原文/无片段）")
    void unauthorizedExceptionLogHasNoRefreshToken() {
        String token = refreshToken();
        AuthException exception = new AuthException("refreshToken=" + token);
        HttpServletRequest request = requestStub();

        RecordingAppender appender = new RecordingAppender(GlobalExceptionHandler.class);
        try {
            ResponseEntity<Envelope<Object>> response = new GlobalExceptionHandler()
                    .handleAuth(exception, request);

            assertThat(response.getStatusCode().value()).isEqualTo(401);
            assertThat(response.getBody()).isNotNull();
            assertThat(response.getBody().code()).isEqualTo(2001);
            assertThat(response.getBody().message()).doesNotContain(token);

            List<String> lines = appender.messages();
            assertThat(lines).as("401 分支必须真的写出日志（防空跑）").isNotEmpty();
            String joined = String.join("\n", lines);
            assertNoTokenOrFragment(joined, token);
            assertThat(joined).contains(LogMasker.REDACTED);
        } finally {
            appender.detach();
        }
    }

    @Test
    @DisplayName("3.2 5xx 分支：不传原始 Throwable，异常类型 + 脱敏消息/栈落日志，无令牌原文与片段")
    void serverErrorExceptionLogHasNoRefreshToken() {
        String token = refreshToken();
        SessionStoreUnavailableException exception =
                new SessionStoreUnavailableException("refreshToken=" + token);
        HttpServletRequest request = requestStub();

        RecordingAppender appender = new RecordingAppender(GlobalExceptionHandler.class);
        try {
            ResponseEntity<Envelope<Object>> response = new GlobalExceptionHandler()
                    .handleSessionStoreUnavailable(exception, request);

            assertThat(response.getStatusCode().value()).isEqualTo(503);
            assertThat(response.getBody()).isNotNull();
            assertThat(response.getBody().code()).isEqualTo(5003);

            List<String> lines = appender.messages();
            assertThat(lines).as("5xx 分支必须真的写出日志（防空跑）").isNotEmpty();
            String joined = String.join("\n", lines);
            assertNoTokenOrFragment(joined, token);
            // 保留了可用于排障的异常类型，但令牌已脱敏
            assertThat(joined).contains(SessionStoreUnavailableException.class.getName());
            assertThat(joined).contains(LogMasker.REDACTED);
        } finally {
            appender.detach();
        }
    }

    @Test
    @DisplayName("3.2 兜底分支：未捕获异常的 message/栈均脱敏后才落日志，无令牌原文与片段")
    void unexpectedExceptionLogHasNoRefreshToken() {
        String token = refreshToken();
        RuntimeException exception = new RuntimeException("refreshToken=" + token + " cause=refresh_token:" + token);
        HttpServletRequest request = requestStub();

        RecordingAppender appender = new RecordingAppender(GlobalExceptionHandler.class);
        try {
            ResponseEntity<Envelope<Object>> response = new GlobalExceptionHandler()
                    .handleUnexpected(exception, request);

            assertThat(response.getStatusCode().value()).isEqualTo(500);
            assertThat(response.getBody()).isNotNull();
            assertThat(response.getBody().code()).isEqualTo(5000);

            List<String> lines = appender.messages();
            assertThat(lines).as("兜底分支必须真的写出日志（防空跑）").isNotEmpty();
            String joined = String.join("\n", lines);
            assertNoTokenOrFragment(joined, token);
            assertThat(joined).contains(RuntimeException.class.getName());
            assertThat(joined).contains(LogMasker.REDACTED);
        } finally {
            appender.detach();
        }
    }

    @Test
    @DisplayName("守卫自检：log.error(msg, throwable) 的原始栈若含令牌，采集必须命中并使守卫失败")
    void throwableProxyTextIsCoveredByGuard() {
        String token = refreshToken();
        RecordingAppender appender = new RecordingAppender(SessionLogRedactionTest.class);
        try {
            // 模拟「有人把原始 e 又传回 log.error」：格式化 message 已脱敏，但 ThrowableProxy 仍带原文
            LoggerFactory.getLogger(SessionLogRedactionTest.class)
                    .error("message 已脱敏", new RuntimeException("refreshToken=" + token));

            String captured = String.join("\n", appender.messages());
            assertThat(captured)
                    .as("ThrowableProxy 的 message/stack 必须被采集，否则守卫只是假绿")
                    .contains(token);
            assertThatThrownBy(() -> assertNoTokenOrFragment(captured, token))
                    .as("把原始 Throwable 传回 log.error 时，守卫必须判失败")
                    .isInstanceOf(AssertionError.class);
        } finally {
            appender.detach();
        }
    }

    private static HttpServletRequest requestStub() {
        HttpServletRequest request = mock(HttpServletRequest.class);
        when(request.getHeader(anyString())).thenReturn(null);
        return request;
    }

    private static void assertNoTokenOrFragment(String actual, String token) {
        assertThat(actual).doesNotContain(token);
        if (token.length() >= 48) {
            assertThat(actual).doesNotContain(token.substring(0, 24), token.substring(token.length() - 24));
        }
    }

    /** 记录型 appender：只挂到指定 logger，不改变全局根 logger 的其它输出。 */
    private static final class RecordingAppender {

        private final Logger logger;
        private final ListAppender<ILoggingEvent> appender = new ListAppender<>();
        private final boolean originalAdditive;
        private final Level originalLevel;

        RecordingAppender(Class<?> loggerClass) {
            this.logger = (Logger) LoggerFactory.getLogger(loggerClass);
            this.originalAdditive = logger.isAdditive();
            this.originalLevel = logger.getLevel();
            appender.start();
            logger.addAppender(appender);
            logger.setLevel(Level.WARN);
            logger.setAdditive(false);
        }

        List<String> messages() {
            return appender.list.stream()
                    .map(event -> event.getFormattedMessage() + throwableText(event.getThrowableProxy()))
                    .collect(Collectors.toList());
        }

        /**
         * 把 {@code ThrowableProxy} 的类名 / message / 栈文本一并拼进采集结果。
         *
         * <p>只取 {@link ILoggingEvent#getFormattedMessage()} 会漏掉日志框架打印的原始异常栈——
         * 若有人把 {@code e} 传回 {@code log.error(...)}，message 已脱敏、用例却仍绿，而真实文件日志
         * 会泄露令牌原文。这里让守卫能看见真实文件日志会写出的全部文本。</p>
         */
        private static String throwableText(IThrowableProxy proxy) {
            if (proxy == null) {
                return "";
            }
            StringBuilder sb = new StringBuilder();
            appendThrowable(sb, proxy, 0);
            return sb.toString();
        }

        private static void appendThrowable(StringBuilder sb, IThrowableProxy proxy, int depth) {
            if (proxy == null) {
                return;
            }
            sb.append('\n').append("  ".repeat(depth)).append(proxy.getClassName());
            if (proxy.getMessage() != null) {
                sb.append(": ").append(proxy.getMessage());
            }
            StackTraceElementProxy[] stack = proxy.getStackTraceElementProxyArray();
            if (stack != null) {
                for (StackTraceElementProxy element : stack) {
                    sb.append("\n\tat ").append(element.getStackTraceElement());
                }
            }
            appendThrowable(sb, proxy.getCause(), depth + 1);
        }

        void detach() {
            logger.detachAppender(appender);
            logger.setAdditive(originalAdditive);
            logger.setLevel(originalLevel);
        }
    }
}