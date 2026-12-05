package com.msz.acc.application;

import com.msz.acc.application.port.SignatureVerifier;
import com.msz.acc.pojo.entity.AccountEntity;
import com.msz.acc.domain.model.RealNameStatus;
import com.msz.acc.pojo.entity.RealnameRecord;
import com.msz.acc.domain.service.RealnameStatusMachine;
import com.msz.acc.domain.support.AccBusinessException;
import com.msz.acc.repository.AccountMapper;
import com.msz.acc.repository.RealnameRecordMapper;
import com.msz.common.idgen.IdGenerator;
import org.apache.ibatis.exceptions.PersistenceException;

import java.time.Clock;
import com.msz.acc.pojo.bo.CallbackResult;
import com.msz.acc.pojo.dto.RealnameCallbackRequest;

/**
 * 实名回调流程（4.2）：验签 + 时间戳窗口 + nonce、bizId 幂等、uk_open_id 判重、状态机迁移、
 * pass=false 失败路径、建户回填 account_id/callback_at/open_id/name/id_no。
 *
 * <p>建户 mobile 口径：er.md account.mobile NOT NULL 与 openapi 回调报文无 mobile 存在既定张力，
 * account.mobile 仍置空串（不扩回调契约）；手机号指纹由注册写入 {@code realname_record.mobile_hash}，
 * 本流程建户时回填 {@code account.mobile_hash}（design D12），使登录按指纹可命中。
 * 历史业务单无指纹时保持 NULL，不抛异常。</p>
 */
public final class RealnameCallbackFlow {

    private static final long TIMESTAMP_WINDOW_SECONDS = 300L;
    private static final int NONCE_MIN_LENGTH = 8;
    private static final int NONCE_MAX_LENGTH = 64;
    private static final String DEFAULT_ROLE = "CONSUMER";

    private final SignatureVerifier signatureVerifier;
    private final RealnameRecordMapper realnameRecordMapper;
    private final AccountMapper accountMapper;
    private final IdGenerator idGenerator;
    private final RealnameStatusMachine statusMachine;
    private final Clock clock;

    public RealnameCallbackFlow(SignatureVerifier signatureVerifier, RealnameRecordMapper realnameRecordMapper,
                                AccountMapper accountMapper, IdGenerator idGenerator,
                                RealnameStatusMachine statusMachine, Clock clock) {
        this.signatureVerifier = signatureVerifier;
        this.realnameRecordMapper = realnameRecordMapper;
        this.accountMapper = accountMapper;
        this.idGenerator = idGenerator;
        this.statusMachine = statusMachine;
        this.clock = clock;
    }

    public CallbackResult handle(RealnameCallbackRequest req) {
        // ① 时间戳窗口 ±300s
        if (Math.abs(clock.instant().getEpochSecond() - req.timestamp()) > TIMESTAMP_WINDOW_SECONDS) {
            throw new AccBusinessException(1003, "回调时间戳超窗");
        }
        // ② nonce 长度 8~64
        if (req.nonce() == null || req.nonce().length() < NONCE_MIN_LENGTH
                || req.nonce().length() > NONCE_MAX_LENGTH) {
            throw new AccBusinessException(1003, "回调 nonce 长度非法");
        }
        // ③ 验签失败 → 拒收，状态不变
        if (!signatureVerifier.verify(canonicalPayload(req), req.sign())) {
            throw new AccBusinessException(4001, "验签失败");
        }
        // ④ 按 bizId 查 record
        RealnameRecord record = realnameRecordMapper.selectByBizId(req.bizId());
        if (record == null) {
            throw new AccBusinessException(3006, "实名业务单不存在");
        }
        if (RealNameStatus.REALNAMED.name().equals(record.getStatus())) {
            return new CallbackResult(req.bizId(), RealNameStatus.REALNAMED.name(), record.getAccountId());
        }
        // ⑤ openId 判重：命中其他 bizId 且已 REALNAMED → 幂等返回原账户
        RealnameRecord byOpenId = realnameRecordMapper.selectByOpenId(req.openId());
        if (byOpenId != null && !byOpenId.getBizId().equals(req.bizId())
                && RealNameStatus.REALNAMED.name().equals(byOpenId.getStatus())) {
            return new CallbackResult(byOpenId.getBizId(), RealNameStatus.REALNAMED.name(), byOpenId.getAccountId());
        }
        // ⑥ pass=false：callback_at 回填、状态保持 REALNAMING（可重试），open_id/name/id_no 保持原值
        if (!req.pass()) {
            realnameRecordMapper.updateCallback(req.bizId(), RealNameStatus.REALNAMING.name(), null, clock.instant(),
                    record.getOpenId(), record.getName(), record.getIdNo());
            return new CallbackResult(req.bizId(), RealNameStatus.REALNAMING.name(), null);
        }
        // ⑦ pass=true：状态机迁移 → 建户或复用同手机号既有账户 → 回填
        RealNameStatus newStatus = statusMachine.onCallbackPass(statusOf(record.getStatus()));
        long accountId = resolveAccount(record, newStatus, req);
        realnameRecordMapper.updateCallback(req.bizId(), newStatus.name(), accountId, clock.instant(),
                req.openId(), req.name(), req.idNo());
        return new CallbackResult(req.bizId(), newStatus.name(), accountId);
    }

    /**
     * 建户或复用（D12）：同一手机号在回调前可能发起多次注册（多个 bizId），第一次回调已建户后，
     * 后续回调必须按 {@code mobile_hash} 命中同一账户并回填 account_id，不能再 insert（否则撞
     * {@code account.uk_mobile_hash} → 500/5000，不幂等）。
     *
     * <p>并发窗口：两个回调同时 select 未命中时，一方 insert 成功、另一方撞唯一键；后者捕获
     * {@link PersistenceException} 后按指纹回查，命中则复用，未命中才把原异常上抛（不是无差别吞异常）。</p>
     */
    private long resolveAccount(RealnameRecord record, RealNameStatus newStatus, RealnameCallbackRequest req) {
        AccountEntity existing = findByMobileHash(record.getMobileHash());
        if (existing != null) {
            accountMapper.updateRealname(existing.getAccountId(), newStatus.name(), req.name(), req.idNo());
            return existing.getAccountId();
        }

        long accountId = idGenerator.nextId();
        AccountEntity account = new AccountEntity();
        account.setAccountId(accountId);
        account.setRole(DEFAULT_ROLE);
        account.setMobile("");
        // D12：回调契约无 mobile，account.mobile 仍为空串；手机号指纹由注册写进业务单，此处回填，
        // 使 SessionFlow#login 的 selectByMobileHash 能命中本账户。历史业务单无指纹时保持 NULL（不抛异常）。
        account.setMobileHash(record.getMobileHash());
        account.setRealNameStatus(newStatus.name());
        account.setWalletStatus("ACTIVE");
        account.setRealName(req.name());
        account.setIdNo(req.idNo());
        account.setCreatedAt(clock.instant());
        try {
            accountMapper.insert(account);
            return accountId;
        } catch (PersistenceException e) {
            // 唯一键兜底：只有「按本业务单的 mobile_hash 能回查到账户」才视为并发建户竞态并复用；
            // 其它唯一键冲突（如 open_id）没有对应账户，必须原样上抛，不得吞错。
            // 用当前读而非普通 SELECT：REPEATABLE READ 下本事务的旧快照可能看不到对方刚提交的账户。
            AccountEntity raced = record.getMobileHash() == null ? null
                    : accountMapper.selectByMobileHashForUpdate(record.getMobileHash());
            if (raced == null) {
                throw e;
            }
            accountMapper.updateRealname(raced.getAccountId(), newStatus.name(), req.name(), req.idNo());
            return raced.getAccountId();
        }
    }

    private AccountEntity findByMobileHash(String mobileHash) {
        return mobileHash == null ? null : accountMapper.selectByMobileHash(mobileHash);
    }

    /** 通道不可用（红线 R-02 不降级）：REALNAMING → SUSPENDED，供 5.x 通道故障处理复用。 */
    public CallbackResult suspendOnChannelUnavailable(String bizId) {
        RealnameRecord record = realnameRecordMapper.selectByBizId(bizId);
        if (record == null) {
            throw new AccBusinessException(3006, "实名业务单不存在");
        }
        RealNameStatus newStatus = statusMachine.suspend(statusOf(record.getStatus()));
        realnameRecordMapper.updateCallback(bizId, newStatus.name(), record.getAccountId(), clock.instant(),
                record.getOpenId(), record.getName(), record.getIdNo());
        return new CallbackResult(bizId, newStatus.name(), record.getAccountId());
    }

    private String canonicalPayload(RealnameCallbackRequest req) {
        return req.bizId() + "|" + req.openId() + "|" + req.name() + "|" + req.idNo() + "|"
                + req.pass() + "|" + req.timestamp() + "|" + req.nonce();
    }

    private static RealNameStatus statusOf(String status) {
        if (status == null) {
            return null;
        }
        try {
            return RealNameStatus.valueOf(status);
        } catch (IllegalArgumentException e) {
            return null;
        }
    }
}
