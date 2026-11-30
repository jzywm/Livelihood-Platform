package com.msz.trade.testsupport;

import com.msz.trade.application.port.ProfileEventCommand;
import com.msz.trade.application.port.ProfileEventPort;

/**
 * 「PROFILE 上报即抛异常」的端口替身（任务 5.3 / Ruling「上报失败不阻断」验收用）。
 *
 * <p>模拟 PROFILE 超时/5xx：{@link #publish(ProfileEventCommand)} 直接抛
 * {@link IllegalStateException}，用于证明 create/pay/accept 三个接口仍返回成功。</p>
 */
public class ThrowingProfileEventPort implements ProfileEventPort {

    @Override
    public void publish(ProfileEventCommand cmd) {
        throw new IllegalStateException("ThrowingProfileEventPort：模拟 PROFILE 超时（测试替身）");
    }
}