package com.msz.trade.testsupport;

import ch.qos.logback.classic.Level;
import ch.qos.logback.classic.Logger;
import ch.qos.logback.classic.spi.ILoggingEvent;
import ch.qos.logback.core.read.ListAppender;
import java.util.List;
import java.util.stream.Collectors;
import org.slf4j.LoggerFactory;

/**
 * 测试用日志捕获（任务 4.3 / 5.2 / 5.3 的「日志含可辨识文本」断言）。
 *
 * <p><b>为什么不用 {@code OutputCapture}</b>：本机 JVM 的控制台编码与 UTF-8 源码不一致
 * （{@code mvn test} 输出里中文会变码），直接断言 stdout 中的中文会假失败；改为在 logback
 * {@link ListAppender} 上按 {@link ILoggingEvent#getFormattedMessage()}（已是 Java 字符串）
 * 断言，不受终端编码影响。</p>
 *
 * <p>用法（try-with-resources 自动摘除 appender）：</p>
 * <pre>{@code
 * try (LogCapture logs = new LogCapture(CredScoreClient.class)) {
 *     client.publishReviewScore(cmd);
 *     assertThat(logs.hasMessage("CRED 评分事件上报失败")).isTrue();
 * }
 * }</pre>
 */
public final class LogCapture implements AutoCloseable {

    private final Logger logger;

    private final ListAppender<ILoggingEvent> appender = new ListAppender<>();

    /**
     * 挂到指定类的 logger 上。
     *
     * @param type 产生日志的类（与 {@code LoggerFactory.getLogger(type)} 同一个 logger）
     */
    public LogCapture(Class<?> type) {
        this.logger = (Logger) LoggerFactory.getLogger(type);
        appender.start();
        logger.addAppender(appender);
    }

    /** 已捕获的事件（按时间顺序）。 */
    public List<ILoggingEvent> events() {
        return List.copyOf(appender.list);
    }

    /** 是否存在「指定级别 + 包含文本」的日志。 */
    public boolean hasMessage(Level level, String text) {
        return appender.list.stream()
                .anyMatch(event -> event.getLevel() == level && event.getFormattedMessage().contains(text));
    }

    /** 是否存在包含文本的日志（任意级别）。 */
    public boolean hasMessage(String text) {
        return appender.list.stream().anyMatch(event -> event.getFormattedMessage().contains(text));
    }

    /** 全部日志拼接（失败时打印用）。 */
    public String allMessages() {
        return appender.list.stream().map(ILoggingEvent::getFormattedMessage).collect(Collectors.joining("\n"));
    }

    @Override
    public void close() {
        logger.detachAppender(appender);
        appender.stop();
    }
}
