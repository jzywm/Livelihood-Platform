package com.msz.cred.repository;

import com.msz.common.api.ErrorCode;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.Merchant;
import com.msz.cred.pojo.entity.MerchantArchive;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code merchant} 域 DAO：包装手工装配的 {@link SqlSessionFactory}，持有会话与事务边界。
 *
 * <p><b>会话口径（design D3）</b>：读用例每方法一个 session（{@code openSession → getMapper →
 * 执行 → commit → close}，与 {@code civic} 同口径）；<b>跨表写用例</b>（入驻三表、档案维护）
 * 在同一个方法内只开一个 session、只在末尾 {@code commit()} 一次——中途抛异常时
 * {@code try-with-resources} 的 {@code close()} 不提交即回滚，不留「有商户无档案」的半成品。</p>
 *
 * <p><b>0 行翻译（design D13，不新增码）</b>：</p>
 * <ul>
 *   <li>{@link MerchantMapper#insert} 返回 0 = {@code uk_account}/{@code uk_license_no} 命中
 *       → 3008（唯一键/重复入驻）；</li>
 *   <li>{@link MerchantMapper#updateAuditStatus} 返回 0 = 当前状态与期望不符
 *       → 3007（状态冲突）。</li>
 * </ul>
 *
 * <p><b>非 final</b>：与 {@code civic} 的 {@code XxxDao} 一致，便于测试替身继承（接口形态会违反
 * G-07「repository/ 下接口名以 Mapper 结尾」）。</p>
 */
public class MerchantDao {

    private final SqlSessionFactory sessionFactory;

    public MerchantDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 入驻建档：{@code merchant} + {@code merchant_archive} + {@code certificate} 三表原子落库。
     *
     * <p>三处写入共用一个 session、只在全部成功后 {@code commit()} 一次（spec「入驻 MUST 原子落库
     * 商户主数据、一店一档聚合与证照三处」）。商户插入 0 行即重复入驻，抛 3008 且不写另外两张表。</p>
     *
     * @param merchant 商户主数据（含密文列明文，Mapper 内加密）
     * @param archive  一店一档初始快照
     * @param license  营业执照证照行（{@code subject_type=MERCHANT}）
     */
    public void onboard(Merchant merchant, MerchantArchive archive, Certificate license) {
        Objects.requireNonNull(merchant, "merchant");
        Objects.requireNonNull(archive, "archive");
        Objects.requireNonNull(license, "license");
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(MerchantMapper.class).insert(merchant);
            CredDaoSupport.requireRowsAffected(
                    rows, ErrorCode.IDEMPOTENCY_CONFLICT, "同一营业执照或账户已入驻，重复入驻被拒（3008）");
            session.getMapper(MerchantArchiveMapper.class).insert(archive);
            session.getMapper(CertificateMapper.class).insert(license);
            session.commit();
        }
    }

    /** 按主键点查商户（一店一档聚合 / 档案维护前置校验）。 */
    public Merchant selectById(long merchantId) {
        try (SqlSession session = sessionFactory.openSession(true)) {
            Merchant merchant = session.getMapper(MerchantMapper.class).selectById(merchantId);
            return merchant;
        }
    }

    /** 按 ACC 账户点查商户（一账户一商户；本人越权判定用）。 */
    public Merchant selectByAccountId(long accountId) {
        try (SqlSession session = sessionFactory.openSession(true)) {
            Merchant merchant = session.getMapper(MerchantMapper.class).selectByAccountId(accountId);
            return merchant;
        }
    }

    /** 按营业执照 HMAC 指纹点查（入驻幂等键；只查指纹，不比明文）。 */
    public Merchant selectByLicenseNoHash(String licenseNoHash) {
        try (SqlSession session = sessionFactory.openSession(true)) {
            return session.getMapper(MerchantMapper.class)
                    .selectByLicenseNoHash(licenseNoHash);
        }
    }

    /**
     * 按核验状态分页读取商户行（design D2 新增路径；只读，自动提交 session）。
     *
     * @param auditStatus 核验状态字面量（由应用层校验）
     * @param offset      偏移量（调用方用 long 换算后传入，避免 int 溢出）
     * @param limit       每页条数
     */
    public List<Merchant> selectByAuditStatus(String auditStatus, int offset, int limit) {
        try (SqlSession session = sessionFactory.openSession(true)) {
            return session.getMapper(MerchantMapper.class)
                    .selectByAuditStatus(auditStatus, limit, offset);
        }
    }

    /** 与 {@link #selectByAuditStatus} 同条件的总数（只读，自动提交 session）。 */
    public long countByAuditStatus(String auditStatus) {
        try (SqlSession session = sessionFactory.openSession(true)) {
            return session.getMapper(MerchantMapper.class).countByAuditStatus(auditStatus);
        }
    }

    /**
     * 档案维护：商户经营信息 + 一店一档公示快照 + 证照更新，一个 session 一次 commit。
     *
     * @param merchant     要更新的商户行（{@code merchantId} 必填；{@code updatedAt} 由应用层给）
     * @param archive      要同步的公示快照（{@code anomalyTags} 销警后的完整 JSON 文本）
     * @param certificates 要更新的证照（可为空表；逐张按主键更新）
     */
    public void updateProfile(Merchant merchant, MerchantArchive archive, List<Certificate> certificates) {
        Objects.requireNonNull(merchant, "merchant");
        Objects.requireNonNull(archive, "archive");
        try (SqlSession session = sessionFactory.openSession()) {
            session.getMapper(MerchantMapper.class).updateProfile(merchant);
            session.getMapper(MerchantArchiveMapper.class).updateSnapshot(archive);
            if (certificates != null) {
                CertificateMapper certificateMapper = session.getMapper(CertificateMapper.class);
                for (Certificate certificate : certificates) {
                    certificateMapper.update(certificate);
                }
            }
            session.commit();
        }
    }

    /**
     * 核验状态机迁移（监管核验；只允许 PENDING → APPROVED / REJECTED）。
     *
     * @throws com.msz.cred.domain.support.CredBusinessException 条件更新 0 行 → 3007 状态冲突
     */
    public void updateAuditStatus(long merchantId, String expectedStatus, String auditStatus,
                                  LocalDateTime updatedAt) {
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(MerchantMapper.class)
                    .updateAuditStatus(merchantId, expectedStatus, auditStatus, updatedAt);
            CredDaoSupport.requireRowsAffected(
                    rows, ErrorCode.STATUS_NOT_ALLOWED, "商户核验状态已变更，本次迁移不成立（3007）");
            session.commit();
        }
    }

    /**
     * A-09 禁购标记（写 {@code age_gate_restricted} 与标记时间）。
     *
     * <p>0 行 = 商户不存在：存在性由应用层先判 3005，本层不臆造新码。</p>
     */
    public void updateAgeGate(long merchantId, boolean restricted, LocalDateTime updatedAt) {
        try (SqlSession session = sessionFactory.openSession()) {
            session.getMapper(MerchantMapper.class).updateAgeGate(merchantId, restricted, updatedAt);
            session.commit();
        }
    }
}
