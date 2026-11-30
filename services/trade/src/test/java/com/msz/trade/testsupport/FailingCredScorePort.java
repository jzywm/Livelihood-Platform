package com.msz.trade.testsupport;

import com.msz.trade.application.port.CredScorePort;
import com.msz.trade.application.port.ReviewScoreCommand;

/**
 * 失败型 CRED 端口替身（任务 5.2 / 7.1）：`publishReviewScore` 直接抛运行时异常。
 *
 * <p>真实 {@code CredScoreClient} 已把 5xx / 超时吞成 WARN；本替身用于验证<b>应用层</b>
 * 也兜住了「端口实现违约抛异常」——互评仍成功、互评行不回滚、日志记录上报失败
 * （design D11 / Ruling 2 / P-25）。</p>
 */
public final class FailingCredScorePort implements CredScorePort {

    @Override
    public void publishReviewScore(ReviewScoreCommand cmd) {
        throw new IllegalStateException("CRED 评分事件上报失败（测试替身：模拟 5xx / 超时）bizId="
                + (cmd == null ? "" : cmd.bizId()));
    }
}