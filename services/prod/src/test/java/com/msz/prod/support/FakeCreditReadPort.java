package com.msz.prod.support;

import com.msz.prod.application.port.CreditDimension;
import com.msz.prod.application.port.CreditProfile;
import com.msz.prod.application.port.CreditReadPort;
import com.msz.prod.application.port.RedBlackStatus;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * {@link CreditReadPort} 的测试假件（不连 CRED）：内存画像表 + 红黑榜表 + 调用计数。
 *
 * <p>语义与真实客户端一致：未登记的 {@code subjectId} 返回 {@link Optional#empty()}
 * （对应 CRED 404），红黑榜无记录返回 {@link RedBlackStatus#NONE}；不写对方、不落副本。
 * 组 6 的读接口测试一律注入本假件，不依赖任务 10.1 的真实客户端。</p>
 */
public final class FakeCreditReadPort implements CreditReadPort {

    private final Map<String, CreditProfile> profiles = new LinkedHashMap<>();

    private final Map<String, RedBlackStatus> statuses = new LinkedHashMap<>();

    private int profileReads;

    private int redBlackReads;

    /** 预置一条信用画像（{@code score} + 可选维度）。 */
    public FakeCreditReadPort withProfile(String subjectId, double score, CreditDimension... dims) {
        profiles.put(subjectId, CreditProfile.fromSource(score, List.of(dims)));
        return this;
    }

    /** 预置一条红黑榜记录（无记录缺省为 {@link RedBlackStatus#NONE}）。 */
    public FakeCreditReadPort withRedBlack(String subjectId, RedBlackStatus status) {
        statuses.put(subjectId, status);
        return this;
    }

    /** 信用画像读取次数（断言「一次供应商一次读取」与降级路径）。 */
    public int profileReads() {
        return profileReads;
    }

    /** 红黑榜读取次数。 */
    public int redBlackReads() {
        return redBlackReads;
    }

    /** 已登记的供应商号（测试断言「未被读取的供应商」）。 */
    public List<String> knownSubjects() {
        return new ArrayList<>(profiles.keySet());
    }

    @Override
    public Optional<CreditProfile> findCreditProfile(String subjectId) {
        profileReads++;
        return Optional.ofNullable(profiles.get(subjectId));
    }

    @Override
    public RedBlackStatus findRedBlackStatus(String subjectId) {
        redBlackReads++;
        return statuses.getOrDefault(subjectId, RedBlackStatus.NONE);
    }
}