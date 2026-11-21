package com.msz.cred.repository;

import com.msz.common.api.ErrorCode;
import com.msz.cred.pojo.entity.Certificate;
import com.msz.cred.pojo.entity.Person;
import java.util.List;
import java.util.Objects;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;

/**
 * {@code person} 域 DAO。
 *
 * <p><b>建档两表原子写（跨表写用例，design D3）</b>：{@link #onboard} 在同一个 session 内写
 * {@code person} 与逐张 {@code certificate}（{@code subject_type=PERSON}），只在全部成功后
 * {@code commit()} 一次；人员插入 0 行（{@code uk_account} 命中）即抛 3008，证照张数不落库。</p>
 *
 * <p><b>履历不落库</b>：雇佣履历权威在 EMP，经端口只读聚合（`er.md` §6.5 表后说明）。</p>
 */
public class PersonDao {

    private final SqlSessionFactory sessionFactory;

    public PersonDao(SqlSessionFactory sessionFactory) {
        this.sessionFactory = Objects.requireNonNull(sessionFactory, "sessionFactory");
    }

    /**
     * 一人一档建档：{@code person} + {@code certificate}（健康证/技能证逐张一行）原子落库。
     *
     * @param person       人员档案行（密文列传明文，Mapper 内加密）
     * @param certificates 健康证/技能证（可为空表：无证照只建人员档案）
     */
    public void onboard(Person person, List<Certificate> certificates) {
        Objects.requireNonNull(person, "person");
        try (SqlSession session = sessionFactory.openSession()) {
            int rows = session.getMapper(PersonMapper.class).insert(person);
            CredDaoSupport.requireRowsAffected(
                    rows, ErrorCode.IDEMPOTENCY_CONFLICT, "该账户已存在人员档案，重复建档被拒（3008）");
            if (certificates != null) {
                CertificateMapper certificateMapper = session.getMapper(CertificateMapper.class);
                for (Certificate certificate : certificates) {
                    certificateMapper.insert(certificate);
                }
            }
            session.commit();
        }
    }

    /** 按主键点查人员档案。 */
    public Person selectById(long personId) {
        try (SqlSession session = sessionFactory.openSession()) {
            Person person = session.getMapper(PersonMapper.class).selectById(personId);
            session.commit();
            return person;
        }
    }

    /** 按 ACC 账户点查人员档案（{@code uk_account}；档案不存在返回 {@code null} → 应用层 3006）。 */
    public Person selectByAccountId(long accountId) {
        try (SqlSession session = sessionFactory.openSession()) {
            Person person = session.getMapper(PersonMapper.class).selectByAccountId(accountId);
            session.commit();
            return person;
        }
    }
}