package com.msz.cred.repository;

import com.msz.common.api.ErrorCode;
import com.msz.cred.pojo.entity.PriceList;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code price_list} 域 DAO。
 *
 * <p><b>版本留痕 + 快照联动（跨表写用例，design D3）</b>：{@link #publishVersion} 在同一个
 * session 内先对 {@code merchant_archive.price_version} 做版本锁条件更新（未命中 → 3007，
 * 且不插入新版本行），再插入 {@code price_list} 新版本行，最后只 {@code commit()} 一次——
 * 价目版本与档案快照要么同时可见、要么同时不可见。</p>
 *
 * <p>读用例每方法一 session（当前公示版本 / 版本历史）。</p>
 */
public class PriceListDao {

    private final SqlSessionFactory sessionFactory;

    public PriceListDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /** 当前公示版本（{@code max(version)} 整行）；无版本行返回 {@code null}。 */
    public PriceList selectLatest(long merchantId) {
        try (SqlSession session = sessionFactory.openSession()) {
            PriceList priceList = session.getMapper(PriceListMapper.class).selectLatestByMerchantId(merchantId);
            session.commit();
            return priceList;
        }
    }

    /** 版本更新历史（按版本倒序；调用方只取 version/updatedAt）。 */
    public List<PriceList> selectHistory(long merchantId) {
        try (SqlSession session = sessionFactory.openSession()) {
            List<PriceList> rows = session.getMapper(PriceListMapper.class)
                    .selectHistoryByMerchantId(merchantId);
            session.commit();
            return rows;
        }
    }

    /**
     * 发布新版本：版本锁 + 插入新版本行 + 回写档案 {@code price_version}，一个 session 一次 commit。
     *
     * @param newVersion      新版本行（{@code version} 已是 expectedVersion + 1，{@code status} 由
     *                        应用层按 design D15 固定为 {@code PUBLISHED}）
     * @param expectedVersion 调用方读到的当前版本号（乐观锁期望值）
     * @throws com.msz.cred.domain.support.CredBusinessException 版本锁未命中（0 行）→ 3007，
     *                                                           不插入新版本行
     */
    public void publishVersion(PriceList newVersion, int expectedVersion) {
        Objects.requireNonNull(newVersion, "newVersion");
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(MerchantArchiveMapper.class).advancePriceVersion(
                    newVersion.getMerchantId(), expectedVersion, newVersion.getVersion(),
                    newVersion.getUpdatedAt());
            CredDaoSupport.requireRowsAffected(
                    rows, ErrorCode.STATUS_NOT_ALLOWED, "价目表版本号已过期，本次更新不成立（3007）");
            session.getMapper(PriceListMapper.class).insert(newVersion);
            session.commit();
        }
    }
}