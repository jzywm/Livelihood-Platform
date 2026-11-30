package com.msz.trade.testsupport;

import com.msz.trade.application.port.ProfileEventCommand;
import com.msz.trade.application.port.ProfileEventPort;
import java.util.ArrayList;
import java.util.List;

/**
 * 记录型 PROFILE 端口替身（W4 / W5 的「三条事件幂等键互不相同」用例使用）。
 *
 * <p><b>归属</b>：W3 组只交付替身；下单 / 支付 / 验收三处上报与「三条幂等键互不相同」的端到端断言
 * 属 W4 / W5。把本类注册成 {@code ProfileEventPort} Bean 后，用例可直接对
 * {@link #commands()} 断言 {@code bizId} 两两不同，并模拟超时不阻断。</p>
 */
public class RecordingProfileEventPort implements ProfileEventPort {

    private final List<ProfileEventCommand> commands = new ArrayList<>();

    @Override
    public void publish(ProfileEventCommand cmd) {
        commands.add(cmd);
    }

    /** 已记录的事件命令（按上报顺序）。 */
    public List<ProfileEventCommand> commands() {
        return List.copyOf(commands);
    }
}
