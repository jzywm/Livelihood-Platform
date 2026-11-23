package com.msz.profile.application.profile;

import com.msz.profile.pojo.entity.Profile;
import com.msz.profile.pojo.entity.ProfileAudit;
import com.msz.profile.pojo.entity.ProfileAuth;
import com.msz.profile.repository.ProfileAuditMapper;
import com.msz.profile.repository.ProfileAuthMapper;
import com.msz.profile.repository.ProfileDao;
import com.msz.profile.repository.ProfileMapper;
import com.msz.profile.repository.ProfileMappers;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import java.util.function.Function;
import org.apache.ibatis.exceptions.PersistenceException;
import org.apache.ibatis.session.SqlSessionFactory;
import org.mockito.Mockito;

/**
 * G5a 用例的仓储替身：{@link ProfileDao} 的内存实现（不连 MySQL，design D10「无外部库也能绿」）。
 *
 * <p><b>为什么新建而不用 G3 / G4 的替身</b>：{@code InMemoryProfileDao}（G3）与
 * {@code InMemoryProfileStateDao}（G4）对授权写入直接抛 {@link UnsupportedOperationException}
 * （「本组用例未覆盖」），而它们是别组已建文件、不得修改；本类补齐 {@code profile_auth} 的
 * <b>幂等插入</b>（{@code ON DUPLICATE KEY UPDATE auth_id = auth_id} 语义 → 已存在不新增、不覆盖）
 * 与<b>授权切换</b>两条写路径。</p>
 *
 * <p><b>事务语义</b>：{@link #inTransaction} 进入工作体前对画像行与授权行做快照、记录审计水位；
 * 工作体抛异常时恢复快照并截断本次追加的审计——用来断言「授权状态与审计同事务：审计写失败则
 * 授权状态不变」。这是 {@code SqlSession} 未 {@code commit} 即 {@code close()} 的回滚效果，
 * 不改变 {@link ProfileMappers} 的调用形状。</p>
 */
public class InMemoryProfileAuthDao extends ProfileDao {

    private final Map<Long, Profile> profiles = new LinkedHashMap<>();
    private final Map<Long, Map<String, ProfileAuth>> auths = new LinkedHashMap<>();

    /** 习惯两张主表的替身：授权切换不动习惯，但 {@link ProfileMappers} 需要完整视图。 */
    private final InMemoryHabitTables habitTables = new InMemoryHabitTables();

    /** 已写入的审计（按写入顺序）。 */
    public final List<ProfileAudit> audits = new ArrayList<>();

    /** 事务体执行次数（每次授权切换应恰好 1 次）。 */
    public int transactions;

    /** 置 true 后审计插入抛 {@link PersistenceException}（模拟库写失败）。 */
    public boolean failAuditInsert;

    public InMemoryProfileAuthDao() {
        super(Mockito.mock(SqlSessionFactory.class));
    }

    @Override
    public <T> T inTransaction(Function<ProfileMappers, T> work) {
        transactions++;
        Map<Long, Profile> profileSnapshot = new LinkedHashMap<>();
        profiles.forEach((accountId, profile) -> profileSnapshot.put(accountId, copyOf(profile)));
        Map<Long, Map<String, ProfileAuth>> authSnapshot = new LinkedHashMap<>();
        auths.forEach((accountId, bySource) -> authSnapshot.put(accountId, copyAuths(bySource)));
        int auditMark = audits.size();
        try {
            return work.apply(mappers());
        } catch (RuntimeException e) {
            profiles.clear();
            profiles.putAll(profileSnapshot);
            auths.clear();
            auths.putAll(authSnapshot);
            while (audits.size() > auditMark) {
                audits.remove(audits.size() - 1);
            }
            throw e;
        }
    }

    @Override
    public void runInTransaction(Consumer<ProfileMappers> work) {
        inTransaction(mappers -> {
            work.accept(mappers);
            return null;
        });
    }

    /** 放入一行画像（覆盖同账户旧值）。 */
    public void seedProfile(Profile profile) {
        profiles.put(profile.getAccountId(), profile);
    }

    /** 放入一行授权记录（同一账户 × 来源覆盖旧值）。 */
    public void seedAuth(ProfileAuth auth) {
        auths.computeIfAbsent(auth.getAccountId(), key -> new LinkedHashMap<>())
                .put(auth.getSourceType(), auth);
    }

    /** 读取当前画像行（断言写入结果用）。 */
    public Profile profileOf(long accountId) {
        return profiles.get(accountId);
    }

    /** 按（账户 × 数据源）读取授权行（不存在返回 null）。 */
    public ProfileAuth authOf(long accountId, String sourceType) {
        Map<String, ProfileAuth> bySource = auths.get(accountId);
        return bySource == null ? null : bySource.get(sourceType);
    }

    /** 该账户当前全部授权行（断言「六类来源落库」与「重复提交不新增」用）。 */
    public List<ProfileAuth> authRows(long accountId) {
        Map<String, ProfileAuth> bySource = auths.get(accountId);
        return bySource == null ? List.of() : List.copyOf(bySource.values());
    }

    private ProfileMappers mappers() {
        return new ProfileMappers(new FakeProfileMapper(), new FakeAuthMapper(), new FakeAuditMapper(),
                habitTables.habitMapper(), habitTables.factorMapper());
    }

    private static Map<String, ProfileAuth> copyAuths(Map<String, ProfileAuth> source) {
        Map<String, ProfileAuth> copy = new LinkedHashMap<>();
        source.forEach((sourceType, auth) -> copy.put(sourceType, copyOf(auth)));
        return copy;
    }

    private static Profile copyOf(Profile source) {
        Profile copy = new Profile();
        copy.setAccountId(source.getAccountId());
        copy.setTags(source.getTags());
        copy.setSources(source.getSources());
        copy.setAuthStatus(source.getAuthStatus());
        copy.setInterests(source.getInterests());
        copy.setOccupation(source.getOccupation());
        copy.setCity(source.getCity());
        copy.setStatus(source.getStatus());
        copy.setDeletedAt(source.getDeletedAt());
        copy.setCleanupDeadline(source.getCleanupDeadline());
        copy.setCreatedAt(source.getCreatedAt());
        copy.setUpdatedAt(source.getUpdatedAt());
        return copy;
    }

    private static ProfileAuth copyOf(ProfileAuth source) {
        ProfileAuth copy = new ProfileAuth();
        copy.setAuthId(source.getAuthId());
        copy.setAccountId(source.getAccountId());
        copy.setSourceType(source.getSourceType());
        copy.setAuthorized(source.isAuthorized());
        copy.setRevokedAt(source.getRevokedAt());
        copy.setCreatedAt(source.getCreatedAt());
        copy.setUpdatedAt(source.getUpdatedAt());
        return copy;
    }

    /** 画像 Mapper 的内存实现（授权用例只读画像，写路径保持未覆盖以暴露越界依赖）。 */
    private final class FakeProfileMapper implements ProfileMapper {

        @Override
        public Profile selectByAccountId(long accountId) {
            return profiles.get(accountId);
        }

        @Override
        public int insert(Profile profile) {
            profiles.putIfAbsent(profile.getAccountId(), profile);
            return 1;
        }

        @Override
        public int updateProfile(Profile profile) {
            throw new UnsupportedOperationException("G5a 授权用例不写画像标签");
        }

        @Override
        public int updateSources(long accountId, String sources, LocalDateTime updatedAt) {
            throw new UnsupportedOperationException("G5a 授权用例不刷新来源快照（读路径取实时授权行）");
        }

        @Override
        public int updateAuthStatus(long accountId, String authStatus, LocalDateTime updatedAt) {
            throw new UnsupportedOperationException("G5a 授权用例不开个性化（属 G4）");
        }

        @Override
        public int softDelete(long accountId, LocalDateTime deletedAt,
                             LocalDateTime cleanupDeadline, LocalDateTime updatedAt) {
            throw new UnsupportedOperationException("G5a 授权用例不删除画像（属 G4）");
        }
    }

    /** 授权 Mapper 的内存实现：插入幂等（唯一键命中不新增）、切换复用原行。 */
    private final class FakeAuthMapper implements ProfileAuthMapper {

        @Override
        public ProfileAuth selectByAccountAndSource(long accountId, String sourceType) {
            Map<String, ProfileAuth> bySource = auths.get(accountId);
            return bySource == null ? null : bySource.get(sourceType);
        }

        @Override
        public List<ProfileAuth> selectByAccountId(long accountId) {
            Map<String, ProfileAuth> bySource = auths.get(accountId);
            return bySource == null ? List.of() : List.copyOf(bySource.values());
        }

        @Override
        public int insert(ProfileAuth profileAuth) {
            // 与 ProfileAuthMapper.insert 的 ON DUPLICATE KEY UPDATE auth_id = auth_id 同语义
            auths.computeIfAbsent(profileAuth.getAccountId(), key -> new LinkedHashMap<>())
                    .putIfAbsent(profileAuth.getSourceType(), profileAuth);
            return 1;
        }

        @Override
        public int updateAuthorization(long accountId, String sourceType, boolean authorized,
                                       LocalDateTime revokedAt, LocalDateTime updatedAt) {
            Map<String, ProfileAuth> bySource = auths.get(accountId);
            ProfileAuth existing = bySource == null ? null : bySource.get(sourceType);
            if (existing == null) {
                return 0;
            }
            // 与 ProfileAuthMapper.updateAuthorization 的 SET 列严格一致：
            // authorized / revoked_at / updated_at；auth_id 与 created_at 不变
            existing.setAuthorized(authorized);
            existing.setRevokedAt(revokedAt);
            existing.setUpdatedAt(updatedAt);
            return 1;
        }
    }

    /** 审计 Mapper 的内存实现（只增不改；分页按 created_at 倒序）。 */
    private final class FakeAuditMapper implements ProfileAuditMapper {

        @Override
        public int insert(ProfileAudit profileAudit) {
            if (failAuditInsert) {
                throw new PersistenceException("模拟审计写入失败");
            }
            audits.add(profileAudit);
            return 1;
        }

        @Override
        public List<ProfileAudit> selectPage(long accountId, long offset, int limit) {
            return List.copyOf(audits);
        }

        @Override
        public long countByAccountId(long accountId) {
            return audits.size();
        }
    }
}