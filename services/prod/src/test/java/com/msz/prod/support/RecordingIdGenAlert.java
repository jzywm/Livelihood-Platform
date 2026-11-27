package com.msz.prod.support;

import com.msz.common.idgen.IdGenAlert;
import java.util.ArrayList;
import java.util.List;

/**
 * {@link IdGenAlert} 的测试替身：按级别记录告警文本，供断言「撞车 P0 / 切号段 P2 / 号段不可用 P0」。
 *
 * <p>不做日志输出——单测只关心「有没有告警、级别对不对」，日志由生产实现
 * {@code Slf4jIdGenAlert} 负责。</p>
 */
public final class RecordingIdGenAlert implements IdGenAlert {

    /** 一次告警记录：{@code level} 0=P0 / 1=P1 / 2=P2。 */
    public record Alert(int level, String message) {
    }

    private final List<Alert> alerts = new ArrayList<>();

    @Override
    public synchronized void alert(int level, String message) {
        alerts.add(new Alert(level, message));
    }

    /** 全部告警（含级别与文本）。 */
    public synchronized List<Alert> alerts() {
        return List.copyOf(alerts);
    }

    /** 指定级别的告警条数。 */
    public synchronized long countOf(int level) {
        return alerts.stream().filter(alert -> alert.level() == level).count();
    }

    /** 文本包含给定片段的告警条数。 */
    public synchronized long countContaining(String fragment) {
        return alerts.stream().filter(alert -> alert.message() != null
                && alert.message().contains(fragment)).count();
    }
}