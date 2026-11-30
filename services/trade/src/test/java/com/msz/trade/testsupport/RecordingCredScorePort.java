package com.msz.trade.testsupport;

import com.msz.trade.application.port.CredScorePort;
import com.msz.trade.application.port.ReviewScoreCommand;
import java.util.ArrayList;
import java.util.List;

/**
 * 记录型 CRED 端口替身（W5 的「互评成功并上报」「CRED 不可用不阻断」用例使用）。
 *
 * <p><b>归属</b>：W3 组只交付替身；「CRED 返回 5xx 时互评仍成功、互评行未被回滚」的端到端断言
 * 属 W5（互评接口尚未落地）。把本类注册成 {@code CredScorePort} Bean 即可断言
 * {@code source=TRADE}、{@code bizId=reviewId} 与上报次数。</p>
 */
public class RecordingCredScorePort implements CredScorePort {

    private final List<ReviewScoreCommand> commands = new ArrayList<>();

    @Override
    public void publishReviewScore(ReviewScoreCommand cmd) {
        commands.add(cmd);
    }

    /** 已记录的评分事件命令（按上报顺序）。 */
    public List<ReviewScoreCommand> commands() {
        return List.copyOf(commands);
    }

    /** 清空记录（同一 Spring 上下文内逐用例重置；生产实现无此方法）。 */
    public void clear() {
        commands.clear();
    }
}
