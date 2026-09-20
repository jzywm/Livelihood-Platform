package com.msz.acc.application;

import com.msz.acc.application.port.CaptchaPort;
import com.msz.acc.application.port.RealnameChannelPort;
import com.msz.acc.application.support.HmacFingerprint;
import com.msz.acc.domain.model.Account;
import com.msz.acc.domain.model.RealNameStatus;
import com.msz.acc.domain.model.RealnameRecord;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.repository.AccountMapper;
import com.msz.acc.repository.RealnameRecordMapper;
import com.msz.common.idgen.IdGenerator;

import java.time.Clock;
import java.util.regex.Pattern;

/**
 * 注册发起流程（4.1）：captcha 一次性消费 + mobile_hash 判重（幂等命中）+ 建实名业务单 + 调通道授权。
 */
public final class RegisterFlow {

    private static final Pattern MOBILE_PATTERN = Pattern.compile("^1[3-9]\\d{9}$");
    private static final String DEFAULT_CHANNEL = "WECHAT";

    private final CaptchaPort captchaPort;
    private final RealnameChannelPort realnameChannelPort;
    private final RealnameCallbackFlow realnameCallbackFlow;
    private final AccountMapper accountMapper;
    private final RealnameRecordMapper realnameRecordMapper;
    private final IdGenerator idGenerator;
    private final HmacFingerprint hmacFingerprint;
    private final Clock clock;

    public RegisterFlow(CaptchaPort captchaPort, RealnameChannelPort realnameChannelPort,
                        RealnameCallbackFlow realnameCallbackFlow,
                        AccountMapper accountMapper, RealnameRecordMapper realnameRecordMapper,
                        IdGenerator idGenerator, HmacFingerprint hmacFingerprint, Clock clock) {
        this.captchaPort = captchaPort;
        this.realnameChannelPort = realnameChannelPort;
        this.realnameCallbackFlow = realnameCallbackFlow;
        this.accountMapper = accountMapper;
        this.realnameRecordMapper = realnameRecordMapper;
        this.idGenerator = idGenerator;
        this.hmacFingerprint = hmacFingerprint;
        this.clock = clock;
    }

    public RegisterResult register(String mobile, String role, String captchaToken) {
        if (mobile == null || !MOBILE_PATTERN.matcher(mobile).matches()) {
            throw new AccBusinessException(1002, "手机号格式非法");
        }
        if (captchaToken != null && !captchaToken.isEmpty()) {
            captchaPort.consumeToken(captchaToken);
        }
        Account existing = accountMapper.selectByMobileHash(hmacFingerprint.hmacSha256Hex(mobile));
        if (existing != null && RealNameStatus.REALNAMED.name().equals(existing.getRealNameStatus())) {
            return new RegisterResult(existing.getAccountId(), null, null, RealNameStatus.REALNAMED.name(), true);
        }

        String bizId = "rz_" + idGenerator.nextId();
        RealnameRecord record = new RealnameRecord();
        record.setBizId(bizId);
        record.setChannel(DEFAULT_CHANNEL);
        // open_id/name/id_no 为 NOT NULL：注册发起时尚未获得实名信息，以占位/空串满足列约束，
        // open_id 用 "pending_"+bizId 保证唯一、不污染 uk_open_id 判重（判重仅命中 REALNAMED 记录）。
        record.setOpenId("pending_" + bizId);
        record.setName("");
        record.setIdNo("");
        record.setStatus(RealNameStatus.REALNAMING.name());
        record.setLevel("BASE");
        record.setCreatedAt(clock.instant());
        realnameRecordMapper.insert(record);

        String authorizeUrl;
        try {
            authorizeUrl = realnameChannelPort.requestAuthorization(bizId, mobile, role);
        } catch (AccBusinessException e) {
            // 通道不可用（红线 R-02 不降级）：挂起刚插入的 record 后仍上抛 4001
            if (e.code() == 4001) {
                suspendInsertedRecord(bizId);
            }
            throw e;
        }
        return new RegisterResult(null, bizId, authorizeUrl, RealNameStatus.REALNAMING.name(), false);
    }

    /** 通道不可用簿记：record REALNAMING → SUSPENDED；suspend 自身失败不掩盖原 4001。 */
    private void suspendInsertedRecord(String bizId) {
        try {
            realnameCallbackFlow.suspendOnChannelUnavailable(bizId);
        } catch (RuntimeException ignored) {
            // 挂起簿记失败（如 record 读取异常）：主错误 4001 口径优先
        }
    }
}
