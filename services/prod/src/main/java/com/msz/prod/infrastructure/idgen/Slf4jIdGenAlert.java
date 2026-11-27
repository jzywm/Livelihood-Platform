package com.msz.prod.infrastructure.idgen;

import com.msz.common.idgen.IdGenAlert;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * 发号告警钩子的 SLF4J 实现（{@link IdGenAlert}）：把公共层的三档级别翻译成日志级别。
 *
 * <p>级别口径见 {@link IdGenAlert}：{@code 0}=P0（拒绝发号，ERROR）、{@code 1}=P1（WARN）、
 * {@code 2}=P2（INFO，如切号段模式的提示）。本类只做出口映射，
 * 「什么时候告警」由 {@code SnowflakeIdGenerator} / {@code WorkerIdRegistry} 决定，
 * PROD 侧不自造告警判定。</p>
 */
public final class Slf4jIdGenAlert implements IdGenAlert {

    private static final Logger log = LoggerFactory.getLogger(Slf4jIdGenAlert.class);

    @Override
    public void alert(int level, String message) {
        if (level <= 0) {
            log.error("发号 P0 告警（拒绝发号）：{}", message);
        } else if (level == 1) {
            log.warn("发号 P1 告警：{}", message);
        } else {
            log.info("发号 P2 告警：{}", message);
        }
    }
}