package com.msz.cred.repository;

import com.msz.cred.pojo.entity.MerchantArchive;
import java.math.BigDecimal;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code merchant_archive} 域 DAO（design D3：读用例每方法一 session）。
 *
 * <p>写用例（入驻建档、档案维护、价目版本推进、信用分快照刷新）的跨表事务边界在
 * {@link MerchantDao} / {@link PriceListDao} / {@link CreditScoreDao} 的同一方法内，
 * 不在这里另开 session——否则「商户行与档案行」会落到两个事务里。</p>
 */
public class MerchantArchiveDao {

    private final SqlSessionFactory sessionFactory;

    public MerchantArchiveDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /** 按主键读档案（一店一档聚合）。 */
    public MerchantArchive selectById(long merchantId) {
        try (SqlSession session = sessionFactory.openSession()) {
            MerchantArchive archive = session.getMapper(MerchantArchiveMapper.class).selectById(merchantId);
            session.commit();
            return archive;
        }
    }

    /**
     * 找好店分页（CRED-02）。
     *
     * @param keywordPattern LIKE 模式串（null = 不过滤；转义由应用层做，本层不拼 SQL）
     */
    public List<MerchantArchive> selectPage(String category, String keywordPattern, BigDecimal minScore,
                                            int offset, int limit) {
        try (SqlSession session = sessionFactory.openSession()) {
            List<MerchantArchive> rows = session.getMapper(MerchantArchiveMapper.class)
                    .selectPage(category, keywordPattern, minScore, offset, limit);
            session.commit();
            return rows;
        }
    }

    /** 与 {@link #selectPage} 同条件的总数。 */
    public long count(String category, String keywordPattern, BigDecimal minScore) {
        try (SqlSession session = sessionFactory.openSession()) {
            long total = session.getMapper(MerchantArchiveMapper.class)
                    .count(category, keywordPattern, minScore);
            session.commit();
            return total;
        }
    }
}