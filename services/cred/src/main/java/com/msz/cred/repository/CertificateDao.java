package com.msz.cred.repository;

import com.msz.cred.pojo.entity.Certificate;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code certificate} 域 DAO（design D3：读用例每方法一 session）。
 *
 * <p>证照写用例（入驻/建档/档案维护）与主体表同一事务，边界在
 * {@link MerchantDao#onboard} / {@link PersonDao#onboard} / {@link MerchantDao#updateProfile}；
 * 本类只提供聚合读取与单张更新入口。</p>
 */
public class CertificateDao {

    private final SqlSessionFactory sessionFactory;

    public CertificateDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 按主体读证照列表（{@code subject_type + subject_id}，{@code idx_subject}）。
     *
     * @param subjectType {@code MERCHANT} / {@code PERSON}
     */
    public List<Certificate> selectBySubject(String subjectType, long subjectId) {
        try (SqlSession session = sessionFactory.openSession()) {
            List<Certificate> rows = session.getMapper(CertificateMapper.class)
                    .selectBySubject(subjectType, subjectId);
            session.commit();
            return rows;
        }
    }

    /**
     * 更新单张证照（核验结果 / 证照状态 / 有效期 / 对象键替换）。
     *
     * <p>0 行 = 证照不存在：归属与存在性由应用层先校验，本层不臆造新码。</p>
     */
    public void update(Certificate certificate) {
        Objects.requireNonNull(certificate, "certificate");
        try (SqlSession session = sessionFactory.openSession()) {
            session.getMapper(CertificateMapper.class).update(certificate);
            session.commit();
        }
    }
}