/**
 * 持久化访问：DAO + MyBatis Mapper（注解 SQL）。
 *
 * <p>接口名一律以 {@code Mapper} 结尾（07 号 G-07），方法返回 {@code pojo/entity}、不得返回
 * {@code *View} / {@code *Body}（G-18）。当前 3 个 Mapper 对应 {@code er.md} §6.1~§6.3：
 * {@link com.msz.profile.repository.ProfileMapper} / {@link com.msz.profile.repository.ProfileAuthMapper}
 * / {@link com.msz.profile.repository.ProfileAuditMapper}；DAO 持有会话与事务边界。</p>
 *
 * <p><b>Mapper 扫描口径</b>：本服务与 CRED 同款，不引 {@code mybatis-spring}、不用
 * {@code @MapperScan}——{@link com.msz.profile.repository.ProfileDaoSupport} 拼
 * {@code SqlSessionFactory} 并显式注册 Mapper，{@code config/ProfileRepositoryConfiguration}
 * 暴露工程与 DAO Bean（design D1）。</p>
 *
 * <p><b>审计只增不改</b>：{@code ProfileAuditMapper} 只声明 INSERT / SELECT（{@code er.md} §3）。</p>
 */
package com.msz.profile.repository;